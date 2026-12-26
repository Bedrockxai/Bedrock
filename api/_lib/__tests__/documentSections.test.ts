import { describe, expect, it } from 'vitest';
import { blankCodeBlocks, findSection, hasOpenCodeBlock, insertSection, readAssumptions, replaceSection, splitSections } from '../documentSections.js';

const DOC = `# Salon App - Rulebook

> [!NOTE]
> Assumptions: one per line.
> - PostgreSQL, because bookings and staff belong together.
> - English only.

## 1. Role
Text one.

### 1.1 Details
Inner text.

## 2. Rulebook
\`\`\`markdown
# Not a heading
## 3. Files
\`\`\`bash
npm test
\`\`\`
## Also not a heading
\`\`\`

## 3. Files
The end.
`;

describe('splitSections', () => {
  it('lists headings with their text, but not those in code blocks, also when a block holds another one', () => {
    expect(splitSections(DOC).map((s) => s.heading)).toEqual(['# Salon App - Rulebook', '## 1. Role', '### 1.1 Details', '## 2. Rulebook', '## 3. Files']);
    const text = (heading: string) => { const s = findSection(DOC, heading)!; return DOC.slice(s.start, s.end); };
    expect(text('## 1. Role')).toContain('Inner text.');
    expect(text('# Salon App - Rulebook')).toContain('English only.');
    expect(text('# Salon App - Rulebook')).not.toContain('## 1. Role');
    expect(text('## 2. Rulebook')).toContain('## Also not a heading');
  });

  it('documents that use "#" for every section', () => {
    const doc = '# One\na\n## Sub\nb\n# Two\nc';
    expect(splitSections(doc).map((s) => doc.slice(s.start, s.end))).toEqual(['# One\na\n## Sub\nb\n', '## Sub\nb\n', '# Two\nc']);
  });

  it.each(['', 'no heading', '#hashtag', '    # indented code', '#', '~~~\n# x\n~~~'])('no heading in %j', (text) => expect(splitSections(text)).toEqual([]));

  it('knows an open code block', () => {
    expect(hasOpenCodeBlock(DOC)).toBe(false);
    expect(hasOpenCodeBlock('## A\n```ts\nconst a = 1')).toBe(true);
    expect(hasOpenCodeBlock('````\n```\n````')).toBe(false);
  });

  it('blankCodeBlocks keeps every place in the text', () => {
    const blank = blankCodeBlocks(DOC);
    expect(blank).toHaveLength(DOC.length);
    expect(blank).not.toContain('npm test');
    expect(blank.indexOf('The end.')).toBe(DOC.indexOf('The end.'));
  });
});

describe('replaceSection', () => {
  it('changes nothing outside the section, down to the line breaks', () => {
    for (const doc of [DOC, DOC.replace(/\n/g, '\r\n'), DOC.replace('\n\n## 2', '\n\n\n   \n## 2')]) {
      const s = findSection(doc, '## 1. Role')!;
      const changed = replaceSection(doc, '## 1. Role', '\n\n## 1. Role\nNew text with $& and $1.\n\n\n')!;
      expect(changed.startsWith(doc.slice(0, s.start))).toBe(true);
      expect(changed.endsWith(doc.slice(s.end))).toBe(true);
      expect(changed).toContain('New text with $& and $1.');
      expect(changed.replace(/\r\n/g, '').includes('\n')).toBe(!doc.includes('\r\n'));
      expect(splitSections(changed)).toHaveLength(4); // 1.1 belonged to the section
    }
  });

  it('putting a section back gives the same document', () => {
    for (const s of splitSections(DOC)) expect(replaceSection(DOC, s.heading, DOC.slice(s.start, s.end))).toBe(DOC);
  });

  it('null when the heading is unknown, only in a code block, or there twice', () => {
    for (const heading of ['## 9. No', '# Not a heading', '', '## 1. Rol', '.*', '## 1. Role (']) expect(replaceSection(DOC, heading, 'x')).toBeNull();
    expect(replaceSection('## A\n1\n## A\n2', '## A', 'x')).toBeNull();
  });
});

