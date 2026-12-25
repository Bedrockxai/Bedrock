import { useDeferredValue, useEffect, useRef, useState } from 'react';
import { ArrowDown } from 'lucide-react';
import type { FlowOf } from '../app/state';
import { useApp } from '../app/useApp';
import { useDeliver } from '../app/useDeliver';
import { Bubble } from '../components/Bubble';
import { Hint } from '../components/IconButton';
import { Markdown } from '../components/Markdown';
import { Notice } from '../components/Notice';
import { Status } from '../components/Status';
import { Title } from '../components/Title';
import { useFollow } from '../lib/follow';
import { useSteps } from '../lib/hooks';
import { en } from '../strings/en';
import { FlowBar } from './FlowBar';
import { Frame } from './Frame';
import { ResultDock } from './ResultDock';
import { ResultTools } from './ResultTools';

function Progress({ flow }: { flow: FlowOf<'writing'> }) {
  const [first, second] = en.writing.steps;
  const steps = [flow.questions.length ? first : en.writing.clear, second];
  const [text, detail] = steps[useSteps(steps.length, 2600)] ?? second;
  if (flow.checking) return <Status text={en.writing.checking} />;
  return flow.partial ? <Status text={en.writing.title} /> : <Status text={text} detail={detail} />;
}

/** The prompt, from its first word to the last change. One screen, so that nothing jumps when the writing ends. */
export function Answer({ flow }: { flow: FlowOf<'writing' | 'result' | 'refining'> }) {
  const { panel, ui } = useApp();
  const scroll = useRef<HTMLElement>(null);
  const before = useRef<string>(undefined);
  const [plain, setPlain] = useState(false);
  const writing = flow.screen === 'writing';
  const text = writing ? flow.partial : flow.prompt;
  // Drawing a lot of new text takes a moment, so it is done in small steps, and a click never has to wait for it
  const shown = useDeferredValue(text);
  const { away, jump } = useFollow(scroll, writing, shown);
  const deliver = useDeliver(text, flow.idea);
  const copyPart = useRef(deliver.copyText);

  // The text itself is not read out while it arrives, only that it starts and that it is ready
  useEffect(() => {
    const was = before.current;
    if (was === flow.screen) return;
    before.current = flow.screen;
    if (flow.screen === 'writing') ui.say(en.writing.title);
    else if (flow.screen === 'refining') ui.say(en.result.changing);
    else if (was && !flow.problem && !flow.refusal) ui.say(was === 'refining' ? `${en.result.ready}. ${flow.summary}` : { finished: en.result.ready, stopped: en.result.stopped, cutOff: en.result.cutOff }[flow.ending]);
  }, [flow, ui]);

  return (
    <Frame
      top={<FlowBar mode={flow.mode} />}
      scroll={scroll}
      above={
        away && (
          <button type="button" onClick={jump} className="flex min-h-11 animate-fade items-center gap-1.5 rounded-full bg-high px-4 text-muted font-medium shadow-lg shadow-black/40">
            <ArrowDown size={16} aria-hidden="true" />
            {en.writing.latest}
          </button>
        )
      }
      dock={
        writing ? (
          <div className="flex flex-col items-center gap-3">
            {flow.stalled && (
              <div className="w-full">
                <Notice text={en.writing.stalled} action={{ label: en.writing.again, run: () => panel.send({ type: 'again' }) }} />
              </div>
            )}
            <button type="button" aria-label={en.writing.stop} onClick={() => panel.stop()} className="size-[3.25rem] rounded-full bg-accent transition duration-fast ease-out hover:brightness-[1.06] active:scale-[0.96]">
              <Hint text={en.writing.stop}>
                <span className="size-3.5 rounded bg-on-accent forced-colors:bg-[ButtonText]" />
              </Hint>
            </button>
          </div>
        ) : (
          <ResultDock flow={flow} deliver={deliver} />
        )
      }
    >
      <Title key={writing ? 'writing' : 'result'} hidden>
        {writing ? en.writing.title : en.result.title}
      </Title>
      <div className="sticky top-0 z-10 -mx-4 flex min-h-[3.25rem] shrink-0 items-center bg-bg px-4">
        {writing ? <Progress flow={flow} /> : flow.screen === 'refining' ? <Status text={en.result.changing} detail={en.result.changingDetail} /> : <ResultTools flow={flow} deliver={deliver} plain={plain} onPlain={setPlain} />}
      </div>
      <div className="space-y-5 pb-4 pt-1">
        <Bubble text={flow.idea} lines="line-clamp-3" />
        {plain && !writing ? <pre className="whitespace-pre-wrap font-mono text-small text-text [overflow-wrap:anywhere]">{shown}</pre> : <Markdown text={shown} onCopy={copyPart.current} />}
      </div>
    </Frame>
  );
}
