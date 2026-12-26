import { useState } from 'react';
import { ThumbsUp, ThumbsDown } from 'lucide-react';
import { rateGeneration, type RatingReason } from '../../lib/api';
import { cn } from '../../lib/utils';

const REASON_LABELS: ReadonlyArray<{ id: RatingReason; label: string }> = [
  { id: 'ignored_my_answer', label: 'Ignored my answer' },
  { id: 'too_generic', label: 'Too generic' },
  { id: 'too_long', label: 'Too long' },
  { id: 'too_short', label: 'Too short' },
  { id: 'wrong_facts', label: 'Wrong facts' },
  { id: 'not_what_i_meant', label: 'Not what I meant' },
];

interface RatingBarProps {
  generationId?: string;
}

export function RatingBar({ generationId }: RatingBarProps) {
  const [hidden, setHidden] = useState(false);
  const [sent, setSent] = useState(false);
  const [showReasons, setShowReasons] = useState(false);
  const [selected, setSelected] = useState<RatingReason[]>([]);
  const [busy, setBusy] = useState(false);

  if (!generationId || hidden) return null;

  const submit = async (rating: 'up' | 'down', reasons: RatingReason[] = []) => {
    setBusy(true);
    try {
      const res = await rateGeneration(generationId, rating, reasons);
      if (res.unavailable) {
        setHidden(true);
        return;
      }
      setSent(true);
      setShowReasons(false);
    } catch {
      // Quietly avoid nagging the user if a rating fails
    } finally {
      setBusy(false);
    }
  };

  const toggleReason = (id: RatingReason) => {
    setSelected((prev) => {
      if (prev.includes(id)) return prev.filter((r) => r !== id);
      if (prev.length >= 3) return prev;
      return [...prev, id];
    });
  };

  if (sent) {
    return (
      <div className="mt-8 pt-4 border-t border-white/10 text-xs font-mono text-zinc-400" role="status">
        Thanks
      </div>
    );
  }

  return (
    <div className="mt-8 pt-4 border-t border-white/10" data-testid="rating-bar">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={busy}
          aria-label="Thumbs up"
          onClick={() => void submit('up')}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-zinc-300 hover:text-emerald-300 bg-white/[0.04] hover:bg-emerald-500/10 border border-white/10 hover:border-emerald-400/30 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-copper-400 disabled:opacity-50"
        >
          <ThumbsUp className="w-3.5 h-3.5" aria-hidden={true} />
        </button>
        <button
          type="button"
          disabled={busy}
          aria-label="Thumbs down"
          aria-expanded={showReasons}
          onClick={() => setShowReasons((prev) => !prev)}
          className={cn(
            'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-copper-400 disabled:opacity-50',
            showReasons
              ? 'text-white bg-white/10 border-white/25'
              : 'text-zinc-300 hover:text-zinc-100 bg-white/[0.04] hover:bg-white/[0.09] border-white/10'
          )}
        >
          <ThumbsDown className="w-3.5 h-3.5" aria-hidden={true} />
        </button>
      </div>

      {showReasons && (
        <div className="mt-3 space-y-2.5">
          <div className="flex flex-wrap gap-2">
            {REASON_LABELS.map((r) => {
              const active = selected.includes(r.id);
              return (
                <button
                  key={r.id}
                  type="button"
                  disabled={busy}
                  aria-pressed={active}
                  onClick={() => toggleReason(r.id)}
                  className={cn(
                    'px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-copper-400 disabled:opacity-50',
                    active
                      ? 'bg-copper-500/20 text-copper-200 border-copper-400/40'
                      : 'bg-white/[0.04] text-zinc-300 hover:text-white border-white/10 hover:bg-white/[0.09]'
                  )}
                >
                  {r.label}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => void submit('down', selected)}
            className="px-3.5 py-1.5 rounded-lg text-xs font-semibold text-zinc-950 bg-copper-400 hover:bg-copper-300 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-copper-300 disabled:opacity-50"
          >
            Send
          </button>
        </div>
      )}
    </div>
  );
}
