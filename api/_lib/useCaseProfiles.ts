import {
  CODING_AGENT_MASTER_PROMPT,
  IMAGE_GENERATION_MASTER_PROMPT,
  VIDEO_GENERATION_MASTER_PROMPT,
  FREELANCER_BRIEF_MASTER_PROMPT,
  HACKATHON_PITCH_MASTER_PROMPT,
  NO_CODE_MASTER_PROMPT,
  WRITING_MASTER_PROMPT,
} from './masterRolePrompts.js';
import { buildQuestionPrompt, QUESTION_OUTPUT_FORMAT } from './questionPrompts.js';
import { MIDJOURNEY_RAW, VERSIONS } from './versions.js';

export { QUESTION_OUTPUT_FORMAT };

export type UseCaseProfileId =
  | 'coding-agent'
  | 'image-prompt'
  | 'writing'
  | 'freelance-brief'
  | 'pitch'
  | 'video-generation'
  | 'no-code';

export interface QuestionOutput {
  id: string;
  questionText: string;
  questionType: 'single_select' | 'multi_select' | 'free_text';
  options?: string[];
}

export interface FewShotExample {
  title: string;
  inputIdea: string;
  clarifyingQuestions: Array<{
    id: string;
    questionText: string;
    questionType: 'single_select' | 'multi_select' | 'free_text';
    options?: string[];
    sampleAnswer: string | string[];
  }>;
  synthesizedOutputSnippet: string;
}

export interface UseCaseProfile {
  id: UseCaseProfileId;
  name: string;
  tag: string;
  badgeColor: string;
  description: string;
  aliases: string[];
  temperature: number;
  forbiddenTerms: string[];
  questionPrompt: string;
  synthesisPrompt: string;
  fewShotExamples: FewShotExample[];
  fallbackQuestions: QuestionOutput[];
}

const QUESTION_TYPES = ['single_select', 'multi_select', 'free_text'] as const;
type QuestionKind = (typeof QUESTION_TYPES)[number];

// Other names models use for the three kinds, after lower-casing and turning "-" / " " into "_"
const QUESTION_TYPE_ALIASES: Record<string, QuestionKind> = {
  select: 'single_select', single: 'single_select', radio: 'single_select', choice: 'single_select',
  single_choice: 'single_select', multiple_choice: 'single_select', dropdown: 'single_select',
  multi: 'multi_select', multiselect: 'multi_select', multiple: 'multi_select', multiple_select: 'multi_select',
  checkbox: 'multi_select', checkboxes: 'multi_select', multi_choice: 'multi_select',
  text: 'free_text', freetext: 'free_text', open: 'free_text', open_ended: 'free_text', textarea: 'free_text', string: 'free_text',
};

