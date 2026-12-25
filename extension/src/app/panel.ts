import { ApiError, Cancelled, RefusedError } from '../api/errors';
import type { Mode, Question } from '../api/schemas';
import type { WriteInput, WriteProgress, Written } from '../api/synthesize';
import { now } from '../lib/clock';
import { createStore, type Store } from '../lib/store';
import { uuid } from '../lib/uuid';
import { MAX_TEXT, type Capture, type CapturedText, type InsertResult, type SiteId } from '../messaging/protocol';
import type { Draft, Target } from '../storage/drafts';
import type { Settings } from '../storage/settings';
import { createPacer } from '../vendor/pace';
import { step, unfinished, type FlowEvent } from './flow';
import type { Flow, FlowOf, Recent } from './state';

export interface PanelState {
  flow: Flow;
  target: Target | null;
  /** Our prompt is in this box, and what was there before can be put back. */
  inserted: { fieldId: string } | null;
  /** The draft really is in the browser's storage. Only then the panel says so. */
  saved: boolean;
  /** The browser lets no extension work on the page that is open. */
  blocked: boolean;
  /** A text from a page that came while something unfinished is open. The person decides. */
  waiting: Capture | null;
}

/** What the panel needs from outside. Tests give it something simple instead. */
export interface Services {
  ask(input: { idea: string; mode: Mode; force: boolean }, signal: AbortSignal): Promise<Question[]>;
  write(input: WriteInput, progress: WriteProgress, signal: AbortSignal): Promise<Written>;
  change(input: { prompt: string; instruction: string; mode: Mode }, signal: AbortSignal): Promise<{ prompt: string; summary: string }>;
  insert(request: { fieldId: string; expectedHash: string; text: string; force: boolean }): Promise<InsertResult>;
  undo(request: { fieldId: string; force: boolean }): Promise<InsertResult>;
  /** Null: there is nothing worth keeping. */
  saveDraft(draft: Pick<Draft, 'flow' | 'target'> | null): Promise<void>;
  /** False when the person does not want prompts to be kept. */
  addRecent(recent: Recent): Promise<boolean>;
  settings: Store<Settings>;
}

const GROWS: ReadonlySet<FlowEvent['type']> = new Set(['draft', 'typing', 'instruction', 'text']);
const SAVE_MS = 500;
/** Nothing for this long is worth a word. Checking a finished text takes the server longer. */
const SILENCE_MS = 25_000;
const CHECKING_MS = 40_000;

const targetOf = ({ fieldId, site, siteName, textHash, canInsert }: CapturedText): Target => ({ fieldId, site, siteName, hash: textHash, canInsert });
const ideaOf = (flow: Flow): string => (flow.screen === 'home' ? flow.draft.trim() : flow.screen === 'error' ? flow.from.idea : flow.idea);
/** The text itself was left out then, only its length is known. */
const tooLong = (captured: CapturedText): boolean => captured.length > MAX_TEXT;
const isBlank = (flow: Flow): boolean => flow.screen === 'home' && !flow.draft.trim() && !flow.asked;

/** Runs the flow: sends requests, stops them, keeps the draft, and talks to the page. It knows nothing about the screens. */
export class Panel {
  readonly state: Store<PanelState>;
  private readonly services: Services;
  private job: { stop: AbortController; end(): void } | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private lastCapture = '';
  /** Prompts that are in the list, in a page or in the clipboard. A new one may take their place. */
  private readonly safe = new Set<string>();

  constructor(services: Services, start: Pick<PanelState, 'flow' | 'target'>) {
    this.services = services;
    this.state = createStore<PanelState>({ ...start, inserted: null, saved: !isBlank(start.flow), blocked: false, waiting: null });
    if (start.flow.screen === 'result' && services.settings.get().keepDrafts) this.safe.add(start.flow.id);
  }

