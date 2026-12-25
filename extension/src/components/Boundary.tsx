import { Component, type ReactNode } from 'react';
import { en } from '../strings/en';
import { Button } from './Button';

/** Instead of a blank panel. The draft is in the storage, so reloading brings everything back. */
export function Crashed() {
  return (
    <main className="grid h-full place-content-center gap-5 px-6 text-center">
      <h1 className="font-display text-title font-semibold">{en.error.crashed}</h1>
      <Button kind="main" onClick={() => location.reload()}>
        {en.error.reload}
      </Button>
    </main>
  );
}

/** Catches a fault in one screen, so that it does not take the whole panel with it. */
export class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidCatch(error: unknown) {
    // Not the text of the error: it can hold parts of a prompt
    console.error('A screen failed', error instanceof Error ? error.name : typeof error);
  }

  override render() {
    return this.state.failed ? <Crashed /> : this.props.children;
  }
}
