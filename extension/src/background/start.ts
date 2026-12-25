import { wait } from '../lib/clock';
import type { Capture } from '../messaging/protocol';
import { MessageError, sendToExtension } from '../messaging/send';
import { openPanel, type Opened, type Trigger } from '../hosts/openPanel';
import { panelIsReady } from '../hosts/ready';
import { savePending, takePending } from '../storage/links';

/** Texts that are being read right now, so that a panel that opens faster can wait for them. */
const reading = new Map<number, Promise<void>>();

/** Opens the panel and gives it the text of the box. `read` may take a moment, opening may not. */
export async function start(trigger: Trigger, tab: { tabId: number; windowId: number }, read: () => Promise<Capture>): Promise<Opened> {
  const opened = openPanel(trigger, tab);
  const { windowId } = tab;
  const work = read().then(async (capture) => {
    await savePending(capture);
    if (await offer(capture)) {
      // An open panel took it, so a new one must not get it again
      await takePending(windowId);
      panelIsReady(windowId);
    }
  });
  reading.set(windowId, work);
  try {
    await work;
  } finally {
    if (reading.get(windowId) === work) reading.delete(windowId);
  }
  return opened;
}

/** Shows a captured text to all open panels. True when the one of this window took it. */
async function offer(capture: Capture): Promise<boolean> {
  try {
    return (await sendToExtension({ type: 'bg/captured', capture })).taken;
  } catch (error) {
    if (error instanceof MessageError && error.code === 'NOBODY') return false;
    throw error;
  }
}

/** A panel has loaded and asks what it was opened for. */
export async function whatFor(windowId: number): Promise<Capture | null> {
  panelIsReady(windowId);
  // Most texts are there in a few milliseconds. A slow page must not keep the panel empty.
  await Promise.race([reading.get(windowId), wait(600)]);
  return takePending(windowId);
}