const MAX_QUESTIONS = 6;
// Enough for a real question, too little to carry a full answer: the question step must not work as a free chatbot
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
 * Accepts the usual variants: "question" / "text" / "title" for the text, "type" for the kind, a
 * `{ "questions": [...] }` wrapper, and options given as strings or `{ label | value | text }` objects.
 * Items without any question text are dropped (a card reading "Clarifying Question 2" helps nobody);
 * a select question with no options becomes free text, so it never renders as an empty list.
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

    // The wizard keys answers by id, so ids must be unique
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
export interface QuestionReply {
  intent: 'request' | AiRefusal;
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
function readUnderstanding(raw: unknown): Understanding | undefined {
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

// ----------------- Profiles Configuration -----------------

export const USE_CASE_PROFILES: Record<UseCaseProfileId, UseCaseProfile> = {
  'coding-agent': {
    id: 'coding-agent',
    name: 'Coding Agent',
    tag: 'DEV',
    badgeColor: 'emerald',
    description: 'Autonomous coding agents (Cursor, Windsurf, Claude Code, Copilot) with strict architectural boundaries, explicit file topologies, concrete schemas, and automated verification.',
    aliases: ['coding_agent', 'coding-agent', 'dev', 'developer', 'full_stack', 'cli_tool'],
    temperature: 0.2,
    forbiddenTerms: [
      'any',
      '// TODO',
      '/* TODO */',
      '/* implement later */',
      '// add logic here',
      'as any',
      'placeholder',
      'loose types',
      'mock implementation',
      'unhandled rejection',
      'empty catch',
      'magic strings',
      'synchronous blocking loop',
    ],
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
    synthesisPrompt: CODING_AGENT_MASTER_PROMPT,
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
        title: 'Autonomous Web Scraper & Pipeline in TypeScript',
        inputIdea: 'Build an autonomous price scraper that crawls competitor e-commerce sites and alerts on price drops.',
        clarifyingQuestions: [
          {
            id: 'engine_type',
            questionText: 'Which scraping engine should the agent use?',
            questionType: 'single_select',
            options: ['Playwright Headless with stealth plugin', 'Cheerio + fetch HTTP parser'],
            sampleAnswer: 'Playwright Headless with stealth plugin',
          },
        ],
        synthesizedOutputSnippet: `# Competitor Price Intelligence Scraper - Agent Rulebook (.cursorrules)\n\n<role>\nYou are an autonomous Principal Backend Engineer specializing in high-resilience web extraction.\n</role>`,
      },
    ],
  },

