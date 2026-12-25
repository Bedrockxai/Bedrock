import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';

/** So close to the end counts as being there. */
const NEAR = 40;

/** Keeps the newest line in sight, until the person scrolls up to read. `on`: text is still arriving. */
export function useFollow(box: RefObject<HTMLElement | null>, on: boolean, text: string): { away: boolean; jump(): void } {
  const [away, setAway] = useState(false);
  const last = useRef(0);
  useEffect(() => {
    const element = box.current;
    if (!element || !on) return;
    const onScroll = () => {
      const up = element.scrollTop < last.current - 1;
      last.current = element.scrollTop;
      if (element.scrollHeight - element.scrollTop - element.clientHeight < NEAR) setAway(false);
      else if (up) setAway(true);
    };
    element.addEventListener('scroll', onScroll, { passive: true });
    return () => element.removeEventListener('scroll', onScroll);
  }, [box, on]);
  useLayoutEffect(() => {
    if (on && !away) box.current?.scrollTo({ top: box.current.scrollHeight, behavior: 'instant' });
  }, [box, on, away, text]);
  return { away: on && away, jump: () => setAway(false) };
}
