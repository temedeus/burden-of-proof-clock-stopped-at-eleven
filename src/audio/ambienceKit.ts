import { getAudioContext, getSfxOutput } from "./audioContext";
import { isMuteSounds } from "../engine/Settings";
import type { Room } from "../world/Room";

/** Owns the timers and looping nodes of a running sound so `stop()` tears everything down. */
export class SoundLifetime {
    private timers = new Set<ReturnType<typeof setTimeout>>();
    private nodes: AudioScheduledSourceNode[] = [];

    after(ms: number, fn: () => void): void {
        const id = setTimeout(() => {
            this.timers.delete(id);
            fn();
        }, ms);
        this.timers.add(id);
    }

    /** Runs `fn` after each `delayMs()` until stopped. */
    repeat(delayMs: () => number, fn: () => void): void {
        this.after(delayMs(), () => {
            fn();
            this.repeat(delayMs, fn);
        });
    }

    track<T extends AudioScheduledSourceNode>(node: T): T {
        this.nodes.push(node);
        return node;
    }

    stop(): void {
        for (const id of this.timers) clearTimeout(id);
        this.timers.clear();
        for (const node of this.nodes) {
            try {
                node.stop();
            } catch {
                /* already stopped */
            }
        }
        this.nodes = [];
    }
}

/** Plays while the player is in a room it wants; restarts when the room changes. */
export abstract class RoomAmbience {
    private roomId: string | null = null;
    protected readonly life = new SoundLifetime();

    /** Call whenever the current room changes (or mute toggles). */
    syncForRoom(room: Room, enabled = true): void {
        if (isMuteSounds() || !enabled || !this.wantsRoom(room)) {
            this.stop();
            return;
        }
        if (this.roomId === room.id) return;
        this.stop();
        const ctx = getAudioContext();
        if (!ctx) return;
        this.roomId = room.id;
        this.start(ctx, room);
    }

    stop(): void {
        this.roomId = null;
        this.life.stop();
    }

    protected abstract wantsRoom(room: Room): boolean;
    protected abstract start(ctx: AudioContext, room: Room): void;
}

export function roomHasInteractable(room: Room, id: string): boolean {
    return room.interactables.some((obj) => obj.id === id || obj.spriteName === id);
}

/** Gain node feeding the shared SFX output. */
export function createBus(ctx: AudioContext, gain: number): GainNode {
    const bus = ctx.createGain();
    bus.gain.value = gain;
    bus.connect(getSfxOutput(ctx));
    return bus;
}

export interface NoiseBedSpec {
    seconds: number;
    gain: number;
    filter: { type: BiquadFilterType; frequency: number; q: number };
    /** Slow sine sweep of the filter frequency. */
    lfo: { rate: number; depth: number };
    fill(data: Float32Array): void;
}

/** Looping filtered noise bed. */
export function startNoiseBed(ctx: AudioContext, life: SoundLifetime, spec: NoiseBedSpec): void {
    const t = ctx.currentTime;

    const filter = ctx.createBiquadFilter();
    filter.type = spec.filter.type;
    filter.frequency.value = spec.filter.frequency;
    filter.Q.value = spec.filter.q;

    const lfo = life.track(ctx.createOscillator());
    lfo.frequency.value = spec.lfo.rate;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = spec.lfo.depth;
    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);
    lfo.start(t);

    const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * spec.seconds), ctx.sampleRate);
    spec.fill(buffer.getChannelData(0));
    const loop = life.track(ctx.createBufferSource());
    loop.buffer = buffer;
    loop.loop = true;
    loop.connect(filter);
    filter.connect(createBus(ctx, spec.gain));
    loop.start(t);
}

export interface NoiseBurstSpec {
    t: number;
    dur: number;
    peak: number;
    centerHz: number;
    q: number;
    attack: number;
    /** Sample envelope over normalised time `x` in [0, 1). */
    envelope(x: number): number;
    minSamples?: number;
    highpassHz?: number;
    tail?: number;
}

/** One-shot band-passed noise burst (crackle, hiss, splash). */
export function playNoiseBurst(ctx: AudioContext, dest: AudioNode, spec: NoiseBurstSpec): void {
    const { t, dur, peak } = spec;
    const count = Math.max(spec.minSamples ?? 8, Math.floor(ctx.sampleRate * dur));
    const buffer = ctx.createBuffer(1, count, ctx.sampleRate);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < count; i++) {
        samples[i] = (Math.random() * 2 - 1) * spec.envelope(i / count);
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = spec.centerHz;
    bp.Q.value = spec.q;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(peak, t + spec.attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    if (spec.highpassHz) {
        const hp = ctx.createBiquadFilter();
        hp.type = "highpass";
        hp.frequency.value = spec.highpassHz;
        noise.connect(hp);
        hp.connect(bp);
    } else {
        noise.connect(bp);
    }
    bp.connect(gain);
    gain.connect(dest);
    noise.start(t);
    noise.stop(t + dur + (spec.tail ?? 0.02));
}
