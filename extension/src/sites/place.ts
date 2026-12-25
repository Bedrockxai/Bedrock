import { CONTROL, controlsIn } from './card';
import type { AnchorPlacement } from './types';

/** The button is a square of this size. */
export const SIZE = 32;
/** Room between the button and the site's own ones. */
const GAP = 6;
/** The least room between the button and the edge of the card that it stands in. */
const EDGE = 8;
/** Room between the button and the card, when it stands next to it. */
const BESIDE = 8;
/** Cards up to this height have one line. The button stands in the middle of their side then. */
const ONE_LINE = 72;

/** `row`: between the site's own buttons. The others are outside of the card: at its end, above that corner, at its start. */
export type Where = 'row' | 'end' | 'above' | 'start';
export interface Spot {
  where: Where;
  x: number;
  y: number;
}
/** `covered`: something lies on the card, for example an open menu. It will go away again, so no other place is looked for. */
type Look = 'free' | 'taken' | 'covered';

const middle = (r: DOMRect): number => r.top + r.height / 2;
const isRtl = (card: HTMLElement): boolean => getComputedStyle(card).direction === 'rtl';

/** Free parts of the row with the site's own buttons, from its end to its start. */
function inRow(card: HTMLElement, field: HTMLElement): Spot[] {
  const tools = controlsIn(card, field).map((e) => e.getBoundingClientRect());
  const [first, ...rest] = tools;
  if (!first) return [];
  const c = card.getBoundingClientRect();
  const f = field.getBoundingClientRect();
  const line = middle(rest.reduce((low, r) => (middle(r) > middle(low) ? r : low), first));
  // In the middle of the row, but not into the text above it and not over the edge of the card
  const top = f.bottom <= line ? f.bottom + 1 : c.top + 2;
  const y = Math.min(Math.max(line - SIZE / 2, top), c.bottom - 2 - SIZE);
  if (Math.abs(y + SIZE / 2 - line) > 6) return [];
  // What stands in this row. With one line that is also the box itself
  const taken = [...tools, f].filter((r) => r.top < y + SIZE && r.bottom > y).sort((a, b) => a.left - b.left);
  // As far from the edge of the card as the site's own buttons are
  const edge = Math.max(EDGE, Math.min(...taken.map((r) => Math.min(r.left - c.left, c.right - r.right))));
  const gaps: [number, number][] = [];
  let from = c.left + edge - GAP;
  for (const r of [...taken, new DOMRect(c.right - edge + GAP, y, 0, SIZE)]) {
    if (r.left - from >= SIZE + 2 * GAP) gaps.push([from, r.left]);
    from = Math.max(from, r.right);
  }
  const rtl = isRtl(card);
  if (!rtl) gaps.reverse();
  return gaps.flatMap(([left, right]) => {
    const xs = [right - GAP - SIZE, left + GAP];
    return (rtl ? xs.reverse() : xs).map((x) => ({ where: 'row' as const, x, y }));
  });
}

function outside(card: HTMLElement): Spot[] {
  const c = card.getBoundingClientRect();
  const y = c.height <= ONE_LINE ? middle(c) - SIZE / 2 : c.top;
  const [left, right] = [c.left - BESIDE - SIZE, c.right + BESIDE];
  const rtl = isRtl(card);
  return [
    { where: 'end', x: rtl ? left : right, y },
    { where: 'above', x: rtl ? c.left : c.right - SIZE, y: c.top - BESIDE - SIZE },
    { where: 'start', x: rtl ? right : left, y },
  ];
}

const touches = (a: DOMRect, b: DOMRect): boolean => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

/** Whether words of this element, and not of those in it, stand here. */
function hasWords(element: Element, area: DOMRect): boolean {
  const range = document.createRange();
  for (const node of element.childNodes) {
    if (node.nodeType !== Node.TEXT_NODE || !node.nodeValue?.trim()) continue;
    range.selectNodeContents(node);
    if ([...range.getClientRects()].some((r) => touches(r, area))) return true;
  }
  return false;
}

/** Part of a menu, a dialog or a bar that lies over the page around the card. */
function isLayer(element: Element, card: HTMLElement): boolean {
  for (let e: Element | null = element; e && !e.contains(card); e = e.parentElement) {
    const { position, zIndex } = getComputedStyle(e);
    if (position === 'fixed' || (position !== 'static' && Number(zIndex) > 0) || e.matches('dialog, [popover], [role="dialog"], [role="menu"], [role="listbox"], [role="tooltip"]')) return true;
  }
  return false;
}

