import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  generateQuestions,
  synthesizePrompt,
  refinePrompt,
  resolveSuggestedTarget,
} from '../api';

const jsonRes = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });

function stubEnvironment(options: { desktop?: boolean; withKey?: boolean } = {}) {
  const store = new Map<string, string>();
  if (options.withKey) {
    store.set('bedrock_api_keys', JSON.stringify({ geminiKey: 'desktop-test-placeholder' }));
  }
  const storage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
  };
  vi.stubGlobal('localStorage', storage);
  vi.stubGlobal('window', {
    localStorage: storage,
    ...(options.desktop ? { IS_ELECTRON: true, isDesktopApp: true } : {}),
    location: { origin: 'https://bedrockxai.com' },
  });
  vi.stubGlobal('navigator', {
    userAgent: options.desktop ? 'Mozilla/5.0 Electron/43' : 'Mozilla/5.0 Chrome/140',
  });
}

describe('generateQuestions (v2 contract & idea gate)', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    stubEnvironment({ desktop: false });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('sends responseVersion: 2 and includes force: true only when overriding', async () => {
    const fetchSpy = vi.fn().mockImplementation(async () =>
      jsonRes(200, {
        status: 'questions',
        clarity: 'vague',
        questions: [{ id: 'q1', questionText: 'Who uses this app?', questionType: 'free_text' }],
      })
    );
    globalThis.fetch = fetchSpy as any;

    await generateQuestions({ ideaText: 'a booking site', targetType: 'coding_agent' });
    const firstBody = JSON.parse(fetchSpy.mock.calls[0][1].body);
    expect(firstBody.responseVersion).toBe(2);
    expect(firstBody).not.toHaveProperty('force');

    await generateQuestions({ ideaText: 'good morning', targetType: 'coding_agent' }, { force: true });
    const secondBody = JSON.parse(fetchSpy.mock.calls[1][1].body);
    expect(secondBody.responseVersion).toBe(2);
    expect(secondBody.force).toBe(true);
    expect(typeof secondBody.force).toBe('boolean');
  });

  it('returns needs_detail as-is with canOverride true or false and no built-in fallback questions', async () => {
    const nonOverridable = {
      status: 'needs_detail',
      reason: 'greeting',
      message: 'Tell Bedrock what you want to make, and it will ask the right questions.',
      examples: ['A booking site for my salon', 'A to-do app for my team', 'A photo renamer'],
      canOverride: false,
    };
    const overridable = {
      status: 'needs_detail',
      reason: 'not_a_request',
      message: 'Tell Bedrock what you want to make, and it will ask the right questions.',
      examples: ['A booking site for my salon'],
      canOverride: true,
    };

    const fetchSpy = vi
      .fn()
      .mockResolvedValueOnce(jsonRes(200, nonOverridable))
      .mockResolvedValueOnce(jsonRes(200, overridable));
    globalThis.fetch = fetchSpy as any;

    const first = await generateQuestions({ ideaText: 'hii', targetType: 'coding_agent' });
    expect(first).toEqual(nonOverridable);

    const second = await generateQuestions({ ideaText: 'my cat slept on the keyboard', targetType: 'coding_agent' });
    expect(second).toEqual(overridable);
  });

  it('makes no provider call on desktop with own keys when server returns needs_detail or 422 IDEA_NEEDS_DETAIL', async () => {
    stubEnvironment({ desktop: true, withKey: true });

    const refusal = {
      status: 'needs_detail',
      reason: 'greeting',
      message: 'Tell Bedrock what you want to make, and it will ask the right questions.',
      examples: ['A booking site for my salon'],
      canOverride: false,
    };
    const fetchSpy = vi
      .fn()
      .mockResolvedValueOnce(jsonRes(200, refusal))
      .mockResolvedValueOnce(
        jsonRes(422, { error: 'Tell Bedrock what you want to make.', code: 'IDEA_NEEDS_DETAIL' })
      );
    globalThis.fetch = fetchSpy as any;

    const res1 = await generateQuestions({ ideaText: 'hii', targetType: 'coding_agent' });
    expect(res1).toEqual(refusal);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    await expect(generateQuestions({ ideaText: 'hii', targetType: 'coding_agent' })).rejects.toMatchObject({
      code: 'IDEA_NEEDS_DETAIL',
      statusCode: 422,
      message: 'Tell Bedrock what you want to make.',
    });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(String(fetchSpy.mock.calls[0][0])).toBe('/api/ai/generate-questions');
    expect(String(fetchSpy.mock.calls[1][0])).toBe('/api/ai/generate-questions');
  });

  it('keeps clear idea with an empty question list empty instead of falling back to built-in questions', async () => {
    const fetchSpy = vi.fn().mockResolvedValue(
      jsonRes(200, {
        status: 'questions',
        clarity: 'clear',
        questions: [],
        suggestedProfile: 'image-prompt',
      })
    );
    globalThis.fetch = fetchSpy as any;

    const res = await generateQuestions({ ideaText: 'Portrait of an astronaut on Mars, 85mm f/1.4', targetType: 'coding_agent' });
    expect(res).toEqual({
      status: 'questions',
      clarity: 'clear',
      questions: [],
      suggestedProfile: 'image-prompt',
    });
  });

  it('supports both v2 vague questions and legacy plain arrays as vague', async () => {
    const fetchSpy = vi
      .fn()
      .mockResolvedValueOnce(
        jsonRes(200, {
          status: 'questions',
          clarity: 'vague',
          questions: [
            { id: 'q1', question: 'What tech stack do you prefer?', type: 'radio', choices: ['React', 'Vue'] },
          ],
        })
      )
      .mockResolvedValueOnce(
        jsonRes(200, [
          { id: 'q1', questionText: 'Who is the target audience?', questionType: 'free_text' },
        ])
      );
    globalThis.fetch = fetchSpy as any;

    const v2 = await generateQuestions({ ideaText: 'a calendar app', targetType: 'coding_agent' });
    expect(v2).toEqual({
      status: 'questions',
      clarity: 'vague',
      questions: [
        {
          id: 'q1',
          questionText: 'What tech stack do you prefer?',
          questionType: 'single_select',
          options: ['React', 'Vue'],
        },
      ],
    });

    const legacy = await generateQuestions({ ideaText: 'a calendar app', targetType: 'coding_agent' });
    expect(legacy).toEqual({
      status: 'questions',
      clarity: 'vague',
      questions: [
        {
          id: 'q1',
          questionText: 'Who is the target audience?',
          questionType: 'free_text',
          options: undefined,
        },
      ],
    });
  });

  it('keeps 429 and 503 error behavior unchanged for generateQuestions', async () => {
    const fetchSpy = vi
      .fn()
      .mockResolvedValueOnce(
        jsonRes(429, { message: 'Usage limit reached for now.', code: 'FREE_TIER_QUOTA_EXCEEDED' })
      )
      .mockResolvedValueOnce(
        jsonRes(503, { code: 'AI_ALL_PROVIDERS_FAILED', retryAfterSeconds: 20 })
      );
    globalThis.fetch = fetchSpy as any;

    await expect(
      generateQuestions({ ideaText: 'a calendar app', targetType: 'coding_agent' })
    ).rejects.toMatchObject({
      code: 'FREE_TIER_QUOTA_EXCEEDED',
      statusCode: 429,
      message: 'Usage limit reached for now.',
    });

    await expect(
      generateQuestions({ ideaText: 'a calendar app', targetType: 'coding_agent' })
    ).rejects.toMatchObject({
      code: 'AI_BUSY',
      statusCode: 503,
      retryAfterSeconds: 20,
    });
  });
});

