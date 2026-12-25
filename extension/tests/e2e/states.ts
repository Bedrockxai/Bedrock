import type { Page } from '@playwright/test';
import type { ErrorCode } from '../../src/api/errors.ts';
import type { Question } from '../../src/api/schemas.ts';
import type { Flow, Recent } from '../../src/app/state.ts';
import type { Target } from '../../src/storage/drafts.ts';
import { PERSON, SAMPLE_TOKEN } from './account.ts';
import { PLANTS, WRITTEN } from './api.ts';

/** Every screen of the panel, for the accessibility check and for the pictures. */
export interface State {
  name: string;
  flow?: Flow;
  target?: boolean;
  /** Somebody is signed in. */
  account?: boolean;
  /** What the person does then. */
  act?(page: Page): Promise<unknown>;
  /** It moves by itself, so a picture of it is never the same twice. */
  moving?: boolean;
}

const UNSURE = 'Not sure, choose for me';
export const QUESTIONS: Question[] = [
  { id: 'q1', text: 'Where do you want to use this plant app?', kind: 'one', options: ['On my phone', 'In the browser', 'As a small chat bot', UNSURE] },
  { id: 'q2', text: 'What should it remind you about?', kind: 'many', options: ['Watering', 'Sunlight', 'Fertiliser', 'Repotting', UNSURE] },
  { id: 'q3', text: 'How should it know when a plant needs water?', kind: 'one', options: ['I set the days for each plant', 'It knows common plants and their needs', 'It looks at the weather and the season', UNSURE] },
  { id: 'q4', text: 'Is there anything it must never do?', kind: 'text', options: [] },
];
const answers = { q1: 'On my phone', q2: ['Watering', 'Sunlight', 'A photo of each plant'], q4: 'Send more than one reminder a day' };
const asked = { idea: PLANTS, mode: 'coding_agent' as const, questions: QUESTIONS, answers };
const question = (index: number, more: Partial<typeof asked> = {}): Flow => ({ screen: 'question', ...asked, ...more, index, returnTo: 'next', typed: '' });

export const result = (more: Partial<Extract<Flow, { screen: 'result' }>> = {}): Extract<Flow, { screen: 'result' }> => ({
  screen: 'result',
  ...asked,
  id: '4b0a2c1e-5b7f-4c58-9d0e-1f2a3b4c5d6e',
  prompt: WRITTEN,
  ending: 'finished',
  opened: false,
  summary: '',
  earlier: [],
  instruction: '',
  problem: null,
  refusal: null,
  ...more,
});
/** Somebody who writes from right to left. The panel's own words stay English, so both directions are on one screen. */
const ARABIC = {
  idea: 'تطبيق يذكرني بسقي نباتاتي',
  questions: [{ id: 'q1', text: 'أين تريد استخدام التطبيق؟', kind: 'one', options: ['على هاتفي', 'في المتصفح', 'بوت صغير في Telegram', UNSURE] }] as Question[],
  answers: { q1: 'على هاتفي' },
};
const ARABIC_PROMPT = `# تطبيق العناية بالنباتات

## الهدف
تطبيق هاتف يذكرني بسقي نباتاتي في الوقت المناسب.

## الميزات
- **التذكير:** إشعار واحد في اليوم كحد أقصى.
- **الصور:** صورة لكل نبتة.
1. ابدأ بالشاشة الرئيسية.

> استخدم \`React Native\` مع SQLite.

| الشاشة | المحتوى |
|---|---|
| الرئيسية | قائمة النباتات |
`;
const failed = (code: ErrorCode, more: object = {}): Flow => ({ screen: 'error', from: { screen: 'writing', ...asked, partial: '', checking: false, stalled: false }, error: { code, ...more } });

export const FIELD = '0d9c7f5a-3d62-4f0e-8a41-6c1b2f3e4d5a';
export const TARGET: Target = { fieldId: FIELD, site: 'chatgpt', siteName: 'ChatGPT', hash: '0'.repeat(64), canInsert: true };

const HOUR = 3_600_000;
export const recents = (now: number): Recent[] =>
  (
    [
      [1, PLANTS, 'coding_agent', 'finished'],
      [3, 'a poster for our summer party, with paper lanterns', 'image_generation', 'finished'],
      [27, 'a ten second clip of a train at night', 'video_generation', 'stopped'],
      [75, 'a small shop for handmade candles', 'no_code', 'finished'],
      [900, 'a page where my students hand in homework', 'coding_agent', 'finished'],
    ] as const
  ).map(([hours, idea, mode, ending], i) => ({ id: `r${i}`, at: now - hours * HOUR, idea, mode, prompt: '# Prompt', ending }));

const press = (name: string | RegExp) => (page: Page) => page.getByRole('button', { name }).first().click();
/** Opens a sheet or a page and waits until it is there. */
const open = (name: string | RegExp, title: string) => async (page: Page) => {
  await press(name)(page);
  await page.getByRole('heading', { name: title, exact: true }).waitFor();
};
const recent = async (page: Page) => {
  await press('Menu')(page);
  await press('Recent prompts')(page);
  await page.getByRole('searchbox').waitFor();
};
const settings = async (page: Page) => {
  await press('Menu')(page);
  await press('Settings')(page);
  await page.getByRole('heading', { name: 'Appearance' }).waitFor();
};
const ask = (idea: string) => async (page: Page) => {
  await page.getByRole('textbox').fill(idea);
  await page.keyboard.press('Enter');
};

