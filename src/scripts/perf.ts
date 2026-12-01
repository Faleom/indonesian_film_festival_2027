/**
 * Hidden performance check (Dec 2026, for the Safari stutter). Not linked
 * anywhere; for testing on real devices.
 *
 *   ?perf                      frame meter in the top-left corner
 *   ?perf&off=grain,3d,...     same, with suspects switched off
 *   ?perf=auto                 benchmark: scrolls this page once per setting
 *                              below (page reloads in between, ~2 min) and
 *                              shows a table to screenshot. Run it in Safari
 *                              and in Chrome/Opera on the same machine.
 *   ?perf=0                    back to normal
 *
 * Switches (comma separated):
 *   grain    film grain overlay           lenis    smooth scrolling (native scroll)
 *   3d       all WebGL scenes             ph       placeholder dot animation
 *   cursor   ink-dot cursor               rules    ink rules + wave edge
 *   reveals  scroll reveals (content shows straight away)
 *
 * The choice is kept for the browser tab (sessionStorage), so it survives
 * clicking around the site.
 */
const KEY = 'iff-perf';
const BENCH_KEY = 'iff-perf-bench';
const ALL = ['lenis', '3d', 'grain', 'ph', 'rules', 'cursor', 'reveals'];
const CONFIGS: { label: string; off: string[] }[] = [
  { label: 'everything on', off: [] },
  { label: 'no smooth scroll (Lenis)', off: ['lenis'] },
  { label: 'no 3D', off: ['3d'] },
  { label: 'no grain', off: ['grain'] },
  { label: 'no placeholder dots', off: ['ph'] },
  { label: 'no ink rules / wave', off: ['rules'] },
  { label: 'no ink-dot cursor', off: ['cursor'] },
  { label: 'no scroll reveals', off: ['reveals'] },
  { label: 'everything off', off: ALL },
  { label: 'everything on (again)', off: [] },
];
const SCROLL_MS = 5000;

interface Result {
  label: string;
  fps: number;
  p95: number;
  worst: number;
  hitches: number;
  frames: number;
}
interface Bench {
  i: number;
  path: string;
  results: Result[];
}

const session = {
  get(k: string) {
    try {
      return sessionStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k: string, v: string | null) {
    try {
      if (v === null) sessionStorage.removeItem(k);
      else sessionStorage.setItem(k, v);
    } catch {}
  },
};

function read(): { on: boolean; off: Set<string>; bench: Bench | null } {
  const q = new URLSearchParams(location.search);
  const mode = q.get('perf');
  if (mode === 'auto') {
    session.set(BENCH_KEY, JSON.stringify({ i: 0, path: location.pathname, results: [] } satisfies Bench));
    // Drop ?perf=auto from the address, or every reload would start over.
    history.replaceState(history.state, '', location.pathname + location.hash);
  } else if (q.has('perf')) {
    session.set(BENCH_KEY, null);
    session.set(KEY, mode === '0' ? null : (q.get('off') ?? ''));
  }
  let bench: Bench | null = null;
  try {
    bench = JSON.parse(session.get(BENCH_KEY) || 'null');
  } catch {}
  if (bench && bench.i < CONFIGS.length) return { on: true, off: new Set(CONFIGS[bench.i].off), bench };
  const raw = session.get(KEY);
  return { on: raw !== null, off: new Set((raw ?? '').split(',').map((s) => s.trim()).filter(Boolean)), bench: null };
}

const state = typeof location === 'undefined' ? { on: false, off: new Set<string>(), bench: null } : read();

/** True when ?perf&off=<name> (or the benchmark) switched this feature off. */
export const perfOff = (name: string) => state.off.has(name);

let hud: HTMLElement | undefined;
let raf = 0;

function makeBox(css: string) {
  const el = document.createElement('div');
  el.setAttribute('aria-hidden', 'true');
  el.style.cssText = 'position:fixed;z-index:10003;font:12px/1.4 ui-monospace,Menlo,monospace;color:#fff;background:rgb(0 0 0 / .82);' + css;
  document.body.append(el);
  return el;
}

/** Shows the frame meter (call on every page load; no-op unless ?perf). */
export function startPerfHud() {
  if (!state.on) return;
  document.documentElement.dataset.perfOff = [...state.off].join(' ');
  cancelAnimationFrame(raf);
  hud?.remove();
  hud = makeBox('left:8px;top:8px;padding:6px 8px;pointer-events:none;white-space:pre');
  if (state.bench) return void runBenchStep(state.bench);

  // Frame intervals over the last second: average fps, worst frame, and the
  // number of frames that missed 60 fps badly (> 25 ms, a visible hitch).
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
    const s = stats(times);
    hud!.textContent = `${s.fps.toFixed(0)} fps  worst ${s.worst.toFixed(0)} ms\nhitches ${s.hitches}/${s.frames}\n${off}`;
    hud!.style.background = s.fps < 50 || s.hitches > 3 ? 'rgb(150 0 0 / .85)' : 'rgb(0 0 0 / .78)';
    times = [];
  };
  raf = requestAnimationFrame(tick);
}

