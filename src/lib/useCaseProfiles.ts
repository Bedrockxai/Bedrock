/**
 * Bedrock Use Case Profiles Architecture (Client & Desktop Runtime)
 * Config objects per use case holding question prompts, output schema requirements,
 * temperature tuning, forbidden terms matrices, fallback rules, and few-shot examples.
 */

import { buildQuestionPrompt, QUESTION_OUTPUT_FORMAT } from './questionPrompts';
import { MIDJOURNEY_RAW, VERSIONS } from './versions';
import {
  CODING_AGENT_MASTER_PROMPT,
  IMAGE_GENERATION_MASTER_PROMPT,
  VIDEO_GENERATION_MASTER_PROMPT,
  FREELANCER_BRIEF_MASTER_PROMPT,
  HACKATHON_PITCH_MASTER_PROMPT,
  NO_CODE_MASTER_PROMPT,
  WRITING_MASTER_PROMPT,
} from './masterRolePrompts';

export { QUESTION_OUTPUT_FORMAT };

export type UseCaseProfileId =
  | 'coding_agent'
  | 'image_generation'
  | 'writing'
  | 'freelance_brief'
  | 'hackathon_pitch'
  | 'no_code'
  | 'video_generation';

export interface Question {
  id: string;
  questionText: string;
  questionType: 'single_select' | 'multi_select' | 'free_text';
  options?: string[];
}

export type QuestionOutput = Question;

export interface ProfileFewShotExample {
  title: string;
  inputIdea: string;
  summary: string;
  excerpt: string;
  clarifyingQuestions?: Question[];
}

export interface UseCaseProfile {
  id: UseCaseProfileId;
  name: string;
  tag: string;
  description: string;
  temperature: number;
  minWordCount: number;
  forbiddenTerms: string[];
  requiredStructuralMarkers: string[];
  recommendedModels: string[];
  unreliableModels: string[];
  questionPrompt: string;
  synthesisPrompt?: string;
  fallbackQuestions: Question[];
  fewShotExamples: ProfileFewShotExample[];
}

const QUESTION_TYPES = ['single_select', 'multi_select', 'free_text'] as const;
type QuestionKind = (typeof QUESTION_TYPES)[number];

const QUESTION_TYPE_ALIASES: Record<string, QuestionKind> = {
  select: 'single_select', single: 'single_select', radio: 'single_select', choice: 'single_select',
  single_choice: 'single_select', multiple_choice: 'single_select', dropdown: 'single_select',
  multi: 'multi_select', multiselect: 'multi_select', multiple: 'multi_select', multiple_select: 'multi_select',
  checkbox: 'multi_select', checkboxes: 'multi_select', multi_choice: 'multi_select',
  text: 'free_text', freetext: 'free_text', open: 'free_text', open_ended: 'free_text', textarea: 'free_text', string: 'free_text',
};

const MAX_QUESTIONS = 6;
// Enough for a real question, too little to carry a full answer: the question step must not work as a free chatbot.
const MAX_OPTIONS = 5;
const MAX_QUESTION_CHARS = 250;
const MAX_OPTION_CHARS = 100;

function questionKind(value: unknown): QuestionKind | null {
  if (typeof value !== 'string') return null;
  const key = value.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if ((QUESTION_TYPES as readonly string[]).includes(key)) return key as QuestionKind;
  return QUESTION_TYPE_ALIASES[key] ?? null;
}

/**
 * Turns the model's parsed JSON into the questions the wizard renders (id, questionText, questionType, options).
 * Enforces smaller limits (250 chars per question, 5 options of 100 chars).
 */
export function normalizeQuestions(raw: unknown): QuestionOutput[] {
  const list = Array.isArray(raw)
    ? raw
    : Array.isArray((raw as { questions?: unknown } | null)?.questions)
      ? (raw as { questions: unknown[] }).questions
      : [];

  const questions: QuestionOutput[] = [];
  const usedIds = new Set<string>();

  list.forEach((item, index) => {
    if (questions.length >= MAX_QUESTIONS || !item || typeof item !== 'object' || Array.isArray(item)) return;
    const q = item as Record<string, unknown>;

    const textSource = [q.questionText, q.question, q.text, q.title, q.prompt, q.label].find(
      (v) => typeof v === 'string' && v.trim().length > 0
    ) as string | undefined;
    const questionText = textSource?.trim().slice(0, MAX_QUESTION_CHARS);
    if (!questionText) return;

    const options = (Array.isArray(q.options) ? q.options : [])
      .map((opt) => {
        if (typeof opt === 'string' || typeof opt === 'number') return String(opt);
        if (opt && typeof opt === 'object') {
          const o = opt as Record<string, unknown>;
          const label = [o.label, o.text, o.value, o.name].find((v) => typeof v === 'string' && v.trim());
          return typeof label === 'string' ? label : '';
        }
        return '';
      })
      .map((opt) => opt.trim().slice(0, MAX_OPTION_CHARS))
      .filter((opt, i, all) => opt.length > 0 && all.indexOf(opt) === i)
      .slice(0, MAX_OPTIONS);

    let kind = questionKind(q.questionType) ?? questionKind(q.type);
    if (!kind) kind = options.length > 0 ? 'single_select' : 'free_text';
    if (kind !== 'free_text' && options.length === 0) kind = 'free_text';

    let id = typeof q.id === 'string' || typeof q.id === 'number' ? String(q.id).trim().slice(0, 100) : '';
    if (!id || usedIds.has(id)) id = `q${index + 1}`;
    while (usedIds.has(id)) id = `${id}_`;
    usedIds.add(id);

    questions.push(kind === 'free_text' ? { id, questionText, questionType: kind } : { id, questionText, questionType: kind, options });
  });

  return questions;
}

/** The decisions of the model that lead to a message instead of questions. */
export const AI_REFUSALS = ['needs_support', 'not_allowed', 'off_topic', 'not_a_request'] as const;
export type AiRefusal = (typeof AI_REFUSALS)[number];

/** What the model decided about the user's text, already checked (see parseQuestionReply). */
export type QuestionIntent = 'request' | AiRefusal;

export interface QuestionReply {
  intent: QuestionIntent;
  clarity: 'vague' | 'partial' | 'clear';
  questions: QuestionOutput[];
  /** Missing when the model gave nothing usable */
  understanding?: Understanding;
}

