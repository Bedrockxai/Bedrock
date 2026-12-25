import { beforeEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { MAX_RECENT, addRecent, clearRecent, recentPrompts, removeRecent } from '../../src/storage/recent';
import { clearDrafts, dropDraft, dropOldDrafts, loadDraft, saveDraft, type Draft } from '../../src/storage/drafts';
import { migrate } from '../../src/storage/migrations';
import { defaults, onSettings, settings } from '../../src/storage/settings';
import { recent, states } from './flows';

const HOUR = 3_600_000;
const draft = (windowId: number, at = Date.now()): Draft => ({ windowId, at, flow: states.question, target: null });
const stored = async (key: string) => (await browser.storage.local.get(key))[key];

beforeEach(() => fakeBrowser.reset());

describe('drafts', () => {
  it('are kept for each window', async () => {
    await saveDraft('local', draft(1));
    await saveDraft('local', { ...draft(2), flow: states.review });
    expect((await loadDraft('local', 1, [1, 2]))?.flow).toEqual(states.question);
    expect((await loadDraft('local', 2, [1, 2]))?.flow).toEqual(states.review);
    await dropDraft('local', 1);
    expect(await loadDraft('local', 1, [1, 2])).toBeNull();
  });

  it('are found again after a restart, when the window has another number', async () => {
    await saveDraft('local', draft(1));
    await saveDraft('local', { ...draft(2), flow: states.review });
    expect((await loadDraft('local', 9, [9]))?.windowId).toBe(2);
    expect((await loadDraft('local', 9, [9, 2]))?.windowId).toBe(1);
    expect(await loadDraft('local', 9, [9, 2, 1])).toBeNull();
  });

  it('last seven days, and then they are really gone', async () => {
    await saveDraft('local', draft(1, Date.now() - 167 * HOUR));
    expect(await loadDraft('local', 1, [1])).not.toBeNull();
    await saveDraft('local', draft(1, Date.now() - 169 * HOUR));
    expect(await loadDraft('local', 1, [1])).toBeNull();
    expect(await stored('local.draft')).toEqual([]);
  });

  it('go after seven days also when nobody opens Bedrock again. The others stay', async () => {
    await dropOldDrafts('local');
    expect(await stored('local.draft')).toBeUndefined();
    await saveDraft('local', draft(1, Date.now() - 169 * HOUR));
    await saveDraft('local', draft(2));
    await dropOldDrafts('local');
    expect(await stored('local.draft')).toMatchObject([{ windowId: 2 }]);
  });

  it('do not pile up', async () => {
    for (let i = 0; i < 9; i++) await saveDraft('local', draft(i));
    expect(await stored('local.draft')).toHaveLength(5);
  });

  it('of a private window never get into another window', async () => {
    await saveDraft('session', draft(1));
    expect(await loadDraft('session', 2, [2])).toBeNull();
    expect(await loadDraft('local', 2, [2])).toBeNull();
  });

  it('of a private window never reach the disk', async () => {
    await saveDraft('session', draft(1));
    expect(await stored('local.draft')).toBeUndefined();
    expect(await loadDraft('session', 1, [1])).not.toBeNull();
    await clearDrafts();
    expect(await loadDraft('session', 1, [1])).toBeNull();
  });
});

describe('recent prompts', () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => ({ ...recent, id: `p${i}`, at: i }));

  it('come newest first, each only once', async () => {
    await addRecent(recent);
    await addRecent({ ...recent, id: 'b' });
    await addRecent({ ...recent, prompt: '# Newer' });
    expect((await recentPrompts()).map((r) => [r.id, r.prompt])).toEqual([[recent.id, '# Newer'], ['b', '# Old']]);
    await removeRecent('b');
    expect(await recentPrompts()).toHaveLength(1);
    await clearRecent();
    expect(await recentPrompts()).toEqual([]);
  });

  it('are at most fifty', async () => {
    await browser.storage.local.set({ 'local.recent': many(MAX_RECENT) });
    await addRecent(recent);
    const list = await recentPrompts();
    expect(list).toHaveLength(MAX_RECENT);
    expect(list[0]?.id).toBe(recent.id);
  });

  it('that cannot be read do not take the others with them', async () => {
    await browser.storage.local.set({ 'local.recent': [{ id: 7 }, recent, 'x'] });
    expect(await recentPrompts()).toEqual([recent]);
  });

  /** A browser with little space. Like a real one it refuses a write that would end above its limit. */
  function small(space: number) {
    const set = browser.storage.local.set.bind(browser.storage.local);
    vi.spyOn(browser.storage.local, 'set').mockImplementation(async (items: Record<string, unknown>) => {
      const after = { ...(await browser.storage.local.get(null)), ...items };
      if (JSON.stringify(after).length > space) throw new Error('Resource::kQuotaBytes quota exceeded');
      return set(items);
    });
  }

  it('make room when the browser has no more space: the oldest go, the draft stays', async () => {
    await browser.storage.local.set({ 'local.recent': many(10) });
    small(JSON.stringify(await browser.storage.local.get(null)).length);
    await saveDraft('local', draft(1));
    expect(await loadDraft('local', 1, [1])).not.toBeNull();
    const left = (await recentPrompts()).map((r) => r.id);
    expect(left.length).toBeGreaterThan(0);
    expect(left).toEqual(many(10).slice(0, left.length).map((r) => r.id));
  });

  it('give up when there is nothing left to delete, or when space is not the problem', async () => {
    vi.spyOn(browser.storage.local, 'set').mockRejectedValue(new Error('quota exceeded'));
    await expect(saveDraft('local', draft(1))).rejects.toThrow('quota');
    vi.spyOn(browser.storage.local, 'set').mockRejectedValue(new Error('disk broken'));
    await expect(saveDraft('local', draft(1))).rejects.toThrow('disk broken');
  });
});

