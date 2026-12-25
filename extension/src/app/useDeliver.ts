import { useState } from 'react';
import { en } from '../strings/en';
import { useApp } from './useApp';

export type Trouble = 'INSERT_FAILED' | 'FIELD_GONE';

/** Brings the prompt to where the person wants it: into the page, or into the clipboard. */
export function useDeliver(prompt: string, idea: string) {
  const { panel, ui, outside } = useApp();
  const [trouble, setTrouble] = useState<Trouble | null>(null);

  /** Any part of the text. */
  const copyText = async (text: string): Promise<boolean> => {
    const worked = await outside.copy(text);
    if (worked) ui.say(en.result.copied);
    else ui.toast(en.result.copyFailed, { ms: 8000 });
    return worked;
  };

  const copy = async (): Promise<boolean> => {
    const worked = await copyText(prompt);
    if (worked) {
      panel.copied();
      setTrouble(null);
    }
    return worked;
  };

  const insert = async (force = false): Promise<void> => {
    ui.dropToast();
    const status = await panel.insert(force);
    setTrouble(status === 'missing' ? 'FIELD_GONE' : status === 'failed' ? 'INSERT_FAILED' : null);
    if (status === 'inserted') ui.toast(en.result.inserted, { ms: 10_000, action: { label: en.result.undo, run: () => void undo() } });
    if (status === 'changed') ui.ask({ title: en.result.changed, yes: en.result.replace, no: en.result.copyInstead, onYes: () => void insert(true), onNo: () => void copy() });
  };

  const undo = async (force = false): Promise<void> => {
    ui.dropToast();
    const status = await panel.undo(force);
    if (status === 'inserted') ui.toast(en.result.restored);
    else if (status === 'changed') ui.ask({ title: en.result.changedUndo, yes: en.result.putBack, no: en.result.keepPage, onYes: () => void undo(true) });
    // What the person wrote must not be lost, whatever the page does
    else ui.toast(en.result.undoFailed, { ms: 10_000, action: { label: en.result.copyIdea, run: () => void copyText(idea) } });
  };

  return { trouble, copy, copyText, insert, undo };
}
export type Deliver = ReturnType<typeof useDeliver>;
