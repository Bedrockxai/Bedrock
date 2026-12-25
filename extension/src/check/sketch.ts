/**
 * A drawing of the text box on a page: which elements stand around it, how they are named, and how large they are. Our
 * tests use such drawings instead of the live sites. It holds no words of the person: letters become x and digits 0,
 * except in the names that a site gives to its own controls. Where a person is signed in, such a name can hold something
 * of theirs, so `clean` goes over all of them (src/check/names.ts).
 *
 * It uses nothing from outside itself, because the recorder sends it into a page as text (tests/e2e/record.ts).
 */
export function sketch(field: HTMLElement, card: HTMLElement, clean = (name: string): string => name): string {
  const around = 140;
  const KEEP = ['role', 'type', 'name', 'contenteditable', 'placeholder', 'disabled', 'readonly', 'hidden', 'inert', 'dir', 'tabindex', 'data-testid', 'data-placeholder', 'aria-label', 'aria-multiline', 'aria-readonly', 'aria-disabled', 'aria-hidden', 'aria-modal', 'aria-haspopup'];
  const NAMED = 'button, a, input, select, textarea, [role], [contenteditable]';
  const near = card.getBoundingClientRect();
  const sizes = new Map<Element, DOMRect>();
  const sizeOf = (e: Element): DOMRect => {
    const known = sizes.get(e) ?? e.getBoundingClientRect();
    sizes.set(e, known);
    return known;
  };
  const isNear = (e: Element): boolean => {
    const r = sizeOf(e);
    return r.width > 0 && r.height > 0 && r.right > near.left - around && r.left < near.right + around && r.bottom > near.top - around && r.top < near.bottom + around;
  };
  const isBox = (e: Element): boolean => e.matches('textarea, input, [contenteditable]:not([contenteditable="false"]), [role="textbox"]');
  const wanted = new Set<Element>();
  for (const e of document.body.querySelectorAll('*')) {
    if (/^(script|style|template|noscript|link|meta)$/i.test(e.tagName) || e.parentElement?.closest('svg')) continue;
    if (!(card.contains(e) || isBox(e) || isNear(e))) continue;
    for (let up: Element | null = e; up && !wanted.has(up); up = up.parentElement) wanted.add(up);
  }
  const mask = (text: string) => text.replace(/\p{L}|\p{M}/gu, 'x').replace(/\p{N}/gu, '0');
  const safe = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const draw = (e: Element, depth: number): string => {
    const tag = e.tagName.toLowerCase();
    const attributes: string[] = [];
    if (e === card) attributes.push('data-card');
    if (e === field) attributes.push('data-field');
    // Made-up ids change with every visit
    if (e.id && !/radix|react|:r|\d{4,}|[0-9a-f]{8,}/i.test(e.id)) attributes.push(`id="${safe(clean(e.id))}"`);
    for (const name of KEEP) {
      const value = e.getAttribute(name);
      if (value === null) continue;
      const own = !/label|placeholder/.test(name) || e === field || field.contains(e) || (card.contains(e) && e.matches(NAMED));
      const shown = !own ? mask(value) : /label|placeholder|name|testid/.test(name) ? clean(value) : value;
      attributes.push(value === '' ? name : `${name}="${safe(shown)}"`);
    }
    const names = (e.getAttribute('class') ?? '').split(/\s+/).filter(Boolean).slice(0, 4).join(' ');
    if (names) attributes.push(`class="${safe(names)}"`);
    const r = sizeOf(e);
    attributes.push(`data-size="${[r.x, r.y, r.width, r.height].map((n) => Math.round(n * 10) / 10).join(' ')}"`);
    const style = getComputedStyle(e);
    const css = [
      style.position === 'fixed' ? 'position:fixed' : '',
      // What lies above what. Without a position the number has no effect in the page
      style.zIndex !== 'auto' && style.position !== 'static' ? `z-index:${style.zIndex}` : '',
      style.pointerEvents === 'none' && (!e.parentElement || getComputedStyle(e.parentElement).pointerEvents !== 'none') ? 'pointer-events:none' : '',
      style.opacity === '0' ? 'opacity:0' : '',
      style.visibility === 'hidden' && (!e.parentElement || getComputedStyle(e.parentElement).visibility !== 'hidden') ? 'visibility:hidden' : '',
      style.display === 'none' ? 'display:none' : '',
      e === card || !card.contains(e) ? (style.backgroundColor !== 'rgba(0, 0, 0, 0)' ? `background:${style.backgroundColor}` : '') : '',
    ].filter(Boolean);
    if (css.length) attributes.push(`style="${css.join(';')}"`);
    const pad = '  '.repeat(depth);
    const open = `${pad}<${tag}${attributes.length ? ` ${attributes.join(' ')}` : ''}>`;
    if (tag === 'input' || tag === 'img' || tag === 'br') return open;
    if (tag === 'svg') return `${open}</svg>`;
    const inside = [...e.childNodes].flatMap((child) => {
      if (child instanceof Element) return wanted.has(child) ? [draw(child, depth + 1)] : [];
      const text = child.nodeType === Node.TEXT_NODE ? (child.nodeValue ?? '').replace(/\s+/g, ' ').trim() : '';
      return text ? [`${'  '.repeat(depth + 1)}${safe(mask(text)).slice(0, 80)}`] : [];
    });
    return inside.length ? `${open}\n${inside.join('\n')}\n${pad}</${tag}>` : `${open}</${tag}>`;
  };
  return draw(document.body, 0);
}
