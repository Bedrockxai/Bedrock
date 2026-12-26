import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { buildRefineSystemPrompt, REFINE_SECTION_RULE } from '../aiPrompts.js';
import { buildDocumentPrompt, DEPTHS } from '../depth.js';
import { buildSectionRepair } from '../documentRepair.js';
import { PROMPT_VERSION } from '../promptVersion.js';
import { CORE_VERIFIED_FACTS } from '../ragGrounding.js';
import { ALWAYS_ASK_RULE, FORCED_REQUEST_RULE, UNDERSTANDING_RULE } from '../questionPrompts.js';
import { USE_CASE_PROFILES } from '../useCaseProfiles.js';

/**
 * One line per version. When this test fails, a prompt text has changed: raise PROMPT_VERSION in promptVersion.ts and
 * add a line here. Changing the hash of a version that is already live mixes the ratings of two different prompts.
 */
const HASHES: Record<string, string> = {
  '2026-12-a': '9553097e1872e755', // before the verified facts were part of the hash
  '2026-12-b': '412a7650cb2792b2',
};

it('a changed prompt text has a new version', () => {
  const profiles = Object.values(USE_CASE_PROFILES);
  const texts = [
    ...profiles.flatMap((p) => DEPTHS.map((depth) => buildDocumentPrompt(p.id, depth))),
    ...profiles.map((p) => p.questionPrompt),
    ...profiles.map((p) => buildRefineSystemPrompt(p.id)),
    buildRefineSystemPrompt(null),
    REFINE_SECTION_RULE,
    // The facts go into the prompt too. Their check date and basis do not.
    ...Object.values(CORE_VERIFIED_FACTS).flatMap((entry) => entry.facts),
    UNDERSTANDING_RULE,
    FORCED_REQUEST_RULE,
    ALWAYS_ASK_RULE,
    buildSectionRepair({ document: '', section: '', faults: [], request: '', targetType: 'writing' }).system,
  ];
  const hash = createHash('sha256').update(texts.join('\0').replace(/\r\n/g, '\n')).digest('hex').slice(0, 16);
  expect(PROMPT_VERSION).toMatch(/^[A-Za-z0-9._-]{1,32}$/);
  expect(HASHES[PROMPT_VERSION]).toBe(hash);
});
