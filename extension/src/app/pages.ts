import type { ComponentType } from 'react';

/** Pages that are not needed at the start. */
const LOAD = {
  export: () => import('../screens/Export'),
  recent: () => import('../screens/Recent'),
  settings: () => import('../screens/Settings'),
} satisfies Record<string, () => Promise<{ default: ComponentType }>>;
export type PageName = keyof typeof LOAD;

const ready = new Map<PageName, ComponentType>();

/** Loads a page before it is shown. With React's own way the panel would be empty for a moment. */
export async function prepare(name: PageName): Promise<void> {
  if (!ready.has(name)) ready.set(name, (await LOAD[name]()).default);
}

export const pageOf = (name: PageName): ComponentType | null => ready.get(name) ?? null;
