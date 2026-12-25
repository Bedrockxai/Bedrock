import * as z from 'zod/mini';
import { Flow } from '../app/state';
import { SiteId, schema } from '../messaging/protocol';
import { now } from '../lib/clock';
import { item, type Area } from './items';
import { withRoom } from './recent';

/** The text box that the finished prompt can go into. */
export const Target = z.object({
  fieldId: z.string(),
  site: schema(SiteId),
  siteName: z.string(),
  /** What the box held when it was read. */
  hash: z.string(),
  canInsert: z.boolean(),
});
export type Target = z.infer<typeof Target>;

export const Draft = z.object({ windowId: z.int(), at: z.number(), flow: Flow, target: z.nullable(Target) });
export type Draft = z.infer<typeof Draft>;

const KEPT_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_DRAFTS = 5;

const list = {
  local: item<Draft[]>('local', 'local.draft', z.array(Draft), () => []),
  session: item<Draft[]>('session', 'session.draft', z.array(Draft), () => []),
} satisfies Record<Area, unknown>;

const isFresh = (draft: Draft): boolean => now() - draft.at < KEPT_MS;

/** No draft is kept longer than promised (docs/PRIVACY.md). */
export async function dropOldDrafts(area: Area): Promise<void> {
  if (!(await list[area].get()).every(isFresh)) await list[area].update((all) => all.filter(isFresh));
}

/** Every window of the browser has its own panel, and so its own draft. */
export async function saveDraft(area: Area, draft: Draft): Promise<void> {
  const put = (all: Draft[]) => [draft, ...all.filter((d) => d.windowId !== draft.windowId)].slice(0, MAX_DRAFTS);
  await withRoom(() => list[area].update(put));
}

/**
 * The draft of this window. After a restart the windows have new numbers, so then it is the newest one that belongs to
 * no open window. Drafts of the session never change hands: they can come from a private window.
 */
export async function loadDraft(area: Area, windowId: number, openWindows: readonly number[]): Promise<Draft | null> {
  await dropOldDrafts(area);
  const all = await list[area].get();
  return all.find((d) => d.windowId === windowId) ?? (area === 'local' ? all.find((d) => !openWindows.includes(d.windowId)) : null) ?? null;
}

/** When a draft was taken over from another window, or is not wanted any more. */
export const dropDraft = async (area: Area, windowId: number): Promise<void> => {
  await list[area].update((all) => all.filter((d) => d.windowId !== windowId));
};

export const clearDrafts = async (): Promise<void> => {
  await Promise.all([list.local.remove(), list.session.remove()]);
};
