import { en } from '../strings/en';

const DAY = 24 * 60 * 60 * 1000;

/** The last moment before today, in the person's own time zone. */
const midnight = (now: number): number => new Date(now).setHours(0, 0, 0, 0);

function nameOf(at: number, now: number): string {
  const today = midnight(now);
  if (at >= today) return en.recent.today;
  // Noon and not midnight, because one day in spring is only 23 hours long
  if (at >= midnight(today - DAY / 2)) return en.recent.yesterday;
  if (at >= midnight(today - 6.5 * DAY)) return en.recent.week;
  return new Date(at).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

/** A list that is sorted by time, cut into parts with the names people use for them. */
export function byDay<T extends { at: number }>(list: readonly T[], now: number): { name: string; items: T[] }[] {
  const groups: { name: string; items: T[] }[] = [];
  for (const entry of list) {
    const name = nameOf(entry.at, now);
    const last = groups.at(-1);
    if (last?.name === name) last.items.push(entry);
    else groups.push({ name, items: [entry] });
  }
  return groups;
}

/** The time for the last two days, the date for everything before. In the way the person's browser writes them. */
export function when(at: number, now: number): string {
  const recent = at >= midnight(midnight(now) - DAY / 2);
  return new Date(at).toLocaleString(undefined, recent ? { hour: 'numeric', minute: '2-digit' } : { day: 'numeric', month: 'short' });
}
