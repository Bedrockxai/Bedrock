import { browser } from 'wxt/browser';
import { outer } from '../strings/en';
import css from './drawer.css?inline';
import { createLayer } from './shadow';

interface Drawer {
  host: HTMLElement;
  key: string;
  loaded: Promise<void>;
}
let open: Drawer | null = null;

/** Shows our panel, unless it is there already. Gives the key of the one that is open, once its frame has loaded. */
export async function openDrawer(key: string): Promise<string> {
  const drawer = open?.host.isConnected ? open : (open = show(key));
  await drawer.loaded;
  return drawer.key;
}

/** Our page at the right edge of the site's page. What is in it, the site cannot see. */
function show(key: string): Drawer {
  const { host, root } = createLayer('bedrock-drawer', css);
  Object.assign(host.style, { top: '0', right: '0', width: 'min(400px, 100vw)', height: '100%' });
  const frame = document.createElement('iframe');
  frame.title = outer.name;
  // Other browsers ask the page around it for this. Firefox does not know it and would complain in the site's console
  if (import.meta.env.BROWSER !== 'firefox') frame.allow = 'clipboard-write';
  frame.src = `${browser.runtime.getURL('/drawer.html' as Parameters<typeof browser.runtime.getURL>[0])}#${key}`;
  const loaded = new Promise<void>((done) => {
    frame.addEventListener('load', () => {
      // The person has just pressed the button, so the keyboard goes along
      frame.focus();
      done();
    }, { once: true });
  });
  root.append(frame);
  document.documentElement.append(host);
  return { host, key, loaded };
}

/** True when there was one. */
export function closeDrawer(): boolean {
  if (!open) return false;
  open.host.remove();
  open = null;
  return true;
}
