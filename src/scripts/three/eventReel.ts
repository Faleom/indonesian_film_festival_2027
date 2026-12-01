/**
 * Event hero reel (EventHero3D.astro): native horizontal scrolling drives the
 * 3D scene, so vertical page scrolling stays free. The arrow buttons and
 * arrow / Home / End keys move it one screen at a time. data-at on the reel
 * (start | mid | end) hides the arrow that has nowhere to go.
 */
function initEventReels() {
  document.querySelectorAll<HTMLElement>('[data-event-reel]').forEach((reel) => {
    if (reel.dataset.ready) return;
    reel.dataset.ready = 'true';
    const scroll = reel.querySelector<HTMLElement>('[data-event-scroll]');
    if (!scroll) return;
    const max = () => Math.max(0, scroll.scrollWidth - scroll.clientWidth);
    const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
    const move = (left: number) => scroll.scrollTo({ left: Math.max(0, Math.min(max(), left)), behavior: reduce() ? 'instant' : 'smooth' });
    const step = (dir: 1 | -1) => move(scroll.scrollLeft + dir * scroll.clientWidth);

    let queued = false;
    const mark = () => {
      queued = false;
      const x = scroll.scrollLeft;
      reel.dataset.at = x <= 4 ? 'start' : x >= max() - 4 ? 'end' : 'mid';
    };
    scroll.addEventListener('scroll', () => !queued && (queued = true) && requestAnimationFrame(mark), { passive: true });
    mark();

    reel.querySelector('[data-reel-prev]')?.addEventListener('click', () => step(-1));
    reel.querySelector('[data-reel-next]')?.addEventListener('click', () => step(1));
    scroll.addEventListener('keydown', (event) => {
      if (event.target !== scroll) return;
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        event.preventDefault();
        step(event.key === 'ArrowRight' ? 1 : -1);
      }
      if (event.key === 'Home' || event.key === 'End') {
        event.preventDefault();
        move(event.key === 'Home' ? 0 : max());
      }
    });
  });
}
document.addEventListener('astro:page-load', initEventReels);