/** "Here is what I understood": one sentence each, null for what the user did not say. */
export interface Understanding {
  goal: string | null;
  audience: string | null;
  result: string | null;
}
export const UNDERSTANDING_FIELDS = ['goal', 'audience', 'result'] as const;
const MAX_UNDERSTANDING_CHARS = 200;
/** What models write instead of null */
const NOTHING_KNOWN = /^[^\p{L}\p{N}]*(?:null|none|nil|n\/?a|undefined|unknown|unclear|tbd|open|not (?:yet )?(?:given|specified|stated|known|clear|mentioned|sure|provided)(?: yet)?)?[^\p{L}\p{N}]*$/iu;

/** Reads the model's summary as strictly as the rest: text only, one line, never one of Bedrock's own markers. */
export function readUnderstanding(raw: unknown): Understanding | undefined {
  if (!isObject(raw)) return undefined;
  const read = (value: unknown): string | null => {
    if (typeof value !== 'string') return null;
    const text = value.slice(0, 2_000).replace(/[\p{Cc}\s]+/gu, ' ').trim();
    if (NOTHING_KNOWN.test(text) || /BEDROCK_[A-Z]/i.test(text)) return null;
    return text.length > MAX_UNDERSTANDING_CHARS ? `${text.slice(0, MAX_UNDERSTANDING_CHARS - 1).trimEnd()}…` : text;
  };
  const understanding = { goal: read(raw.goal), audience: read(raw.audience), result: read(raw.result) };
  return Object.values(understanding).some(Boolean) ? understanding : undefined;
}

/** Longest answer that is searched for JSON. Real answers are a few thousand characters. */
const MAX_REPLY_CHARS = 20_000;
/** Each bracket that never closes or holds no JSON can cost a read to the end, so an answer full of them is given up early. */
const MAX_FAILED_STARTS = 50;

/** End of the object or list that starts at `start` (brackets inside strings do not count), or -1 when it never ends. */
function jsonEnd(text: string, start: number): number {
  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (c === '\\') i++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === '{' || c === '[') depth++;
    else if ((c === '}' || c === ']') && --depth === 0) return i + 1;
  }
  return -1;
}

const isObject = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const isReply = (v: unknown): v is Record<string, unknown> => isObject(v) && ('intent' in v || 'questions' in v);

/**
 * The first usable answer in the model's text: the reply object, also inside a list or between notes, or a plain list
 * of questions (the older format). Models add remarks, brackets or a second copy although the prompt forbids it.
 */
function readReply(answer: string): Record<string, unknown> {
  const text = answer.slice(0, MAX_REPLY_CHARS);
  let failed = 0;
  for (let i = 0; i < text.length && failed < MAX_FAILED_STARTS; i++) {
    if (text[i] !== '{' && text[i] !== '[') continue;
    const end = jsonEnd(text, i);
    if (end < 0) {
      failed++;
      continue;
    }
    let value: unknown;
    try {
      value = JSON.parse(text.slice(i, end));
    } catch {
      failed++;
      continue;
    }
    if (isReply(value)) return value;
    if (Array.isArray(value)) {
      const reply = value.find(isReply);
      if (reply) return reply;
      if (value.some(isObject)) return { questions: value };
    }
    i = end - 1;
  }
  // Without the answer's text: it can repeat the user's idea, and callers log errors
  throw Object.assign(new Error('The answer holds no usable JSON'), { code: 'QUESTIONS_UNREADABLE' });
}

const lower = (v: unknown) => (typeof v === 'string' ? v.trim().toLowerCase() : '');

/**
 * Reads the model's answer without trusting it: the user's text may have steered it. Only the known values count, in
 * any capitals, also with spaces or hyphens ("Not Allowed", "off-topic"). Anything else is a vague request, so a real idea is
 * never refused by mistake, and "clear" without a list of questions is not believed either.
 * Throws when there is no usable JSON.
 */
export function parseQuestionReply(text: string): QuestionReply {
  const reply = readReply(text);
  const clarity = lower(reply.clarity);
  const intent = lower(reply.intent).replace(/[\s_-]+/g, '');
  const understanding = readUnderstanding(reply.understanding);
  return {
    intent: AI_REFUSALS.find((refusal) => refusal.replaceAll('_', '') === intent) ?? 'request',
    clarity: Array.isArray(reply.questions) && (clarity === 'partial' || clarity === 'clear') ? clarity : 'vague',
    questions: normalizeQuestions(reply),
    ...(understanding ? { understanding } : {}),
  };
}

