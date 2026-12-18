import type { NPC } from "../entities/NPC";
import type { Player } from "../entities/Player";
import type { DoorExit, Room } from "../world/Room";
import type { Interactable } from "../world/Interactable";
import { TILE_SIZE } from "../world/constants";
import { MurdererChaseController, type Difficulty } from "../systems/MurdererChaseController";
import { MurdererConfrontation } from "../systems/MurdererConfrontation";
import type { MurdererStruggle } from "../systems/MurdererStruggle";
import { DoorBarricade } from "../systems/DoorBarricade";
import { BarDoorAnimation, facingTowardExit } from "../systems/BarDoorAnimation";
import { KitchenTableVault, planKitchenVault, VAULT_SHOUT } from "../systems/KitchenTableVault";
import {
    KitchenPanSplash,
    nearestKitchenStove,
    PAN_SPLASH_FLIGHT,
    PAN_SPLASH_STUN_MULTIPLIER
} from "../systems/KitchenPanSplash";
import { CUTSCENE_TEXT } from "../content/cutsceneText";
import { doorSounds } from "../audio/DoorSounds";
import { fightSounds } from "../audio/FightSounds";
import { kitchenSounds } from "../audio/KitchenSounds";
import { talkSounds } from "../audio/TalkSounds";
import { furnitureActorFromInteractable, type DepthActor } from "../render/roomScene";
import { barricadeActors } from "../render/doorBarDraw";
import { drawPanicBubble } from "../render/speechBubble";
import { drawActionHint, drawStruggleMeter } from "../render/GameHud";
import { shouldShowTouchControls } from "./platform";
import type { DialogController } from "./DialogController";
import { CASE_STAGE } from "./caseStage";

/** `Game` modes the finale switches between. */
export type FinaleMode = "playing" | "barring_door" | "pan_splash";

/** What the director needs from `Game`. */
export interface FinaleChaseHost {
    player(): Player;
    rooms(): Record<string, Room>;
    currentRoom(): Room;
    getMurderer(): NPC | null;
    actionHeld(): boolean;
    /** Shared with the room scares: the catch cooldown and stun length live here. */
    struggle(): MurdererStruggle;
    dialog(): DialogController;
    openDialog(text: string): void;
    /** Open `text` as the murderer's spoken line. */
    murdererSays(text: string): void;
    moveNPCToRoom(npc: NPC, room: Room, x: number, y: number): void;
    setMode(mode: FinaleMode): void;
    /** He caught the detective: start the struggle meter. */
    beginStruggle(murderer: NPC): void;
    /** He picks a fist fight here instead of chasing; true if he did. */
    tryBrawl(murderer: NPC): boolean;
    animTime(): number;
}

/**
 * The finale: the murderer's confession, barring the cellar door, then the
 * chase through the house (room-to-room respawns, the kitchen table vault, the
 * boiling-pan splash) until the police make the arrest.
 */
export class FinaleChaseDirector {
    readonly chase: MurdererChaseController;
    readonly confrontation: MurdererConfrontation;
    readonly barricade: DoorBarricade;
    private barDoor = new BarDoorAnimation();
    private vault = new KitchenTableVault();
    private panSplash = new KitchenPanSplash();
    private panFallSign = 1;

    constructor(
        difficulty: Difficulty,
        confessionLines: readonly string[] | undefined,
        private readonly host: FinaleChaseHost
    ) {
        this.chase = new MurdererChaseController(difficulty);
        this.confrontation = new MurdererConfrontation(confessionLines);
        this.barricade = new DoorBarricade(difficulty);
    }

    /** The murderer has been accused and is hunting the detective. */
    get loose(): boolean {
        return this.chase.accusedMurderer;
    }

    // --- Confession and the barred door ---

    /** He corners the detective and confesses (the confrontation clue was found). */
    startConfrontation(): void {
        if (this.confrontation.complete || this.confrontation.active) return;
        const murderer = this.host.getMurderer();
        if (!murderer) return;
        this.confrontation.start(murderer, this.host.currentRoom(), (npc, room, x, y) =>
            this.host.moveNPCToRoom(npc, room, x, y)
        );
        this.host.murdererSays(this.confrontation.getCurrentLine());
    }

    /** Next confession line; after the last he bars the door, then the chase begins. */
    advanceConfrontation(): void {
        if (this.confrontation.advance() === "continue") {
            this.host.murdererSays(this.confrontation.getCurrentLine());
            return;
        }

        talkSounds.stopDialogue();
        this.host.dialog().clear();
        const room = this.host.currentRoom();
        const murderer = this.host.getMurderer();
        const exit = room.exits.find((e) => !e.interactionOnly);
        if (!murderer || !exit) {
            this.beginChase();
            return;
        }
        // He bars the cellar door before the chase begins
        murderer.setChasing(false);
        murderer.setSwingingKnife(false);
        murderer.setFacing(facingTowardExit(exit, room.map.width, room.map.height));
        this.barDoor.start(room.id, exit);
        this.host.setMode("barring_door");
    }

