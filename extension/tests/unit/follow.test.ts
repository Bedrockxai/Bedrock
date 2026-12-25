// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PageButton } from '../../src/content/button';
import { Follower } from '../../src/content/follow';
import { adapterFor } from '../../src/sites/registry';
import { get } from './dom';
import { drawing, scrollTo, stage } from './stage';

const bolt = adapterFor('https://bolt.new/');
/** Longer than two looks at the page. */
const SETTLED = 500;

let resized: (() => void) | null;
let shown: { x: number; y: number } | null;
let looks: number;
let alive: boolean;
let follower: Follower;
const states: object[] = [];
const button: PageButton = {
  host: document.createElement('i'),
  show: (x, y) => void (shown = { x, y }),
  hide: () => void (shown = null),
  set: (state) => void states.push(state),
  remove: vi.fn(() => void (shown = null)),
};

const card = (y: number, height: number, id = 'main') =>
  `<div id="card-${id}" data-size="100 ${y} 700 ${height}"><textarea id="${id}" data-size="112 ${y + 12} 676 ${height - 66}"></textarea><button data-size="112 ${y + height - 44} 32 32"></button></div>`;
const place = (id: string, y: number, height: number) => {
  const next = document.createElement('div');
  next.innerHTML = card(y, height, id);
  for (const from of next.querySelectorAll('[data-size]')) {
    const selector = from.id ? `#${from.id}` : `#card-${id} button`;
    get(selector).setAttribute('data-size', from.getAttribute('data-size')!);
  }
};
const wait = (ms = SETTLED) => vi.advanceTimersByTimeAsync(ms);
function follow(adapter = bolt): Follower {
  const counted = { ...adapter, findAnchor: (field: HTMLElement) => (looks++, adapter.findAnchor(field)) };
  follower = new Follower(counted, button, () => alive);
  follower.start();
  return follower;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(done: () => void) {
        resized = done;
      }
      observe() {}
      disconnect() {}
    },
  );
  [resized, shown, looks, alive, states.length] = [null, null, 0, true, 0];
  vi.mocked(button.remove).mockImplementation(() => void (shown = null));
  stage(card(600, 116));
});
afterEach(() => {
  follower.stop();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the button follows the box', () => {
  it('comes when the box has been still for a moment', async () => {
    follow();
    await wait(40);
    expect(shown).toBeNull();
    await wait();
    expect(shown).toEqual({ x: 756, y: 672 });
    expect(follower.field).toBe(get('#main'));
  });

  it('says whether there is text, without reading it', async () => {
    follow();
    await wait();
    expect(states.at(-1)).toEqual({ full: false });
    get<HTMLTextAreaElement>('#main').value = '  \n a';
    follower.soon();
    await wait();
    expect(states.at(-1)).toEqual({ full: true });
  });

  it('does nothing while nothing happens', async () => {
    follow();
    await wait(1000);
    const before = looks;
    await wait(60_000);
    expect(looks).toBe(before);
  });

  it('looks once for many changes in a row', async () => {
    follow();
    await wait(1000);
    const before = looks;
    for (let i = 0; i < 50; i++) document.body.append(document.createElement('p'));
    await wait(100);
    for (let i = 0; i < 50; i++) document.body.append(document.createElement('p'));
    await wait(130);
    expect(looks - before).toBeLessThanOrEqual(2);
  });

  it('finds the box again when the site builds it anew', async () => {
    follow();
    await wait();
    const old = get('#main');
    document.body.innerHTML = card(300, 116, 'new');
    await wait();
    expect(old.isConnected).toBe(false);
    expect(follower.field).toBe(get('#new'));
    expect(shown).toEqual({ x: 756, y: 372 });
  });

  it('goes away with the box', async () => {
    follow();
    await wait();
    document.body.innerHTML = '<h1>Settings</h1>';
    await wait();
    expect(shown).toBeNull();
    expect(follower.field).toBeNull();
  });

  it('goes to the box that the person clicks into', async () => {
    stage(card(600, 116) + card(100, 116, 'edit'));
    follow();
    await wait();
    expect(follower.field?.id).toBe('main');
    get('#edit').focus();
    await wait();
    expect(follower.field?.id).toBe('edit');
    get('#edit').blur();
    await wait();
    // Nobody has gone to another box, so it stays
    expect(follower.field?.id).toBe('edit');
  });

  it('moves in the same moment when the box grows', async () => {
    follow();
    await wait();
    place('main', 540, 176);
    resized?.();
    // The row has stayed at the same place
    expect(shown).toEqual({ x: 756, y: 672 });
    place('main', 540, 216);
    resized?.();
    expect(shown).toEqual({ x: 756, y: 712 });
    await wait();
    expect(shown).toEqual({ x: 756, y: 712 });
  });

  it('is away while the card is scrolled, and comes back when it rests', async () => {
    follow();
    await wait();
    scrollTo(50);
    document.dispatchEvent(new Event('scroll'));
    expect(shown).toBeNull();
    await wait();
    expect(shown).toEqual({ x: 756, y: 622 });
  });

  it('stays while only the chat behind the card is scrolled', async () => {
    follow();
    await wait();
    const before = looks;
    document.dispatchEvent(new Event('scroll'));
    expect(shown).not.toBeNull();
    await wait();
    expect(looks).toBe(before);
  });

  it('gives up on a card that never rests, until something happens', async () => {
    follow();
    let y = 600;
    const real = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function (this: Element) {
      if (this.id === 'card-main') place('main', (y -= 2), 116);
      return real.call(this);
    };
    await wait(60_000);
    expect(shown).toBeNull();
    expect(looks).toBeLessThan(20);
    Element.prototype.getBoundingClientRect = real;
    window.dispatchEvent(new Event('resize'));
    await wait();
    expect(shown).not.toBeNull();
  });
});

describe('what it does not do', () => {
  it('does not listen to keys or to what is typed', () => {
    const heard: string[] = [];
    for (const target of [document, window, document.documentElement, get('#main')]) {
      vi.spyOn(target, 'addEventListener').mockImplementation((type: string) => void heard.push(type));
    }
    follow();
    expect(heard).toContain('focusin');
    expect(heard.filter((type) => /^(key|input|beforeinput|composition|paste|change|selection)/.test(type))).toEqual([]);
  });

  it('ends without a word when the extension was updated', async () => {
    follow();
    await wait();
    alive = false;
    document.body.append(document.createElement('p'));
    await wait();
    expect(button.remove).toHaveBeenCalled();
    const before = looks;
    window.dispatchEvent(new Event('resize'));
    document.body.append(document.createElement('p'));
    await wait();
    expect(looks).toBe(before);
  });

  it('does nothing after it was stopped, also when a look was already planned', async () => {
    follow();
    follower.stop();
    await wait();
    expect(looks).toBe(0);
    expect(shown).toBeNull();
  });
});

it('finds the box of a recorded page again after it was built anew', async () => {
  drawing('v0/wide');
  follow(adapterFor('https://v0.app/'));
  await wait(1000);
  const before = shown;
  expect(before).toEqual({ x: 872, y: 333 });
  const old = get('[data-card]');
  old.replaceWith(old.cloneNode(true));
  await wait(1000);
  expect(follower.field).toBe(get('[data-field]'));
  expect(shown).toEqual(before);
});
