import { useRef } from 'react';
import { LIMITS } from '../api/schemas';
import { explain } from '../app/explain';
import type { FlowOf } from '../app/state';
import { useApp, useStore } from '../app/useApp';
import { Composer } from '../components/Composer';
import { Logo } from '../components/Logo';
import { now } from '../lib/clock';
import { startersFor } from '../lib/starters';
import { en } from '../strings/en';
import { FlowBar } from './FlowBar';
import { Frame } from './Frame';

export function Home({ flow: { draft, mode, asked, problem } }: { flow: FlowOf<'home'> }) {
  const { panel, ui } = useApp();
  const { target, blocked } = useStore(panel.state);
  const box = useRef<HTMLTextAreaElement>(null);
  const send = () => {
    const idea = draft.trim();
    const other = asked && idea && (asked.idea !== idea || asked.mode !== mode);
    if (!other || !Object.keys(asked.answers).length) return panel.send({ type: 'submit' });
    ui.ask({
      title: en.home.askAgain,
      body: en.home.askAgainBody,
      yes: en.home.replaceAnswers,
      no: en.home.keepAnswers,
      onYes: () => panel.send({ type: 'submit' }),
      onNo: () => panel.send({ type: 'keepAnswers' }),
    });
  };
  return (
    <Frame
      top={<FlowBar mode={mode} />}
      dock={
        <Composer
          box={box}
          autoFocus
          label={en.home.title}
          placeholder={en.home.placeholder}
          value={draft}
          limit={LIMITS.idea}
          sendLabel={en.home.send}
          onChange={(text) => panel.send({ type: 'draft', text })}
          onSend={send}
          left={en.composer.left}
          over={(count) => en.error.messages.TOO_LONG({ count, limit: LIMITS.idea })}
          // A text that was too long to be brought over has a length but no words. The box shows its own count for all others
          problem={problem && (problem.code !== 'TOO_LONG' || !draft) ? explain(problem, now()) : null}
          note={target && draft && <span>{en.home.from(target.siteName)}</span>}
        />
      }
    >
      <div className="m-auto grid animate-rise justify-items-center py-6 text-center">
        <Logo size={40} />
        <h1 className="pt-5 font-display text-title font-semibold">{en.home.greeting(new Date(now()).getHours())}</h1>
        <p className="pt-1 text-body text-sub">{en.home.title}</p>
        {blocked && <p className="max-w-72 pt-5 text-muted text-faint">{en.error.messages.PAGE_BLOCKED()}</p>}
      </div>
      {!draft && !asked && (
        <div role="group" aria-label={en.home.starters} className="flex animate-rise flex-wrap gap-2 pb-4">
          {startersFor(en.home.ideas[mode], new Date(now())).map((idea) => (
            <button
              key={idea}
              type="button"
              // It only fills the box. Sending it stays with the person
              onClick={() => {
                panel.send({ type: 'draft', text: idea });
                box.current?.focus();
              }}
              className="min-h-11 rounded-[1.375rem] border border-transparent bg-raised px-4 py-2 text-start text-muted font-medium transition duration-fast ease-out hover:bg-high active:scale-[0.98]"
            >
              {idea}
            </button>
          ))}
        </div>
      )}
    </Frame>
  );
}