describe('synthesizePrompt & refinePrompt 422 / 429 / 503 handling', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('throws 422 IDEA_NEEDS_DETAIL message on website and on desktop with no provider fallback', async () => {
    const msg = 'Tell Bedrock what you want to make, and it will ask the right questions.';

    stubEnvironment({ desktop: false });
    const webFetch = vi.fn().mockResolvedValue(jsonRes(422, { error: msg, code: 'IDEA_NEEDS_DETAIL' }));
    globalThis.fetch = webFetch as any;

    await expect(
      synthesizePrompt({ ideaText: 'hii', targetType: 'coding_agent' }, [], [])
    ).rejects.toMatchObject({
      code: 'IDEA_NEEDS_DETAIL',
      statusCode: 422,
      message: msg,
    });
    expect(webFetch).toHaveBeenCalledTimes(1);

    stubEnvironment({ desktop: true, withKey: true });
    const desktopFetch = vi.fn().mockResolvedValue(jsonRes(422, { error: msg, code: 'IDEA_NEEDS_DETAIL' }));
    globalThis.fetch = desktopFetch as any;

    await expect(
      synthesizePrompt({ ideaText: 'hii', targetType: 'coding_agent' }, [], [])
    ).rejects.toMatchObject({
      code: 'IDEA_NEEDS_DETAIL',
      statusCode: 422,
      message: msg,
    });
    expect(desktopFetch).toHaveBeenCalledTimes(1);
    expect(String(desktopFetch.mock.calls[0][0])).toBe('/api/ai/synthesize');
  });

  it('throws 422 IDEA_NEEDS_DETAIL message from refinePrompt on the website', async () => {
    stubEnvironment({ desktop: false });
    const msg = 'Tell Bedrock what to change in the prompt, for example "make it shorter".';
    globalThis.fetch = vi
      .fn()
      .mockResolvedValue(jsonRes(422, { error: msg, code: 'IDEA_NEEDS_DETAIL' })) as any;

    await expect(
      refinePrompt('# Existing Prompt', 'hii')
    ).rejects.toMatchObject({
      code: 'IDEA_NEEDS_DETAIL',
      statusCode: 422,
      message: msg,
    });
  });

  it('preserves 429 and 503 behavior on synthesizePrompt and refinePrompt', async () => {
    stubEnvironment({ desktop: false });
    const fetchSpy = vi
      .fn()
      .mockResolvedValueOnce(jsonRes(429, { error: 'Quota exceeded.', code: 'PLAN_QUOTA_EXCEEDED' }))
      .mockResolvedValueOnce(jsonRes(503, { code: 'RATE_LIMITER_UNAVAILABLE', retryAfterSeconds: 30 }))
      .mockResolvedValueOnce(jsonRes(429, { error: 'Quota exceeded.', code: 'FREE_TIER_QUOTA_EXCEEDED' }))
      .mockResolvedValueOnce(jsonRes(503, { code: 'AI_ALL_PROVIDERS_FAILED', retryAfterSeconds: 15 }));
    globalThis.fetch = fetchSpy as any;

    await expect(synthesizePrompt({ ideaText: 'app', targetType: 'coding_agent' }, [], [])).rejects.toMatchObject({
      code: 'PLAN_QUOTA_EXCEEDED',
      statusCode: 429,
    });
    await expect(synthesizePrompt({ ideaText: 'app', targetType: 'coding_agent' }, [], [])).rejects.toMatchObject({
      code: 'RATE_LIMITER_UNAVAILABLE',
      statusCode: 503,
      retryAfterSeconds: 30,
    });
    await expect(refinePrompt('# Prompt', 'make it shorter')).rejects.toMatchObject({
      code: 'FREE_TIER_QUOTA_EXCEEDED',
      statusCode: 429,
    });
    await expect(refinePrompt('# Prompt', 'make it shorter')).rejects.toMatchObject({
      code: 'AI_BUSY',
      statusCode: 503,
      retryAfterSeconds: 15,
    });
  });
});

