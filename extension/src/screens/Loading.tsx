import { useEffect } from 'react';
import type { FlowOf } from '../app/state';
import { useApp } from '../app/useApp';
import { Bubble } from '../components/Bubble';
import { Button } from '../components/Button';
import { Status } from '../components/Status';
import { Title } from '../components/Title';
import { useAfter, useSteps } from '../lib/hooks';
import { en } from '../strings/en';
import { FlowBar } from './FlowBar';
import { Frame } from './Frame';

export function Loading({ flow: { idea, mode } }: { flow: FlowOf<'loadingQuestions'> }) {
  const { panel, ui } = useApp();
  const [text, detail] = en.loading.steps[useSteps(en.loading.steps.length, 2600)] ?? en.loading.steps[0];
  const slow = useAfter(8000);
  useEffect(() => {
    if (slow) ui.say(en.loading.slow);
  }, [slow, ui]);
  return (
    <Frame
      top={<FlowBar mode={mode} />}
      dock={
        <div className="flex justify-center">
          <Button kind="quiet" onClick={() => panel.send({ type: 'cancel' })}>
            {en.loading.cancel}
          </Button>
        </div>
      }
    >
      <Title hidden>{en.loading.steps[0][0]}</Title>
      <div className="space-y-6 pt-3">
        <Bubble text={idea} />
        <Status text={text} detail={detail} />
        {slow && <p className="animate-fade text-muted text-sub">{en.loading.slow}</p>}
      </div>
    </Frame>
  );
}