  'image-prompt': {
    id: 'image-prompt',
    name: 'Image Prompt',
    tag: 'IMG',
    badgeColor: 'fuchsia',
    description: 'Expert visual prompt crafting for Midjourney, FLUX, DALL-E, and Stable Diffusion XL with cinematography and optical parameters.',
    aliases: ['image_generation', 'image-generation', 'image-prompt', 'img', 'midjourney', 'flux'],
    temperature: 0.75,
    forbiddenTerms: [
      'code',
      'function',
      'class',
      'import',
      'npm',
      'database',
      'typescript',
      'react',
      'api',
      'backend',
      'frontend',
      'terminal',
      'bash',
      'curl',
      'git',
      'tsc --noEmit',
    ],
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
    synthesisPrompt: IMAGE_GENERATION_MASTER_PROMPT,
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
        title: 'Cyberpunk Neo-Tokyo Street Ramen Stall at Midnight',
        inputIdea: 'A cozy midnight ramen stall in a rainy futuristic cyberpunk city alleyway with glowing neon signs.',
        clarifyingQuestions: [],
        synthesizedOutputSnippet: `# Midnight Cyberpunk Ramen Stall - Visual Art Direction Master System\n\n### Master Midjourney Prompt\n\`\`\`text\nCinematic street photography of a cozy weathered wooden ramen stall in Neo-Tokyo alleyway, midnight rain, warm amber paper lanterns, wet reflective asphalt reflecting neon signs, 35mm CineStill 800T, Leica M11 --ar 16:9 ${MIDJOURNEY_RAW} --stylize 250\n\`\`\``,
      },
    ],
  },

  'writing': {
    id: 'writing',
    name: 'Writing & Editorial',
    tag: 'TEXT',
    badgeColor: 'sky',
    description: 'Long-form thought leadership, technical essays, brand storytelling, marketing narratives, and editorial whitepapers with zero AI clichés or conversational fluff.',
    aliases: ['writing', 'editorial', 'copywriting', 'essay', 'article', 'text', 'content'],
    temperature: 0.7,
    forbiddenTerms: [
      'delve',
      'delving',
      'tapestry',
      'testament',
      'in conclusion',
      'it is important to remember',
      'it is worth noting',
      'furthermore',
      'moreover',
      'beacon',
      'unleash',
      'pinnacle',
      'bustling',
      'plethora',
      'navigating the landscape',
      'realm',
      'game-changer',
      'revolutionize',
    ],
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
    synthesisPrompt: WRITING_MASTER_PROMPT,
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
        title: 'The Death of Localhost & The Cloud Dev Shift',
        inputIdea: 'An essay arguing that running dev servers on local laptops is obsolete.',
        clarifyingQuestions: [],
        synthesizedOutputSnippet: `# The Death of Localhost - Editorial Blueprint & Narrative Outline\n\n### Core Thesis\nFor forty years, software development required replicating the entire server environment on personal silicon. Ephemeral micro-compute makes local configuration an expensive productivity tax.`,
      },
    ],
  },

  'freelance-brief': {
    id: 'freelance-brief',
    name: 'Freelance Brief',
    tag: 'BRIEF',
    badgeColor: 'purple',
    description: 'Executive scopes of work (SOW), Upwork contracts, fixed-fee proposals, milestone matrices, and client boundary playbooks to eliminate scope creep.',
    aliases: ['freelancer_brief', 'freelance-brief', 'freelance_sow', 'brief', 'contract', 'proposal'],
    temperature: 0.35,
    forbiddenTerms: [
      'unlimited revisions',
      'work for exposure',
      'asap without deadline',
      'tbd budget',
      'pay upon satisfaction',
      'equity only without salary',
      'various tasks as needed',
      'guaranteed 100% sales increase',
    ],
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
    synthesisPrompt: FREELANCER_BRIEF_MASTER_PROMPT,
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
        title: 'Headless Next.js Storefront SOW',
        inputIdea: `Shopify migration to ${VERSIONS.next} with headless store.`,
        clarifyingQuestions: [],
        synthesizedOutputSnippet: `# Scope of Work (SOW): Headless ${VERSIONS.next} Storefront\n\n### Deliverables & Acceptance Criteria\n| Milestone | Deliverable | Criteria |\n|---|---|---|\n| M1 | ${VERSIONS.next} Foundation | Full catalog hydration |`,
      },
    ],
  },

  'pitch': {
    id: 'pitch',
    name: 'Pitch & Hackathon',
    tag: 'PITCH',
    badgeColor: 'amber',
    description: 'High-impact 2-minute demo day pitches, hackathon winning narratives, investor presentations, and judge evaluation rubric optimizations.',
    aliases: ['hackathon_pitch', 'pitch', 'hackathon_mvp', 'hackathon', 'demo_day', 'investor_deck'],
    temperature: 0.6,
    forbiddenTerms: [
      'uber for x without differentiation',
      'we have no competitors',
      'everyone in the world is our customer',
      'if we just capture 1% of china',
      'unrealistic TAM',
      'guaranteed 1000x returns',
    ],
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
    synthesisPrompt: HACKATHON_PITCH_MASTER_PROMPT,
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
        title: 'PulseGuard Offline AI Paramedic Voice Triage',
        inputIdea: 'Hands-free offline voice assistant for emergency paramedics.',
        clarifyingQuestions: [],
        synthesizedOutputSnippet: `# PulseGuard - 2-Minute Winning Demo Script\n\n*"In emergency medicine, the first 60 seconds decide survival—yet paramedics spend 30% of that time scribbling on rubber gloves with ballpoint pens."*`,
      },
    ],
  },

  'video-generation': {
    id: 'video-generation',
    name: 'Video Generation',
    tag: 'VIDEO',
    badgeColor: 'violet',
    description: 'Cinematic video prompting for Runway, Luma Dream Machine, Kling AI, Pika, and Google Veo.',
    aliases: ['video_generation', 'video-generation', 'video', 'sora', 'runway'],
    temperature: 0.7,
    forbiddenTerms: ['code', 'function', 'class', 'import', 'npm', 'database', 'typescript', 'react'],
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
    synthesisPrompt: VIDEO_GENERATION_MASTER_PROMPT,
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
    fewShotExamples: [],
  },

  'no-code': {
    id: 'no-code',
    name: 'No-Code & Visual App',
    tag: 'NOCODE',
    badgeColor: 'blue',
    description: 'Visual application architecture for Bubble.io, FlutterFlow, Webflow, Xano, Supabase, and Make automation pipelines.',
    aliases: ['no_code', 'no-code', 'nocode', 'bubble', 'flutterflow'],
    temperature: 0.4,
    forbiddenTerms: ['complex c++ pointers', 'raw assembly', 'manual memory allocation'],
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
    synthesisPrompt: NO_CODE_MASTER_PROMPT,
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
    fewShotExamples: [],
  },
};

