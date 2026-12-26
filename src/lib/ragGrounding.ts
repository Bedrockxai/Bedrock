/**
 * Bedrock Client & Serverless RAG Fact-Verification Engine
 * Provides sub-millisecond, ultra-low-token (<100 tokens) grounding
 * ensuring LLMs never hallucinate deprecated APIs, fake packages, or wrong parameter flags.
 */

import { roleKey } from './useCaseProfiles';
import { MIDJOURNEY_RAW, VERSIONS } from './versions';

export interface GroundedFactsResult {
  groundedFactsBlock: string;
  matchedEntities: string[];
  tokenEstimate: number;
  targetType: string;
  factsCount: number;
}

/**
 * One topic's facts. Every entry says WHEN it was last checked and AGAINST WHAT, so stale facts can be
 * found and a test can fail once they are old (groundedFacts.test.ts). A fact that could not be confirmed
 * is marked `unverified` with the reason instead of pretending.
 *
 * To refresh: check each claim (npm registry: `npm view <package> version`, endoflife.date for runtimes
 * and databases, the vendor's own docs for tools), edit the text, and set `verified` to today.
 */
export interface VerifiedFactEntry {
  domain: 'coding' | 'visual' | 'video' | 'general';
  facts: string[];
  /** Date (YYYY-MM-DD) the facts were last checked. */
  verified: string;
  /** What it was checked against. */
  basis: string;
  /** Set when the facts could not be confirmed; the reason goes in `basis`. Exempt from the age check, but listed by the test. */
  unverified?: boolean;
}

const NEXTJS_FACTS = [
  `${VERSIONS.next}: App Router is default. params, searchParams, cookies(), and headers() are async functions; synchronous access is removed. The middleware file is now called proxy (proxy.ts).`,
  'NEVER use Pages Router (getStaticProps, getServerSideProps, pages/ directory).',
];
const NEXTJS_BASIS = 'npm registry: next 16.5.3; upgrade guide to version 16 on nextjs.org (async request APIs, middleware to proxy)';

export const CORE_VERIFIED_FACTS: Record<string, VerifiedFactEntry> = {
  react: {
    domain: 'coding',
    facts: [
      `${VERSIONS.react}: Server Actions, useActionState, useOptimistic, use(Promise).`,
      'Removed: findDOMNode, legacy Context (contextTypes). Deprecated: componentWillMount. forwardRef is no longer needed: pass ref as a prop.',
    ],
    verified: '2026-12-25',
    basis: 'npm registry: react 19.3.1; react.dev: React 19 upgrade guide and the forwardRef page',
  },
  'next.js': { domain: 'coding', facts: NEXTJS_FACTS, verified: '2026-12-25', basis: NEXTJS_BASIS },
  nextjs: { domain: 'coding', facts: NEXTJS_FACTS, verified: '2026-12-25', basis: NEXTJS_BASIS },
  tailwind: {
    domain: 'coding',
    facts: [
      `${VERSIONS.tailwind} uses CSS-first configuration via @theme and @import "tailwindcss".`,
      'tailwind.config.js is no longer detected automatically in v4; an existing one is loaded with @config.',
    ],
    verified: '2026-12-25',
    basis: 'npm registry: tailwindcss 4.3.5; upgrade guide on tailwindcss.com',
  },
  typescript: {
    domain: 'coding',
    facts: [
      `${VERSIONS.typescript} in strict mode (noImplicitAny, strictNullChecks).`,
      'Negative constraint: NEVER use "any"; use "unknown" with type narrowing or generic parameters.',
    ],
    verified: '2026-12-25',
    basis: 'npm registry: typescript 7.1.2 (5.5+ is still a valid minimum)',
  },
  drizzle: {
    domain: 'coding',
    facts: [
      `${VERSIONS.drizzle} (current stable; 1.0 is a release candidate) uses drizzle-kit with schema-first definitions (pgTable, serial, text).`,
      'Relations use relations() helper with one() and many(). In 1.0 defineRelations() replaces it.',
    ],
    verified: '2026-12-25',
    basis: 'npm registry: drizzle-orm 0.45.4, drizzle-kit 0.31.11, rc tag 1.0.0-rc.6; relations v1 to v2 guide on orm.drizzle.team',
  },
  prisma: {
    domain: 'coding',
    facts: [
      `${VERSIONS.prisma} (current stable) has no PrismaClient: "prisma orm init" writes src/prisma/contract.prisma and the client in src/prisma/db.ts (package @prisma/orm-postgres). Queries: db.orm.public.User.where(...).all().`,
      'Projects that stay on Prisma 7 keep schema.prisma and the generated PrismaClient (package @prisma/client 7). Never mix the two. For serverless, use a pooled connection string.',
    ],
    verified: '2026-12-25',
    basis: 'npm registry: prisma 8.0.1 and @prisma/orm-postgres 8.0.1 (latest), @prisma/client 7.10.1 (latest); release notes of 8.0.1 (first stable 8, 2026-12-22); "Coming from Prisma ORM 7" on prisma.io',
  },
  zod: {
    domain: 'coding',
    facts: [
      `${VERSIONS.zod} for runtime schema validation (z.object, z.string, z.infer<typeof Schema>).`,
      'Use .safeParse() for resilient error handling without thrown exceptions.',
    ],
    verified: '2026-12-25',
    basis: 'npm registry: zod 4.6.7',
  },
  neon: {
    domain: 'coding',
    facts: [
      'Neon Serverless Postgres: @neondatabase/serverless driver with pool or http query client.',
      'Supports instant branching, scale-to-zero, and connection pooling through the "-pooler" hostname of the connection string.',
    ],
    verified: '2026-12-25',
    basis: 'npm registry: @neondatabase/serverless 1.2.2; connection pooling page on neon.com ("-pooler" host). An old pooling-port line was removed: its second port is Supabase\'s pooler port, not Neon\'s',
  },
  vitest: {
    domain: 'coding',
    facts: [
      `${VERSIONS.vitest}.x: import { describe, it, expect, vi } from "vitest".`,
      'Runnable terminal verification: npm run test or vitest run.',
    ],
    verified: '2026-12-25',
    basis: 'npm registry: vitest 5.1.2',
  },
  midjourney: {
    domain: 'visual',
    facts: [
      `Midjourney parameter syntax: --ar 16:9 (or 9:16 / 1:1), ${MIDJOURNEY_RAW}, --stylize [0-1000]. Midjourney uses its current default model unless --v <version> is given: add --v only when the user names a version.`,
      'Zero code, programming languages, or software frameworks allowed in Midjourney prompts.',
    ],
    verified: '2026-12-25',
    basis: 'docs.midjourney.com, read through web search because the site blocks direct reading: the Raw page says --raw ("--style raw" only in the table of versions 5 to 7). Version-free on purpose: the default changed on 2026-12-08',
  },
  flux: {
    domain: 'visual',
    facts: [
      'FLUX models (FLUX.2, FLUX 3 Image and newer): Excel at detailed natural language descriptions and at exact text in quotation marks. They take no negative prompt.',
      'Does not use Midjourney parameter flags; relies on descriptive lighting, focal length, and atmospheric texture.',
    ],
    verified: '2026-12-25',
    basis: 'Prompt reference on docs.bfl.ai (FLUX 3 Image, FLUX.2)',
  },
  cinematography: {
    domain: 'visual',
    facts: [
      'Lens specifications: 35mm f/1.4 for environmental wide shots, 85mm f/1.2 for intimate shallow depth of field portraits.',
      'Film stocks: Kodak Portra 400 (warm skin tones, fine grain), CineStill 800T (cool tungsten with red halation), Fujifilm Provia (neutral high contrast).',
    ],
    verified: '2026-11-02',
    basis: 'Photography facts with no software versions in them',
  },
  runway: {
    domain: 'video',
    facts: [
      'Runway prompt format: [Camera Motion] + [Subject Action] + [Environment & Lighting] + [Temporal Speed].',
      'Avoid static prompts; describe temporal transformation, speed ramping, and physics dynamics.',
    ],
    verified: '2026-12-25',
    basis: 'help.runwayml.com, read through web search because the site blocks direct reading: the Text to Video guide for Gen-4.5 suggests camera, subject and action, environment, details, and calls the order optional',
  },
  sora: {
    domain: 'video',
    facts: [
      'OpenAI Sora was discontinued (app on 2026-04-26, API on 2026-09-24). Write the prompts for video tools that exist, for example Runway, Veo or Kling.',
    ],
    verified: '2026-12-25',
    basis: 'help.openai.com: "What to know about the Sora discontinuation"',
  },
};