describe('settings', () => {
  it('keep the good values when one is broken', async () => {
    expect(await settings.get()).toEqual(defaults());
    await browser.storage.local.set({ 'local.settings': { background: 'pink', textSize: 'large', hiddenSites: ['nope'], modes: { v0: 'no_code' } } });
    expect(await settings.get()).toEqual({ ...defaults(), textSize: 'large', modes: { v0: 'no_code' } });
  });

  it('tell other pages about a change', async () => {
    const seen = vi.fn();
    const stop = onSettings(seen);
    await settings.set({ ...defaults(), background: 'amber' });
    expect(seen).toHaveBeenLastCalledWith({ ...defaults(), background: 'amber' });
    await settings.remove();
    expect(seen).toHaveBeenLastCalledWith(defaults());
    stop();
    await settings.set({ ...defaults(), background: 'slate' });
    expect(seen).toHaveBeenCalledTimes(2);
  });
});

describe('migrate', () => {
  const steps = { 1: (all: Record<string, unknown>) => ({ a: `${String(all['a'])}2` }), 2: (all: Record<string, unknown>) => ({ a: `${String(all['a'])}3` }) };

  it('only writes the number on a new installation', async () => {
    await browser.storage.local.set({ a: '1' });
    await migrate(steps, 3);
    expect(await browser.storage.local.get(null)).toEqual({ a: '1', 'local.schemaVersion': 3 });
  });

  it('runs every step once, in order, also when two pages start together', async () => {
    await browser.storage.local.set({ a: '1', b: 'stays', 'local.schemaVersion': 1 });
    await Promise.all([migrate(steps, 3), migrate(steps, 3)]);
    expect(await browser.storage.local.get(null)).toEqual({ a: '123', b: 'stays', 'local.schemaVersion': 3 });
  });

  it('leaves what a newer version stored', async () => {
    await browser.storage.local.set({ a: '1', 'local.schemaVersion': 5 });
    await migrate(steps, 3);
    expect(await browser.storage.local.get(null)).toEqual({ a: '1', 'local.schemaVersion': 5 });
  });
});
