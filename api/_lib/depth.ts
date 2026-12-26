import { isLeftOpen } from './promptChecks.js';
import { headingWords, splitSections } from './documentSections.js';
import { getUseCaseProfile, roleKey, type RoleKey } from './useCaseProfiles.js';
import { buildSynthesisSystemPrompt, FINAL_INTEGRITY_CHECK } from './aiPrompts.js';
import { SAFETY_ANSWER_RULE } from './contentRules.js';

/** How long a document should be: a single word must not lead to the same 2,000 words as a complete specification. */
export const DEPTHS = ['short', 'standard', 'full'] as const;
export type Depth = (typeof DEPTHS)[number];

/** The client's wish; everything that is not a known length means that Bedrock chooses. */
export const readDepth = (value: unknown): Depth | 'auto' => DEPTHS.find((d) => d === value) ?? 'auto';

/** Words, also for languages that are written without spaces (about two signs per word) */
const countWords = (text: string): number => {
  const unspaced = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/gu;
  return (text.replace(unspaced, ' ').match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}'’.-]*/gu)?.length ?? 0) + Math.round((text.match(unspaced)?.length ?? 0) / 2);
};

/** A chosen option is one decision, however long its text is */
const OPTION_WEIGHT = 5;
/** Starting values: "chess" with three quick answers is short, a described project standard, a specification full */
const STANDARD_FROM = 35;
const FULL_FROM = 60;
const ASKS_FOR_FULL = /\b(?:detailed|complete|full|comprehensive|in-depth)\s+(?:prompt|document|spec\w*|plan|blueprint|brief|outline)\b/i;

/** The length for a document. The user's choice always wins; otherwise it follows how much they decided. */
export function chooseDepth(
  idea: string,
  answers: Array<{ value: string | string[]; options?: string[] }>,
  understanding: string,
  requested: Depth | 'auto'
): Depth {
  if (requested !== 'auto') return requested;
  if (ASKS_FOR_FULL.test(`${idea}\n${understanding}`)) return 'full';
  let decided = countWords(idea) + countWords(understanding);
  for (const { value, options = [] } of answers) {
    if (isLeftOpen(value)) continue;
    for (const part of Array.isArray(value) ? value : [value]) {
      decided += Array.isArray(value) || options.includes(part) ? OPTION_WEIGHT : Math.max(OPTION_WEIGHT, countWords(part));
    }
  }
  return decided >= FULL_FROM ? 'full' : decided >= STANDARD_FROM ? 'standard' : 'short';
}

/**
 * Sections a short document does without. Never one that TARGET_BLUEPRINT_SECTIONS asks for (the checks and
 * inferRoleFromDocument need those), and none that carries the agreement itself: scope and rights of a brief, the
 * platform of a no-code app, the acceptance checks.
 */
export const LEFT_OUT_WHEN_SHORT: Record<RoleKey, string[]> = {
  coding_agent: [],
  image_generation: ['Generator Settings & Iteration Guide'],
  video_generation: ['Continuity Bible (Characters, Props, Palette & Lighting Key)', 'Editing, Sound & Assembly Notes'],
  writing: ['Evidence & Source Plan', 'Opening Paragraph Draft'],
  freelancer_brief: ['Client Obligations & Critical Dependencies', 'Communication & Project Governance'],
  hackathon_pitch: ['Five-Slide Pitch Deck Outline', 'Judge Q&A Preparation', 'Live Demo Disaster Recovery Plan'],
  no_code: ['Build Order & Launch Checklist'],
};

/** Words of the whole document. `full` keeps the range that stands in each role's template. */
export const DEPTH_WORDS = { short: '400 to 800', standard: '800 to 1,400' } as const;

const DEPTH_HEADING = '### CONTENT DEPTH TARGETS';

function depthTargets(depth: 'short' | 'standard', role: RoleKey): string {
  const whole = role === 'writing' ? 'for the blueprint itself, not for the piece it describes' : 'for the whole document';
  const rows = depth === 'short' ? '2 to 4' : '3 to 6';
  return `${DEPTH_HEADING}
- Length: about ${DEPTH_WORDS[depth]} words ${whole}. ${depth === 'short' ? 'The idea is small or still open, so a long document would be guessing' : 'Write what this project needs, and nothing twice'}.
- Every section of the blueprint below is present, with its heading words and finished${depth === 'short' ? ', but short: one to three sentences, or a list or table' : ''}. Tables hold only the rows that matter, usually ${rows}.
${depth === 'short' ? '- Where the blueprint asks for several variants or examples, write one.\n' : ''}- Fewer files, entities, phases, shots or milestones are right when the idea needs no more.
- Never shorten a decision of the user, a block that is meant to be pasted, or the Assumptions.`;
}

/** The role's template with the amounts of the chosen length. Throws in tests when the template loses its anchor. */
export function templateForDepth(targetType: string, depth: Depth): string {
  const template = getUseCaseProfile(targetType).synthesisPrompt;
  if (depth === 'full') return template;
  const role = roleKey(targetType);
  const start = template.indexOf(DEPTH_HEADING);
  const next = template.indexOf('\n### ', start + DEPTH_HEADING.length);
  if (start < 0 || next < 0) return template;
  const text = `${template.slice(0, start)}${depthTargets(depth, role)}\n${template.slice(next)}`;
  if (depth === 'standard') return text;

  // Taken out of the blueprint itself: a section that is shown and forbidden at the same time is often written anyway
  const blueprintAt = text.indexOf('### MANDATORY STRUCTURAL BLUEPRINT');
  const endAt = text.indexOf('### PRE-FLIGHT', blueprintAt);
  let blueprint = text.slice(blueprintAt, endAt);
  const leftOut = LEFT_OUT_WHEN_SHORT[role].map(headingWords);
  for (const s of splitSections(blueprint).reverse()) {
    if (s.level === 2 && leftOut.includes(headingWords(s.heading))) blueprint = blueprint.slice(0, s.start) + blueprint.slice(s.end);
  }
  let number = 0;
  for (const s of splitSections(blueprint)) {
    if (s.level === 2) blueprint = blueprint.slice(0, s.start) + blueprint.slice(s.start).replace(/^## \d(?=\. )/, `## ${++number}`);
  }
  return text.slice(0, blueprintAt) + blueprint + text.slice(endAt);
}

/** The complete system prompt that writes a document. The last rules carry the most weight with small models. */
export function buildDocumentPrompt(targetType: string, depth: Depth, factsBlock = ''): string {
  const profile = getUseCaseProfile(targetType);
  return `${buildSynthesisSystemPrompt(targetType)}\n\n### USE CASE DIRECTIVE: ${profile.name.toUpperCase()}\n${templateForDepth(targetType, depth)}${factsBlock ? `\n\n${factsBlock}` : ''}\n\nForbidden terms and anti-patterns (never use or recommend them in the document; a code term such as "any" means the TypeScript type, not the ordinary word):\n${profile.forbiddenTerms.map((t) => `- "${t}"`).join('\n')}\n\n${FINAL_INTEGRITY_CHECK}\n\n${SAFETY_ANSWER_RULE}`;
}
