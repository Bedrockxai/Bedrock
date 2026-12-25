import { isVisible } from './fields';

/** Everything on a page that a person can press or type into. */
export const CONTROL = 'button, a, input, select, textarea, label, summary, [role="button"], [role="link"], [role="combobox"], [role="checkbox"], [role="switch"], [role="tab"], [role="menuitem"], [contenteditable]:not([contenteditable="false"])';

/** How much larger than the box a card may be. Beyond this it is a part of the page, not of the box. */
const WIDER = 320;
const HIGHER = 300;
/** A frame that is drawn around the card. */
const FRAME = 24;

/** The site's own buttons around the box, without those that nobody can see. */
export const controlsIn = (card: HTMLElement, field: HTMLElement): HTMLElement[] => [...card.querySelectorAll<HTMLElement>(CONTROL)].filter((e) => !field.contains(e) && !e.contains(field) && isVisible(e));

function isDrawn(element: HTMLElement): boolean {
  const style = getComputedStyle(element);
  return style.boxShadow !== 'none' || parseFloat(style.borderTopWidth) > 0 || !/^(transparent|rgba\(\d+, \d+, \d+, 0\))$/.test(style.backgroundColor);
}

/** The card with the box and the site's buttons in it. Null: this box has none, so it is not the main box of a chat. */
export function cardOf(field: HTMLElement): HTMLElement | null {
  const box = field.getBoundingClientRect();
  const { body } = field.ownerDocument;
  let card = field.parentElement;
  for (; ; card = card.parentElement) {
    if (!card || card === body) return null;
    const { width, height } = card.getBoundingClientRect();
    if (width > box.width + WIDER || height > box.height + HIGHER) return null;
    if (controlsIn(card, field).length) break;
  }
  const inner = card.getBoundingClientRect();
  for (let up = card.parentElement; up && up !== body; up = up.parentElement) {
    const outer = up.getBoundingClientRect();
    if (Math.max(inner.left - outer.left, outer.right - inner.right, inner.top - outer.top, outer.bottom - inner.bottom) > FRAME) break;
    if (isDrawn(up)) card = up;
  }
  return card;
}
