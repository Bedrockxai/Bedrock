import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  generateQuestions,
  synthesizePromptWithMeta,
  refinePromptWithMeta,
  rateGeneration,
  RATING_REASONS,
} from '../api';
import { UnderstandingCard } from '../../components/generator/UnderstandingCard';
import { AssumptionsList } from '../../components/generator/AssumptionsList';
import { LengthPicker } from '../../components/generator/LengthPicker';
import { RatingBar } from '../../components/generator/RatingBar';
import { splitSections, readAssumptions, replaceSection } from '../documentSections';
import { checkDocument } from '../promptChecks';

const jsonRes = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });

function sseRes(events: Array<Record<string, unknown> | '[DONE]'>) {
  const payload = events
    .map((e) => (e === '[DONE]' ? 'data: [DONE]\n\n' : `data: ${JSON.stringify(e)}\n\n`))
    .join('');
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
}

function stubEnv(options: { desktop?: boolean; withKey?: boolean } = {}) {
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

describe('Part D prompt quality API contract', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => stubEnv({ desktop: false }));

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('passes valid understanding from v2 generateQuestions and omits invalid values', async () => {
    const fetchSpy = vi
      .fn()
      .mockResolvedValueOnce(
        jsonRes(200, {
          status: 'questions',
          clarity: 'vague',
          questions: [{ id: 'q1', questionText: 'Which style?', questionType: 'free_text' }],
          understanding: {
            goal: 'A booking app for a hair salon',
            audience: null,
            result: 'A prompt for a coding agent',
          },
        })
      )
      .mockResolvedValueOnce(
        jsonRes(200, {
          status: 'questions',
          clarity: 'vague',
          questions: [{ id: 'q1', questionText: 'Which style?', questionType: 'free_text' }],
          understanding: { goal: 'BEDROCK_NOT_ALLOWED', audience: 'not specified', result: '' },
        })
      );
    globalThis.fetch = fetchSpy as any;

    const ok = await generateQuestions({ ideaText: 'salon app', targetType: 'coding_agent' });
    expect(ok.status).toBe('questions');
    if (ok.status === 'questions') {
      expect(ok.understanding).toEqual({
        goal: 'A booking app for a hair salon',
        audience: null,
        result: 'A prompt for a coding agent',
      });
    }

    const stripped = await generateQuestions({ ideaText: 'salon app', targetType: 'coding_agent' });
    expect(stripped.status).toBe('questions');
    if (stripped.status === 'questions') {
      expect(stripped.understanding).toBeUndefined();
    }
  });

  it('works cleanly with old server synthesis answers missing the new fields', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      jsonRes(200, { promptText: '# Legacy Prompt\n\nPlain body.' })
    ) as any;

    const res = await synthesizePromptWithMeta({ ideaText: 'chess', targetType: 'coding_agent' }, [], []);
    expect(res.promptText).toBe('# Legacy Prompt\n\nPlain body.');
    expect(res.quality).toBeUndefined();
    expect(res.assumptions).toBeUndefined();
    expect(res.generationId).toBeUndefined();
    expect(res.truncated).toBeUndefined();
  });

  it('reads SSE phase checking, always uses done.promptText, and returns quality/assumptions/generationId/depth/truncated', async () => {
    const phases: string[] = [];
    const tokens: string[] = [];
    const fetchSpy = vi.fn().mockResolvedValue(
      sseRes([
        { token: '# Draft ' },
        { token: 'Title' },
        { phase: 'checking' },
        {
          done: true,
          promptText: '# Final Repaired Title\n\n## 1. Overview\nPostgreSQL used.',
          generationId: 'TRC-abc-123',
          promptVersion: '2026-12-a',
          depth: 'short',
          quality: { status: 'improved', issues: [] },
          assumptions: [{ id: 'a1', text: 'PostgreSQL for bookings.' }],
          truncated: true,
        },
        '[DONE]',
      ])
    );
    globalThis.fetch = fetchSpy as any;

    const res = await synthesizePromptWithMeta(
      { ideaText: 'salon booking', targetType: 'coding_agent' },
      [],
      [],
      {
        depth: 'short',
        understanding: { goal: 'Booking app', audience: 'Salons', result: 'Coding prompt' },
        onToken: (t) => tokens.push(t),
        onPhase: (p) => phases.push(p),
      }
    );

    const sentBody = JSON.parse(fetchSpy.mock.calls[0][1].body);
    expect(sentBody.depth).toBe('short');
    expect(sentBody.understanding).toEqual({ goal: 'Booking app', audience: 'Salons', result: 'Coding prompt' });
    expect(tokens.join('')).toBe('# Draft Title');
    expect(phases).toEqual(['checking']);
    expect(res.promptText).toBe('# Final Repaired Title\n\n## 1. Overview\nPostgreSQL used.');
    expect(res.generationId).toBe('TRC-abc-123');
    expect(res.promptVersion).toBe('2026-12-a');
    expect(res.depth).toBe('short');
    expect(res.quality).toEqual({ status: 'improved', issues: [] });
    expect(res.assumptions).toEqual([{ id: 'a1', text: 'PostgreSQL for bookings.' }]);
    expect(res.truncated).toBe(true);
  });

  it('sends section on refinePromptWithMeta and preserves changedSections', async () => {
    const fetchSpy = vi.fn().mockResolvedValue(
      jsonRes(200, {
        updatedMarkdown: '# Doc\n\n## 1. Goals\nUpdated goal.',
        summary: 'Updated goals.',
        changedSections: ['1. Goals'],
      })
    );
    globalThis.fetch = fetchSpy as any;

    const res = await refinePromptWithMeta('# Doc\n\n## 1. Goals\nOld.', 'Make clearer', [], {
      section: '## 1. Goals',
    });
    const sentBody = JSON.parse(fetchSpy.mock.calls[0][1].body);
    expect(sentBody.section).toBe('## 1. Goals');
    expect(res.changedSections).toEqual(['1. Goals']);
  });

  it('handles rateGeneration 200, 404, and 503 cleanly without free-text fields', async () => {
    const fetchSpy = vi
      .fn()
      .mockResolvedValueOnce(jsonRes(200, { ok: true }))
      .mockResolvedValueOnce(jsonRes(404, { error: 'Not found' }))
      .mockResolvedValueOnce(jsonRes(503, { error: 'Not ready', code: 'FEATURE_NOT_READY' }));
    globalThis.fetch = fetchSpy as any;

    expect(await rateGeneration('TRC-1', 'down', [RATING_REASONS[0], RATING_REASONS[2]])).toEqual({ ok: true });
    expect(await rateGeneration('TRC-2', 'up')).toEqual({ unavailable: true });
    expect(await rateGeneration('TRC-3', 'up')).toEqual({ unavailable: true });
    const sentBody = JSON.parse(fetchSpy.mock.calls[0][1].body);
    expect(sentBody).toEqual({
      generationId: 'TRC-1',
      rating: 'down',
      reasons: ['ignored_my_answer', 'too_long'],
    });
  });

  it('desktop BYOK asks confirmRepair before spending a second paid AI call when a fault is found', async () => {
    stubEnv({ desktop: true, withKey: true });
    let calls = 0;
    globalThis.fetch = vi.fn(async (url: string) => {
      if (String(url).includes('/api/ai/')) throw new Error('offline');
      calls++;
      return jsonRes(200, {
        candidates: [
          {
            content: {
              parts: [
                {
                  text: '# App\n\n## 1. Overview\nSimple todo app without naming database.',
                },
              ],
            },
          },
        ],
      });
    }) as any;

    const confirmSpy = vi.fn().mockResolvedValue(false);
    const res = await synthesizePromptWithMeta(
      { ideaText: 'todo app', targetType: 'coding_agent' },
      [{ questionId: 'q1', value: 'PostgreSQL' }],
      [{ id: 'q1', questionText: 'Database?', questionType: 'single_select', options: ['PostgreSQL', 'SQLite'] }],
      { confirmRepair: confirmSpy }
    );

    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(calls).toBe(1);
    expect(res.quality?.status).toBe('needs_attention');
  });
});

