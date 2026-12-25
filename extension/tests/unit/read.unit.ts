// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { hasText, readField, tidy } from '../../src/sites/read';
import { get, page } from './dom';

const rich = (inner: string, style = 'white-space: pre-wrap') => {
  page(`<div id="e" contenteditable="true" style="${style}">${inner}</div>`);
  return readField(get('#e'));
};

describe('tidy', () => {
  it.each([
    ['one kind of line end', 'a\r\nb\rc', 'a\nb\nc'],
    ['normal spaces', 'a\u00a0b', 'a b'],
    ['no invisible filler', '\ufeffa\u200bb\u2060', 'ab'],
    ['nothing at the end', 'a \n\n ', 'a'],
    ['spaces at the start stay', '  - a', '  - a'],
    ['joiners stay, Hindi, Persian and emoji need them', 'क्\u200dष می\u200cخواهم 👩\u200d💻', 'क्\u200dष می\u200cخواهم 👩\u200d💻'],
  ])('%s', (_, given, expected) => {
    expect(tidy(given)).toBe(expected);
    expect(tidy(tidy(given))).toBe(expected);
  });
});

describe('ordinary boxes', () => {
  it('gives the value', () => {
    page('<textarea id="t"></textarea><input id="i">');
    get<HTMLTextAreaElement>('#t').value = 'one\r\n two\u00a0';
    get<HTMLInputElement>('#i').value = 'three';
    expect(readField(get('#t'))).toBe('one\n two');
    expect(readField(get('#i'))).toBe('three');
  });
});

describe('rich editors', () => {
  it.each([
    ['paragraphs', '<p>one</p><p>two</p>', 'one\ntwo'],
    ['an empty paragraph with the filler <br>', '<p>one</p><p><br class="ProseMirror-trailingBreak"></p><p>two</p>', 'one\n\ntwo'],
    ['line breaks inside a paragraph', '<p>one<br>two<br><br>three</p>', 'one\ntwo\n\nthree'],
    ['a line break at the end is only filler', '<p>one<br>two<br></p>', 'one\ntwo'],
    ['parts of a line', '<p>a <strong>bold</strong> <em>word</em></p>', 'a bold word'],
    ['Lexical spans and tabs', '<p><span data-lexical-text="true">one</span></p><p><span>\t</span><span>two</span></p>', 'one\n\ttwo'],
    ['text without paragraphs', 'one<br>two', 'one\ntwo'],
    ['text before the first block', 'one<div>two</div><div>three</div>', 'one\ntwo\nthree'],
    ['a list', '<ul><li>one</li><li>two</li></ul>', 'one\ntwo'],
    ['a heading and a quote', '<h2>Title</h2><blockquote><p>said</p></blockquote>', 'Title\nsaid'],
    ['code with its own lines', '<pre>a\n  b</pre>', 'a\n  b'],
    ['nothing', '<p><br></p>', ''],
    ['scripts and styles are no text', '<p>one</p><style>p{}</style><script type="x">1</script>', 'one'],
    ['line breaks in the text itself', '<p>one\ntwo</p>', 'one\ntwo'],
  ])('%s', (_, html, expected) => {
    expect(rich(html)).toBe(expected);
  });

  it('ignores how the page’s source is written when the editor does not keep spaces', () => {
    expect(rich('\n   <p>one\n     more</p>\n   <p>two</p>\n', 'white-space: normal')).toBe('one more\ntwo');
  });

  it('reads the box and nothing around it', () => {
    page('<p>secret chat</p><div id="e" contenteditable="true"><p>mine</p></div><p>more chat</p>');
    expect(readField(get('#e'))).toBe('mine');
  });
});

describe('whether there is something in the box', () => {
  it.each([
    ['<textarea id="e"></textarea>', false],
    ['<textarea id="e">  \n</textarea>', false],
    ['<textarea id="e"> a</textarea>', true],
    ['<div id="e" contenteditable><p><br></p></div>', false],
    ['<div id="e" contenteditable><p>\u200b\ufeff </p></div>', false],
    ['<div id="e" contenteditable><p>a</p></div>', true],
  ])('%s: %s', (html, expected) => {
    page(html);
    expect(hasText(get('#e'))).toBe(expected);
  });
});
