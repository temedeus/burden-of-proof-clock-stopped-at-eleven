import type { NPC } from "../entities/NPC";
import type { Player } from "../entities/Player";
import type { Room } from "../world/Room";
import { TILE_SIZE } from "../world/constants";
import { MurdererStruggle } from "../systems/MurdererStruggle";
import type { Difficulty } from "../systems/MurdererChaseController";
import { talkSounds } from "../audio/TalkSounds";
import { drawStruggleMeter } from "../render/GameHud";
import { shouldShowTouchControls } from "./platform";

/** Meter title when no special finish applies. */
const PLAIN_SHOVE_TITLE = "Push him off!";

/**
 * A special way to end a won struggle (into the fire, out the window, ...).
 * The first one that `applies()` names the meter and runs on success.
 */
export interface StruggleFinisher {
    title: string;
    applies(): boolean;
    /** Shove him off first, then run with the fall direction. */
    shoveFirst?: boolean;
    /** Returns false to fall back to a plain shove. */
    run(murderer: NPC, fallSign: number): boolean;
}

/** What the director needs from `Game`. */
export interface StruggleHost {
    player(): Player;
    currentRoom(): Room;
    getMurderer(): NPC | null;
    actionPressed(): boolean;
    /** Checked in order; see `StruggleFinisher`. */
    finishers(): readonly StruggleFinisher[];
    /** The struggle meter takes over the frame. */
    onBegin(): void;
    /** The detective lost: stabbed. */
    onLost(): void;
    /** Shoved off and stunned; back to free roam. */
    onShovedOff(): void;
}

/**
 * The murderer catching the detective (finale chase or a room scare): mash the
 * action key to fill the meter, then shove him off or finish him off.
 */
export class StruggleDirector {
    /** Meter, stun length and the post-shove catch cooldown. */
    readonly meter: MurdererStruggle;

    constructor(difficulty: Difficulty, private readonly host: StruggleHost) {
        this.meter = new MurdererStruggle(difficulty);
    }

    /** Can a chasing murderer catch the detective right now (not in cooldown)? */
    canCatch(): boolean {
        return this.meter.canCatch();
    }

    begin(murderer: NPC): void {
        talkSounds.stopDialogue();
        murderer.setChasing(false);
        this.meter.start();
        this.host.onBegin();
    }

    update(dt: number): void {
        if (this.host.actionPressed()) this.meter.press();

        const result = this.meter.tick(dt);
        if (result === "fail") {
            this.host.onLost();
            return;
        }
        if (result !== "success") return;

        const murderer = this.host.getMurderer();
        if (!murderer) {
            this.host.onShovedOff();
            return;
        }
        const finisher = this.activeFinisher();
        if (finisher && !finisher.shoveFirst && finisher.run(murderer, 0)) return;
        const fallSign = this.shoveAway(murderer);
        if (finisher?.shoveFirst && finisher.run(murderer, fallSign)) return;
        murderer.stun(this.meter.stunSeconds, fallSign);
        this.meter.beginCatchCooldown();
        this.host.onShovedOff();
    }

    /** The mash meter, titled by the finish on offer (screen space). */
    drawHud(ctx: CanvasRenderingContext2D): void {
        drawStruggleMeter(
            ctx,
            this.meter.progress,
            shouldShowTouchControls(),
            this.activeFinisher()?.title ?? PLAIN_SHOVE_TITLE
        );
    }

    private activeFinisher(): StruggleFinisher | undefined {
        return this.host.finishers().find((f) => f.applies());
    }

    /** Shoves the murderer away; returns tip direction for the fall animation. */
    private shoveAway(murderer: NPC): number {
        const player = this.host.player();
        const px = player.x + player.width / 2;
        const py = player.y + player.height / 2;
        const mx = murderer.x + murderer.width / 2;
        const my = murderer.y + murderer.height / 2;
        let dx = mx - px;
        let dy = my - py;
        const len = Math.hypot(dx, dy) || 1;
        dx /= len;
        dy /= len;
        // Full shove, or as far as the room allows (never into furniture or walls)
        const map = this.host.currentRoom().map;
        for (let shove = TILE_SIZE * 1.5; shove > 0; shove -= TILE_SIZE / 4) {
            const x = murderer.x + dx * shove;
            const y = murderer.y + dy * shove;
            if (!murderer.wouldCollideAt(x, y, map)) {
                murderer.x = x;
                murderer.y = y;
                break;
            }
        }
        return dx >= 0 ? 1 : -1;
    }
}
