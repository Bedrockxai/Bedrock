/** On or off, and it counts at once. */
export function Toggle({ title, detail, on, onChange }: { title: string; detail?: string; on: boolean; onChange(on: boolean): void }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)} className="flex min-h-[3.25rem] w-full items-center gap-3.5 rounded-2xl px-3 py-2.5 text-start transition-colors duration-fast hover:bg-raised">
      <span className="min-w-0 flex-1">
        <span className="block text-action font-medium">{title}</span>
        {detail && <span className="block text-small text-sub">{detail}</span>}
      </span>
      <span aria-hidden="true" className={`flex h-[1.625rem] w-11 shrink-0 items-center rounded-full border p-0.5 transition-colors duration-fast ${on ? 'border-accent bg-accent forced-colors:bg-[Highlight]' : 'border-faint bg-high'}`}>
        <span className={`size-5 rounded-full border border-transparent transition duration-fast ease-out ${on ? 'translate-x-[1.125rem] bg-on-accent rtl:-translate-x-[1.125rem]' : 'bg-sub'}`} />
      </span>
    </button>
  );
}
