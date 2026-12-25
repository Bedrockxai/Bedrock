// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { cardOf } from '../../src/sites/card';
import { chat } from '../../src/sites/chat';
import { SITES } from '../../src/sites/hosts';
import { adapterFor } from '../../src/sites/registry';
import { get } from './dom';
import { scrollTo, stage } from './stage';

const chatgpt = adapterFor('https://chatgpt.com/c/1');
const found = () => chatgpt.findField(document)?.id;
/** A box with one button under it, inside a card. */
const box = (id: string, y: number, field = '<textarea') => `<div data-size="100 ${y} 600 100">${field} id="${id}" data-size="110 ${y + 10} 580 40"></${field.slice(1).split(' ')[0]}><button data-size="110 ${y + 60} 32 32"></button></div>`;
const editor = '<div contenteditable="true"';

beforeEach(() => stage(''));

describe('the box of a chat page', () => {
  it.each(SITES.map((s) => [s.name, s] as const))('%s has an adapter that knows its own addresses only', (_, site) => {
    const adapter = adapterFor(`https://${site.host}/some/chat`);
    expect(adapter).toMatchObject({ id: site.id, displayName: site.name });
    expect(adapter.matches(new URL(`https://${site.host}/`))).toBe(true);
    for (const other of [`https://${site.host}.example.org/`, `https://not${site.host}/`, `http://${site.host}/`, `https://example.org/?${site.host}`]) expect(adapter.matches(new URL(other))).toBe(false);
  });

  it('any other page has none', () => {
    expect(adapterFor('https://example.org/').id).toBe('generic');
    expect(adapterFor('not an address').id).toBe('generic');
  });

  it('is found by what the site says about it, before anything else', () => {
    stage(box('plain', 600) + box('named', 300, `${editor} role="textbox" aria-multiline="true"`));
    expect(found()).toBe('named');
  });

  it('is found by its structure when the site says nothing', () => {
    stage(box('plain', 600));
    expect(found()).toBe('plain');
    stage(box('rich', 600, editor));
    expect(found()).toBe('rich');
  });

  it('needs the site’s buttons next to it', () => {
    stage('<div data-size="0 0 700 200"><textarea data-size="10 10 600 100"></textarea></div>');
    expect(found()).toBeUndefined();
    stage('<div data-size="0 0 700 200"><textarea data-size="10 10 600 100"></textarea><button style="visibility:hidden" data-size="10 120 40 40"></button></div>');
    expect(found()).toBeUndefined();
    // These buttons belong to the page, not to the box
    stage('<div data-size="0 0 1280 800"><textarea data-size="10 10 600 100"></textarea><button data-size="1200 10 40 40"></button></div>');
    expect(found()).toBeUndefined();
    stage('<div data-size="0 0 700 800"><textarea data-size="10 10 600 100"></textarea><button data-size="10 700 40 40"></button></div>');
    expect(found()).toBeUndefined();
  });

  it('has several lines: a title in one line is not it', () => {
    stage(box('title', 100, `${editor} role="textbox" aria-multiline="false"`) + box('main', 600, `${editor} role="textbox"`));
    expect(found()).toBe('main');
  });

  it('is the whole editor, not a part of it', () => {
    stage(`<div data-size="100 600 600 100"><div contenteditable="true" id="all" data-size="110 610 580 40"><p contenteditable="true" id="part" data-size="110 610 580 20"></p></div><button data-size="110 660 32 32"></button></div>`);
    expect(found()).toBe('all');
  });

  it('of several, is the lowest that can be seen, or the one the person is in', () => {
    stage(box('edit', 200) + box('main', 600) + box('far', 3000));
    expect(found()).toBe('main');
    get('#edit').focus();
    expect(found()).toBe('edit');
    get('#edit').blur();
    scrollTo(5000);
    expect(found()).toBe('edit');
  });
});

describe('the card around the box', () => {
  const card = (html: string) => {
    stage(html);
    return cardOf(get('textarea'))?.id;
  };
  const inside = '<textarea data-size="110 610 580 40"></textarea><button data-size="110 660 32 32"></button>';

  it('is the first that holds a button of the site', () => {
    expect(card(`<div id="outer" data-size="100 600 600 100"><div id="inner" data-size="105 605 590 50"><textarea data-size="110 610 580 40"></textarea></div><button data-size="110 660 32 32"></button></div>`)).toBe('outer');
  });

  it('includes a frame that is drawn closely around it', () => {
    const around = (style: string) => card(`<div id="frame" style="${style}" data-size="90 590 620 120"><div id="card" data-size="100 600 600 100">${inside}</div></div>`);
    expect(around('')).toBe('card');
    expect(around('background-color: rgb(30, 30, 30)')).toBe('frame');
    expect(around('box-shadow: 0 0 4px black')).toBe('frame');
    expect(around('border-top-width: 1px')).toBe('frame');
  });

  it('does not include the page', () => {
    expect(card(`<div id="page" style="background-color: rgb(30, 30, 30)" data-size="0 0 1280 800"><div id="card" data-size="100 600 600 100">${inside}</div></div>`)).toBe('card');
    expect(card(inside)).toBeUndefined();
  });
});

it('a name that only one site uses is tried first', () => {
  const site = SITES[4]!;
  stage(box('other', 600) + box('own', 100, '<textarea data-only-here'));
  expect(chat(site).findField(document)?.id).toBe('other');
  expect(chat(site, [{ description: '', selector: '[data-only-here]', accept: () => true }]).findField(document)?.id).toBe('own');
});