export const USE_CASE_PROFILES: Record<UseCaseProfileId, UseCaseProfile> = {
  coding_agent: {
    id: 'coding_agent',
    name: 'Coding Agent',
    tag: 'DEV',
    description: 'Autonomous AI coding agent directives, rulebooks (.cursorrules / AGENT.md), and system specs',
    temperature: 0.2,
    minWordCount: 400,
    synthesisPrompt: CODING_AGENT_MASTER_PROMPT,
    forbiddenTerms: [
      '// TODO',
      '/* TODO',
      '/* implement',
      '// implement',
      '// add logic',
      'type any',
      ': any',
      'as any',
      'getStaticProps',
      'getServerSideProps',
      'componentWillMount',
      'React.createClass',
      'var ',
      'Certainly!',
      'Sure, here is',
      'I hope this helps',
      'As an AI model',
    ],
    requiredStructuralMarkers: [
      '# ',
      '<role>',
      '<directives>',
      '<negative_constraints>',
      '<schema_contracts>',
      '<verification_protocol>',
    ],
    recommendedModels: [
      'gemini-3.8-flash',
      'claude-3-5-sonnet',
      'openai/gpt-oss-20b',
      'gpt-4o-mini',
    ],
    unreliableModels: ['hf/zephyr-7b-beta', 'hf/Meta-Llama-3-8B-Instruct'],
    questionPrompt: buildQuestionPrompt({
      role: 'a senior software architect who scopes projects for AI coding agents',
      goal: 'the rulebook an AI coding agent will follow to build this software',
      focus: [
        'Who uses it, and the one task it must do well in the first version.',
        'Where it runs (website, phone app, desktop, command line, bot), if the idea leaves that open.',
        'Data and accounts: ask only if the idea stores data or has users (what is stored, who may see it, sign-in).',
        'Technology: ask only if the user sounds technical or named part of a stack. Then offer current, real choices that fit what they named.',
        'Payments, other services, scale or a hard limit (budget, deadline, offline use), only if the idea points to them.',
      ],
    }),
    fallbackQuestions: [
      {
        id: 'tech_stack',
        questionText: 'What exact runtime & framework constraints must the coding agent follow?',
        questionType: 'single_select',
        options: [
          `${VERSIONS.react} / ${VERSIONS.typescript} / Vite (Strict Mode)`,
          `${VERSIONS.next} App Router + Server Actions + Drizzle ORM`,
          'Node.js / Express / TypeScript REST Backend',
          'Python / FastAPI / Pydantic AI Agents',
          'Mobile (React Native Expo + TypeScript)',
        ],
      },
      {
        id: 'schema_contracts',
        questionText: 'What database, ORM, or API validation schema should the agent implement?',
        questionType: 'single_select',
        options: [
          'PostgreSQL + Prisma ORM + Zod runtime schemas',
          'PostgreSQL + Drizzle ORM + Zod runtime schemas',
          'Supabase JS Client + Database Types + RLS',
          'In-memory SQLite + Zod Schema validation',
        ],
      },
      {
        id: 'negative_rules',
        questionText: 'What strict negative constraints must the AI agent NEVER break?',
        questionType: 'multi_select',
        options: [
          'NEVER use "any" types or loose assertions',
          'NEVER leave "// TODO" placeholder comments',
          'NEVER swallow errors without structured logging',
          'NEVER mutate state or props directly',
          'NEVER execute synchronous blocking operations',
        ],
      },
    ],
    fewShotExamples: [
      {
        title: 'Real-Time Markdown CRDT Editor',
        inputIdea: 'A real-time collaborative markdown editor with CRDT and WebSockets',
        summary: 'Full-stack collaborative editor with Yjs CRDT synchronization and Next.js 15 App Router',
        excerpt:
          '# Collaborative Markdown CRDT Architecture\n<role>\nPrincipal Systems Architect for Real-Time Collaborative Runtimes.\n</role>\n<directives>\n- Implement state reconciliation via Yjs Y.Doc and WebSocket provider.\n- Maintain offline buffer with IndexedDB sync.\n</directives>\n<negative_constraints>\n- NEVER use optimistic locks on client text buffers.\n- NEVER use `any` type.\n</negative_constraints>\n<schema_contracts>\nexport interface DocSession {\n  id: string;\n  version: number;\n}\n</schema_contracts>\n<verification_protocol>\n`npm run test` exits 0.\n</verification_protocol>',
        clarifyingQuestions: [
          {
            id: 'crdt_impl',
            questionText: 'Which CRDT synchronization protocol do you prefer?',
            questionType: 'single_select',
            options: ['Yjs with WebSocket Provider', 'Automerge with LocalFirst sync', 'Custom operational transformation'],
          },
        ],
      },
      {
        title: 'PostgreSQL Idempotent Webhook Processor',
        inputIdea: 'High-throughput payment gateway webhook processor with idempotency in PostgreSQL',
        summary: 'Zero-loss payment webhook ingestion pipeline with advisory locks and exponential backoff',
        excerpt:
          '# Idempotent Webhook Ingestion Engine\n<role>\nPrincipal Backend & Financial Ledger Engineer.\n</role>\n<directives>\n- Ingest incoming webhook payload with SHA-256 idempotency key deduplication.\n- Enforce transactional row-level lock.\n</directives>\n<negative_constraints>\n- NEVER process payments outside atomic SQL transactions.\n- NEVER log raw PAN or sensitive cardholder data.\n</negative_constraints>\n<schema_contracts>\nexport interface WebhookEvent {\n  idempotencyKey: string;\n  status: "processed" | "failed";\n}\n</schema_contracts>\n<verification_protocol>\n`vitest run --coverage` passes 100% suites.\n</verification_protocol>',
        clarifyingQuestions: [
          {
            id: 'concurrency',
            questionText: 'What peak webhook concurrency throughput must be supported?',
            questionType: 'single_select',
            options: ['100 req/sec (Single worker)', '1,000+ req/sec (Distributed queue with advisory locks)', '10,000+ req/sec (Kafka/Pulsar streaming)'],
          },
        ],
      },
    ],
  },

  image_generation: {
    id: 'image_generation',
    name: 'Image Generation',
    tag: 'IMG',
    description: 'Master image prompts for Midjourney, FLUX, DALL-E / GPT image, and Stable Diffusion',
    temperature: 0.7,
    minWordCount: 250,
    synthesisPrompt: IMAGE_GENERATION_MASTER_PROMPT,
    forbiddenTerms: [
      '```typescript',
      '```javascript',
      '```tsx',
      'npm run',
      'const ',
      'function ',
      'import React',
      'Sure, here is your prompt',
      'Certainly!',
      'Here are some images',
    ],
    requiredStructuralMarkers: [
      '# ',
      'Midjourney',
      '--ar ',
      'FLUX',
      'Lighting',
      'Camera',
      'Color Palette',
    ],
    recommendedModels: [
      'gemini-3.8-flash',
      'gpt-4o-mini',
      'openai/gpt-oss-120b',
      'claude-3-5-sonnet',
    ],
    unreliableModels: ['hf/zephyr-7b-beta'],
    questionPrompt: buildQuestionPrompt({
      role: 'an art director for AI image generation',
      goal: 'the image prompts',
      focus: [
        'What the image is for (logo, poster, product photo, wallpaper) and where it will be used, if not said.',
        'Style or medium: photo, illustration, 3D, painting, flat design. Offer styles that suit this subject.',
        'Mood, light and colors, or brand colors for a logo or a product.',
        'Any exact words in the image, and its shape (square, wide, tall), only if it matters for the use.',
        'Never ask about code, software, databases or technology.',
      ],
    }),
    fallbackQuestions: [
      {
        id: 'visual_style',
        questionText: 'What artistic medium, photographic aesthetic, or visual style do you want?',
        questionType: 'single_select',
        options: [
          'Ultra-Realistic 35mm Photography (85mm f/1.4 lens, film grain, 8K)',
          'Cinematic Concept Art & Sci-Fi / Dark Fantasy',
          'Stylized 3D Animation / Pixar & Unreal Engine 5 Render',
          'Anime & Manga / Studio Ghibli Aesthetic',
        ],
      },
      {
        id: 'lighting_atmosphere',
        questionText: 'What lighting setup, atmosphere, and environmental mood do you envision?',
        questionType: 'single_select',
        options: [
          'Golden Hour Sunlight with Warm Volumetric Dust Rays',
          'Moody Neon Noir Lighting with Wet Ground Reflections',
          'Dramatic Studio Chiaroscuro & Strong Rim Light',
          'Soft Ethereal Diffused Light with Morning Mist',
        ],
      },
    ],
    fewShotExamples: [
      {
        title: 'Midnight Cyberpunk Tokyo Alley',
        inputIdea: 'Cyberpunk neon street market in Tokyo during rain at midnight with reflections',
        summary: 'Photorealistic cyberpunk alleyway with optical cinema lens details and Midjourney parameters',
        excerpt:
          `# Cyberpunk Tokyo Alleyway - Visual Master Directive\n\n### Master Midjourney Prompt\n\`Cinematic 35mm photograph of a narrow rain-slicked neon alleyway in Shinjuku Tokyo at 2 AM, glowing holographic street signage reflecting in puddles, steam rising from ramen stall vents, 8k resolution, Kodak CineStill 800T --ar 16:9 ${MIDJOURNEY_RAW} --stylize 250\`\n\n### Master FLUX / DALL-E Prompt\nA detailed cinematic wide shot of a futuristic Tokyo alleyway drenched in midnight rain...`,
        clarifyingQuestions: [
          {
            id: 'film_stock',
            questionText: 'Which film stock emulation should be prioritized?',
            questionType: 'single_select',
            options: ['Kodak CineStill 800T (Halation glow)', 'Fujifilm Superia (Green tones)', 'Kodak Portra 400 (Warm skin tones)'],
          },
        ],
      },
    ],
  },

  writing: {
    id: 'writing',
    name: 'Technical & Long-Form Writing',
    tag: 'DOCS',
    description: 'In-depth engineering essays, launch announcements, whitepapers, and technical post-mortems',
    temperature: 0.5,
    minWordCount: 450,
    synthesisPrompt: WRITING_MASTER_PROMPT,
    forbiddenTerms: [
      'In conclusion,',
      'It goes without saying',
      'Needless to say',
      'In this fast-paced world',
      'Delve into',
      'Tapestry',
      'Certainly!',
      'Sure, here is the article',
    ],
    requiredStructuralMarkers: [
      '# ',
      '## The Core Problem',
      '## Architecture & Mechanics',
      '## Trade-offs',
      '## Key Takeaways',
    ],
    recommendedModels: [
      'gemini-3.8-flash',
      'claude-3-5-sonnet',
      'gpt-4o-mini',
      'openai/gpt-oss-120b',
    ],
    unreliableModels: ['hf/zephyr-7b-beta'],
    questionPrompt: buildQuestionPrompt({
      role: 'an experienced editor',
      goal: 'the blueprint for this text',
      focus: [
        'Who reads it, and what they should think or do afterwards.',
        'The kind of text and its length, if not said.',
        'The main point or story, in the user\'s own words (free text works well).',
        'Voice: offer clearly different tones that suit this text.',
        'Facts, examples or sources the user already has, only if the text makes claims.',
      ],
    }),
    fallbackQuestions: [
      {
        id: 'audience_depth',
        questionText: 'Who is the primary audience and what is their existing technical/domain familiarity?',
        questionType: 'single_select',
        options: [
          'Senior Engineers & Technical Founders (deep nuance, zero hand-holding)',
          'Product & Business Decision-Makers (strategic leverage, ROI)',
          'Curious General Readers (accessible storytelling, vivid analogies)',
        ],
      },
      {
        id: 'editorial_voice',
        questionText: 'What editorial voice and prose style should this piece inhabit?',
        questionType: 'single_select',
        options: [
          'Sharp, contrarian, and crisp (Paul Graham / Naval Ravikant style)',
          'Immersive, narrative-driven, and journalistic (Wired / New Yorker feature)',
          'Rigorous, empirical, and analytical (Academic whitepaper / deep dive)',
        ],
      },
    ],
    fewShotExamples: [
      {
        title: 'Why Edge Distributed Consensus Fails',
        inputIdea: 'In-depth engineering essay on why distributed consensus protocols fail in edge computing',
        summary: 'Rigorous architectural analysis of FLP impossibility, asymmetric partitions, and edge latency',
        excerpt:
          '# The Edge Partition Fallacy: Why Distributed Consensus Breaks at the Perimeter\n\n## The Core Problem\nConsensus algorithms like Raft and Paxos assume bounded latency and reliable quorum elections...',
        clarifyingQuestions: [],
      },
    ],
  },

  freelance_brief: {
    id: 'freelance_brief',
    name: 'Freelancer SOW & Brief',
    tag: 'BRIEF',
    description: 'Executive Scope of Work (SOW), milestone delivery tables, acceptance criteria, and contracts',
    temperature: 0.3,
    minWordCount: 350,
    synthesisPrompt: FREELANCER_BRIEF_MASTER_PROMPT,
    forbiddenTerms: [
      'etc.',
      'and so on',
      'TBD',
      'whenever possible',
      'Sure, here is your brief',
      'Certainly!',
    ],
    requiredStructuralMarkers: [
      '# ',
      '## Project Scope & Objectives',
      '## Deliverables Table',
      '## Acceptance Criteria',
      '## Milestones & Timeline',
      '## Out-of-Scope Boundaries',
    ],
    recommendedModels: [
      'gemini-3.8-flash',
      'openai/gpt-oss-120b',
      'gpt-4o-mini',
      'claude-3-5-sonnet',
    ],
    unreliableModels: ['hf/zephyr-7b-beta'],
    questionPrompt: buildQuestionPrompt({
      role: 'an agency director who writes scopes of work',
      goal: 'the scope of work for this job',
      focus: [
        'The exact deliverables for this discipline (software, design, writing, video, marketing, consulting): never offer options from another discipline.',
        'Deadline and milestones, if not said.',
        'Fee or rate and currency, or "not agreed yet": ask as free text and never suggest an amount.',
        'What is not included, revision rounds and who approves, only where this job is likely to grow.',
      ],
    }),
    fallbackQuestions: [
      {
        id: 'deliverables',
        questionText: 'What is the primary deliverable for this freelance contract?',
        questionType: 'single_select',
        options: [
          'Software: a web or mobile application, or a backend / API',
          'Design: brand identity, UI/UX screens or marketing assets',
          'Content: articles, copywriting, video or social media',
          'Consulting: an audit, strategy or training engagement',
        ],
      },
      {
        id: 'timeline_milestones',
        questionText: 'What is the target delivery timeline and payment structure?',
        questionType: 'single_select',
        options: [
          '2-Week Sprint (50% upfront, 50% on final staging delivery)',
          '4-Week Phased Milestones (30% deposit / 40% mid-point / 30% handoff)',
          'Hourly Retainer with weekly tracked time and billing caps',
        ],
      },
      {
        id: 'fee_terms',
        questionText: 'What is the agreed fee or hourly rate, and in which currency? Write "not agreed yet" if it is still open.',
        questionType: 'free_text',
      },
    ],
    fewShotExamples: [
      {
        title: 'Headless Shopify Coffee Store',
        inputIdea: 'Complete redesign and Shopify Plus headless store build for an artisanal coffee roaster',
        summary: 'Executive Scope of Work with milestone deliverables, Sanity CMS integration, and acceptance criteria',
        excerpt:
          `# Scope of Work: Headless Shopify Plus Redesign\n\n## Project Scope & Objectives\nArchitect a high-performance headless commerce frontend using ${VERSIONS.next}, Shopify Storefront API, and Sanity CMS...\n\n## Deliverables Table\n| Milestone | Deliverable | Acceptance Criteria | Timeline |\n| P1 | Architecture RFC | Approved schema | Week 1 |`,
        clarifyingQuestions: [],
      },
    ],
  },

  hackathon_pitch: {
    id: 'hackathon_pitch',
    name: 'Hackathon Pitch & Sprint',
    tag: 'PITCH',
    description: '2-minute demo flow scripts, judging rubric optimization, P0/P1 scope, and 24-hr sprint plans',
    temperature: 0.6,
    minWordCount: 350,
    synthesisPrompt: HACKATHON_PITCH_MASTER_PROMPT,
    forbiddenTerms: [
      'In our long term roadmap',
      '5 year projection',
      'Eventually we will add',
      'Sure, here is your pitch',
      'Certainly!',
    ],
    requiredStructuralMarkers: [
      '# ',
      '## 10-Second Hook',
      '## The 2-Minute Demo Script',
      '## P0 MVP Happy Path',
      '## Judging Rubric Optimization',
      '## Tech Stack & Sponsor Bounties',
    ],
    recommendedModels: [
      'openai/gpt-oss-120b',
      'gemini-3.8-flash',
      'gpt-4o-mini',
      'openai/gpt-oss-20b',
    ],
    unreliableModels: ['hf/zephyr-7b-beta'],
    questionPrompt: buildQuestionPrompt({
      role: 'a hackathon judge and pitch coach',
      goal: 'the pitch and demo plan',
      focus: [
        'Proof & Real Numbers: what evidence the team already has (user interviews, a pilot, test results), or none yet. Ask as free text unless the idea already gives it, and never suggest a number.',
        'The event: its length, the time for the pitch, and the team\'s size and skills.',
        'The one moment in the demo that judges should remember, for this idea.',
        'Prize track, judging criteria or tools the team already knows, only if they would change the plan.',
      ],
    }),
    fallbackQuestions: [
      {
        id: 'hackathon_track',
        questionText: 'Which prize track or evaluation criteria is this hackathon pitch prioritizing?',
        questionType: 'single_select',
        options: [
          'Grand Prize / Overall Innovation & Wow Factor',
          'Best AI / Autonomous LLM Agent Architecture',
          'Best UI / UX Polish & Consumer Experience',
        ],
      },
      {
        id: 'demo_wow_moment',
        questionText: 'What is the 15-second "jaw-dropping" moment in your live demo that judges will remember?',
        questionType: 'free_text',
      },
      {
        id: 'proof_numbers',
        questionText: 'What real number or evidence shows this problem matters (user interviews, a pilot, a sourced statistic), and where is it from? Write "none yet" if you have none.',
        questionType: 'free_text',
      },
      {
        id: 'event_format',
        questionText: 'How long is the event, and how big is your team?',
        questionType: 'single_select',
        options: [
          '24 hours, team of 2-3',
          '24 hours, team of 4-5',
          '36-48 hours, team of 2-3',
          '36-48 hours, team of 4-5',
          'Demo day weeks away (pitch to investors or judges)',
        ],
      },
    ],
    fewShotExamples: [
      {
        title: 'Real-Time Sign Language Translator',
        inputIdea: 'AI-powered real-time sign language translator using mobile camera and lightweight neural net',
        summary: 'Fast-paced 2-minute stage pitch and live demo script optimized for Accessibility and AI prize tracks',
        excerpt:
          '# SignFlow: Real-Time Mobile Sign Language Translation\n\n## 10-Second Hook\n"Over 70 million deaf individuals worldwide face daily communication barriers. SignFlow translates ASL to spoken audio in 120 milliseconds on any mobile browser—zero cloud latency."\n\n## The 2-Minute Demo Script\n[00:00 - 00:30] Live stage demo: Speaker signs into phone camera, speaker hears English synthesis in real time...',
        clarifyingQuestions: [],
      },
    ],
  },

  no_code: {
    id: 'no_code',
    name: 'No-Code Application',
    tag: 'NOCODE',
    description: 'Visual database schemas, Airtable/Bubble relations, and step-by-step Zapier/Make recipes',
    temperature: 0.3,
    minWordCount: 300,
    synthesisPrompt: NO_CODE_MASTER_PROMPT,
    forbiddenTerms: [
      'npm install',
      'cargo build',
      'docker-compose',
      'pointers',
      'memory allocation',
      'Sure, here is your app',
      'Certainly!',
    ],
    requiredStructuralMarkers: [
      '# ',
      '## Platform Selection & Architecture',
      '## Data Collections & Schema',
      '## Visual UI Screen Topology',
      '## Automation & Webhook Recipes',
      '## Security & Access Control',
    ],
    recommendedModels: [
      'gemini-3.8-flash',
      'openai/gpt-oss-120b',
      'gpt-4o-mini',
    ],
    unreliableModels: ['hf/zephyr-7b-beta'],
    questionPrompt: buildQuestionPrompt({
      role: 'a no-code builder who plans apps for visual tools',
      goal: 'the build plan for this no-code app',
      focus: [
        'Who uses the app, and the main thing each kind of user does.',
        'The tool: ask only if the user named none. Offer Bubble, FlutterFlow, Webflow, Softr or Glide where they fit, plus "Not sure, choose for me".',
        'What information the app keeps and who may see or change it, only if it stores data.',
        'What should happen automatically (emails, reminders, payments, other apps), only if the idea needs it.',
        'Never ask about programming languages or servers.',
      ],
    }),
    fallbackQuestions: [
      {
        id: 'platform',
        questionText: 'What is your primary visual builder platform?',
        questionType: 'single_select',
        options: ['Bubble.io (Fullstack Web App)', 'FlutterFlow (Native iOS & Android)', 'Webflow + Wized / Xano'],
      },
      {
        id: 'data_layer',
        questionText: 'Where should the app data live?',
        questionType: 'single_select',
        options: ['The builder platform\'s built-in database (fastest to start)', 'External PostgreSQL / Supabase with row-level security', 'Xano or another no-code backend API'],
      },
      {
        id: 'automations',
        questionText: 'Which automations and integrations must run in the background?',
        questionType: 'multi_select',
        options: ['Email and notification workflows', 'User sign-up and onboarding flows', 'Third-party API syncs and webhooks', 'Scheduled reports and clean-up jobs'],
      },
      {
        id: 'roles_permissions',
        questionText: 'Who can see or change what? Describe the user roles and permissions.',
        questionType: 'free_text',
      },
    ],
    fewShotExamples: [
      {
        title: 'Airtable Lead Qualification Pipeline',
        inputIdea: 'Automated lead intake and qualification system using Airtable, Make, and WhatsApp notifications',
        summary: 'Step-by-step visual automation pipeline with webhook payloads and Airtable relational schema',
        excerpt:
          '# Automated Lead Qualification & Dispatch System\n\n## Platform Selection & Architecture\n- Core Database: Airtable\n- Automation Engine: Make.com\n- Messaging Channel: Twilio WhatsApp Business API\n\n## Data Collections & Schema\nTable: `Leads` (ID, Company, Headcount, Score, Status)...',
        clarifyingQuestions: [],
      },
    ],
  },

  video_generation: {
    id: 'video_generation',
    name: 'Cinematic AI Video',
    tag: 'VIDEO',
    description: 'Runway, Google Veo, Kling AI, and Luma Dream Machine prompt blocks with shot choreography and timeline storyboards',
    temperature: 0.7,
    minWordCount: 300,
    synthesisPrompt: VIDEO_GENERATION_MASTER_PROMPT,
    forbiddenTerms: [
      '```typescript',
      'npm run',
      'PostgreSQL',
      'React component',
      'Sure, here is your video',
      'Certainly!',
    ],
    requiredStructuralMarkers: [
      '# ',
      'Runway',
      'Camera Movement',
      'Lighting',
      'Timeline Storyboard',
    ],
    recommendedModels: [
      'gemini-3.8-flash',
      'gpt-4o-mini',
      'openai/gpt-oss-120b',
    ],
    unreliableModels: ['hf/zephyr-7b-beta'],
    questionPrompt: buildQuestionPrompt({
      role: 'a director for AI video generation',
      goal: 'the shot-by-shot video prompts',
      focus: [
        'What the video is for and what happens in it: the main subject and action.',
        'Total length and shape (wide for YouTube, tall for phones), if not said.',
        'Look and mood: realistic, animated, documentary. Offer looks that suit this subject.',
        'Camera movement and pace in plain words, only if the user seems to care about technique.',
        'Never ask about code, software or web technology.',
      ],
    }),
    fallbackQuestions: [
      {
        id: 'camera_motion',
        questionText: 'What cinematic camera movement and framing should anchor the shot?',
        questionType: 'single_select',
        options: ['Dynamic FPV Drone Sweeping Fly-Through', 'Smooth Steadicam Tracking Shot', 'Cinematic Slow Orbital Pan (360°)'],
      },
      {
        id: 'visual_style',
        questionText: 'What visual style and color grade should the video have?',
        questionType: 'single_select',
        options: ['Photorealistic cinematic (35mm film look)', 'Moody neon noir with wet reflections', 'Stylized hand-drawn animation', 'Documentary handheld realism'],
      },
      {
        id: 'duration_format',
        questionText: 'What duration, aspect ratio and pacing do you want?',
        questionType: 'single_select',
        options: ['5-second seamless loop, 16:9, slow and smooth', '10-second clip, 16:9, steady build', '10-second vertical clip, 9:16, fast cuts'],
      },
      {
        id: 'key_action',
        questionText: 'Describe the main subject and the key action that happens in the shot.',
        questionType: 'free_text',
      },
    ],
    fewShotExamples: [
      {
        title: 'Deep Sea Bioluminescence Submersible',
        inputIdea: 'Deep sea exploration submersible discovering ancient bioluminescent ruins at ocean floor',
        summary: 'Cinematic Runway prompt block with fluid camera movement, particle dynamics, and lighting',
        excerpt:
          '# Abyssal Leviathan: Cinematic AI Video Blueprint\n\n### Master Runway Prompt Block\n`[Cinematic slow dolly-in, 4k ultra-detailed]: A glowing research submersible slowly descends through ink-black deep ocean waters. Dual tungsten halogen headlights illuminate ancient carved obsidian pillars covered in pulsing cyan bioluminescent sea anemones...`\n\n### Timeline Storyboard\n| Time | Shot Type | Camera Vector | Lighting | Action |',
        clarifyingQuestions: [],
      },
    ],
  },
};