  send(event: FlowEvent): void {
    const { flow: before, target } = this.state.get();
    const after = step(before, event);
    if (after === before) return;
    const moved = after.screen !== before.screen || after.screen === 'loadingQuestions' || event.type === 'again';
    if (moved) this.leave();
    this.patch({ flow: after });
    if (event.type === 'mode') this.rememberMode(target?.site ?? 'generic', event.mode);
    if (after.screen === 'result' && event.type !== 'open' && (before.screen !== 'result' || before.prompt !== after.prompt)) this.list(after);
    if (event.type === 'open') this.safe.add(event.recent.id);
    // Every step is kept at once, growing text twice a second
    if (moved || !GROWS.has(event.type)) void this.save();
    else this.timer ??= setTimeout(() => void this.save(), SAVE_MS);
    if (moved) this.enter(after);
  }

  /** Stops whatever is running. Text that has arrived stays. */
  stop(): void {
    this.job?.end();
  }

  /** A text from a page. The same one can come twice: when it was read, and again when the panel had loaded. */
  receive(capture: Capture): void {
    if (capture.captureId === this.lastCapture) return;
    this.lastCapture = capture.captureId;
    this.patch({ blocked: capture.blocked });
    const { captured, go } = capture;
    if (!captured) return;
    const { flow } = this.state.get();
    const text = captured.text.trim();
    // An empty box, our own prompt or the same idea: go on, and the prompt goes into this box from now on
    if (captured.ours || (!text && !tooLong(captured))) return this.aim(captured);
    if (text === ideaOf(flow) && text) {
      this.aim(captured);
      if (go && flow.screen === 'home') this.send({ type: 'submit' });
      else if (go && flow.screen === 'error' && flow.from.screen === 'loadingQuestions') this.send({ type: 'retry' });
      return;
    }
    if (!go && !isBlank(flow)) return this.aim(captured);
    if (this.wouldLose()) this.patch({ waiting: capture });
    else this.take(capture);
  }

  /** True when starting anew would throw away something that is nowhere else. */
  wouldLose(): boolean {
    const { flow } = this.state.get();
    return unfinished(flow) || (flow.screen === 'result' && !this.safe.has(flow.id));
  }

  /** The answer to "Start a new prompt?". */
  decide(startNew: boolean): void {
    const { waiting } = this.state.get();
    this.patch({ waiting: null });
    if (waiting && startNew) this.take(waiting);
  }

  /** The box is gone, or its page. */
  lose(fieldId: string): void {
    const { target, inserted } = this.state.get();
    this.patch({ ...(target?.fieldId === fieldId ? { target: null } : {}), ...(inserted?.fieldId === fieldId ? { inserted: null } : {}) });
  }

  /** Puts the prompt into the page. `force`: the person knows that the text there has changed. */
  async insert(force = false): Promise<InsertResult['status']> {
    const { flow, target } = this.state.get();
    if (flow.screen !== 'result' || !target) return 'missing';
    const status = await this.inPage(target.fieldId, () => this.services.insert({ fieldId: target.fieldId, expectedHash: target.hash, text: flow.prompt, force }));
    if (status === 'inserted') {
      this.safe.add(flow.id);
      this.patch({ inserted: { fieldId: target.fieldId } });
    }
    return status;
  }

  async undo(force = false): Promise<InsertResult['status']> {
    const { inserted } = this.state.get();
    if (!inserted) return 'missing';
    const status = await this.inPage(inserted.fieldId, () => this.services.undo({ fieldId: inserted.fieldId, force }));
    if (status === 'inserted') this.patch({ inserted: null });
    return status;
  }

  /** The person has the prompt in the clipboard. */
  copied(): void {
    const { flow } = this.state.get();
    if (flow.screen === 'result') this.safe.add(flow.id);
  }

  /** Writes the draft now. Also called when the panel closes. */
  async save(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const { flow, target } = this.state.get();
    try {
      await this.services.saveDraft(isBlank(flow) ? null : { flow, target });
      this.patch({ saved: true });
    } catch (error) {
      console.warn('The draft could not be kept', error instanceof Error ? error.name : error);
      this.patch({ saved: false });
    }
  }

  private patch(change: Partial<PanelState>): void {
    this.state.set({ ...this.state.get(), ...change });
  }

