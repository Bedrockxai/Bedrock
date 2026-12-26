// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_TEXT } from '../../src/messaging/protocol';
import { generic } from '../../src/sites/generic';
import { NO_HASH, sha256 } from '../../src/sites/hash';
import { FieldRuntime } from '../../src/sites/runtime';
import type { SiteAdapter } from '../../src/sites/types';
import { uuid } from '../../src/lib/uuid';
import { get, layout, page } from './dom';

const box = () => get<HTMLTextAreaElement>('textarea');
const chat: SiteAdapter = { id: 'chatgpt', displayName: 'ChatGPT', rules: [], matches: () => true, findField: (root) => root.querySelector('textarea'), findAnchor: () => null };

beforeEach(() => {
  layout();
  page('<textarea>a plant app</textarea>');
});

describe('reading', () => {
  it('gives the text, its hash and the name of the site, and never the address', async () => {
    const got = await new FieldRuntime(chat).capture();
    expect(got).toEqual({ site: 'chatgpt', siteName: 'ChatGPT', text: 'a plant app', length: 11, textHash: await sha256('a plant app'), fieldId: expect.any(String) as string, canInsert: true, ours: false });
  });

  it('keeps the same id for the same box', async () => {
    const runtime = new FieldRuntime(chat);
    const ids = [(await runtime.capture())?.fieldId, (await runtime.capture({ given: box() }))?.fieldId];
    expect(ids[0]).toBe(ids[1]);
    expect(runtime.fieldIds()).toEqual([ids[0]]);
  });

  it('says how long a text is that is too long to pass on', async () => {
    box().value = 'x'.repeat(MAX_TEXT + 5);
    expect(await new FieldRuntime(chat).capture()).toMatchObject({ text: '', length: MAX_TEXT + 5 });
  });

  it('finds nothing where there is no box', async () => {
    page('<p>text</p>');
    expect(await new FieldRuntime(generic).capture()).toBeNull();
  });
});

describe('which box', () => {
  const two = () => page('<textarea id="big" data-box="0 0 900 400">half a mail</textarea><textarea id="small">a plant app</textarea>');
  /** A site whose main box is not where we look for it. */
  const lost: SiteAdapter = { ...chat, findField: () => null };
  const read = async (adapter: SiteAdapter, guess: boolean) => (await new FieldRuntime(adapter).capture({ guess }))?.text ?? null;

  it.each([
    ['an ordinary page', generic],
    ['a site without its main box', lost],
  ])('%s, and the person is in no box: nothing, unless a guess is allowed', async (_, adapter) => {
    two();
    expect(await read(adapter, false)).toBeNull();
    expect(await read(adapter, true)).toBe('half a mail');
    expect(await new FieldRuntime(adapter).capture()).toBeNull();
  });

  it.each([generic, lost, chat])('the box the person is in, with and without a guess', async (adapter) => {
    two();
    get('#small').focus();
    expect(await read(adapter, false)).toBe('a plant app');
    expect(await read(adapter, true)).toBe('a plant app');
  });

  it('one of the five sites: its main box, without a guess', async () => {
    two();
    expect(await read(chat, false)).toBe('half a mail');
  });

  it('a box for a secret is never read, and no other one takes its place', async () => {
    page('<textarea id="big" data-box="0 0 900 400">half a mail</textarea><textarea id="key" aria-label="API key">abc</textarea>');
    get('#key').focus();
    expect(await read(generic, false)).toBeNull();
    expect(await read(generic, true)).toBeNull();
  });
});

describe('inserting and undoing', () => {
  const start = async (adapter = chat) => {
    const runtime = new FieldRuntime(adapter);
    const { fieldId, textHash } = (await runtime.capture({ guess: true }))!;
    return {
      runtime,
      fieldId,
      insert: (text: string, force = false) => runtime.insert({ fieldId, expectedHash: textHash, text, force }),
      undo: (force = false) => runtime.undo({ fieldId, force }),
    };
  };

  it('replaces the text and brings it back', async () => {
    const { insert, undo } = await start();
    expect(await insert('the prompt')).toMatchObject({ status: 'inserted' });
    expect(box().value).toBe('the prompt');
    expect(await undo()).toMatchObject({ status: 'inserted' });
    expect(box().value).toBe('a plant app');
    expect(await undo()).toEqual({ status: 'missing' });
  });

  it('knows its own text again, and may replace it without asking', async () => {
    const { runtime, insert, undo } = await start();
    await insert('the prompt');
    expect(await runtime.capture()).toMatchObject({ text: 'the prompt', ours: true });
    expect(await insert('the changed prompt')).toMatchObject({ status: 'inserted' });
    box().value += '!';
    expect(await runtime.capture()).toMatchObject({ ours: false });
    expect(await insert('the prompt')).toEqual({ status: 'changed' });
    await undo(true);
    expect(await runtime.capture()).toMatchObject({ text: 'a plant app', ours: false });
  });

  it('asks first when the person has typed meanwhile', async () => {
    const { insert, undo } = await start();
    box().value = 'something else';
    expect(await insert('the prompt')).toEqual({ status: 'changed' });
    expect(box().value).toBe('something else');
    expect(await insert('the prompt', true)).toMatchObject({ status: 'inserted' });
    box().value += ' and more';
    expect(await undo()).toEqual({ status: 'changed' });
    expect(await undo(true)).toMatchObject({ status: 'inserted' });
    expect(box().value).toBe('something else');
  });

  it('goes back to the person’s own text after two inserts', async () => {
    const { insert, undo } = await start();
    await insert('first');
    expect(await insert('second', true)).toMatchObject({ status: 'inserted' });
    await undo();
    expect(box().value).toBe('a plant app');
  });

  it('follows the box when the site builds it again', async () => {
    const { runtime, fieldId, insert } = await start();
    page('<textarea>a plant app</textarea>');
    expect(await insert('the prompt')).toMatchObject({ status: 'inserted' });
    expect(box().value).toBe('the prompt');
    expect((await runtime.capture())?.fieldId).toBe(fieldId);
  });

  it('does not write into a new box with another text', async () => {
    const { insert } = await start();
    page('<textarea>another chat</textarea>');
    expect(await insert('the prompt')).toEqual({ status: 'changed' });
  });

  it('never guesses another box on an ordinary page', async () => {
    const { insert } = await start(generic);
    page('<textarea>a plant app</textarea>');
    expect(await insert('the prompt')).toEqual({ status: 'missing' });
    expect(box().value).toBe('a plant app');
  });

  it('knows nothing about other ids', async () => {
    const { runtime } = await start();
    expect(await runtime.insert({ fieldId: uuid(), expectedHash: NO_HASH, text: 'x', force: true })).toEqual({ status: 'missing' });
    expect(await runtime.undo({ fieldId: uuid(), force: true })).toEqual({ status: 'missing' });
  });
});

describe('a page without HTTPS', () => {
  it('only gets copy, because a change could not be noticed', async () => {
    vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto), subtle: undefined });
    expect(await new FieldRuntime(chat).capture()).toMatchObject({ textHash: NO_HASH, canInsert: false });
    vi.unstubAllGlobals();
  });
});

it('hashes the way everyone does', async () => {
  expect(await sha256('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  expect(await sha256('é')).toBe('4a99557e4033c3539de2eb65472017cad5f9557f7a0625a09f1c3f6e2ba69c4c');
});

it('makes ids that are valid and different', () => {
  const ids = new Set(Array.from({ length: 50 }, uuid));
  expect(ids.size).toBe(50);
  for (const id of ids) expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});
