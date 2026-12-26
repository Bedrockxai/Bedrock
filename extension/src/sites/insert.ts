import { now, tick, wait } from '../lib/clock';
import type { InsertResult } from '../messaging/protocol';
import { hasText, readField, tidy } from './read';
import { isNativeField, type NativeField } from './types';

/**
 * Replaces the text of a box. It never submits: no Enter key, no form is sent, no button of the page is pressed. It
 * never writes HTML and never touches the clipboard. When nothing works, the old text is back and the answer is
 * `failed`.
 */
export async function writeField(field: HTMLElement, text: string): Promise<InsertResult> {
  if (!field.isConnected) return { status: 'missing' };
  return isNativeField(field) ? writeNative(field, text) : writeRich(field, text);
}

function writeNative(field: NativeField, text: string): InsertResult {
  // An input has one line and silently drops line breaks
  if (field.tagName === 'INPUT' && text.includes('\n')) return { status: 'failed', reason: 'single line' };
  const before = field.value;
  setValue(field, text);
  if (tidy(field.value) === tidy(text)) return { status: 'inserted', method: 'native' };
  setValue(field, before);
  return { status: 'failed', reason: 'the page changed the text' };
}

/**
 * Pages built with React remember the last value and ignore a change that goes through their own setter. The browser's
 * original setter gets past that, and the event tells the page to look.
 */
function setValue(field: NativeField, value: string) {
  const view = field.ownerDocument.defaultView ?? window;
  const type = field.tagName === 'INPUT' ? view.HTMLInputElement : view.HTMLTextAreaElement;
  const setter = Object.getOwnPropertyDescriptor(type.prototype, 'value')?.set;
  if (setter) setter.call(field, value);
  else field.value = value;
  field.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }));
  field.dispatchEvent(new Event('change', { bubbles: true }));
}

/**
 * Editors differ in what they accept, and a wrong way can leave the page and the editor's own copy of the text apart
 * (seen with Lexical). So the order depends on the editor.
 */
const TAKES_TYPING = '.ProseMirror, .ql-editor';
const KEEPS_OWN_COPY = '[data-lexical-editor], [data-slate-editor], .public-DraftEditor-content, .ck-editor__editable';
/** These only draw the lines that are on screen, so their text cannot be read or replaced as a whole. */
const DRAWS_A_PART = '.cm-content, .monaco-editor *';

export const canReplace = (field: HTMLElement): boolean => field.tagName !== 'INPUT' && !field.matches(DRAWS_A_PART);

type Way = 'command' | 'paste';

function waysFor(field: HTMLElement): Way[] {
  if (field.matches(KEEPS_OWN_COPY)) return ['paste'];
  // Typing first: some chats turn a long paste into an attached file
  if (field.matches(TAKES_TYPING)) return ['command', 'paste'];
  // Where nobody handles a paste, ours does nothing at all, so it is the safe one to try first
  return ['paste', 'command'];
}

async function writeRich(field: HTMLElement, text: string): Promise<InsertResult> {
  if (!canReplace(field)) return { status: 'failed', reason: 'the editor shows only a part of its text' };
  const before = readField(field);
  const ways = waysFor(field);
  for (const method of ways) if (await replace(field, text, method)) return { status: 'inserted', method };
  if (readField(field) !== before) for (const method of ways) if (await replace(field, before, method)) break;
  return { status: 'failed', reason: 'the editor did not take the text' };
}

async function replace(field: HTMLElement, text: string, way: Way): Promise<boolean> {
  await selectAll(field);
  const doc = field.ownerDocument;
  let taken = true;
  if (!text) {
    // Editors with their own copy listen to this event. The others get the command.
    field.dispatchEvent(new InputEvent('beforeinput', { inputType: 'deleteContentBackward', bubbles: true, cancelable: true }));
    if (hasText(field) && way === 'command') doc.execCommand('delete');
  } else if (way === 'command') {
    // The old text goes first, in a step of its own. ProseMirror compares old and new, and when only a line break is new
    // it takes that for a press of Enter, which sends the message in a chat. An empty box leaves nothing to compare
    if (hasText(field)) {
      doc.execCommand('delete');
      if (!(await settled(field, '', 300))) return false;
    }
    // Marked as outdated, but there is no other way to type into an editor, and every browser has it
    doc.execCommand('insertText', false, text);
  } else {
    // An editor that takes a paste keeps the browser from pasting as well. Where nobody takes the first piece, nothing has happened
    for (const piece of piecesOf(text)) {
      taken = !field.dispatchEvent(pasteOf(piece));
      if (!taken) break;
    }
  }
  return settled(field, text, taken ? 1000 : 300);
}

