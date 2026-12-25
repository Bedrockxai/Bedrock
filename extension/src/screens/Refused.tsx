import { explainRefusal } from '../app/explain';
import type { FlowOf } from '../app/state';
import { useApp } from '../app/useApp';
import { Bubble } from '../components/Bubble';
import { Button } from '../components/Button';
import { Title } from '../components/Title';
import { en } from '../strings/en';
import { FlowBar } from './FlowBar';
import { Frame } from './Frame';

/** The server read the idea and will not work on it as it is. Not a fault, and the text is still here. */
export function Refused({ flow: { idea, mode, refusal } }: { flow: FlowOf<'refused'> }) {
  const { panel } = useApp();
  const [title, body] = explainRefusal(refusal, 'idea');
  return (
    <Frame
      top={<FlowBar mode={mode} />}
      dock={
        <div className="flex flex-col gap-2">
          <Button kind="main" onClick={() => panel.send({ type: 'editIdea' })}>
            {en.refusal.edit}
          </Button>
          {refusal.canOverride && <Button onClick={() => panel.send({ type: 'override' })}>{en.refusal.override}</Button>}
        </div>
      }
    >
      <div className="space-y-6 pb-3 pt-3">
        <Bubble text={idea} />
        <div data-together className="animate-rise space-y-2">
          <Title className="text-question">{title}</Title>
          <p className="text-body text-sub">{body}</p>
        </div>
        {refusal.examples.length > 0 && (
          <section className="animate-rise">
            <h2 className="pb-2.5 text-muted font-medium text-sub">{en.refusal.examples}</h2>
            <ul className="space-y-2.5">
              {refusal.examples.map((example) => (
                <li key={example}>
                  <button type="button" onClick={() => panel.send({ type: 'editIdea', text: example })} className="w-full rounded-2xl bg-card px-4 py-3.5 text-start text-body transition-colors duration-fast hover:bg-raised">
                    {example}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </Frame>
  );
}
