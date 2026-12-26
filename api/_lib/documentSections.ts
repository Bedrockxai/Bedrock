/**
 * Reads and changes single sections of a Markdown document. Pure functions, no AI call; every loop reads the text once,
 * so a long document cannot make them slow.
 */

export interface DocumentSection {
  /** The whole heading line, for example "## 3. File Tree Topology" */
  heading: string;
  level: number;
  /** Offsets in the document: the section is document.slice(start, end), heading included */
  start: number;
  end: number;
}

export interface Line {
  text: string;
  start: number;
  /** Behind the line break */
  end: number;
  /** Part of a code block, its fences included */
  inCode: boolean;
}

const FENCE = /^[\t >]*(`{3,}|~{3,})([^\r\n]*)$/;
const HEADING = /^ {0,3}(#{1,6})[ \t]+\S/;

/**
 * Marks the lines of code blocks. With `nested`, a fence that names a language inside a code block opens another one:
 * models often put a ```bash block into the ```markdown rulebook, although Markdown then ends the outer block early.
 */
function scan(document: string, nested: boolean): { lines: Line[]; openAt: number } {
  const lines: Line[] = [];
  const open: Array<{ char: string; length: number; line: number }> = [];
  for (let start = 0; start < document.length; ) {
    const next = document.indexOf('\n', start);
    const end = next < 0 ? document.length : next + 1;
    const text = document.slice(start, end).replace(/\r?\n$/, '');
    const fence = FENCE.exec(text);
    const inner = open.at(-1);
    let inCode = Boolean(inner);
    if (fence) {
      const info = fence[2].trim();
      const closes = inner && !info && fence[1][0] === inner.char && fence[1].length >= inner.length;
      if (closes) open.pop();
      else if (!inner ? !(fence[1][0] === '`' && info.includes('`')) : nested && /^[\w+-]+$/.test(info)) {
        open.push({ char: fence[1][0], length: fence[1].length, line: lines.length });
        inCode = true;
      }
    }
    lines.push({ text, start, end, inCode });
    start = end;
  }
  return { lines, openAt: open[0]?.line ?? -1 };
}

/** The reading in which every code block is closed; when there is none, the one of the Markdown standard. */
function readLines(document: string): { lines: Line[]; openAt: number } {
  const nested = scan(document, true);
  return nested.openAt < 0 ? nested : scan(document, false);
}

/** Every line of the document, with the information whether it is part of a code block. */
export const documentLines = (markdown: string): Line[] => readLines(markdown).lines;

/** True when a code block is never closed: a document that was cut off, or half a section. */
export function hasOpenCodeBlock(markdown: string): boolean {
  return readLines(markdown).openAt >= 0;
}

/** The document without the text of its code blocks. Every other character keeps its place. */
export function blankCodeBlocks(markdown: string): string {
  return readLines(markdown)
    .lines.map((l) => (l.inCode ? ' '.repeat(l.text.length) + markdown.slice(l.start + l.text.length, l.end) : markdown.slice(l.start, l.end)))
    .join('');
}

/**
 * Every heading with the text that belongs to it, in document order. A section contains its sub-sections, so they are
 * listed as well. A single top title ends at the next heading: it holds the notes at the start, not the whole document.
 */
export function splitSections(markdown: string): DocumentSection[] {
  const headings = readLines(markdown).lines.flatMap((l) => {
    const match = l.inCode ? null : HEADING.exec(l.text);
    return match ? [{ heading: l.text.trim(), level: match[1].length, start: l.start }] : [];
  });
  const titles = headings.filter((h) => h.level === 1).length;
  const sections: DocumentSection[] = [];
  // From the end, with the nearest later heading of each level: one step per heading
  const nextOfLevel: number[] = new Array(7).fill(markdown.length);
  let nextHeading = markdown.length;
  for (let i = headings.length - 1; i >= 0; i--) {
    const h = headings[i];
    const end = h.level === 1 && titles === 1 ? nextHeading : Math.min(...nextOfLevel.slice(1, h.level + 1));
    sections.push({ ...h, end });
    nextOfLevel[h.level] = h.start;
    nextHeading = h.start;
  }
  return sections.reverse();
}

/** The section with exactly this heading line, or null when there is none or more than one. */
export function findSection(markdown: string, heading: string): DocumentSection | null {
  const wanted = heading.trim();
  const found = wanted ? splitSections(markdown).filter((s) => s.heading === wanted) : [];
  return found.length === 1 ? found[0] : null;
}

/** Line breaks of the document, and no blank lines around the text. */
function fitted(document: string, section: string): string {
  const text = section.trim().replace(/\r\n/g, '\n');
  return document.includes('\r\n') ? text.replace(/\n/g, '\r\n') : text;
}

/**
 * Puts `newSection` (heading included) in the place of the section with this heading. Everything outside the section
 * stays as it was, also the blank lines behind it. Null when the heading does not exist or exists more than once.
 */
export function replaceSection(markdown: string, heading: string, newSection: string): string | null {
  const section = findSection(markdown, heading);
  if (!section) return null;
  const old = markdown.slice(section.start, section.end);
  const blankEnd = old.slice(old.trimEnd().length);
  return markdown.slice(0, section.start) + fitted(markdown, newSection) + blankEnd + markdown.slice(section.end);
}

/** "## 2. Rules" as people read it, and as clients get it: "2. Rules" */
export const headingText = (heading: string): string => heading.replace(/^\s*#{1,6}\s+/, '').trim();

/**
 * The section a client names, by its heading line with or without the leading "#". Null when it does not exist or is
 * not clear which one is meant.
 */
export function findNamedSection(markdown: string, name: string): DocumentSection | null {
  const wanted = name.trim();
  if (!wanted) return null;
  const sections = splitSections(markdown);
  const exact = sections.filter((s) => s.heading === wanted);
  const found = exact.length ? exact : sections.filter((s) => headingText(s.heading) === wanted);
  return found.length === 1 && findSection(markdown, found[0].heading) ? found[0] : null;
}

/** Headings (as clients get them) of the main sections that are new or not the same as before. */
export function changedSections(before: string, after: string): string[] {
  const parts = (markdown: string) => splitSections(markdown).filter((s) => s.level <= 2).map((s) => ({ heading: s.heading, text: markdown.slice(s.start, s.end).replace(/\s+/g, ' ').trim() }));
  const old = new Set(parts(before).map((p) => p.text));
  return [...new Set(parts(after).filter((p) => !old.has(p.text)).map((p) => headingText(p.heading)))];
}

/** The words of a heading, without its number and marks. */
export const headingWords = (heading: string): string =>
  heading
    .replace(/^#+/, '')
    .replace(/^\s*\d{1,3}[.):]\s*/, '')
    .replace(/[*_`]/g, '')
    // Some models write "Step‑by‑Step" with special hyphens
    .replace(/[\u2010-\u2015]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

/** Adds a missing section at its place in `order` (the headings of the role's template), or at the end. */
export function insertSection(markdown: string, newSection: string, order: string[]): string {
  const words = order.map(headingWords);
  const place = words.indexOf(headingWords(newSection.trim().split(/\r?\n/, 1)[0]));
  const next = place < 0 ? undefined : splitSections(markdown).find((s) => words.indexOf(headingWords(s.heading)) > place);
  const eol = markdown.includes('\r\n') ? '\r\n' : '\n';
  const text = fitted(markdown, newSection);
  if (next) return markdown.slice(0, next.start) + text + eol + eol + markdown.slice(next.start);
  return markdown.trimEnd() + eol + eol + text + markdown.slice(markdown.trimEnd().length);
}

export interface Assumption {
  id: string;
  text: string;
}

const MAX_ASSUMPTIONS = 20;
const MAX_ASSUMPTION_CHARS = 300;
const BULLET = /^(?:[-*•+]|\d{1,3}[.)])\s+/;

