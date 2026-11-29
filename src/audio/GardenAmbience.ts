import { getAudioContext, getSfxOutput } from "./audioContext";
import { createBus, playNoiseBurst, roomHasInteractable, RoomAmbience, startNoiseBed } from "./ambienceKit";
import type { Room } from "../world/Room";

const FOUNTAIN_SPLASH_BUS_GAIN = 0.06;
const BIRD_GAIN = 0.085;

const OUTDOOR_ROOM_IDS = new Set(["garden", "courtyard", "stable"]);

const splashEnvelope = (x: number) => Math.exp(-x / 0.25);

/** Fountain trickle in rooms with a fountain, random bird chirps outdoors. */
export class GardenAmbience extends RoomAmbience {
    private splashBus: GainNode | null = null;

    protected wantsRoom(room: Room): boolean {
        return roomHasInteractable(room, "fountain") || OUTDOOR_ROOM_IDS.has(room.id);
    }

    protected start(ctx: AudioContext, room: Room): void {
        if (roomHasInteractable(room, "fountain")) this.startFountain(ctx);
        if (OUTDOOR_ROOM_IDS.has(room.id)) {
            this.life.repeat(
                () => 1200 + Math.random() * 5000,
                () => {
                    this.playBirdChirp();
                    if (Math.random() < 0.4) this.life.after(120 + Math.random() * 280, () => this.playBirdChirp(0.85));
                }
            );
        }
    }

    private startFountain(ctx: AudioContext): void {
        startNoiseBed(ctx, this.life, {
            seconds: 4,
            gain: 0.014,
            filter: { type: "bandpass", frequency: 520, q: 0.4 },
            lfo: { rate: 0.18, depth: 140 },
            fill: (data) => {
                let last = 0;
                for (let i = 0; i < data.length; i++) {
                    last = (last + (Math.random() * 2 - 1) * 0.15) * 0.992;
                    data[i] = last * (0.7 + 0.3 * Math.sin((i / data.length) * Math.PI * 8));
                }
            }
        });
        this.splashBus = createBus(ctx, FOUNTAIN_SPLASH_BUS_GAIN);

        this.life.after(200, () => this.playSplash(0.85));
        this.life.repeat(
            () => 400 + Math.random() * 1400,
            () => {
                this.playSplash();
                if (Math.random() < 0.35) this.life.after(40 + Math.random() * 80, () => this.playSplash(0.7));
            }
        );
    }

    private playSplash(volumeScale = 1): void {
        const ctx = getAudioContext();
        const bus = this.splashBus;
        if (!ctx || !bus) return;

        const t = ctx.currentTime;
        const dur = 0.05 + Math.random() * 0.1;
        const peak = (0.25 + Math.random() * 0.35) * volumeScale;
        const layer = (dur: number, peak: number, centerHz: number, q: number) =>
            playNoiseBurst(ctx, bus, { t, dur, peak, centerHz, q, attack: 0.006, envelope: splashEnvelope });

        layer(dur, peak, 900 + Math.random() * 600, 0.9);
        if (Math.random() > 0.5) layer(dur * 0.6, peak * 0.5, 1800 + Math.random() * 800, 1.2);
    }

    private playBirdChirp(volumeScale = 1): void {
        const ctx = getAudioContext();
        if (!ctx) return;

        const t = ctx.currentTime;
        const noteCount = 2 + Math.floor(Math.random() * 3);
        let at = t;
        const baseHz = 1100 + Math.random() * 1000;

        const toneFilter = ctx.createBiquadFilter();
        toneFilter.type = "lowpass";
        toneFilter.frequency.value = 2100 + Math.random() * 500;
        toneFilter.Q.value = 0.45;
        toneFilter.connect(getSfxOutput(ctx));

        for (let i = 0; i < noteCount; i++) {
            const osc = ctx.createOscillator();
            osc.type = "sine";
            const mult = 1 + (Math.random() - 0.5) * 0.25;
            osc.frequency.value = baseHz * mult * (i > 0 ? 1.08 + Math.random() * 0.14 : 1);

            const gain = ctx.createGain();
            const dur = 0.06 + Math.random() * 0.1;
            const attack = 0.02 + Math.random() * 0.02;
            const peak = BIRD_GAIN * volumeScale * (0.65 + Math.random() * 0.25);
            gain.gain.setValueAtTime(0.0001, at);
            gain.gain.linearRampToValueAtTime(peak, at + attack);
            gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);

            osc.connect(gain);
            gain.connect(toneFilter);
            osc.start(at);
            osc.stop(at + dur + 0.03);

            at += dur * 0.5 + 0.04 + Math.random() * 0.1;
        }
    }
}

export const gardenAmbience = new GardenAmbience();
