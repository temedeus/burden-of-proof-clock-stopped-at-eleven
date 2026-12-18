import type { NPC } from "../entities/NPC";
import type { Room } from "../world/Room";
import { VictorySequence } from "../systems/VictorySequence";
import { armorSounds } from "../audio/ArmorSounds";
import { huntTension } from "../audio/HuntTension";
import { talkSounds } from "../audio/TalkSounds";
import { CUFF_CLICK_TIMES } from "../render/arrestScene";
import { drawVictoryOverlay } from "../render/GameHud";
import type { DialogController } from "./DialogController";

/** NPC `role` (npcs/*.json) of officers who can make the arrest. */
const POLICE_ROLE = "Police";

/** What the director needs from `Game`. */
export interface VictoryHost {
    currentRoom(): Room;
    getMurderer(): NPC | null;
    murdererNpcId(): string;
    getNPCById(id: string): NPC | null;
    getRoomContainingNPC(id: string): Room | null;
    moveNPCToRoom(npc: NPC, room: Room, x: number, y: number): void;
    /** `role` from the NPC's JSON. */
    npcRole(id: string): string | undefined;
    dialog(): DialogController;
    /** The arrest cutscene takes over the frame. */
    onBegin(): void;
}

/** The arrest: an officer cuffs the murderer, then the victory card waits for a key. */
export class VictoryDirector {
    readonly sequence = new VictorySequence();

    constructor(private readonly host: VictoryHost) {}

    get active(): boolean {
        return this.sequence.active;
    }

    /** The card is up and waiting for a key to return to the menu. */
    isWaitingForInput(): boolean {
        return this.sequence.isWaitingForInput();
    }

    isPolice(npcId: string): boolean {
        return this.host.npcRole(npcId) === POLICE_ROLE;
    }

    /** Talking to an officer mid-chase ends it. True if the arrest started. */
    tryArrest(speakerId: string | undefined, murdererLoose: boolean): boolean {
        if (!speakerId || !murdererLoose || !this.isPolice(speakerId)) return false;
        talkSounds.stopDialogue();
        huntTension.stop();
        const police = this.host.getNPCById(speakerId);
        const murderer = this.host.getMurderer();
        // Still ends the frame: the officer was spoken to
        if (!police || !murderer) return true;
        murderer.setSwingingKnife(false);

        this.sequence.start(
            police,
            murderer,
            this.host.currentRoom(),
            (npc, room, x, y) => this.host.moveNPCToRoom(npc, room, x, y),
            this.host.getRoomContainingNPC(this.host.murdererNpcId())
        );
        this.host.onBegin();
        this.host.dialog().clear();
        return true;
    }

    update(dt: number): void {
        const sceneBefore = this.sequence.sceneTime;
        this.sequence.update(dt, () => this.host.getMurderer(), (id) => this.host.getNPCById(id));
        for (const at of CUFF_CLICK_TIMES) {
            if (sceneBefore < at && this.sequence.sceneTime >= at) armorSounds.playCuffClick();
        }
    }

    /** Fade and victory card (screen space). */
    drawOverlay(ctx: CanvasRenderingContext2D): void {
        if (this.sequence.active) drawVictoryOverlay(ctx, this.sequence.timer, this.sequence.sceneTime);
    }
}
