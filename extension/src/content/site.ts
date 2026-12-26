import { listen } from '../messaging/receive';
import { sendToExtension } from '../messaging/send';
import type { FieldRuntime } from '../sites/runtime';
import type { SiteAdapter } from '../sites/types';
import { createButton, type PageButton } from './button';
import { closeDrawer, openDrawer } from './drawer';
import { Follower } from './follow';

/** Writing never takes this long. When the panel was closed in the middle, nobody else ends the spinner. */
const BUSY_MS = 120_000;

/** The button on one of the five sites, and the drawer where the browser needs one. Returns a function that ends both. */
export function runOnSite(adapter: SiteAdapter, runtime: FieldRuntime, alive: () => boolean): () => void {
  let follower: Follower | null = null;
  let button: PageButton | null = null;
  let field: HTMLElement | null = null;
  let calm: ReturnType<typeof setTimeout> | undefined;

  const stop = () => {
    clearTimeout(calm);
    follower?.stop();
    follower = null;
    button = null;
  };
  /** After an update the old script stays in the page. Then the button goes away without a word. */
  const failed = (error: unknown) => (alive() ? console.warn('Bedrock could not be reached', error) : stop());

  const press = async () => {
    field = follower?.field ?? null;
    const captured = field && (await runtime.capture({ given: field }));
    if (captured) await sendToExtension({ type: 'content/open', captured });
  };
  const show = (hidden: boolean) => {
    if (hidden) return stop();
    if (follower) return;
    button = createButton({
      onPress: () => void press().catch(failed),
      onHide: () => {
        stop();
        sendToExtension({ type: 'content/hide' }).catch(failed);
      },
    });
    follower = new Follower(adapter, button, alive);
    follower.start();
  };

  const stopListening = listen({
    'bg/button': ({ hidden }) => {
      show(hidden);
      return {};
    },
    'bg/busy': ({ fieldId, busy }) => {
      if (!runtime.fieldIds().includes(fieldId)) return {};
      clearTimeout(calm);
      button?.set({ busy });
      if (busy) calm = setTimeout(() => button?.set({ busy: false }), BUSY_MS);
      return {};
    },
    ...(import.meta.env.BROWSER === 'firefox' || import.meta.env.BROWSER === 'safari'
      ? {
          'bg/drawer': async ({ key }: { key: string | null }) => {
            if (key) return { open: await openDrawer(key) };
            // The cursor goes back to where the person came from
            if (closeDrawer() && field?.isConnected) field.focus({ preventScroll: true });
            return { open: null };
          },
        }
      : {}),
  });
  sendToExtension({ type: 'content/hello' }).then(({ hidden }) => show(hidden), failed);

  return () => {
    stopListening();
    stop();
    closeDrawer();
  };
}
