/** Time, in one place, so that tests can control it. */
export const now = (): number => Date.now();

export const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

/** The next free moment. Browsers slow timers down to one second in a tab that is not in front. This is not slowed. */
export function tick(): Promise<void> {
  return new Promise((done) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      done();
    };
    port2.postMessage(null);
  });
}
