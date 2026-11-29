// Easings clamp their input to [0, 1].

export function clamp01(t: number): number {
    return Math.max(0, Math.min(1, t));
}

export function smoothstep(t: number): number {
    const x = clamp01(t);
    return x * x * (3 - 2 * x);
}

/** Smoothstep of `t` across the window `[from, to]`. */
export function ramp(t: number, from: number, to: number): number {
    return smoothstep((t - from) / (to - from));
}

export function easeOutQuad(t: number): number {
    const u = 1 - clamp01(t);
    return 1 - u * u;
}

export function easeInOutQuad(t: number): number {
    const x = clamp01(t);
    return x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2;
}

export function easeInCubic(t: number): number {
    const x = clamp01(t);
    return x * x * x;
}

export function easeOutCubic(t: number): number {
    const u = 1 - clamp01(t);
    return 1 - u * u * u;
}

export function easeInOutCubic(t: number): number {
    const x = clamp01(t);
    return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
}
