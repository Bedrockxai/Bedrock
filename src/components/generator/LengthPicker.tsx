import { cn } from '../../lib/utils';
import type { DepthChoice } from '../../lib/api';

const DEPTH_STORAGE_KEY = 'bedrock_prompt_depth';

const DEPTH_OPTIONS: ReadonlyArray<{ id: DepthChoice; label: string; hint: string }> = [
  { id: 'auto', label: 'Automatic', hint: 'Matches how much you wrote' },
  { id: 'short', label: 'Short', hint: '400–800 words' },
  { id: 'standard', label: 'Standard', hint: '800–1,400 words' },
  { id: 'full', label: 'Detailed', hint: 'Full blueprint length' },
];

export function readStoredDepth(): DepthChoice {
  try {
    const raw = localStorage.getItem(DEPTH_STORAGE_KEY);
    if (raw === 'auto' || raw === 'short' || raw === 'standard' || raw === 'full') return raw;
  } catch {
    // ignore storage errors
  }
  return 'auto';
}

export function writeStoredDepth(depth: DepthChoice) {
  try {
    localStorage.setItem(DEPTH_STORAGE_KEY, depth);
  } catch {
    // ignore storage errors
  }
}

interface LengthPickerProps {
  value: DepthChoice;
  onChange: (next: DepthChoice) => void;
  disabled?: boolean;
  className?: string;
}

export function LengthPicker({ value, onChange, disabled = false, className }: LengthPickerProps) {
  return (
    <div
      className={cn('inline-flex flex-wrap items-center gap-1 rounded-xl border border-white/10 bg-black/40 p-1', className)}
      role="group"
      aria-label="Prompt length"
    >
      <span className="px-2 text-[11px] font-mono text-zinc-400 select-none">Length:</span>
      {DEPTH_OPTIONS.map((opt) => {
        const active = value === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            disabled={disabled}
            aria-pressed={active}
            title={opt.hint}
            onClick={() => onChange(opt.id)}
            className={cn(
              'px-2.5 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-copper-400 disabled:opacity-50',
              active
                ? 'bg-copper-500/20 text-copper-200 border border-copper-400/40'
                : 'text-zinc-400 hover:text-white hover:bg-white/[0.06] border border-transparent'
            )}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
