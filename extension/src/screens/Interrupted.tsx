import type { FlowOf } from '../app/state';
import { useApp } from '../app/useApp';
import { useDeliver } from '../app/useDeliver';
import { Button } from '../components/Button';
import { Markdown } from '../components/Markdown';
import { Title } from '../components/Title';
import { uuid } from '../lib/uuid';
import { en } from '../strings/en';
import { FlowBar } from './FlowBar';
import { Frame } from './Frame';

/** The panel was closed in the middle of the writing. Nothing is sent again by itself, because it uses up the allowance. */
export function Interrupted({ flow: { idea, mode, partial } }: { flow: FlowOf<'interrupted'> }) {
  const { panel } = useApp();
  const { copyText } = useDeliver(partial, idea);
  return (
    <Frame
      top={<FlowBar mode={mode} />}
      dock={
        <div className="grid grid-cols-2 gap-2">
          <Button kind="main" className="col-span-2" onClick={() => panel.send({ type: 'write' })}>
            {en.interrupted.again}
          </Button>
          <Button onClick={() => panel.send({ type: 'keep', id: uuid() })}>{en.interrupted.keep}</Button>
          <Button onClick={() => panel.send({ type: 'startOver' })}>{en.interrupted.startOver}</Button>
        </div>
      }
    >
      <div className="animate-rise space-y-5 pb-3 pt-3">
        <div className="space-y-2">
          <Title className="text-question">{en.interrupted.title}</Title>
          <p className="text-body text-sub">{en.interrupted.body}</p>
        </div>
        <Markdown text={partial} onCopy={copyText} />
      </div>
    </Frame>
  );
}