/**
 * The decisions Bedrock made for the user: the entries of the note (or section) whose text starts with "Assumptions".
 * The document stays the truth; this list is only for buttons.
 */
export function readAssumptions(markdown: string): Assumption[] {
  const { lines } = readLines(markdown);
  const quoteOf = (l: Line) => /^\s*>/.test(l.text);
  const textOf = (l: Line) => l.text.replace(/^[\s>]+/, '').trimEnd();
  const isStart = (l: Line) => !l.inCode && /^[#*_\s-]*(?:\d{1,3}\.\s*)?[*_]*assumptions?\b/i.test(textOf(l).slice(0, 60)) && /^[^:]{0,60}(?::|[*_]*$)/.test(textOf(l));
  const at = lines.findIndex(isStart);
  if (at < 0) return [];

  const first = lines[at];
  const quoted = quoteOf(first);
  const underHeading = HEADING.test(quoted ? textOf(first) : first.text);
  const items: string[] = [];
  const add = (raw: string, continues: boolean) => {
    const text = raw.replace(BULLET, '').replace(/^\[[ x]\]\s+/i, '').trim();
    if (!text) return;
    if (continues && items.length) items[items.length - 1] += ` ${text}`;
    else items.push(text);
  };

  const colon = textOf(first).indexOf(':');
  if (colon >= 0) add(textOf(first).slice(colon + 1).replace(/^[*_\s]+/, ''), false);
  let bullets = false;
  for (const l of lines.slice(at + 1)) {
    if (items.length > MAX_ASSUMPTIONS) break;
    const text = textOf(l);
    if (l.inCode || quoteOf(l) !== quoted || HEADING.test(l.text) || /^\[!\w+\]/.test(text)) break;
    if (!text) {
      // A blank line ends a plain paragraph, but not a note or a section
      if (!quoted && !underHeading && items.length) break;
      continue;
    }
    const isBullet = BULLET.test(text);
    if (isBullet && !bullets) {
      bullets = true;
      // "The following was decided for you:" introduces the list and is no entry of it
      if (items.length === 1 && /:[*_]*$/.test(items[0])) items.length = 0;
    }
    add(text, bullets && !isBullet);
  }
  return items
    .map((t) => t.replace(/\*\*|__|`/g, '').replace(/\s+/g, ' ').trim())
    .filter((t) => t && !/^(?:none|n\/a|keine|ninguna|aucune)\b.{0,60}$/i.test(t))
    .slice(0, MAX_ASSUMPTIONS)
    .map((text, i) => ({ id: `a${i + 1}`, text: text.length > MAX_ASSUMPTION_CHARS ? `${text.slice(0, MAX_ASSUMPTION_CHARS - 1).trimEnd()}…` : text }));
}
