import * as z from 'zod/mini';
import type { Client } from './client';
import { Mode } from './schemas';

/** A prompt that is kept in the person's Bedrock account. The list comes without the text itself. */
export interface Kept {
  id: string;
  title: string;
  mode: Mode;
  at: number;
}
export interface KeptPage {
  items: Kept[];
  /** Where the next page starts, or null at the end. */
  next: string | null;
}

/** The server also knows kinds that the extension does not offer. Those are shown as the first one. */
const Entry = z.object({
  id: z.string(),
  title: z._default(z.string(), ''),
  targetType: z.catch(Mode, 'coding_agent'),
  updatedAt: z.string(),
});
const Page = z.object({ items: z.array(Entry), nextCursor: z.nullable(z.string()) });
const Whole = z.object({ fullContent: z.string().check(z.minLength(1)) });

const PATH = '/api/prompts';
const PAGE = 30;

export interface Library {
  list(after: string | null): Promise<KeptPage>;
  read(id: string): Promise<string>;
  remove(id: string): Promise<void>;
}

/** The prompts in the account, newest first. */
export function createLibrary(client: Client): Library {
  const call = () => ({ signal: new AbortController().signal, timeoutMs: 15_000, repeat: true });
  const one = (id: string) => `${PATH}?id=${encodeURIComponent(id)}`;
  return {
    async list(after) {
      const query = new URLSearchParams({ limit: String(PAGE), summary: '1', ...(after ? { cursor: after } : {}) });
      const { items, nextCursor } = await client.json('GET', `${PATH}?${query}`, undefined, Page, call());
      return { items: items.map(({ id, title, targetType, updatedAt }) => ({ id, title: title.trim(), mode: targetType, at: Date.parse(updatedAt) || 0 })), next: nextCursor };
    },
    read: async (id) => (await client.json('GET', one(id), undefined, Whole, call())).fullContent,
    remove: async (id) => {
      await client.json('DELETE', one(id), undefined, z.unknown(), call());
    },
  };
}
