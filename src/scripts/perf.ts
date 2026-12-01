/**
 * Hidden performance check (Dec 2026, for the Safari stutter). Not linked
 * anywhere; for testing on real devices.
 *
 *   ?perf                      frame meter in the top-left corner
 *   ?perf&off=grain,3d,...     same, with suspects switched off
 *   ?perf=0                    back to normal
 *
 * Switches (comma separated):
 *   grain    film grain overlay           lenis    smooth scrolling (native scroll)
 *   3d       all WebGL scenes             ph       placeholder dot animation
 *   cursor   ink cursor + trail           rules    ink rules + wave edge
 *   reveals  scroll reveals (content shows straight away)
 *
 * The choice is kept for the browser tab (sessionStorage), so it survives
 * clicking around the site.
 */
const KEY = 'iff-perf';

function read(): { on: boolean; off: Set<string> } {
  let raw: string | null = null;
  try {
    const q = new URLSearchParams(location.search);
    if (q.has('perf')) {
      raw = q.get('perf') === '0' ? null : (q.get('off') ?? '');
      if (raw === null) sessionStorage.removeItem(KEY);
      else sessionStorage.setItem(KEY, raw);
    } else raw = sessionStorage.getItem(KEY);
  } catch {}
  return { on: raw !== null, off: new Set((raw ?? '').split(',').map((s) => s.trim()).filter(Boolean)) };
}

const state = typeof location === 'undefined' ? { on: false, off: new Set<string>() } : read();

/** True when ?perf&off=<name> switched this feature off. */
export const perfOff = (name: string) => state.off.has(name);

let hud: HTMLElement | undefined;
let raf = 0;

/** Shows the frame meter (call on every page load; no-op unless ?perf). */
export function startPerfHud() {
  if (!state.on) return;
  document.documentElement.dataset.perfOff = [...state.off].join(' ');
  cancelAnimationFrame(raf);
  hud?.remove();
  hud = document.createElement('div');
  hud.setAttribute('aria-hidden', 'true');
  hud.style.cssText =
    'position:fixed;left:8px;top:8px;z-index:10003;padding:6px 8px;font:12px/1.35 ui-monospace,monospace;' +
    'color:#fff;background:rgb(0 0 0 / .78);pointer-events:none;white-space:pre';
  document.body.append(hud);

  // Frame intervals over the last second: average fps, worst frame, and the
  // share of frames that missed 60 fps badly (> 25 ms, a visible hitch).
  let last = 0;
  let times: number[] = [];
  let shown = 0;
  const off = state.off.size ? `off: ${[...state.off].join(', ')}` : 'off: (nothing)';
  const tick = (now: number) => {
    raf = requestAnimationFrame(tick);
    if (last) times.push(now - last);
    last = now;
    if (now - shown < 1000 || !times.length) return;
    shown = now;
    const total = times.reduce((a, b) => a + b, 0);
    const fps = (times.length * 1000) / total;
    const worst = Math.max(...times);
    const janky = times.filter((t) => t > 25).length;
    hud!.textContent = `${fps.toFixed(0)} fps  worst ${worst.toFixed(0)} ms\nhitches ${janky}/${times.length}\n${off}`;
    hud!.style.background = fps < 50 || janky > 3 ? 'rgb(150 0 0 / .85)' : 'rgb(0 0 0 / .78)';
    times = [];
  };
  raf = requestAnimationFrame(tick);
}
