import { useEffect, useState, type RefObject } from 'react';

const NAV_HIDE_AFTER_PX = 96;
const NAV_REVEAL_DELTA_PX = 6;
const BOTTOM_SLACK_PX = 2;
const FLIP_COOLDOWN_MS = 250;

export interface ScrollChromeState {
  navHidden: boolean;
}

export function useScrollChrome(
  scrollRef: RefObject<HTMLDivElement>,
  enabled: boolean,
  extraScrollEl: HTMLElement | null = null,
): ScrollChromeState {
  const [navHiddenState, setNavHiddenState] = useState(false);
  const [atEnd, setAtEnd] = useState(false);

  useEffect(() => {
    setNavHiddenState(false);
    setAtEnd(false);
    if (!enabled) return;

    const elements = [scrollRef.current, extraScrollEl].filter(
      (el): el is HTMLDivElement => el !== null,
    );
    if (elements.length === 0) return;

    let navHidden = false;
    let endState = false;
    let lastEndAt = 0;

    const setNav = (next: boolean) => {
      if (next === navHidden) return;
      navHidden = next;
      setNavHiddenState(next);
    };

    const setEnd = (next: boolean, force = false) => {
      if (next === endState) return;
      if (!force && performance.now() - lastEndAt < FLIP_COOLDOWN_MS) return;
      endState = next;
      lastEndAt = performance.now();
      setAtEnd(next);
    };

    const state = new Map<HTMLElement, { last: number; atEnd: boolean }>();
    const detach: Array<() => void> = [];

    for (const el of elements) {
      state.set(el, { last: el.scrollTop, atEnd: false });
      const onScroll = () => {
        const s = state.get(el);
        if (!s) return;

        const y = el.scrollTop;
        const delta = y - s.last;
        const atBottom =
          y + el.clientHeight >= el.scrollHeight - BOTTOM_SLACK_PX;
        const leftTheEnd = s.atEnd && !atBottom && delta < 0;
        s.atEnd = atBottom;

        if (y <= 0) {
          setNav(false);
          setEnd(false, true);
        } else if (atBottom) {
          setNav(false);
          setEnd(true);
        } else if (leftTheEnd) {
          setNav(false);
          setEnd(false, true);
        } else {
          if (delta > 0 && y > NAV_HIDE_AFTER_PX) setNav(true);
          else if (delta < -NAV_REVEAL_DELTA_PX) setNav(false);
          setEnd(false);
        }

        s.last = y;
      };
      el.addEventListener('scroll', onScroll, { passive: true });
      detach.push(() => el.removeEventListener('scroll', onScroll));
    }

    return () => {
      for (const fn of detach) fn();
    };
  }, [enabled, scrollRef, extraScrollEl]);

  return { navHidden: navHiddenState && !atEnd };
}
