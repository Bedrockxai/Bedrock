import * as z from 'zod/mini';
import { Recent } from '../app/state';
import { broken, item } from './items';

export const MAX_RECENT = 50;

/** Each prompt is checked on its own, so one that cannot be read does not take the others with it. */
const list = item<unknown[]>('local', 'local.recent', z.array(z.unknown()), () => []);

const readable = (raw: unknown[]): Recent[] =>
  raw.flatMap((entry) => {
    const parsed = Recent.safeParse(entry);
    if (!parsed.success) broken.count++;
    return parsed.success ? [parsed.data] : [];
  });

/** Newest first. */
export const recentPrompts = async (): Promise<Recent[]> => readable(await list.get());

/** Adds a prompt, or replaces the one with the same id. */
export async function addRecent(recent: Recent): Promise<void> {
  const put = (all: unknown[]) => [recent, ...readable(all).filter((r) => r.id !== recent.id)].slice(0, MAX_RECENT);
  await withRoom(() => list.update(put));
}

export const removeRecent = async (id: string): Promise<void> => {
  await list.update((all) => readable(all).filter((r) => r.id !== id));
};

export const clearRecent = (): Promise<void> => list.remove();

const isFull = (error: unknown): boolean => /quota/i.test(error instanceof Error ? `${error.name} ${error.message}` : String(error));

/** Browsers give an extension about 10 MB. When that is used up, the oldest prompts make room. */
export async function withRoom<T>(save: () => Promise<T>): Promise<T> {
  for (;;) {
    try {
      return await save();
    } catch (error) {
      const before = (await list.get()).length;
      if (!isFull(error) || before === 0) throw error;
      await list.update((all) => all.slice(0, Math.floor(all.length * 0.7)));
    }
  }
}
