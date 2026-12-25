// @ts-nocheck It is checked where it comes from.
/**
 * A copy. Change the source, then run: node scripts/sync-copies.mjs
 * Source: src/lib/pace.ts of the Bedrock app, as of 2026-12-25
 * sha256: 30ca303cce4a8241cc3b1b0d1c0f948eef54032ddef7b25948361581a76252b3
 */
export type StreamSpeed = 'instant' | 'smooth' | 'typewriter';

/**
 * Shows streamed text at the chosen speed and groups updates, so a long answer does not redraw for every token. It is
 * for the eye only: timings are taken where the text arrives, before this.
 */
export function createPacer(speed: () => StreamSpeed, show: (text: string) => void, frameMs = 50) {
  let target = '';
  let shown = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const tick = () => {
    timer = null;
    const left = target.length - shown;
    if (left <= 0) return;
    const s = speed();
    // Typewriter still catches up when far behind, so it never holds a finished answer back for long
    const n = s === 'instant' ? left : s === 'smooth' ? Math.max(8, Math.ceil(left / 4)) : Math.max(3, Math.ceil(left / 40));
    shown = Math.min(target.length, shown + n);
    // Never cut a character in two
    const c = target.charCodeAt(shown - 1);
    if (c >= 0xd800 && c <= 0xdbff && shown < target.length) shown++;
    show(target.slice(0, shown));
    if (shown < target.length) timer = setTimeout(tick, frameMs);
  };
  const stop = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };
  return {
    push(text: string) {
      target = text;
      timer ??= setTimeout(tick, frameMs);
    },
    stop,
    reset() {
      stop();
      target = '';
      shown = 0;
    },
  };
}
export type Pacer = ReturnType<typeof createPacer>;
