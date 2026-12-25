import type * as z from 'zod/mini';
import { browser } from 'wxt/browser';

/** `session` is gone when the browser closes and cannot be read by scripts in pages. `local` stays. */
export type Area = 'session' | 'local';

export interface Item<T> {
  readonly key: string;
  get(): Promise<T>;
  set(value: T): Promise<void>;
  /** Reads, changes and writes without another part of the extension getting in between. */
  update(change: (value: T) => T): Promise<T>;
  /** Reads and deletes it in one step, so only one asker gets it. Null when it is not the wanted one: then it stays. */
  take(wanted: (value: T) => boolean): Promise<T | null>;
  remove(): Promise<void>;
}

/** Stored values that could not be read any more. They were dropped and the default was used. */
export const broken = { count: 0 };

const queues = new Map<string, Promise<unknown>>();

/** One after the other for the same key. The browser's locks also cover other pages of the extension. */
export function inTurn<T>(key: string, work: () => Promise<T>): Promise<T> {
  if (typeof navigator !== 'undefined' && 'locks' in navigator) return navigator.locks.request(`storage:${key}`, work) as Promise<T>;
  const before = queues.get(key) ?? Promise.resolve();
  const next = before.then(work, work);
  queues.set(key, next);
  return next;
}

export function item<T>(area: Area, key: string, schema: z.ZodMiniType<T>, fallback: () => T): Item<T> {
  const store = browser.storage[area];
  const get = async (): Promise<T> => {
    const raw = (await store.get(key))[key];
    if (raw === undefined) return fallback();
    const parsed = schema.safeParse(raw);
    if (parsed.success) return parsed.data;
    broken.count++;
    await store.remove(key);
    return fallback();
  };
  const set = (value: T): Promise<void> => store.set({ [key]: value });
  return {
    key,
    get,
    set: (value) => inTurn(key, () => set(value)),
    update: (change) =>
      inTurn(key, async () => {
        const next = change(await get());
        await set(next);
        return next;
      }),
    take: (wanted) =>
      inTurn(key, async () => {
        const value = await get();
        if (!wanted(value)) return null;
        await store.remove(key);
        return value;
      }),
    remove: () => inTurn(key, () => store.remove(key)),
  };
}
