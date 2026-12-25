import { generic } from './generic';
import type { SiteAdapter } from './types';

/** The five sites come in Phase 5. Until then every page is treated the same. */
const ADAPTERS: readonly SiteAdapter[] = [];

export function adapterFor(address: string): SiteAdapter {
  if (!URL.canParse(address)) return generic;
  const url = new URL(address);
  return ADAPTERS.find((a) => a.matches(url)) ?? generic;
}
