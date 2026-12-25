import { browser } from 'wxt/browser';
import { createClient } from '../api/client';
import { createLibrary } from '../api/prompts';
import { askQuestions } from '../api/questions';
import { changePrompt } from '../api/refine';
import { writePrompt } from '../api/synthesize';
import { askForToken } from '../auth/ask';
import { API_ORIGIN, SIGN_IN } from '../config';
import { now, wait } from '../lib/clock';
import { createStore, type Store } from '../lib/store';
import type { Capture } from '../messaging/protocol';
import { listen } from '../messaging/receive';
import { sendToExtension } from '../messaging/send';
import { account as signedIn, onAccount, type SignedIn } from '../storage/account';
import { onCleared } from '../storage/clear';
import { dropDraft, loadDraft, saveDraft, type Draft } from '../storage/drafts';
import type { Area } from '../storage/items';
import { linkOf } from '../storage/links';
import { migrate } from '../storage/migrations';
import { addRecent } from '../storage/recent';
import { onSettings, settings as stored, type Settings } from '../storage/settings';
import { en } from '../strings/en';
import { resting } from './flow';
import { followLook } from './look';
import { outside } from './outside';
import { Panel, type Services } from './panel';
import { home } from './state';
import { createUi } from './ui';
import type { AppParts, Drawer, Host, Place, Shared } from './useApp';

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

/** Who is signed in. The background writes it down, and it arrives in every open page. */
async function accountStore(): Promise<Store<SignedIn | null>> {
  const store = createStore(SIGN_IN ? await signedIn.get() : null);
  if (SIGN_IN) onAccount(store.set);
  return store;
}

export async function bootSettings(): Promise<Shared> {
  const [settings, account] = await Promise.all([settingsStore(), accountStore()]);
  followLook(settings);
  return { panel: null, settings, account, ui: createUi(), outside, host: 'options' };
}

/** A small window of its own was opened for another one. The drawer cannot ask the browser, it is told (src/hosts/drawer.ts). */
async function place(host: Host): Promise<Place> {
  const [own, all] = await Promise.all([browser.windows.getCurrent(), browser.windows.getAll()]);
  const windows = all.flatMap((w) => w.id ?? []);
  const opener = host === 'window' ? Number(new URLSearchParams(location.search).get('for')) : 0;
  if (!opener) return { windowId: own.id ?? browser.windows.WINDOW_ID_NONE, isPrivate: own.incognito, windows };
  // It may be closed already
  return { windowId: opener, isPrivate: (all.find((w) => w.id === opener) ?? own).incognito, windows };
}

/** The draft of this window, ready to be shown. */
async function lastDraft(area: Area, { windowId, windows }: Place): Promise<Pick<Draft, 'flow' | 'target'> | null> {
  const draft = await loadDraft(area, windowId, windows);
  if (!draft) return null;
  if (draft.windowId !== windowId) {
    await saveDraft(area, { ...draft, windowId });
    await dropDraft(area, draft.windowId);
  }
  // After a restart of the browser the box is gone
  const target = draft.target && (await linkOf(draft.target.fieldId)) ? draft.target : null;
  return { flow: resting(draft.flow), target };
}

/** The button in the page turns while a prompt is written for its box. Returns a function that ends that. */
function tellPage(panel: Panel): () => void {
  let told: string | null = null;
  const tell = (fieldId: string | null) => {
    if (fieldId === told) return;
    for (const [id, busy] of [[told, false], [fieldId, true]] as const) if (id) sendToExtension({ type: 'panel/busy', fieldId: id, busy }).catch(report('The page was not told'));
    told = fieldId;
  };
  panel.state.subscribe(() => {
    const { flow, target } = panel.state.get();
    tell(flow.screen === 'writing' || flow.screen === 'refining' ? (target?.fieldId ?? null) : null);
  });
  return () => tell(null);
}

export async function boot(host: Host, drawer?: Drawer): Promise<AppParts> {
  const [settings, account, where] = await Promise.all([settingsStore(), accountStore(), drawer ?? place(host)]);
  const { windowId, isPrivate } = where;
  followLook(settings);
  const ui = createUi();
  const area = (): Area => (isPrivate || !settings.get().keepDrafts ? 'session' : 'local');
  const draft = await lastDraft(area(), where);

  const client = createClient({ origin: API_ORIGIN, version: outside.version(), token: SIGN_IN ? askForToken : () => Promise.resolve(null), online: () => navigator.onLine });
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
      // The sidebar serves its window, the drawer only its tab
      if (drawer ? capture.tabId !== drawer.tabId : capture.windowId !== windowId) return undefined;
      take(capture);
      return { taken: true };
    },
    'bg/fieldLost': ({ fieldId }) => {
      panel.lose(fieldId);
      return undefined;
    },
  });
  onCleared(() => panel.send({ type: 'new' }));
  let since = account.get()?.since;
  account.subscribe(() => {
    const next = account.get()?.since;
    // Firefox also tells about a renewal that has changed nothing
    if (next !== undefined && next !== since) {
      panel.send({ type: 'signedIn' });
      ui.toast(en.signIn.done);
    }
    since = next;
  });
  const save = () => void panel.save();
  const stopTelling = tellPage(panel);
  addEventListener('pagehide', () => {
    save();
    stopTelling();
  });
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && save());

  const opened = sendToExtension({ type: 'panel/ready', windowId }).then(({ capture }) => {
    if (capture) take(capture);
  });
  opened.catch(report('The background did not answer'));
  await Promise.race([opened.catch(() => undefined), wait(OPENING_MS)]);
  return { panel, library: createLibrary(client), settings, account, ui, outside, host, drawer };
}
