import type { SiteId } from '../messaging/protocol';

/** Where the button may go. `src/sites/place.ts` measures whether there is room. */
export interface AnchorPlacement {
  /** The card that the site draws around the box and its own buttons. */
  element: HTMLElement;
  /** `insideEnd`: into the row of the site's own buttons, and next to the card when that is full. `overlay`: always next to the card. */
  position: 'insideEnd' | 'overlay';
  /** The button stays away when the box is narrower than this. */
  minWidth: number;
}

export interface SiteAdapter {
  id: SiteId;
  displayName: string;
  /** The ways to find the box, the best one first. */
  rules: readonly FieldRule[];
  matches(url: URL): boolean;
  /** The main text box of the page, or null. */
  findField(root: Document): HTMLElement | null;
  findAnchor(field: HTMLElement): AnchorPlacement | null;
}

/** One way to find a box. An adapter has several that do not depend on each other. */
export interface FieldRule {
  /** For the test matrix and for finding faults: what this way relies on. */
  description: string;
  selector: string;
  accept(element: HTMLElement): boolean;
}

/** `textarea` and `input` hold plain text. Everything else that can be typed in is a rich editor. */
export type NativeField = HTMLTextAreaElement | HTMLInputElement;

/** Asked by tag name as well: a box from another frame is not an `instanceof` of this frame's class. */
export const isNativeField = (element: Element): element is NativeField =>
  element instanceof HTMLTextAreaElement || element instanceof HTMLInputElement || element.tagName === 'TEXTAREA' || element.tagName === 'INPUT';
