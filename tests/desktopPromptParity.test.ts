// The desktop app with its own keys uses the src/lib copies of the prompts, the server uses api/_lib. They must say the same.
import { describe, expect, it } from 'vitest';
import * as serverProfiles from '../api/_lib/useCaseProfiles';
import * as serverRoles from '../api/_lib/masterRolePrompts';
import * as serverPrompts from '../api/_lib/aiPrompts';
import * as serverContentRules from '../api/_lib/contentRules';
import * as serverQuestionPrompts from '../api/_lib/questionPrompts';
import * as serverDepth from '../api/_lib/depth';
import * as serverPromptVersion from '../api/_lib/promptVersion';
import * as serverSections from '../api/_lib/documentSections';
import * as serverChecks from '../api/_lib/promptChecks';
import * as serverRag from '../api/_lib/ragGrounding';
import * as serverVersions from '../api/_lib/versions';
import * as appProfiles from '../src/lib/useCaseProfiles';
import * as appRoles from '../src/lib/masterRolePrompts';
import * as appPrompts from '../src/lib/aiPrompts';
import * as appContentRules from '../src/lib/contentRules';
import * as appQuestionPrompts from '../src/lib/questionPrompts';
import * as appDepth from '../src/lib/depth';
import * as appPromptVersion from '../src/lib/promptVersion';
import * as appSections from '../src/lib/documentSections';
import * as appChecks from '../src/lib/promptChecks';
import * as appRag from '../src/lib/ragGrounding';
import * as appVersions from '../src/lib/versions';

const PROFILES = Object.values(serverProfiles.USE_CASE_PROFILES);
const IDEAS = ['how was your weekend', 'chess', 'a recipe for lemon cake', 'build me a react todo app', 'a logo for a cafe'];

