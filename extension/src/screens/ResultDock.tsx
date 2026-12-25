import { useRef } from 'react';
import { Check, Copy, Square } from 'lucide-react';
import { LIMITS } from '../api/schemas';
import { explain, explainRefusal } from '../app/explain';
import type { FlowOf } from '../app/state';
import { useApp, useStore } from '../app/useApp';
import type { Deliver } from '../app/useDeliver';
import { useSignIn } from '../app/useSignIn';
import { Button } from '../components/Button';
import { Composer } from '../components/Composer';
import { Hint } from '../components/IconButton';
import { Notice } from '../components/Notice';
import { useBriefly, useClock } from '../lib/hooks';
import { en } from '../strings/en';
import { SIGN_IN } from '../config';

type Flow = FlowOf<'result' | 'refining'>;

/** One word about this prompt, the most important one first. */
function Word({ flow, deliver, onActed }: { flow: Flow; deliver: Deliver; onActed(): void }) {
  const { panel, ui, outside } = useApp();
  const { problem, refusal, ending, summary, earlier, opened } = flow;
  const time = useClock(problem?.retryAt);
  const signIn = useSignIn();
  // What it says goes away with the press, and the focus must not go with it
  const then = (act: () => unknown) => () => {
    act();
    onActed();
  };
  if (deliver.trouble === 'INSERT_FAILED') return <Notice bad text={en.error.messages.INSERT_FAILED()} action={{ label: en.result.copyPrompt, run: then(deliver.copy) }} />;
  if (deliver.trouble) return <Notice bad text={en.error.messages.FIELD_GONE()} />;
  if (flow.screen === 'refining') return null;
  if (refusal) return <Notice bad text={explainRefusal(refusal, 'change').join('. ')} />;

  // After a change that did not work, the words of the person are still in the box
  const change = flow.instruction.trim() !== '';
  if (problem) {
    const { code, count, limit } = problem;
    if (code === 'SIGNED_OUT') {
      const [text, label, run] = SIGN_IN ? [signIn.going ? en.signIn.going : explain(problem, time), en.signIn.go, signIn.start] : [explain(problem, time), en.menu.web, () => void outside.openWeb('/')];
      return <Notice bad text={text} action={{ label, run }} />;
    }
    const words = !change ? explain(problem, time) : code === 'CUT_OFF' ? en.error.changeCutOff : code === 'TOO_LONG' && count && limit === LIMITS.prompt ? en.error.promptTooLong(count, limit) : `${explain(problem, time)} ${en.error.kept}`;
    const again = { label: change ? en.error.again : en.result.again, run: then(() => panel.send({ type: change ? 'change' : 'write' })), disabled: problem.retryAt !== undefined && time < problem.retryAt };
    const action = code === 'QUOTA' && problem.plans ? { label: en.error.plans, run: () => void outside.openWeb('/pricing') } : code === 'TOO_LONG' || (code === 'CUT_OFF' && change) ? null : again;
    return <Notice bad text={words} {...(action ? { action } : {})} />;
  }
  if (ending !== 'finished') return <Notice text={ending === 'stopped' ? en.result.stopped : en.result.cutOff} {...(opened ? {} : { action: { label: en.result.again, run: () => panel.send({ type: 'write' }) } })} />;
  if (!earlier.length) return null;
  const undoChange = () => {
    panel.send({ type: 'undoChange' });
    ui.say(en.result.changeUndone);
  };
  return <Notice text={summary || en.result.changedNow} action={{ label: en.result.undoChange, run: then(undoChange) }} />;
}

/** What can be done with the finished prompt. */
export function ResultDock({ flow, deliver }: { flow: Flow; deliver: Deliver }) {
  const { panel } = useApp();
  const { target, inserted } = useStore(panel.state);
  const [copied, showCopied] = useBriefly();
  const box = useRef<HTMLTextAreaElement>(null);
  const changing = flow.screen === 'refining';
  const canInsert = target?.canInsert === true;
  const copy = () => void deliver.copy().then((worked) => worked && showCopied());
  const copyIcon = copied ? <Check size={18} /> : <Copy size={18} />;
  return (
    <div className="space-y-2.5">
      <Word flow={flow} deliver={deliver} onActed={() => box.current?.focus({ preventScroll: true })} />
      <div className="flex flex-wrap gap-2">
        {canInsert ? (
          <>
            <Button kind="main" className="flex-1" disabled={changing} onClick={(e) => e.isTrusted && void deliver.insert()}>
              {en.result.insert(target.siteName)}
            </Button>
            <Button className="grow-0 max-[256px]:grow !px-5" icon={copyIcon} onClick={copy}>
              {copied ? en.result.copied : en.result.copy}
            </Button>
          </>
        ) : (
          <Button kind="main" className="flex-1" icon={copyIcon} onClick={copy}>
            {copied ? en.result.copied : en.result.copyPrompt}
          </Button>
        )}
      </div>
      {inserted ? <p className="text-center text-small text-sub">{en.result.readIt}</p> : target && !canInsert && <p className="text-center text-small text-sub">{en.result.noInsert(target.siteName)}</p>}
      <Composer
        box={box}
        label={en.result.ask}
        placeholder={en.result.ask}
        value={flow.instruction}
        limit={LIMITS.instruction}
        sendLabel={en.result.apply}
        busy={changing}
        onChange={(text) => panel.send({ type: 'instruction', text })}
        onSend={() => flow.instruction.trim().length <= LIMITS.instruction && panel.send({ type: 'change' })}
        left={en.composer.left}
        over={(count) => en.error.messages.TOO_LONG({ count, limit: LIMITS.instruction })}
        action={
          changing && (
            <button
              type="button"
              aria-label={en.result.cancelChange}
              onClick={() => {
                panel.send({ type: 'cancel' });
                box.current?.focus();
              }}
              className="relative size-9 shrink-0 rounded-full bg-accent text-on-accent before:absolute before:-inset-1 before:content-['']"
            >
              <Hint text={en.result.cancelChange}>
                <Square size={13} fill="currentColor" />
              </Hint>
            </button>
          )
        }
      />
    </div>
  );
}
