import { describe, expect, it } from 'vitest';
import { buildExport, EXPORT_TARGETS, modelsFor, titleOf } from '../../src/lib/exports';

const NASTY = '../../evil <script>alert(1)</script>\nSECOND: "line"';

describe('the exported file', () => {
  it('has a name from the fixed list, whatever the person wrote', () => {
    const names = EXPORT_TARGETS.map((t) => buildExport(t, '# Prompt', NASTY).name);
    expect(names).toEqual([
      '.cursorrules',
      'CLAUDE.md',
      '.windsurfrules',
      'copilot-instructions.md',
      'route.ts',
      'openai_agent.py',
      'openai-agent.ts',
      'claude_agent.py',
      'claude-agent.ts',
      'gemini_agent.py',
      'gemini-agent.ts',
      'langchain_chain.py',
      'curl-request.sh',
      'payload.json',
      'system-prompt.md',
    ]);
  });

  it.each(EXPORT_TARGETS)('$name: holds the prompt, and the idea only as one plain line', (target) => {
    const { text, mime } = buildExport(target, 'Water the plants.', NASTY);
    expect(text).toContain('Water the plants.');
    expect(text).not.toContain('<script>');
    expect(text).not.toContain('SECOND');
    expect(mime).toMatch(/^(text|application)\/[\w-]+$/);
  });

  it('is correct JSON where it says so', () => {
    const json = EXPORT_TARGETS.find((t) => t.id === 'json')!;
    expect(JSON.stringify(JSON.parse(buildExport(json, 'a "quoted" line\nand another', 'plants').text))).toContain('a \\"quoted\\" line\\nand another');
  });
});

describe('the title', () => {
  it.each([
    ['a plant app', 'a plant app'],
    ['  first line \n second line', 'first line'],
    ['# *bold* `code` [link](x): "yes" — no', 'bold code link (x) yes no'],
    ['Pflanzen gießen, jeden Tag', 'Pflanzen gießen, jeden Tag'],
    ['हर दिन पौधों को पानी', 'हर दिन पौधों को पानी'],
    ['', 'Bedrock'],
    ['***', 'Bedrock'],
  ])('%j becomes %j', (idea, title) => expect(titleOf(idea)).toBe(title));

  it('ends at a word', () => {
    const title = titleOf('an app that tells me which plant needs water today and which one can wait until the weekend');
    expect(title.length).toBeLessThanOrEqual(60);
    expect(title).toBe('an app that tells me which plant needs water today and which');
    expect(titleOf('x'.repeat(200))).toHaveLength(60);
  });
});

describe('the models to choose from', () => {
  it('fit the file', () => {
    expect(modelsFor('claudemd')).toEqual([]);
    expect(modelsFor('markdown')).toEqual([]);
    expect(modelsFor('anthropic-py').map((m) => m.provider)).toEqual(['Anthropic']);
    expect(modelsFor('openai-ts').map((m) => m.id)).toEqual(['gpt-4o']);
    expect(modelsFor('curl').length).toBeGreaterThan(5);
  });

  it('are named in the file', () => {
    const python = EXPORT_TARGETS.find((t) => t.id === 'gemini-py')!;
    const [model] = modelsFor('gemini-py');
    expect(buildExport(python, 'x', 'y', model!.id).text).toContain(model!.id);
  });
});
