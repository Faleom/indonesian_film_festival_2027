/**
 * Ink-dot cursor. Desktop only (fine pointer, hover, wide screen). The pointer
 * is the system cursor drawn as a small dot in the theme colour (an SVG cursor
 * image, motion.css), so it moves with zero lag.
 *
 * Dec 2026: the halftone ring that followed the pointer and the ink trail
 * behind it were removed. They felt laggy (most of all in Safari) and cost a
 * full-screen canvas layer.
 */
export interface CursorHandle {
  destroy(): void;
}

export function startCursor(): CursorHandle | undefined {
  const desktop = matchMedia('(hover: hover) and (pointer: fine) and (min-width: 1024px)').matches;
  if (!desktop) return undefined;
  const root = document.documentElement;
  root.classList.add('has-cursor');
  return {
    destroy() {
      root.classList.remove('has-cursor');
    },
  };
}
