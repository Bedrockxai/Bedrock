import type { ReactNode } from 'react';

/** Rows that belong together, with a name above and perhaps a word below. */
export function Group({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="pb-6">
      <h2 className="px-3 pb-2 text-muted font-medium text-sub">{title}</h2>
      <div className="rows rounded-[1.375rem] bg-card p-1">{children}</div>
      {note && <p className="px-3 pt-2 text-small text-faint">{note}</p>}
    </section>
  );
}
