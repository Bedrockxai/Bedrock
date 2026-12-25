import { browser } from 'wxt/browser';
import { isConnectPage } from '../config';
import { siteOf } from '../sites/hosts';
import { Message, type Envelope, type MessageOf, type MessageType, type ReplyTo } from './protocol';

/** The parts of the browser's sender object that are used. */
export interface Sender {
  id?: string;
  url?: string;
  frameId?: number;
  tab?: { id?: number; windowId?: number; url?: string; incognito?: boolean };
}

/** `undefined` at once means: this message is for another page of the extension. */
export type Handlers = { [T in MessageType]?: (message: MessageOf<T>, sender: Sender) => ReplyTo<T> | Promise<ReplyTo<T>> | undefined };

/** How many messages were thrown away, for tests and for finding faults. Never what was in them. */
export const dropped = { invalid: 0, refused: 0 };

/** Decides from the browser's own information about the sender, never from the message. */
export function mayAsk(type: MessageType, sender: Sender, self: { id: string; base: string }): boolean {
  if (sender.id !== self.id) return false;
  const own = sender.url?.startsWith(self.base) ?? false;
  // Our own pages, never a script in a web page
  if (type.startsWith('panel/')) return own;
  if (type.startsWith('content/')) {
    if (own || sender.tab?.id === undefined || !sender.url) return false;
    if (type === 'content/connect' || type === 'content/cancelled') return isConnectPage(sender.url) && sender.frameId === 0;
    // Only the five sites have a button. Any page with our script may say that its box is gone.
    return type === 'content/fieldLost' || (siteOf(sender.url) !== null && sender.frameId === 0);
  }
  // The background has no tab. In Firefox and Chrome its address is one of our own, or not given.
  return sender.tab === undefined && (own || sender.url === undefined);
}

/**
 * Listens for messages. A handler starts in the same moment the message arrives: a side panel only opens when that is
 * the first thing that happens after a click.
 */
export function listen(handlers: Handlers): () => void {
  const self = { id: browser.runtime.id, base: browser.runtime.getURL('/') };
  const listener = (raw: unknown, sender: Sender, answer: (reply: Envelope) => void): true | undefined => {
    const parsed = Message.safeParse(raw);
    if (!parsed.success) {
      dropped.invalid++;
      return undefined;
    }
    const message = parsed.data;
    const handler = handlers[message.type] as ((m: Message, s: Sender) => unknown) | undefined;
    // Meant for another part of the extension
    if (!handler) return undefined;
    if (!mayAsk(message.type, sender, self)) {
      dropped.refused++;
      answer({ ok: false, code: 'REFUSED' });
      return undefined;
    }
    let reply: unknown;
    try {
      reply = handler(message, sender);
    } catch (error) {
      console.error(`${message.type} failed`, error);
      answer({ ok: false, code: 'FAILED' });
      return undefined;
    }
    if (reply === undefined) return undefined;
    Promise.resolve(reply).then(
      (value) => answer({ ok: true, value }),
      (error: unknown) => {
        console.error(`${message.type} failed`, error);
        answer({ ok: false, code: 'FAILED' });
      },
    );
    // Keeps the line open until the answer is ready
    return true;
  };
  browser.runtime.onMessage.addListener(listener);
  return () => browser.runtime.onMessage.removeListener(listener);
}