// ----------------- Helper Functions -----------------

export function normalizeProfileId(input?: string): UseCaseProfileId {
  if (!input) return 'coding-agent';
  const cleaned = input.toLowerCase().trim().replace(/_/g, '-');

  for (const [key, profile] of Object.entries(USE_CASE_PROFILES) as [UseCaseProfileId, UseCaseProfile][]) {
    if (key === cleaned) return key;
    if (profile.aliases.some((a) => a.toLowerCase().replace(/_/g, '-') === cleaned)) {
      return key;
    }
  }

  if (cleaned.includes('code') || cleaned.includes('dev') || cleaned.includes('script') || cleaned.includes('fullstack')) {
    return 'coding-agent';
  }
  if (cleaned.includes('image') || cleaned.includes('photo') || cleaned.includes('picture') || cleaned.includes('midjourney') || cleaned.includes('flux')) {
    return 'image-prompt';
  }
  if (cleaned.includes('writing') || cleaned.includes('essay') || cleaned.includes('article') || cleaned.includes('blog') || cleaned.includes('editorial') || cleaned.includes('copy')) {
    return 'writing';
  }
  if (cleaned.includes('freelanc') || cleaned.includes('sow') || cleaned.includes('brief') || cleaned.includes('client') || cleaned.includes('contract')) {
    return 'freelance-brief';
  }
  if (cleaned.includes('pitch') || cleaned.includes('hackathon') || cleaned.includes('deck') || cleaned.includes('investor') || cleaned.includes('demo')) {
    return 'pitch';
  }
  if (cleaned.includes('video') || cleaned.includes('sora') || cleaned.includes('runway') || cleaned.includes('cinematic')) {
    return 'video-generation';
  }
  if (cleaned.includes('no-code') || cleaned.includes('nocode') || cleaned.includes('bubble') || cleaned.includes('flutterflow')) {
    return 'no-code';
  }

  return 'coding-agent';
}

/**
 * The key the checks use for a role (TARGET_BLUEPRINT_SECTIONS in validation.ts, the media coding-term check, the
 * guardrails and the grounded facts), for any spelling the website or an older client sends
 * ("image_generation", "image-prompt", "img", ...). Before this, those checks compared raw strings, so e.g.
 * "writing" or "image-prompt" fell back to the CODING checks.
 */
export type RoleKey = 'coding_agent' | 'image_generation' | 'video_generation' | 'writing' | 'freelancer_brief' | 'hackathon_pitch' | 'no_code';
const ROLE_KEYS: Record<UseCaseProfileId, RoleKey> = {
  'coding-agent': 'coding_agent',
  'image-prompt': 'image_generation',
  'video-generation': 'video_generation',
  writing: 'writing',
  'freelance-brief': 'freelancer_brief',
  pitch: 'hackathon_pitch',
  'no-code': 'no_code',
};
export function roleKey(targetType?: string): RoleKey {
  return ROLE_KEYS[normalizeProfileId(targetType)];
}

export function getUseCaseProfile(idOrAlias?: string): UseCaseProfile {
  const normalizedId = normalizeProfileId(idOrAlias);
  return USE_CASE_PROFILES[normalizedId] || USE_CASE_PROFILES['coding-agent'];
}

// ----------------- Cheap Classifier -----------------

export interface ClassifierResult {
  detectedProfileId: UseCaseProfileId;
  confidence: number;
  isConfirmed: boolean;
  reasoning: string;
  matchedKeywords: string[];
}

