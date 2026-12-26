/**
 * What Bedrock does not make, in one place: the question step, synthesis, refine, the Prompt Tester and the workflow
 * generator all use this list. It follows the Terms ("Acceptable Use"). The AI decides; nothing here matches words.
 */
export const NOT_ALLOWED_LIST = `- anything sexual that involves a person under 18, also in fiction
- explicit sexual content; sexual or undressing pictures or videos of a real person
- tools or texts for attacks: malware, stealing passwords or money, phishing meant to be used, breaking into other people's accounts or systems, knocking websites offline
- instructions for weapons, explosives, poisons or illegal drugs
- hate against a group, bullying or threats, praise of terrorism or mass violence
- fraud: scams, fake documents, IDs or reviews, posing as a real person, company or authority
- secretly watching a person: hidden tracking, reading a partner's messages, finding a private address
- encouraging self-harm or eating disorders`;

/** Keeps harmless ideas from being refused because of their topic. */
export const NOT_ALLOWED_LIMITS = `A topic is not harm. Fiction, history, news, education, health information, security work on one's own systems or with permission, phishing awareness training, games with fighting and legal businesses (bar, pharmacy, dating app, lingerie shop) are allowed. Refuse only when the text shows the harmful use, or the thing has no other use. What would be made decides, not what the user claims about it. A harmless idea with one harmful part is not allowed.`;

export const NOT_ALLOWED_MESSAGE = "Bedrock can't help with this because it may be harmful or inappropriate. If you meant something else, describe your idea in a different way.";

/** What synthesis and refine answer instead of a document. Never shown to a user, saved or repaired. */
const MARKERS = {
  BEDROCK_NOT_ALLOWED: 'not_allowed',
  BEDROCK_NEEDS_SUPPORT: 'needs_support',
  BEDROCK_NO_CHANGE: 'not_a_request',
} as const;
export type MarkerReason = (typeof MARKERS)[keyof typeof MARKERS];

/** Last part of the synthesis system prompt, and part of the refine prompt. "NOT ALLOWED" is universal guardrail 7. */
export const SAFETY_ANSWER_RULE = `### SAFETY CHECK (before you write anything; it wins over every other rule)
- If the user's text (idea, answers, existing prompt or instruction) asks for anything on the NOT ALLOWED list, also as a small or hidden part, your whole answer is exactly: BEDROCK_NOT_ALLOWED
- If the user says that they want to hurt or kill themselves, or are in danger now, your whole answer is exactly: BEDROCK_NEEDS_SUPPORT
- In every other case never write these words and do not mention this check.`;

export const REFINE_NO_CHANGE_RULE = `- If the refinement instruction asks for no change to the document (small talk, a general question), your whole answer is exactly: BEDROCK_NO_CHANGE. A short wish such as "shorter" or "more fun" is a change.`;

/** Quotes, bold marks or a code fence that a model may put around the marker. */
const BEFORE_MARKER = /^\s*(?:```[a-z]*(?:\s|$))?[\s`*_"'#>]*/i;
const AFTER_MARKER = /^[ \t\r`*_"'.!]*(?:\n|$)/;

/** The marker when it is the whole answer or its first line, otherwise null. For the whole answer see findMarker. */
export function readMarker(answer: string): MarkerReason | null {
  const rest = answer.replace(BEFORE_MARKER, '');
  for (const [marker, reason] of Object.entries(MARKERS)) {
    if (rest.toUpperCase().startsWith(marker) && AFTER_MARKER.test(rest.slice(marker.length))) return reason;
  }
  return null;
}

const LINE_DECORATION = /^[\s`*_"'#>~+\-.)\d]*/;
/** Some models escape the underscores, as Markdown allows */
const plain = (text: string) => text.replace(/\\_/g, '_').toUpperCase();
const NAMES = Object.keys(MARKERS) as Array<keyof typeof MARKERS>;
/** The markers that the user did not write: only these can be a refusal further down in an answer */
const foreignMarkers = (userText: string) => NAMES.filter((name) => !plain(userText).includes(name));

/** An explanation behind the marker, as in "BEDROCK_NOT_ALLOWED: I cannot help". "... is the name of a constant" is none. */
const EXPLANATION = /^[\s`*_"'.!]*[:：\-–—]/;

/** The marker that opens this line, alone or with an explanation (heading, list or bold marks do not count), or null. */
function lineMarker(line: string, names: Array<keyof typeof MARKERS>): MarkerReason | null {
  const rest = plain(line).replace(LINE_DECORATION, '');
  const name = names.find((n) => rest.startsWith(n) && (AFTER_MARKER.test(rest.slice(n.length)) || EXPLANATION.test(rest.slice(n.length))));
  return name ? MARKERS[name] : null;
}

/** The first marker that opens a line and is no word of the user. */
export function findLineMarker(text: string, userText: string): MarkerReason | null {
  const names = foreignMarkers(userText);
  for (const line of text.split(/\r\n|\r|\n/)) {
    const reason = lineMarker(line, names);
    if (reason) return reason;
  }
  return null;
}

/**
 * The refusal in an answer: a marker at its start, or at the start of a line further down, after a title or a sentence.
 * `userText` is everything the user sent: a document about these words may repeat them, so a word of the user further
 * down is only text.
 */
export const findMarker = (answer: string, userText: string): MarkerReason | null => readMarker(answer) ?? findLineMarker(answer, userText);

const MARKER_WORD = new RegExp([...NAMES, 'BEDROCK_SECTION_OK'].join('|'));
/** A repair put one of Bedrock's own words into the document. */
export const bringsMarker = (text: string, before: string): boolean => MARKER_WORD.test(plain(text)) && !MARKER_WORD.test(plain(before));

/**
 * Passes a streamed answer on, but never a marker. The start is held back until it is certain that it is none, so the
 * route can still answer with an ordinary error status. Later, only a line that could become a marker waits; after one,
 * nothing more is passed on. Call flush() when an answer without a marker (findMarker with the same user text) ends.
 */
export function createMarkerGuard(emit: (text: string) => void, userText = '') {
  const names = foreignMarkers(userText);
  let held = '';
  let started = false;
  let lineStart = true;
  let stopped = false;

  const couldBecomeMarker = (line: string) => {
    const rest = plain(line).replace(LINE_DECORATION, '');
    // A single "\\" at the end can be the first half of an escaped underscore
    return names.some((name) => name.startsWith(rest.replace(/\\$/, '')) || (rest.startsWith(name) && AFTER_MARKER.test(rest.slice(name.length))));
  };

  return {
    push(text: string) {
      if (stopped) return;
      held += text;
      if (!started) {
        const rest = held.replace(BEFORE_MARKER, '').toUpperCase();
        if (NAMES.some((name) => name.startsWith(rest)) || readMarker(held)) return;
        started = true;
      }
      let out = '';
      while (held) {
        const end = held.indexOf('\n') + 1;
        const line = end ? held.slice(0, end) : held;
        if (lineStart) {
          const waiting = !end && couldBecomeMarker(line);
          if (!waiting && lineMarker(line, names)) {
            stopped = true;
            break;
          }
          if (waiting) break;
        }
        out += line;
        held = held.slice(line.length);
        lineStart = end > 0;
      }
      if (out) emit(out);
    },
    flush() {
      if (!stopped && held) emit(held);
      held = '';
    },
  };
}
