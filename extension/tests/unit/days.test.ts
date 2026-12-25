import { afterAll, beforeAll, expect, it } from 'vitest';
import { byDay, when } from '../../src/lib/days';
import { startersFor } from '../../src/lib/starters';
import { en } from '../../src/strings/en';

const zone = process.env.TZ;
beforeAll(() => {
  process.env.TZ = 'Europe/Berlin';
});
afterAll(() => {
  if (zone === undefined) delete process.env.TZ;
  else process.env.TZ = zone;
});

const at = (text: string) => new Date(text).getTime();
const names = (now: string, ...times: string[]) => byDay(times.map((t) => ({ at: at(t) })), at(now)).map((g) => [g.name, g.items.length]);

it('gives the days the names people use', () => {
  expect(names('2026-12-25T10:00', '2026-12-25T09:00', '2026-12-25T00:00', '2026-12-24T23:59', '2026-12-24T00:00', '2026-12-23T23:59', '2026-12-18T00:00', '2026-12-17T23:59', '2026-11-30T12:00', '2025-12-25T12:00')).toEqual([
    ['Today', 2],
    ['Yesterday', 2],
    ['Last 7 days', 2],
    ['December 2026', 1],
    ['November 2026', 1],
    ['December 2025', 1],
  ]);
});

it('knows yesterday also when a day had 23 or 25 hours', () => {
  // In Berlin the clocks change on 29 March and 25 October 2026
  expect(names('2026-03-30T08:00', '2026-03-29T00:30', '2026-03-28T23:30')).toEqual([['Yesterday', 1], ['Last 7 days', 1]]);
  expect(names('2026-10-26T08:00', '2026-10-25T00:30', '2026-10-24T23:30')).toEqual([['Yesterday', 1], ['Last 7 days', 1]]);
});

it('shows the time for the last two days and then the date', () => {
  const now = at('2026-12-25T10:00');
  expect(when(at('2026-12-24T07:05'), now)).toMatch(/7:05/);
  expect(when(at('2026-12-23T07:05'), now)).toMatch(/23/);
  expect(when(at('2026-12-23T07:05'), now)).not.toMatch(/:/);
});

it('shows three ideas that stay the same all day and are different tomorrow', () => {
  const ideas = en.home.ideas.coding_agent;
  const on = (day: string) => startersFor(ideas, new Date(day));
  expect(on('2026-12-25T00:00')).toHaveLength(3);
  expect(on('2026-12-25T23:59')).toEqual(on('2026-12-25T00:00'));
  // What the app shows on this day
  expect(on('2026-12-25T15:00')[0]).toBe('A booking page for a photography studio');
  const week = ['25', '26', '27', '28'].flatMap((day) => on(`2026-12-${day}T12:00`));
  expect(new Set(week)).toEqual(new Set(ideas));
});
it.each(Object.entries(en.home.ideas))('has twelve different ideas for %s', (_, ideas) => {
  expect(new Set(ideas).size).toBe(12);
});
