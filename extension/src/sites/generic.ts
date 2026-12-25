import { isSearch, isUsable } from './fields';
import type { SiteAdapter } from './types';

/** Boxes with several lines. An `input` has one and is only used when the person is in it. */
const LARGE = 'textarea, [contenteditable]:not([contenteditable="false"])';

let last: WeakRef<HTMLElement> | null = null;

/** Remembers the box the person was in, so that a click on the toolbar does not lose it. */
export function watchFocus(root: Document): () => void {
  const remember = (event: Event) => {
    const field = editorOf(event.target);
    if (field) last = new WeakRef(field);
  };
  root.addEventListener('focusin', remember, true);
  return () => root.removeEventListener('focusin', remember, true);
}

/** The element that is typed in: focus can be on a part of an editor. */
function editorOf(target: unknown): HTMLElement | null {
  if (!(target instanceof HTMLElement)) return null;
  if (target.matches('textarea, input')) return target;
  const inside = target.closest<HTMLElement>('[contenteditable]:not([contenteditable="false"])');
  if (!inside) return null;
  // The outermost one is the editor
  let top = inside;
  for (let up = inside.parentElement?.closest<HTMLElement>('[contenteditable]'); up && up.getAttribute('contenteditable') !== 'false'; up = up.parentElement?.closest<HTMLElement>('[contenteditable]')) top = up;
  return top;
}

/** Focus inside a web component is reported as focus on the component. */
function focused(root: Document | ShadowRoot): Element | null {
  const active = root.activeElement;
  return active?.shadowRoot ? (focused(active.shadowRoot) ?? active) : active;
}

/** The box the cursor is in, whatever kind it is. */
export const currentField = (root: Document): HTMLElement | null => editorOf(focused(root));

function findField(root: Document): HTMLElement | null {
  const current = currentField(root);
  if (current) return isUsable(current) ? current : null;
  const before = last?.deref();
  if (before?.isConnected && before.ownerDocument === root && isUsable(before)) return before;
  const area = (e: HTMLElement) => {
    const r = e.getBoundingClientRect();
    return r.width * r.height;
  };
  const all = [...root.querySelectorAll<HTMLElement>(LARGE)].filter((e) => isUsable(e) && !isSearch(e));
  return all.length ? all.reduce((big, e) => (area(e) > area(big) ? e : big)) : null;
}

/** Works on any page, but only after the person asked for it. */
export const generic: SiteAdapter = {
  id: 'generic',
  displayName: 'this page',
  rules: [],
  matches: () => true,
  findField,
  findAnchor: () => null,
};
