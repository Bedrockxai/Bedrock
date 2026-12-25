import * as z from 'zod/mini';
import { Capture, schema } from '../messaging/protocol';
import { item } from './items';

/** Which tab and frame a text box is in. The panel only knows the id of the box. */
const Link = z.object({ tabId: z.int(), frameId: z.int(), windowId: z.int() });
export type Link = z.infer<typeof Link>;

const links = item<Record<string, Link>>('session', 'session.link', z.record(z.string(), Link), () => ({}));

export const linkOf = async (fieldId: string): Promise<Link | null> => (await links.get())[fieldId] ?? null;

export const saveLink = (fieldId: string, link: Link) => links.update((all) => ({ ...all, [fieldId]: link }));

/** Forgets every box of a tab and returns their ids. */
export async function dropTab(tabId: number): Promise<string[]> {
  const gone = Object.entries(await links.get()).filter(([, l]) => l.tabId === tabId).map(([id]) => id);
  if (gone.length) await links.update((all) => Object.fromEntries(Object.entries(all).filter(([, l]) => l.tabId !== tabId)));
  return gone;
}

/** A text that was read while the panel was still opening. One for each window. */
const pending = item<Record<string, Capture>>('session', 'session.pending', z.record(z.string(), schema(Capture)), () => ({}));

export const savePending = (capture: Capture) => pending.update((all) => ({ ...all, [String(capture.windowId)]: capture }));

export async function takePending(windowId: number): Promise<Capture | null> {
  const found = (await pending.get())[String(windowId)] ?? null;
  if (found) await pending.update((all) => Object.fromEntries(Object.entries(all).filter(([key]) => key !== String(windowId))));
  return found;
}
