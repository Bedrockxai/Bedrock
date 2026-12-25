// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { Finding, wrong, type Placed } from '../../src/check/finding';
import { withoutNames } from '../../src/check/names';
import { browserName } from '../../src/check/run';
import { LINE, SAMPLE } from '../../src/check/sample';
import { sketch } from '../../src/check/sketch';
import { get } from './dom';
import { stage } from './stage';

const good: Placed = { at: [500, 60], card: [600, 110], covers: [], free: true };
const fine = {
  site: 'claude',
  page: 'inside',
  window: [1280, 720],
  outcome: 'checked',
  box: [560, 48],
  ways: [{ rule: 'one', finds: true }, { rule: 'two', finds: true }],
  button: { empty: good, line: good, full: good },
  read: true,
  insert: { status: 'inserted', way: 'command', ms: 40, lines: 200, different: 0, examples: [], more: 0 },
  undo: { status: 'inserted', same: true },
  clean: true,
  sent: { submits: 0, enters: 0, moved: false },
  drawings: [],
} satisfies Finding;
const none: Placed = { at: null, card: [600, 110], covers: [], free: false };

describe('what a person reads about a page', () => {
  it('is nothing when everything works', () => {
    expect(wrong(Finding.parse(fine))).toEqual([]);
  });

  it.each<[string, Finding]>([
    ['The message box was not found.', { site: 'claude', page: 'start', window: [500, 700], outcome: 'no box', drawings: [] }],
    ['There is text in the message box. Empty the box and check again.', { site: 'claude', page: 'start', window: [500, 700], outcome: 'not empty' }],
    ['With an empty box, the Bedrock button is not there.', { ...fine, button: { ...fine.button, empty: none } }],
    ['With a line in the box, the Bedrock button covers: button Send, words.', { ...fine, button: { ...fine.button, line: { ...good, covers: ['button Send', 'words'] } } }],
    ['With a long prompt in the box, something lies over the Bedrock button.', { ...fine, button: { ...fine.button, full: { ...good, free: false } } }],
    ['Only one of the rules finds the message box.', { ...fine, ways: [{ rule: 'one', finds: true }, { rule: 'two', finds: false }] }],
    ['The line in the box was not read correctly.', { ...fine, read: false }],
    ['The prompt did not go in (failed).', { ...fine, insert: { ...fine.insert, status: 'failed' } }],
    ['3 of 200 lines of the prompt are different.', { ...fine, insert: { ...fine.insert, different: 3 } }],
    ['Undo did not bring the line back.', { ...fine, undo: { status: 'inserted', same: false } }],
    ['Something is left in the message box. Please remove it.', { ...fine, clean: false }],
    ['The page sent something or went to another address.', { ...fine, sent: { submits: 1, enters: 0, moved: false } }],
  ])('%s', (words, finding) => {
    expect(wrong(Finding.parse(finding))).toEqual([words]);
  });

  it('a box that is too narrow has no button, and that is right', () => {
    expect(wrong({ ...fine, box: [250, 48], button: { empty: none, line: none, full: none } })).toEqual([]);
  });

  it('a prompt that became a file is said', () => {
    expect(wrong({ ...fine, insert: { ...fine.insert, different: 200, more: 2 } })).toHaveLength(2);
  });
});

describe('the drawing of a page with a person’s things in it', () => {
  it('keeps the words that sites use for their buttons, and no other', () => {
    expect(withoutNames('Attach files')).toBe('Attach files');
    expect(withoutNames('chat-input-send_button')).toBe('chat-input-send_button');
    expect(withoutNames('sendButton GPT-5')).toBe('sendButton GPT-0');
    expect(withoutNames('Remove Taxes 2025 Müller.pdf')).toBe('Remove xxxxx 0000 xxxxxx.xxx');
    expect(withoutNames('項目 проект')).toBe('xx xxxxxx');
  });

  it('has none of them', () => {
    stage(`
      <nav data-size="0 0 200 700"><a data-size="10 10 180 30" href="/c/8f2b" aria-label="Divorce lawyer" data-testid="history-divorce">Divorce lawyer</a></nav>
      <div id="card" data-size="210 500 600 120">
        <button data-size="220 580 32 32" aria-label="Project: Secret Garden" name="Garden" id="Garden-menu">Secret Garden 7</button>
        <div id="field" role="textbox" contenteditable="true" data-placeholder="How can I help, Marguerite?" data-size="220 510 580 60"><p data-size="220 510 580 20">my salary is 5000</p></div>
        <button data-size="770 580 32 32" aria-label="Send message"></button>
      </div>
      <p data-size="210 640 600 20">Signed in as marguerite@example.org</p>`);
    const drawing = sketch(get('#field'), get('#card'), withoutNames);
    expect(drawing).not.toMatch(/divorce|lawyer|secret|garden|marguerite|salary|5000|8f2b|example/i);
    expect(drawing).toContain('aria-label="Send message"');
    expect(drawing).toContain('aria-label="Project: xxxxxx xxxxxx"');
    expect(drawing).toContain('data-card');
    expect(drawing).toContain('data-field');
  });
});

it('the sample is as long as a real prompt, and only the marks around code and tables come twice', () => {
  const lines = SAMPLE.split('\n').filter(Boolean);
  expect(SAMPLE.length).toBeGreaterThan(12_000);
  expect(lines.length).toBeGreaterThan(200);
  const twice = lines.filter((line, i) => lines.indexOf(line) !== i);
  expect([...new Set(twice)].sort()).toEqual(['```', '```ts', '| --- | --- |']);
  expect(SAMPLE).not.toContain(LINE);
});

it('names the browser', () => {
  expect(browserName('Mozilla/5.0 Chrome/159.0.0.0 Safari/537.36')).toBe('Chrome 159');
  expect(browserName('Mozilla/5.0 Chrome/159.0.0.0 Safari/537.36 Edg/159.0.0.0')).toBe('Edge 159');
  expect(browserName('Mozilla/5.0 Gecko/20100101 Firefox/162.0')).toBe('Firefox 162');
  expect(browserName('something')).toBe('another browser');
});
