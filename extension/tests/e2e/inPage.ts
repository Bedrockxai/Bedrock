import { readFileSync } from 'node:fs';

/** Small functions that run inside a page. They are sent as text, so they cannot use anything from outside. */

/** The name of what has the focus, close to how a screen reader says it. */
export const focused = (): string => {
  const e = document.activeElement as HTMLElement | null;
  return (e?.getAttribute('aria-label') ?? e?.innerText ?? '').trim().replace(/\s+/g, ' ');
};

/** What sticks out to the side. Only code may scroll there. */
export const tooWide = (): string[] =>
  [...document.querySelectorAll<HTMLElement>('body, body *')]
    .filter((e) => e.clientWidth > 1 && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== 'visible' && !e.closest('pre, .sr-only'))
    .map((e) => `${e.tagName.toLowerCase()}.${e.className} ${e.scrollWidth} > ${e.clientWidth}`);

/** By how many pixels the whole page could be pushed up. Only its middle may scroll, or the bar at the top is gone for good. */
export const tooTall = (): number => document.documentElement.scrollHeight - document.documentElement.clientHeight;

/** Words of a script that starts on the right, in a place that starts on the left. */
export const wrongWay = (): string[] =>
  [...document.querySelectorAll<HTMLElement>('h1, h2, h3, p, li, span, blockquote, td, textarea')]
    .filter((e) => [...e.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && /^\P{L}*\p{Script=Arabic}/u.test(n.nodeValue ?? '')) && getComputedStyle(e).direction === 'ltr')
    .map((e) => e.innerText);

/** What moves although the person asked for less movement. Fading and changing colours is fine. */
export const moving = (): string[] =>
  document.getAnimations().flatMap((animation) => {
    const { effect } = animation;
    if (!(effect instanceof KeyframeEffect) || !effect.target) return [];
    const { transform } = getComputedStyle(effect.target, effect.pseudoElement);
    const still = transform === 'none' || transform === 'matrix(1, 0, 0, 1, 0, 0)';
    return still ? [] : [`${effect.target.className} ${transform}`];
  });

/** Colours are measured, so nothing may be in the middle of a fade. What goes round for ever does not count. */
export const settled = async (): Promise<void> => {
  await Promise.allSettled(document.getAnimations().filter((a) => a.effect?.getComputedTiming().endTime !== Infinity).map((a) => a.finished));
};

const AXE = readFileSync('node_modules/axe-core/axe.min.js', 'utf8');
/**
 * Everything in WCAG 2.2 up to AA that a machine can check. Text, because the whole of axe has to go with it.
 * A button that is half scrolled away looks too small to axe. It is measured again in the middle of the view.
 */
export const axe = `(async () => {
${AXE};
const found = await axe.run(document, { iframes: false, resultTypes: ['violations'], runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] });
const wrong = [];
for (const rule of found.violations) {
  for (const node of rule.nodes) {
    if (rule.id === 'target-size') {
      const element = document.querySelector(node.target[0]);
      const main = element.closest('main');
      const before = main ? main.scrollTop : 0;
      element.scrollIntoView({ block: 'center', behavior: 'instant' });
      const again = await axe.run(element, { resultTypes: ['violations'], runOnly: { type: 'rule', values: ['target-size'] } });
      if (main) main.scrollTop = before;
      if (!again.violations.length) continue;
    }
    wrong.push(rule.impact + ' ' + rule.id + ': ' + node.target.join(' ') + ' ' + node.failureSummary.replace(/\\s+/g, ' '));
  }
}
return wrong;
})()`;

/** What of the page lies under this element of ours: buttons, links, boxes, pictures and words that can be seen. */
export const over = (selector: string): string[] => {
  const host = document.querySelector(selector)!;
  const own = host.getBoundingClientRect();
  const hits = (r: DOMRect) => r.width > 0 && r.left < own.right - 0.5 && r.right > own.left + 0.5 && r.top < own.bottom - 0.5 && r.bottom > own.top + 0.5;
  const seen = (e: Element) => e !== host && e.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const things = [...document.querySelectorAll('a, button, input, textarea, select, img, svg, video, [role="button"], [role="link"], [contenteditable="true"]')].filter((e) => seen(e) && hits(e.getBoundingClientRect())).map((e) => e.outerHTML.slice(0, 120));
  const words: string[] = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.nodeValue?.trim() || !node.parentElement || node.parentElement.closest('script, style') || !seen(node.parentElement)) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    if ([...range.getClientRects()].some(hits)) words.push(node.nodeValue.trim().slice(0, 60));
  }
  return [...things, ...words];
};

