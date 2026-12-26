/**
 * The only place that names a version of a tool. The templates (masterRolePrompts.ts, aiPrompts.ts, useCaseProfiles.ts)
 * and the verified facts (ragGrounding.ts) both take it from here, so they cannot contradict each other.
 *
 * To change one: check it (see `VerifiedFactEntry` in ragGrounding.ts), edit it here, correct the facts of the tool, and
 * raise PROMPT_VERSION. The app has its own copy in src/lib.
 */
export const VERSIONS = {
  react: 'React 19',
  next: 'Next.js 16',
  tailwind: 'Tailwind CSS v4',
  /** A minimum, not the newest */
  typescript: 'TypeScript 5.5+',
  zod: 'Zod 4',
  vitest: 'Vitest 5',
  prisma: 'Prisma 8',
  drizzle: 'Drizzle ORM 0.45',
} as const;

/** Midjourney's parameter for less of its own styling; `--style raw` is the form of versions 5 to 7. */
export const MIDJOURNEY_RAW = '--raw';
