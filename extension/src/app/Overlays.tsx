import { Ask } from '../components/Ask';
import { useShared, useStore } from './useApp';

/** What lies over every screen: a question of the app, and the words for screen readers. */
export function Overlays() {
  const { ui } = useShared();
  const { said, question } = useStore(ui.state);
  // Closed first, because the answer can lead to another question
  const answer = (then?: () => void) => () => {
    ui.ask(null);
    then?.();
  };
  return (
    <>
      {question && <Ask {...question} onYes={answer(question.onYes)} onNo={answer(question.onNo)} onClose={answer()} />}
      {/* What happened, when nothing on the screen has the focus */}
      <div role="status" className="sr-only">
        <span key={said.id}>{said.text}</span>
      </div>
    </>
  );
}
