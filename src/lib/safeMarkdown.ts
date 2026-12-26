/**
 * Guards Markdown rendering against pathological inputs (e.g. 50,000 open brackets, 12,000-space headings,
 * 30,000 stars, broken link storms, or 25,000 nested quote markers) that slow down or stack-overflow the AST parser.
 * Never mutates source prompt text used by Copy, Download, or Export; when a limit is exceeded, the view falls back
 * to plain pre-wrapped text with every word preserved.
 */
export const SAFE_MD_WIDEST_GAP = 120;
export const SAFE_MD_MAX_CHARS = 60_000;
export const SAFE_MD_MAX_LINES = 2_500;
export const SAFE_MD_MAX_TAGS = 300;
export const SAFE_MD_LONG_LINE_CHARS = 2_000;
export const SAFE_MD_DELIMITER_CAP = 50;

const LONG_GAP = /[^\S\n]{121,}/g;
const DEEP_NESTING = /^(?:[ \t]*>[ \t]*){20,}|^(?:[ \t]*[-*+][ \t]+){20,}|^(?:[ \t]*\d+\.[ \t]+){20,}/m;
const LINE_HTML_TAG = /^[^\S\n]*<[a-z]/gim;
const DELIMITERS = /[[\]()*_`<>~|\\]/g;

/** Caps runs of more than 120 horizontal whitespace characters; nobody can see 12,000 spaces in a row. */
export function calmMarkdownWhitespace(text: string): string {
  return text.replace(LONG_GAP, (gap) => gap.slice(0, SAFE_MD_WIDEST_GAP));
}

export type SafeMarkdownPreparation = {
  mode: 'markdown' | 'plain';
  text: string;
};

/** Decides in O(n) time whether `text` is safe for rich AST rendering or should render as plain wrapped text. */
export function prepareSafeMarkdown(rawText: string): SafeMarkdownPreparation {
  if (!rawText) return { mode: 'markdown', text: '' };
  const quiet = calmMarkdownWhitespace(rawText);

  if (quiet.length > SAFE_MD_MAX_CHARS) {
    return { mode: 'plain', text: quiet };
  }
  if (DEEP_NESTING.test(quiet)) {
    return { mode: 'plain', text: quiet };
  }
  if ((quiet.match(LINE_HTML_TAG)?.length ?? 0) > SAFE_MD_MAX_TAGS) {
    return { mode: 'plain', text: quiet };
  }

  const lines = quiet.split('\n');
  if (lines.length > SAFE_MD_MAX_LINES) {
    return { mode: 'plain', text: quiet };
  }

  for (const line of lines) {
    if (line.length <= SAFE_MD_LONG_LINE_CHARS) continue;
    const delimCount = line.match(DELIMITERS)?.length ?? 0;
    if (delimCount >= SAFE_MD_DELIMITER_CAP || line.length > 8_000) {
      return { mode: 'plain', text: quiet };
    }
  }

  return { mode: 'markdown', text: quiet };
}
