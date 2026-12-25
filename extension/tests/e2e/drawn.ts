import { existsSync, readFileSync } from 'node:fs';

/**
 * A page from the recorded drawing of a live site (tests/fixtures/sites). Every element stands where it stood there and
 * is as large. The box can be typed in. Empty string: there is no such drawing.
 */
export function drawn(name: string): string {
  const path = `tests/fixtures/sites/${name}.html`;
  if (!existsSync(path)) return '';
  const place = () => {
    const sizes = (e: Element) => (e.getAttribute('data-size') ?? '0 0 0 0').split(' ').map(Number) as [number, number, number, number];
    for (const e of document.body.querySelectorAll<HTMLElement | SVGElement>('[data-size]')) {
      const [x, y, width, height] = sizes(e);
      const [left, top] = e.parentElement && e.parentElement !== document.body ? sizes(e.parentElement) : [0, 0];
      const fixed = e.style.position === 'fixed';
      Object.assign(e.style, { position: fixed ? 'fixed' : 'absolute', left: `${x - (fixed ? 0 : left)}px`, top: `${y - (fixed ? 0 : top)}px`, width: `${width}px`, height: `${height}px` });
    }
  };
  // Lines in the drawing are for reading. In the page they would be empty pieces of text
  const body = readFileSync(path, 'utf8').replace(/^<!--.*-->\n/, '').replace(/\n\s*/g, '');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${name}</title><style>
    *, ::before { box-sizing: border-box; margin: 0; padding: 0; border: 0; font: 12px/1.3 system-ui; }
    body { color: #888; } a, button { background: #8883; color: inherit; border-radius: 6px; } svg { background: #8886; }
    [data-field] { overflow: auto; white-space: pre-wrap; outline: 0; }
  </style></head>${body.replace('</body>', `<script>(${place.toString()})()</script></body>`)}</html>`;
}