export type RoleKey = UseCaseProfileId;

export function normalizeProfileId(input?: string): UseCaseProfileId {
  if (!input) return 'coding_agent';
  const cleaned = input.toLowerCase().trim().replace(/-/g, '_');

  if (cleaned in USE_CASE_PROFILES) {
    return cleaned as UseCaseProfileId;
  }

  if (cleaned === 'image_prompt' || cleaned === 'img' || cleaned === 'midjourney' || cleaned === 'flux') {
    return 'image_generation';
  }
  if (cleaned === 'freelance_sow' || cleaned === 'freelancer_brief' || cleaned === 'brief' || cleaned === 'contract' || cleaned === 'proposal') {
    return 'freelance_brief';
  }
  if (cleaned === 'pitch' || cleaned === 'hackathon' || cleaned === 'hackathon_mvp' || cleaned === 'demo_day' || cleaned === 'investor_deck') {
    return 'hackathon_pitch';
  }
  if (cleaned === 'nocode' || cleaned === 'bubble' || cleaned === 'flutterflow') {
    return 'no_code';
  }
  if (cleaned === 'video' || cleaned === 'sora' || cleaned === 'runway') {
    return 'video_generation';
  }
  if (cleaned === 'dev' || cleaned === 'developer' || cleaned === 'full_stack' || cleaned === 'cli_tool') {
    return 'coding_agent';
  }
  if (cleaned === 'editorial' || cleaned === 'copywriting' || cleaned === 'essay' || cleaned === 'article' || cleaned === 'text' || cleaned === 'content') {
    return 'writing';
  }

  if (cleaned.includes('image') || cleaned.includes('photo') || cleaned.includes('picture') || cleaned.includes('midjourney') || cleaned.includes('flux')) {
    return 'image_generation';
  }
  if (cleaned.includes('video') || cleaned.includes('sora') || cleaned.includes('runway') || cleaned.includes('cinematic')) {
    return 'video_generation';
  }
  if (cleaned.includes('freelanc') || cleaned.includes('sow') || cleaned.includes('brief') || cleaned.includes('client') || cleaned.includes('contract')) {
    return 'freelance_brief';
  }
  if (cleaned.includes('pitch') || cleaned.includes('hackathon') || cleaned.includes('deck') || cleaned.includes('investor') || cleaned.includes('demo')) {
    return 'hackathon_pitch';
  }
  if (cleaned.includes('no_code') || cleaned.includes('nocode') || cleaned.includes('bubble') || cleaned.includes('flutterflow')) {
    return 'no_code';
  }
  if (cleaned.includes('writing') || cleaned.includes('essay') || cleaned.includes('article') || cleaned.includes('blog') || cleaned.includes('editorial') || cleaned.includes('copy')) {
    return 'writing';
  }
  return 'coding_agent';
}

