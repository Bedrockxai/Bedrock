import type { KeyboardEvent, Ref } from 'react';
import { Check } from 'lucide-react';

interface Props {
  text: string;
  checked: boolean;
  /** Several may be chosen. */
  many: boolean;
  /** One row of a group can be reached with Tab, the arrow keys do the rest. */
  reachable: boolean;
  onChoose(): void;
  onKeyDown?(event: KeyboardEvent<HTMLButtonElement>): void;
  ref?: Ref<HTMLButtonElement>;
}

export function OptionRow({ text, checked, many, reachable, onChoose, onKeyDown, ref }: Props) {
  return (
    <button
      ref={ref}
      type="button"
      role={many ? 'checkbox' : 'radio'}
      aria-checked={checked}
      tabIndex={reachable ? 0 : -1}
      onClick={onChoose}
      onKeyDown={onKeyDown}
      className={`flex min-h-[3.25rem] w-full items-center gap-3 rounded-2xl border px-4 py-3.5 text-start text-action font-medium transition duration-fast ease-out active:scale-[0.99] ${checked ? 'border-accent bg-tint' : 'border-transparent bg-card hover:bg-raised'}`}
    >
      <span dir="auto" className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        {text}
      </span>
      <span aria-hidden="true" className={`grid size-[1.125rem] shrink-0 place-items-center border-[1.5px] transition duration-fast ${many ? 'rounded-[0.3125rem]' : 'rounded-full'} ${checked ? 'border-accent bg-accent text-on-accent' : 'border-faint'}`}>
        {checked && <Check size={12} strokeWidth={3.5} />}
      </span>
    </button>
  );
}
