import { Spinner } from './Spinner';

/** What is going on right now, in one calm line. The detail is left out where it does not fit, never cut. */
export function Status({ text, detail }: { text: string; detail?: string }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <span className="shrink-0 text-accent">
        <Spinner />
      </span>
      <p key={text} className="flex h-5 min-w-0 animate-fade flex-wrap gap-x-1.5 overflow-hidden text-muted">
        <span className="font-medium text-ink">{text}</span>
        {detail && <span className="text-sub">{detail}</span>}
      </p>
    </div>
  );
}