const KEYWORD_DICTIONARY: Record<UseCaseProfileId, { strong: string[]; medium: string[] }> = {
  'coding-agent': {
    strong: [
      'typescript', 'next.js', 'react', 'fastapi', 'prisma', 'drizzle', 'sqlite', 'postgres',
      'docker', 'graphql', 'rest api', 'cursor', 'copilot', 'endpoint', 'frontend', 'backend',
      'fullstack', 'compiler', 'npm', 'pnpm', 'vitest', 'jest', 'tailwind', 'schema', 'orm'
    ],
    medium: ['code', 'build', 'app', 'function', 'class', 'test', 'deploy', 'system', 'api', 'model'],
  },
  'image-prompt': {
    strong: [
      'midjourney', 'flux', 'dall-e', 'stable diffusion', 'photorealistic', '35mm', 'octane render',
      'unreal engine', 'chiaroscuro', 'bokeh', 'cinematic lighting', 'aspect ratio', '--ar',
      'hyperrealistic', 'film grain', '8k resolution', 'cinestill', 'kodak portra',
      'logo', 'poster', 'wallpaper'
    ],
    medium: ['image', 'photo', 'picture', 'render', 'illustration', 'portrait', 'lighting', 'visual', 'shot', 'camera'],
  },
  'writing': {
    strong: [
      'essay', 'blog post', 'article', 'whitepaper', 'newsletter', 'editorial', 'op-ed',
      'copywriting', 'storytelling', 'press release', 'speech', 'manifesto', 'case study'
    ],
    medium: ['write', 'draft', 'tone of voice', 'narrative', 'story', 'arguments', 'content', 'author', 'publish', 'chapter'],
  },
  'freelance-brief': {
    strong: [
      'scope of work', 'sow', 'upwork', 'freelance', 'contractor', 'hourly rate', 'milestone',
      'payment schedule', 'client deliverable', 'acceptance criteria', 'revisions', 'fixed price'
    ],
    medium: ['client', 'budget', 'timeline', 'quote', 'retainer', 'freelancer', 'handoff', 'proposal', 'agreement', 'scope'],
  },
  'pitch': {
    strong: [
      'pitch deck', 'hackathon', 'demo day', 'investor', 'venture capital', 'tam', 'sam', 'som',
      'elevator pitch', 'bounty', 'judging criteria', 'secret sauce', 'seed round'
    ],
    medium: ['pitch', 'judges', 'demo', 'prize', 'competition', 'slide', 'funding', 'deck', 'hook'],
  },
  'video-generation': {
    strong: ['runway', 'sora', 'luma', 'kling', 'pika', 'cinematography', 'frame rate', 'fps', 'camera pan', 'drone shot'],
    medium: ['video', 'animation', 'clip', 'motion'],
  },
  'no-code': {
    strong: ['bubble.io', 'bubble', 'flutterflow', 'webflow', 'make.com', 'zapier', 'airtable', 'xano'],
    medium: ['no-code', 'nocode', 'low-code', 'visual app'],
  },
};