describe('Part D UI rendering, XSS safety, and long Hindi text', () => {
  it('escapes HTML/script inside assumptions as plain text and handles long Hindi strings', () => {
    const xssText = '<img src=x onerror=alert(1)> assumed default';
    const hindiText = 'यह एक बहुत लंबा हिंदी वाक्य है जो यह जांचता है कि क्या इंटरफ़ेस और सभी कार्ड बिना किसी त्रुटि या ओवरफ़्लो के ठीक से दिखाई देते हैं और सभी विवरण स्पष्ट रहते हैं।';

    const assumptionsHtml = renderToStaticMarkup(
      React.createElement(AssumptionsList, {
        assumptions: [
          { id: 'a1', text: xssText },
          { id: 'a2', text: hindiText },
        ],
        onChangeAssumption: () => {},
      })
    );
    expect(assumptionsHtml).not.toContain('<img src=x');
    expect(assumptionsHtml).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(assumptionsHtml).toContain(hindiText);
    expect(assumptionsHtml).toContain('Bedrock decided this for you');

    const emptyAssumptionsHtml = renderToStaticMarkup(
      React.createElement(AssumptionsList, {
        assumptions: [],
        onChangeAssumption: () => {},
      })
    );
    expect(emptyAssumptionsHtml).toBe('');

    const understandingHtml = renderToStaticMarkup(
      React.createElement(UnderstandingCard, {
        understanding: { goal: hindiText, audience: null, result: 'कोडिंग प्रॉम्प्ट' },
        onChange: () => {},
      })
    );
    expect(understandingHtml).toContain('Here is what I understood');
    expect(understandingHtml).toContain('Not sure yet');
    expect(understandingHtml).toContain(hindiText);

    const pickerHtml = renderToStaticMarkup(
      React.createElement(LengthPicker, { value: 'auto', onChange: () => {} })
    );
    expect(pickerHtml).toContain('Automatic');
    expect(pickerHtml).toContain('Short');
    expect(pickerHtml).toContain('Standard');
    expect(pickerHtml).toContain('Detailed');

    const ratingHtml = renderToStaticMarkup(
      React.createElement(RatingBar, { generationId: 'TRC-test-1' })
    );
    expect(ratingHtml).toContain('aria-label="Thumbs up"');
    expect(ratingHtml).toContain('aria-label="Thumbs down"');

    expect(
      renderToStaticMarkup(React.createElement(RatingBar, { generationId: undefined }))
    ).toBe('');
  });

  it('handles documentSections and promptChecks safely with Hindi and code blocks', () => {
    const doc = [
      '# ऐप',
      '',
      '## 1. उद्देश्य',
      '```md',
      '## Fake Heading Inside Code',
      '```',
      'यह एक सरल हिंदी ऐप है।',
      '',
      '## 2. Assumptions',
      '- मानक सेटिंग्स लागू हैं।',
    ].join('\n');

    const sections = splitSections(doc);
    expect(sections.map((s) => s.heading)).toEqual(['# ऐप', '## 1. उद्देश्य', '## 2. Assumptions']);
    expect(readAssumptions(doc)).toEqual([{ id: 'a1', text: 'मानक सेटिंग्स लागू हैं।' }]);
    const replaced = replaceSection(doc, '## 1. उद्देश्य', '## 1. उद्देश्य\nनया विवरण।');
    expect(replaced).toContain('नया विवरण।');
    expect(replaced).toContain('## 2. Assumptions');
    // Hindi free-text without strong signals stays unsure / does not raise false alarms
    const faults = checkDocument(doc, {
      idea: 'हिंदी ऐप',
      questions: [{ id: 'q1', questionText: 'किसके लिए है?' }],
      answers: [{ questionId: 'q1', value: 'स्थानीय दुकानदार और ग्राहक' }],
      targetType: 'coding_agent',
    });
    expect(faults.some((f) => f.check === 'answer_used')).toBe(false);
  });
});