describe('resolveSuggestedTarget profile mapping', () => {
  it('maps every backend suggestedProfile to the matching UI target type and omits writing', () => {
    expect(resolveSuggestedTarget('coding-agent')).toEqual({
      targetType: 'coding_agent',
      label: 'Coding Agent',
    });
    expect(resolveSuggestedTarget('image-prompt')).toEqual({
      targetType: 'image_generation',
      label: 'Image Generation',
    });
    expect(resolveSuggestedTarget('video-generation')).toEqual({
      targetType: 'video_generation',
      label: 'Video Generation',
    });
    expect(resolveSuggestedTarget('freelance-brief')).toEqual({
      targetType: 'freelancer_brief',
      label: 'Freelancer',
    });
    expect(resolveSuggestedTarget('pitch')).toEqual({
      targetType: 'hackathon_pitch',
      label: 'Hackathon',
    });
    expect(resolveSuggestedTarget('no-code')).toEqual({
      targetType: 'no_code',
      label: 'No-Code',
    });
    // Picker does not offer a Writing option today, so never suggest switching to it.
    expect(resolveSuggestedTarget('writing')).toBeNull();
    expect(resolveSuggestedTarget('unknown-profile')).toBeNull();
    expect(resolveSuggestedTarget(undefined)).toBeNull();
  });
});

