import { expect } from '@playwright/test';
import { QUESTIONS } from './states.ts';

export type Key = 'Tab' | 'Shift+Tab' | 'Enter' | 'Space' | 'ArrowDown' | 'Escape' | '2';

/** What a person can do and see. Each browser has its own way of doing it, the steps are the same. */
export interface Person {
  press(key: Key): Promise<void>;
  type(text: string): Promise<void>;
  /** What has the focus in the panel. */
  focused(): Promise<string>;
  /** What the panel shows. */
  text(): Promise<string>;
  /** Looks at the whole panel: accessibility, width, movement. */
  check(screen: string): Promise<void>;
  /** The text in the box of the page. */
  page(): Promise<string>;
}

const [where, about, how, never] = QUESTIONS.map((q, i) => ({ heading: `Question ${i + 1} of 4. ${q.text}`, text: q.text }));

/** Goes on with Tab, or back with Shift and Tab, until this has the focus. */
export async function tabTo(person: Person, name: string, key: 'Tab' | 'Shift+Tab' = 'Tab') {
  const passed: string[] = [];
  for (let i = 0; i < 60; i++) {
    const at = await person.focused();
    if (at === name) return;
    passed.push(at);
    await person.press(key);
  }
  throw new Error(`"${name}" cannot be reached with ${key}. Passed: ${[...new Set(passed)].join(' | ')}`);
}
/** What the panel shows first, once it has read the idea. */
export const FIRST = where!.heading;
/** The box of the first screen, with the idea in it. */
export const HOME = 'What do you want to build?';
export const arrives = (person: Person, name: string) => expect.poll(() => person.focused(), { timeout: 8000 }).toBe(name);

/** From the first question to the prompt in the page and back, without the mouse. The keyboard is in the panel already. */
export async function walk(person: Person, site: string, idea: string, written: string) {
  // One answer: Space chooses and moves on
  await person.check('question one');
  await tabTo(person, 'On my phone');
  await person.press('Space');

  // Several answers
  await arrives(person, about!.heading);
  for (const choice of ['Watering', 'Sunlight']) {
    await tabTo(person, choice);
    await person.press('Space');
  }
  await person.check('question many');
  await tabTo(person, 'Next question');
  await person.press('Enter');

  // A number chooses as well
  await arrives(person, how!.heading);
  await person.press('2');

  // Own words
  await arrives(person, never!.heading);
  await person.check('question text');
  await person.type('Send more than one reminder a day');
  await person.press('Enter');

  // Changing one answer comes back here. From the heading, the arrow keys go to the list and move in it
  await arrives(person, 'Ready when you are');
  await person.check('review');
  await tabTo(person, `${where!.text} On my phone. Change the answer`);
  await person.press('Enter');
  await arrives(person, where!.heading);
  await person.press('ArrowDown');
  await person.press('ArrowDown');
  await arrives(person, 'In the browser');
  await tabTo(person, 'Save answer');
  await person.press('Enter');
  await arrives(person, 'Ready when you are');
  await tabTo(person, `${where!.text} In the browser. Change the answer`);
  await tabTo(person, 'Write my prompt');
  await person.press('Enter');

  await arrives(person, 'Your prompt');
  expect(await person.text()).toContain('End of Rulebook');
  await person.check('result');

  // Into the page, and out again
  expect(await person.page()).toBe(idea);
  await tabTo(person, `Insert into ${site}`);
  await person.press('Enter');
  await expect.poll(() => person.text()).toContain('Inserted.');
  expect(await person.page()).toBe(written);
  await person.check('inserted');
  await tabTo(person, 'Undo');
  await person.press('Enter');
  await expect.poll(() => person.text()).toContain('Your text is back');
  expect(await person.page()).toBe(idea);

  // A sheet keeps the focus inside, and gives it back
  await tabTo(person, 'More', 'Shift+Tab');
  await person.press('Enter');
  await arrives(person, 'Edit the original idea');
  await person.check('more');
  await tabTo(person, 'Close');
  await person.press('Escape');
  await arrives(person, 'More');

  // One change, and back
  await tabTo(person, 'Ask for a change');
  await person.type('use Postgres instead of SQLite');
  await person.press('Enter');
  await expect.poll(() => person.text()).toContain('The prompt now follows your wish');
  await person.check('changed');
  await tabTo(person, 'Undo change', 'Shift+Tab');
  await person.press('Enter');
  await expect.poll(() => person.text()).not.toContain('The prompt now follows your wish');
  expect(await person.page()).toBe(idea);
}
