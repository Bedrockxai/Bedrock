import { EXPORT_MODELS, EXPORT_TARGETS, extractPromptVariables, type ExportTarget } from '../vendor/exportGenerators';

export { EXPORT_TARGETS, extractPromptVariables, type ExportTarget };

/** Which provider's model names make sense in each kind of file. */
const PROVIDERS: Record<string, string> = {
  'openai-py': 'OpenAI',
  'openai-ts': 'OpenAI',
  'anthropic-py': 'Anthropic',
  'anthropic-ts': 'Anthropic',
  'gemini-py': 'Google',
  'gemini-ts': 'Google',
};
const MODEL_FREE = new Set(['cursorrules', 'claudemd', 'windsurf', 'copilot', 'markdown']);

/** The same rules as in the Android app. Empty: this file names no model. */
export function modelsFor(targetId: string): typeof EXPORT_MODELS {
  if (MODEL_FREE.has(targetId)) return [];
  const provider = PROVIDERS[targetId];
  // Names like `openai/…` are not accepted by the providers themselves
  return provider ? EXPORT_MODELS.filter((m) => m.provider === provider && !m.id.includes('/')) : EXPORT_MODELS;
}

const MIME: Record<ExportTarget['language'], string> = { markdown: 'text/markdown', typescript: 'text/plain', python: 'text/x-python', json: 'application/json', bash: 'text/x-sh' };

/** The start of the idea as one plain line. Signs that mean something in Markdown or YAML are left out. */
export function titleOf(idea: string): string {
  const line = idea.trim().split('\n', 1)[0] ?? '';
  const words = line.replace(/[^\p{L}\p{N}\p{M}\s.,()'’/+-]/gu, ' ').replace(/\s+/g, ' ').trim();
  if (words.length <= 60) return words || 'Bedrock';
  return words.slice(0, 61).replace(/\s+\S*$/, '').slice(0, 60);
}

/** The preview, the clipboard and the file hold the same text. The name comes from the list, never from the person. */
export function buildExport(target: ExportTarget, prompt: string, idea: string, model?: string) {
  return { name: target.filename, mime: MIME[target.language], text: target.generate(prompt, titleOf(idea), model) };
}
