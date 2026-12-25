import type { Client } from './client';
import { ApiError, RefusedError } from './errors';
import { LIMITS, QuestionsReply, toQuestion, type Mode, type Question } from './schemas';

/** `force`: the person said that this is an idea after all. */
export async function askQuestions(client: Client, input: { idea: string; mode: Mode; force: boolean }, signal: AbortSignal): Promise<Question[]> {
  const idea = input.idea.trim();
  if (!idea) throw new ApiError('EMPTY');
  if (idea.length > LIMITS.idea) throw new ApiError('TOO_LONG', { count: idea.length, limit: LIMITS.idea });
  const reply = await client.json(
    'POST',
    '/api/ai/generate-questions',
    // Version 2 is the one that may ask fewer questions, or none when the idea says everything
    { ideaText: idea, targetType: input.mode, responseVersion: 2, force: input.force },
    QuestionsReply,
    // The server goes to another AI provider when one is silent for 20 seconds, and gives up by itself after 50
    { signal, timeoutMs: 60_000, repeat: true },
  );
  if (reply.status === 'needs_detail') throw new RefusedError({ reason: reply.reason, examples: reply.examples.slice(0, 3), canOverride: reply.canOverride });
  const seen = new Set<string>();
  return reply.questions.map(toQuestion).filter((q) => !seen.has(q.id) && seen.add(q.id));
}