function stats(times: number[]) {
  const sorted = [...times].sort((a, b) => a - b);
  const total = times.reduce((a, b) => a + b, 0) || 1;
  return {
    fps: (times.length * 1000) / total,
    p95: sorted[Math.floor(sorted.length * 0.95)] ?? 0,
    worst: sorted[sorted.length - 1] ?? 0,
    hitches: times.filter((t) => t > 25).length,
    frames: times.length,
  };
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function runBenchStep(bench: Bench) {
  if (location.pathname !== bench.path) {
    session.set(BENCH_KEY, null);
    return;
  }
  const cfg = CONFIGS[bench.i];
  hud!.textContent = `benchmark ${bench.i + 1}/${CONFIGS.length}: ${cfg.label}\nhands off, please…`;
  history.scrollRestoration = 'manual';
  // Let the loading screen finish and the page settle.
  for (let t = 0; t < 150 && document.documentElement.dataset.loading; t++) await wait(100);
  await wait(2500);
  const lenis = (window as Window & { __iffLenis?: import('lenis').default }).__iffLenis;
  lenis?.scrollTo(0, { immediate: true, force: true });
  window.scrollTo(0, 0);
  await wait(500);

  const max = Math.max(0, Math.min(document.documentElement.scrollHeight - innerHeight, 9000));
  const times = await new Promise<number[]>((resolve) => {
    const out: number[] = [];
    let start = 0;
    let last = 0;
    if (lenis) lenis.scrollTo(max, { duration: SCROLL_MS / 1000, easing: (t: number) => t, force: true, lock: true });
    const tick = (now: number) => {
      if (!start) start = now;
      else out.push(now - last);
      last = now;
      const p = (now - start) / SCROLL_MS;
      if (!lenis) window.scrollTo(0, max * Math.min(1, p));
      if (p < 1) requestAnimationFrame(tick);
      else resolve(out);
    };
    requestAnimationFrame(tick);
  });

  bench.results.push({ label: cfg.label, ...stats(times) });
  bench.i++;
  if (bench.i < CONFIGS.length) {
    session.set(BENCH_KEY, JSON.stringify(bench));
    window.scrollTo(0, 0);
    location.reload();
    return;
  }
  session.set(BENCH_KEY, null);
  session.set(KEY, null);
  hud!.remove();
  showResults(bench);
}

function browserName() {
  const ua = navigator.userAgent;
  const pick = (re: RegExp, name: string) => (ua.match(re) ? `${name} ${ua.match(re)![1]}` : '');
  return (
    pick(/OPR\/([\d.]+)/, 'Opera') ||
    pick(/Edg\/([\d.]+)/, 'Edge') ||
    pick(/Firefox\/([\d.]+)/, 'Firefox') ||
    pick(/Chrome\/([\d.]+)/, 'Chrome') ||
    pick(/Version\/([\d.]+).*Safari/, 'Safari') ||
    ua
  );
}

function showResults(bench: Bench) {
  const base = bench.results[0]?.fps ?? 0;
  const rows = bench.results
    .map((r, i) => {
      const gain = i > 0 && r.label !== 'everything on (again)' ? r.fps - base : 0;
      const bad = r.fps < 50 || r.hitches > 10;
      return `<tr style="color:${bad ? '#ff8a80' : '#b9f6ca'}"><td>${r.label}</td><td>${r.fps.toFixed(0)}</td><td>${r.p95.toFixed(0)}</td><td>${r.worst.toFixed(0)}</td><td>${r.hitches}/${r.frames}</td><td>${gain > 2 ? '+' + gain.toFixed(0) : ''}</td></tr>`;
    })
    .join('');
  const capped = bench.results.find((r) => r.label === 'everything off');
  const note =
    capped && capped.fps < 40
      ? '<p style="color:#ffd54f">Even with everything off it runs under 40 fps: the browser itself is capping frames (Mac Low Power Mode? on battery?).</p>'
      : '';
  const box = makeBox(
    'left:50%;top:50%;transform:translate(-50%,-50%);width:min(94vw,40rem);max-height:90vh;overflow:auto;padding:16px 18px;border:2px solid #fff;font-size:13px',
  );
  box.removeAttribute('aria-hidden');
  box.innerHTML = `<strong style="font-size:15px">IFF scroll benchmark</strong>
    <p style="margin:.4em 0 .8em">${browserName()} · page ${bench.path} · ${innerWidth}×${innerHeight} @${devicePixelRatio}x · ${navigator.hardwareConcurrency || '?'} cores</p>
    <table style="width:100%;border-collapse:collapse;text-align:left">
      <thead><tr style="color:#aaa"><th>setting</th><th>fps</th><th>p95 ms</th><th>worst</th><th>hitches</th><th>gain</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
    ${note}
    <p style="color:#aaa;margin:.8em 0 0">Screenshot this and send it. Hitches = frames over 25 ms. Gain = fps better than "everything on".</p>
    <button type="button" style="margin-top:.8em;font:inherit;padding:4px 10px;cursor:pointer">Close</button>`;
  box.querySelector('button')!.addEventListener('click', () => box.remove());
}