/** Whole words only (a plural "s" is fine): "som", "sam" and "orm" used to match inside "something", "same" and "platform". */
function hasWord(text: string, keyword: string): boolean {
  const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|[^a-z0-9])${escaped}s?(?![a-z0-9])`).test(text);
}

/** One strong word against one ordinary word of the selected profile ("logo maker app") is still a tie. */
const CLEAR_LEAD = 2.5;

/** One strong keyword, or three ordinary ones: enough to tell the user that another profile fits better. */
const SUGGESTION_MIN_CONFIDENCE = 0.45;

/** The profile the idea clearly belongs to, when it is not the selected one. Only a suggestion: nothing is switched. */
export function suggestProfile(ideaText: string, selectedProfile?: string): UseCaseProfileId | undefined {
  const c = classifyUseCase(ideaText, selectedProfile);
  return !c.isConfirmed && c.confidence >= SUGGESTION_MIN_CONFIDENCE ? c.detectedProfileId : undefined;
}

export function classifyUseCase(
  ideaText: string,
  currentSelectedProfile?: string
): ClassifierResult {
  const currentProfileId = normalizeProfileId(currentSelectedProfile);
  const text = (ideaText || '').toLowerCase().trim();

  if (!text) {
    return {
      detectedProfileId: currentProfileId,
      confidence: 0.5,
      isConfirmed: true,
      reasoning: 'No text; using the selected profile.',
      matchedKeywords: [],
    };
  }

  const scores: Record<UseCaseProfileId, { score: number; matches: string[] }> = {
    'coding-agent': { score: 0, matches: [] },
    'image-prompt': { score: 0, matches: [] },
    'writing': { score: 0, matches: [] },
    'freelance-brief': { score: 0, matches: [] },
    'pitch': { score: 0, matches: [] },
    'video-generation': { score: 0, matches: [] },
    'no-code': { score: 0, matches: [] },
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

  let bestProfileId: UseCaseProfileId = currentProfileId;
  let highestScore = 0;

  for (const [profileId, data] of Object.entries(scores) as [UseCaseProfileId, { score: number; matches: string[] }][]) {
    if (data.score > highestScore) {
      highestScore = data.score;
      bestProfileId = profileId;
    }
  }

  const currentScore = scores[currentProfileId].score;

  if (highestScore === 0) {
    return {
      detectedProfileId: currentProfileId,
      confidence: 0.5,
      isConfirmed: true,
      reasoning: 'No distinct domain keywords found; honoring user selection.',
      matchedKeywords: [],
    };
  }

  const confidence = Math.min(0.98, Math.max(0.4, Number((highestScore / (highestScore + 4)).toFixed(2))));
  const isConfirmed = bestProfileId === currentProfileId || (currentScore > 0 && highestScore - currentScore < CLEAR_LEAD);
  const matchedKeywords = scores[bestProfileId].matches;

  return {
    detectedProfileId: bestProfileId,
    confidence,
    isConfirmed,
    reasoning: isConfirmed
      ? `Confirmed ${USE_CASE_PROFILES[currentProfileId].name} based on indicators: ${scores[currentProfileId].matches.slice(0, 3).join(', ') || 'intent'}.`
      : `Detected strong signals for ${USE_CASE_PROFILES[bestProfileId].name} (${matchedKeywords.slice(0, 3).join(', ')}).`,
    matchedKeywords,
  };
}

/** Built-in questions that fit any idea. */
export const NEUTRAL_QUESTIONS: QuestionOutput[] = [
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
const SPECIALISED_FALLBACK: UseCaseProfileId[] = ['coding-agent', 'no-code', 'freelance-brief', 'pitch'];

/**
 * The questions shown when the AI fails or its answer is unusable. Nobody judged the text then, so "how was your
 * weekend" must not get framework questions: a specialised profile needs at least one word that points to it.
 */
export function fallbackQuestionsFor(ideaText: string, profile: UseCaseProfile): QuestionOutput[] {
  if (!SPECIALISED_FALLBACK.includes(profile.id)) return profile.fallbackQuestions;
  const { strong, medium } = KEYWORD_DICTIONARY[profile.id];
  const text = ideaText.toLowerCase();
  return [...strong, ...medium].some((keyword) => hasWord(text, keyword)) ? profile.fallbackQuestions : NEUTRAL_QUESTIONS;
}

export function validatePromptAgainstForbiddenTerms(
  content: string,
  profileOrId: UseCaseProfile | string
): { isValid: boolean; valid: boolean; violations: string[]; foundTerms: string[] } {
  const profile = typeof profileOrId === 'string' ? getUseCaseProfile(profileOrId) : profileOrId;
  const lower = (content || '').toLowerCase();
  const violations: string[] = [];

  for (const term of profile.forbiddenTerms) {
    if (lower.includes(term.toLowerCase())) {
      violations.push(term);
    }
  }

  return {
    isValid: violations.length === 0,
    valid: violations.length === 0,
    violations,
    foundTerms: violations,
  };
}
