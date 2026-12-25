import { useId, useLayoutEffect, useRef, type KeyboardEvent, type ReactNode, type Ref } from 'react';
import { ArrowUp } from 'lucide-react';
import { takeFocus } from '../lib/focus';
import { Hint } from './IconButton';

interface Props {
  /** For people who cannot see the hint in the box. */
  label: string;
  placeholder: string;
  value: string;
  limit: number;
  sendLabel: string;
  onChange(text: string): void;
  onSend(): void;
  /** Shown under the text when the limit is near. */
  left(n: number): string;
  over(count: number): string;
  problem?: string | null;
  note?: ReactNode;
  /** Takes the place of the send button. */
  action?: ReactNode;
  /** Something is on its way. The words stay readable and the box keeps the focus. */
  busy?: boolean;
  autoFocus?: boolean;
  box?: Ref<HTMLTextAreaElement>;
}

/** Enter sends, Shift and Enter makes a new line. While a language like Japanese is being typed, Enter belongs to that. */
export function Composer({ label, placeholder, value, limit, sendLabel, onChange, onSend, left, over, problem, note, action, busy = false, autoFocus = false, box }: Props) {
  const own = useRef<HTMLTextAreaElement>(null);
  const about = useId();
  const count = value.trim().length;
  const room = limit - count;
  const hint = problem ?? (room < 0 ? over(count) : room < limit * 0.1 ? left(room) : null);
  const bad = Boolean(problem) || room < 0;

  // Grows with the text, up to eight lines
  useLayoutEffect(() => {
    const element = own.current;
    if (!element) return;
    element.style.height = 'auto';
    element.style.height = `${element.scrollHeight}px`;
  }, [value]);

  // Before the first paint, so a letter typed right away is not lost
  useLayoutEffect(() => {
    if (!autoFocus) return;
    takeFocus(own.current);
    own.current?.setSelectionRange(own.current.value.length, own.current.value.length);
  }, [autoFocus]);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    if (!busy) onSend();
  };

  return (
    <div>
      <div
        // Around the words there is a little room. A click there is meant for the box too
        onMouseDown={(e) => {
          if (e.target !== e.currentTarget) return;
          e.preventDefault();
          own.current?.focus();
        }}
        className="flex cursor-text items-end gap-1 rounded-[1.375rem] border border-line bg-raised p-[0.4375rem] transition-colors duration-fast focus-within:border-mid"
      >
        <textarea
          ref={(element) => {
            own.current = element;
            if (typeof box === 'function') box(element);
            else if (box) box.current = element;
          }}
          rows={1}
          aria-label={label}
          aria-describedby={hint ? about : undefined}
          aria-invalid={bad || undefined}
          placeholder={placeholder}
          value={value}
          readOnly={busy}
          dir="auto"
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={onKeyDown}
          className="max-h-[min(11.5rem,40vh)] min-w-0 flex-1 resize-none bg-transparent px-2.5 py-[0.40625rem] text-body text-ink placeholder:text-faint read-only:opacity-60 focus-visible:outline-none"
        />
        {action || (
          <button
            type="button"
            aria-label={sendLabel}
            onClick={onSend}
            className={`relative size-9 shrink-0 rounded-full transition before:absolute before:-inset-1 before:content-[''] duration-fast ease-out active:scale-[0.94] ${count ? 'bg-accent text-on-accent hover:brightness-[1.06]' : 'bg-high text-sub'}`}
          >
            <Hint text={sendLabel}>
              <ArrowUp size={19} strokeWidth={2.4} />
            </Hint>
          </button>
        )}
      </div>
      {(hint || note) && (
        <div className="flex flex-wrap justify-between gap-x-3 px-3 pt-1.5 text-small text-faint">
          {note}
          {hint && (
            <p id={about} role={bad ? 'alert' : undefined} className={bad ? 'text-bad' : ''}>
              {hint}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
