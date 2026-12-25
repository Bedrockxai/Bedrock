import { isNativeField } from './types';

const BLOCKS = new Set(
  'ADDRESS ARTICLE ASIDE BLOCKQUOTE DD DETAILS DIV DL DT FIGCAPTION FIGURE FOOTER FORM H1 H2 H3 H4 H5 H6 HEADER HR LI MAIN NAV OL P PRE SECTION TABLE TBODY TFOOT THEAD TR UL'.split(' '),
);
const SKIP = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'NOSCRIPT']);

/**
 * The same text always looks the same afterwards, whatever the editor made of it: one kind of line end, normal spaces,
 * no invisible filler, nothing at the end. The joiners U+200C and U+200D stay: Hindi, Persian and emoji need them.
 */
export function tidy(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(/[\u200b\u2060\ufeff]/g, '')
    .trimEnd();
}

/** The text of a box, and only of the box. */
export function readField(field: HTMLElement): string {
  return tidy(isNativeField(field) ? field.value : richText(field));
}

/** Whether there is something in the box. Nothing is kept: this may run before the person has clicked. */
export function hasText(field: HTMLElement): boolean {
  if (isNativeField(field)) return /\S/.test(field.value);
  // Stops at the first word, because this is asked often and the text can be long
  const words = field.ownerDocument.createTreeWalker(field, NodeFilter.SHOW_TEXT);
  while (words.nextNode()) if (/[^\s\u200b\u2060\ufeff]/.test(words.currentNode.nodeValue ?? '')) return true;
  return false;
}

function richText(root: HTMLElement): string {
  // In most editors a line break inside a text is a real one. Elsewhere it is only how the page was written.
  const keeps = /^(pre|break-spaces)/.test(root.ownerDocument.defaultView?.getComputedStyle(root).whiteSpace ?? '');
  return linesOf(root, keeps).join('\n');
}

/** Lines of everything inside `parent`. Text runs together, each block starts a new line. */
function linesOf(parent: Node, keeps: boolean): string[] {
  const out: string[] = [];
  let run: string[] | null = null;
  let endsWithBreak = false;
  const flush = () => {
    if (!run) return;
    // Editors put a last <br> into a block so that it has a height. It is no line of its own.
    if (endsWithBreak) run.pop();
    const blank = run.every((line) => !line.trim());
    // Spaces between blocks belong to the page's source, not to the text
    if (!blank || endsWithBreak || keeps || !hasBlocks(parent)) out.push(...run);
    run = null;
    endsWithBreak = false;
  };
  for (const child of parent.childNodes) {
    if (child.nodeType === Node.TEXT_NODE) {
      const text = child.nodeValue ?? '';
      if (!text) continue;
      run = join(run, keeps ? text.replace(/\r\n?/g, '\n').split('\n') : [text.replace(/[\t\n\r ]+/g, ' ')]);
      endsWithBreak = false;
    } else if (child.nodeType === Node.ELEMENT_NODE) {
      const tag = child.nodeName.toUpperCase();
      if (SKIP.has(tag)) continue;
      if (tag === 'BR') {
        run = join(run, ['', '']);
        endsWithBreak = true;
      } else if (BLOCKS.has(tag)) {
        flush();
        out.push(...linesOf(child, keeps));
      } else {
        run = join(run, linesOf(child, keeps));
        endsWithBreak = false;
      }
    }
  }
  flush();
  return out.length ? out : [''];
}

const hasBlocks = (parent: Node): boolean => [...parent.childNodes].some((c) => BLOCKS.has(c.nodeName.toUpperCase()));

/** Puts the first new line at the end of the last old one. */
function join(before: string[] | null, more: string[]): string[] {
  if (!before) return [...more];
  const [first = '', ...rest] = more;
  before[before.length - 1] += first;
  before.push(...rest);
  return before;
}
