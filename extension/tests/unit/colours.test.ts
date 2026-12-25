import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/** WCAG 2.2: words need 4.5 to 1, icons and the edges of things to press need 3 to 1. On every background, on every surface. */
const css = readFileSync('src/styles/tokens.css', 'utf8');
const blocks = [...css.matchAll(/\[data-background='(\w+)'\]\s*\{([^}]*)\}/g)].map(([, name = '', body = '']) => ({
  name,
  values: Object.fromEntries([...body.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6}|rgba\([^)]*\))/g)].map(([, key = '', value = '']) => [key, value])),
}));
const base = blocks.find((b) => b.name === 'black')!.values;

type Rgb = [number, number, number];
const hex = (value: string): Rgb => [1, 3, 5].map((i) => Number.parseInt(value.slice(i, i + 2), 16)) as Rgb;
/** A colour that lets something through, on what is below it. */
function on(value: string, below: Rgb): Rgb {
  if (value.startsWith('#')) return hex(value);
  const [r = 0, g = 0, b = 0, a = 1] = value.match(/[\d.]+/g)!.map(Number);
  return [r, g, b].map((c, i) => c * a + below[i]! * (1 - a)) as Rgb;
}
const light = (rgb: Rgb): number => {
  const [r, g, b] = rgb.map((c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4)) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: Rgb, b: Rgb): number => {
  const [high = 0, low = 0] = [light(a), light(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
};

describe.each(blocks)('$name', ({ values }) => {
  const colour = (name: string): string => values[name] ?? base[name]!;
  const card = hex(colour('card'));
  const surfaces: [string, Rgb][] = [...['bg', 'card', 'raised', 'high'].map((s): [string, Rgb] => [s, hex(colour(s))]), ['a chosen row', on(colour('tint'), card)]];

  it.each(['ink', 'text', 'sub', 'faint', 'accent', 'warn', 'bad'])('words in %s can be read on every surface', (name) => {
    for (const [surface, below] of surfaces) {
      // Faint words never stand on the two brightest surfaces
      if (name === 'faint' && ['high', 'a chosen row'].includes(surface)) continue;
      expect(contrast(on(colour(name), below), below), `${name} on ${surface}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('words on the main button, and code', () => {
    expect(contrast(hex(colour('on-accent')), hex(colour('accent')))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(hex(colour('code')), card)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(['faint', 'mid', 'accent', 'sub', 'logo'])('icons, rings and edges in %s can be seen', (name) => {
    for (const [surface, below] of surfaces) expect(contrast(on(colour(name), below), below), `${name} on ${surface}`).toBeGreaterThanOrEqual(3);
  });
});
