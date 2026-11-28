/** Tiny beeps for scan feedback (no audio files needed, works offline). */
let ctx: AudioContext | null = null;
export function beep(kind: "ok" | "error" = "ok") {
  try {
    ctx ??= new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = "square";
    o.frequency.value = kind === "ok" ? 1760 : 220;
    g.gain.value = 0.04;
    o.connect(g).connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + (kind === "ok" ? 0.07 : 0.25));
  } catch { /* audio not available */ }
}
