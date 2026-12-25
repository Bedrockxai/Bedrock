import type { Firefox } from '../firefox.ts';
import { ORIGIN } from '../server.ts';

/** One of our test pages at an address that counts as one of the five sites, with this text in its box. */
export async function onSite(firefox: Firefox, path: string, words = '') {
  await firefox.forget();
  await firefox.goto(`${ORIGIN}/site/${path}`);
  await firefox.buttonAt();
  const at = await firefox.run(() => {
    const r = document.querySelector('[role="textbox"], [data-field]')!.getBoundingClientRect();
    return { x: r.x + 20, y: r.y + 12 };
  });
  await firefox.clickAt(at.x, at.y);
  if (words) await firefox.type(words);
  return at;
}
