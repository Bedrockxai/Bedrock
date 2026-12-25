import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import { useShared } from '../app/useApp';
import { en } from '../strings/en';
import { IconButton } from './IconButton';

export function TopBar({ left, title, right }: { left: ReactNode; title: ReactNode; right?: ReactNode }) {
  const { drawer } = useShared();
  return (
    <header className="flex min-h-[3.25rem] shrink-0 items-center gap-1 px-1.5 [&_button]:text-ink">
      {left}
      <div className="flex min-w-0 flex-1 justify-center text-center text-action font-medium [overflow-wrap:anywhere]">{title}</div>
      {right || (!drawer && <span className="w-11" />)}
      {drawer && <IconButton label={en.menu.close} icon={<X size={21} />} onClick={drawer.close} />}
    </header>
  );
}
