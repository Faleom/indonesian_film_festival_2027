/** Native horizontal scrolling keeps vertical navigation free for page content. */
function initEventReels() {
  document.querySelectorAll<HTMLElement>('[data-event-reel]').forEach((reel) => {
    if (reel.dataset.ready) return;
    reel.dataset.ready = 'true';
    const scroll = reel.querySelector<HTMLElement>('[data-event-scroll]')!;
    const move = (left: number) => scroll.scrollTo({ left, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
    reel.querySelectorAll('[data-animation-open]').forEach((button) => button.addEventListener('click', () => {
      move(Math.min(scroll.scrollWidth - scroll.clientWidth, scroll.scrollLeft + scroll.clientWidth));
      scroll.focus({ preventScroll: true });
    }));
    reel.querySelector('[data-animation-back]')?.addEventListener('click', () => move(0));
    reel.querySelector('[data-animation-next]')?.addEventListener('click', () => move(Math.min(scroll.scrollWidth - scroll.clientWidth, scroll.scrollLeft + scroll.clientWidth)));
    scroll.addEventListener('keydown', (event) => {
      if (event.target !== scroll) return;
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        event.preventDefault();
        move(scroll.scrollLeft + (event.key === 'ArrowRight' ? 1 : -1) * scroll.clientWidth);
      }
      if (event.key === 'Home' || event.key === 'End') {
        event.preventDefault();
        move(event.key === 'Home' ? 0 : scroll.scrollWidth - scroll.clientWidth);
      }
    });
  });
}
document.addEventListener('astro:page-load', initEventReels);
