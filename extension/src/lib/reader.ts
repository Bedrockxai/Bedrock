import { codeKind, parseInline, parseMarkdown, type Block, type Run } from '../vendor/markdown';

/**
 * The app's Markdown reader, with limits. An AI that has lost its way can write the same sign or line thousands of
 * times, and without limits a few kinds of such text keep the panel busy for minutes or make it fail
 * (docs/SECURITY_REVIEW.md). What is over a limit is shown as it is written. No word is left out, and the prompt that is
 * copied or put into a page does not come from here.
 */
const LONGEST = 2000;
const WIDEST = 120;
const MOST_TAGS = 300;
/** Blocks and cells of tables. A long prompt has a few hundred. */
const MOST_PARTS = 3000;

/** Of so many spaces in a row nobody can see how many there are. */
const calm = (text: string): string => text.replace(/[^\S\n]{121,}/g, (gap) => gap.slice(0, WIDEST));
const hasTooManyTags = (text: string): boolean => (text.match(/^[^\S\n]*<[a-z]/gim)?.length ?? 0) > MOST_TAGS;
const partsOf = (blocks: Block[]): number => blocks.reduce((sum, b) => sum + (b.type === 'table' ? b.rows.reduce((cells, row) => cells + row.length, 0) : 1), 0);

/** Headings, lists, tables, code and paragraphs. */
export function blocksOf(text: string): Block[] {
  const quiet = calm(text);
  const blocks = hasTooManyTags(quiet) ? null : parseMarkdown(quiet);
  return blocks && partsOf(blocks) <= MOST_PARTS ? blocks : [{ type: 'text', text: quiet }];
}

/** How a block of code should be shown. */
export const kindOf = (lang: string, text: string): ReturnType<typeof codeKind> => (hasTooManyTags(text) ? 'code' : codeKind(lang, calm(text)));

const isPlain = (run: Run): boolean => Object.keys(run).length === 1;

/** Bold, italic, code and links in a text. A long one is read line by line, and a line that is still too long stays as it is written. */
export function runsOf(text: string, style: Omit<Run, 'text'> = {}): Run[] {
  if (text.length <= LONGEST) return parseInline(text, style);
  const out: Run[] = [];
  for (const line of text.split(/(?<=\n)/)) {
    for (const run of line.length <= LONGEST ? parseInline(line, style) : [{ text: line, ...style }]) {
      const last = out.at(-1);
      // Thousands of lines without any style are one piece for the browser
      if (last && isPlain(last) && isPlain(run)) last.text += run.text;
      else out.push({ ...run });
    }
  }
  return out;
}
