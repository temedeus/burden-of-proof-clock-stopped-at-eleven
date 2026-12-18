import type { Player } from "../entities/Player";
import type { NPC } from "../entities/NPC";
import type { Room } from "../world/Room";
import { TILE_SIZE } from "../world/constants";
import {
    DiningFireCutscene,
    DINING_FIRE_PANIC_LINE,
    DINING_FIRE_WAKE_THOUGHT,
    diningHallDoorPosition,
    diningHearthLandingPosition,
    diningTableRetreatWaypoints
} from "../systems/DiningFireCutscene";
import { scareSounds } from "../audio/ScareSounds";
import { talkSounds } from "../audio/TalkSounds";
import { drawBurningFigure, drawFireSpot, drawScorch } from "../render/fireEffects";
import { drawDragGrip } from "../render/dragGrip";
import {
    computeDiningBurnLayout,
    diningBurnActors,
    drawDiningFloorDamage,
    type DiningBurnLayout
} from "../render/diningBurnDamage";
import { furnitureActorFromInteractable, type DepthActor } from "../render/roomScene";
import { drawDiningFireOverlay } from "../render/GameHud";
import type { DialogController } from "./DialogController";

/** Story-specific cast and places for this case's dining fire. */
export const DINING_FIRE_STAGE = {
    roomId: "dining",
    rescuerNpcId: "baroness",
    wakeRoomId: "guest_room_a",
    wakeBedId: "guest_bed",
    wakeExitTo: "landing",
    /** Murderer's sprite once unmasked. */
    unmaskedSprite: "worker_man_grin"
} as const;

/** What the director needs from `Game`. */
export interface DiningFireHost {
    player(): Player;
    rooms(): Record<string, Room>;
    currentRoom(): Room;
    /** Cut to `room`; ambience follows, `banner` shows its title. */
    cutToRoom(room: Room, banner: boolean): void;
    getMurderer(): NPC | null;
    murdererNpcId(): string;
    murdererName(): string;
    getNPCById(id: string): NPC | null;
    getRoomContainingNPC(id: string): Room | null;
    moveNPCToRoom(npc: NPC, room: Room, x: number, y: number): void;
    actionPressed(): boolean;
    dialog(): DialogController;
    setDialogPages(text: string): void;
    openCutsceneDialog(text: string, speakerId: string): void;
    /** Ytte has hauled the detective out: the ledger scare is over and he hides. */
    onDragFinished(murderer: NPC): void;
    /** Cutscene over; back to free roam. */
    onFinished(): void;
    animTime(): number;
}

/**
 * Runs the dining fire cutscene against the live game (moves the player,
 * murderer and rescuer between rooms) and draws its fire, grip and burn damage.
 * Timing and phases live in `DiningFireCutscene`.
 */
export class DiningFireDirector {
    readonly cutscene = new DiningFireCutscene();
    /** Fire is over: the dining room stays burned and its hearth cold. */
    resolved = false;
    /** Rescuer's home pose while she is borrowed for the aftermath. */
    private rescuerHome: { roomId: string; x: number; y: number } | null = null;
    private burnCache: { room: Room; layout: DiningBurnLayout } | null = null;

    constructor(private readonly host: DiningFireHost) {}

    get active(): boolean {
        return this.cutscene.active;
    }

    /** The detective shoved the murderer into the hearth. */
    begin(murderer: NPC): void {
        talkSounds.stopDialogue();
        murderer.clearStun();
        murderer.setChasing(false);
        murderer.setFleeing(false);
        murderer.setSwingingKnife(false);

        const landing = diningHearthLandingPosition(this.host.currentRoom(), murderer.width, murderer.height);
        const toX = landing?.x ?? murderer.x;
        const toY = landing?.y ?? murderer.y - TILE_SIZE * 2;
        const fallSign = toX + murderer.width / 2 >= murderer.x + murderer.width / 2 ? 1 : -1;
        murderer.stun(0.7, fallSign);

        this.cutscene.startThrow(murderer.x, murderer.y, toX, toY);
        this.host.dialog().clear();
    }

