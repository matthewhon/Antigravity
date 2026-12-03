import { flushSync } from 'react-dom';

/**
 * Wraps a synchronous SPA navigation or tab update in the View Transitions API
 * when supported and motion is not reduced. Routes focus to #main-content
 * after completion for keyboard and screen-reader accessibility.
 */
export function runViewTransition(update: () => void, focusTargetId?: string): void {
  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const routeFocus = () => {
    if (!focusTargetId) return;
    const el = document.getElementById(focusTargetId);
    if (el) el.focus({ preventScroll: true });
  };

  if (typeof document === 'undefined' || !('startViewTransition' in document) || prefersReducedMotion) {
    update();
    requestAnimationFrame(routeFocus);
    return;
  }

  const transition = (document as Document & {
    startViewTransition: (cb: () => void) => { finished: Promise<void> };
  }).startViewTransition(() => {
    flushSync(() => {
      update();
    });
  });

  transition.finished.catch(() => {}).finally(routeFocus);
}
