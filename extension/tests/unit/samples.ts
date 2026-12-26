import type { Capture, CapturedText, Message } from '../../src/messaging/protocol';

export const ID = '3f0c7a52-9f0e-4a86-9d0c-0a4c3d8b7e11';
export const OTHER_ID = 'b1f7f6de-52d3-4c3a-8a51-7c5d0b6a2f90';
export const HASH = 'a'.repeat(64);
export const STATE = 's'.repeat(43);

export const captured: CapturedText = { site: 'chatgpt', siteName: 'ChatGPT', text: 'a plant app', length: 11, textHash: HASH, fieldId: ID, canInsert: true, ours: false };
export const capture: Capture = { captureId: OTHER_ID, tabId: 7, windowId: 1, captured, go: true, blocked: false };

/** One correct message of every type. */
export const messages: { [T in Message['type']]: Extract<Message, { type: T }> } = {
  'content/open': { type: 'content/open', requestId: ID, captured },
  'content/fieldLost': { type: 'content/fieldLost', requestId: ID, fieldId: ID },
  'content/hello': { type: 'content/hello', requestId: ID },
  'content/hide': { type: 'content/hide', requestId: ID },
  'content/connect': { type: 'content/connect', requestId: ID, code: 'one-time-code-1234', state: STATE },
  'content/cancelled': { type: 'content/cancelled', requestId: ID, state: STATE },
  'panel/ready': { type: 'panel/ready', requestId: ID, windowId: 1 },
  'panel/capture': { type: 'panel/capture', requestId: ID },
  'panel/insert': { type: 'panel/insert', requestId: ID, fieldId: ID, expectedHash: HASH, text: 'x', force: false },
  'panel/undo': { type: 'panel/undo', requestId: ID, fieldId: ID, force: false },
  'panel/getToken': { type: 'panel/getToken', requestId: ID },
  'panel/signIn': { type: 'panel/signIn', requestId: ID },
  'panel/signOut': { type: 'panel/signOut', requestId: ID },
  'panel/busy': { type: 'panel/busy', requestId: ID, fieldId: ID, busy: true },
  'panel/drawer': { type: 'panel/drawer', requestId: ID, key: ID },
  'panel/close': { type: 'panel/close', requestId: ID },
  'panel/session': { type: 'panel/session', requestId: ID, key: 'session.draft', value: [] },
  'bg/capture': { type: 'bg/capture', requestId: ID, guess: false },
  'bg/insert': { type: 'bg/insert', requestId: ID, fieldId: ID, expectedHash: HASH, text: 'x', force: false },
  'bg/undo': { type: 'bg/undo', requestId: ID, fieldId: ID, force: false },
  'bg/captured': { type: 'bg/captured', requestId: ID, capture },
  'bg/fieldLost': { type: 'bg/fieldLost', requestId: ID, fieldId: ID },
  'bg/button': { type: 'bg/button', requestId: ID, hidden: true },
  'bg/busy': { type: 'bg/busy', requestId: ID, fieldId: ID, busy: true },
  'bg/drawer': { type: 'bg/drawer', requestId: ID, key: null },
};