const MEDIA = 'img, svg, video, canvas, iframe, object, embed';

/** The elements of the page at this point, the topmost first. Our own button does not count. */
const allAt = (x: number, y: number, own: Element): Element[] => document.elementsFromPoint(x, y).filter((e) => e !== own);

/** Only the topmost one. The browser finds that much faster than all of them. */
function topAt(x: number, y: number, own: Element): Element | undefined {
  const hit = document.elementFromPoint(x, y);
  return hit === own ? allAt(x, y, own)[0] : (hit ?? undefined);
}

/** Looks at the page itself, point by point: what a person would see at this place. */
function look({ where, x, y }: Spot, card: HTMLElement, own: Element): Look {
  // In the row the distance to the site's buttons is measured already, and above it the text may be close
  const rim = where === 'row' ? 0 : 3;
  const area = new DOMRect(x - rim, y - rim, SIZE + 2 * rim, SIZE + 2 * rim);
  const { clientWidth, clientHeight } = document.documentElement;
  if (area.left < 0 || area.top < 0 || area.right > clientWidth || area.bottom > clientHeight) return where === 'row' ? 'covered' : 'taken';
  const hits = new Set<Element>();
  for (let i = 0; i < 25; i++) {
    const [px, py] = [area.left + ((i % 5) * area.width) / 4, area.top + (Math.floor(i / 5) * area.height) / 4];
    const hit = topAt(px, py, own);
    if (!hit) return 'covered';
    // Outside of a round corner of the card
    if (where === 'row' && !card.contains(hit) && !allAt(px, py, own).some((e) => card.contains(e))) return 'taken';
    hits.add(hit);
  }
  for (const hit of hits) {
    if (where === 'row' ? !card.contains(hit) : isLayer(hit, card)) return 'covered';
    const pressed = hit.closest(CONTROL);
    if ((pressed && !pressed.contains(card)) || hit.closest(MEDIA) || hasWords(hit, area)) return 'taken';
  }
  return 'free';
}

/** The box can be seen and nothing lies on it. */
function isOpen(card: HTMLElement, field: HTMLElement, own: Element): boolean {
  const { left, right, top, bottom } = field.getBoundingClientRect();
  const [from, to] = [Math.max(top, 0), Math.min(bottom, document.documentElement.clientHeight)];
  if (to - from < 10) return false;
  const hit = topAt((left + right) / 2, (from + to) / 2, own);
  return hit !== undefined && card.contains(hit);
}

/**
 * A place for the button that covers none of the site's buttons, links and words. `last`: where it was before. It stays
 * there as long as it can, so that it does not jump. Null: there is no such place right now.
 */
export function findSpot({ element: card, position, minWidth }: AnchorPlacement, field: HTMLElement, own: Element, last: Where | null): Spot | null {
  if (field.getBoundingClientRect().width < minWidth || !isOpen(card, field, own)) return null;
  const spots = [...(position === 'insideEnd' ? inRow(card, field) : []), ...outside(card)];
  for (const spot of [...spots.filter((s) => s.where === last), ...spots.filter((s) => s.where !== last)]) {
    const seen = look(spot, card, own);
    if (seen === 'free') return spot;
    if (seen === 'covered') return null;
  }
  return null;
}

/** What lies at three points of a place. As long as this is the same, and the box is open, the place is as free as it was. */
export function underneath({ x, y }: Spot, card: HTMLElement, field: HTMLElement, own: Element): (Element | undefined)[] | null {
  if (!isOpen(card, field, own)) return null;
  return [2, SIZE / 2, SIZE - 2].map((d) => topAt(x + d, y + d, own));
}

/** The same place after the card has moved or grown. Cheap, so it can be done before the page is drawn again. */
export function carry(spot: Spot, before: DOMRect, now: DOMRect, rtl: boolean): Spot {
  const side = (spot.where === 'start') === rtl ? 'right' : 'left';
  const edge = spot.where === 'row' ? 'bottom' : 'top';
  return { ...spot, x: spot.x + now[side] - before[side], y: spot.y + now[edge] - before[edge] };
}
