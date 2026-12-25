import { useState } from 'react';
import { en } from '../strings/en';
import { useShared } from './useApp';

/** Signing in happens on the website. `going`: its page has been opened. */
export function useSignIn(): { going: boolean; start(): void } {
  const { outside, ui } = useShared();
  const [going, setGoing] = useState(false);
  const start = () => {
    outside.signIn().then(
      () => {
        setGoing(true);
        ui.say(en.signIn.going);
      },
      (error: unknown) => {
        console.error('The page for signing in did not open', error instanceof Error ? error.message : error);
        ui.toast(en.signIn.failed);
      },
    );
  };
  return { going, start };
}
