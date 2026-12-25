import { useEffect, useState } from 'react';
import { Copy, Ellipsis, FolderOpen, Search, Trash2 } from 'lucide-react';
import type { Recent as Prompt } from '../app/state';
import { useApp, useStore } from '../app/useApp';
import { useDeliver } from '../app/useDeliver';
import { IconButton } from '../components/IconButton';
import { Row } from '../components/Row';
import { Sheet } from '../components/Sheet';
import { now } from '../lib/clock';
import { byDay, when } from '../lib/days';
import { en } from '../strings/en';
import { SubPage } from './Frame';

const has = (prompt: Prompt, words: string): boolean => [prompt.idea, prompt.prompt, en.modes.names[prompt.mode]].some((text) => text.toLowerCase().includes(words));

export default function Recent() {
  const { panel, ui, outside, settings } = useApp();
  const { keepDrafts } = useStore(settings);
  const { copyText } = useDeliver('', '');
  const [all, setAll] = useState<Prompt[] | null>(null);
  const [words, setWords] = useState('');
  const [picked, setPicked] = useState<Prompt | null>(null);
  useEffect(() => {
    outside.recents().then(setAll, () => setAll([]));
  }, [outside]);

  const open = (recent: Prompt) => {
    const show = () => {
      panel.send({ type: 'open', recent });
      ui.back();
    };
    if (panel.wouldLose()) ui.ask({ ...en.openOver, onYes: show });
    else show();
  };
  const remove = ({ id }: Prompt) =>
    ui.ask({
      title: en.recent.askRemove,
      body: en.recent.askRemoveBody,
      yes: en.recent.yes,
      no: en.recent.no,
      danger: true,
      onYes: () => {
        void outside.removeRecent(id).then(() => {
          setAll((list) => list?.filter((p) => p.id !== id) ?? null);
          ui.toast(en.recent.removed);
          // The button that had the focus is gone
          document.querySelector('h1')?.focus();
        });
      },
    });

  if (!all) return <SubPage title={en.recent.title}>{null}</SubPage>;
  const time = now();
  const found = words.trim() ? all.filter((p) => has(p, words.trim().toLowerCase())) : all;
  return (
    <SubPage title={en.recent.title}>
      {all.length > 0 && (
        <label className="mb-5 flex min-h-12 items-center gap-2.5 rounded-full border border-line bg-raised px-4 transition-colors duration-fast focus-within:border-mid">
          <Search size={18} aria-hidden="true" className="shrink-0 text-faint" />
          <input type="search" aria-label={en.recent.search} placeholder={en.recent.search} value={words} onChange={(e) => setWords(e.target.value)} className="min-w-0 flex-1 bg-transparent text-body text-ink placeholder:text-faint focus-visible:outline-none" />
        </label>
      )}
      {!found.length && <p className="px-6 pt-16 text-center text-body text-sub">{all.length ? en.recent.nothing : keepDrafts ? en.recent.empty : en.recent.off}</p>}
      {byDay(found, time).map(({ name, items }) => (
        <section key={name} className="pb-5">
          <h2 className="px-3 pb-1 text-muted font-medium text-sub">{name}</h2>
          <ul>
            {items.map((p) => (
              <li key={p.id} className="flex items-center">
                <button type="button" onClick={() => open(p)} className="min-h-[3.75rem] min-w-0 flex-1 rounded-2xl px-3 py-2.5 text-start transition-colors duration-fast hover:bg-card">
                  <span dir="auto" className="line-clamp-2 text-action font-medium [overflow-wrap:anywhere]">
                    {p.idea}
                  </span>
                  <span className="block pt-0.5 text-small text-sub">{[en.modes.names[p.mode], when(p.at, time), ...(p.ending === 'finished' ? [] : [en.recent.partly])].join(' · ')}</span>
                </button>
                <IconButton label={en.recent.options(p.idea.slice(0, 80))} icon={<Ellipsis size={18} />} onClick={() => setPicked(p)} />
              </li>
            ))}
          </ul>
        </section>
      ))}
      {picked && (
        <Sheet title={en.recent.what} onClose={() => setPicked(null)}>
          {(
            [
              [en.recent.open, <FolderOpen key="i" size={20} />, open],
              [en.recent.copy, <Copy key="i" size={20} />, (p: Prompt) => void copyText(p.prompt).then((worked) => worked && ui.toast(en.result.copied))],
              [en.recent.remove, <Trash2 key="i" size={20} />, remove],
            ] as const
          ).map(([title, icon, act]) => (
            <Row
              key={title}
              title={title}
              icon={icon}
              danger={act === remove}
              onClick={() => {
                setPicked(null);
                act(picked);
              }}
            />
          ))}
        </Sheet>
      )}
    </SubPage>
  );
}
