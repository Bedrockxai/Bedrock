export interface SseEvent {
  event: string;
  data: string;
}

/** Far longer than any real answer. Keeps a broken server from filling the memory. */
const MAX_WAITING = 4_000_000;
const GAP = /\r?\n\r?\n/;

function parseBlock(block: string): SseEvent | null {
  let event = 'message';
  const data: string[] = [];
  for (const line of block.split(/\r?\n/)) {
    // A line that starts with a colon is a comment. Servers send them to keep the line open
    if (!line || line.startsWith(':')) continue;
    const at = line.indexOf(':');
    const field = at < 0 ? line : line.slice(0, at);
    const value = at < 0 ? '' : line.slice(at + 1).replace(/^ /, '');
    if (field === 'event') event = value;
    else if (field === 'data') data.push(value);
  }
  return data.length ? { event, data: data.join('\n') } : null;
}

/**
 * Reads a stream of server events. The bytes can be cut anywhere, also in the middle of a letter. Throws the reason of
 * `signal` as soon as it is aborted.
 */
export async function* readSse(body: ReadableStream<Uint8Array>, signal: AbortSignal): AsyncGenerator<SseEvent, void, undefined> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const cancel = () => {
    reader.cancel(signal.reason).catch((error: unknown) => console.debug('The stream had ended already', error instanceof Error ? error.name : error));
  };
  signal.addEventListener('abort', cancel, { once: true });
  let waiting = '';
  try {
    for (;;) {
      signal.throwIfAborted();
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      waiting += done ? decoder.decode() : decoder.decode(value, { stream: true });
      for (let gap = GAP.exec(waiting); gap; gap = GAP.exec(waiting)) {
        const parsed = parseBlock(waiting.slice(0, gap.index));
        waiting = waiting.slice(gap.index + gap[0].length);
        if (parsed) yield parsed;
      }
      if (done) {
        // The last event may come without an empty line behind it
        const last = parseBlock(waiting);
        if (last) yield last;
        return;
      }
      if (waiting.length > MAX_WAITING) throw new Error('An event without an end');
    }
  } finally {
    signal.removeEventListener('abort', cancel);
    cancel();
  }
}
