// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { controlsIn } from '../../src/sites/card';
import { carry, findSpot, SIZE, type Spot, type Where } from '../../src/sites/place';
import { adapterFor } from '../../src/sites/registry';
import { get } from './dom';
import { drawing, scrollTo, stage } from './stage';

const own = document.createElement('i');
const ADDRESS = { bolt: 'https://bolt.new/', v0: 'https://v0.app/chat/x' };
const DRAWINGS = ['bolt/wide', 'bolt/narrow', 'v0/wide', 'v0/narrow'] as const;
const adapterOf = (name: string) => adapterFor(name.startsWith('bolt') ? ADDRESS.bolt : ADDRESS.v0);
const rectOf = ({ x, y }: Spot) => new DOMRect(x, y, SIZE, SIZE);
const touches = (a: DOMRect, b: DOMRect) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

/** The place of the button on a page, looked for from the start. */
function spotOn(name: string, last: Where | null = null): Spot | null {
  const adapter = adapterOf(name);
  const field = adapter.findField(document);
  const anchor = field && adapter.findAnchor(field);
  return anchor && findSpot(anchor, field, own, last);
}

describe.each(DRAWINGS)('the live page %s, as it was recorded', (name) => {
  const box = () => adapterOf(name).findField(document);

  it('has the right box and the right card', () => {
    drawing(name);
    expect(box()).toBe(get('[data-field]'));
    expect(adapterOf(name).findAnchor(get('[data-field]'))?.element).toBe(get('[data-card]'));
  });

  it.each([
    ['the class names', / (class|id)="[^"]*"/g],
    ['the roles and labels', / (role|aria-[a-z]+|class|id)(="[^"]*")?/g],
    ['every name', / (class|id|name|placeholder|data-(?!size|field|card)[a-z-]+|aria-[a-z]+)(="[^"]*")?/g],
  ])('is found without %s', (_, names) => {
    drawing(name, (html) => html.replace(names, ''));
    expect(box()).toBe(get('[data-field]'));
  });

  it('does not take a search, a hidden box or one in a dialog', () => {
    const more = (inside: string, y: number) => `<div data-size="20 ${y} 340 70">${inside}<button data-size="24 ${y + 40} 30 30">x</button></div>`;
    const text = (y: number, attributes: string) => `<div role="textbox" contenteditable="true" aria-multiline="true" data-size="20 ${y} 340 40" ${attributes}></div>`;
    const wrong = [`<div role="search">${more(text(500, ''), 500)}</div>`, more(text(560, 'style="visibility:hidden"'), 560), `<div role="dialog">${more(text(620, ''), 620)}</div>`, `<div class="cm-editor">${more(text(690, ''), 690)}</div>`, more(text(700, 'aria-label="Search"'), 700)];
    drawing(name, (html) => html + wrong.join(''));
    expect(document.querySelectorAll('[role="textbox"]').length).toBeGreaterThan(5);
    expect(box()).toBe(get('[data-field]'));
  });

  it('has room for the button between the site’s own ones', () => {
    drawing(name);
    const spot = spotOn(name);
    expect(spot).toMatchObject({ where: 'row' });
    const place = rectOf(spot!);
    const card = get('[data-card]');
    const others = [...controlsIn(document.body, get('[data-field]')), get('[data-field]')].map((e) => e.getBoundingClientRect());
    expect(others.length).toBeGreaterThan(4);
    expect(others.filter((r) => touches(r, place))).toEqual([]);
    const { left, right, top, bottom } = card.getBoundingClientRect();
    expect(place.left >= left && place.right <= right && place.top >= top && place.bottom <= bottom).toBe(true);
  });
});

/** Shapes of text boxes that builders and chats commonly have. Made up for these tests, not seen on a site. */
interface Shape {
  card?: string;
  field?: string;
  /** The site's own buttons in the card. */
  tools?: string[];
  attributes?: string;
  /** Anything else on the page. */
  more?: string;
  size?: { width: number; height: number };
}
const ROW = ['112 672 32 32', '716 672 32 32', '756 672 32 32'];
function shape({ card = '100 600 700 116', field = '112 612 676 50', tools = ROW, attributes = '', more = '', size }: Shape = {}): void {
  const buttons = tools.map((at) => `<button data-size="${at}"></button>`).join('');
  stage(`<main data-size="0 0 ${size?.width ?? 1280} 800"><div id="card" data-size="${card}" ${attributes}><textarea data-size="${field}"></textarea>${buttons}</div>${more}</main>`, size);
}
const spot = (last: Where | null = null) => spotOn('bolt', last);
/** One line of text between the site's buttons: no room in the card. */
const LINE: Shape = { card: '100 700 700 52', field: '150 710 600 32', tools: ['108 710 32 32', '760 710 32 32'] };
const MENU = (at: string) => `<div role="menu" style="z-index:5" data-size="${at}"><button data-size="${at}">x</button></div>`;

describe('where the button goes', () => {
  it('into the row of the site’s buttons, before the last group', () => {
    shape();
    expect(spot()).toEqual({ where: 'row', x: 716 - 6 - SIZE, y: 672 });
  });

  it('to the end of the row, as far from the edge as the site’s own buttons', () => {
    shape({ tools: ['112 672 32 32'] });
    expect(spot()).toEqual({ where: 'row', x: 800 - 12 - SIZE, y: 672 });
  });

  it('to the other end when a round corner is in the way', () => {
    shape({ tools: ['108 680 32 32'], attributes: 'data-round="40"' });
    expect(spot()).toEqual({ where: 'row', x: 140 + 6, y: 680 });
  });

  it('into the lowest row when there are several, and also when they stand above the text', () => {
    shape({ card: '100 560 700 156', field: '112 572 676 50', tools: ['112 630 600 32', ...ROW] });
    expect(spot()).toMatchObject({ where: 'row', y: 672 });
    shape({ field: '112 650 676 60', tools: ['112 608 32 32'] });
    expect(spot()).toEqual({ where: 'row', x: 756, y: 608 });
  });

  it('into a row that is a little lower than the button, but not over the text', () => {
    shape({ card: '100 600 700 98', tools: ['112 666 28 28'] });
    expect(spot()).toEqual({ where: 'row', x: 756, y: 664 });
    shape({ card: '100 600 700 90', tools: ['112 666 20 20'] });
    expect(spot()).toMatchObject({ where: 'end' });
  });

  it('next to a card without room, in the middle of its side when it has one line', () => {
    shape(LINE);
    expect(spot()).toEqual({ where: 'end', x: 808, y: 710 });
    shape({ tools: ['112 672 676 32'] });
    expect(spot()).toEqual({ where: 'end', x: 808, y: 600 });
  });

  it('above it when there is no room beside it, then to its other side', () => {
    const size = { width: 820, height: 800 };
    shape({ ...LINE, size });
    expect(spot()).toEqual({ where: 'above', x: 768, y: 660 });
    shape({ ...LINE, size, more: '<p data-size="600 640 200 50">The last words of the chat</p>' });
    expect(spot()).toEqual({ where: 'start', x: 60, y: 710 });
    shape({ ...LINE, size, more: '<p data-size="600 640 200 50">The last words of the chat</p><img data-size="50 700 40 40">' });
    expect(spot()).toBeNull();
  });

  it('to the left where people write from right to left', () => {
    shape({ attributes: 'style="direction: rtl"' });
    expect(spot()).toEqual({ where: 'row', x: 144 + 6, y: 672 });
    shape({ ...LINE, attributes: 'style="direction: rtl"' });
    expect(spot()).toEqual({ where: 'end', x: 60, y: 710 });
    shape({ ...LINE, attributes: 'style="direction: rtl"', more: '<a href="#" data-size="40 700 50 50">Help</a>' });
    expect(spot()).toEqual({ where: 'above', x: 100, y: 660 });
  });

  it('stays where it is as long as there is room, so that it does not jump', () => {
    shape();
    expect(spot('end')).toMatchObject({ where: 'end' });
    shape({ more: '<img data-size="805 590 60 60">' });
    expect(spot('end')).toMatchObject({ where: 'row' });
  });
});

describe('when there is no button', () => {
  it('in a box narrower than 280 px', () => {
    shape({ card: '100 600 304 116', field: '112 612 279 50', tools: [] });
    expect(spot()).toBeNull();
    shape({ card: '100 600 304 116', field: '112 612 279 50', tools: ['112 672 32 32'] });
    expect(spot()).toBeNull();
    shape({ card: '100 600 304 116', field: '112 612 280 50', tools: ['112 672 32 32'] });
    expect(spot()).not.toBeNull();
  });

  it('while a menu of the site lies over the row or next to the card', () => {
    shape({ more: MENU('660 480 180 230') });
    expect(spot()).toBeNull();
    shape({ ...LINE, more: MENU('780 500 180 240') });
    expect(spot()).toBeNull();
  });

  it('while something lies over the box', () => {
    shape({ more: '<div style="position:fixed; z-index:50" data-size="0 0 1280 800"></div>' });
    expect(spot()).toBeNull();
  });

  it('while the box is scrolled out of the window', () => {
    shape();
    scrollTo(700);
    expect(spot()).toBeNull();
    scrollTo(-150);
    expect(spot()).toBeNull();
    scrollTo(-110);
    // The box can still be seen, but the row cannot
    expect(spot()).toBeNull();
  });
});

describe('when the card grows or moves', () => {
  const before = new DOMRect(100, 600, 700, 116);
  const taller = new DOMRect(100, 560, 700, 156);
  const wider = new DOMRect(80, 600, 740, 116);
  it.each<[Where, DOMRect, boolean, { x: number; y: number }]>([
    ['row', taller, false, { x: 0, y: 0 }],
    ['end', taller, false, { x: 0, y: -40 }],
    ['above', taller, false, { x: 0, y: -40 }],
    ['row', wider, false, { x: 20, y: 0 }],
    ['start', wider, false, { x: -20, y: 0 }],
    ['end', wider, true, { x: -20, y: 0 }],
    ['start', wider, true, { x: 20, y: 0 }],
  ])('a button at "%s" goes along', (where, now, rtl, moved) => {
    expect(carry({ where, x: 500, y: 650 }, before, now, rtl)).toEqual({ where, x: 500 + moved.x, y: 650 + moved.y });
  });
});
