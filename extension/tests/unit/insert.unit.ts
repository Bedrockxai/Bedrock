// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { canReplace, looksInserted, piecesOf, writeField } from '../../src/sites/insert';
import { readField } from '../../src/sites/read';
import { get, page } from './dom';

/** The test page has no typing commands, so each test says what its editor does. Deleting works, unless the test has its own way. */
function editor(html: string, on: { typed?: (text: string) => void; pasted?: (text: string) => void; removed?: () => void } = {}) {
  page(html);
  const field = get('#e');
  const pastes: string[] = [];
  const command = vi.fn((name: string, _: boolean, text = '') => {
    if (name === 'insertText') on.typed?.(text);
    if (name === 'delete') (on.removed ?? (() => show('')))();
    return true;
  });
  Object.assign(document, { execCommand: command });
  field.addEventListener('paste', (event) => {
    pastes.push((event as ClipboardEvent).clipboardData?.getData('text/plain') ?? '');
    if (!on.pasted) return;
    event.preventDefault();
    on.pasted(pastes.at(-1) ?? '');
  });
  field.addEventListener('beforeinput', (event) => (event as InputEvent).inputType === 'deleteContentBackward' && field.hasAttribute('data-lexical-editor') && on.removed?.());
  const show = (text: string) => field.replaceChildren(...text.split('\n').map((line) => Object.assign(document.createElement('p'), { textContent: line })));
  return { field, command, show, pastes };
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

  it('takes the old text out in a step of its own, so that no editor sees only a new line break', async () => {
    const shown: string[] = [];
    const e = editor('<div id="e" class="ProseMirror" contenteditable="true"><p>one</p><p>two</p></div>', { typed: (t) => (shown.push(readField(e.field)), e.show(t)) });
    expect(await writeField(e.field, 'one\n\ntwo')).toEqual({ status: 'inserted', method: 'command' });
    expect(e.command.mock.calls.map(([name]) => name)).toEqual(['delete', 'insertText']);
    expect(shown).toEqual(['']);
  });

  it('does not type over a text that cannot be taken out', async () => {
    const e = editor('<div id="e" class="ProseMirror" contenteditable="true"><p>old</p></div>', { removed: () => undefined, typed: (t) => e.show(t), pasted: (t) => e.show(t) });
    expect(await writeField(e.field, 'one\ntwo')).toEqual({ status: 'inserted', method: 'paste' });
    expect(e.command.mock.calls.map(([name]) => name)).toEqual(['delete']);
  });

  it('pastes when typing does nothing', async () => {
    const e = editor('<div id="e" class="ProseMirror" contenteditable="true"><p>old</p></div>', { pasted: (t) => e.show(t) });
    expect(await writeField(e.field, 'one\ntwo')).toEqual({ status: 'inserted', method: 'paste' });
  });

  it('pastes at once when the editor makes spaces of the line breaks', async () => {
    const e = editor('<div id="e" class="ProseMirror" contenteditable="true"><p>old</p></div>', { typed: (t) => e.show(t.replaceAll('\n', ' ')), pasted: (t) => e.show(t) });
    const started = performance.now();
    expect(await writeField(e.field, 'one\ntwo')).toEqual({ status: 'inserted', method: 'paste' });
    expect(performance.now() - started).toBeLessThan(200);
    expect(readField(e.field)).toBe('one\ntwo');
  });

  it('gives a long text in small pastes, so that no chat takes it for a file', async () => {
    const long = Array.from({ length: 200 }, (_, i) => `- line ${i} ${'x'.repeat(i + 1)} \u{1f331}`).join('\n');
    let shown = '';
    const e = editor('<div id="e" data-lexical-editor="true" contenteditable="true"><p>old</p></div>', { pasted: (t) => e.show((shown += t)) });
    expect(await writeField(e.field, long)).toEqual({ status: 'inserted', method: 'paste' });
    expect(e.pastes.length).toBeGreaterThan(20);
    expect(readField(e.field)).toBe(long);
  });

  describe('an editor that only knows the selection from the report of the browser', () => {
    /** Like ProseMirror: without the report a paste goes to where the cursor was. */
    function reporting(onReport: (field: HTMLElement) => void) {
      let all = false;
      let shown = 'old';
      const e = editor('<div id="e" data-lexical-editor="true" contenteditable="true"><p>old</p></div>', {
        pasted: (t) => {
          shown = all ? t : shown + t;
          all = false;
          e.show(shown);
        },
      });
      const heard = () => {
        onReport(e.field);
        all = !getSelection()?.isCollapsed;
      };
      document.addEventListener('selectionchange', heard);
      return { ...e, end: () => document.removeEventListener('selectionchange', heard) };
    }

    it('waits for a report that comes late', async () => {
      let passing = false;
      const hold = (event: Event) => {
        if (passing) return;
        event.stopImmediatePropagation();
        setTimeout(() => {
          passing = true;
          document.dispatchEvent(new Event('selectionchange'));
          passing = false;
        }, 250);
      };
      document.addEventListener('selectionchange', hold);
      const e = reporting(() => undefined);
      expect(await writeField(e.field, 'one\n\ntwo')).toEqual({ status: 'inserted', method: 'paste' });
      expect(readField(e.field)).toBe('one\n\ntwo');
      document.removeEventListener('selectionchange', hold);
      e.end();
    });

    it('selects again when the editor puts its own cursor back', async () => {
      let times = 0;
      const e = reporting((field) => {
        if (++times === 1) getSelection()?.collapse(field, 0);
      });
      expect(await writeField(e.field, 'one\n\ntwo')).toEqual({ status: 'inserted', method: 'paste' });
      expect(readField(e.field)).toBe('one\n\ntwo');
      e.end();
    });
  });

  it('does not go on pasting where nobody takes it', async () => {
    const e = editor('<div id="e" contenteditable="true"><p>old</p></div>', { typed: (t) => e.show(t) });
    expect(await writeField(e.field, 'long line\n'.repeat(100))).toEqual({ status: 'inserted', method: 'command' });
    expect(e.pastes).toHaveLength(1);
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

describe('the pieces of a long paste', () => {
  it.each([
    ['nothing', ''],
    ['one word', 'word'],
    ['one long line', 'x'.repeat(5000)],
    ['many short lines', 'a\n'.repeat(300)],
    ['only empty lines', '\n'.repeat(50)],
    ['signs of two halves', '\u{1f331}'.repeat(1000)],
    ['the same, one step further', `x${'\u{1f331}'.repeat(1000)}`],
  ])('%s: small, and together the same text', (_, text) => {
    const pieces = piecesOf(text);
    expect(pieces.join('')).toBe(text);
    for (const piece of pieces) {
      expect(piece.length).toBeGreaterThan(0);
      expect(piece.length).toBeLessThanOrEqual(601);
      expect(piece.split('\n').length).toBeLessThanOrEqual(9);
      expect(piece.isWellFormed()).toBe(true);
    }
  });
  it('a short text stays in one piece, and an empty line is cut in two', () => {
    expect(piecesOf('one\ntwo\nthree')).toEqual(['one\ntwo\nthree']);
    expect(piecesOf('one\n\ntwo\n\n\nthree\n')).toEqual(['one\n', '\ntwo\n', '\n', '\nthree\n']);
  });
});

describe('checking what arrived', () => {
  const long = Array.from({ length: 80 }, (_, i) => `- line ${i} of the prompt`).join('\n');
  it('allows other spaces and lines', () => {
    expect(looksInserted('one\n\n\ntwo ', 'one\ntwo')).toBe(true);
    expect(looksInserted('one', 'one two')).toBe(false);
  });
  it('does not allow a text whose lines ran together', () => {
    expect(looksInserted('one two', 'one\ntwo')).toBe(false);
    expect(looksInserted(long.replaceAll('\n', ' '), long)).toBe(false);
    // Half of them is not enough either
    expect(looksInserted(long.replace(/\n(- line \d*[02468] )/g, ' $1'), long)).toBe(false);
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
