/** Three that stay the same all day and are different tomorrow. The app counts the same way. */
export function startersFor(ideas: readonly string[], now: Date): string[] {
  const day = Math.floor((now.getTime() - now.getTimezoneOffset() * 60_000) / 86_400_000);
  return ideas.filter((_, i) => Math.floor(i / 3) === day % Math.ceil(ideas.length / 3));
}