/**
 * Numbers what the Tab key can reach on the screen that lies on top, in the order of the page, and lists what is too
 * small to press: 44 pixels in both directions (docs/TEST_MATRIX.md).
 */
export const controls = (): { names: string[]; small: string[] } => {
  const top = [...document.querySelectorAll('dialog[open]')].at(-1) ?? document.body;
  const names: string[] = [];
  const small: string[] = [];
  for (const e of top.querySelectorAll<HTMLElement>('a[href], button, input, textarea, [tabindex="0"]')) {
    if (e.matches(':disabled') || !e.checkVisibility({ visibilityProperty: true })) continue;
    const name = (e.getAttribute('aria-label') ?? e.innerText).trim().replace(/\s+/g, ' ').slice(0, 50) || e.tagName;
    const reachable = e.tabIndex >= 0 && !(e.matches('input[type="radio"]') && !(e as HTMLInputElement).checked);
    if (reachable) e.dataset.n = String(names.push(name) - 1);
    // Places that scroll are not for pressing, and the handle of a sheet is only there for the keyboard
    if (e.matches('main, pre') || getComputedStyle(e).pointerEvents === 'none') continue;
    const area = e.closest('label') ?? e;
    area.scrollIntoView({ block: 'center' });
    const { left, top: y, width, height } = area.getBoundingClientRect();
    const middle = [left + width / 2, y + height / 2] as const;
    const mine = (dx: number, dy: number) => {
      const hit = document.elementFromPoint(middle[0] + dx, middle[1] + dy);
      return hit !== null && (area.contains(hit) || (e.matches('textarea') && hit.contains(e) && getComputedStyle(hit).cursor === 'text'));
    };
    // Half a pixel is left for the browser's rounding
    if (![mine(-21, 0), mine(21, 0), mine(0, -21), mine(0, 21)].every(Boolean)) small.push(`${name}: ${Math.round(width)} x ${Math.round(height)}`);
  }
  return { names, small };
};

/** Which one has the focus, and what is wrong with how that is shown. */
export const ring = (): { at: number; wrong: string[] } => {
  const e = document.activeElement as HTMLElement;
  const wrong: string[] = [];
  // In a text box the cursor blinks, and the edge around the box has another colour
  const writes = e.matches('textarea, input:not([type="radio"])');
  const area = writes ? e.parentElement! : (e.closest('label') ?? e);
  const style = getComputedStyle(area);
  const root = getComputedStyle(document.documentElement);
  const colour = (name: string) => {
    const probe = document.createElement('i');
    probe.style.color = root.getPropertyValue(name);
    document.body.append(probe);
    const { color } = getComputedStyle(probe);
    probe.remove();
    return color;
  };
  if (writes) {
    if (style.borderColor !== colour('--mid')) wrong.push(`its edge is ${style.borderColor}`);
  } else {
    if (style.outlineStyle !== 'solid' || style.outlineWidth !== '2px' || style.outlineColor !== colour('--accent')) wrong.push(`its ring is ${style.outline}`);
    const far = 2 + Number.parseFloat(style.outlineOffset);
    const own = area.getBoundingClientRect();
    let tall = false;
    // A sheet lies above everything, so what is around it does not cut it off
    for (let up = area.parentElement; up; up = up.matches('dialog') ? null : up.parentElement) {
      if (getComputedStyle(up).overflow === 'visible') continue;
      const edge = up.getBoundingClientRect();
      // What is higher than the place it scrolls in can never be seen as a whole
      tall ||= own.height + 2 * far > edge.height;
      const cut = [edge.left - (own.left - far), own.right + far - edge.right, tall ? 0 : Math.max(edge.top - (own.top - far), own.bottom + far - edge.bottom)];
      if (cut.some((px) => px > 0.6)) wrong.push(`its ring is cut off by ${up.tagName.toLowerCase()}: ${cut.map((px) => px.toFixed(1)).join(', ')}`);
    }
  }
  // Something else must not lie on it: a bar that stays, or the buttons at the bottom
  const { left, right, top, bottom } = area.getBoundingClientRect();
  const scrolls = area.closest('dialog, main')?.getBoundingClientRect();
  const hit = document.elementFromPoint((left + right) / 2, (Math.max(top, scrolls?.top ?? 0) + Math.min(bottom, scrolls?.bottom ?? innerHeight)) / 2);
  if (!area.contains(hit) && !hit?.contains(area) && getComputedStyle(area).pointerEvents !== 'none') wrong.push(`${hit?.tagName ?? 'nothing'} ${hit?.className ?? ''} lies on it`);
  return { at: Number(e.dataset.n ?? -1), wrong };
};
