import type { Store } from '../lib/store';
import type { Settings } from '../storage/settings';

/** Puts the chosen look on the page. The style sheets read it from there. */
export function followLook(settings: Store<Settings>): void {
  const system = matchMedia('(prefers-reduced-motion: reduce)');
  const apply = () => {
    const { background, textSize, reduceMotion } = settings.get();
    const { dataset } = document.documentElement;
    dataset.background = background;
    dataset.text = textSize;
    dataset.motion = reduceMotion || system.matches ? 'less' : 'full';
  };
  system.addEventListener('change', apply);
  settings.subscribe(apply);
  apply();
}

/** The person wants less movement, by the system or by our setting. */
export const lessMotion = (): boolean => document.documentElement.dataset.motion === 'less';
