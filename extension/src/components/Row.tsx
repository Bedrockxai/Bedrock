import type { ReactNode } from 'react';
import { Check, ChevronsUpDown, ExternalLink } from 'lucide-react';

interface Props {
  title: string;
  detail?: string;
  icon?: ReactNode;
  value?: string;
  /** Marked with a check, in a list where one is chosen. */
  chosen?: boolean;
  danger?: boolean;
  /** Says where a tap leads: to a list to choose from, or out of the extension. */
  leads?: 'choice' | 'out';
  onClick(): void;
}

/** One line of a menu, a list of choices or the settings. */
export function Row({ title, detail, icon, value, chosen, danger = false, leads, onClick }: Props) {
  return (
    <button
      type="button"
      aria-current={chosen || undefined}
      onClick={onClick}
      className={`flex min-h-[3.25rem] w-full items-center gap-3.5 rounded-2xl px-3 py-2.5 text-start transition-colors duration-fast hover:bg-raised ${danger ? 'text-bad' : 'text-ink'}`}
    >
      {icon && <span className={`shrink-0 ${danger ? '' : 'text-sub'}`}>{icon}</span>}
      {/* The value goes below the title where both do not fit next to each other */}
      <span className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3.5">
        <span className="min-w-0 max-w-full">
          <span className="block break-words text-action font-medium">{title}</span>
          {detail && <span className="block text-small text-sub">{detail}</span>}
        </span>
        {value && <span className="min-w-0 max-w-full break-words text-muted text-sub">{value}</span>}
      </span>
      {chosen && <Check size={20} aria-hidden="true" className="shrink-0 text-accent" />}
      {leads === 'choice' && <ChevronsUpDown size={16} aria-hidden="true" className="shrink-0 text-faint" />}
      {leads === 'out' && <ExternalLink size={16} aria-hidden="true" className="shrink-0 text-faint" />}
    </button>
  );
}
