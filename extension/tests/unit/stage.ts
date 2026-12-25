import { readFileSync } from 'node:fs';

/**
 * A page with places, for tests that ask where something stands. Every element stands where its attribute
 * `data-size="x y width height"` says, as in the recorded drawings of the live sites (tests/fixtures/sites). What lies
 * on top follows from `z-index` and from the order on the page. `data-round`: how round its corners are.
 */
export const WIDE = { width: 1280, height: 800 };
export const NARROW = { width: 390, height: 800 };

/** How far the page is scrolled. */
let down = 0;
export const scrollTo = (y: number): void => void (down = y);

const styleOf = (e: Element): Partial<CSSStyleDeclaration> => (e instanceof HTMLElement || e instanceof SVGElement ? e.style : {});
/** The element and everything around it, the innermost first. */
function* around(e: Element | null): Generator<Element> {
  for (; e; e = e.parentElement) yield e;
}
const some = (e: Element, test: (style: Partial<CSSStyleDeclaration>) => boolean): boolean => around(e).some((up) => test(styleOf(up)));

function sizeOf(e: Element): [x: number, y: number, width: number, height: number] {
  if (e === document.documentElement || e === document.body) return [0, 0, innerWidth, innerHeight];
  const [x = 0, y = 0, width = 0, height = 0] = (e.getAttribute('data-size') ?? '').split(' ').map(Number);
  return [x, y, width, height];
}

function rectOf(e: Element): DOMRect {
  const [x, y, width, height] = sizeOf(e);
  const stays = e === document.documentElement || e === document.body || some(e, (s) => s.position === 'fixed');
  return new DOMRect(x, y - (stays ? 0 : down), width, height);
}

function isIn(e: Element, x: number, y: number): boolean {
  const [left, top, width, height] = sizeOf(e);
  if (x < left || x >= left + width || y < top || y >= top + height) return false;
  const round = Number(e.getAttribute('data-round') ?? 0);
  const dx = Math.max(left + round - x, x - (left + width - round), 0);
  const dy = Math.max(top + round - y, y - (top + height - round), 0);
  return !(dx && dy) || Math.hypot(dx, dy) <= round;
}

/** The layers that an element is in, from the lowest: `[z-index, order on the page]`. */
type Layers = readonly (readonly [number, number])[];

function compare(a: Layers, b: Layers): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const [one, two] = [a[i], b[i]];
    if (!one) return two && two[0] < 0 ? -1 : 1;
    if (!two) return one[0] < 0 ? 1 : -1;
    if (one[0] !== two[0]) return two[0] - one[0];
    if (one[1] !== two[1]) return two[1] - one[1];
  }
  return 0;
}

function elementsFromPoint(x: number, y: number): Element[] {
  const hits: { e: Element; layers: Layers }[] = [];
  let order = 0;
  const walk = (e: Element, outer: Layers, fixed: boolean, reached: boolean) => {
    const style = styleOf(e);
    if (e.tagName === 'HEAD' || style.display === 'none' || style.visibility === 'hidden') return;
    const place = [Number(style.zIndex || 0), order++] as const;
    const layers = [...outer, place];
    const stays = fixed || style.position === 'fixed';
    const hit = reached && style.pointerEvents !== 'none';
    if (hit && isIn(e, x, stays ? y : y + down)) hits.push({ e, layers });
    if (e.tagName.toLowerCase() === 'svg') return;
    for (const child of e.children) walk(child, style.zIndex ? layers : outer, stays && e !== document.documentElement && e !== document.body, hit);
  };
  walk(document.documentElement, [], true, true);
  return hits.sort((a, b) => compare(a.layers, b.layers)).map(({ e }) => e);
}

/** What a browser says about a style that nobody has set. The test page says nothing. */
const UNSET: Record<string, string> = { boxShadow: 'none', borderTopWidth: '0px', backgroundColor: 'rgba(0, 0, 0, 0)', direction: 'ltr', zIndex: 'auto' };
const computed = window.getComputedStyle.bind(window);

export function stage(html: string, { width, height } = WIDE): void {
  down = 0;
  window.getComputedStyle = (e) => {
    const style = computed(e);
    const get = (_: object, name: string): unknown => (style[name as 'color'] || (name === 'position' ? (style.zIndex ? 'relative' : 'static') : (UNSET[name] ?? '')));
    return new Proxy(style, { get }) as CSSStyleDeclaration;
  };
  Object.assign(window, { innerWidth: width, innerHeight: height });
  const { documentElement } = document;
  Object.defineProperties(documentElement, { clientWidth: { configurable: true, value: width }, clientHeight: { configurable: true, value: height } });
  document.body.innerHTML = html;
  Element.prototype.getBoundingClientRect = function (this: Element) {
    return rectOf(this);
  };
  Element.prototype.checkVisibility = function (this: Element) {
    return !some(this, (s) => s.display === 'none' || s.visibility === 'hidden' || s.opacity === '0');
  };
  // Words fill their element
  Range.prototype.getClientRects = function (this: Range) {
    const { startContainer: at } = this;
    return [rectOf(at instanceof Element ? at : (at.parentElement ?? document.body))] as unknown as DOMRectList;
  };
  document.elementsFromPoint = elementsFromPoint;
  document.elementFromPoint = (x, y) => elementsFromPoint(x, y)[0] ?? null;
}

/** A recorded drawing, for example `bolt/wide`. `change` works on the page's code, for example to take names away. */
export function drawing(name: string, change: (html: string) => string = (html) => html): void {
  const html = readFileSync(`tests/fixtures/sites/${name}.html`, 'utf8')
    .replace(/^<!--.*-->\n/, '')
    .replace(/<\/?body[^>]*>/g, '')
    .replace(/\n\s*/g, '');
  stage(change(html), name.endsWith('narrow') ? NARROW : WIDE);
}
