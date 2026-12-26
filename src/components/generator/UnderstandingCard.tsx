import { useState, useEffect } from 'react';
import { Pencil, Check, X } from 'lucide-react';
import type { Understanding } from '../../lib/api';

interface UnderstandingCardProps {
  understanding: Understanding;
  dirty?: boolean;
  onChange: (next: Understanding) => void;
}

const FIELDS: ReadonlyArray<{ key: keyof Understanding; label: string; placeholder: string }> = [
  { key: 'goal', label: 'Goal', placeholder: 'What should be made?' },
  { key: 'audience', label: 'For whom', placeholder: 'Who will use or read this?' },
  { key: 'result', label: 'Result', placeholder: 'What kind of prompt or brief?' },
];

export function UnderstandingCard({ understanding, dirty = false, onChange }: UnderstandingCardProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState<Understanding>(understanding);

  useEffect(() => {
    if (!isEditing) {
      setDraft(understanding);
    }
  }, [understanding, isEditing]);

  const handleSave = () => {
    const normalize = (v: string | null): string | null => {
      const t = (v || '').trim().slice(0, 200);
      return t.length > 0 ? t : null;
    };
    const next: Understanding = {
      goal: normalize(draft.goal),
      audience: normalize(draft.audience),
      result: normalize(draft.result),
    };
    onChange(next);
    setIsEditing(false);
  };

  const handleCancel = () => {
    setDraft(understanding);
    setIsEditing(false);
  };

  return (
    <div
      className="mb-8 rounded-2xl border border-white/10 bg-white/[0.03] p-4 sm:p-5 ph-no-capture"
      data-testid="understanding-card"
    >
      <div className="flex items-start justify-between gap-3 mb-3">
        <div className="min-w-0">
          <h4 className="text-sm font-display font-semibold text-white">
            Here is what I understood
          </h4>
          {dirty && !isEditing && (
            <p className="text-[11px] font-mono text-copper-300 mt-0.5">Edited</p>
          )}
        </div>
        {!isEditing && (
          <button
            type="button"
            onClick={() => {
              setDraft(understanding);
              setIsEditing(true);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-zinc-200 hover:text-white bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 transition-colors shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-copper-400"
          >
            <Pencil className="w-3.5 h-3.5" aria-hidden={true} />
            <span>Edit</span>
          </button>
        )}
      </div>

      {isEditing ? (
        <div className="space-y-3">
          {FIELDS.map(({ key, label, placeholder }) => (
            <label key={key} className="block">
              <span className="block text-xs font-mono text-zinc-400 mb-1">{label}</span>
              <input
                type="text"
                maxLength={200}
                value={draft[key] || ''}
                onChange={(e) => setDraft((prev) => ({ ...prev, [key]: e.target.value }))}
                placeholder={placeholder}
                className="w-full bg-black/50 border border-white/15 focus:border-copper-500 rounded-xl px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-copper-400/60"
              />
            </label>
          ))}
          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={handleCancel}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium text-zinc-300 hover:text-white bg-white/[0.04] hover:bg-white/[0.1] border border-white/10 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-copper-400"
            >
              <X className="w-3.5 h-3.5" aria-hidden={true} />
              <span>Cancel</span>
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold text-zinc-950 bg-copper-400 hover:bg-copper-300 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-copper-300"
            >
              <Check className="w-3.5 h-3.5" aria-hidden={true} />
              <span>Save</span>
            </button>
          </div>
        </div>
      ) : (
        <dl className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
          {FIELDS.map(({ key, label }) => {
            const val = understanding[key];
            return (
              <div key={key} className="min-w-0">
                <dt className="text-[11px] font-mono uppercase tracking-wider text-zinc-500 mb-0.5">{label}</dt>
                <dd className={val ? 'text-zinc-100 break-words leading-snug' : 'text-zinc-500 italic leading-snug'}>
                  {val || 'Not sure yet'}
                </dd>
              </div>
            );
          })}
        </dl>
      )}
    </div>
  );
}
