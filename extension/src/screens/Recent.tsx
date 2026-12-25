import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import type { Recent as Prompt } from '../app/state';
import { useApp, useStore } from '../app/useApp';
import { useDeliver } from '../app/useDeliver';
import { now } from '../lib/clock';
import { byDay, when } from '../lib/days';
import { en } from '../strings/en';
import { AccountPrompts } from './AccountPrompts';
import { SubPage } from './Frame';
import { PromptItem } from './PromptItem';
import { PromptSheet } from './PromptSheet';

const has = (prompt: Prompt, words: string): boolean => [prompt.idea, prompt.prompt, en.modes.names[prompt.mode]].some((text) => text.toLowerCase().includes(words));

export default function Recent() {
  const { panel, ui, outside, settings, account } = useApp();
  const { keepDrafts } = useStore(settings);
  const person = useStore(account);
  const { copyText } = useDeliver('', '');
  const [all, setAll] = useState<Prompt[] | null>(null);
  const [typed, setTyped] = useState('');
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
  const copy = (text: string) => void copyText(text).then((worked) => worked && ui.toast(en.result.copied));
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
  const words = typed.trim().toLowerCase();
  const found = words ? all.filter((p) => has(p, words)) : all;
  // With an account there is a second list below, and it says itself when nothing fits
  const nothing = !all.length ? (keepDrafts ? en.recent.empty : en.recent.off) : !found.length && !person ? en.recent.nothing : null;
  return (
    <SubPage title={en.recent.title}>
      {(all.length > 0 || person) && (
        <label className="mb-5 flex min-h-12 items-center gap-2.5 rounded-full border border-line bg-raised px-4 transition-colors duration-fast focus-within:border-mid">
          <Search size={18} aria-hidden="true" className="shrink-0 text-faint" />
          <input type="search" aria-label={en.recent.search} placeholder={en.recent.search} value={typed} onChange={(e) => setTyped(e.target.value)} className="min-w-0 flex-1 bg-transparent text-body text-ink placeholder:text-faint focus-visible:outline-none" />
        </label>
      )}
      {nothing && <p className={`px-6 text-center text-body text-sub ${person ? 'pb-8 pt-3' : 'pt-16'}`}>{nothing}</p>}
      {byDay(found, time).map(({ name, items }) => (
        <section key={name} className="pb-5">
          <h2 className="px-3 pb-1 text-muted font-medium text-sub">{name}</h2>
          <ul>
            {items.map((p) => (
              <PromptItem
                key={p.id}
                title={p.idea}
                detail={[en.modes.names[p.mode], when(p.at, time), ...(p.ending === 'finished' ? [] : [en.recent.partly])].join(' · ')}
                onOpen={() => open(p)}
                onOptions={() => setPicked(p)}
              />
            ))}
          </ul>
        </section>
      ))}
      {person && <AccountPrompts words={words} alone={!found.length} onOpen={open} onCopy={copy} />}
      {picked && <PromptSheet onOpen={() => open(picked)} onCopy={() => copy(picked.prompt)} onRemove={() => remove(picked)} onClose={() => setPicked(null)} />}
    </SubPage>
  );
}
