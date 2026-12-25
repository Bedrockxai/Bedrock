/**
 * Moves the keyboard to a part of the panel. The drawer stands in a web page, and there the person may have gone back to
 * typing: then the keyboard stays where it is. The other panels have their own keyboard focus and take it from nobody.
 */
export function takeFocus(element: HTMLElement | null | undefined): void {
  if (window.top === window || document.hasFocus()) element?.focus({ preventScroll: true });
}
