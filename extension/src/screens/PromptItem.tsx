import { Ellipsis } from 'lucide-react';
import { IconButton } from '../components/IconButton';
import { Spinner } from '../components/Spinner';
import { en } from '../strings/en';

interface Props {
  title: string;
  /** What it is for, and from when. */
  detail: string;
  /** Its text is on the way. */
  busy?: boolean;
  onOpen(): void;
  onOptions(): void;
}

/** One prompt in a list. */
export function PromptItem({ title, detail, busy = false, onOpen, onOptions }: Props) {
  return (
    <li className="flex items-center">
      <button type="button" aria-busy={busy || undefined} onClick={onOpen} className="min-h-[3.75rem] min-w-0 flex-1 rounded-2xl px-3 py-2.5 text-start transition-colors duration-fast hover:bg-card">
        <span dir="auto" className="line-clamp-2 text-action font-medium [overflow-wrap:anywhere]">
          {title}
        </span>
        <span className="block pt-0.5 text-small text-sub">{detail}</span>
      </button>
      <IconButton label={en.recent.options(title.slice(0, 80))} icon={busy ? <Spinner /> : <Ellipsis size={18} />} onClick={onOptions} />
    </li>
  );
}
