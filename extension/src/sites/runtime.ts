import type { CapturedText, InsertResult } from '../messaging/protocol';
import { MAX_TEXT } from '../messaging/protocol';
import { uuid } from '../lib/uuid';
import { isSearch, isUsable } from './fields';
import { currentField, generic } from './generic';
import { canHash, sha256 } from './hash';
import { canReplace, writeField } from './insert';
import { readField, tidy } from './read';
import type { SiteAdapter } from './types';

interface Entry {
  element: HTMLElement;
  /** What the box held before our text went in. Only in memory, gone with the page. */
  original: string | null;
  /** Our text as the box shows it, to notice later changes by the person. */
  inserted: string | null;
}

/** Everything our script in a page can do with a text box. It holds no tokens and talks to no server. */
export class FieldRuntime {
  private readonly adapter: SiteAdapter;
  private readonly root: Document;
  private readonly entries = new Map<string, Entry>();

  constructor(adapter: SiteAdapter, root: Document = document) {
    this.adapter = adapter;
    this.root = root;
  }

  fieldIds(): string[] {
    return [...this.entries.keys()];
  }

  /**
   * Reads the box. Only called after the person asked for it. `guess`: when the person is in no box, take the one that is
   * most likely meant. Only for a text that the person sees before it goes anywhere.
   */
  async capture({ given, guess = false }: { given?: HTMLElement; guess?: boolean } = {}): Promise<CapturedText | null> {
    const field = given ?? this.choose(guess);
    if (!field) return null;
    const text = readField(field);
    const fieldId = this.idOf(field);
    return {
      site: this.adapter.id,
      siteName: this.adapter.id === 'generic' ? this.root.location.hostname.replace(/^www\./, '').slice(0, 60) : this.adapter.displayName,
      text: text.length > MAX_TEXT ? '' : text,
      length: text.length,
      textHash: await sha256(text),
      fieldId,
      // Without HTTPS a change of the text cannot be noticed
      canInsert: canReplace(field) && canHash(),
      ours: text !== '' && text === this.entries.get(fieldId)?.inserted,
    };
  }

  /** The box the person is in, and on the five sites otherwise the main one. */
  private choose(guess: boolean): HTMLElement | null {
    const current = currentField(this.root);
    const own = current && isUsable(current) ? current : null;
    if (this.adapter.id === 'generic') return own ?? (guess ? generic.findField(this.root) : null);
    if (own && !isSearch(own)) return own;
    return this.adapter.findField(this.root) ?? (guess ? generic.findField(this.root) : null);
  }

  async insert(request: { fieldId: string; expectedHash: string; text: string; force: boolean }): Promise<InsertResult> {
    const entry = this.find(request.fieldId);
    if (!entry) return { status: 'missing' };
    const before = readField(entry.element);
    // Our own text from before may always be replaced, for example after a change to the prompt
    if (!request.force && before !== entry.inserted && (await sha256(before)) !== request.expectedHash) return { status: 'changed' };
    const result = await writeField(entry.element, tidy(request.text));
    if (result.status === 'inserted') {
      // A second insert in a row must not make our own text the original
      if (entry.inserted === null || before !== entry.inserted) entry.original = before;
      entry.inserted = readField(entry.element);
    }
    return result;
  }

  async undo(request: { fieldId: string; force: boolean }): Promise<InsertResult> {
    const entry = this.find(request.fieldId);
    if (!entry || entry.original === null) return { status: 'missing' };
    if (!request.force && readField(entry.element) !== entry.inserted) return { status: 'changed' };
    const result = await writeField(entry.element, entry.original);
    if (result.status === 'inserted') {
      entry.original = null;
      entry.inserted = null;
    }
    return result;
  }

  private idOf(field: HTMLElement): string {
    for (const [id, entry] of this.entries) if (entry.element === field) return id;
    const id = uuid();
    this.entries.set(id, { element: field, original: null, inserted: null });
    return id;
  }

  /**
   * Sites rebuild their box, for example when a chat starts. The same id then means the new box. The text is still
   * compared before anything is written, so nothing else can be overwritten.
   */
  private find(id: string): Entry | null {
    const entry = this.entries.get(id);
    if (!entry) return null;
    if (entry.element.isConnected) return entry;
    const again = this.adapter.id === 'generic' ? null : this.adapter.findField(this.root);
    if (!again) return null;
    const known = [...this.entries].find(([, e]) => e.element === again);
    if (known) this.entries.delete(known[0]);
    entry.element = again;
    return entry;
  }
}