  private aim(captured: CapturedText): void {
    this.patch({ target: targetOf(captured) });
  }

  private take(capture: Capture): void {
    const { captured, go } = capture;
    if (!captured) return;
    this.aim(captured);
    const mode = this.services.settings.get().modes[captured.site] ?? 'coding_agent';
    this.send({ type: 'start', idea: captured.text, mode, go, ...(tooLong(captured) ? { count: captured.length } : {}) });
  }

  private rememberMode(site: SiteId, mode: Mode): void {
    const { settings } = this.services;
    settings.set({ ...settings.get(), modes: { ...settings.get().modes, [site]: mode } });
  }

  private list({ id, idea, mode, prompt, ending }: FlowOf<'result'>): void {
    this.services.addRecent({ id, at: now(), idea, mode, prompt, ending }).then(
      (kept) => kept && this.safe.add(id),
      (error: unknown) => console.warn('The prompt could not be put into the list', error instanceof Error ? error.name : error),
    );
  }

  private async inPage(fieldId: string, act: () => Promise<InsertResult>): Promise<InsertResult['status']> {
    try {
      const { status } = await act();
      if (status === 'missing') this.lose(fieldId);
      return status;
    } catch (error) {
      console.error('The page did not answer', error);
      return 'failed';
    }
  }

  private leave(): void {
    this.job?.stop.abort();
    this.job = null;
  }

  private enter(flow: Flow): void {
    if (flow.screen === 'loadingQuestions') void this.run((signal) => this.services.ask(flow, signal).then((questions) => ({ type: 'asked', questions })));
    if (flow.screen === 'refining') void this.run((signal) => this.services.change(flow, signal).then((done) => ({ type: 'changed', ...done })));
    if (flow.screen === 'writing') void this.write(flow);
  }

  private async write(flow: FlowOf<'writing'>): Promise<void> {
    const id = uuid();
    let arrived = '';
    const pacer = createPacer(() => (this.services.settings.get().reduceMotion ? 'instant' : 'smooth'), (text) => this.send({ type: 'text', text }));
    let silence: ReturnType<typeof setTimeout> | undefined;
    const listen = (ms: number) => {
      clearTimeout(silence);
      silence = setTimeout(() => this.send({ type: 'stalled' }), ms);
    };
    const quiet = () => {
      clearTimeout(silence);
      pacer.stop();
    };
    listen(SILENCE_MS);
    await this.run(
      (signal) => {
        signal.addEventListener('abort', quiet, { once: true });
        const progress: WriteProgress = {
          onText: (text) => {
            arrived = text;
            pacer.push(text);
            listen(SILENCE_MS);
          },
          onChecking: () => {
            this.send({ type: 'checking' });
            listen(CHECKING_MS);
          },
        };
        return this.services.write(flow, progress, signal).then(({ text, cutOff }) => ({ type: 'written', id, text, cutOff }));
      },
      () => this.send({ type: 'stopped', id, text: arrived }),
      id,
    );
    quiet();
  }

  /** One request at a time. What it brings is only used while the person is still waiting for it. */
  private async run(work: (signal: AbortSignal) => Promise<FlowEvent>, end = () => this.send({ type: 'cancel' }), id: string = uuid()): Promise<void> {
    const job = { stop: new AbortController(), end };
    this.job = job;
    let event: FlowEvent;
    try {
      event = await work(job.stop.signal);
    } catch (error) {
      if (error instanceof Cancelled) return;
      if (error instanceof RefusedError) event = { type: 'refused', refusal: error.refusal };
      else {
        // Only the kind of an unknown error: its words may hold parts of the text
        if (!(error instanceof ApiError)) console.error('Unexpected', error instanceof Error ? error.name : typeof error);
        const known = error instanceof ApiError ? error : new ApiError('UNKNOWN');
        event = { type: 'failed', id, text: known.details.partial ?? '', error: known.forPerson(now()) };
      }
    }
    if (this.job === job) this.send(event);
  }
}
