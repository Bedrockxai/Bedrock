import { CircleAlert } from 'lucide-react';

interface Props {
  text: string;
  /** Something went wrong. It is read out at once. */
  bad?: boolean;
  action?: { label: string; run(): void; disabled?: boolean };
}

/** A word about the prompt on the screen, with at most one thing to do about it. */
export function Notice({ text, bad = false, action }: Props) {
  return (
    <div role={bad ? 'alert' : undefined} className="flex flex-wrap items-center justify-between gap-x-3 rounded-2xl border border-transparent bg-card py-1.5 ps-3.5 pe-1.5">
      <p className="flex min-w-0 flex-1 basis-48 gap-2 py-1.5 text-muted text-text">
        {bad && <CircleAlert size={18} aria-hidden="true" className="mt-px shrink-0 text-bad" />}
        <span className="min-w-0">{text}</span>
      </p>
      {action && (
        <button type="button" onClick={action.run} disabled={action.disabled} className="ms-auto min-h-11 rounded-full px-3.5 text-muted font-semibold text-accent transition-colors duration-fast hover:bg-raised disabled:opacity-50">
          {action.label}
        </button>
      )}
    </div>
  );
}