    update(dt: number): void {
        const fire = this.cutscene;
        const player = this.host.player();
        const room = this.host.currentRoom();
        const inDining = room.id === DINING_FIRE_STAGE.roomId;

        const dialogPhase =
            fire.phase === "aftermath_dialog" || fire.phase === "wake_dialog" || fire.phase === "wake_thought";
        if (dialogPhase && this.host.actionPressed()) {
            if (this.host.dialog().nextPage()) return;
            const result = fire.advanceDialog();
            if (result === "continue") {
                const line = fire.phase === "aftermath_dialog" ? fire.getAftermathLine() : fire.getWakeLine();
                this.host.openCutsceneDialog(line, DINING_FIRE_STAGE.rescuerNpcId);
                return;
            }
            talkSounds.stopDialogue();
            this.host.dialog().clear();
            if (fire.phase === "baroness_exit") {
                this.startRescuerExitWalk();
            } else if (fire.phase === "done" || !fire.active) {
                this.complete();
            }
            return;
        }

        const murderer = this.host.getMurderer();
        const phase = fire.phase;

        if (murderer && phase === "throw_into_fire") {
            const pos = fire.throwPosition();
            murderer.x = pos.x;
            murderer.y = pos.y;
            murderer.tickStun(dt);
        }

        if (murderer && (phase === "ignite" || phase === "panic_run")) {
            murderer.clearStun();
        }

        if (murderer && phase === "panic_run" && inDining) {
            const pos = fire.panicPosition();
            const nx = pos.x - murderer.width / 2;
            const ny = pos.y - murderer.height / 2;
            murderer.animateWalk(dt, nx - murderer.x, ny - murderer.y);
            murderer.x = nx;
            murderer.y = ny;
        }

        // The burning figure spreads fire along its path and to furniture it passes
        if (murderer && (phase === "ignite" || phase === "panic_run") && inDining) {
            fire.spreadFire(murderer.x + murderer.width / 2, murderer.y + murderer.height, room);
        }

        if (phase === "player_retreat") {
            const pos = fire.retreatPosition();
            player.x = pos.x;
            player.y = pos.y;
            player.facing = fire.retreatFacing();
            player.cutsceneFall = 0;
            if (fire.retreatT < 1) {
                player.advanceCutsceneWalk(dt);
            } else {
                player.isMoving = false;
            }
        }

        if (phase === "player_collapse") {
            player.isMoving = false;
            player.cutsceneFall = fire.collapseT;
        }

        if (murderer && (phase === "drag_setup" || phase === "aftermath_dialog" || phase === "drag_out")) {
            player.cutsceneFall = 1;
            player.isMoving = false;
            if (phase === "drag_out") {
                const p = fire.dragPlayerPosition();
                const lead = fire.dragYttePosition(player.width);
                const strain = fire.dragStrain();
                const dir = fire.dragDirection();
                const prevX = murderer.x;
                const prevY = murderer.y;
                player.x = p.x;
                player.y = p.y;
                // Shaking with effort mid-heave
                const shake = strain > 0.55 ? (Math.floor(this.host.animTime() * 30) % 2 === 0 ? 1 : -1) : 0;
                murderer.x = lead.x + shake;
                murderer.y = lead.y;
                if (fire.isDragPulling()) {
                    murderer.animateWalk(dt, lead.x - prevX, lead.y - prevY);
                } else {
                    // Catching his breath, he turns to grin out at us
                    murderer.setFacing("down");
                }
                // Lean back against the dead weight
                murderer.cutsceneTilt = -(dir.x >= 0 ? 1 : -1) * 0.16 * strain;
            }
        }

        if (phase === "baroness_exit") {
            const rescuer = this.host.getNPCById(DINING_FIRE_STAGE.rescuerNpcId);
            if (rescuer) {
                const pos = fire.baronessExitPosition();
                rescuer.animateWalk(dt, pos.x - rescuer.x, pos.y - rescuer.y);
                rescuer.x = pos.x;
                rescuer.y = pos.y;
            }
        }

        const prevPhase = fire.phase;
        const tick = fire.tick(dt);

        if (prevPhase === "ignite" && fire.phase === "panic_run") {
            fire.beginPanic(room);
        }

        if (prevPhase === "panic_run" && fire.phase === "player_retreat") {
            const [via, to] = diningTableRetreatWaypoints(room, player.x, player.y, player.width);
            fire.beginRetreat(player.x, player.y, via.x, via.y, to.x, to.y);
        }

        if (tick.placeDrag) this.placeDrag();
        if (tick.hideCookAndFinishDrag) this.finishDrag();
        if (tick.placeWake) this.placeWake();
        if (tick.openPanicCry) {
            scareSounds.playArgh();
            this.host.openCutsceneDialog(DINING_FIRE_PANIC_LINE, this.host.murdererNpcId());
        }
        if (tick.clearPanicCry) {
            talkSounds.stopDialogue();
            this.host.dialog().clear();
        }
        if (tick.openAftermathDialog) {
            this.host.openCutsceneDialog(fire.getAftermathLine(), DINING_FIRE_STAGE.rescuerNpcId);
        }
        if (tick.openWakeDialog) {
            this.host.openCutsceneDialog(fire.getWakeLine(), DINING_FIRE_STAGE.rescuerNpcId);
        }
        if (tick.openWakeThought) {
            this.host.setDialogPages(DINING_FIRE_WAKE_THOUGHT);
        }
        if (tick.finished) {
            this.complete();
        }
    }

