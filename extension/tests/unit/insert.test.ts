// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { canReplace, looksInserted, writeField } from '../../src/sites/insert';
import { readField } from '../../src/sites/read';
import { get, page } from './dom';

/** The test page has no typing commands, so each test says what its editor does. */
function editor(html: string, on: { typed?: (text: string) => void; pasted?: (text: string) => void; removed?: () => void } = {}) {
  page(html);
  const field = get('#e');
  const command = vi.fn((name: string, _: boolean, text = '') => {
    if (name === 'insertText') on.typed?.(text);
    if (name === 'delete') on.removed?.();
    return true;
  });
  Object.assign(document, { execCommand: command });
  field.addEventListener('paste', (event) => on.pasted?.((event as ClipboardEvent).clipboardData?.getData('text/plain') ?? ''));
  field.addEventListener('beforeinput', (event) => (event as InputEvent).inputType === 'deleteContentBackward' && field.hasAttribute('data-lexical-editor') && on.removed?.());
  const show = (text: string) => field.replaceChildren(...text.split('\n').map((line) => Object.assign(document.createElement('p'), { textContent: line })));
  return { field, command, show };
}

afterEach(() => {
  Reflect.deleteProperty(document, 'execCommand');
});

describe('ordinary boxes', () => {
  it('sets the value and tells the page', async () => {
    page('<form><textarea id="e">old</textarea></form>');
    const heard: string[] = [];
    for (const type of ['input', 'change', 'submit', 'keydown', 'keypress', 'keyup', 'click']) document.addEventListener(type, () => heard.push(type));
    expect(await writeField(get('#e'), 'new\ntext')).toEqual({ status: 'inserted', method: 'native' });
    expect(get<HTMLTextAreaElement>('#e').value).toBe('new\ntext');
    expect(heard).toEqual(['input', 'change']);
  });

  it('goes past a page that watches its own setter', async () => {
    page('<textarea id="e">old</textarea>');
    const own = vi.fn();
    const field = get<HTMLTextAreaElement>('#e');
    const real = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');
    Object.defineProperty(field, 'value', { configurable: true, get: () => real?.get?.call(field) as string, set: own });
    expect(await writeField(field, 'new')).toEqual({ status: 'inserted', method: 'native' });
    expect(own).not.toHaveBeenCalled();
    expect(field.value).toBe('new');
  });

  it('puts the old text back when the page changes ours', async () => {
    page('<textarea id="e">old</textarea>');
    const field = get<HTMLTextAreaElement>('#e');
    field.addEventListener('input', () => {
      if (field.value.length > 5) field.value = field.value.slice(0, 5);
    });
    expect(await writeField(field, 'longer than five')).toEqual({ status: 'failed', reason: 'the page changed the text' });
    expect(field.value).toBe('old');
  });

  it('gives several lines to no box with one', async () => {
    page('<input id="e" value="old">');
    expect(await writeField(get('#e'), 'a\nb')).toEqual({ status: 'failed', reason: 'single line' });
    expect(await writeField(get('#e'), 'a b')).toEqual({ status: 'inserted', method: 'native' });
    expect(canReplace(get('#e'))).toBe(false);
  });

  it('says when the box is gone', async () => {
    page('<textarea id="e"></textarea>');
    const field = get('#e');
    field.remove();
    expect(await writeField(field, 'x')).toEqual({ status: 'missing' });
  });
});

describe('rich editors', () => {
  it('types into ProseMirror', async () => {
    const e = editor('<div id="e" class="ProseMirror" contenteditable="true"><p>old</p></div>', { typed: (t) => e.show(t) });
    expect(await writeField(e.field, 'one\ntwo')).toEqual({ status: 'inserted', method: 'command' });
    expect(readField(e.field)).toBe('one\ntwo');
  });

  it('pastes when typing does nothing', async () => {
    const e = editor('<div id="e" class="ProseMirror" contenteditable="true"><p>old</p></div>', { pasted: (t) => e.show(t) });
    expect(await writeField(e.field, 'one\ntwo')).toEqual({ status: 'inserted', method: 'paste' });
  });

  it('never types into Lexical: its own copy would stay behind', async () => {
    const e = editor('<div id="e" data-lexical-editor="true" contenteditable="true"><p>old</p></div>', { typed: (t) => e.show(t), pasted: () => undefined });
    expect(await writeField(e.field, 'new')).toEqual({ status: 'failed', reason: 'the editor did not take the text' });
    expect(e.command).not.toHaveBeenCalled();
    expect(readField(e.field)).toBe('old');
  });

  it('restores the old text when the editor breaks ours', async () => {
    let first = true;
    const e = editor('<div id="e" contenteditable="true"><p>old</p></div>', {
      pasted: () => undefined,
      typed: (t) => {
        e.show(first ? 'broken' : t);
        first = false;
      },
    });
    expect(await writeField(e.field, 'new')).toMatchObject({ status: 'failed' });
    expect(readField(e.field)).toBe('old');
  });

  it('empties a box', async () => {
    const plain = editor('<div id="e" class="ProseMirror" contenteditable="true"><p>old</p></div>', { removed: () => plain.show('') });
    expect(await writeField(plain.field, '')).toEqual({ status: 'inserted', method: 'command' });
    expect(readField(plain.field)).toBe('');
    const lexical = editor('<div id="e" data-lexical-editor="true" contenteditable="true"><p>old</p></div>', { removed: () => lexical.show('') });
    expect(await writeField(lexical.field, '')).toEqual({ status: 'inserted', method: 'paste' });
    expect(readField(lexical.field)).toBe('');
  });

  it('leaves editors alone that only show a part of their text', async () => {
    const e = editor('<div id="e" class="cm-content" contenteditable="true">old</div>');
    expect(await writeField(e.field, 'new')).toEqual({ status: 'failed', reason: 'the editor shows only a part of its text' });
    expect(e.command).not.toHaveBeenCalled();
  });
});

describe('checking what arrived', () => {
  const long = Array.from({ length: 80 }, (_, i) => `- line ${i} of the prompt`).join('\n');
  it('allows other spaces and lines', () => {
    expect(looksInserted('one\n\n\ntwo ', 'one\ntwo')).toBe(true);
    expect(looksInserted('one', 'one two')).toBe(false);
  });
  it('allows a long text whose list signs became a real list', () => {
    expect(looksInserted(long.replace(/^- (?=line 4\d )/gm, ''), long)).toBe(true);
  });
  it('does not allow a long text with a missing end or a missing part', () => {
    expect(looksInserted(long.slice(0, -40), long)).toBe(false);
    expect(looksInserted(long.slice(0, 400) + long.slice(900), long)).toBe(false);
    expect(looksInserted(`old ${long}`, long)).toBe(false);
  });
});