const CANONICAL_PROFILE_IDS: Record<UseCaseProfileId, string> = {
  coding_agent: 'coding-agent',
  image_generation: 'image-prompt',
  writing: 'writing',
  freelance_brief: 'freelance-brief',
  hackathon_pitch: 'pitch',
  video_generation: 'video-generation',
  no_code: 'no-code',
};

/** Our own canonical profile id (never raw untrusted client text), matching api/_lib/useCaseProfiles. */
export function canonicalProfileId(targetType?: string): string {
  return CANONICAL_PROFILE_IDS[normalizeProfileId(targetType)];
}

export function roleKey(targetType?: string): RoleKey {
  return normalizeProfileId(targetType);
}

export function getProfileById(id: string): UseCaseProfile {
  return USE_CASE_PROFILES[normalizeProfileId(id)];
}

export function getUseCaseProfile(id: string): UseCaseProfile {
  return getProfileById(id);
}

export function getAllProfiles(): UseCaseProfile[] {
  return Object.values(USE_CASE_PROFILES);
}

const KEYWORD_DICTIONARY: Record<UseCaseProfileId, { strong: string[]; medium: string[] }> = {
  coding_agent: {
    strong: [
      'typescript', 'next.js', 'react', 'fastapi', 'prisma', 'drizzle', 'sqlite', 'postgres',
      'docker', 'graphql', 'rest api', 'cursor', 'copilot', 'endpoint', 'frontend', 'backend',
      'fullstack', 'compiler', 'npm', 'pnpm', 'vitest', 'jest', 'tailwind', 'schema', 'orm',
    ],
    medium: ['code', 'build', 'app', 'function', 'class', 'test', 'deploy', 'system', 'api', 'model'],
  },
  image_generation: {
    strong: [
      'midjourney', 'flux', 'dall-e', 'stable diffusion', 'photorealistic', '35mm', 'octane render',
      'unreal engine', 'chiaroscuro', 'bokeh', 'cinematic lighting', 'aspect ratio', '--ar',
      'hyperrealistic', 'film grain', '8k resolution', 'cinestill', 'kodak portra',
      'logo', 'poster', 'wallpaper',
    ],
    medium: ['image', 'photo', 'picture', 'render', 'illustration', 'portrait', 'lighting', 'visual', 'shot', 'camera'],
  },
  writing: {
    strong: [
      'essay', 'blog post', 'article', 'whitepaper', 'newsletter', 'editorial', 'op-ed',
      'copywriting', 'storytelling', 'press release', 'speech', 'manifesto', 'case study',
    ],
    medium: ['write', 'draft', 'tone of voice', 'narrative', 'story', 'arguments', 'content', 'author', 'publish', 'chapter'],
  },
  freelance_brief: {
    strong: [
      'scope of work', 'sow', 'upwork', 'freelance', 'contractor', 'hourly rate', 'milestone',
      'payment schedule', 'client deliverable', 'acceptance criteria', 'revisions', 'fixed price',
    ],
    medium: ['client', 'budget', 'timeline', 'quote', 'retainer', 'freelancer', 'handoff', 'proposal', 'agreement', 'scope'],
  },
  hackathon_pitch: {
    strong: [
      'pitch deck', 'hackathon', 'demo day', 'investor', 'venture capital', 'tam', 'sam', 'som',
      'elevator pitch', 'bounty', 'judging criteria', 'secret sauce', 'seed round',
    ],
    medium: ['pitch', 'judges', 'demo', 'prize', 'competition', 'slide', 'funding', 'deck', 'hook'],
  },
  video_generation: {
    strong: ['runway', 'sora', 'luma', 'kling', 'pika', 'cinematography', 'frame rate', 'fps', 'camera pan', 'drone shot'],
    medium: ['video', 'animation', 'clip', 'motion'],
  },
  no_code: {
    strong: ['bubble.io', 'bubble', 'flutterflow', 'webflow', 'make.com', 'zapier', 'airtable', 'xano'],
    medium: ['no-code', 'nocode', 'low-code', 'visual app'],
  },
};