export function extractEntitiesFromText(text: string): string[] {
  const lower = text.toLowerCase();
  const entities: string[] = [];

  for (const key of Object.keys(CORE_VERIFIED_FACTS)) {
    const regex = new RegExp(`\\b${key}\\b`, 'i');
    if (regex.test(lower)) {
      entities.push(key);
    }
  }

  return entities;
}

export function getGroundedFacts(
  query: string,
  targetType = 'coding_agent'
): GroundedFactsResult {
  const key = roleKey(targetType);
  const isVisual = key === 'image_generation' || key === 'video_generation';

  const entities = extractEntitiesFromText(query);
  const matchedEntities: string[] = [];
  const verifiedBullets: string[] = [];

  for (const entity of entities) {
    const entry = CORE_VERIFIED_FACTS[entity];
    if (!entry) continue;

    // Strict domain separation: Never leak coding facts into visual/cinematic prompts
    if (isVisual && entry.domain === 'coding') continue;
    if (!isVisual && (entry.domain === 'visual' || entry.domain === 'video')) continue;

    matchedEntities.push(entity);
    for (const fact of entry.facts) {
      if (!verifiedBullets.includes(fact)) {
        verifiedBullets.push(fact);
      }
    }
  }

  // If visual media and no specific entity was matched, inject canonical optics facts
  if (isVisual && verifiedBullets.length === 0) {
    if (key === 'video_generation') {
      verifiedBullets.push(...CORE_VERIFIED_FACTS.runway.facts);
    } else {
      verifiedBullets.push(...CORE_VERIFIED_FACTS.midjourney.facts);
      verifiedBullets.push(...CORE_VERIFIED_FACTS.cinematography.facts);
    }
  }

  if (verifiedBullets.length > 0) {
    const selected = verifiedBullets.slice(0, 4);
    const bulletsStr = selected.map((b) => `- ${b}`).join('\n');
    const groundedFactsBlock = `<verified_external_facts>\n${bulletsStr}\n[MANDATORY: Obey the above verified external facts strictly. Do not hallucinate deprecated or non-existent alternatives.]\n</verified_external_facts>`;
    const tokenEstimate = Math.round(bulletsStr.length / 4) + 20;

    return {
      groundedFactsBlock,
      matchedEntities,
      tokenEstimate,
      targetType,
      factsCount: selected.length,
    };
  }

  return {
    groundedFactsBlock: '',
    matchedEntities: [],
    tokenEstimate: 0,
    targetType,
    factsCount: 0,
  };
}
