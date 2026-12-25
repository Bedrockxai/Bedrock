import * as z from 'zod/mini';
import { browser } from 'wxt/browser';
import { inTurn, item } from './items';

/** Raise it when the shape of something in `storage.local` changes, and add the step that rewrites the old shape. */
export const VERSION = 1;

type Stored = Record<string, unknown>;
/** `STEPS[1]` turns version 1 into version 2. It returns only the keys that change. */
export type Steps = Record<number, (stored: Stored) => Stored>;
const STEPS: Steps = {};

const version = item<number>('local', 'local.schemaVersion', z.int(), () => 0);

/**
 * Brings what an older version of the extension stored into the current shape. Everything that reads waits for it, and
 * two pages that start at the same time do it only once.
 */
export const migrate = (steps: Steps = STEPS, to = VERSION): Promise<void> =>
  inTurn('migrate', async () => {
    const from = await version.get();
    // 0: nothing stored yet
    for (let at = from; at > 0 && at < to; at++) {
      const change = steps[at]?.(await browser.storage.local.get(null));
      if (change) await browser.storage.local.set(change);
    }
    // A newer version may have been installed before. Its number stays
    if (from < to) await version.set(to);
  });
