import { browser } from 'wxt/browser';
import { uuid } from '../lib/uuid';
import type { Capture, CapturedText } from '../messaging/protocol';
import { MessageError, sendToTab } from '../messaging/send';
import { siteOf } from '../sites/hosts';
import { saveLink } from '../storage/links';

interface Place {
  tabId: number;
  windowId: number;
  frameId: number;
  url: string | undefined;
}

const asNobody = (error: unknown) => {
  if (error instanceof MessageError && error.code === 'NOBODY') return 'nobody' as const;
  throw error;
};

/**
 * Asks our script in the page for the text of the box. When there is none yet, it is put in first. That only works on
 * the five sites, or on another page right after the person clicked the toolbar button, the shortcut or the menu.
 * `go`: the person asked for questions about this text, and did not just open the panel. Then the text goes to the
 * server unseen, so it may only come from the box the person means. `guess` is for a text that is shown first.
 */
export async function captureFrom(place: Place, how: { go: true; guess: false } | { go: false; guess: boolean }): Promise<Capture> {
  const { go, guess } = how;
  const ask = () => sendToTab(place.tabId, place.frameId, { type: 'bg/capture', guess });
  let answer = await ask().catch(asNobody);
  let blocked = false;
  if (answer === 'nobody') {
    const file = place.url && siteOf(place.url) ? '/content-scripts/sites.js' : '/content-scripts/generic.js';
    try {
      await browser.scripting.executeScript({ target: { tabId: place.tabId, frameIds: [place.frameId] }, files: [file] });
      answer = await ask().catch(asNobody);
    } catch (error) {
      // Browser pages, the store, PDF files. Said in the panel, so it is not lost
      console.info('This page cannot be read', error instanceof Error ? error.message : error);
      blocked = true;
    }
  }
  return remember(place, answer === 'nobody' ? null : answer.captured, { go, blocked });
}

/** Gives a captured text its number and notes where its box is. */
export async function remember(place: Place, captured: CapturedText | null, about: Pick<Capture, 'go' | 'blocked'>): Promise<Capture> {
  if (captured) await saveLink(captured.fieldId, { tabId: place.tabId, frameId: place.frameId, windowId: place.windowId });
  return { captureId: uuid(), tabId: place.tabId, windowId: place.windowId, captured, ...about };
}
