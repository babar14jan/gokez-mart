import { useEffect, useState, type RefObject } from 'react';

// Chrome geometry the thresholds depend on. Keep in sync with the header band
// (Navbar row 1 min-h-[44px]) and the bottom nav overlay.
const REST_BAND_PX = 96;   // near the top: chrome always shown, accumulator zeroed
const HIDE_AFTER_PX = 96;  // decisive downward travel before hiding
const BOTTOM_SLACK_PX = 2; // sub-pixel slack for the end-of-page test
const IDLE_NAV_HIDE_MS = 1200;
const IDLE_NAV_SHOW_MS = 800;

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
   * Idle-driven nav visibility: hides after IDLE_NAV_HIDE_MS of downward
   * inactivity and returns after IDLE_NAV_SHOW_MS of upward inactivity.
   * Forced visible near the top and at the end of the page.
   */
  navHidden: boolean;
}

export function useScrollChrome(
  scrollRef: RefObject<HTMLDivElement>,
  enabled: boolean,
  extraScrollEl: HTMLElement | null = null,
): ScrollChromeState {
  const [hidden, setHidden] = useState(false);
  const [navHidden, setNavHidden] = useState(false);

  useEffect(() => {
    if (!enabled) {
      setHidden(false);
      setNavHidden(false);
      return;
    }

    const elements = [scrollRef.current, extraScrollEl].filter(
      (el): el is HTMLDivElement => el !== null,
    );
    if (elements.length === 0) return;

    setHidden(false);
    setNavHidden(false);

    let travelHidden = false;
    let atBottomNow = false;
    let idleTimer: number | null = null;

    const clearIdleTimer = () => {
      if (idleTimer !== null) {
        window.clearTimeout(idleTimer);
        idleTimer = null;
      }
    };

    const scheduleIdleNav = (show: boolean) => {
      clearIdleTimer();
      idleTimer = window.setTimeout(
        () => setNavHidden(show ? false : travelHidden && !atBottomNow),
        show ? IDLE_NAV_SHOW_MS : IDLE_NAV_HIDE_MS,
      );
    };

    const state = new Map<HTMLElement, { last: number; acc: number }>();
    const detach: Array<() => void> = [];

    for (const el of elements) {
      state.set(el, { last: el.scrollTop, acc: 0 });
      const onScroll = () => {
        const s = state.get(el);
        if (!s) return;

        const y = el.scrollTop;
        const delta = y - s.last;
        s.acc = Math.sign(delta) === Math.sign(s.acc) ? s.acc + delta : delta;
        const atBottom =
          y + el.clientHeight >= el.scrollHeight - BOTTOM_SLACK_PX;
        atBottomNow = atBottom;

        if (atBottom) {
          s.acc = 0;
          travelHidden = false;
          clearIdleTimer();
          setHidden(false);
          setNavHidden(false);
        } else {
          if (y <= REST_BAND_PX) {
            travelHidden = false;
            s.acc = 0;
            setHidden(false);
            clearIdleTimer();
            setNavHidden(false);
          } else if (s.acc > HIDE_AFTER_PX) {
            travelHidden = true;
            setHidden(true);
          } else if (s.acc < -HIDE_AFTER_PX) {
            travelHidden = false;
            setHidden(false);
          }
          if (delta < 0) {
            scheduleIdleNav(true);
          } else if (delta > 0) {
            scheduleIdleNav(false);
          }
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

  return { hidden, navHidden };
}
