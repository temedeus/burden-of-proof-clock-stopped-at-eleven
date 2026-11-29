import { getAudioContext } from "./audioContext";
import { createBus, playNoiseBurst, roomHasInteractable, RoomAmbience, startNoiseBed } from "./ambienceKit";
import type { Room } from "../world/Room";

const HISS_BUS_GAIN = 0.07;

const hissEnvelope = (x: number) => Math.sin(x * Math.PI);

/**
 * Soft pan sizzle in rooms with kitchen stoves, plus louder hiss bursts
 * on a ~2–3s cadence (aligned with pan-flip timing).
 */
export class KitchenAmbience extends RoomAmbience {
    private hissBus: GainNode | null = null;

    protected wantsRoom(room: Room): boolean {
        return roomHasInteractable(room, "kitchen_stove");
    }

    protected start(ctx: AudioContext): void {
        startNoiseBed(ctx, this.life, {
            seconds: 2.5,
            gain: 0.018,
            filter: { type: "bandpass", frequency: 4200, q: 0.55 },
            lfo: { rate: 0.18, depth: 400 },
            fill: (data) => {
                for (let i = 0; i < data.length; i++) {
                    // Slight high-end emphasis via sample shaping
                    const n = Math.random() * 2 - 1;
                    data[i] = n * (0.55 + 0.45 * Math.abs(n));
                }
            }
        });
        this.hissBus = createBus(ctx, HISS_BUS_GAIN);

        this.life.after(200, () => this.playHiss(1));
        this.life.repeat(
            () => 2000 + Math.random() * 1100,
            () => {
                this.playHiss();
                // Second pan on another burner
                if (Math.random() < 0.65) this.life.after(180 + Math.random() * 280, () => this.playHiss(0.75));
            }
        );
    }

    private playHiss(volumeScale = 1): void {
        const ctx = getAudioContext();
        const bus = this.hissBus;
        if (!ctx || !bus) return;

        const t = ctx.currentTime;
        const dur = 0.22 + Math.random() * 0.28;
        const peak = (0.55 + Math.random() * 0.4) * volumeScale;
        const layer = (at: number, dur: number, peak: number, centerHz: number, q: number) =>
            playNoiseBurst(ctx, bus, {
                t: at,
                dur,
                peak,
                centerHz,
                q,
                attack: 0.03,
                envelope: hissEnvelope,
                minSamples: 32,
                highpassHz: 1200
            });

        layer(t, dur, peak, 3800 + Math.random() * 1800, 0.7);
        // Brighter spit
        layer(t + 0.02, dur * 0.65, peak * 0.45, 6200 + Math.random() * 1600, 1.1);
        // Lower fry undercurrent
        if (Math.random() > 0.35) layer(t, dur * 1.1, peak * 0.25, 1800 + Math.random() * 800, 0.5);
    }
}

export const kitchenAmbience = new KitchenAmbience();