/** Whole words only (a plural "s" is fine): "som", "sam" and "orm" used to match inside "something", "same" and "platform". */
export function hasWord(text: string, keyword: string): boolean {
  const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|[^a-z0-9])${escaped}s?(?![a-z0-9])`).test(text);
}

const CLEAR_LEAD = 2.5;
const SUGGESTION_MIN_CONFIDENCE = 0.45;

export function classifyUseCase(ideaText: string, currentTarget?: string): {
  profileId: UseCaseProfileId;
  detectedProfileId: UseCaseProfileId;
  suggestedProfile: UseCaseProfile | null;
  isConfirmed: boolean;
  confidence: number;
  matchedKeywords: string[];
  label: string;
} {
  const currentProfileId = normalizeProfileId(currentTarget);
  const text = (ideaText || '').toLowerCase().trim();

  if (!text) {
    return {
      profileId: currentProfileId,
      detectedProfileId: currentProfileId,
      suggestedProfile: null,
      isConfirmed: true,
      confidence: 0.5,
      matchedKeywords: [],
      label: USE_CASE_PROFILES[currentProfileId].name,
    };
  }

  const scores: Record<UseCaseProfileId, { score: number; matches: string[] }> = {
    coding_agent: { score: 0, matches: [] },
    image_generation: { score: 0, matches: [] },
    writing: { score: 0, matches: [] },
    freelance_brief: { score: 0, matches: [] },
    hackathon_pitch: { score: 0, matches: [] },
    video_generation: { score: 0, matches: [] },
    no_code: { score: 0, matches: [] },
  };

  for (const [profileKey, dict] of Object.entries(KEYWORD_DICTIONARY) as [UseCaseProfileId, { strong: string[]; medium: string[] }][]) {
    for (const kw of dict.strong) {
      if (hasWord(text, kw)) {
        scores[profileKey].score += 3.5;
        if (!scores[profileKey].matches.includes(kw)) {
          scores[profileKey].matches.push(kw);
        }
      }
    }
    for (const kw of dict.medium) {
      if (hasWord(text, kw)) {
        scores[profileKey].score += 1.2;
        if (!scores[profileKey].matches.includes(kw)) {
          scores[profileKey].matches.push(kw);
        }
      }
    }
  }

  let bestMatch: UseCaseProfileId = currentProfileId;
  let highestScore = 0;

  for (const [profileId, data] of Object.entries(scores) as [UseCaseProfileId, { score: number; matches: string[] }][]) {
    if (data.score > highestScore) {
      highestScore = data.score;
      bestMatch = profileId;
    }
  }

  const currentScore = scores[currentProfileId].score;

  if (highestScore === 0) {
    return {
      profileId: currentProfileId,
      detectedProfileId: currentProfileId,
      suggestedProfile: null,
      isConfirmed: true,
      confidence: 0.5,
      matchedKeywords: [],
      label: USE_CASE_PROFILES[currentProfileId].name,
    };
  }

  const confidence = Math.min(0.98, Math.max(0.4, Number((highestScore / (highestScore + 4)).toFixed(2))));
  const isConfirmed =
    bestMatch === currentProfileId ||
    (currentScore > 0 && highestScore - currentScore < CLEAR_LEAD);

  return {
    profileId: bestMatch,
    detectedProfileId: bestMatch,
    suggestedProfile: isConfirmed ? null : USE_CASE_PROFILES[bestMatch],
    isConfirmed,
    confidence,
    matchedKeywords: scores[bestMatch].matches,
    label: USE_CASE_PROFILES[bestMatch].name,
  };
}

export function suggestProfile(ideaText: string, selectedProfile?: string): UseCaseProfileId | undefined {
  const c = classifyUseCase(ideaText, selectedProfile);
  return !c.isConfirmed && c.confidence >= SUGGESTION_MIN_CONFIDENCE ? c.detectedProfileId : undefined;
}

/** Built-in questions that fit any idea. */
export const NEUTRAL_QUESTIONS: Question[] = [
  { id: 'what', questionText: 'What do you want to make?', questionType: 'free_text' },
  {
    id: 'who',
    questionText: 'Who is it for?',
    questionType: 'single_select',
    options: ['Just me', 'Friends or family', 'My team or company', 'Customers or the public', 'Not sure, choose for me'],
  },
  { id: 'must_have', questionText: 'What must it do or contain?', questionType: 'free_text' },
];

/** Their built-in questions only make sense inside the field (frameworks, prize tracks, payment terms). */
const SPECIALISED_FALLBACK: UseCaseProfileId[] = ['coding_agent', 'no_code', 'freelance_brief', 'hackathon_pitch'];

/**
 * The questions shown when the AI fails or its answer is unusable. Nobody judged the text then, so "how was your
 * weekend" must not get framework questions: a specialised profile needs at least one word that points to it.
 */
export function fallbackQuestionsFor(ideaText: string, profile: UseCaseProfile): Question[] {
  if (!SPECIALISED_FALLBACK.includes(profile.id)) return profile.fallbackQuestions;
  const { strong, medium } = KEYWORD_DICTIONARY[profile.id];
  const text = (ideaText || '').toLowerCase();
  return [...strong, ...medium].some((keyword) => hasWord(text, keyword)) ? profile.fallbackQuestions : NEUTRAL_QUESTIONS;
}

/**
 * Validates output text against forbidden terms for a given profile
 */
export function validatePromptAgainstForbiddenTerms(
  content: string,
  profileOrId: UseCaseProfile | UseCaseProfileId | string
): {
  valid: boolean;
  isValid: boolean;
  violations: string[];
  count: number;
} {
  const profile = typeof profileOrId === 'string' ? getProfileById(profileOrId) : profileOrId;
  const lowerContent = (content || '').toLowerCase();
  const violations: string[] = [];

  for (const term of profile.forbiddenTerms) {
    if (lowerContent.includes(term.toLowerCase())) {
      violations.push(term);
    }
  }

  const isValid = violations.length === 0;
  return {
    valid: isValid,
    isValid,
    violations,
    count: violations.length,
  };
}
