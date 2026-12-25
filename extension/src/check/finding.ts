import * as z from 'zod/mini';
import { SiteId, schema } from '../messaging/protocol';

/**
 * What the check build has seen on one page (docs/TEST_MATRIX.md). It goes into a file that a person passes on, so it
 * holds sizes, yes and no, and common words from the names of the site's buttons. No text of the person, no address and
 * no title.
 */
const pair = z.tuple([z.number(), z.number()]);
export const Placed = z.object({
  /** Where our button stands, seen from the corner of the site's card. Null: it is not there. */
  at: z.nullable(pair),
  card: pair,
  /** The site's controls, pictures and words under it. */
  covers: z.array(z.string()),
  /** A click there reaches our button. */
  free: z.boolean(),
});
export type Placed = z.infer<typeof Placed>;

const about = {
  site: schema(SiteId),
  page: z.enum(['start', 'inside']),
  window: pair,
};
export const Finding = z.discriminatedUnion('outcome', [
  z.object({ ...about, outcome: z.literal('no box'), drawings: z.array(z.string()) }),
  z.object({ ...about, outcome: z.literal('not empty') }),
  z.object({
    ...about,
    outcome: z.literal('checked'),
    box: pair,
    /** Which rules find the box, each on its own. */
    ways: z.array(z.object({ rule: z.string(), finds: z.boolean() })),
    /** With an empty box, with one line in it, and with the long sample. */
    button: z.object({ empty: Placed, line: Placed, full: Placed }),
    read: z.boolean(),
    insert: z.object({
      status: z.string(),
      way: z.string(),
      ms: z.number(),
      lines: z.number(),
      different: z.number(),
      /** The first lines that differ: ours, and what the box made of it. */
      examples: z.array(z.tuple([z.string(), z.string()])),
      /** Controls that came into the card with the long text, for example an attached file. */
      more: z.number(),
    }),
    undo: z.object({ status: z.string(), same: z.boolean() }),
    /** The box is as empty as before. */
    clean: z.boolean(),
    sent: z.object({ submits: z.number(), enters: z.number(), moved: z.boolean() }),
    /** The page around the box, once empty and once with a line in it (src/check/sketch.ts). */
    drawings: z.array(z.string()),
  }),
]);
export type Finding = z.infer<typeof Finding>;

/** Narrower boxes get no button (src/sites/chat.ts). */
const MIN_WIDTH = 280;

/** What is not as it should be, for the person who checks. Empty: everything works. */
export function wrong(finding: Finding): string[] {
  if (finding.outcome === 'no box') return ['The message box was not found.'];
  if (finding.outcome === 'not empty') return ['There is text in the message box. Empty the box and check again.'];
  const { box, ways, button, read, insert, undo, clean, sent } = finding;
  const out: string[] = [];
  const places = [
    ['an empty box', button.empty],
    ['a line in the box', button.line],
    ['a long prompt in the box', button.full],
  ] as const;
  for (const [when, { at, covers, free }] of places) {
    if (!at) {
      if (box[0] >= MIN_WIDTH) out.push(`With ${when}, the Bedrock button is not there.`);
    } else if (covers.length) out.push(`With ${when}, the Bedrock button covers: ${covers.join(', ')}.`);
    else if (!free) out.push(`With ${when}, something lies over the Bedrock button.`);
  }
  if (ways.filter((w) => w.finds).length < 2) out.push('Only one of the rules finds the message box.');
  if (!read) out.push('The line in the box was not read correctly.');
  if (insert.status !== 'inserted') out.push(`The prompt did not go in (${insert.status}).`);
  if (insert.different) out.push(`${insert.different} of ${insert.lines} lines of the prompt are different.`);
  if (insert.different && insert.more > 0) out.push('Something new is in the box, perhaps a file that the site made of the prompt.');
  if (undo.status !== 'inserted' || !undo.same) out.push('Undo did not bring the line back.');
  if (!clean) out.push('Something is left in the message box. Please remove it.');
  if (sent.submits || sent.enters || sent.moved) out.push('The page sent something or went to another address.');
  return out;
}