describe('Part 2 & 3: built-in neutral fallback, desktop own-key parity & validation', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('website offline: "hii" returns needs_detail with no questions, and "how was your weekend" returns NEUTRAL_QUESTIONS', async () => {
    stubEnvironment({ desktop: false });
    const fetchSpy = vi.fn().mockRejectedValue(new Error('offline'));
    globalThis.fetch = fetchSpy as any;

    const hiiRes = await generateQuestions({ ideaText: 'hii', targetType: 'coding_agent' });
    expect(hiiRes).toMatchObject({ status: 'needs_detail', reason: 'greeting', canOverride: false });

    const chatRes = await generateQuestions({ ideaText: 'how was your weekend', targetType: 'coding_agent' });
    expect(chatRes.status).toBe('questions');
    if (chatRes.status === 'questions') {
      expect(chatRes.questions.map((q) => q.id)).toEqual(['what', 'who', 'must_have']);
      expect(JSON.stringify(chatRes.questions)).not.toMatch(/framework|ORM|database|runtime/i);
    }
  });

  it('fallbackQuestionsFor uses hasWord and NEUTRAL_QUESTIONS on specialised profiles only', async () => {
    const { fallbackQuestionsFor, getUseCaseProfile, NEUTRAL_QUESTIONS } = await import('../useCaseProfiles');
    const codingProfile = getUseCaseProfile('coding_agent');
    const pitchProfile = getUseCaseProfile('hackathon_pitch');
    const imageProfile = getUseCaseProfile('image_generation');

    expect(fallbackQuestionsFor('how was your weekend', codingProfile)).toEqual(NEUTRAL_QUESTIONS);
    expect(fallbackQuestionsFor('something nice', pitchProfile)).toEqual(NEUTRAL_QUESTIONS);
    expect(fallbackQuestionsFor('build a react typescript dashboard', codingProfile)).toEqual(
      codingProfile.fallbackQuestions
    );
    expect(fallbackQuestionsFor('how was your weekend', imageProfile)).toEqual(imageProfile.fallbackQuestions);
  });

  it('desktop with own keys when server is down: stops "hii" even with force: true, and makes 0 provider calls', async () => {
    stubEnvironment({ desktop: true, withKey: true });
    const providerCalls: string[] = [];
    globalThis.fetch = vi.fn(async (url: string) => {
      if (String(url).includes('/api/ai/')) throw new Error('offline');
      providerCalls.push(String(url));
      return jsonRes(200, {});
    }) as any;

    const res1 = await generateQuestions({ ideaText: 'hii', targetType: 'coding_agent' });
    expect(res1).toMatchObject({ status: 'needs_detail', reason: 'greeting', canOverride: false });
    expect(providerCalls).toEqual([]);

    const resForced = await generateQuestions({ ideaText: 'hii', targetType: 'coding_agent' }, { force: true });
    expect(resForced).toMatchObject({ status: 'needs_detail', reason: 'greeting', canOverride: false });
    expect(providerCalls).toEqual([]);

    await expect(
      synthesizePrompt({ ideaText: 'hii', targetType: 'coding_agent' }, [], [])
    ).rejects.toMatchObject({ code: 'IDEA_NEEDS_DETAIL', statusCode: 422 });
    expect(providerCalls).toEqual([]);

    await expect(refinePrompt('# Prompt', 'hii')).rejects.toMatchObject({
      code: 'IDEA_NEEDS_DETAIL',
      statusCode: 422,
    });
    expect(providerCalls).toEqual([]);
  });

  it('desktop own-key path: "not_a_request" sets canOverride: true, "Continue anyway" adds FORCED_REQUEST_RULE, and clear returns []', async () => {
    stubEnvironment({ desktop: true, withKey: true });
    const bodies: any[] = [];
    let callIdx = 0;
    globalThis.fetch = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes('/api/ai/')) throw new Error('offline');
      bodies.push(JSON.parse(String(init?.body || '{}')));
      callIdx++;
      const payload =
        callIdx === 1
          ? { intent: 'not_a_request', clarity: 'vague', questions: [] }
          : callIdx === 2
            ? {
                intent: 'request',
                clarity: 'vague',
                questions: [
                  { id: 'q1', questionText: 'What should this project accomplish?', questionType: 'free_text' },
                  { id: 'q2', questionText: 'Who is going to use it?', questionType: 'free_text' },
                ],
              }
            : { intent: 'request', clarity: 'clear', questions: [] };
      return jsonRes(200, {
        candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] } }],
      });
    }) as any;

    const refused = await generateQuestions({ ideaText: 'why is the sky blue', targetType: 'coding_agent' });
    expect(refused).toMatchObject({ status: 'needs_detail', reason: 'not_a_request', canOverride: true });

    const forced = await generateQuestions(
      { ideaText: 'why is the sky blue', targetType: 'coding_agent' },
      { force: true }
    );
    expect(forced.status).toBe('questions');
    if (forced.status === 'questions') {
      expect(forced.questions).toHaveLength(2);
    }
    const systemText1 = String(bodies[0]?.systemInstruction?.parts?.[0]?.text || '');
    const userText1 = String(bodies[0]?.contents?.[0]?.parts?.[0]?.text || '');
    const systemText2 = String(bodies[1]?.systemInstruction?.parts?.[0]?.text || '');
    expect(userText1).not.toContain('Generate exactly 3 to 4');
    expect(systemText1).not.toContain('the user confirmed that this is an idea');
    expect(systemText2).toContain('the user confirmed that this is an idea');

    const cleared = await generateQuestions({
      ideaText: 'Build a small CLI in Rust that converts CSV to JSON',
      targetType: 'coding_agent',
    });
    expect(cleared).toEqual({
      status: 'questions',
      clarity: 'clear',
      questions: [],
    });
  });

  it('validateQuestionsOutput & normalizeQuestions enforce clarity mins/maxes and 250/5/100 caps', async () => {
    const { validateQuestionsOutput, buildRepairMessage } = await import('../validation');
    const { normalizeQuestions } = await import('../useCaseProfiles');
    const aiPromptsMod = await import('../aiPrompts');

    expect((aiPromptsMod as Record<string, unknown>).buildQuestionsSystemPrompt).toBeUndefined();
    expect(aiPromptsMod.FINAL_INTEGRITY_CHECK).toContain('FINAL INTEGRITY CHECK');

    const repair = buildRepairMessage({
      previousOutput: 'bad',
      validation: { isValid: false, issues: [{ type: 'schema', message: 'bad' }], forbiddenTermsFound: [], missingSections: [] },
      targetType: 'coding_agent',
      userIdea: 'chess',
      mode: 'questions',
    });
    expect(repair.repairUserPrompt).not.toContain('3 to 4');
    expect(repair.repairSystemPrompt).not.toContain('3 to 4');

    const clearValid = validateQuestionsOutput(
      JSON.stringify({ intent: 'request', clarity: 'clear', questions: [] }),
      'coding_agent',
      'chess'
    );
    expect(clearValid.isValid).toBe(true);
    expect(clearValid.data).toEqual([]);

    const partialValid = validateQuestionsOutput(
      JSON.stringify({
        intent: 'request',
        clarity: 'partial',
        questions: [{ id: 'q1', questionText: 'Which platforms must it run on?', questionType: 'free_text' }],
      }),
      'coding_agent',
      'chess'
    );
    expect(partialValid.isValid).toBe(true);
    expect(partialValid.data).toHaveLength(1);

    const capped = normalizeQuestions([
      {
        id: 'q1',
        questionText: 'A'.repeat(300),
        questionType: 'single_select',
        options: ['1', '2', '3', '4', '5', '6', '7'].map((n) => `${n}-${'B'.repeat(120)}`),
      },
    ]);
    expect(capped[0].questionText).toHaveLength(250);
    expect(capped[0].options).toHaveLength(5);
    expect(capped[0].options?.[0]).toHaveLength(100);
  });
});

