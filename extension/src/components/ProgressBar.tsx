/** One piece for each question. The number next to it says the same for eyes that see no colours. */
export function ProgressBar({ at, of }: { at: number; of: number }) {
  return (
    <div aria-hidden="true" className="flex items-center gap-3">
      <div className="flex flex-1 gap-1">
        {Array.from({ length: of }, (_, i) => (
          <span key={i} className={`h-[3px] flex-1 rounded-full transition-colors duration-normal ${i < at ? 'bg-accent forced-colors:bg-[Highlight]' : 'bg-high forced-colors:bg-[GrayText]'}`} />
        ))}
      </div>
      <span className="font-mono text-small text-sub">
        {at}/{of}
      </span>
    </div>
  );
}
