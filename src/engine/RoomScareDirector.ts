import type { NPC } from "../entities/NPC";
import type { Player } from "../entities/Player";
import type { Room } from "../world/Room";
import { TILE_SIZE } from "../world/constants";
import { AtticScareChase, DEFAULT_LEDGER_SCARE_MONOLOGUE } from "../systems/AtticScareChase";
import type { Difficulty } from "../systems/MurdererChaseController";
import { HEARTH_SHOVE_HINT, playerNearFireplaceHazard } from "../systems/DiningFireCutscene";
import { ATTIC_WINDOW_SHOVE_HINT, playerNearAtticWindow } from "../systems/AtticWindowCutscene";
import { extractSpokenLine, talkSounds } from "../audio/TalkSounds";
import { drawActionHint } from "../render/GameHud";
import type { DialogController } from "./DialogController";
import { CASE_STAGE } from "./caseStage";

/** What the director needs from `Game`. */
export interface RoomScareHost {
    player(): Player;
    rooms(): Record<string, Room>;
    currentRoom(): Room;
    getMurderer(): NPC | null;
    murdererNpcId(): string;
    getRoomContainingNPC(id: string): Room | null;
    moveNPCToRoom(npc: NPC, room: Room, x: number, y: number): void;
    /** Bring the murderer back from hiding; true if he was hidden. */
    unhideMurderer(murderer: NPC): boolean;
    /** Leaving the attic mid-scare: put him back where he belongs now. */
    returnMurdererFromAttic(npc: NPC, room: Room, x: number, y: number): void;
    openDialog(text: string): void;
    dialog(): DialogController;
    /** His lines are over; free roam while the chase winds up. */
    onMonologueEnded(): void;
}

/**
 * The two room scares: after a trigger clue the masked murderer appears, seals
 * the room, says his piece and gives chase. The dining one ends in the hearth
 * (`DiningFireDirector`), the attic one out the window (`AtticWindowDirector`)
 * or by leaving the room.
 */
export class RoomScareDirector {
    readonly ledger: AtticScareChase;
    readonly attic: AtticScareChase;
    private readonly all: readonly AtticScareChase[];

    constructor(difficulty: Difficulty, private readonly host: RoomScareHost) {
        this.attic = new AtticScareChase(difficulty, CASE_STAGE.atticScareRoomId);
        this.ledger = new AtticScareChase(difficulty, CASE_STAGE.ledgerScareRoomId, DEFAULT_LEDGER_SCARE_MONOLOGUE);
        this.all = [this.ledger, this.attic];
    }

    /** A scare is running (monologue or chase). */
    get active(): boolean {
        return this.all.some((s) => s.active);
    }

    /** He is done talking and hunting (or about to). */
    get hunting(): boolean {
        return this.all.some((s) => s.active && !s.monologueActive);
    }

    get monologueActive(): boolean {
        return this.all.some((s) => s.monologueActive);
    }

    get redBlinkRemaining(): number {
        return Math.max(0, ...this.all.map((s) => s.redBlinkRemaining));
    }

    /** The current room's exits are sealed by a scare. */
    locksCurrentRoom(): boolean {
        const roomId = this.host.currentRoom().id;
        return this.all.some((s) => s.locksRoom(roomId));
    }

    /** Sealed in and pressing against the walls (for the locked-door rattle). */
    playerAtSealedEdge(): boolean {
        if (!this.locksCurrentRoom()) return false;
        const player = this.host.player();
        const { map } = this.host.currentRoom();
        const margin = TILE_SIZE * 2.5;
        return (
            player.x < margin ||
            player.y < margin ||
            player.x + player.width > map.width * TILE_SIZE - margin ||
            player.y + player.height > map.height * TILE_SIZE - margin
        );
    }

    /** Dining scare, beside the hearth: a won struggle throws him in. */
    hearthShoveReady(): boolean {
        const player = this.host.player();
        const room = this.host.currentRoom();
        return this.ledger.locksRoom(room.id) && playerNearFireplaceHazard(player, player.width, player.height, room);
    }

    /** Attic scare, beside a window: a won struggle throws him out. */
    windowShoveReady(): boolean {
        const player = this.host.player();
        return (
            this.attic.locksRoom(this.host.currentRoom().id) &&
            playerNearAtticWindow(player, player.width, player.height)
        );
    }

    /** Start whichever scare a closed clue dialog armed. */
    beginArmed(): void {
        const scare = this.all.find((s) => s.armed);
        if (!scare) return;
        scare.armed = false;
        if (scare.complete || scare.active) return;
        if (this.host.currentRoom().id !== scare.roomId) return;

        const murderer = this.host.getMurderer();
        const scareRoom = this.host.rooms()[scare.roomId];
        if (!murderer || !scareRoom) return;

        // Pull Ytte out of post-dining hiding so the attic scare can spawn him.
        // After the dining fire he returns to the kitchen when the attic scare ends.
        const homeRoom = this.host.unhideMurderer(murderer)
            ? this.host.rooms()[CASE_STAGE.kitchenRoomId] ?? null
            : this.host.getRoomContainingNPC(this.host.murdererNpcId());
        scare.start(murderer, scareRoom, homeRoom, (npc, room, x, y) => this.host.moveNPCToRoom(npc, room, x, y));
        this.say(scare.getCurrentLine());
    }

    /** Next monologue line. False when no scare is talking. */
    advanceMonologue(): boolean {
        const scare = this.all.find((s) => s.monologueActive);
        if (!scare) return false;
        if (scare.advanceMonologue() === "continue") {
            this.say(scare.getCurrentLine());
            return true;
        }
        talkSounds.stopDialogue();
        this.host.dialog().clear();
        this.host.onMonologueEnded();
        return true;
    }

    /** Count down to the chase once the monologue is over. */
    tick(dt: number): void {
        for (const scare of this.all) {
            if (!scare.tick(dt).startChase) continue;
            const murderer = this.host.getMurderer();
            if (murderer) scare.beginChase(murderer);
        }
    }

    /** A stunned murderer gets back up hunting. False if no scare is on. */
    resumeAfterStun(npc: NPC): boolean {
        if (!this.active) return false;
        npc.setChasing(true);
        npc.setSwingingKnife(true);
        return true;
    }

    /** The attic scare ends when the detective gets out; true if it did. (The dining one can't be escaped.) */
    leaveRoom(murderer: NPC): boolean {
        if (!this.attic.active) return false;
        this.attic.endScare(murderer, this.host.rooms(), (npc, room, x, y) =>
            this.host.returnMurdererFromAttic(npc, room, x, y)
        );
        return true;
    }

    /** Shove hints while sealed in (screen space, free roam only). */
    drawHud(ctx: CanvasRenderingContext2D, doorHintShowing: boolean): void {
        const roomId = this.host.currentRoom().id;
        if (this.ledger.locksRoom(roomId) && !this.ledger.monologueActive) {
            if (this.hearthShoveReady()) drawActionHint(ctx, HEARTH_SHOVE_HINT);
            else if (doorHintShowing) drawActionHint(ctx, "The doors won't budge.");
        }
        if (this.attic.locksRoom(roomId) && !this.attic.monologueActive) {
            if (this.windowShoveReady()) drawActionHint(ctx, ATTIC_WINDOW_SHOVE_HINT);
            else if (doorHintShowing) drawActionHint(ctx, "The door won't budge.");
        }
    }

    private say(line: string): void {
        this.host.openDialog(line);
        talkSounds.startDialogue("male", extractSpokenLine(line, "???"));
    }
}
