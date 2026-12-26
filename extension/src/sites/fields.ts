import type { FieldRule } from './types';

/** Input types that hold ordinary text. Everything else (password, email, tel, number, hidden, date) is refused. */
const TEXT_TYPES = new Set(['', 'text', 'search']);
/** A word of its own, also in names like `user_pin`, but not a part of another word. */
const word = (w: string) => `(?<![a-z])(${w})(?![a-z])`;
const NUMBER = '(no(?![a-z])|num)';
const SECRET = new RegExp(
  [
    'pass(word|code|phrase)',
    `(credit|debit|card).{0,3}${NUMBER}`,
    '(?<![a-z])cc-?(num|csc|exp)',
    word('cv[cv]2?|otp|2fa|pin|ssn|iban|pwd'),
    'one.?time|security.?code',
    // Keys of programs, and the words that open a wallet
    '(api|access|private|secret|encryption|signing|ssh).?key',
    '(access|auth|bearer|refresh|api|session|bot).?token',
    '(client|api|app|webhook|shared).?secret|secret.?(value|phrase)',
    '(seed|recovery|backup).?(phrase|code|words)|mnemonic',
    // Numbers of accounts and people
    `account.?${NUMBER}|aadhaa?r|(?<![a-z])pan.?(card|${NUMBER})`,
  ].join('|'),
  'i',
);
const SEARCH = /\bsearch\b/i;

const labelOf = (e: Element) => ['name', 'id', 'aria-label', 'placeholder', 'autocomplete', 'data-testid'].map((a) => e.getAttribute(a) ?? '').join(' ');

/** What stands next to the box. A long text is an explanation and no name, for example "Do not write passwords here". */
function captionOf(element: HTMLElement): string {
  const { ownerDocument: page, textContent: own } = element;
  const labels = 'labels' in element ? [...((element as HTMLTextAreaElement).labels ?? [])] : [];
  const named = (element.getAttribute('aria-labelledby') ?? '').split(/\s+/).map((id) => id && page.getElementById(id));
  // A label can lie around its box. What is in the box does not count
  const texts = [...labels, ...named].map((e) => (e ? (e.textContent ?? '').replace(own || '\0', '').trim() : ''));
  return texts.filter((text) => text.length <= 60).join(' ');
}

/** Passwords, cards, keys and codes. Never read, never filled, whatever the person clicks. */
export function isSecret(element: HTMLElement): boolean {
  if (element.tagName === 'INPUT') {
    const input = element as HTMLInputElement;
    if (!TEXT_TYPES.has((input.getAttribute('type') ?? '').toLowerCase())) return true;
    // Boxes for a code: a few digits
    if (input.inputMode === 'numeric' && input.maxLength > 0 && input.maxLength <= 12) return true;
  }
  const auto = (element.getAttribute('autocomplete') ?? '').toLowerCase();
  return /\bcc-|one-time-code|-password|^password/.test(auto) || SECRET.test(`${labelOf(element)} ${captionOf(element)}`);
}

export function isSearch(element: HTMLElement): boolean {
  return element.getAttribute('type') === 'search' || element.getAttribute('role') === 'searchbox' || Boolean(element.closest('[role="search"], search')) || SEARCH.test(labelOf(element));
}

export function isVisible(element: Element): boolean {
  if (!element.isConnected || element.closest('[hidden], [inert]')) return false;
  const box = element.getBoundingClientRect();
  if (box.width < 2 || box.height < 2) return false;
  // Also knows whether something around it is hidden. Older versions of Chrome use the first two names
  if (typeof element.checkVisibility === 'function') return element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true, opacityProperty: true, visibilityProperty: true });
  const style = element.ownerDocument.defaultView?.getComputedStyle(element);
  return !style || (style.visibility !== 'hidden' && style.display !== 'none' && style.opacity !== '0');
}

export function isEditable(element: HTMLElement): boolean {
  if (element.tagName === 'TEXTAREA' || element.tagName === 'INPUT') {
    const field = element as HTMLTextAreaElement;
    return !field.disabled && !field.readOnly;
  }
  const value = element.getAttribute('contenteditable');
  return value !== null && value !== 'false' && element.getAttribute('aria-disabled') !== 'true' && element.getAttribute('aria-readonly') !== 'true';
}

/** A box that a person can type an idea into. */
export const isUsable = (element: HTMLElement): boolean => isEditable(element) && isVisible(element) && !isSecret(element);

/** Code editors and terminals. Builders show them next to the chat. The names belong to the libraries, not to a site. */
const CODE = '.cm-editor, .CodeMirror, .monaco-editor, .ace_editor, .xterm';

/** The main box of a chat site: usable, no search, no code, and not part of a dialog that lies on top. */
export const isComposer = (element: HTMLElement): boolean => isUsable(element) && !isSearch(element) && !element.closest(`dialog, [role="dialog"], [aria-modal="true"], ${CODE}`);

/** Whether a part of it can be seen without scrolling. */
export function isInWindow(element: Element): boolean {
  const { top, bottom } = element.getBoundingClientRect();
  return bottom > 0 && top < (element.ownerDocument.defaultView?.innerHeight ?? 0);
}

/**
 * The first box that one of the rules finds. Of several: the one the person is in, else the lowest that can be seen,
 * because chats have their box at the bottom, else the first on the page.
 */
export function byRules(root: Document, rules: readonly FieldRule[]): HTMLElement | null {
  for (const rule of rules) {
    const hits = [...root.querySelectorAll<HTMLElement>(rule.selector)].filter((e) => rule.accept(e));
    if (!hits.length) continue;
    const current = hits.find((e) => e.contains(root.activeElement));
    const low = hits.filter(isInWindow).reduce<HTMLElement | null>((best, e) => (best && best.getBoundingClientRect().bottom >= e.getBoundingClientRect().bottom ? best : e), null);
    return current ?? low ?? hits[0] ?? null;
  }
  return null;
}
