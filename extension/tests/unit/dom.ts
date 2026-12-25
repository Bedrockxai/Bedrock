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

export function get<T extends HTMLElement = HTMLElement>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`No ${selector}`);
  return element;
}
