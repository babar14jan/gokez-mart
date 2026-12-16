/**
 * The launch splash (the static overlay in index.html).
 *
 * The overlay is part of the document, not React, so it can be on screen
 * before the app bundle is even parsed. This module is the single place that
 * takes it down again, so the fade-out cannot drift between the normal path
 * (the app finished loading) and the failure path (the network check failed
 * and the offline overlay needs the screen).
 *
 * The splash is always removed by an explicit call, never by a timer that
 * decides for itself. The app waits for this minimum window AND for the first
 * screen to be ready, so the catalog/images can load behind the animation and
 * the overlay still never outlives the load.
 */

/** No fade: once the hold and the load are done, the overlay goes straight away. */
const FADE_MS = 0;

/** Remove on the next tick so .is-leaving can release pointer events first. */
const REMOVE_DELAY_MS = FADE_MS;

/**
 * Minimum splash hold so the brand/slogan is readable. The splash still waits
 * longer if the app isn't ready yet (handoff happens at max(hold, load-ready)).
 */
export const MIN_SPLASH_MS = 3200;

/**
 * Drop the launch-only canvas flag.
 *
 * The theme colour is owned by App.tsx outside the splash. The second splash
 * phase temporarily forces the canvas and status bar white, so this restores
 * whatever they held before that phase began.
 */
function releaseCanvas(): void {
  const root = document.documentElement;
  root.classList.remove('splash-active', 'splash-products-phase');
  const splashState = window as unknown as { __splashRootBg?: string; __splashThemeColor?: string };
  if (splashState.__splashRootBg !== undefined) {
    root.style.backgroundColor = splashState.__splashRootBg;
    splashState.__splashRootBg = undefined;
  }
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta && splashState.__splashThemeColor !== undefined) {
    meta.setAttribute('content', splashState.__splashThemeColor);
    splashState.__splashThemeColor = undefined;
  }
}

/**
 * Hold the splash while a build swap is in flight.
 *
 * The launch splash is the one thing on screen that does not belong to the
 * build being swapped out, so it is the natural cover for the swap: the
 * customer sees the splash, the new worker activates underneath it, and the
 * reload lands on the new build with the splash still up. Without the hold
 * the customer would see the stale app, then the splash again, then the new
 * app -- two launches for one open.
 *
 * The hold is bounded (see SWAP_HOLD_MS in useAppUpdate): a swap that cannot
 * happen, because the device is offline, must not leave the customer looking
 * at a splash forever.
 */
export function markSplashSwapPending(): void {
  document.getElementById('app-splash')?.setAttribute('data-swapping', '1');
}

/** Release the hold. The splash comes down on the next dismissal attempt. */
export function clearSplashSwapPending(): void {
  document.getElementById('app-splash')?.removeAttribute('data-swapping');
}

/**
 * Dissolve the splash and remove it from the DOM.
 *
 * Safe to call when the splash is already gone, and safe to call twice: the
 * second call finds the element mid-fade and just removes it.
 *
 * While a swap is pending the splash is left alone: it is the cover for the
 * swap, and taking it away would expose the stale app for a moment.
 */
export function hideSplash(): void {
  const splash = document.getElementById('app-splash');
  if (!splash) { releaseCanvas(); return; }
  if (splash.getAttribute('data-swapping') === '1') return;
  const cleanup = () => {
    try { const t = (window as unknown as { __splashTimer?: number }).__splashTimer; if (t) { clearInterval(t); (window as unknown as { __splashTimer?: number | null }).__splashTimer = null; } } catch {}
    try { const p = (window as unknown as { __splashPhaseTimer?: number }).__splashPhaseTimer; if (p) { clearTimeout(p); (window as unknown as { __splashPhaseTimer?: number | null }).__splashPhaseTimer = null; } } catch {}
    try { const anim = (window as unknown as { __splashAnim?: { destroy?: () => void } }).__splashAnim; if (anim?.destroy) anim.destroy(); (window as unknown as { __splashAnim?: null }).__splashAnim = null; } catch {}
  };
  if (splash.dataset.hiding === '1') {
    window.setTimeout(() => {
      cleanup();
      splash.remove();
      releaseCanvas();
    }, REMOVE_DELAY_MS);
    return;
  }
  splash.dataset.hiding = '1';
  splash.classList.add('is-leaving');
  window.setTimeout(() => {
    cleanup();
    splash.remove();
    releaseCanvas();
  }, REMOVE_DELAY_MS);
}
