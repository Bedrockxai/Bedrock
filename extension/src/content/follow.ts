import { hasText } from '../sites/read';
import { isComposer, isInWindow } from '../sites/fields';
import { currentField } from '../sites/generic';
import { carry, findSpot, type Spot } from '../sites/place';
import type { AnchorPlacement, SiteAdapter } from '../sites/types';
import type { PageButton } from './button';

/** Changes of the page are looked at no more often than this. */
const EVERY_MS = 150;
/** So many looks in a row at something that keeps moving. After that only a new change counts. */
const PATIENCE = 14;

const near = (a: Spot, b: Spot): boolean => a.where === b.where && Math.abs(a.x - b.x) < 1 && Math.abs(a.y - b.y) < 1;

/**
 * Keeps the button next to the text box while the page changes around it. It looks at the page only when something has
 * happened, never at the keys, and only shows the button at a place that has been still for a moment.
 */
export class Follower {
  private readonly adapter: SiteAdapter;
  private readonly button: PageButton;
  /** False: the extension was updated or removed, and this script is a leftover. */
  private readonly alive: () => boolean;
  private readonly stopped = new AbortController();
  private readonly sizes = new ResizeObserver(() => this.grown());
  private readonly changes = new MutationObserver(() => this.soon());
  private anchor: AnchorPlacement | null = null;
  /** Where the card was when the button was placed. */
  private card: DOMRect | null = null;
  private shown: Spot | null = null;
  private seen: Spot | null = null;
  private last: Spot['where'] | null = null;
  private waiting = false;
  private lookedAt = 0;
  private restless = 0;
  /** The box that the button belongs to right now. */
  field: HTMLElement | null = null;

  constructor(adapter: SiteAdapter, button: PageButton, alive: () => boolean) {
    this.adapter = adapter;
    this.button = button;
    this.alive = alive;
  }

  start(): void {
    const { signal } = this.stopped;
    const soon = () => this.soon();
    const quiet = { capture: true, passive: true, signal };
    this.changes.observe(document.documentElement, { childList: true, subtree: true });
    // A click may open a menu without changing the page's structure
    for (const type of ['focusin', 'click', 'transitionend', 'animationend']) document.addEventListener(type, soon, quiet);
    document.addEventListener('visibilitychange', soon, { signal });
    document.addEventListener('scroll', () => this.scrolled(), quiet);
    for (const type of ['resize', 'popstate']) window.addEventListener(type, soon, { signal });
    soon();
  }

  stop(): void {
    this.stopped.abort();
    this.changes.disconnect();
    this.sizes.disconnect();
    this.button.remove();
  }

  /** Looks again, at most once per frame and once in 150 ms. A page that nobody sees has no frames, so it waits by itself. */
  soon(): void {
    this.restless = 0;
    this.plan();
  }

  private plan(): void {
    if (this.waiting) return;
    this.waiting = true;
    setTimeout(() => {
      requestAnimationFrame(() => {
        this.waiting = false;
        if (this.stopped.signal.aborted) return;
        if (!this.alive()) return this.stop();
        this.lookedAt = performance.now();
        this.look();
      });
    }, Math.max(0, EVERY_MS - (performance.now() - this.lookedAt)));
  }

  private look(): void {
    const field = this.pick();
    const anchor = field && this.adapter.findAnchor(field);
    if (field !== this.field || anchor?.element !== this.anchor?.element) this.watch(field, anchor);
    this.anchor = anchor;
    const spot = field && anchor && findSpot(anchor, field, this.button.host, this.last);
    if (field) this.button.set({ full: hasText(field) });
    const still = spot && ((this.shown && near(spot, this.shown)) || (this.seen && near(spot, this.seen)));
    if (still) {
      this.button.show(spot.x, spot.y);
      this.card = anchor.element.getBoundingClientRect();
      this.last = spot.where;
      this.shown = spot;
    } else {
      this.hide();
      // It has moved. Only when it is at the same place next time, the button may come
      if (spot && this.restless++ < PATIENCE) this.plan();
    }
    this.seen = spot;
  }

  /** Mostly it is still the same box, and then nothing has to be searched. */
  private pick(): HTMLElement | null {
    const { field } = this;
    if (field && isComposer(field) && isInWindow(field)) {
      const current = currentField(document);
      if (!current || current === field || !isComposer(current)) return field;
    }
    return this.adapter.findField(document);
  }

  private watch(field: HTMLElement | null, anchor: AnchorPlacement | null): void {
    this.hide();
    this.sizes.disconnect();
    this.field = field;
    if (!field || !anchor) return;
    this.sizes.observe(field);
    // Also what is around the card: when that changes its size, the card moves
    for (let e: HTMLElement | null = anchor.element; e; e = e.parentElement) this.sizes.observe(e);
  }

  private hide(): void {
    this.shown = null;
    this.button.hide();
  }

  /** The box or something around it has another size. The button goes along before the page is drawn. */
  private grown(): void {
    if (this.shown && this.card && this.anchor) {
      const now = this.anchor.element.getBoundingClientRect();
      const spot = carry(this.shown, this.card, now, getComputedStyle(this.anchor.element).direction === 'rtl');
      this.button.show(spot.x, spot.y);
      this.shown = spot;
      this.card = now;
    }
    this.soon();
  }

  /** The browser scrolls faster than a script can follow, so the button goes away until the card rests. */
  private scrolled(): void {
    if (this.shown && this.card && this.anchor) {
      const { x, y } = this.anchor.element.getBoundingClientRect();
      if (x === this.card.x && y === this.card.y) {
        // The chat has moved behind the card. That only matters next to the card
        if (this.shown.where !== 'row') this.soon();
        return;
      }
      this.hide();
    }
    this.soon();
  }
}
