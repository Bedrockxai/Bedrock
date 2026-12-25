import { chat } from './chat';
import { isComposer } from './fields';
import { generic } from './generic';
import { SITES, siteOf } from './hosts';
import type { FieldRule, SiteAdapter } from './types';

/**
 * Names that a site gives to its own box, seen on the live page. ChatGPT, Claude and Lovable have none here: they do not
 * open for our tests, and a name that nobody has seen is a guess. They are found by the general rules (docs/TEST_MATRIX.md).
 */
const SEEN: Partial<Record<SiteAdapter['id'], readonly FieldRule[]>> = {
  v0: [{ description: 'Inside the form that v0 marks as its prompt form', selector: 'form[data-prompt-form] [contenteditable="true"]', accept: isComposer }],
};

const ADAPTERS: readonly SiteAdapter[] = SITES.map((site) => chat(site, SEEN[site.id]));

export function adapterFor(address: string): SiteAdapter {
  const site = siteOf(address);
  return ADAPTERS.find((a) => a.id === site?.id) ?? generic;
}
