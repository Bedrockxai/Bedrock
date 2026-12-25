import { clearDrafts } from './drafts';
import { clearRecent } from './recent';
import { settings } from './settings';

/** Other pages of the extension that are open right now still show what was just deleted. */
const CHANNEL = 'bedrock-cleared';

const tell = () => {
  const channel = new BroadcastChannel(CHANNEL);
  channel.postMessage(null);
  channel.close();
};

/** Drafts and the list of prompts. Used when the person does not want them to be kept any more. */
export async function forgetPrompts(): Promise<void> {
  await Promise.all([clearDrafts(), clearRecent()]);
}

/** The same, and a prompt that is open somewhere goes as well. */
export async function deletePrompts(): Promise<void> {
  await forgetPrompts();
  tell();
}

/** Everything the extension has stored about the person, except the sign-in. */
export async function clearLocal(): Promise<void> {
  await Promise.all([forgetPrompts(), settings.remove()]);
  tell();
}

export function onCleared(then: () => void): () => void {
  const channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = then;
  return () => channel.close();
}
