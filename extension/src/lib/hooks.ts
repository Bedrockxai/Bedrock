import { useCallback, useEffect, useState, type RefObject } from 'react';
import { now } from './clock';

/** True after this time on the screen. */
export function useAfter(ms: number): boolean {
  const [over, setOver] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setOver(true), ms);
    return () => clearTimeout(timer);
  }, [ms]);
  return over;
}

/** 0, 1, 2 … and stays at the last one. */
export function useSteps(count: number, ms: number): number {
  const [at, setAt] = useState(0);
  useEffect(() => {
    if (at >= count - 1) return;
    const timer = setTimeout(() => setAt(at + 1), ms);
    return () => clearTimeout(timer);
  }, [at, count, ms]);
  return at;
}

/** The time, every second until `until`. After that nothing runs any more. */
export function useClock(until: number | undefined): number {
  const [time, setTime] = useState(now);
  useEffect(() => {
    if (until === undefined || time >= until) return;
    const timer = setTimeout(() => setTime(now()), Math.min(1000, until - time));
    return () => clearTimeout(timer);
  }, [time, until]);
  return time;
}

/**
 * True when a part scrolls and nothing in it takes the focus. Then the part itself has to, or nobody could move it with
 * the keyboard. Chrome and Firefox do this themselves, Safari does not.
 */
export function useOnlyScrolls(box: RefObject<HTMLElement | null>): boolean {
  const [only, setOnly] = useState(false);
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const watch = new ResizeObserver(() => setOnly(element.scrollHeight > element.clientHeight && !element.querySelector('button, a, textarea, input, [tabindex="0"]')));
    for (const part of [element, ...element.children]) watch.observe(part);
    return () => watch.disconnect();
  }, [box]);
  return only;
}

/** True for a moment after `start`. */
export function useBriefly(ms = 1600): [boolean, () => void] {
  const [count, setCount] = useState(0);
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!count) return;
    const timer = setTimeout(() => setOn(false), ms);
    return () => clearTimeout(timer);
  }, [count, ms]);
  const start = useCallback(() => {
    setOn(true);
    setCount((n) => n + 1);
  }, []);
  return [on, start];
}
