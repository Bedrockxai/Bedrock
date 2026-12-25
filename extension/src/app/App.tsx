import { Ask } from '../components/Ask';
import { Boundary } from '../components/Boundary';
import { assertNever } from '../lib/assertNever';
import { Answer } from '../screens/Answer';
import { ErrorScreen } from '../screens/ErrorScreen';
import { Home } from '../screens/Home';
import { Interrupted } from '../screens/Interrupted';
import { Loading } from '../screens/Loading';
import { Question } from '../screens/Question';
import { Refused } from '../screens/Refused';
import { Review } from '../screens/Review';
import { SignIn } from '../screens/SignIn';
import { SIGN_IN } from '../config';
import { en } from '../strings/en';
import { Overlays } from './Overlays';
import { pageOf } from './pages';
import type { Flow } from './state';
import { useApp, useStore } from './useApp';

function Screen({ flow }: { flow: Flow }) {
  switch (flow.screen) {
    case 'home':
      return <Home flow={flow} />;
    case 'loadingQuestions':
      return <Loading flow={flow} />;
    case 'refused':
      return <Refused flow={flow} />;
    case 'question':
      return <Question key={flow.index} flow={flow} />;
    case 'review':
      return <Review flow={flow} />;
    case 'writing':
    case 'result':
    case 'refining':
      return <Answer flow={flow} />;
    case 'interrupted':
      return <Interrupted flow={flow} />;
    case 'error':
      return SIGN_IN && flow.error.code === 'SIGNED_OUT' ? <SignIn flow={flow} /> : <ErrorScreen flow={flow} />;
    default:
      return assertNever(flow);
  }
}

/** Writing and result are one screen. A new key here would throw away where the person has scrolled to. */
const placeOf = ({ screen }: Flow): string => (screen === 'writing' || screen === 'refining' ? 'result' : screen);

export function App() {
  const { panel, ui } = useApp();
  const { flow, waiting } = useStore(panel.state);
  const { view } = useStore(ui.state);
  // Without a prompt there is nothing to export, and an empty panel is the one thing that must not happen
  const Page = view === 'flow' || (view === 'export' && flow.screen !== 'result') ? null : pageOf(view);
  return (
    <>
      <Boundary key={Page ? view : placeOf(flow)}>{Page ? <Page /> : <Screen flow={flow} />}</Boundary>
      {waiting && <Ask title={en.startNew.title} body={en.startNew.fromPage} yes={en.startNew.yes} no={en.startNew.no} onYes={() => panel.decide(true)} onNo={() => panel.decide(false)} onClose={() => panel.decide(false)} />}
      <Overlays />
    </>
  );
}