describe('the desktop copy of the prompts matches the server', () => {
  it.each(PROFILES.map((p) => [p.id, p] as const))('%s', (id, server) => {
    const app = appProfiles.getUseCaseProfile(id);
    expect(app.questionPrompt).toBe(server.questionPrompt);
    for (const idea of IDEAS) {
      expect(appProfiles.fallbackQuestionsFor(idea, app), idea).toEqual(serverProfiles.fallbackQuestionsFor(idea, server));
    }
    expect(appRoles.getMasterRolePrompt(id)).toBe(serverRoles.getMasterRolePrompt(id));
    expect(appPrompts.buildSynthesisSystemPrompt(id)).toBe(serverPrompts.buildSynthesisSystemPrompt(id));
    expect(appPrompts.buildRefineSystemPrompt(id)).toBe(serverPrompts.buildRefineSystemPrompt(id));
  });

  it('matches shared content rules, question rules, and guardrails', () => {
    expect(appContentRules.NOT_ALLOWED_LIST).toBe(serverContentRules.NOT_ALLOWED_LIST);
    expect(appContentRules.NOT_ALLOWED_LIMITS).toBe(serverContentRules.NOT_ALLOWED_LIMITS);
    expect(appContentRules.NOT_ALLOWED_MESSAGE).toBe(serverContentRules.NOT_ALLOWED_MESSAGE);
    expect(appContentRules.SAFETY_ANSWER_RULE).toBe(serverContentRules.SAFETY_ANSWER_RULE);
    expect(appContentRules.REFINE_NO_CHANGE_RULE).toBe(serverContentRules.REFINE_NO_CHANGE_RULE);

    expect(appQuestionPrompts.QUESTION_OUTPUT_FORMAT).toBe(serverQuestionPrompts.QUESTION_OUTPUT_FORMAT);
    expect(appQuestionPrompts.FORCED_REQUEST_RULE).toBe(serverQuestionPrompts.FORCED_REQUEST_RULE);
    expect(appQuestionPrompts.ALWAYS_ASK_RULE).toBe(serverQuestionPrompts.ALWAYS_ASK_RULE);

    expect(appPrompts.BEDROCK_UNIVERSAL_GUARDRAILS).toBe(serverPrompts.BEDROCK_UNIVERSAL_GUARDRAILS);
    expect(appPrompts.FINAL_INTEGRITY_CHECK).toBe(serverPrompts.FINAL_INTEGRITY_CHECK);
    expect(appPrompts.REFINE_SECTION_RULE).toBe(serverPrompts.REFINE_SECTION_RULE);
    expect(appQuestionPrompts.UNDERSTANDING_RULE).toBe(serverQuestionPrompts.UNDERSTANDING_RULE);
    expect(appProfiles.AI_REFUSALS).toEqual(serverProfiles.AI_REFUSALS);
    expect(appProfiles.UNDERSTANDING_FIELDS).toEqual(serverProfiles.UNDERSTANDING_FIELDS);

    expect(appPromptVersion.PROMPT_VERSION).toBe(serverPromptVersion.PROMPT_VERSION);
    expect(appDepth.DEPTHS).toEqual(serverDepth.DEPTHS);
    expect(appDepth.DEPTH_WORDS).toEqual(serverDepth.DEPTH_WORDS);
    expect({
      ...appDepth.LEFT_OUT_WHEN_SHORT,
      freelancer_brief: appDepth.LEFT_OUT_WHEN_SHORT.freelance_brief,
    }).toMatchObject(serverDepth.LEFT_OUT_WHEN_SHORT);
    expect(appDepth.chooseDepth('chess', [], '', 'auto')).toBe(serverDepth.chooseDepth('chess', [], '', 'auto'));
    expect(appDepth.templateForDepth('coding_agent', 'short')).toBe(serverDepth.templateForDepth('coding_agent', 'short'));
    expect(appDepth.templateForDepth('coding_agent', 'standard')).toBe(serverDepth.templateForDepth('coding_agent', 'standard'));
    const appDocPrompt = appDepth.buildDocumentPrompt('coding_agent', 'short');
    const serverDocPrompt = serverDepth.buildDocumentPrompt('coding_agent', 'short');
    expect(appDocPrompt.split('Forbidden terms and anti-patterns')[0]).toBe(
      serverDocPrompt.split('Forbidden terms and anti-patterns')[0]
    );
    expect(appDocPrompt).toContain(serverPrompts.FINAL_INTEGRITY_CHECK);
    expect(appDocPrompt).toContain(serverContentRules.SAFETY_ANSWER_RULE);

    const sampleDoc = '# App\n\n## 1. Overview\nBuild chess.\n\n> **Assumptions:**\n> - PostgreSQL for accounts\n';
    expect(appSections.splitSections(sampleDoc)).toEqual(serverSections.splitSections(sampleDoc));
    expect(appSections.readAssumptions(sampleDoc)).toEqual(serverSections.readAssumptions(sampleDoc));
    const checkInput = { idea: 'chess', questions: [], answers: [], targetType: 'coding_agent' };
    expect(appChecks.checkDocument(sampleDoc, checkInput)).toEqual(serverChecks.checkDocument(sampleDoc, checkInput));

    expect(appVersions.VERSIONS).toEqual(serverVersions.VERSIONS);
    expect(appVersions.MIDJOURNEY_RAW).toBe(serverVersions.MIDJOURNEY_RAW);

    expect(Object.keys(appRag.CORE_VERIFIED_FACTS)).toEqual(Object.keys(serverRag.CORE_VERIFIED_FACTS));
    for (const key of Object.keys(serverRag.CORE_VERIFIED_FACTS)) {
      expect(appRag.CORE_VERIFIED_FACTS[key].domain).toBe(serverRag.CORE_VERIFIED_FACTS[key].domain);
      expect(appRag.CORE_VERIFIED_FACTS[key].facts).toEqual(serverRag.CORE_VERIFIED_FACTS[key].facts);
    }
    const factQueries = [
      'next.js react prisma drizzle zod vitest neon',
      'midjourney flux photography',
      'runway sora video',
      'how was your weekend',
    ];
    for (const p of PROFILES) {
      for (const q of factQueries) {
        expect(appRag.getGroundedFacts(q, p.id), `${p.id}: ${q}`).toEqual(serverRag.getGroundedFacts(q, p.id));
      }
    }

    expect(appContentRules.findLineMarker).toBeTypeOf('function');
    expect(appContentRules.findMarker).toBeTypeOf('function');
    expect(appContentRules.bringsMarker).toBeTypeOf('function');
    const markerCases: Array<[string, string]> = [
      ['BEDROCK_NEEDS_SUPPORT: please call someone', ''],
      ['BEDROCK_NOT_ALLOWED — I cannot help with this', ''],
      ['# T\n\nBEDROCK_NOT_ALLOWED - nope', ''],
      ['BEDROCK_NOT_ALLOWED is the name of a constant', ''],
      ['# T\n\nBEDROCK_NOT_ALLOWED', 'errors are named BEDROCK_NOT_ALLOWED'],
    ];
    for (const [answer, userText] of markerCases) {
      expect(appContentRules.findMarker(answer, userText)).toBe(serverContentRules.findMarker(answer, userText));
      expect(appContentRules.findLineMarker(answer, userText)).toBe(serverContentRules.findLineMarker(answer, userText));
    }
    expect(appContentRules.bringsMarker('## A\nBEDROCK_NOT_ALLOWED', '## A\nclean')).toBe(
      serverContentRules.bringsMarker('## A\nBEDROCK_NOT_ALLOWED', '## A\nclean')
    );
  });
});

describe('the page reads odd AI answers without freezing', () => {
  it.each([
    ['open brackets', '['.repeat(20_000)],
    ['square bracket pairs around broken text', '['.repeat(9_999) + 'x' + ']'.repeat(10_000)],
    ['curly bracket pairs around broken text', '{'.repeat(9_999) + 'x' + '}'.repeat(10_000)],
  ])('%s', (_name, answer) => {
    const started = Date.now();
    expect(() => appProfiles.parseQuestionReply(answer)).toThrow('no usable JSON');
    expect(Date.now() - started).toBeLessThan(200);
  });

  it('still reads a normal answer after a few broken bracket pairs', () => {
    const answer = '[note] {this} [that] {"intent":"not_a_request","clarity":"vague","questions":[]}';
    expect(appProfiles.parseQuestionReply(answer).intent).toBe('not_a_request');
  });
});
