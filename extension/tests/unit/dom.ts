import { vi } from 'vitest';

/** Helpers for tests with a page. The test page has no layout, so sizes are given by hand: `data-box="x y width height"`. */
export function page(html: string): void {
  document.body.innerHTML = html;
}

export function layout(): void {
  Element.prototype.getBoundingClientRect = function (this: Element) {
    const [x = 0, y = 0, width = 400, height = 60] = (this.getAttribute('data-box') ?? '').split(' ').filter(Boolean).map(Number);
    return { x, y, width, height, top: y, left: x, right: x + width, bottom: y + height, toJSON: () => ({}) } as DOMRect;
  };
}

/** The insides of our own elements in a page are closed, also for tests. This keeps them as they are made. */
export function openInsides(): ShadowRoot[] {
  const roots: ShadowRoot[] = [];
  const attach = Element.prototype.attachShadow;
  vi.spyOn(Element.prototype, 'attachShadow').mockImplementation(function (this: Element, init) {
    const root = attach.call(this, init);
    roots.push(root);
    return root;
  });
  return roots;
}

/** What a person does. The browser marks those events, and a script cannot. */
export function byHand<T extends Event>(event: T): T {
  Object.defineProperty(event, 'isTrusted', { value: true });
  return event;
}

export function get<T extends HTMLElement = HTMLElement>(selector: string, root: ParentNode = document): T {
  const element = root.querySelector<T>(selector);
  if (!element) throw new Error(`No ${selector}`);
  return element;
}
