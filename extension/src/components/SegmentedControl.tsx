import { useId } from 'react';

interface Props<T extends string> {
  title: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange(value: T): void;
}

/** A few choices next to each other. Real radio buttons underneath, so the arrow keys work by themselves. */
export function SegmentedControl<T extends string>({ title, value, options, onChange }: Props<T>) {
  const name = useId();
  return (
    <fieldset className="px-3 py-2.5">
      <legend className="float-start pb-2.5 text-action font-medium">{title}</legend>
      <div className="clear-both flex flex-wrap rounded-[1.625rem] bg-raised p-1">
        {options.map((o) => (
          <label key={o.value} className={`relative grid min-h-11 flex-1 cursor-pointer place-items-center rounded-full px-2 text-center text-muted font-medium transition-colors duration-fast has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent ${o.value === value ? 'bg-high text-ink forced-colors:bg-[Highlight] forced-colors:text-[HighlightText] forced-colors:[forced-color-adjust:none]' : 'text-sub hover:text-ink'}`}>
            <input type="radio" name={name} checked={o.value === value} onChange={() => onChange(o.value)} className="absolute inset-0 cursor-pointer opacity-0" />
            {o.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
