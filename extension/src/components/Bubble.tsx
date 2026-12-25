import { useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { en } from '../strings/en';

/** What the person wrote, as a message of theirs. A long one is folded. */
export function Bubble({ text, lines = 'line-clamp-6' }: { text: string; lines?: 'line-clamp-3' | 'line-clamp-6' }) {
  const box = useRef<HTMLParagraphElement>(null);
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);

  useLayoutEffect(() => {
    const element = box.current;
    if (!element || open) return;
    const measure = () => setLong(element.scrollHeight > element.clientHeight + 1);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(element);
    return () => watch.disconnect();
  }, [text, open]);

  return (
    <div className="ms-auto w-fit max-w-[85%] animate-rise rounded-[1.125rem] rounded-ee-md border border-transparent bg-raised px-4 py-2.5">
      <p ref={box} dir="auto" className={`whitespace-pre-wrap text-body [overflow-wrap:anywhere] ${open ? '' : lines}`}>
        {text}
      </p>
      {long && (
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="-mx-2 -mb-2 inline-flex min-h-11 items-center gap-1 rounded-full px-2 text-muted font-medium text-accent">
          {open ? en.bubble.less : en.bubble.more}
          <ChevronDown size={16} className={`transition duration-fast ${open ? 'rotate-180' : ''}`} />
        </button>
      )}
    </div>
  );
}
