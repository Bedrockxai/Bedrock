import type { ReactNode } from 'react';
import { Check, ChevronRight, ExternalLink } from 'lucide-react';

interface Props {
  title: string;
  detail?: string;
  icon?: ReactNode;
  value?: string;
  /** Marked with a check, in a list where one is chosen. */
  chosen?: boolean;
  danger?: boolean;
  /** Says where a tap leads: further in, or out to the website. */
  leads?: 'on' | 'out';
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
      <span className="min-w-0 flex-1">
        <span className="block break-words text-action font-medium">{title}</span>
        {detail && <span className="block text-small text-sub">{detail}</span>}
      </span>
      {value && <span className="max-w-[55%] shrink-0 break-words text-end text-muted text-sub">{value}</span>}
      {chosen && <Check size={20} aria-hidden="true" className="shrink-0 text-accent" />}
      {leads === 'on' && <ChevronRight size={18} aria-hidden="true" className="shrink-0 text-faint rtl:-scale-x-100" />}
      {leads === 'out' && <ExternalLink size={16} aria-hidden="true" className="shrink-0 text-faint" />}
    </button>
  );
}
