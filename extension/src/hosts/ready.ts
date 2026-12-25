import { wait } from '../lib/clock';

/** Opening a panel can fail without an error (some browsers have the function but no panel). Only its own page can tell. */
const waiting = new Map<number, Set<() => void>>();

/** A panel is ready long before this, unless the computer is very busy. */
const USUAL_MS = 1500;
/** A page that is there may load this long. */
const LOADING_MS = 10_000;

/** The panel of this window has said something. */
export function panelIsReady(windowId: number) {
  const calls = waiting.get(windowId);
  waiting.delete(windowId);
  calls?.forEach((call) => call());
}

/**
 * True as soon as the panel answers. When it says nothing for 1.5 seconds, `isThere` finds out whether its page is still
 * loading. Then it gets more time, because a second panel next to it would be wrong.
 */
export async function waitForPanel(windowId: number, isThere: () => Promise<boolean>): Promise<boolean> {
  const calls = waiting.get(windowId) ?? new Set();
  waiting.set(windowId, calls);
  let call = () => {};
  const answer = new Promise<boolean>((done) => {
    call = () => done(true);
    calls.add(call);
  });
  const within = <T>(ms: number, what: Promise<T>) => Promise.race([what, wait(ms).then(() => false as const)]);
  const ready = (await within(USUAL_MS, answer)) || ((await within(LOADING_MS, Promise.race([answer, isThere()]))) && (await within(LOADING_MS, answer)));
  calls.delete(call);
  return ready;
}