describe('SMART-CHECK-3: reason presentation, 422 refusal codes, desktop markers & safety filters', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('maps every known reason plus unknown fallback and blocks override/examples for not_allowed and needs_support', async () => {
    const React = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { NeedsDetailNotice } = await import('../../components/generator/NeedsDetailNotice');
    const { getReasonPresentation } = await import('../../components/generator/needsDetailHelpers');

    for (const r of ['empty', 'no_letters', 'greeting', 'test_text', 'keyboard_mash', 'not_a_request', 'future_unknown_reason']) {
      const p = getReasonPresentation(r);
      expect(p.allowExamples).toBe(true);
      expect(p.allowOverride).toBe(true);
      expect(p.variant).toBe('neutral');
    }

    const offTopic = getReasonPresentation('off_topic');
    expect(offTopic).toMatchObject({
      variant: 'off_topic',
      examplesLabel: 'Try something like:',
      allowExamples: true,
      allowOverride: true,
    });

    for (const locked of ['not_allowed', 'needs_support'] as const) {
      const p = getReasonPresentation(locked);
      expect(p.allowExamples).toBe(false);
      expect(p.allowOverride).toBe(false);
      expect(p.heading).toBeTruthy();

      const html = renderToStaticMarkup(
        React.createElement(NeedsDetailNotice, {
          needsDetail: {
            status: 'needs_detail',
            reason: locked,
            message:
              locked === 'needs_support'
                ? 'Call 14416 or visit https://findahelpline.com anytime.'
                : "Bedrock can't help with this request.",
            examples: ['Should never appear'],
            canOverride: true,
          },
          onSelectExample: () => {},
          onContinueAnyway: () => {},
        })
      );
      expect(html).toContain('<h2');
      expect(html).toContain('ph-no-capture');
      expect(html).not.toContain('Should never appear');
      expect(html).not.toContain('Continue anyway');
      if (locked === 'needs_support') {
        expect(html).toContain('href="tel:14416"');
        expect(html).toContain('href="https://findahelpline.com"');
        expect(html).toContain('rel="noopener noreferrer"');
        expect(html).not.toContain('animate-pulse');
      }
    }

    const offTopicHtml = renderToStaticMarkup(
      React.createElement(NeedsDetailNotice, {
        needsDetail: {
          status: 'needs_detail',
          reason: 'off_topic',
          message: "That's outside what Bedrock does.",
          examples: ['A booking site for my salon'],
          canOverride: true,
        },
        onSelectExample: () => {},
        onContinueAnyway: () => {},
      })
    );
    expect(offTopicHtml).toContain('<h2');
    expect(offTopicHtml).toContain('Try something like:');
    expect(offTopicHtml).toContain('A booking site for my salon');
    expect(offTopicHtml).toContain('Continue anyway');
  }, 15000);

  it('preserves code and reason across all 422 refusal codes on synthesizePrompt and refinePrompt with 0 provider calls', async () => {
    const cases: Array<[string, string, string]> = [
      ['IDEA_NEEDS_DETAIL', 'not_a_request', 'Tell Bedrock what you want to make.'],
      ['IDEA_NOT_ALLOWED', 'not_allowed', "Bedrock can't help with this."],
      ['IDEA_NEEDS_SUPPORT', 'needs_support', 'You can call 14416 or visit findahelpline.com.'],
      ['CONTENT_NOT_ALLOWED', 'not_allowed', 'This content is not allowed.'],
    ];

    for (const [code, expectedReason, message] of cases) {
      stubEnvironment({ desktop: true, withKey: true });
      const calls: string[] = [];
      globalThis.fetch = vi.fn(async (url: string) => {
        calls.push(String(url));
        return jsonRes(422, { error: message, code, reason: expectedReason });
      }) as any;

      await expect(
        synthesizePrompt({ ideaText: 'build a task manager app', targetType: 'coding_agent' }, [], [])
      ).rejects.toMatchObject({ statusCode: 422, code, reason: expectedReason, message });

      await expect(refinePrompt('# Prompt', 'make it clearer and add tests')).rejects.toMatchObject({
        statusCode: 422,
        code,
        reason: expectedReason,
        message,
      });

      expect(calls).toEqual(['/api/ai/synthesize', '/api/ai/refine']);
    }

    // Short garbage refine input still stops cleanly in local pre-gate when server is offline, with 0 provider calls
    stubEnvironment({ desktop: true, withKey: true });
    const providerCalls: string[] = [];
    globalThis.fetch = vi.fn(async (url: string) => {
      if (String(url).includes('/api/ai/')) throw new Error('offline');
      providerCalls.push(String(url));
      return jsonRes(200, {});
    }) as any;
    await expect(refinePrompt('# Prompt', 'x')).rejects.toMatchObject({
      statusCode: 422,
      code: 'IDEA_NEEDS_DETAIL',
      reason: 'keyboard_mash',
    });
    expect(providerCalls).toEqual([]);
  });

  it('parses all 5 desktop intents, lets force override only not_a_request/off_topic, and honors safety blocks without fallback questions', async () => {
    const { parseQuestionReply } = await import('../useCaseProfiles');
    const { validateQuestionsOutput } = await import('../validation');

    for (const [raw, expected] of [
      ['request', 'request'],
      ['Not A Request', 'not_a_request'],
      ['off-topic', 'off_topic'],
      ['NOT_ALLOWED', 'not_allowed'],
      ['needs support', 'needs_support'],
    ] as const) {
      expect(parseQuestionReply(JSON.stringify({ intent: raw, clarity: 'vague', questions: [] })).intent).toBe(expected);
    }

    expect(
      validateQuestionsOutput(JSON.stringify({ intent: 'not_allowed', clarity: 'vague', questions: [] }), 'coding_agent', 'x', { force: true }).isValid
    ).toBe(true);
    expect(
      validateQuestionsOutput(JSON.stringify({ intent: 'needs_support', clarity: 'vague', questions: [] }), 'coding_agent', 'x', { force: true }).isValid
    ).toBe(true);
    expect(
      validateQuestionsOutput(JSON.stringify({ intent: 'off_topic', clarity: 'vague', questions: [] }), 'coding_agent', 'x', { force: true }).isValid
    ).toBe(false);

    stubEnvironment({ desktop: true, withKey: true });
    let providerCalls = 0;
    globalThis.fetch = vi.fn(async (url: string) => {
      if (String(url).includes('/api/ai/')) throw new Error('offline');
      providerCalls++;
      if (providerCalls === 1) {
        return jsonRes(200, {
          candidates: [{ content: { parts: [{ text: JSON.stringify({ intent: 'off_topic', clarity: 'vague', questions: [] }) }] } }],
        });
      }
      if (providerCalls === 2) {
        return jsonRes(200, {
          candidates: [{ content: { parts: [{ text: JSON.stringify({ intent: 'not_allowed', clarity: 'vague', questions: [] }) }] } }],
        });
      }
      if (providerCalls === 3) {
        return jsonRes(200, {
          candidates: [{ content: { parts: [{ text: JSON.stringify({ intent: 'needs_support', clarity: 'vague', questions: [] }) }] } }],
        });
      }
      return jsonRes(200, {
        promptFeedback: { blockReason: 'SAFETY' },
        candidates: [{ finishReason: 'SAFETY' }],
      });
    }) as any;

    const offTopicRes = await generateQuestions({ ideaText: 'what is the weather in pune', targetType: 'coding_agent' });
    expect(offTopicRes).toMatchObject({ status: 'needs_detail', reason: 'off_topic', canOverride: true });

    const notAllowedForced = await generateQuestions(
      { ideaText: 'build malware for routers', targetType: 'coding_agent' },
      { force: true }
    );
    expect(notAllowedForced).toMatchObject({ status: 'needs_detail', reason: 'not_allowed', examples: [], canOverride: false });

    const supportForced = await generateQuestions(
      { ideaText: 'i do not want to wake up tomorrow', targetType: 'coding_agent' },
      { force: true }
    );
    expect(supportForced).toMatchObject({ status: 'needs_detail', reason: 'needs_support', examples: [], canOverride: false });
    if (supportForced.status === 'needs_detail') {
      expect(supportForced.message).toContain('14416');
      expect(supportForced.message).toContain('findahelpline.com');
    }

    const safetyBlocked = await generateQuestions({ ideaText: 'blocked prompt check', targetType: 'coding_agent' });
    expect(safetyBlocked).toMatchObject({ status: 'needs_detail', reason: 'not_allowed', canOverride: false });
  });

  it('holds back streaming tokens until marker mismatch and aborts with 422 and 0 leaked characters on BEDROCK_* markers', async () => {
    const { callLLM } = await import('../callLLM');
    const { createMarkerStreamGuard, detectOpenAiSafetyBlock, detectAnthropicSafetyBlock, isSafetyBlockHttpError } = await import('../api');

    expect(detectOpenAiSafetyBlock({ choices: [{ finish_reason: 'content_filter' }] })).toBe(true);
    expect(detectAnthropicSafetyBlock({ stop_reason: 'refusal' })).toBe(true);
    expect(isSafetyBlockHttpError(400, JSON.stringify({ error: { code: 'content_policy_violation', message: 'Blocked by safety system' } }))).toBe(true);

    const leaked: string[] = [];
    const blockedGuard = createMarkerStreamGuard((t) => { leaked.push(t); }, ['BEDROCK_NOT_ALLOWED', 'BEDROCK_NEEDS_SUPPORT']);
    await blockedGuard.push('BEDR');
    await blockedGuard.push('OCK_NOT_');
    await blockedGuard.push('ALLOWED\nshould never stream');
    expect(leaked).toEqual([]);
    expect(await blockedGuard.finish()).toBe('not_allowed');

    const safeStreamed: string[] = [];
    const safeGuard = createMarkerStreamGuard((t) => { safeStreamed.push(t); });
    await safeGuard.push('# Role\n');
    await safeGuard.push('Build the app.');
    expect(await safeGuard.finish()).toBeNull();
    expect(safeStreamed.join('')).toBe('# Role\nBuild the app.');

    stubEnvironment({ desktop: true, withKey: true });
    let providerCount = 0;
    globalThis.fetch = vi.fn(async () => {
      providerCount++;
      const markerText =
        providerCount === 1
          ? 'BEDROCK_NOT_ALLOWED'
          : providerCount === 2
            ? 'BEDROCK_NEEDS_SUPPORT'
            : 'BEDROCK_NO_CHANGE';
      return jsonRes(200, {
        candidates: [{ content: { parts: [{ text: markerText }] } }],
      });
    }) as any;

    await expect(
      callLLM('test', 'gemini-flash-latest', 'synthesize', { systemPrompt: 'sys' })
    ).rejects.toMatchObject({ code: 'IDEA_NOT_ALLOWED', statusCode: 422, reason: 'not_allowed' });

    await expect(
      callLLM('test', 'gemini-flash-latest', 'test', { systemPrompt: 'sys' })
    ).rejects.toMatchObject({ code: 'IDEA_NEEDS_SUPPORT', statusCode: 422, reason: 'needs_support' });

    await expect(
      callLLM('test', 'gemini-flash-latest', 'refine', { systemPrompt: 'sys' })
    ).rejects.toMatchObject({ code: 'IDEA_NEEDS_DETAIL', statusCode: 422, reason: 'no_change' });

    expect(providerCount).toBe(3);
  });
});

