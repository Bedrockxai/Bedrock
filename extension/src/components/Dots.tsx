/** The app's sign for "on its way": three dots that hop one after the other. With less motion they only fade. */
export function Dots() {
  return (
    <span aria-hidden="true" className="flex items-center gap-[0.3125rem] py-1.5">
      {[0, 130, 260].map((delay) => (
        <span key={delay} style={{ animationDelay: `${delay}ms` }} className="size-[0.375rem] animate-hop rounded-full bg-accent opacity-35 forced-colors:bg-[CanvasText]" />
      ))}
    </span>
  );
}
