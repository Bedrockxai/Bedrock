import type { Client } from './client';
import { ApiError } from './errors';
import { LIMITS, RefineReply, type Mode } from './schemas';

/** Changes a prompt. The old one stays valid until the whole new one has arrived. */
export async function changePrompt(
  client: Client,
  input: { prompt: string; instruction: string; mode: Mode },
  signal: AbortSignal,
): Promise<{ prompt: string; summary: string }> {
  const instruction = input.instruction.trim();
  if (!instruction) throw new ApiError('EMPTY');
  for (const [text, limit] of [[instruction, LIMITS.instruction], [input.prompt.trim(), LIMITS.prompt]] as const) {
    if (text.length > limit) throw new ApiError('TOO_LONG', { count: text.length, limit });
  }
  const reply = await client.json('POST', '/api/ai/refine', { currentPrompt: input.prompt, instruction, targetType: input.mode }, RefineReply, { signal, timeoutMs: 60_000 });
  return { prompt: reply.updatedMarkdown.trim(), summary: reply.summary.trim() };
}
