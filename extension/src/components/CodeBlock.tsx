import { CopyButton } from './CopyButton';

interface Props {
  /** The language, or the name of the file. */
  name: string;
  text: string;
  /** Text that people read breaks at the edge. Code keeps its lines and moves sideways. */
  wrap?: boolean;
  copyLabel: string;
  copiedLabel: string;
  onCopy(text: string): Promise<boolean>;
}

export function CodeBlock({ name, text, wrap = false, copyLabel, copiedLabel, onCopy }: Props) {
  return (
    <figure className="overflow-hidden rounded-2xl bg-card">
      <figcaption className="flex items-center justify-between gap-2 bg-raised ps-3.5">
        <span className="min-w-0 py-1 font-mono text-small text-sub [overflow-wrap:anywhere]">{name}</span>
        <CopyButton label={copyLabel} done={copiedLabel} onCopy={() => onCopy(text)} size={16} className="-outline-offset-2" />
      </figcaption>
      {/* It can be reached with the keyboard, so that the arrow keys can move it */}
      <pre
        tabIndex={wrap ? undefined : 0}
        role={wrap ? undefined : 'region'}
        aria-label={wrap ? undefined : name}
        dir="ltr"
        className={`rounded-b-2xl px-3.5 py-3 -outline-offset-2 ${wrap ? 'whitespace-pre-wrap font-sans text-body text-text [overflow-wrap:anywhere]' : 'overflow-x-auto font-mono text-small text-code'}`}
      >
        {text}
      </pre>
    </figure>
  );
}