    /** Fire, grip and burn-damage actors depth-sorted with the room. */
    worldActors(): DepthActor[] {
        const room = this.host.currentRoom();
        const player = this.host.player();
        const fire = this.cutscene;
        const t = this.host.animTime();
        const actors: DepthActor[] = [];

        // Fires spread through the dining room, depth-sorted with the furniture they sit on
        if (fire.active && room.id === DINING_FIRE_STAGE.roomId) {
            for (const spot of fire.fires) {
                actors.push({
                    y: spot.sortY - 1,
                    height: 1,
                    render: (c) => {
                        const view = {
                            x: spot.x,
                            y: spot.y,
                            size: fire.fireGrowth(spot),
                            maxHeight: spot.maxHeight,
                            seed: spot.seed
                        };
                        drawScorch(c, view);
                        drawFireSpot(c, view, t, 1);
                    }
                });
            }
        }

        // Ytte's grip on the detective's arm (and huffs of breath) while he hauls him out
        const murderer = this.host.getMurderer();
        const phase = fire.phase;
        if (fire.active && murderer && (phase === "aftermath_dialog" || phase === "drag_out")) {
            actors.push({
                // Sorted just after the detective so the hand shows on the arm
                y: player.y + 1,
                height: player.height,
                render: (c) =>
                    drawDragGrip(
                        c,
                        murderer.getSpriteBox(),
                        // Grip at the shoulders: the collapsed body lies head-east from the feet pivot
                        player.x + player.width / 2 + player.width * 0.85,
                        player.y + player.height * 1.02,
                        fire.dragDirection(),
                        phase === "drag_out" ? fire.dragPauseT() : 0,
                        t
                    )
            });
        }

        const burn = this.burnLayout();
        if (burn) actors.push(...diningBurnActors(burn.layout, burn.fireplaceRect));
        return actors;
    }

    /** The murderer ablaze, drawn over everything. */
    overheadActors(): DepthActor[] {
        const murderer = this.host.getMurderer();
        if (!this.cutscene.ytteOnFire || !murderer) return [];
        const t = this.host.animTime();
        return [
            {
                y: murderer.y,
                height: murderer.height,
                render: (c) => {
                    const box = murderer.getSpriteBox();
                    drawBurningFigure(c, box.x, box.y, box.w, box.h, t);
                }
            }
        ];
    }

    /** Permanent scorch marks on the dining floor once the fire is over. */
    drawFloor(c: CanvasRenderingContext2D): void {
        const burn = this.burnLayout();
        if (burn) drawDiningFloorDamage(c, burn.layout, burn.room.map.width * TILE_SIZE);
    }

    /** Smoke, blackout and flame glow over the whole screen (screen space). */
    drawOverlay(ctx: CanvasRenderingContext2D): void {
        if (!this.cutscene.active) return;
        const fire = this.cutscene;
        drawDiningFireOverlay(ctx, fire.smokeAlpha, fire.blackAlpha, fire.flameIntensity, this.host.animTime());
    }

    /**
     * Permanent fire damage in the dining room once the fire is over: scorch
     * marks, burned tablecloth and rug, soot on the fireplace and ceiling.
     */
    private burnLayout(): { room: Room; layout: DiningBurnLayout; fireplaceRect: ReturnType<typeof furnitureActorFromInteractable>["drawRect"] | null } | null {
        const room = this.host.currentRoom();
        if (room.id !== DINING_FIRE_STAGE.roomId || !this.resolved || this.cutscene.active) return null;
        if (this.burnCache?.room !== room) {
            this.burnCache = { room, layout: computeDiningBurnLayout(room) };
        }
        const layout = this.burnCache.layout;
        const size = { width: room.map.width, height: room.map.height };
        const fireplaceRect = layout.fireplace
            ? furnitureActorFromInteractable(layout.fireplace, () => 0, size).drawRect
            : null;
        return { room, layout, fireplaceRect };
    }

    private rememberRescuerHome(rescuer: NPC): void {
        const home = this.host.getRoomContainingNPC(rescuer.id);
        if (home && !this.rescuerHome) {
            this.rescuerHome = { roomId: home.id, x: rescuer.x, y: rescuer.y };
        }
    }

