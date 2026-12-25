import * as z from 'zod/mini';
import { isConnectPage } from '../config';
import { sendToExtension } from '../messaging/send';

/** What the website's connect page says to itself, for us to hear (docs/BACKEND_REQUESTS.md, EXT-REQ-01). */
const Said = z.discriminatedUnion('type', [
  z.object({ type: z.literal('bedrock-extension/connect'), version: z.literal(1), code: z.string(), state: z.string() }),
  z.object({ type: z.literal('bedrock-extension/cancelled'), version: z.literal(1), state: z.string() }),
]);

/** Passes the one-time code on. Whether it belongs to a sign-in of ours is checked in the background. */
export function hearWebsite(): () => void {
  if (!isConnectPage(location.href)) return () => undefined;
  const answer = (ok: boolean) => window.postMessage({ type: 'bedrock-extension/connected', version: 1, ok }, location.origin);
  const listener = (event: MessageEvent<unknown>) => {
    // Only the page itself. A frame in it or a window that opened it is somebody else
    if (!event.isTrusted || event.source !== window || event.origin !== location.origin) return;
    const said = Said.safeParse(event.data);
    if (!said.success) return;
    const { type, state } = said.data;
    if (type === 'bedrock-extension/cancelled') {
      sendToExtension({ type: 'content/cancelled', state }).catch((error: unknown) => console.warn('Bedrock did not hear that', error));
      return;
    }
    sendToExtension({ type: 'content/connect', code: said.data.code, state }).then(
      ({ ok }) => answer(ok),
      (error: unknown) => {
        console.warn('Bedrock could not be connected', error);
        answer(false);
      },
    );
  };
  window.addEventListener('message', listener);
  return () => window.removeEventListener('message', listener);
}
