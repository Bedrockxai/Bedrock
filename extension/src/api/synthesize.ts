import { readJson, type Client } from './client';
import { ApiError, RefusedError, errorFrom } from './errors';
import { LIMITS, WriteEvent, type Answers, type Mode, type Question } from './schemas';
import { readSse } from './sse';

/** Longer than any real prompt. What comes after it is not kept. */
export const MAX_PROMPT = 200_000;

export interface WriteInput {
  idea: string;
  mode: Mode;
  questions: Question[];
  answers: Answers;
}
export interface WriteProgress {
  /** Everything that has arrived so far. */
  onText(text: string): void;
  /** The text is there and is being checked. Nothing arrives for a while, and that is normal. */
  onChecking(): void;
}
export interface Written {
  text: string;
  /** The end is missing. */
  cutOff: boolean;
}

/**
 * Writes the prompt. It is never sent a second time by itself. When something goes wrong after the first words, the
 * error carries them. Only a refusal does not: that text must not be shown any more.
 */
export async function writePrompt(client: Client, input: WriteInput, progress: WriteProgress, signal: AbortSignal): Promise<Written> {
  for (const value of Object.values(input.answers)) {
    const count = (Array.isArray(value) ? value.join(', ') : value).length;
    if (count > LIMITS.answer) throw new ApiError('TOO_LONG', { count, limit: LIMITS.answer });
  }
  const stream = await client.stream(
    '/api/ai/synthesize',
    {
      idea: { rawText: input.idea.trim(), targetType: input.mode },
      questions: input.questions.map((q) => ({ id: q.id, questionText: q.text })),
      // A skipped question has no answer here. The server then decides it and says so in the prompt
      answers: input.questions.flatMap((q) => {
        const value = input.answers[q.id];
        return value === undefined ? [] : [{ questionId: q.id, value }];
      }),
      stream: true,
    },
    { signal, timeoutMs: 70_000 },
  );

  let text = '';
  try {
    for await (const { data } of readSse(stream.body, stream.signal)) {
      if (data === '[DONE]') break;
      const event = WriteEvent.safeParse(readJson(data));
      if (!event.success) throw new ApiError('BAD_RESPONSE');
      const { token, phase, done, promptText, truncated, error } = event.data;
      if (error !== undefined && !done) throw errorFrom(500, readJson(data));
      if (token) {
        text += token;
        if (text.length > MAX_PROMPT) throw new ApiError('CUT_OFF', { partial: text.slice(0, MAX_PROMPT) });
        progress.onText(text);
      }
      if (phase === 'checking') progress.onChecking();
      if (done) {
        // The finished text replaces everything: the server cleans it up at the end
        const whole = promptText?.trim() || text;
        if (!whole) throw new ApiError('BAD_RESPONSE');
        return { text: whole.slice(0, MAX_PROMPT), cutOff: truncated === true || whole.length > MAX_PROMPT };
      }
    }
  } catch (error) {
    if (error instanceof RefusedError) throw error;
    const explained = stream.explain(error);
    throw explained instanceof ApiError && explained.details.partial === undefined && text ? explained.after(text) : explained;
  }
  // The line closed without the event that says it is finished
  throw new ApiError('CUT_OFF', text ? { partial: text } : {});
}
