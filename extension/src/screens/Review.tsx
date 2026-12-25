import { Pencil } from 'lucide-react';
import type { FlowOf } from '../app/state';
import { useApp } from '../app/useApp';
import { Bubble } from '../components/Bubble';
import { Button } from '../components/Button';
import { Title } from '../components/Title';
import { en } from '../strings/en';
import { FlowBar } from './FlowBar';
import { Frame } from './Frame';

export function Review({ flow: { idea, mode, questions, answers } }: { flow: FlowOf<'review'> }) {
  const { panel } = useApp();
  return (
    <Frame
      top={<FlowBar mode={mode} />}
      dock={
        <Button kind="main" className="w-full" icon={<Pencil size={18} />} onClick={() => panel.send({ type: 'write' })}>
          {en.review.write}
        </Button>
      }
    >
      <div className="pb-3 pt-3">
        <Bubble text={idea} />
        <div className="flex justify-end pt-1">
          <Button kind="quiet" icon={<Pencil size={15} />} aria-label={en.review.editIdea} onClick={() => panel.send({ type: 'editIdea' })}>
            {en.review.edit}
          </Button>
        </div>
        <div data-together className="animate-rise pt-2">
          <Title>{en.review.title}</Title>
          <p className="pt-1 text-muted text-sub">{en.review.hint}</p>
          <ul className="-mx-3 divide-y divide-line pt-3">
            {questions.map((question, index) => {
              const answer = answers[question.id];
              const text = typeof answer === 'string' ? answer : answer?.join(', ');
              return (
                <li key={question.id}>
                  <button type="button" aria-label={en.review.change(question.text, text ?? en.review.skipped)} onClick={() => panel.send({ type: 'edit', index })} className="block w-full rounded-xl px-3 py-3 text-start transition-colors duration-fast hover:bg-card">
                    <span dir="auto" className="block text-muted text-sub [overflow-wrap:anywhere]">
                      {question.text}
                    </span>
                    <span dir="auto" className={`block whitespace-pre-wrap pt-0.5 text-body [overflow-wrap:anywhere] ${text ? '' : 'text-faint'}`}>
                      {text ?? en.review.skipped}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </Frame>
  );
}
