import { LOGO_BOX, LOGO_PATH } from '../brand/logo';
import { SIZE } from '../sites/place';
import { outer } from '../strings/en';
import css from './button.css?inline';
import { createLayer, picture } from './shadow';

export interface PageButton {
  /** What stands in the page. */
  readonly host: HTMLElement;
  show(x: number, y: number): void;
  hide(): void;
  /** `full`: there is text in the box. `busy`: the panel is writing for this box. */
  set(state: { full?: boolean; busy?: boolean }): void;
  remove(): void;
}

/** Events that belong to the button alone. Many sites close or focus something when a person clicks elsewhere. */
const OWN = ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'contextmenu', 'keydown', 'keyup', 'keypress'];

/** The small button next to the text box. Plain elements, because React has no place in somebody else's page. */
export function createButton({ onPress, onHide }: { onPress(): void; onHide(): void }): PageButton {
  const { host, root } = createLayer('bedrock-button', css);
  Object.assign(host.style, { left: '0', top: '0', width: `${SIZE}px`, height: `${SIZE}px`, visibility: 'hidden' });

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'button';
  button.setAttribute('aria-label', outer.write);
  // What the mouse shows stands on the pictures and not on the button, because screen readers would say it twice there
  const hint = document.createElement('span');
  hint.title = outer.write;
  hint.setAttribute('aria-hidden', 'true');
  hint.append(
    picture('mark', LOGO_BOX, ['path', { d: LOGO_PATH, fill: 'currentColor' }]),
    picture('wait', '0 0 24 24', ['circle', { cx: '12', cy: '12', r: '9', fill: 'none', stroke: 'currentColor', 'stroke-width': '3', opacity: '0.25' }], ['path', { d: 'M21 12a9 9 0 0 0-9-9', fill: 'none', stroke: 'currentColor', 'stroke-width': '3', 'stroke-linecap': 'round' }]),
  );
  button.append(hint);
  root.append(button);

  let menu: HTMLElement | null = null;
  const closeMenu = (focus = false) => {
    menu?.remove();
    menu = null;
    document.removeEventListener('pointerdown', closeFromPage, true);
    if (focus) button.focus({ preventScroll: true });
  };
  const closeFromPage = (event: Event) => {
    if (event.target !== host) closeMenu();
  };
  const openMenu = () => {
    closeMenu();
    menu = document.createElement('div');
    menu.className = 'menu';
    menu.setAttribute('role', 'menu');
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'item';
    item.setAttribute('role', 'menuitem');
    item.textContent = outer.hide;
    item.addEventListener('click', (event) => {
      if (!event.isTrusted) return;
      closeMenu();
      onHide();
    });
    menu.append(item);
    const { left, top } = host.getBoundingClientRect();
    // On the side with more room
    menu.style.setProperty(top > 70 ? 'bottom' : 'top', `${SIZE + 6}px`);
    menu.style.setProperty(left > 180 ? 'right' : 'left', '0');
    root.append(menu);
    item.focus({ preventScroll: true });
    document.addEventListener('pointerdown', closeFromPage, true);
  };

  for (const type of OWN) root.addEventListener(type, (event) => event.stopPropagation());
  // Otherwise the cursor would leave the text box
  root.addEventListener('mousedown', (event) => event.preventDefault());
  root.addEventListener('keydown', (event) => {
    if (menu && event instanceof KeyboardEvent && event.key === 'Escape') closeMenu(true);
  });
  button.addEventListener('click', (event) => {
    // A script in the page can send a click too, but the browser marks those of a person
    if (!event.isTrusted) return;
    closeMenu();
    onPress();
  });
  button.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    if (event.isTrusted) openMenu();
  });

  return {
    host,
    show(x, y) {
      // Frameworks sometimes clear everything they do not know
      if (!host.isConnected) document.documentElement.append(host);
      Object.assign(host.style, { transform: `translate(${Math.round(x)}px, ${Math.round(y)}px)`, visibility: 'visible' });
    },
    hide() {
      if (host.style.visibility === 'hidden') return;
      closeMenu();
      host.style.visibility = 'hidden';
    },
    set({ full, busy }) {
      if (full !== undefined) button.classList.toggle('full', full);
      if (busy !== undefined) {
        button.classList.toggle('busy', busy);
        button.setAttribute('aria-busy', String(busy));
      }
    },
    remove() {
      closeMenu();
      host.remove();
    },
  };
}
