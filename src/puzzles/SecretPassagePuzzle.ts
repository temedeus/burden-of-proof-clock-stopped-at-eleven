import { addFurnitureToRoom, removeInteractableById, setHiddenExitDoorOpen } from "../world/Rooms";
import type { Room } from "../world/Room";
import { easeInOutCubic } from "../util/easing";

const REVEAL_DURATION = 1.4;
const DOOR_OPENS_AT = 0.55;
/** Share of the reveal spent nudging the disguise before it slides apart. */
const NUDGE_END = 0.12;
const NUDGE_PX = 3;

export interface SecretPassageConfig {
    /** Room hiding the passage; the reveal animation plays here. */
    roomId: string;
    /** Room on the far side of the passage. */
    otherRoomId: string;
    /** Interactable that opens the passage from each side. */
    triggerIds: { room: string; other: string };
    message: string;
    /** Furniture the disguise settles into once the passage is open. */
    restingFurniture: { furnitureId: string; x: number; y: number }[];
    drawNudge(ctx: CanvasRenderingContext2D, nudgePx: number): void;
    drawSlide(ctx: CanvasRenderingContext2D, t: number): void;
}

export class SecretPassagePuzzle {
    revealed = false;
    private elapsed: number | null = null;
    private doorOpened = false;

    constructor(
        private config: SecretPassageConfig,
        private getRoom: (id: string) => Room
    ) {}

    isAnimating(): boolean {
        return this.elapsed != null;
    }

    applyDoorState(): void {
        this.setDoorsOpen(this.revealed);
    }

    startReveal(): void {
        if (this.revealed || this.isAnimating()) return;
        this.removeTriggers();
        this.elapsed = 0;
        this.doorOpened = false;
    }

    /** Instantly apply revealed world state (for save restore). */
    applyRevealedFromSave(): void {
        if (this.revealed) {
            this.applyDoorState();
            return;
        }
        this.elapsed = null;
        this.removeTriggers();
        this.finish();
    }

    /** Returns the reveal message once the animation completes. */
    update(dt: number): string | null {
        if (this.elapsed == null) return null;
        this.elapsed += dt;

        if (!this.doorOpened && this.elapsed >= REVEAL_DURATION * DOOR_OPENS_AT) {
            this.setDoorsOpen(true);
            this.doorOpened = true;
        }
        return this.elapsed >= REVEAL_DURATION ? this.finish() : null;
    }

    render(ctx: CanvasRenderingContext2D, currentRoomId: string): void {
        if (this.elapsed == null || currentRoomId !== this.config.roomId) return;
        const t = Math.min(1, this.elapsed / REVEAL_DURATION);
        if (t < NUDGE_END) {
            this.config.drawNudge(ctx, easeInOutCubic(t / NUDGE_END) * NUDGE_PX);
        } else {
            this.config.drawSlide(ctx, easeInOutCubic((t - NUDGE_END) / (1 - NUDGE_END)));
        }
    }

    isExitBlocked(fromRoomId: string, exitTargetRoom: string): boolean {
        if (this.revealed && !this.isAnimating()) return false;
        const { roomId, otherRoomId } = this.config;
        return (
            (fromRoomId === roomId && exitTargetRoom === otherRoomId) ||
            (fromRoomId === otherRoomId && exitTargetRoom === roomId)
        );
    }

    private finish(): string | null {
        this.elapsed = null;
        if (this.revealed) return null;
        this.revealed = true;

        const room = this.getRoom(this.config.roomId);
        for (const f of this.config.restingFurniture) {
            addFurnitureToRoom(room, { ...f, anchor: "top-left" });
        }
        this.setDoorsOpen(true);
        return this.config.message;
    }

    private setDoorsOpen(open: boolean): void {
        const { roomId, otherRoomId } = this.config;
        setHiddenExitDoorOpen(this.getRoom(roomId), open, otherRoomId);
        setHiddenExitDoorOpen(this.getRoom(otherRoomId), open, roomId);
    }

    private removeTriggers(): void {
        const { roomId, otherRoomId, triggerIds } = this.config;
        removeInteractableById(this.getRoom(roomId), triggerIds.room);
        removeInteractableById(this.getRoom(otherRoomId), triggerIds.other);
    }
}
