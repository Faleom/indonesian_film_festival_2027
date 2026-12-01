/**
 * GSAP + ScrollTrigger + Lenis, loaded only when motion is on.
 * start() runs on every page load, stop() before every page swap.
 */
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SplitText } from 'gsap/SplitText';
import Lenis from 'lenis';
import 'lenis/dist/lenis.css';
import { buildReveal, type RevealHandle } from './reveals';
import { startCursor, type CursorHandle } from './cursor';
import { clippingTilt, foldingAccordions, inkWipes, marquees, reprint, scrollDots } from './effects';
import { inkRules } from './inkRule';
import { waveEdges } from './waveEdge';
import { perfOff } from '../perf';

gsap.registerPlugin(ScrollTrigger, SplitText);

let lenis: Lenis | undefined;
let cursor: CursorHandle | undefined;
const reveals = new Map<HTMLElement, RevealHandle>();
let cleanups: (() => void)[] = [];
const raf = (time: number) => lenis?.raf(time * 1000);
let refreshTimer: number | undefined;

/** Accordions and other height changes move trigger positions. */
const onToggle = () => {
  window.clearTimeout(refreshTimer);
  refreshTimer = window.setTimeout(() => ScrollTrigger.refresh(), 50);
};

/**
 * In-page anchor links (#id) scroll with Lenis. Capture phase, so the
 * page-transition router doesn't also handle them and fight the smooth scroll.
 */
const onAnchorClick = (e: MouseEvent) => {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
  const link = (e.target as Element | null)?.closest?.('a[href^="#"]');
  const id = link?.getAttribute('href')?.slice(1);
  const target = id ? document.getElementById(id) : null;
  if (!lenis || !target) return;
  e.preventDefault();
  lenis.scrollTo(target);
  history.replaceState(history.state, '', `#${id}`);
};

/** @param navigated true after a client-side page transition (it already printed the theme). */
export function start({ navigated = false } = {}) {
  stop();

  // Smooth scroll, driven by GSAP's ticker so ScrollTrigger stays in sync.
  // ?perf&off=lenis (scripts/perf.ts): native scrolling, for comparison.
  if (!perfOff('lenis')) {
    lenis = new Lenis({ autoRaf: false, lerp: 0.12 });
    lenis.on('scroll', ScrollTrigger.update);
  }
  (window as Window & { __iffLenis?: Lenis }).__iffLenis = lenis; // ?perf=auto (scripts/perf.ts)
  // First in the ticker (prioritize): the 3D scenes tick later in the same
  // frame (post.ts frameLoop) and must see this frame's scroll position.
  gsap.ticker.add(raf, false, true);
  gsap.ticker.lagSmoothing(0);

  if (!perfOff('reveals')) document.querySelectorAll<HTMLElement>('[data-reveal]').forEach((el) => {
    const handle = buildReveal(el);
    if (handle) reveals.set(el, handle);
  });

  document.addEventListener('toggle', onToggle, true);
  document.addEventListener('click', onAnchorClick, true);
  if (!perfOff('cursor')) cursor = startCursor();
  const none = () => () => {};
  cleanups = [
    perfOff('ph') ? none() : scrollDots(),
    clippingTilt(),
    foldingAccordions(),
    marquees(lenis),
    reprint(navigated),
    perfOff('rules') ? none() : inkRules(lenis),
    perfOff('rules') ? none() : waveEdges(lenis),
    inkWipes(),
  ];
  ScrollTrigger.refresh();
}

export function stop() {
  reveals.forEach((r) => r.kill());
  reveals.clear();
  cleanups.forEach((c) => c());
  cleanups = [];
  ScrollTrigger.getAll().forEach((t) => t.kill());
  document.removeEventListener('toggle', onToggle, true);
  document.removeEventListener('click', onAnchorClick, true);
  gsap.ticker.remove(raf);
  lenis?.destroy();
  lenis = undefined;
  cursor?.destroy();
  cursor = undefined;
}

/** Re-runs an element's reveal from the start (styleguide demos). */
export function replay(el: HTMLElement) {
  reveals.get(el)?.kill();
  const handle = buildReveal(el, { immediate: true });
  if (handle) reveals.set(el, handle);
}
