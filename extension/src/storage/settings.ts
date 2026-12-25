import * as z from 'zod/mini';
import { browser } from 'wxt/browser';
import { Mode } from '../api/schemas';
import { SiteId, schema } from '../messaging/protocol';
import { item } from './items';

export const Background = z.enum(['black', 'slate', 'amber', 'emerald', 'violet']);
export type Background = z.infer<typeof Background>;
export const TextSize = z.enum(['small', 'standard', 'large']);
export type TextSize = z.infer<typeof TextSize>;

/** A value that is missing or broken gets its default, and the others stay. */
export const Settings = z.object({
  background: z.catch(Background, 'black'),
  textSize: z.catch(TextSize, 'standard'),
  reduceMotion: z.catch(z.boolean(), false),
  /** Off: ideas, answers and prompts are gone when the browser closes. */
  keepDrafts: z.catch(z.boolean(), true),
  /** Sites where our button stays away. */
  hiddenSites: z.catch(z.array(schema(SiteId)), []),
  /** What was chosen last on each site. */
  modes: z.catch(z.partialRecord(schema(SiteId), Mode), {}),
});
export type Settings = z.infer<typeof Settings>;

export const defaults = (): Settings => Settings.parse({});

export const settings = item<Settings>('local', 'local.settings', Settings, defaults);

/** Tells about changes from other pages of the extension, for example the settings page while the panel is open. */
export function onSettings(changed: (next: Settings) => void): () => void {
  const listener = (changes: Record<string, { newValue?: unknown }>, area: string) => {
    const change = area === 'local' ? changes[settings.key] : undefined;
    if (!change) return;
    const next = Settings.safeParse(change.newValue);
    // Deleted settings are the default ones
    changed(next.success ? next.data : defaults());
  };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}
