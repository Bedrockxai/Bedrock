// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createButton, type PageButton } from '../../src/content/button';
import { outer } from '../../src/strings/en';
import { byHand, get, openInsides } from './dom';

const onPress = vi.fn();
const onHide = vi.fn();
let made: PageButton;
let root: ShadowRoot;
const button = () => get<HTMLButtonElement>('.button', root);
const item = () => root.querySelector<HTMLButtonElement>('[role="menuitem"]');
const mouse = (type: string) => new MouseEvent(type, { bubbles: true, cancelable: true, composed: true });
const rightClick = () => button().dispatchEvent(byHand(mouse('contextmenu')));

beforeEach(() => {
  document.body.innerHTML = '<textarea></textarea>';
  const roots = openInsides();
  made = createButton({ onPress, onHide });
  root = roots[0]!;
  made.show(300, 200);
});
afterEach(() => made.remove());

describe('the button in the page', () => {
  it('stands beside the site’s own page, and the site cannot look into it', () => {
    expect(made.host.parentElement).toBe(document.documentElement);
    expect(made.host.shadowRoot).toBeNull();
    expect(made.host.style.transform).toBe('translate(300px, 200px)');
    expect(made.host.style.visibility).toBe('visible');
  });

  it('has a name for screen readers and as a tip', () => {
    expect(outer.write).toBe('Write this with Bedrock');
    expect(button().getAttribute('aria-label')).toBe(outer.write);
    expect(button().querySelector('span')?.title).toBe(outer.write);
    for (const svg of root.querySelectorAll('svg')) expect(svg.getAttribute('aria-hidden')).toBe('true');
  });

  it('works for a person and not for a script in the page', () => {
    button().dispatchEvent(mouse('click'));
    button().click();
    expect(onPress).not.toHaveBeenCalled();
    button().dispatchEvent(byHand(mouse('click')));
    expect(onPress).toHaveBeenCalledOnce();
  });

  it('leaves the cursor in the text box, and the page hears nothing of it', () => {
    const heard = vi.fn();
    for (const type of ['pointerdown', 'mousedown', 'click', 'keydown', 'contextmenu']) document.addEventListener(type, heard, { once: true });
    const down = byHand(mouse('mousedown'));
    button().dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
    button().dispatchEvent(byHand(mouse('click')));
    button().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true }));
    rightClick();
    expect(heard).not.toHaveBeenCalled();
  });

  it('shows whether there is text and whether the panel is writing', () => {
    made.set({ full: true });
    expect(button().classList.contains('full')).toBe(true);
    made.set({ busy: true });
    expect(button().classList.contains('full')).toBe(true);
    expect(button().getAttribute('aria-busy')).toBe('true');
    made.set({ full: false, busy: false });
    expect(button().className).toBe('button');
    expect(button().getAttribute('aria-busy')).toBe('false');
  });

  it('comes back when the site has cleared it away', () => {
    made.host.remove();
    made.show(10, 20);
    expect(made.host.isConnected).toBe(true);
  });

  it('is hidden without leaving the page, so that it can move', () => {
    made.hide();
    expect(made.host.style.visibility).toBe('hidden');
    expect(made.host.isConnected).toBe(true);
    made.remove();
    expect(made.host.isConnected).toBe(false);
  });
});

describe('its menu', () => {
  it('opens with a right click and hides the button on this site', () => {
    expect(item()).toBeNull();
    rightClick();
    expect(item()?.textContent).toBe('Hide on this site');
    item()?.dispatchEvent(mouse('click'));
    expect(onHide).not.toHaveBeenCalled();
    item()?.dispatchEvent(byHand(mouse('click')));
    expect(onHide).toHaveBeenCalledOnce();
    expect(item()).toBeNull();
  });

  it('does not open for a script in the page', () => {
    const event = mouse('contextmenu');
    button().dispatchEvent(event);
    expect(item()).toBeNull();
    expect(event.defaultPrevented).toBe(true);
  });

  it('closes with Escape, with a click elsewhere and with the button', () => {
    rightClick();
    root.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    expect(item()).not.toBeNull();
    root.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(item()).toBeNull();
    expect(root.activeElement).toBe(button());
    rightClick();
    document.body.dispatchEvent(mouse('pointerdown'));
    expect(item()).toBeNull();
    rightClick();
    rightClick();
    expect(root.querySelectorAll('.menu')).toHaveLength(1);
    made.hide();
    expect(item()).toBeNull();
  });

  it('opens to the side with more room', () => {
    const at = (left: number, top: number) => {
      made.host.getBoundingClientRect = () => new DOMRect(left, top, 32, 32);
      rightClick();
      const { style } = get('.menu', root);
      return ['top', 'bottom', 'left', 'right'].filter((side) => style.getPropertyValue(side) !== '');
    };
    expect(at(600, 500)).toEqual(['bottom', 'right']);
    expect(at(20, 10)).toEqual(['top', 'left']);
  });
});