    /** Ytte heaving the bar into place; the chase starts once he turns on the detective. */
    updateBarringDoor(dt: number): void {
        const exit = this.barDoor.exit;
        const roomId = this.barDoor.roomId;
        const tick = this.barDoor.tick(dt);
        this.host.getMurderer()?.setHeavingOverhead(this.barDoor.armsUp);
        if (tick.slam && exit && roomId) {
            this.barricade.place(roomId, exit);
            doorSounds.playBarSlam();
        }
        if (!tick.done) return;
        this.barDoor.stop();
        const murderer = this.host.getMurderer();
        if (murderer) {
            murderer.setHeavingOverhead(false);
            // Turns from the door to glare at the detective
            const player = this.host.player();
            const dx = player.x - murderer.x;
            const dy = player.y - murderer.y;
            murderer.setFacing(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "right" : "left") : dy > 0 ? "down" : "up");
        }
        this.host.setMode("playing");
        this.beginChase();
    }

    private beginChase(): void {
        this.chase.triggerAccusation();
        this.host.openDialog(CUTSCENE_TEXT.finale.chaseStart);
    }

    // --- Free roam during the chase ---

    /** Chase timers and room respawns. True when he stopped to pick a fist fight. */
    tickChase(dt: number): boolean {
        const chaseTick = this.chase.tick(dt);
        const murderer = chaseTick.startChase || chaseTick.spawnInRoom ? this.host.getMurderer() : null;
        if (!murderer) return false;
        if (chaseTick.startChase) this.chase.startMurdererChase(murderer);
        if (chaseTick.spawnInRoom) {
            murderer.clearStun();
            this.chase.spawnMurdererInRoom(murderer, this.host.currentRoom(), this.host.rooms());
            if (this.host.tryBrawl(murderer)) return true;
            this.chase.startMurdererChase(murderer);
        }
        return false;
    }

    /** Ytte vaulting a kitchen table to land in the stove corridor ahead of the detective. */
    updateKitchenVault(dt: number): void {
        const vault = this.vault;
        const player = this.host.player();
        const room = this.host.currentRoom();
        const murderer = this.host.getMurderer();
        const wasActive = vault.active;
        const plan = vault.plan;
        const tick = vault.tick(dt);
        if (!murderer) return;

        if (wasActive && plan) {
            const offset = vault.offset();
            murderer.renderOffsetX = offset.x;
            murderer.renderOffsetY = offset.y;
            if (tick.landed) {
                murderer.x = plan.toX;
                murderer.y = plan.toY;
                murderer.renderOffsetX = 0;
                murderer.renderOffsetY = 0;
                murderer.setFacing(player.x < murderer.x ? "left" : "right");
                fightSounds.playThud();
            }
            if (tick.resume) {
                this.chase.startMurdererChase(murderer);
            } else if (
                !vault.airborne &&
                this.host.struggle().canCatch() &&
                this.chase.npcOverlapsPlayer(player, murderer)
            ) {
                // Barring the corridor while he glares — running into him is a catch
                vault.finish();
                this.host.beginStruggle(murderer);
            }
            return;
        }

        if (vault.used || room.id !== CASE_STAGE.kitchenRoomId || !this.loose) return;
        if (!murderer.isChasing() || murderer.isStunned() || !room.npcs.includes(murderer)) return;
        const next = planKitchenVault(room, murderer, player, player.speed);
        if (!next) return;
        murderer.setChasing(false);
        murderer.setFacing("up");
        vault.start(next);
        fightSounds.playWhoosh();
    }

    /**
     * Prying at the barred cellar door (hold the action key).
     * `inReach` means the action key works the bar instead of interacting.
     */
    updateBarricade(dt: number): { inReach: boolean; idleAtBar: boolean } {
        const inReach = this.barInReach();
        const pry = this.barricade.tick(dt, this.host.actionHeld(), inReach);
        if (pry === "removed") doorSounds.playBarLifted();
        return { inReach, idleAtBar: inReach && pry === "idle" };
    }

    isExitBarred(roomId: string, exit: DoorExit): boolean {
        return this.barricade.isBlocking(roomId, exit);
    }

    /** A stunned murderer gets back up hunting. False outside the finale. */
    resumeAfterStun(npc: NPC): boolean {
        if (!this.loose) return false;
        this.chase.startMurdererChase(npc);
        return true;
    }

    /** Leaving a room drops any vault or splash in progress. */
    leaveRoom(): void {
        this.panSplash.stop();
        this.vault.cancel();
    }

    /** He follows the detective into the new room after a short delay. */
    followIntoRoom(murderer: NPC): void {
        if (!this.loose) return;
        // Stunned or mid-chase — reset and respawn into the new room as usual
        murderer.clearStun();
        this.chase.startMurdererChase(murderer);
        this.chase.scheduleSpawnAfterRoomChange(this.host.player());
    }

    // --- Boiling-pan splash (a shove beside the kitchen stoves) ---

    /** A stove within reach turns the shove into a boiling-pan splash. */
    stoveInReach(): Interactable | null {
        const room = this.host.currentRoom();
        if (!this.loose || room.id !== CASE_STAGE.kitchenRoomId) return null;
        // The whole stove corridor counts as beside a stove
        return nearestKitchenStove(this.host.player(), room, TILE_SIZE * 2.5);
    }

    /** Shoved-off Ytte staggers while the detective grabs the stove's pot and douses him. */
    tryPanSplash(murderer: NPC, fallSign: number): boolean {
        const stove = this.stoveInReach();
        if (!stove) return false;
        const room = this.host.currentRoom();
        const map = room.map;
        const drawRect = furnitureActorFromInteractable(stove, () => 0, {
            width: map.width,
            height: map.height,
            tileAt: (x, y) => map.getTile(x, y)
        }).drawRect;
        this.panSplash.start(this.host.player(), murderer, stove, drawRect, map, room.npcs);
        this.panFallSign = fallSign;
        this.host.setMode("pan_splash");
        return true;
    }

    updatePanSplash(dt: number): void {
        const tick = this.panSplash.update(dt, this.host.player());
        if (tick.throwStarted) kitchenSounds.playPanSplash(PAN_SPLASH_FLIGHT);
        if (!tick.landed) return;
        const murderer = this.host.getMurderer();
        if (murderer) {
            const struggle = this.host.struggle();
            murderer.stun(struggle.stunSeconds * PAN_SPLASH_STUN_MULTIPLIER, this.panFallSign);
            struggle.beginCatchCooldown();
        }
        this.host.setMode("playing");
    }

    /** Steam and spilled water keep animating after the splash, outside its mode. */
    tickEffects(dt: number): void {
        this.panSplash.update(dt, this.host.player());
    }

    // --- Drawing ---

    worldActors(): DepthActor[] {
        const room = this.host.currentRoom();
        const t = this.host.animTime();
        return [
            ...this.panSplash.worldActors(this.host.player()),
            ...barricadeActors(room, this.barricade, this.barDoor, this.host.getMurderer(), t)
        ];
    }

    overheadActors(): DepthActor[] {
        const room = this.host.currentRoom();
        return [...this.panSplash.overheadActors(room.map.width * TILE_SIZE), ...this.vaultShoutActors()];
    }

    /** Pry meter or hint at the barred door (screen space, free roam only). */
    drawHud(ctx: CanvasRenderingContext2D): void {
        if (!this.barInReach()) return;
        const touch = shouldShowTouchControls();
        if (this.barricade.progress > 0) {
            drawStruggleMeter(
                ctx,
                this.barricade.progress,
                touch,
                "Lift the bar!",
                touch ? "Keep holding Interact!" : "Keep holding E / Space!"
            );
        } else {
            drawActionHint(
                ctx,
                touch
                    ? "Ytte barred the door! Hold Interact to lift the bar."
                    : "Ytte barred the door! Hold E to lift the bar."
            );
        }
    }

    private barInReach(): boolean {
        const player = this.host.player();
        return this.barricade.inReach(
            this.host.currentRoom().id,
            player.x + player.width / 2,
            player.y + player.height / 2
        );
    }

    /** "Going somewhere, Detective?" over Ytte after his table vault. */
    private vaultShoutActors(): DepthActor[] {
        const room = this.host.currentRoom();
        const murderer = this.host.getMurderer();
        if (this.vault.shoutRemaining <= 0 || !murderer || !room.npcs.includes(murderer)) return [];
        const box = murderer.getSpriteBox();
        const roomW = room.map.width * TILE_SIZE;
        const tipY = Math.max(30, box.y - 20);
        const t = this.host.animTime();
        return [
            {
                y: box.y,
                height: box.h,
                render: (c) => drawPanicBubble(c, VAULT_SHOUT, box.x + box.w / 2, tipY, t, 2, roomW - 2)
            }
        ];
    }
}