export const STATES: State[] = [
  { name: 'home' },
  { name: 'home-from-site', flow: { screen: 'home', draft: PLANTS, mode: 'coding_agent', asked: null, problem: null }, target: true },
  { name: 'home-menu', act: open('Menu', 'Bedrock') },
  { name: 'home-modes', act: open(/Change what the prompt/, 'What is the prompt for?') },
  { name: 'home-too-long', act: (page) => page.getByRole('textbox').fill('plants '.repeat(620)) },
  { name: 'home-ask-again', flow: { screen: 'home', draft: `${PLANTS}, for my office`, mode: 'coding_agent', asked: { ...asked, index: 1 }, problem: null }, act: open('Ask the questions', 'Ask new questions?') },
  { name: 'loading', act: ask(`${PLANTS} [slow]`), moving: true },
  { name: 'question-one', flow: question(0, { answers: {} as typeof answers }) },
  { name: 'question-many', flow: question(1) },
  { name: 'question-text', flow: question(3, { answers: { q1: answers.q1, q2: answers.q2 } as typeof answers }) },
  { name: 'question-text-again', flow: { ...question(3), typed: answers.q4 } as Flow },
  { name: 'refused', flow: { screen: 'refused', idea: 'hello there', mode: 'coding_agent', refusal: { reason: 'not_a_request', examples: ['An app that reminds me to water my plants', 'A poster for our summer party'], canOverride: true }, asked: null } },
  { name: 'review', flow: { screen: 'review', ...asked } },
  {
    name: 'writing',
    flow: { screen: 'review', ...asked, idea: `${PLANTS} [write:endless]` },
    act: async (page) => {
      await press('Write my prompt')(page);
      await page.getByText('Paragraph 3').waitFor();
    },
    moving: true,
  },
  { name: 'interrupted', flow: { screen: 'interrupted', ...asked, partial: WRITTEN.slice(0, 900) } },
  { name: 'result', flow: result() },
  { name: 'result-insert', flow: result(), target: true },
  { name: 'result-stopped', flow: result({ prompt: WRITTEN.slice(0, 700), ending: 'stopped' }), target: true },
  { name: 'result-changed', flow: result({ summary: 'Replaced SQLite with Postgres and added a migration step.', earlier: [{ prompt: '# Old', summary: '', ending: 'finished' }] }), target: true },
  { name: 'result-problem', flow: result({ instruction: 'use Postgres instead of SQLite', problem: { code: 'PROVIDER_DOWN' } }), target: true },
  {
    name: 'result-changing',
    flow: result({ instruction: 'use Postgres instead of SQLite [slow]' }),
    act: press('Apply change'),
    moving: true,
  },
  { name: 'result-more', flow: result(), act: open('More', 'More') },
  { name: 'result-open-in', flow: result(), act: open('Open in', 'Copy and open in') },
  { name: 'error-provider', flow: failed('PROVIDER_DOWN') },
  { name: 'error-quota', flow: failed('QUOTA', { plans: true }) },
  { name: 'sign-in', flow: failed('SIGNED_OUT') },
  { name: 'question-right-to-left', flow: { ...question(0), ...ARABIC } as Flow },
  { name: 'result-right-to-left', flow: result({ ...ARABIC, prompt: ARABIC_PROMPT }), target: true },
  { name: 'export', flow: result(), act: open('Export', 'Export') },
  { name: 'recent', act: recent },
  {
    name: 'recent-account',
    account: true,
    act: async (page) => {
      await recent(page);
      await page.getByText('Plant care app with reminders').scrollIntoViewIfNeeded();
      await page.getByText('Logo and signs for a barber shop').scrollIntoViewIfNeeded();
    },
  },
  { name: 'settings', act: settings },
  {
    name: 'settings-account',
    account: true,
    act: async (page) => {
      await settings(page);
      await page.getByRole('button', { name: 'Support' }).scrollIntoViewIfNeeded();
    },
  },
  {
    name: 'settings-sign-out',
    account: true,
    act: async (page) => {
      await settings(page);
      await open('Sign out', 'Sign out?')(page);
    },
  },
];

/** What has to be in the browser's storage so that the panel for this window opens in this state. */
export function stored(state: State, windowId: number, now: number): { local: Record<string, unknown>; session: Record<string, unknown> } {
  return {
    local: {
      'local.schemaVersion': 1,
      'local.recent': recents(now),
      'local.draft': state.flow ? [{ windowId, at: now, flow: state.flow, target: state.target ? TARGET : null }] : [],
      'local.account': state.account ? { ...PERSON, since: 1 } : null,
      'local.refresh': null,
    },
    session: {
      'session.link': { [FIELD]: { tabId: 1, frameId: 0, windowId } },
      'session.token': state.account ? { token: SAMPLE_TOKEN, until: now + 24 * HOUR } : null,
    },
  };
}

/** Opens the panel in this state, in a tab of its own size. */
export async function show(page: Page, id: string, state: State, windowId: number, now = Date.now()) {
  const url = `chrome-extension://${id}/window.html?for=${windowId}`;
  // Any page of the extension may write to the storage. The settings do not touch drafts
  if (!page.url().startsWith(`chrome-extension://${id}/options.html`)) await page.goto(`chrome-extension://${id}/options.html`);
  await page.evaluate(
    async ({ local, session }) => {
      const { chrome } = globalThis as unknown as { chrome: { storage: Record<'local' | 'session', { set(values: object): Promise<void> }> } };
      await Promise.all([chrome.storage.local.set(local), chrome.storage.session.set(session)]);
    },
    stored(state, windowId, now),
  );
  await page.goto(url);
  await page.getByRole('banner').waitFor();
  await state.act?.(page);
}
