import { useEffect } from 'react';

const idleDelay = 700;

export function useScrollbars() {
  useEffect(() => {
    const timeouts = new Map<Element, number>();

    function showScrollbar(event: Event) {
      const target = event.target;
      if (!(target instanceof Element) || !target.closest('.workspace')) return;

      target.setAttribute('data-scrolling', '');
      window.clearTimeout(timeouts.get(target));
      timeouts.set(
        target,
        window.setTimeout(() => {
          target.removeAttribute('data-scrolling');
          timeouts.delete(target);
        }, idleDelay),
      );
    }

    document.addEventListener('scroll', showScrollbar, { capture: true, passive: true });
    return () => {
      document.removeEventListener('scroll', showScrollbar, true);
      for (const [target, timeout] of timeouts) {
        window.clearTimeout(timeout);
        target.removeAttribute('data-scrolling');
      }
    };
  }, []);
}