    private placeDrag(): void {
        const dining = this.host.rooms()[DINING_FIRE_STAGE.roomId];
        const murderer = this.host.getMurderer();
        const player = this.host.player();
        if (!dining || !murderer) return;

        // Stay collapsed where the retreat ended; Ytte appears unmasked beside the player.
        player.isMoving = false;
        player.cutsceneFall = 1;
        player.facing = "down";

        // Unmasked, grinning: he only saves the detective because the baroness is watching
        murderer.setSpriteName(DINING_FIRE_STAGE.unmaskedSprite);
        murderer.setName(this.host.murdererName());
        murderer.setShowNameLabel(true);
        murderer.clearStun();
        murderer.clearCutscenePose();
        murderer.x = player.x + player.width * 0.55;
        murderer.y = player.y - TILE_SIZE * 0.15;
        this.host.moveNPCToRoom(murderer, dining, murderer.x, murderer.y);

        const rescuer = this.host.getNPCById(DINING_FIRE_STAGE.rescuerNpcId);
        if (rescuer) {
            this.rememberRescuerHome(rescuer);
            const door = diningHallDoorPosition(dining, rescuer.width);
            // Enter from the hall door, a step into the room.
            this.host.moveNPCToRoom(rescuer, dining, door.x - TILE_SIZE * 1.5, door.y - TILE_SIZE * 0.5);
        }

        // Drag into the hall door (west along the south wall from the collapse spot).
        const door = diningHallDoorPosition(dining, player.width);
        this.cutscene.beginDrag(player.x, player.y, murderer.x, murderer.y, door.x, door.y);
        // Take hold on the door side of the detective, grinning out at us
        const lead = this.cutscene.dragYttePosition(player.width);
        murderer.x = lead.x;
        murderer.y = lead.y;
        murderer.setFacing("down");

        this.host.cutToRoom(dining, false);
    }

    private placeWake(): void {
        const guest = this.host.rooms()[DINING_FIRE_STAGE.wakeRoomId];
        const player = this.host.player();
        if (!guest) return;

        player.cutsceneFall = 0;
        player.isMoving = false;

        const bed = guest.interactables.find((obj) => obj.id === DINING_FIRE_STAGE.wakeBedId);
        if (bed?.tiles?.length) {
            const tx = bed.tiles.reduce((s, t) => s + t.x, 0) / bed.tiles.length;
            const ty = bed.tiles.reduce((s, t) => s + t.y, 0) / bed.tiles.length;
            player.x = tx * TILE_SIZE;
            player.y = (ty + 1) * TILE_SIZE;
        } else {
            player.x = (guest.map.width / 2) * TILE_SIZE;
            player.y = 5 * TILE_SIZE;
        }
        player.facing = "down";

        const rescuer = this.host.getNPCById(DINING_FIRE_STAGE.rescuerNpcId);
        if (rescuer) {
            this.rememberRescuerHome(rescuer);
            this.host.moveNPCToRoom(rescuer, guest, player.x + player.width + TILE_SIZE, player.y);
        }

        this.host.cutToRoom(guest, true);
    }

    private startRescuerExitWalk(): void {
        const rescuer = this.host.getNPCById(DINING_FIRE_STAGE.rescuerNpcId);
        const guest = this.host.rooms()[DINING_FIRE_STAGE.wakeRoomId];
        if (!rescuer || !guest) return;

        const exit = guest.exits.find((e) => e.targetRoom === DINING_FIRE_STAGE.wakeExitTo) ?? guest.exits[0];
        const toX = exit
            ? (typeof exit.x === "number" ? exit.x : guest.map.width / 2) * TILE_SIZE
            : (guest.map.width / 2) * TILE_SIZE;
        const toY = exit
            ? (typeof exit.y === "number" ? exit.y : guest.map.height - 1) * TILE_SIZE
            : (guest.map.height - 2) * TILE_SIZE;
        this.cutscene.beginBaronessExit(rescuer.x, rescuer.y, toX, toY);
    }

    private restoreRescuer(): void {
        const rescuer = this.host.getNPCById(DINING_FIRE_STAGE.rescuerNpcId);
        const home = this.rescuerHome;
        this.rescuerHome = null;
        if (!rescuer || !home) return;
        const room = this.host.rooms()[home.roomId];
        if (!room) return;
        this.host.moveNPCToRoom(rescuer, room, home.x, home.y);
    }

    private finishDrag(): void {
        const murderer = this.host.getMurderer();
        if (murderer) {
            murderer.clearCutscenePose();
            this.host.onDragFinished(murderer);
        }
        this.resolved = true;
        // Re-sync ambience: the dining hearth is now cold
        this.host.cutToRoom(this.host.currentRoom(), false);
    }

    private complete(): void {
        const player = this.host.player();
        player.cutsceneFall = 0;
        player.isMoving = false;
        this.cutscene.reset();
        this.host.dialog().clear();
        this.restoreRescuer();
        this.host.onFinished();
    }
}
