import { memo, useMemo } from 'react';
import { directionOf } from '../lib/direction';
import { blocksOf, kindOf } from '../lib/reader';
import { en } from '../strings/en';
import type { Block } from '../vendor/markdown';
import { CodeBlock } from './CodeBlock';
import { Inline } from './Inline';

interface Props {
  text: string;
  onCopy(text: string): Promise<boolean>;
}

/** Parts can hold parts. Below this many the text is shown as it is written. */
const DEEPEST = 5;
const HEADING = ['', 'text-[1.375rem] leading-[1.75rem] pt-3', 'text-question pt-3', 'text-[1.0625rem] leading-6 pt-2', 'text-body pt-1', 'text-body', 'text-body'];
const INDENT = ['', 'ps-5', 'ps-10', 'ps-14', 'ps-16'];
/** `<role>` and its end are part of the prompt, so they are shown as written. */
const Tag = ({ children }: { children: string }) => <p className="font-mono text-small text-accent [overflow-wrap:anywhere]">{children}</p>;

type Piece<T extends Block['type']> = Extract<Block, { type: T }>;

function Item({ mark, text, lead, task, depth }: Piece<'item'>) {
  return (
    <li dir="auto" className={`flex gap-2 ${INDENT[depth] ?? ''}`}>
      {task ? (
        <span role="img" aria-label={task === 'done' ? en.answer.done : en.answer.open} className={`mt-1 grid size-[0.9375rem] shrink-0 place-items-center rounded border-[1.5px] text-[0.625rem] font-bold leading-none ${task === 'done' ? 'border-accent text-accent' : 'border-mid'}`}>
          {task === 'done' && '✓'}
        </span>
      ) : (
        <span className={`shrink-0 ${mark === '•' ? 'min-w-2.5 text-mid' : 'min-w-5 font-medium text-accent'}`}>{mark}</span>
      )}
      <span className="min-w-0 flex-1 whitespace-pre-wrap">
        <Inline text={text} {...(lead ? { lead } : {})} />
      </span>
    </li>
  );
}

function Table({ rows }: { rows: string[][] }) {
  const [head = [], ...rest] = rows;
  return (
    <div dir={directionOf(rows.flat().join(' '))} className="cards overflow-x-auto rounded-2xl bg-card [container-type:inline-size]">
      <table className="w-full border-collapse text-start text-muted">
        <thead className="bg-raised">
          <tr>
            {head.map((cell, i) => (
              <th key={i} scope="col" className="px-3 py-2 font-medium text-ink">
                <Inline text={cell} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rest.map((row, y) => (
            <tr key={y} className="border-t border-line align-top first:border-t-0">
              {head.map((name, x) => (
                <td key={x} data-label={name.replace(/[*_`]/g, '')} className="px-3 py-2">
                  <Inline text={row[x] ?? ''} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function View({ block: b, onCopy, depth }: { block: Block; onCopy: Props['onCopy']; depth: number }) {
  switch (b.type) {
    case 'heading': {
      // The name of the page is the first heading, so these start one lower
      const Heading = `h${Math.min(6, b.level + 1)}` as 'h2';
      return (
        <Heading dir="auto" className={`font-display font-semibold tracking-[-0.0125em] text-ink first:pt-0 ${HEADING[b.level]}`}>
          <Inline text={b.text} />
        </Heading>
      );
    }
    case 'item':
      return <Item {...b} />;
    case 'quote':
      return (
        <blockquote dir={directionOf(b.text)} className={`border-s-[3px] ps-3.5 ${!b.note ? 'border-deep text-sub' : b.note === 'warning' || b.note === 'caution' ? 'border-warn' : 'border-accent'}`}>
          {b.note && <p className={`text-muted font-medium ${b.note === 'warning' || b.note === 'caution' ? 'text-warn' : 'text-accent'}`}>{en.answer.notes[b.note]}</p>}
          <Blocks text={b.text} onCopy={onCopy} depth={depth + 1} />
        </blockquote>
      );
    case 'tag':
      return (
        <div className="space-y-2">
          <Tag>{`<${b.name}>`}</Tag>
          <Blocks text={b.text} onCopy={onCopy} depth={depth + 1} />
          <Tag>{`</${b.name.split(/\s/)[0]}>`}</Tag>
        </div>
      );
    case 'code': {
      const kind = kindOf(b.lang, b.text);
      return <CodeBlock name={b.lang || en.answer.text} text={b.text} wrap={kind === 'prose' || kind === 'document'} copyLabel={kind === 'code' ? en.answer.copyCode : en.answer.copyPart} copiedLabel={en.result.copied} onCopy={onCopy} />;
    }
    case 'table':
      return <Table rows={b.rows} />;
    case 'rule':
      return <hr className="my-2 border-line" />;
    default:
      return (
        <p dir="auto" className={`whitespace-pre-wrap [overflow-wrap:anywhere] ${INDENT[b.depth ?? 0] ?? ''}`}>
          <Inline text={b.text} {...(b.lead ? { lead: b.lead } : {})} />
        </p>
      );
  }
}

/** Items that follow each other are one list. Everything else stands alone. */
function inGroups(blocks: Block[]): Block[][] {
  const groups: Block[][] = [];
  for (const block of blocks) {
    const last = groups.at(-1);
    if (block.type === 'item' && last?.[0]?.type === 'item') last.push(block);
    else groups.push([block]);
  }
  return groups;
}

/** While text arrives, only the last block changes. All the others are left alone. */
const Finished = memo(View, (a, b) => a.depth === b.depth && a.onCopy === b.onCopy && JSON.stringify(a.block) === JSON.stringify(b.block));

function Blocks({ text, onCopy, depth }: Props & { depth: number }) {
  const blocks = useMemo(() => {
    if (depth > DEEPEST) return [{ type: 'text', text } satisfies Block];
    const all = blocksOf(text);
    const [only] = all;
    // Some answers put the whole prompt into one block. Then that block is the prompt
    return depth === 0 && all.length === 1 && only?.type === 'code' && kindOf(only.lang, only.text) === 'document' ? blocksOf(only.text) : all;
  }, [text, depth]);
  const draw = (block: Block, i: number) => <Finished key={i} block={block} onCopy={onCopy} depth={depth} />;
  return (
    <div className="space-y-3">
      {inGroups(blocks).map((group, i) =>
        group[0]?.type === 'item' ? (
          <ul key={i} role="list" className="space-y-1.5">
            {group.map(draw)}
          </ul>
        ) : (
          group.map(draw)
        ),
      )}
    </div>
  );
}

/** Text from an AI. It only ever becomes text, headings, lists and tables: never HTML, never a picture. */
export const Markdown = memo(function Markdown({ text, onCopy }: Props) {
  return (
    <div className="text-body text-text [overflow-wrap:anywhere]">
      <Blocks text={text} onCopy={onCopy} depth={0} />
    </div>
  );
});
