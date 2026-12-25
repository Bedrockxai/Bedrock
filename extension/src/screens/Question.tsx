import { useEffect, useRef, useState, type KeyboardEvent as KeyPress } from 'react';
import { isNotSure, LIMITS } from '../api/schemas';
import { lessMotion } from '../app/look';
import type { FlowOf } from '../app/state';
import { useApp } from '../app/useApp';
import { Bubble } from '../components/Bubble';
import { Button } from '../components/Button';
import { Composer } from '../components/Composer';
import { OptionRow } from '../components/OptionRow';
import { ProgressBar } from '../components/ProgressBar';
import { Title } from '../components/Title';
import { en } from '../strings/en';
import { FlowBar } from './FlowBar';
import { Frame } from './Frame';

/** Long enough to see what was chosen. */
const SEEN_MS = 180;
const MOVES: Record<string, 1 | -1> = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 };

export function Question({ flow: { idea, mode, questions, answers, index, returnTo, typed } }: { flow: FlowOf<'question'> }) {
  const { panel } = useApp();
  const rows = useRef<(HTMLButtonElement | null)[]>([]);
  const leaving = useRef<ReturnType<typeof setTimeout>>(undefined);
  const question = questions[index];
  const answer = question && answers[question.id];
  /** There is an answer, and the person is not on the way to the next question already. */
  const [settled, setSettled] = useState(answer !== undefined);
  useEffect(() => () => clearTimeout(leaving.current), []);

  const many = question?.kind === 'many';
  const chosen = answer === undefined ? [] : typeof answer === 'string' ? [answer] : answer;
  const listed = question?.options ?? [];
  // Where several can be chosen, the person's own words join the list, so they can be taken back like the others
  const options = many ? [...listed.slice(0, -1), ...chosen.filter((c) => !listed.includes(c)), ...listed.slice(-1)] : listed;
  const words = typed.trim();
  const tooLong = words.length > LIMITS.answer;

  const next = () => panel.send({ type: 'next' });
  const pick = (value: string | string[]) => panel.send({ type: 'pick', value });
  const add = (own: string) => pick([...chosen.filter((c) => !isNotSure(c) && c !== own), own]);
  const choose = (option: string) => {
    if (many) {
      if (chosen.includes(option)) pick(chosen.filter((c) => c !== option));
      else if (isNotSure(option)) pick([option]);
      else add(option);
      return;
    }
    pick(option);
    clearTimeout(leaving.current);
    if (lessMotion()) next();
    else leaving.current = setTimeout(next, SEEN_MS);
  };
  const sendWords = (onward: boolean) => {
    if (tooLong || (!words && !onward)) return;
    if (words && many) {
      add(words);
      panel.send({ type: 'typing', text: '' });
    } else if (words) pick(words);
    if (onward || !many) next();
  };

  // Numbers choose, as long as nobody is writing
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const option = options[Number(e.key) - 1];
      const busy = e.target instanceof Element && e.target.closest('textarea, input, dialog');
      if (!/^[1-9]$/.test(e.key) || option === undefined || busy || e.ctrlKey || e.metaKey || e.altKey) return;
      e.preventDefault();
      choose(option);
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  });

  const at = Math.max(0, options.findIndex((o) => chosen.includes(o)));
  /** Arrow keys move through the list. Where only one can be chosen, they choose it, as in every list of this kind. */
  const move = (e: KeyPress, from: number) => {
    const by = MOVES[e.key];
    if (!by) return;
    e.preventDefault();
    const to = from < 0 ? at : (from + by + options.length) % options.length;
    rows.current[to]?.focus();
    const option = options[to];
    if (many || from < 0 || option === undefined) return;
    pick(option);
    setSettled(true);
  };

  if (!question) return null;
  const onward = many ? chosen.length > 0 || words !== '' : settled || words !== '';
  const last = index === questions.length - 1;
  return (
    <Frame
      top={<FlowBar mode={mode} />}
      dock={
        <>
          <div className="flex items-center justify-between pb-1">
            <Button kind="quiet" className="-ms-3 !px-3" onClick={() => panel.send({ type: 'back' })}>
              {en.question.back}
            </Button>
            {onward ? (
              <Button kind="main" className="!min-h-11 !px-5" disabled={tooLong} onClick={() => sendWords(true)}>
                {returnTo === 'review' ? en.question.done : last ? en.question.last : en.question.next}
              </Button>
            ) : (
              <Button kind="quiet" className="-me-3 !px-3" onClick={() => panel.send({ type: 'skip' })}>
                {en.question.skip}
              </Button>
            )}
          </div>
          <Composer
            // The box has the focus then, and not the heading. So its name has to say all of it
            label={question.kind === 'text' ? `${en.question.count(index + 1, questions.length)}. ${question.text}` : en.question.own}
            autoFocus={question.kind === 'text'}
            placeholder={question.kind === 'text' ? en.question.write : en.question.own}
            value={typed}
            limit={LIMITS.answer}
            sendLabel={en.question.sendOwn}
            onChange={(text) => panel.send({ type: 'typing', text })}
            onSend={() => sendWords(false)}
            left={en.composer.left}
            over={(count) => en.error.messages.TOO_LONG({ count, limit: LIMITS.answer })}
          />
        </>
      }
    >
      <div className="space-y-5 pb-3 pt-3">
        <Bubble text={idea} lines="line-clamp-3" />
        <ProgressBar at={index + 1} of={questions.length} />
        <div data-together className="animate-rise">
          <div onKeyDown={(e) => move(e, -1)}>
            <Title className="text-question">
              {/* With a direction of its own it has no say in where the question starts */}
              <span dir="ltr" className="sr-only">
                {en.question.count(index + 1, questions.length)}.{' '}
              </span>
              {question.text}
            </Title>
          </div>
          {many && <p className="pt-1 text-muted text-sub">{en.question.many}</p>}
          {options.length > 0 && (
            <div role={many ? 'group' : 'radiogroup'} aria-label={question.text} className="space-y-2.5 pt-4">
              {options.map((option, i) => (
                <OptionRow
                  key={option}
                  ref={(row) => {
                    rows.current[i] = row;
                  }}
                  text={option}
                  many={many}
                  checked={chosen.includes(option)}
                  reachable={many || i === at}
                  onChoose={() => choose(option)}
                  onKeyDown={(e) => move(e, i)}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </Frame>
  );
}
