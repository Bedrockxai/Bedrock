import { listen } from '../messaging/receive';
import { MessageError, sendToExtension } from '../messaging/send';
import { watchFocus } from '../sites/generic';
import type { FieldRuntime } from '../sites/runtime';

/** Lets the background read, fill and restore the box of this page. Returns a function that ends it. */
export function serve(runtime: FieldRuntime): () => void {
  const stopListening = listen({
    'bg/capture': async ({ guess }) => ({ captured: await runtime.capture({ guess }) }),
    'bg/insert': (message) => runtime.insert(message),
    'bg/undo': (message) => runtime.undo(message),
  });
  const stopWatching = watchFocus(document);
  // Leaving the page: an open panel then offers "Copy" instead of "Insert"
  const leave = () => {
    for (const fieldId of runtime.fieldIds()) {
      sendToExtension({ type: 'content/fieldLost', fieldId }).catch((error: unknown) => {
        if (!(error instanceof MessageError)) console.debug('Bedrock was updated or removed', error);
      });
    }
  };
  window.addEventListener('pagehide', leave);
  return () => {
    stopListening();
    stopWatching();
    window.removeEventListener('pagehide', leave);
  };
}
