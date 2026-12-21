import { useEffect, useState, type RefObject } from 'react';

// Chrome geometry the thresholds depend on. Keep in sync with the header band
// (Navbar row 1 min-h-[44px]) and the bottom nav overlay.
const REST_BAND_PX = 96;   // near the top: chrome always shown, accumulator zeroed
const HIDE_AFTER_PX = 96;  // decisive downward travel before hiding
const BOTTOM_SLACK_PX = 2; // sub-pixel slack for the end-of-page test
const IDLE_NAV_HIDE_MS = 1200;

/**
 * ONE scroll controller for the app chrome: the Navbar delivery row and the
 * bottom nav (both consume the returned boolean: deliveryHidden /
 * navHidden). They therefore always flip in the SAME React commit — two
 * listeners with their own accumulators (the old Navbar + AppShell pair)
 * drifted apart, which read as a shake.
 */
export interface ScrollChromeState {
  /** Travel-driven: hides the delivery row (in-flow) on downward scrolling. */
  hidden: boolean;
  /**
   * Same travel state, but the nav stays visible while the user is
   * scrolling and hides only after IDLE_NAV_HIDE_MS of inactivity
   * while the header row is hidden. Forced OFF at the end of the page
   * (the nav is an overlay).
   */
  navHidden: boolean;
}

export function useScrollChrome(
  scrollRef: RefObject<HTMLDivElement>,
  enabled: boolean,
  extraScrollEl: HTMLElement | null = null,
): ScrollChromeState {
  const [hidden, setHidden] = useState(false);
  const [idleHidden, setIdleHidden] = useState(false);
  const [atEnd, setAtEnd] = useState(false);

  useEffect(() => {
    if (!enabled) {
      setHidden(false);
      setAtEnd(false);
      return;
    }

    const elements = [scrollRef.current, extraScrollEl].filter(
      (el): el is HTMLDivElement => el !== null,
    );
    if (elements.length === 0) return;

    setHidden(false);
    setIdleHidden(false);
    setAtEnd(false);

    let idleTimer: number | null = null;

    const clearIdleTimer = () => {
      if (idleTimer !== null) {
        window.clearTimeout(idleTimer);
        idleTimer = null;
      }
    };

    const scheduleIdleNavHide = () => {
      clearIdleTimer();
      idleTimer = window.setTimeout(() => setIdleHidden(true), IDLE_NAV_HIDE_MS);
    };

    const state = new Map<
      HTMLElement,
      { last: number; acc: number; atEnd: boolean }
    >();
    const detach: Array<() => void> = [];

    for (const el of elements) {
      state.set(el, { last: el.scrollTop, acc: 0, atEnd: false });
      const onScroll = () => {
        scheduleIdleNavHide();

        const s = state.get(el);
        if (!s) return;

        const y = el.scrollTop;
        const delta = y - s.last;
        s.acc = Math.sign(delta) === Math.sign(s.acc) ? s.acc + delta : delta;
        const atBottom =
          y + el.clientHeight >= el.scrollHeight - BOTTOM_SLACK_PX;
        s.atEnd = atBottom;
        setAtEnd(atBottom);

        if (atBottom) {
          s.acc = 0;
        } else if (y <= REST_BAND_PX) {
          setHidden(false);
          s.acc = 0;
        } else if (s.acc > HIDE_AFTER_PX) {
          setHidden(true);
        }

        s.last = y;
      };
      el.addEventListener('scroll', onScroll, { passive: true });
      detach.push(() => el.removeEventListener('scroll', onScroll));
    }

    return () => {
      clearIdleTimer();
      for (const fn of detach) fn();
    };
  }, [enabled, scrollRef, extraScrollEl]);

  return { hidden, navHidden: hidden && !atEnd && idleHidden };
}
