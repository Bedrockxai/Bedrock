import { useMemo } from 'react';
import { runsOf } from '../lib/reader';
import type { Run } from '../vendor/markdown';

/** Only these two. `javascript:` and everything else stays text. */
const safe = (href: string): string | null => {
  if (!URL.canParse(href)) return null;
  const { protocol } = new URL(href);
  return protocol === 'https:' || protocol === 'mailto:' ? href : null;
};

function Piece({ run }: { run: Run }) {
  const href = run.href ? safe(run.href) : null;
  if (href)
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" className="text-accent underline underline-offset-2">
        {run.text}
      </a>
    );
  // A link that is not safe is shown with its address, so nothing is hidden
  if (run.href) return `${run.text} (${run.href})`;
  if (run.code) return <code className="font-mono text-[0.9em] text-accent">{run.text}</code>;
  const text = run.italic ? <em>{run.text}</em> : run.text;
  if (run.bold) return <strong className="font-semibold text-ink">{text}</strong>;
  return run.strike ? <s>{text}</s> : text;
}

/** One line of Markdown: bold, italic, code and links. `lead`: so many characters at the start are a label. */
export function Inline({ text, lead = 0 }: { text: string; lead?: number }) {
  const runs = useMemo(() => [...(lead ? runsOf(text.slice(0, lead), { bold: true }) : []), ...runsOf(text.slice(lead))], [text, lead]);
  return runs.map((run, i) => <Piece key={i} run={run} />);
}
