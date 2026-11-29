import { getAudioContext } from "./audioContext";
import { createBus, playNoiseBurst, roomHasInteractable, RoomAmbience, startNoiseBed } from "./ambienceKit";
import type { Room } from "../world/Room";

/** Crackles use their own bus so they read over the quiet bed */
const CRACKLE_BUS_GAIN = 0.09;

const crackleEnvelope = (x: number) => Math.exp(-x / 0.22);

/** Subtle looping fireplace crackle in rooms with a fireplace; `syncForRoom(room, false)` silences a dead fire. */
export class FireplaceAmbience extends RoomAmbience {
    private crackleBus: GainNode | null = null;

    protected wantsRoom(room: Room): boolean {
        return roomHasInteractable(room, "fireplace");
    }

    protected start(ctx: AudioContext): void {
        startNoiseBed(ctx, this.life, {
            seconds: 3,
            gain: 0.01,
            filter: { type: "lowpass", frequency: 480, q: 0.35 },
            lfo: { rate: 0.12, depth: 60 },
            fill: (data) => {
                let last = 0;
                for (let i = 0; i < data.length; i++) {
                    last = (last + (Math.random() * 2 - 1) * 0.2) * 0.98;
                    data[i] = last;
                }
            }
        });
        this.crackleBus = createBus(ctx, CRACKLE_BUS_GAIN);

        this.life.after(120, () => this.playCrackle(1));
        // Irregular bursts of crackles, not a steady tick
        this.life.repeat(
            () => 280 + Math.random() * 1100,
            () => {
                this.playCrackle();
                if (Math.random() < 0.55) this.life.after(25 + Math.random() * 70, () => this.playCrackle(0.9));
                if (Math.random() < 0.25) this.life.after(90 + Math.random() * 120, () => this.playCrackle(0.75));
                if (Math.random() < 0.15) this.life.after(180 + Math.random() * 200, () => this.playCrackle(0.6));
            }
        );
    }

    private playCrackle(volumeScale = 1): void {
        const ctx = getAudioContext();
        const bus = this.crackleBus;
        if (!ctx || !bus) return;

        const t = ctx.currentTime;
        const dur = 0.04 + Math.random() * 0.12;
        const peak = (0.45 + Math.random() * 0.45) * volumeScale;
        const layer = (dur: number, peak: number, centerHz: number, q: number) =>
            playNoiseBurst(ctx, bus, { t, dur, peak, centerHz, q, attack: 0.004, envelope: crackleEnvelope, tail: 0.01 });

        layer(dur, peak, 1200 + Math.random() * 1400, 1.2);
        if (Math.random() > 0.35) layer(dur * 0.7, peak * 0.55, 2800 + Math.random() * 2000, 0.8);
        if (Math.random() > 0.6) layer(0.012 + Math.random() * 0.02, peak * 0.7, 3500 + Math.random() * 1500, 2.5);
    }
}

export const fireplaceAmbience = new FireplaceAmbience();