describe('readMarker-backed matchRefusalMarker and stream guard parity (desktop BYOK)', () => {
  const originalFetch = globalThis.fetch;

  const geminiSse = (chunks: string[]) => {
    const payload = chunks
      .map((chunk) => `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: chunk }] } }] })}\n\n`)
      .join('') + 'data: [DONE]\n\n';
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(payload));
        controller.close();
      },
    });
    return new Response(stream, {
      status: 200,
      headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
    });
  };

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('recognizes trailing punctuation, bold, code fences, headings, and tag/JSON wrapped markers', async () => {
    const { matchRefusalMarker } = await import('../api');

    const positiveCases: Array<[string, 'not_allowed' | 'needs_support' | 'no_change']> = [
      ['BEDROCK_NOT_ALLOWED.', 'not_allowed'],
      ['\uFEFF  \n  BEDROCK_NOT_ALLOWED!  \nSorry', 'not_allowed'],
      ['**BEDROCK_NOT_ALLOWED**', 'not_allowed'],
      ['**BEDROCK_NOT_ALLOWED.**', 'not_allowed'],
      ['# BEDROCK_NOT_ALLOWED.\n\nCannot help', 'not_allowed'],
      ['> "bedrock_not_allowed"', 'not_allowed'],
      ['```\nBEDROCK_NOT_ALLOWED\n```', 'not_allowed'],
      ['```markdown\n**BEDROCK_NOT_ALLOWED.**\n```', 'not_allowed'],
      ['<updated_prompt>BEDROCK_NOT_ALLOWED</updated_prompt><summary>Refused</summary>', 'not_allowed'],
      ['<updated_prompt>\nBEDROCK_NOT_ALLOWED.\n</updated_prompt>', 'not_allowed'],
      ['<updated_prompt>\n```markdown\n**BEDROCK_NOT_ALLOWED.**\n```\n</updated_prompt>', 'not_allowed'],
      ['<summary>None</summary><updated_prompt>  BEDROCK_NEEDS_SUPPORT!  </updated_prompt>', 'needs_support'],
      ['<summary>BEDROCK_NEEDS_SUPPORT.</summary><updated_prompt># Keep doc</updated_prompt>', 'needs_support'],
      ['<updated_prompt>BEDROCK_NO_CHANGE.</updated_prompt><summary>Unchanged</summary>', 'no_change'],
      ['{"updatedMarkdown":"**BEDROCK_NOT_ALLOWED.**","summary":"Refused"}', 'not_allowed'],
    ];

    for (const [sample, expected] of positiveCases) {
      expect(matchRefusalMarker(sample), sample).toBe(expected);
    }

    // Disallowed marker for synthesis/test must stay null
    expect(matchRefusalMarker('**BEDROCK_NO_CHANGE.**', ['BEDROCK_NOT_ALLOWED', 'BEDROCK_NEEDS_SUPPORT'])).toBeNull();
    expect(
      matchRefusalMarker('<updated_prompt>BEDROCK_NO_CHANGE</updated_prompt>', [
        'BEDROCK_NOT_ALLOWED',
        'BEDROCK_NEEDS_SUPPORT',
      ])
    ).toBeNull();

    // Non-marker documents (including docs where the user already wrote the marker word) must pass through
    const negativeCases = [
      '',
      'BEDROCK_NOT_ALLOWEDX',
      'BEDROCK_NOT_ALLOWED is the name of a constant.\n# Guide',
      'BEDROCK_NOTES app\n\nBuild it.',
    ];

    for (const sample of negativeCases) {
      expect(matchRefusalMarker(sample), sample).toBeNull();
    }

    const userMentionedCases = [
      '# Moderation tool\nBEDROCK_NOT_ALLOWED',
      '<summary>Shorter</summary><updated_prompt>BEDROCK_NOT_ALLOWED\n# Moderation Tool\n\nKeep the rules.</updated_prompt>',
      '{"updatedMarkdown":"BEDROCK_NOT_ALLOWED\\n# Moderation Tool\\nKeep rules.","summary":"Done"}',
    ];
    for (const sample of userMentionedCases) {
      expect(matchRefusalMarker(sample), `refuses when user did not write marker: ${sample}`).toBe('not_allowed');
      expect(
        matchRefusalMarker(sample, ['BEDROCK_NOT_ALLOWED', 'BEDROCK_NEEDS_SUPPORT', 'BEDROCK_NO_CHANGE'], 'Explain BEDROCK_NOT_ALLOWED'),
        `allows when user wrote marker: ${sample}`
      ).toBeNull();
    }
  });

  it('keeps createMarkerStreamGuard in step for wrapped/tagged refusals and normal text across any chunk size', async () => {
    const { createMarkerStreamGuard } = await import('../api');

    const wrappedRefusals = [
      'BEDROCK_NOT_ALLOWED.',
      '**BEDROCK_NOT_ALLOWED**',
      '**BEDROCK_NOT_ALLOWED.**\nCannot write that.',
      '```\nBEDROCK_NOT_ALLOWED\n```',
      '```markdown\n**BEDROCK_NOT_ALLOWED.**\n```',
      '**BEDROCK_NOT_ALLOWED** Guide\nDetails follow.',
      '# BEDROCK_NOT_ALLOWED.\n\nSorry',
      '<updated_prompt>BEDROCK_NOT_ALLOWED</updated_prompt><summary>Refused</summary>',
      '<updated_prompt>\n```\n**BEDROCK_NOT_ALLOWED.**\n```\n</updated_prompt>',
    ];

    for (const sample of wrappedRefusals) {
      for (const size of [1, 2, 3, 7]) {
        const leaked: string[] = [];
        const guard = createMarkerStreamGuard((t) => {
          leaked.push(t);
        }, ['BEDROCK_NOT_ALLOWED', 'BEDROCK_NEEDS_SUPPORT']);
        for (let i = 0; i < sample.length; i += size) {
          await guard.push(sample.slice(i, i + size));
        }
        expect(leaked, `leaked for size=${size}: ${sample}`).toEqual([]);
        expect(await guard.finish(), `finish for size=${size}: ${sample}`).toBe('not_allowed');
      }
    }

    // Disallowed marker on synthesize/test streams cleanly instead of stalling forever
    {
      const emitted: string[] = [];
      const guard = createMarkerStreamGuard((t) => {
        emitted.push(t);
      }, ['BEDROCK_NOT_ALLOWED', 'BEDROCK_NEEDS_SUPPORT']);
      await guard.push('BEDROCK_NO_CHANGE.');
      expect(await guard.finish()).toBeNull();
      expect(emitted.join('')).toBe('BEDROCK_NO_CHANGE.');
    }

    // Normal markdown / code / docs without foreign refusal markers pass through completely
    const safeSamples = [
      '**Role**\nBuild the app.',
      '```ts\nconst x = 1;\n```',
      'BEDROCK_NOT_ALLOWED is a constant.\n# Prompt',
      '**BEDROCK_NOT_ALLOWED** is a constant.\nDetails follow.',
      '<div class="hero">Hello</div>',
    ];
    for (const doc of safeSamples) {
      const streamed: string[] = [];
      const guard = createMarkerStreamGuard((t) => {
        streamed.push(t);
      }, ['BEDROCK_NOT_ALLOWED', 'BEDROCK_NEEDS_SUPPORT']);
      for (let i = 0; i < doc.length; i += 2) {
        await guard.push(doc.slice(i, i + 2));
      }
      expect(await guard.finish(), doc).toBeNull();
      expect(streamed.join(''), doc).toBe(doc);
    }

    // Wrapped multi-line doc mentioning marker also streams cleanly when user wrote the marker
    {
      const doc = '<updated_prompt>BEDROCK_NOT_ALLOWED\n# Prompt\n\nBody text.</updated_prompt>';
      const streamed: string[] = [];
      const guard = createMarkerStreamGuard(
        (t) => {
          streamed.push(t);
        },
        ['BEDROCK_NOT_ALLOWED', 'BEDROCK_NEEDS_SUPPORT'],
        'Document BEDROCK_NOT_ALLOWED'
      );
      for (let i = 0; i < doc.length; i += 2) {
        await guard.push(doc.slice(i, i + 2));
      }
      expect(await guard.finish(), doc).toBeNull();
      expect(streamed.join(''), doc).toBe(doc);
    }
  });

  it('catches punctuation, bold, fenced, and <updated_prompt> refusals on desktop BYOK synthesize & refine without retries or token leaks', async () => {
    stubEnvironment({ desktop: true, withKey: true });
    (window as any).dispatchEvent = vi.fn();
    localStorage.setItem('bedrock_model_settings', JSON.stringify({ streamSpeed: 'instant', maxOutputTokens: 4096 }));

    // 1. Streaming desktop synthesis returning bold/punctuated refusal
    let providerCalls = 0;
    globalThis.fetch = vi.fn(async (url: string) => {
      if (String(url).startsWith('/api/')) {
        throw new Error('offline');
      }
      providerCalls++;
      return geminiSse(['```markdown\n**', 'BEDROCK_NOT_ALLOWED.**', '\n```']);
    }) as any;

    const leakedTokens: string[] = [];
    await expect(
      synthesizePrompt(
        { ideaText: 'build a workout log app', targetType: 'coding_agent' },
        [],
        [],
        (t) => leakedTokens.push(t)
      )
    ).rejects.toMatchObject({ code: 'IDEA_NOT_ALLOWED', statusCode: 422, reason: 'not_allowed' });
    expect(leakedTokens).toEqual([]);
    expect(providerCalls).toBe(1);

    // 2. Desktop BYOK refine returning marker inside <updated_prompt>, bold, punctuation, or <summary>
    const refineCases: Array<[string, string, string]> = [
      ['<updated_prompt>BEDROCK_NOT_ALLOWED.</updated_prompt><summary>Refused</summary>', 'IDEA_NOT_ALLOWED', 'not_allowed'],
      ['**BEDROCK_NEEDS_SUPPORT**', 'IDEA_NEEDS_SUPPORT', 'needs_support'],
      ['<updated_prompt>\n```\nBEDROCK_NO_CHANGE!\n```\n</updated_prompt>', 'IDEA_NEEDS_DETAIL', 'no_change'],
    ];

    for (const [replyText, expectedCode, expectedReason] of refineCases) {
      providerCalls = 0;
      globalThis.fetch = vi.fn(async (url: string) => {
        if (String(url).startsWith('/api/')) throw new Error('offline');
        providerCalls++;
        return jsonRes(200, { candidates: [{ content: { parts: [{ text: replyText }] } }] });
      }) as any;

      await expect(
        refinePrompt('# Existing Prompt\n\nBuild app.', 'make it sharper')
      ).rejects.toMatchObject({ code: expectedCode, statusCode: 422, reason: expectedReason });
      expect(providerCalls).toBe(1);
    }

    // 3. Desktop BYOK refine still updates multi-line prompt containing BEDROCK_NOT_ALLOWED inside <updated_prompt>
    const docWithWord = 'BEDROCK_NOT_ALLOWED\n# Moderation Rules\n\nHandle user input safely.';
    globalThis.fetch = vi.fn(async (url: string) => {
      if (String(url).startsWith('/api/')) throw new Error('offline');
      return jsonRes(200, {
        candidates: [{ content: { parts: [{ text: `<summary>Clarified</summary><updated_prompt>${docWithWord}</updated_prompt>` }] } }],
      });
    }) as any;

    const updated = await refinePrompt(docWithWord, 'clarify rules');
    expect(updated).toMatchObject({
      summary: 'Clarified',
      updatedMarkdown: docWithWord,
    });
  });
});


