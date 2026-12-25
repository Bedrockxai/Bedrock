// Draws public/icon/*.png from the logo path. Run it only when the logo changes: node scripts/make-icons.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const source = readFileSync('src/brand/logo.ts', 'utf8');
const path = /'(M[^']+)'/.exec(source)?.[1];
const color = /LOGO_COLOR = '(#\w+)'/.exec(source)?.[1];
if (!path || !color) throw new Error('No logo path in src/brand/logo.ts');

const browser = await chromium.launch({ channel: 'chromium' });
const page = await browser.newPage();
for (const size of [16, 32, 48, 96, 128]) {
  // The store wants the 128 icon as a 96 picture with 16 free on every side
  const box = size === 128 ? 96 : size;
  const mark = box * (size === 16 ? 0.82 : 0.68);
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>*{margin:0}body{width:${size}px;height:${size}px;display:grid;place-items:center}
    div{width:${box}px;height:${box}px;border-radius:${box * 0.22}px;background:#0b0f10;display:grid;place-items:center}</style>
    <div><svg width="${mark}" height="${mark}" viewBox="0 0 100 100"><path fill="${color}" d="${path}"/></svg></div>`);
  writeFileSync(`public/icon/${size}.png`, await page.screenshot({ omitBackground: true }));
}
await browser.close();
