import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readSse, type SseEvent } from '../../src/api/sse';
import { bodyOf, cut } from './streams';

const never = new AbortController().signal;
async function all(body: ReadableStream<Uint8Array>, signal = never): Promise<SseEvent[]> {
  const events: SseEvent[] = [];
  for await (const event of readSse(body, signal)) events.push(event);
  return events;
}
const data = (events: SseEvent[]) => events.map((e) => e.data);

describe('readSse', () => {
  it('reads the recorded answer of the real server, however it is cut', async () => {
    const recorded = readFileSync('tests/fixtures/api/prompt.sse', 'utf8');
    const whole = await all(bodyOf([recorded]));
    expect(whole).toHaveLength(3097);
    expect(whole.at(-1)?.data).toBe('[DONE]');
    for (const size of [7, 1000]) expect(await all(bodyOf(cut(recorded, size)))).toEqual(whole);
  });

  it('reads one byte at a time, with letters of several bytes', async () => {
    const text = 'data: नमस्ते 🌱 ✓\n\ndata: zwei\n\n';
    expect(data(await all(bodyOf(cut(text, 1))))).toEqual(['नमस्ते 🌱 ✓', 'zwei']);
  });

  it.each([
    ['Windows line ends', 'data: a\r\n\r\ndata: b\r\n\r\n', ['a', 'b']],
    ['comments', ': keep the line open\n\ndata: a\n: another\n\n', ['a']],
    ['several lines in one event', 'data: a\ndata: b\n\n', ['a\nb']],
    ['no space after the colon', 'data:a\n\n', ['a']],
    ['only the first space goes', 'data:   a\n\n', ['  a']],
    ['a field without a value', 'data\n\n', ['']],
    ['fields that nobody needs', 'id: 7\nretry: 10\ndata: a\n\n', ['a']],
    ['no empty line at the end', 'data: a\n\ndata: b', ['a', 'b']],
    ['nothing at all', '', []],
  ])('understands %s', async (_, text, expected) => {
    expect(data(await all(bodyOf([text])))).toEqual(expected);
    expect(data(await all(bodyOf(cut(text, 1))))).toEqual(expected);
  });

  it('knows the name of an event', async () => {
    expect(await all(bodyOf(['event: phase\ndata: x\n\ndata: y\n\n']))).toEqual([{ event: 'phase', data: 'x' }, { event: 'message', data: 'y' }]);
  });

  it('stops at once when it is aborted, also while nothing arrives', async () => {
    const stop = new AbortController();
    const seen: string[] = [];
    const reading = (async () => {
      for await (const event of readSse(bodyOf(['data: a\n\n'], 'stay open'), stop.signal)) {
        seen.push(event.data);
        setTimeout(() => stop.abort(new Error('stopped')), 5);
      }
    })();
    await expect(reading).rejects.toThrow('stopped');
    expect(seen).toEqual(['a']);
  });

  it('closes the connection when the reader has seen enough', async () => {
    let closed = false;
    const body = new ReadableStream<Uint8Array>({
      pull: (c) => c.enqueue(new TextEncoder().encode('data: a\n\n')),
      cancel: () => {
        closed = true;
      },
    });
    for await (const event of readSse(body, never)) {
      expect(event.data).toBe('a');
      break;
    }
    expect(closed).toBe(true);
  });

  it('passes on what broke the connection', async () => {
    await expect(all(bodyOf(['data: a\n\n'], new Error('reset')))).rejects.toThrow('reset');
  });

  it('gives up on an event that never ends', async () => {
    await expect(all(bodyOf(['data: ', 'x'.repeat(4_000_001), 'x']))).rejects.toThrow('An event without an end');
  });
});
