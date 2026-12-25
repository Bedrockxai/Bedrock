import { createContext, useContext, useSyncExternalStore } from 'react';
import type { Store } from '../lib/store';
import type { Settings } from '../storage/settings';
import { en } from '../strings/en';
import type { Outside } from './outside';
import type { Panel } from './panel';
import type { Ui } from './ui';

/** Where the page is shown. In the drawer it stands inside a web page, so it shows less there. */
export type Host = 'panel' | 'window' | 'drawer' | 'options';

export interface Shared {
  /** The settings page of the browser has none. */
  panel: Panel | null;
  settings: Store<Settings>;
  ui: Ui;
  outside: Outside;
  host: Host;
}
export interface AppParts extends Shared {
  panel: Panel;
}

export const AppContext = createContext<Shared | null>(null);

export function useShared(): Shared {
  const app = useContext(AppContext);
  if (!app) throw new Error('This screen is shown outside of the app');
  return app;
}

export function useApp(): AppParts {
  const { panel, ...shared } = useShared();
  if (!panel) throw new Error('This screen needs a panel');
  return { ...shared, panel };
}

/** For everything that leaves the prompt on the screen. It asks first when that prompt would be gone. */
export function useLeave(): (then: () => void) => void {
  const { panel, ui } = useApp();
  return (then) => {
    if (panel.wouldLose()) ui.ask({ ...en.startNew, onYes: then });
    else then();
  };
}

export const useStore = <T>(store: Store<T>): T => useSyncExternalStore(store.subscribe, store.get);
