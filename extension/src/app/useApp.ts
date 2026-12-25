import { createContext, useContext, useSyncExternalStore } from 'react';
import type { Library } from '../api/prompts';
import type { Store } from '../lib/store';
import type { SignedIn } from '../storage/account';
import type { Settings } from '../storage/settings';
import { en } from '../strings/en';
import type { Outside } from './outside';
import type { Panel } from './panel';
import type { Ui } from './ui';

/** Where the page is shown. In the drawer it stands inside a web page, so it shows less there. */
export type Host = 'panel' | 'window' | 'drawer' | 'options';

/** The window of the browser that a panel belongs to, and all that are open. */
export interface Place {
  windowId: number;
  isPrivate: boolean;
  windows: readonly number[];
}

/** What only the drawer has: the tab it stands in, and a way to close it. */
export interface Drawer extends Place {
  tabId: number;
  close(): void;
}

export interface Shared {
  /** The settings page of the browser has none. */
  panel: Panel | null;
  settings: Store<Settings>;
  /** Null: nobody is signed in. */
  account: Store<SignedIn | null>;
  ui: Ui;
  outside: Outside;
  host: Host;
  drawer?: Drawer | undefined;
}
export interface AppParts extends Shared {
  panel: Panel;
  /** The prompts in the person's account. */
  library: Library;
}

export const AppContext = createContext<Shared | null>(null);

export function useShared(): Shared {
  const app = useContext(AppContext);
  if (!app) throw new Error('This screen is shown outside of the app');
  return app;
}

const isWhole = (app: Shared): app is AppParts => app.panel !== null;
export function useApp(): AppParts {
  const app = useShared();
  if (!isWhole(app)) throw new Error('This screen needs a panel');
  return app;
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
