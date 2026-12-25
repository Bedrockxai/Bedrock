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
/** Everything in WCAG 2.2 up to AA that a machine can check. Text, because the whole of axe has to go with it. */
export const axe = `(() => {
${AXE};
return axe.run(document, { iframes: false, resultTypes: ['violations'], runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] })
  .then((r) => r.violations.map((v) => v.impact + ' ' + v.id + ': ' + v.nodes.map((n) => n.target.join(' ') + ' ' + n.failureSummary.replace(/\\s+/g, ' ')).join(' | ')));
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
