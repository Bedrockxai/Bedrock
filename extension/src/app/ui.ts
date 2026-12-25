import type { Question } from '../components/Ask';
import type { ToastText } from '../components/Toast';
import { createStore } from '../lib/store';
import { en } from '../strings/en';
import { prepare, type PageName } from './pages';

/** What covers the flow. The flow itself stays as it is underneath. */
export type View = 'flow' | PageName;

export interface UiState {
  view: View;
  toast: ToastText | null;
  /** Read out by screen readers. The number makes the same words count again. */
  said: { id: number; text: string };
  /** Has to be answered before anything else. */
  question: Question | null;
}

/** The parts of the screen that no draft has to remember. */
export function createUi() {
  const state = createStore<UiState>({ view: 'flow', toast: null, said: { id: 0, text: '' }, question: null });
  const patch = (change: Partial<UiState>) => state.set({ ...state.get(), ...change });
  let count = 0;
  const say = (text: string) => patch({ said: { id: ++count, text } });
  const toast = (text: string, { ms = 4000, ...rest }: Partial<Pick<ToastText, 'action' | 'ms'>> = {}) => {
    patch({ toast: { id: ++count, text, ms, ...rest } });
    say(text);
  };
  return {
    state,
    say,
    toast,
    /** Back to the flow, at once. */
    back: () => patch({ view: 'flow', toast: null }),
    open(page: PageName) {
      prepare(page).then(
        () => patch({ view: page, toast: null }),
        (error: unknown) => {
          console.error('The page could not be loaded', error);
          toast(en.error.messages.UNKNOWN());
        },
      );
    },
    ask: (question: Question | null) => patch({ question }),
    /** Without a number: whatever is there. */
    dropToast(id?: number) {
      if (id === undefined || state.get().toast?.id === id) patch({ toast: null });
    },
  };
}
export type Ui = ReturnType<typeof createUi>;
