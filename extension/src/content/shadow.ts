/**
 * An element on top of the page, with a closed inside: the page's styles and scripts do not get in. It is a child of
 * <html> and not of the site's own elements, because those belong to the site's framework.
 */
export function createLayer(name: string, css: string): { host: HTMLElement; root: ShadowRoot } {
  const host = document.createElement(name);
  host.style.all = 'initial';
  host.style.position = 'fixed';
  // The largest number there is. The browser's own dialogs still lie above it
  host.style.zIndex = '2147483647';
  const root = host.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent = css;
  root.append(style);
  return { host, root };
}

const SVG = 'http://www.w3.org/2000/svg';

/** A small picture. Built element by element, so no text ever becomes a part of the page's code. */
export function picture(className: string, viewBox: string, ...parts: [tag: 'path' | 'circle', attributes: Record<string, string>][]): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('class', className);
  svg.setAttribute('viewBox', viewBox);
  svg.setAttribute('aria-hidden', 'true');
  for (const [tag, attributes] of parts) {
    const part = document.createElementNS(SVG, tag);
    for (const [name, value] of Object.entries(attributes)) part.setAttribute(name, value);
    svg.append(part);
  }
  return svg;
}
