// @ts-nocheck It is checked where it comes from.
/**
 * A copy. Change the source, then run: node scripts/sync-copies.mjs
 * Source: src/lib/markdown.ts of the Bedrock app, as of 2026-12-25
 * sha256: 1a67e8a676b1aa65ac718bf71a2cde4b01efa997e76e3583d5987bb6270ca210
 */
/** A small Markdown reader for answers and saved prompts. It never drops text: anything it does not know stays as written. */
export type Block =
  | { type: 'heading'; level: number; text: string }
  /** `lead`: so many characters at the start are a label. `depth`: it belongs to a list item. */
  | { type: 'text'; text: string; lead?: number; depth?: number }
  | { type: 'item'; mark: string; depth: number; text: string; lead?: number; task?: 'open' | 'done' }
  | { type: 'quote'; text: string; note?: Note }
  /** A part between `<name>` and `</name>`, the way prompts for AI agents are often divided. */
  | { type: 'tag'; name: string; text: string }
  | { type: 'code'; lang: string; text: string }
  | { type: 'table'; rows: string[][] }
  | { type: 'rule' };

export type Note = 'note' | 'tip' | 'important' | 'warning' | 'caution';

export interface Run {
  text: string;
  bold?: boolean;
  italic?: boolean;
  code?: boolean;
  strike?: boolean;
  href?: string;
}

const FENCE = /^\s*(`{3,}|~{3,})\s*([^`]*)$/;
const HEAD = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const ITEM = /^(\s*)([-*+]|\d{1,4}[.)])\s+(.*)$/;
const RULE = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/;
const DIVIDER = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
const NOTE = /^\s*\[!(note|tip|important|warning|caution)\]\s*(.*)$/i;
const TASK = /^\[([ xX])\]\s+/;
const TAG = /^\s*<([A-Za-z][\w:-]*)((?:\s[^<>]*)?)>(.*)$/;
/** Tags of web pages are part of what the text talks about, not a division of it. */
const HTML = new Set('a abbr article aside audio b body br button canvas code div em fieldset footer form h1 h2 h3 h4 h5 h6 head header hr html i iframe img input label li link main meta nav ol option p path pre script section select span strong style sub sup svg table tbody td template textarea th thead tr ul video'.split(' '));
/** Without an end they are still a division: the rest is on its way, or was forgotten. */
const PARTS = new Set('role persona identity context background task goal objective objectives instructions directives rules constraints guidelines requirements examples example input output format workflow steps protocol tone'.split(' '));
/** Blocks in these languages hold text that people read. A block of code inside does not end them. */
const READ = new Set(['', 'markdown', 'md', 'mdx', 'prompt', 'text', 'txt', 'plaintext', 'plain', 'xml']);
const language = (lang: string) => lang.trim().toLowerCase().split(/[\s{:]/)[0];
const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, '')
    .split(/(?<!\\)\|/)
    .map((s) => s.trim().replace(/\\\|/g, '|'));

