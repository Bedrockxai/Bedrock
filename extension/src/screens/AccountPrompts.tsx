import { useCallback, useEffect, useRef, useState } from 'react';
import type { Kept } from '../api/prompts';
import type { Recent as Prompt } from '../app/state';
import { useApp } from '../app/useApp';
import { Button } from '../components/Button';
import { Notice } from '../components/Notice';
import { Status } from '../components/Status';
import { now } from '../lib/clock';
import { when } from '../lib/days';
import { en } from '../strings/en';
import { PromptItem } from './PromptItem';
import { PromptSheet } from './PromptSheet';

const titleOf = ({ title }: Kept): string => title || en.recent.untitled;

interface Props {
  /** What the person is looking for, in small letters. */
  words: string;
  /** Nothing on this device fits the words. */
  alone: boolean;
  onOpen(prompt: Prompt): void;
  onCopy(text: string): void;
}

/** The prompts in the person's account. They stay there, and here they can be opened, copied and deleted. */
export function AccountPrompts({ words, alone, onOpen, onCopy }: Props) {
  const { library, ui } = useApp();
  const [all, setAll] = useState<Kept[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [picked, setPicked] = useState<Kept | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(
    (after: string | null) => {
      setState('loading');
      library.list(after).then(
        (page) => {
          setAll((old) => [...old, ...page.items.filter(({ id }) => !old.some((o) => o.id === id))]);
          setNext(page.next);
          setState('ready');
        },
        (error: unknown) => {
          console.warn('The prompts in the account could not be loaded', error instanceof Error ? error.message : error);
          setState('failed');
        },
      );
    },
    [library],
  );
  useEffect(() => load(null), [load]);

  /** The one the person is waiting for. After another press, or on another page, it does not matter any more. */
  const wanted = useRef<string | null>(null);
  useEffect(
    () => () => {
      wanted.current = null;
    },
    [],
  );
  const want = (id: string | null) => {
    wanted.current = id;
    setBusy(id);
  };
  /** The list comes without the texts, so this one is fetched first. */
  const withText = ({ id }: Kept, then: (text: string) => void) => {
    want(id);
    library.read(id).then(
      (text) => {
        if (wanted.current !== id) return;
        want(null);
        then(text);
      },
      (error: unknown) => {
        console.warn('A prompt could not be loaded', error instanceof Error ? error.message : error);
        if (wanted.current !== id) return;
        want(null);
        ui.toast(en.recent.openFailed);
      },
    );
  };
  const open = (kept: Kept) => withText(kept, (prompt) => onOpen({ id: kept.id, at: kept.at, idea: titleOf(kept), mode: kept.mode, prompt, ending: 'finished' }));
  const remove = ({ id }: Kept) =>
    ui.ask({
      title: en.recent.askRemove,
      body: en.recent.askRemoveAccount,
      yes: en.recent.yes,
      no: en.recent.no,
      danger: true,
      onYes: () => {
        library.remove(id).then(
          () => {
            setAll((list) => list.filter((p) => p.id !== id));
            ui.toast(en.recent.removed);
            document.querySelector('h1')?.focus();
          },
          (error: unknown) => {
            console.warn('A prompt could not be deleted', error instanceof Error ? error.message : error);
            ui.toast(en.recent.removeFailed);
          },
        );
      },
    });

  const time = now();
  const found = all.filter((p) => [titleOf(p), en.modes.names[p.mode]].some((text) => text.toLowerCase().includes(words)));
  return (
    <section className="space-y-2 border-t border-line pb-5 pt-5">
      <h2 className="px-3 text-muted font-medium text-ink">{en.recent.account}</h2>
      {found.length > 0 && (
        <ul>
          {found.map((p) => (
            <PromptItem key={p.id} title={titleOf(p)} detail={`${en.modes.names[p.mode]} · ${when(p.at, time)}`} busy={busy === p.id} onOpen={() => open(p)} onOptions={() => setPicked(p)} />
          ))}
        </ul>
      )}
      {state === 'loading' && (
        <div className="px-3 py-2">
          <Status text={en.recent.accountLoading} />
        </div>
      )}
      {state === 'failed' && <Notice bad text={en.recent.accountFailed} action={{ label: en.recent.again, run: () => load(next) }} />}
      {state === 'ready' && !all.length && <p className="px-3 text-body text-sub">{en.recent.accountEmpty}</p>}
      {state === 'ready' && all.length > 0 && !found.length && alone && <p className="px-3 text-body text-sub">{en.recent.nothing}</p>}
      {state === 'ready' && next && (
        <Button className="w-full" onClick={() => load(next)}>
          {en.recent.more}
        </Button>
      )}
      {picked && <PromptSheet onOpen={() => open(picked)} onCopy={() => withText(picked, onCopy)} onRemove={() => remove(picked)} onClose={() => setPicked(null)} />}
    </section>
  );
}
