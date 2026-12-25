/** A body that arrives in the given pieces. */
export function bodyOf(pieces: Iterable<Uint8Array | string>, end: 'close' | 'stay open' | Error = 'close'): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const waiting = [...pieces].map((p) => (typeof p === 'string' ? encoder.encode(p) : p));
  return new ReadableStream({
    pull(controller) {
      const next = waiting.shift();
      if (next) controller.enqueue(next);
      else if (end === 'close') controller.close();
      else if (end !== 'stay open') controller.error(end);
      else return new Promise<void>(() => undefined);
      return undefined;
    },
  });
}

/** Cuts a text into pieces of a few bytes, also through the middle of letters. */
export function cut(text: string, size: number): Uint8Array[] {
  const bytes = new TextEncoder().encode(text);
  return Array.from({ length: Math.ceil(bytes.length / size) }, (_, i) => bytes.slice(i * size, (i + 1) * size));
}
