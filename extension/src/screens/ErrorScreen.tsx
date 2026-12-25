import { explain } from '../app/explain';
import type { FlowOf } from '../app/state';
import { useApp, useStore } from '../app/useApp';
import { Bubble } from '../components/Bubble';
import { Button } from '../components/Button';
import { Title } from '../components/Title';
import { useClock } from '../lib/hooks';
import { en } from '../strings/en';
import { FlowBar } from './FlowBar';
import { Frame } from './Frame';

/** Nothing arrived at all. The idea and the answers are still here, and trying again is one press away. */
export function ErrorScreen({ flow: { from, error } }: { flow: FlowOf<'error'> }) {
  const { panel, outside } = useApp();
  const { saved } = useStore(panel.state);
  const time = useClock(error.retryAt);
  const answered = from.screen === 'writing' && from.questions.length > 0;
  const wait = error.retryAt !== undefined && time < error.retryAt;
  const retry = () => panel.send({ type: 'retry' });
  const back = () => panel.send({ type: 'back' });

  const main = {
    // Only where signing in is not possible yet. Otherwise there is a screen for it (SignIn.tsx)
    SIGNED_OUT: { label: en.menu.web, run: () => outside.openWeb('/') },
    QUOTA: error.plans ? { label: en.error.plans, run: () => outside.openWeb('/pricing') } : { label: en.error.again, run: retry },
    TOO_LONG: { label: en.error.shorten, run: back },
    CUT_OFF: { label: en.error.writeAgain, run: retry },
  }[error.code as string] ?? { label: en.error.again, run: retry };

  return (
    <Frame
      top={<FlowBar mode={from.mode} />}
      dock={
        <div className="flex flex-col items-stretch gap-2">
          <Button kind="main" disabled={wait} onClick={main.run}>
            {main.label}
          </Button>
          {main.run !== retry && error.code !== 'TOO_LONG' && <Button onClick={retry}>{en.error.again}</Button>}
          {main.run !== back && (
            <Button kind="quiet" onClick={back}>
              {answered ? en.error.back : en.error.backToIdea}
            </Button>
          )}
        </div>
      }
    >
      <div className="space-y-6 pb-3 pt-3">
        <Bubble text={from.idea} />
        {/* The heading gets the focus, which reads it out once. As an alert it would be read again every second */}
        <div data-together className="animate-rise space-y-2">
          <Title className="text-question">{explain(error, time)}</Title>
          {saved && <p className="text-body text-sub">{answered ? en.error.saved : en.error.savedIdea}</p>}
        </div>
      </div>
    </Frame>
  );
}
