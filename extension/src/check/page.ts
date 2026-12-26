import { now, wait } from '../lib/clock';
import { CONTROL, cardOf, controlsIn } from '../sites/card';
import { byRules, isVisible } from '../sites/fields';
import { generic } from '../sites/generic';
import { writeField } from '../sites/insert';
import { hasText, readField } from '../sites/read';
import { adapterFor } from '../sites/registry';
import { FieldRuntime } from '../sites/runtime';
import type { Finding, Placed } from './finding';
import { withoutNames } from './names';
import { LINE, SAMPLE } from './sample';
import { sketch } from './sketch';

/** Asks again and again, because sites need a moment. */
async function until<T>(get: () => T | null, ms: number): Promise<T | null> {
  for (const end = now() + ms; ; await wait(100)) {
    const found = get();
    if (found !== null || now() > end) return found;
  }
}

const sizeOf = (e: Element): [number, number] => {
  const { width, height } = e.getBoundingClientRect();
  return [Math.round(width), Math.round(height)];
};
const lines = (text: string): string[] => text.split('\n').map((line) => line.trimEnd()).filter(Boolean);

function shownButton(): HTMLElement | null {
  const host = document.querySelector<HTMLElement>('bedrock-button');
  return host?.style.visibility === 'visible' ? host : null;
}

/** Looks at the real button in the page, the way a person would: where it is, and what lies under it. */
async function lookAtButton(card: HTMLElement, field: HTMLElement): Promise<Placed> {
  // It only comes to a place that has been still for a moment
  await wait(800);
  const host = await until(shownButton, 4000);
  if (!host) return { at: null, card: sizeOf(card), covers: [], free: false };
  const own = host.getBoundingClientRect();
  const corner = card.getBoundingClientRect();
  const isUnder = (r: DOMRect) => r.width > 0 && r.height > 0 && r.left < own.right - 0.5 && r.right > own.left + 0.5 && r.top < own.bottom - 0.5 && r.bottom > own.top + 0.5;
  const covers = [...document.querySelectorAll<HTMLElement>(`${CONTROL}, img, video`)]
    .filter((e) => !e.contains(card) && !(field.contains(e) && e !== field) && isUnder(e.getBoundingClientRect()) && isVisible(e))
    .map((e) => `${e.tagName.toLowerCase()} ${withoutNames(e.getAttribute('aria-label') ?? '')}`.trim());
  const words = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  while (words.nextNode()) {
    const { currentNode: node } = words;
    if (!node.nodeValue?.trim() || field.contains(node) || !node.parentElement || !isVisible(node.parentElement)) continue;
    range.selectNodeContents(node);
    if ([...range.getClientRects()].some(isUnder)) {
      covers.push('words');
      break;
    }
  }
  return {
    at: [Math.round(own.x - corner.x), Math.round(own.y - corner.y)],
    card: sizeOf(card),
    covers,
    free: document.elementFromPoint(own.x + own.width / 2, own.y + own.height / 2) === host,
  };
}

/** The nearest part of the page around the box that has a button in it, whatever its size. */
function around(field: HTMLElement): HTMLElement {
  let card = field;
  while (card.parentElement && card.parentElement !== document.body && !controlsIn(card, field).length) card = card.parentElement;
  return card;
}

/**
 * Tries everything the extension does on this page, with the same code: finds the box, looks at the button, reads a
 * line, puts a long prompt in and takes it out again. It works only in an empty box and leaves it empty. Nothing is
 * sent, and nothing of the page's words is in the answer.
 */
export async function checkPage(): Promise<Finding> {
  const adapter = adapterFor(location.href);
  const about = {
    site: adapter.id,
    page: location.pathname.split('/').filter(Boolean).length > 1 ? 'inside' : 'start',
    window: [innerWidth, innerHeight],
  } satisfies Pick<Finding, 'site' | 'page' | 'window'>;
  const draw = (field: HTMLElement) => sketch(field, cardOf(field) ?? around(field), withoutNames);
  const find = () => adapter.findField(document);

  const field = await until(find, 15_000);
  const card = field && cardOf(field);
  if (!field || !card) {
    const any = field ?? generic.findField(document);
    return { ...about, outcome: 'no box', drawings: any ? [draw(any)] : [] };
  }
  if (hasText(field)) return { ...about, outcome: 'not empty' };
  // Sites may build their box again when something is in it
  const box = () => find() ?? field;
  const cardNow = () => cardOf(box()) ?? card;

  const sent = { submits: 0, enters: 0, moved: false };
  const address = location.href;
  const watching = new AbortController();
  const watch = { capture: true, signal: watching.signal };
  addEventListener('submit', () => sent.submits++, watch);
  addEventListener('keydown', ({ key }) => void (key === 'Enter' && sent.enters++), watch);

  try {
    const size = sizeOf(field);
    const ways = adapter.rules.map((rule) => ({ rule: rule.description, finds: byRules(document, [rule]) === field }));
    const empty = await lookAtButton(card, field);
    const drawings = [draw(field)];

    await writeField(field, LINE);
    const line = await lookAtButton(cardNow(), box());
    drawings.push(draw(box()));

    const runtime = new FieldRuntime(adapter);
    const captured = await runtime.capture({ given: box() });
    const before = controlsIn(cardNow(), box()).length;
    const started = now();
    const inserted = captured ? await runtime.insert({ fieldId: captured.fieldId, expectedHash: captured.textHash, text: SAMPLE, force: false }) : null;
    const ms = now() - started;
    // Some sites look at a long text a moment later
    await wait(1500);
    const [wanted, found] = [lines(SAMPLE), lines(readField(box()))];
    const different = wanted.flatMap((ours, i): [string, string][] => (ours === found[i] ? [] : [[ours.slice(0, 160), (found[i] ?? '').slice(0, 160)]]));
    const full = await lookAtButton(cardNow(), box());
    const more = controlsIn(cardNow(), box()).length - before;

    const undone = captured ? await runtime.undo({ fieldId: captured.fieldId, force: true }) : null;
    await wait(300);
    const same = readField(box()) === LINE;
    await writeField(box(), '');
    await wait(300);
    sent.moved = location.href !== address;
    return {
      ...about,
      outcome: 'checked',
      box: size,
      ways,
      button: { empty, line, full },
      read: captured?.text === LINE,
      insert: {
        status: inserted?.status ?? 'not read',
        way: inserted?.status === 'inserted' ? inserted.method : '',
        ms,
        lines: wanted.length,
        different: different.length + Math.max(0, found.length - wanted.length),
        examples: different.slice(0, 5),
        more,
      },
      undo: { status: undone?.status ?? 'not read', same },
      clean: !hasText(box()),
      sent,
      drawings,
    };
  } finally {
    watching.abort();
  }
}