export function parseMarkdown(source: string): Block[] {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const out: Block[] = [];
  // How far the open list items stand in, so two, three or four spaces all count as one step
  let steps: number[] = [];
  // Tags without an end, so the rest of the text is searched only once for each name
  const open = new Set<string>();
  let para: string[] = [];
  const flush = () => {
    if (para.length) {
      const inside = steps.length > 0 && para.every((l) => /^\s{2,}/.test(l));
      out.push({ type: 'text', text: inside ? para.map((l) => l.trim()).join('\n') : para.join('\n'), ...(inside ? { depth: steps.length } : {}) });
      if (!inside) steps = [];
    }
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fence = FENCE.exec(line);
    if (fence) {
      flush();
      const close = new RegExp(`^\\s*${fence[1][0]}{${fence[1].length},}\\s*$`);
      const readable = READ.has(language(fence[2]));
      const inset = /^\s*/.exec(line)![0].length;
      const body: string[] = [];
      let inner = false;
      while (++i < lines.length) {
        if (close.test(lines[i])) {
          if (!inner) break;
          inner = false;
        } else if (readable && !inner && FENCE.exec(lines[i])?.[1][0] === fence[1][0] && FENCE.exec(lines[i])![2].trim()) inner = true;
        // A block inside a list item is written further in
        body.push(inset ? lines[i].replace(new RegExp(`^\\s{0,${inset}}`), '') : lines[i]);
      }
      out.push({ type: 'code', lang: fence[2].trim(), text: body.join('\n') });
      continue;
    }
    if (!line.trim()) {
      flush();
      continue;
    }
    const tag = TAG.exec(line);
    const part = tag && !HTML.has(tag[1].toLowerCase()) ? tagged(lines, i, tag, open) : null;
    if (part) {
      flush();
      steps = [];
      out.push({ type: 'tag', name: tag![1] + tag![2].trimEnd(), text: part.text });
      i = part.end;
      continue;
    }
    if (para.length === 1 && /^\s{0,3}={3,}\s*$/.test(line)) {
      out.push({ type: 'heading', level: 1, text: para[0].trim() });
      para = [];
      continue;
    }
    const head = HEAD.exec(line);
    if (head) {
      flush();
      steps = [];
      out.push({ type: 'heading', level: head[1].length, text: head[2] });
      continue;
    }
    if (RULE.test(line)) {
      flush();
      out.push({ type: 'rule' });
      continue;
    }
    if (line.includes('|') && i + 1 < lines.length && lines[i + 1].includes('-') && lines[i + 1].includes('|') && DIVIDER.test(lines[i + 1])) {
      flush();
      const rows = [cells(line)];
      i++;
      while (i + 1 < lines.length && lines[i + 1].includes('|') && lines[i + 1].trim()) rows.push(cells(lines[++i]));
      out.push({ type: 'table', rows });
      continue;
    }
    const item = ITEM.exec(line);
    if (item) {
      flush();
      const inset = item[1].replace(/\t/g, '    ').length;
      while (steps.length && steps[steps.length - 1] >= inset) steps.pop();
      steps.push(inset);
      const task = TASK.exec(item[3]);
      out.push({ type: 'item', mark: /\d/.test(item[2]) ? item[2] : '•', depth: Math.min(4, steps.length - 1), text: task ? item[3].slice(task[0].length) : item[3], ...(task ? { task: task[1] === ' ' ? 'open' : 'done' } : {}) });
      continue;
    }
    if (/^\s*>/.test(line)) {
      flush();
      const body = [line.replace(/^\s*>\s?/, '')];
      while (i + 1 < lines.length && /^\s*>/.test(lines[i + 1])) body.push(lines[++i].replace(/^\s*>\s?/, ''));
      const note = NOTE.exec(body[0]);
      if (note) body.splice(0, 1, ...(note[2] ? [note[2]] : []));
      out.push({ type: 'quote', text: body.join('\n'), ...(note ? { note: note[1].toLowerCase() as Note } : {}) });
      continue;
    }
    const last = out[out.length - 1];
    // A wrapped line under a list item belongs to it
    if (!para.length && last?.type === 'item' && /^\s{2,}\S/.test(line) && lines[i - 1]?.trim()) last.text += '\n' + line.trim();
    else para.push(line);
  }
  flush();
  return /\*\*|__/.test(source) || out.some((b) => b.type === 'heading') ? out : out.map(labelled);
}
/** From a tag to its end. Null: there is no end, and the name is not one that divides a prompt. */
function tagged(lines: string[], from: number, tag: RegExpExecArray, open: Set<string>): { text: string; end: number } | null {
  const end = `</${tag[1]}>`;
  const first = tag[3].trim();
  if (first.endsWith(end)) return { text: first.slice(0, -end.length).trim(), end: from };
  const until = (to: number, last = '') => [first, ...lines.slice(from + 1, to), last].filter((l, i, all) => l.trim() || (i > 0 && i < all.length - 1)).join('\n');
  for (let i = from + 1; i < lines.length && !open.has(tag[1]); i++) {
    const line = lines[i].trimEnd();
    if (line.endsWith(end)) return { text: until(i, line.slice(0, -end.length)), end: i };
  }
  open.add(tag[1]);
  return !first && PARTS.has(tag[1].toLowerCase().split(/[_-]/).pop()!) ? { text: until(lines.length), end: lines.length } : null;
}
/** A prompt without any marks still has labels: "Goal: …" in a list, a line that announces a list, a line in capitals. */
function labelled(b: Block, i: number, all: Block[]): Block {
  if (b.type === 'item') {
    const m = /^[\p{Lu}\p{N}"“][^:\n.!?<>`]{0,47}:(?=\s\S|$)/u.exec(b.text);
    return m && m[0].split(/\s+/).length < 8 ? { ...b, lead: m[0].length } : b;
  }
  if (b.type !== 'text' || b.text.includes('\n')) return b;
  const next = all[i + 1]?.type;
  const announces = b.text.length < 90 && /:\s*$/.test(b.text) && (next === 'item' || next === 'code');
  return announces || /^[A-Z][A-Z0-9 &/,()-]{2,50}:?$/.test(b.text) ? { ...b, lead: b.text.length } : b;
}

/** How a block of code should be shown. Prompts keep whole rulebooks, single prompts and drawings in such blocks. */
export function codeKind(lang: string, text: string): 'document' | 'prose' | 'drawing' | 'code' {
  const l = language(lang);
  if (l === 'markdown' || l === 'md' || l === 'mdx') return 'document';
  const lines = text.split('\n').filter((s) => s.trim());
  if (lines.filter((s) => /[─│├└┌┐┘┬┴┼═║╔╗╚╝]|^[\s|]*(\+|\||`|\\)-{2,}/.test(s)).length > 1) return 'drawing';
  if (!READ.has(l) || !lines.length) return 'code';
  const words = text.split(/\s+/).filter(Boolean).length / lines.length;
  const signs = (text.match(/[{}();=$\\|]/g)?.length ?? 0) / text.length;
  const parts = parseMarkdown(text).filter((b) => b.type === 'tag' || (b.type === 'heading' && b.level > 1)).length;
  if (parts && words > 3.5 && signs < 0.03) return 'document';
  return l !== 'xml' && words >= 6 && signs < 0.03 ? 'prose' : 'code';
}

export interface Leaf {
  depth: number;
  name: string;
  note: string;
}
/** A list of folders and files drawn with lines. Null: the drawing is something else. */
export function parseTree(text: string): Leaf[] | null {
  const rows: { at: number; branch: boolean; name: string; note: string }[] = [];
  for (const line of text.replace(/\t/g, '    ').split('\n')) {
    if (!line.replace(/[│|\s]/g, '')) continue;
    const m = /^([│|\s\u00a0]*)((?:[├└+`\\]|\|)[─-]{1,3}\s*)?((?![│|─]|-{1,3}\s)\S.*)$/.exec(line);
    if (!m || /[─│├└┌┐┘┬┴┼═║╔╗╚╝]/.test(m[3])) return null;
    const cut = /^(.*?\S)(?:\s+(?:#|\/\/|←|<-|—|–)\s*|\s{2,})(\S.*)$/.exec(m[3]);
    rows.push({ at: m[1].length + (m[2]?.length ?? 0), branch: !!m[2], name: cut?.[1] ?? m[3].trimEnd(), note: cut?.[2].trimEnd() ?? '' });
  }
  if (rows.filter((x) => x.branch).length < 2) return null;
  const places = [...new Set(rows.map((x) => x.at))].sort((a, b) => a - b);
  return rows.map(({ at, name, note }) => ({ depth: Math.min(8, places.indexOf(at)), name, note }));
}

const INLINE = /\\[*_`~]|(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)|\*\*(?=\S)([\s\S]*?\S)\*\*(?!\*)|__(?=\S)([\s\S]*?\S)__|~~(?=\S)([\s\S]*?\S)~~|\*(?=[^\s*])([^*\n]*[^\s*])\*|(?<![\w])_(?=[^\s_])([^_\n]*[^\s_])_(?![\w])|\[([^\]\n]+)\]\(([^)\s]+)\)/g;
export function parseInline(text: string, style: Omit<Run, 'text'> = {}): Run[] {
  const out: Run[] = [];
  let at = 0;
  const add = (s: string, extra: Omit<Run, 'text'> = {}) => s && out.push({ text: extra.code ? s : s.replace(/<br\s*\/?>\n?/gi, '\n').replace(/&nbsp;/g, ' ').replace(/\\([*_`#|~])/g, '$1'), ...style, ...extra });
  for (const m of text.matchAll(INLINE)) {
    add(text.slice(at, m.index));
    if (m[0][0] === '\\') add(m[0]);
    else if (m[2] !== undefined) add(m[2], { code: true });
    else if (m[3] ?? m[4]) out.push(...parseInline(m[3] ?? m[4], { ...style, bold: true }));
    else if (m[5]) out.push(...parseInline(m[5], { ...style, strike: true }));
    else if (m[6] ?? m[7]) out.push(...parseInline(m[6] ?? m[7], { ...style, italic: true }));
    else if (m[8]) add(m[8], { href: m[9] });
    at = m.index + m[0].length;
  }
  add(text.slice(at));
  return out;
}
