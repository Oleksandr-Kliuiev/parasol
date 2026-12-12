const origins = new WeakMap<HTMLElement, HTMLElement>();

// Cards above the target may finish loading after a keyboard jump. Keep the destination
// visible until the person moves on, including when loading moves it below the fold.
function followLayout(target: HTMLElement) {
  if (typeof ResizeObserver === 'undefined') return;
  const observer = new ResizeObserver(() => {
    if (!target.isConnected || document.activeElement !== target) return stop();
    const bounds = target.getBoundingClientRect();
    if (bounds.top < 0 || bounds.top > window.innerHeight - 110) target.scrollIntoView?.({ block: 'start' });
  });
  const events = ['keydown', 'wheel', 'pointerdown', 'touchstart'] as const;
  function stop() {
    observer.disconnect();
    window.clearTimeout(timer);
    for (const event of events) document.removeEventListener(event, stop, true);
    target.removeEventListener('blur', stop);
  }
  const timer = window.setTimeout(stop, 5000);
  for (const event of events) document.addEventListener(event, stop, { capture: true, passive: true });
  target.addEventListener('blur', stop);
  observer.observe(document.body);
  observer.observe(target.closest('main') ?? document.documentElement);
  observer.observe(target);
}

export function jumpTo(id: string) {
  const target = document.getElementById(id);
  if (!target) return;
  if (document.activeElement instanceof HTMLElement) origins.set(target, document.activeElement);
  target.focus({ preventScroll: true });
  target.scrollIntoView?.({ block: 'start' });
  followLayout(target);
}

export function jumpBack(id: string) {
  const section = document.getElementById(id);
  const previous = section && origins.get(section);
  const target = previous?.isConnected && previous !== document.body ? previous :
    document.querySelector<HTMLElement>('[data-jump-to="' + id + '"]');
  target?.focus({ preventScroll: true });
  target?.scrollIntoView?.({ block: 'center' });
}
