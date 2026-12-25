import { sendToExtension } from '../../src/messaging/send';
import { start } from '../../src/app/start';

/**
 * This page can be put into a frame by the five sites, so it shows nothing until the background says that our own button
 * has opened it in this tab. The key works once.
 */
async function open(): Promise<void> {
  const { place } = await sendToExtension({ type: 'panel/drawer', key: location.hash.slice(1) });
  if (!place) return;
  const close = () => void sendToExtension({ type: 'panel/close' });
  document.addEventListener('keydown', (event) => {
    // An open sheet has the first right to this key
    if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('dialog[open]')) close();
  });
  await start('drawer', { ...place, close });
}

open().catch((error: unknown) => console.warn('The drawer stays empty', error instanceof Error ? error.message : error));
