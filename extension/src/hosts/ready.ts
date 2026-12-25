/** Opening a panel can fail without an error (some browsers have the function but no panel). Only its own page can tell. */
const waiting = new Map<number, Set<() => void>>();

/** The panel of this window has said something. */
export function panelIsReady(windowId: number) {
  const calls = waiting.get(windowId);
  waiting.delete(windowId);
  calls?.forEach((call) => call());
}

/** True as soon as the panel answers, false after `ms`. */
export function waitForPanel(windowId: number, ms = 1500): Promise<boolean> {
  return new Promise((done) => {
    const calls = waiting.get(windowId) ?? new Set();
    waiting.set(windowId, calls);
    const yes = () => {
      clearTimeout(timer);
      done(true);
    };
    const timer = setTimeout(() => {
      calls.delete(yes);
      done(false);
    }, ms);
    calls.add(yes);
  });
}
