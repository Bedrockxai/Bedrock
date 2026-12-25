import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Markdown } from '../../src/components/Markdown';

const html = (text: string) => renderToStaticMarkup(<Markdown text={text} onCopy={() => Promise.resolve(true)} />);
/** What a person reads. */
const words = (text: string) => html(text).replace(/<[^>]+>/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

describe('text from an AI', () => {
  it.each([
    '<script>alert(1)</script>',
    '<img src=x onerror="alert(1)">',
    '<svg onload="alert(1)"><script>alert(1)</script></svg>',
    '<iframe src="https://example.org"></iframe>',
    '<a href="javascript:alert(1)">press</a>',
    '<style>body{display:none}</style>',
  ])('stays text: %s', (nasty) => {
    for (const text of [nasty, `# ${nasty}`, `- ${nasty}`, `> ${nasty}`, `| a |\n| - |\n| ${nasty.replaceAll('|', '')} |`, `\`\`\`html\n${nasty}\n\`\`\``, `**${nasty}**`, `<role>\n${nasty}\n</role>`]) {
      const out = html(text);
      expect(out, text).not.toMatch(/<(script|img|iframe|style|a|object|embed)\b/i);
      expect(out, text).not.toMatch(/<[^>]+\son\w+=/i);
      expect(words(text), text).toContain(nasty.replace(/\s+/g, ' '));
    }
  });

  it.each(['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,<b>x</b>', 'vbscript:x', 'http://example.org', 'file:///etc/passwd', '//example.org', 'not an address'])('shows a link to %s with its address and does not make it a link', (href) => {
    const out = html(`[press](${href})`);
    expect(out).not.toContain('<a ');
    expect(words(`[press](${href})`)).toContain('press');
  });

  it('opens good links in a new tab that knows nothing about the panel', () => {
    expect(html('[docs](https://example.org/a)')).toContain('<a href="https://example.org/a" target="_blank" rel="noopener noreferrer"');
    expect(html('[mail](mailto:a@example.org)')).toContain('href="mailto:a@example.org"');
  });

  it('runs in the direction of its words, also a quote and a table', () => {
    expect(html('> استخدم `SQLite`')).toContain('<blockquote dir="rtl"');
    expect(html('> 1. Use SQLite, שלום')).toContain('<blockquote dir="ltr"');
    expect(html('| שלום | x |\n|---|---|\n| a | b |')).toContain('<div dir="rtl" class="cards');
    expect(html('| x | שלום |\n|---|---|\n| a | b |')).toContain('<div dir="ltr" class="cards');
  });

  it('never becomes a picture', () => {
    expect(html('![a cat](https://example.org/cat.png)')).not.toMatch(/<img|url\(/);
  });

  it('shows the tags of a prompt as they are written', () => {
    const text = '<role>\nYou water plants.\n</role>';
    expect(words(text)).toBe('<role> You water plants. </role>');
  });

  it('puts items that follow each other into one list', () => {
    const out = html('- one\n- two\n\ntext\n\n1. three\n2. four');
    expect(out.match(/<ul/g)).toHaveLength(2);
    expect(out.match(/<li/g)).toHaveLength(4);
  });

  it.each<[string, string, string?]>([
    ['open brackets', '['],
    ['links that never end', '[a]('],
    ['stars', '*'],
    ['words with stars', '**a '],
    ['underscores', '__a '],
    ['ticks', '`'],
    ['ticks between words', '``a '],
    ['a heading full of spaces', ' ', '# a'],
    ['a block of code that starts with spaces', ' ', '```'],
    ['a table line full of spaces', ' ', '|a|\n|-'],
    ['lines of a table', '|a|b|\n|-|-|\n'],
    ['tags without an end', '<role>\n'],
    ['quotes', '> '],
    ['lists', '- '],
    ['short items', '- a\n'],
    ['short paragraphs', 'a\n\n'],
    ['headings', '# a\n'],
  ])('an AI that has lost its way and writes %s does not stop the panel', (_, sign, start = '') => {
    const text = `${start}${sign.repeat(Math.ceil(50_000 / sign.length))}the end \``;
    const began = performance.now();
    expect(words(text)).toContain('the end');
    // Without limits some of these take minutes
    expect(performance.now() - began).toBeLessThan(3000);
  });

  it('thousands of different tags do not stop it either', () => {
    const text = `${Array.from({ length: 20_000 }, (_, i) => `<t${i}>`).join('\n')}\nthe end`;
    const began = performance.now();
    expect(words(text)).toContain('<t19999> the end');
    expect(performance.now() - began).toBeLessThan(3000);
  });

  it('a long paragraph keeps its styles, line by line', () => {
    const line = `${'word '.repeat(60)}**bold** end\n`;
    expect(html(line.repeat(10)).match(/<strong/g)).toHaveLength(10);
  });

  it('does not go on forever into itself', () => {
    const deep = '> '.repeat(200) + 'end';
    expect(words(deep)).toContain('end');
    const tags = Array.from({ length: 60 }, (_, i) => `<part${i}>`).join('\n');
    expect(words(tags)).toContain('<part59>');
  });
});
