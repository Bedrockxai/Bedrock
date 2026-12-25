import * as z from 'zod/mini';
import { UserFacingError } from '../api/errors';
import { Answers, Mode, Question, Refusal } from '../api/schemas';

/**
 * Where the person is and everything they have written. The whole value is kept as the draft, so closing the panel or
 * restarting the browser loses nothing.
 */
const asked = { idea: z.string(), mode: Mode, questions: z.array(Question), answers: Answers };
export const Asked = z.object(asked);
export type Asked = z.infer<typeof Asked>;

/** How a prompt came to its end. */
export const Ending = z.enum(['finished', 'stopped', 'cutOff']);
export type Ending = z.infer<typeof Ending>;

const Version = z.object({ prompt: z.string(), summary: z.string(), ending: Ending });

const Loading = z.object({ screen: z.literal('loadingQuestions'), idea: z.string(), mode: Mode, force: z.boolean() });
const Writing = z.object({
  screen: z.literal('writing'),
  ...asked,
  partial: z.string(),
  /** The text is complete and the server looks through it. Nothing arrives meanwhile. */
  checking: z.boolean(),
  /** Nothing has arrived for a long time. */
  stalled: z.boolean(),
});

const result = {
  ...asked,
  /** The same id as in the list of recent prompts. */
  id: z.string(),
  prompt: z.string(),
  ending: Ending,
  /** Opened from the list. The questions are not known any more then. */
  opened: z.boolean(),
  /** What the last change did, in the words of the server. */
  summary: z.string(),
  /** Versions before the changes, the newest last. */
  earlier: z.array(Version),
  instruction: z.string(),
  /** Why a change did not work. The prompt itself is untouched. */
  problem: z.nullable(UserFacingError),
  refusal: z.nullable(Refusal),
};

export const Flow = z.discriminatedUnion('screen', [
  z.object({
    screen: z.literal('home'),
    draft: z.string(),
    mode: Mode,
    /** Questions that were asked for this idea already, and how far the person came. */
    asked: z.nullable(z.object({ ...asked, index: z.int() })),
    problem: z.nullable(UserFacingError),
  }),
  Loading,
  z.object({ screen: z.literal('refused'), idea: z.string(), mode: Mode, refusal: Refusal, asked: z.nullable(Asked) }),
  z.object({
    screen: z.literal('question'),
    ...asked,
    index: z.int(),
    /** After changing one answer from the overview, the person goes back there. */
    returnTo: z.enum(['next', 'review']),
    /** The person's own words, not sent yet. */
    typed: z.string(),
  }),
  z.object({ screen: z.literal('review'), ...asked }),
  Writing,
  /** The panel was closed while the prompt was being written. */
  z.object({ screen: z.literal('interrupted'), ...asked, partial: z.string() }),
  z.object({ screen: z.literal('result'), ...result }),
  z.object({ screen: z.literal('refining'), ...result }),
  z.object({ screen: z.literal('error'), from: z.discriminatedUnion('screen', [Loading, Writing]), error: UserFacingError }),
]);
export type Flow = z.infer<typeof Flow>;
export type Screen = Flow['screen'];
export type FlowOf<S extends Screen> = Extract<Flow, { screen: S }>;

/** A prompt in the list of recent ones. */
export const Recent = z.object({ id: z.string(), at: z.number(), idea: z.string(), mode: Mode, prompt: z.string(), ending: Ending });
export type Recent = z.infer<typeof Recent>;

export const home = (mode: Mode, draft = ''): FlowOf<'home'> => ({ screen: 'home', draft, mode, asked: null, problem: null });
