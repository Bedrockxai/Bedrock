import { useState } from 'react';
import type { Assumption } from '../../lib/api';

interface AssumptionsListProps {
  assumptions: Assumption[];
  isBusy?: boolean;
  onChangeAssumption: (assumption: Assumption, newValue: string) => Promise<void> | void;
}

export function AssumptionsList({
  assumptions,
  isBusy = false,
  onChangeAssumption,
}: AssumptionsListProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');

  if (!assumptions || assumptions.length === 0) return null;

  const submit = async (assumption: Assumption) => {
    const trimmed = draft.trim();
    if (!trimmed) return;
    setEditingId(null);
    setDraft('');
    await onChangeAssumption(assumption, trimmed);
  };

  return (
    <section
      aria-label="Bedrock decided this for you"
      className="mb-6 rounded-2xl border border-white/10 bg-white/[0.03] p-4 sm:p-5 ph-no-capture"
      data-testid="assumptions-list"
    >
      <h3 className="text-xs font-mono uppercase tracking-wider text-zinc-400 mb-3">
        Bedrock decided this for you
      </h3>
      <ul className="space-y-2.5">
        {assumptions.map((item) => {
          const isEditing = editingId === item.id;
          return (
            <li
              key={item.id}
              className="rounded-xl border border-white/[0.07] bg-black/30 px-3 py-2.5"
            >
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
                <p className="text-sm text-zinc-200 leading-snug break-words min-w-0">
                  {item.text}
                </p>
                {!isEditing && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      setEditingId(item.id);
                      setDraft('');
                    }}
                    className="px-2.5 py-1 rounded-lg text-xs font-medium text-copper-300 hover:text-white bg-copper-500/10 hover:bg-copper-500/20 border border-copper-400/25 transition-colors shrink-0 self-start cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-copper-400 disabled:opacity-50"
                  >
                    Change
                  </button>
                )}
              </div>

              {isEditing && (
                <div className="mt-2.5 flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                  <input
                    type="text"
                    value={draft}
                    disabled={isBusy}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void submit(item);
                      } else if (e.key === 'Escape') {
                        setEditingId(null);
                        setDraft('');
                      }
                    }}
                    placeholder="What should Bedrock use instead?"
                    aria-label={`Replacement for assumption: ${item.text}`}
                    autoFocus
                    className="flex-1 min-w-0 bg-black/60 border border-white/15 focus:border-copper-500 rounded-lg px-3 py-1.5 text-sm text-white placeholder:text-zinc-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-copper-400/60"
                  />
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={isBusy || !draft.trim()}
                      onClick={() => void submit(item)}
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold text-zinc-950 bg-copper-400 hover:bg-copper-300 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-copper-300 disabled:opacity-50"
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(null);
                        setDraft('');
                      }}
                      className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-zinc-300 hover:text-white bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-copper-400"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