/**
 * Some chats turn a long paste into an attached file. v0 does it from about 1,500 characters or 25 lines (measured on
 * 2026-12-25). So a long text goes in as many small pastes right after each other, each at the end of the last one.
 * ProseMirror also makes one line break of several in the same paste, so an empty line is always cut in two.
 */
const PIECE = { characters: 600, lines: 8 };

export function piecesOf(text: string): string[] {
  const pieces: string[] = [];
  let start = 0;
  let breaks = 0;
  for (let end = 1; end <= text.length; end++) {
    if (text[end - 1] === '\n') breaks++;
    const full = end - start >= PIECE.characters || breaks >= PIECE.lines || (text[end - 1] === '\n' && text[end] === '\n');
    // The two halves of one sign stay together, otherwise both would be lost
    if (end < text.length && (!full || /[\udc00-\udfff]/.test(text[end] ?? ''))) continue;
    pieces.push(text.slice(start, end));
    start = end;
    breaks = 0;
  }
  return pieces;
}

/** A paste of our own. The real clipboard is not read and not changed. */
function pasteOf(text: string): ClipboardEvent {
  const data = new DataTransfer();
  data.setData('text/plain', text);
  const event = new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true });
  if (event.clipboardData?.getData('text/plain') === text) return event;
  // Firefox empties the data of an event that a script made, except when it is given in this older form
  const older: EventInit & { data: string; dataType: string } = { data: text, dataType: 'text/plain', bubbles: true, cancelable: true };
  return new ClipboardEvent('paste', older);
}

/**
 * Selects what is in this box and nothing else on the page. An editor learns about it from the browser's report, and a
 * busy browser reports late. Without the report the new text would go behind the old one (seen in v0 with Firefox).
 */
async function selectAll(field: HTMLElement) {
  const doc = field.ownerDocument;
  field.focus({ preventScroll: true });
  const selection = doc.getSelection();
  if (!selection) return;
  // Some editors put their own cursor back once, for example right after they get the focus
  for (let tries = 0; tries < 3; tries++) {
    const reported = new Promise<void>((done) => doc.addEventListener('selectionchange', () => done(), { once: true }));
    const range = doc.createRange();
    range.selectNodeContents(field);
    selection.removeAllRanges();
    selection.addRange(range);
    await Promise.race([reported, wait(1000)]);
    await tick();
    if (!selection.isCollapsed || !hasText(field)) return;
  }
}

/** Editors update the page at once or a moment later. */
async function settled(field: HTMLElement, text: string, patience: number): Promise<boolean> {
  const started = now();
  await tick();
  for (let pause = 10; ; pause *= 2) {
    const found = readField(field);
    if (looksInserted(found, text)) return true;
    // Every character is there and only the lines are gone. Waiting does not bring them back
    if (now() - started > patience || squash(found) === squash(text)) return false;
    await wait(pause);
  }
}

const squash = (text: string) => tidy(text).replace(/\s+/g, '');
const lines = (text: string) => text.split('\n').filter((line) => /\S/.test(line)).length;

/**
 * Whether the box now holds the text. Editors may show it in their own way, for example a list instead of dashes, so for
 * long texts the start, the end and the length decide. The lines have to be there as well: an editor that knows no line
 * breaks makes spaces of them (seen in v0 with Firefox). Empty lines may go, because paragraphs often have a distance of
 * their own, and a few signs that only draw a table or a line.
 */
export function looksInserted(found: string, wanted: string): boolean {
  if (lines(found) < lines(wanted) * 0.8) return false;
  const a = squash(found);
  const b = squash(wanted);
  if (a === b) return true;
  if (b.length <= 200) return false;
  return a.slice(0, 100) === b.slice(0, 100) && a.slice(-100) === b.slice(-100) && Math.abs(a.length - b.length) <= b.length * 0.03;
}
