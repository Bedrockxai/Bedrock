import { cardOf } from './card';
import { byRules, isComposer } from './fields';
import { siteOf, type Site } from './hosts';
import type { FieldRule, SiteAdapter } from './types';

/** Narrower boxes get no button. The shortcut and the toolbar still work. */
const MIN_WIDTH = 280;

const hasLines = (element: HTMLElement): boolean => element.getAttribute('aria-multiline') !== 'false';

/**
 * Two ways to find the box of a chat: by what the site says about it for screen readers, and by what kind of element it
 * is. Both want the site's buttons next to it. Neither uses a class name or a word, so a new look or another language
 * changes nothing.
 */
const RULES: readonly FieldRule[] = [
  {
    description: 'By its role: a text box with several lines, with buttons next to it',
    selector: '[role="textbox"]',
    accept: (e) => isComposer(e) && hasLines(e) && cardOf(e) !== null,
  },
  {
    description: 'By its structure: a large box that can be typed in, inside a card with buttons',
    selector: 'textarea, [contenteditable]:not([contenteditable="false"])',
    accept: (e) => !e.parentElement?.closest('[contenteditable]:not([contenteditable="false"])') && isComposer(e) && cardOf(e) !== null,
  },
];

/** A site with one chat box. `own`: names that only this site uses, seen on its live page. They are tried first. */
export function chat(site: Site, own: readonly FieldRule[] = []): SiteAdapter {
  const rules = [...own, ...RULES];
  return {
    id: site.id,
    displayName: site.name,
    rules,
    matches: (url) => siteOf(url.href)?.id === site.id,
    findField: (root) => byRules(root, rules),
    findAnchor(field) {
      const element = cardOf(field);
      return element && { element, position: 'insideEnd', minWidth: MIN_WIDTH };
    },
  };
}
