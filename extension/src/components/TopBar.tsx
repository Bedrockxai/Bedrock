import type { ReactNode } from 'react';

export function TopBar({ left, title, right }: { left: ReactNode; title: ReactNode; right?: ReactNode }) {
  return (
    <header className="flex h-[3.25rem] shrink-0 items-center gap-1 px-1.5">
      {left}
      <div className="flex min-w-0 flex-1 justify-center text-action font-medium">{title}</div>
      {right ?? <span className="w-11" />}
    </header>
  );
}