describe('insertSection', () => {
  const order = ['## 1. Role', '## 2. Rulebook', '## 3. Files', '## 4. Limits'];
  it('puts a missing section at its place in the template', () => {
    const missing = '## 1. Role\na\n\n## 3. Files\nc\n';
    expect(insertSection(missing, '## 2. Rulebook\nb\n', order)).toBe('## 1. Role\na\n\n## 2. Rulebook\nb\n\n## 3. Files\nc\n');
    expect(insertSection(missing, '## 4. Limits\nd', order)).toBe('## 1. Role\na\n\n## 3. Files\nc\n\n## 4. Limits\nd\n');
    expect(insertSection(missing, '## Other\nd', order)).toBe('## 1. Role\na\n\n## 3. Files\nc\n\n## Other\nd\n');
  });
});

describe('readAssumptions', () => {
  const texts = (doc: string) => readAssumptions(doc).map((a) => a.text);
  it('reads the note of every template', () => {
    expect(readAssumptions(DOC)).toEqual([
      { id: 'a1', text: 'one per line.' },
      { id: 'a2', text: 'PostgreSQL, because bookings and staff belong together.' },
      { id: 'a3', text: 'English only.' },
    ]);
    expect(texts('> [!NOTE]\n> **Assumptions & Fill-In Fields:**\n> 1. **Two** revision rounds.\n> 2. [CLIENT NAME]\n\nText')).toEqual(['Two revision rounds.', '[CLIENT NAME]']);
    expect(texts('> **Assumptions & Numbers To Verify**\n>\n> * 24 hours\n>   on site\n> * Team of 3\n> [!TIP]\n> no')).toEqual(['24 hours on site', 'Team of 3']);
    expect(texts('## Assumptions\n\n- a one\n- b two\n\n## Next\n- c')).toEqual(['a one', 'b two']);
    expect(texts('Assumptions: Web app, because phones and laptops both work.\n\nOther text')).toEqual(['Web app, because phones and laptops both work.']);
    expect(texts('> Assumptions: the following was decided for you:\n> - PostgreSQL')).toEqual(['PostgreSQL']);
    expect(texts('> Assumptions:\n> - भाषा: हिंदी\n> - केवल मोबाइल')).toEqual(['भाषा: हिंदी', 'केवल मोबाइल']);
  });

  it('an empty list when there are none', () => {
    for (const doc of ['', '# A\ntext', '> Assumptions: None', '> Assumptions: None (you decided everything).', 'Our assumptions about users: many', '```\nAssumptions: x\n```']) expect(texts(doc)).toEqual([]);
  });

  it('at most 20 entries of 300 characters, as plain text', () => {
    const list = readAssumptions(`> Assumptions:\n${`> - ${'x'.repeat(500)}\n`.repeat(50)}`);
    expect(list).toHaveLength(20);
    expect(list.every((a) => a.text.length <= 300)).toBe(true);
    expect(texts('> Assumptions:\n> - <img onerror=alert(1)>')).toEqual(['<img onerror=alert(1)>']);
  });
});

it('stays fast with 100,000 characters', () => {
  const fill = (piece: string) => piece.repeat(Math.ceil(100_000 / piece.length));
  for (const text of [fill('# a\n'), fill('```\n'), fill('```a\n'), fill('#'), fill('> '), fill('> Assumptions'), fill(' '), fill('*_'), fill('assumptions: - \n'), `> Assumptions: ${fill('1. ')}`, fill('`'), fill('\n'), fill('###### a\n')]) {
    const start = performance.now();
    splitSections(text);
    readAssumptions(text);
    hasOpenCodeBlock(text);
    replaceSection(text, '# a', '# b');
    insertSection(text, '# b', ['# a', '# b', '# c']);
    expect(performance.now() - start, text.slice(0, 20)).toBeLessThan(1_000);
  }
});
