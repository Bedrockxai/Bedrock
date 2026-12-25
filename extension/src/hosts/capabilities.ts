import { browser } from 'wxt/browser';

/** Firefox only. The shared types come from Chrome and do not know it. */
export interface SidebarAction {
  open(): Promise<void>;
  isOpen(details: { windowId?: number }): Promise<boolean>;
}

/** What this browser can do. Asked directly, because names lie: Opera, Brave and Vivaldi all call themselves Chrome. */
export interface HostCapabilities {
  sidePanel: boolean;
  sidebarAction: boolean;
  scripting: boolean;
  contextMenus: boolean;
  commands: boolean;
}

const has = (api: unknown): boolean => typeof api === 'object' && api !== null;

export function detectCapabilities(api: object = browser): HostCapabilities {
  const at = (name: string): boolean => has(Reflect.get(api, name));
  return {
    sidePanel: at('sidePanel'),
    sidebarAction: at('sidebarAction'),
    scripting: at('scripting'),
    contextMenus: at('contextMenus'),
    commands: at('commands'),
  };
}

export function sidebarAction(): SidebarAction | null {
  const api: unknown = Reflect.get(browser, 'sidebarAction');
  return has(api) ? (api as SidebarAction) : null;
}
