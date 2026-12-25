import { browser } from 'wxt/browser';
import { createClient } from '../api/client';
import { askQuestions } from '../api/questions';
import { changePrompt } from '../api/refine';
import { writePrompt } from '../api/synthesize';
import { API_ORIGIN } from '../config';
import { now, wait } from '../lib/clock';
import { createStore, type Store } from '../lib/store';
import type { Capture } from '../messaging/protocol';
import { listen } from '../messaging/receive';
import { sendToExtension } from '../messaging/send';
import { onCleared } from '../storage/clear';
import { dropDraft, loadDraft, saveDraft, type Draft } from '../storage/drafts';
import type { Area } from '../storage/items';
import { linkOf } from '../storage/links';
import { migrate } from '../storage/migrations';
import { addRecent } from '../storage/recent';
import { onSettings, settings as stored, type Settings } from '../storage/settings';
import { resting } from './flow';
import { followLook } from './look';
import { outside } from './outside';
import { Panel, type Services } from './panel';
import { home } from './state';
import { createUi } from './ui';
import type { AppParts, Host, Shared } from './useApp';

/** The text of the page is usually here faster than this, and then the first thing to see is the right screen. */
const OPENING_MS = 150;

const report = (what: string) => (error: unknown) => console.error(what, error instanceof Error ? error.message : error);

/** What this page does with the settings is written down, and what another page does with them arrives here. */
async function settingsStore(): Promise<Store<Settings>> {
  await migrate();
  const store = createStore(await stored.get());
  onSettings(store.set);
  return {
    ...store,
    set(next) {
      store.set(next);
      stored.set(next).catch(report('The settings could not be kept'));
    },
  };
}

export async function bootSettings(): Promise<Shared> {
  const settings = await settingsStore();
  followLook(settings);
  return { panel: null, settings, ui: createUi(), outside, host: 'options' };
}

/** The browser window this panel belongs to. A small window of its own was opened for another one. */
async function place(host: Host): Promise<{ windowId: number; isPrivate: boolean }> {
  const own = await browser.windows.getCurrent();
  const opener = host === 'window' ? Number(new URLSearchParams(location.search).get('for')) : 0;
  if (!opener) return { windowId: own.id ?? browser.windows.WINDOW_ID_NONE, isPrivate: own.incognito };
  // It may be closed already
  const theirs = await browser.windows.get(opener).catch(() => own);
  return { windowId: opener, isPrivate: theirs.incognito };
}

/** The draft of this window, ready to be shown. */
async function lastDraft(area: Area, windowId: number): Promise<Pick<Draft, 'flow' | 'target'> | null> {
  const open = (await browser.windows.getAll()).flatMap((w) => w.id ?? []);
  const draft = await loadDraft(area, windowId, open);
  if (!draft) return null;
  if (draft.windowId !== windowId) {
    await saveDraft(area, { ...draft, windowId });
    await dropDraft(area, draft.windowId);
  }
  // After a restart of the browser the box is gone
  const target = draft.target && (await linkOf(draft.target.fieldId)) ? draft.target : null;
  return { flow: resting(draft.flow), target };
}

export async function boot(host: Host): Promise<AppParts> {
  const [settings, { windowId, isPrivate }] = await Promise.all([settingsStore(), place(host)]);
  followLook(settings);
  const ui = createUi();
  const area = (): Area => (isPrivate || !settings.get().keepDrafts ? 'session' : 'local');
  const draft = await lastDraft(area(), windowId);

  const client = createClient({ origin: API_ORIGIN, version: outside.version(), token: () => Promise.resolve(null), online: () => navigator.onLine });
  const services: Services = {
    ask: (input, signal) => askQuestions(client, input, signal),
    write: (input, progress, signal) => writePrompt(client, input, progress, signal),
    change: (input, signal) => changePrompt(client, input, signal),
    insert: (request) => sendToExtension({ type: 'panel/insert', ...request }),
    undo: (request) => sendToExtension({ type: 'panel/undo', ...request }),
    saveDraft: (next) => (next ? saveDraft(area(), { ...next, windowId, at: now() }) : dropDraft(area(), windowId)),
    async addRecent(recent) {
      if (area() === 'session') return false;
      await addRecent(recent);
      return true;
    },
    settings,
  };
  const panel = new Panel(services, draft ?? { flow: home(settings.get().modes.generic ?? 'coding_agent'), target: null });

  const take = (capture: Capture) => {
    panel.receive(capture);
    if (capture.go && capture.captured) ui.back();
  };
  // Before the background hears that this panel is open, so that nothing is said to an empty room
  listen({
    'bg/captured': ({ capture }) => {
      if (capture.windowId !== windowId) return undefined;
      take(capture);
      return { taken: true };
    },
    'bg/fieldLost': ({ fieldId }) => {
      panel.lose(fieldId);
      return undefined;
    },
  });
  onCleared(() => panel.send({ type: 'new' }));
  const save = () => void panel.save();
  addEventListener('pagehide', save);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && save());

  const opened = sendToExtension({ type: 'panel/ready', windowId }).then(({ capture }) => {
    if (capture) take(capture);
  });
  opened.catch(report('The background did not answer'));
  await Promise.race([opened.catch(() => undefined), wait(OPENING_MS)]);
  return { panel, settings, ui, outside, host };
}
