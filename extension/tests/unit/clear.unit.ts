import { beforeEach, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { clearLocal, deletePrompts, forgetPrompts, onCleared } from '../../src/storage/clear';
import { saveDraft } from '../../src/storage/drafts';
import { saveLink } from '../../src/storage/links';
import { addRecent } from '../../src/storage/recent';
import { defaults, settings } from '../../src/storage/settings';
import { recent, states } from './flows';
import { ID } from './samples';

const keys = async () => [...Object.keys(await browser.storage.local.get(null)), ...Object.keys(await browser.storage.session.get(null))].sort();

beforeEach(async () => {
  fakeBrowser.reset();
  await browser.storage.local.set({ 'local.schemaVersion': 1 });
  await browser.storage.session.set({ 'session.token': 'kept' });
  await saveLink(ID, { tabId: 4, frameId: 0, windowId: 1 });
  for (const area of ['local', 'session'] as const) await saveDraft(area, { windowId: 1, at: Date.now(), flow: states.question, target: null });
  await addRecent(recent);
  await settings.set({ ...defaults(), background: 'amber' });
});

it('forgets prompts and drafts and keeps the settings', async () => {
  await forgetPrompts();
  expect(await keys()).toEqual(['local.schemaVersion', 'local.settings', 'session.link', 'session.token']);
});

it('deletes the prompts when somebody signs out and wants that, also where one is open', async () => {
  const told = vi.fn();
  const stop = onCleared(told);
  await deletePrompts();
  expect(await keys()).toEqual(['local.schemaVersion', 'local.settings', 'session.link', 'session.token']);
  await vi.waitFor(() => expect(told).toHaveBeenCalledOnce());
  stop();
});

it('clears everything about the person except the sign-in, and tells the pages that are open', async () => {
  const told = vi.fn();
  const stop = onCleared(told);
  await clearLocal();
  expect(await keys()).toEqual(['local.schemaVersion', 'session.link', 'session.token']);
  await vi.waitFor(() => expect(told).toHaveBeenCalledOnce());
  stop();
  await clearLocal();
  await new Promise((done) => setTimeout(done, 20));
  expect(told).toHaveBeenCalledOnce();
});
