import { readFileSync } from 'node:fs';

/** 15,754 characters with tables, tabs, tags, empty lines and several scripts. */
export const PROMPT = readFileSync('tests/fixtures/long-prompt.md', 'utf8').trimEnd();
export const IDEA = 'an app that reminds me to water my plants';
/** `paragraphs`: ProseMirror without line breaks, as v0 has it. */
export const EDITORS = ['react', 'prosemirror', 'paragraphs', 'lexical'];
export const pageOf = (editor: string) => (editor === 'paragraphs' ? '/pages/prosemirror.html?paragraphs' : `/pages/${editor}.html`);
/** Lexical keeps each line as a paragraph and puts an empty line between them. The same happens when a person pastes. */
export const asModel = (editor: string, text: string) => (editor === 'lexical' ? text.split('\n').join('\n\n') : text);
