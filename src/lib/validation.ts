import { z } from 'zod';
import { canonicalProfileId, parseQuestionReply, roleKey, type QuestionReply } from './useCaseProfiles';

/** Our own name of the type: these texts go into prompts, and `targetType` can be any text of a client. */
const targetName = (targetType: string): string => canonicalProfileId(targetType);

// No runtime code generation: zod otherwise probes `Function('')` to pick a faster path, which a strict
// Content-Security-Policy (no 'unsafe-eval') reports as a violation on every page. Same results either way.
z.config({ jitless: true });

export interface Question {
  id: string;
  questionText: string;
  questionType: 'single_select' | 'multi_select' | 'free_text';
  options?: string[];
}

export interface ValidationIssue {
  type: 'schema' | 'forbidden_term' | 'fluff' | 'wrapper_leak' | 'length';
  message: string;
  term?: string;
  section?: string;
}

export interface ValidationResult<T = string> {
  isValid: boolean;
  issues: ValidationIssue[];
  forbiddenTermsFound: string[];
  missingSections: string[];
  repairedText?: string;
  data?: T;
  intent?: QuestionReply['intent'];
  clarity?: QuestionReply['clarity'];
}

/**
 * Zod schema for validating clarifying questions output from LLM.
 */
export const ClarifyingQuestionItemSchema = z.object({
  id: z.string().min(1, 'Question ID must not be empty'),
  questionText: z.string().min(8, 'Question text must be at least 8 characters long'),
  questionType: z.enum(['single_select', 'multi_select', 'free_text']),
  options: z.array(z.string().min(1)).optional(),
});

export const ClarifyingQuestionsArraySchema = z.array(ClarifyingQuestionItemSchema)
  .min(2, 'Must generate at least 2 clarifying questions')
  .max(6, 'Must generate at most 6 clarifying questions');

const MAX_NORMALIZED_QUESTIONS = 6;
const MAX_NORMALIZED_OPTIONS = 5;
const MAX_NORMALIZED_QUESTION_CHARS = 250;
const MAX_NORMALIZED_OPTION_CHARS = 100;

/**
 * Normalizes clarifying questions from any raw LLM response format.
 * Translates provider variations into standard Bedrock Question objects with size limits
 * (250 chars per question, up to 5 options of 100 chars).
 */
export function normalizeQuestions(raw: any): Question[] {
  if (!raw) return [];

  let list: any[] = [];
  if (Array.isArray(raw)) {
    list = raw;
  } else if (raw && typeof raw === 'object') {
    if (Array.isArray(raw.questions)) {
      list = raw.questions;
    } else if (Array.isArray(raw.data)) {
      list = raw.data;
    } else if (Array.isArray(raw.clarifyingQuestions)) {
      list = raw.clarifyingQuestions;
    } else if (Array.isArray(raw.result)) {
      list = raw.result;
    } else {
      list = [raw];
    }
  } else if (typeof raw === 'string') {
    try {
      const cleaned = raw
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();
      const parsed = JSON.parse(cleaned);
      return normalizeQuestions(parsed);
    } catch {
      const match = raw.match(/\[\s*\{[\s\S]*\}\s*\]/);
      if (match) {
        try {
          return normalizeQuestions(JSON.parse(match[0]));
        } catch {
          return [];
        }
      }
      return [];
    }
  }

  const normalized: Question[] = [];

  list.forEach((item, index) => {
    if (!item || normalized.length >= MAX_NORMALIZED_QUESTIONS) return;

    if (typeof item === 'string') {
      const trimmed = item.trim().slice(0, MAX_NORMALIZED_QUESTION_CHARS);
      if (trimmed) {
        normalized.push({
          id: `q${index + 1}`,
          questionText: (trimmed.length < 8 ? `${trimmed} (Please specify)` : trimmed).slice(0, MAX_NORMALIZED_QUESTION_CHARS),
          questionType: 'free_text',
        });
      }
      return;
    }

    if (typeof item !== 'object') return;

    const id = String(item.id ?? item.key ?? item._id ?? item.index ?? `q${index + 1}`).slice(0, 100);

    const rawText =
      item.questionText ??
      item.question ??
      item.text ??
      item.title ??
      item.prompt ??
      item.label ??
      item.query ??
      item.q ??
      '';

    let questionText = String(rawText).trim();
    if (!questionText) {
      questionText = `Clarifying Question ${index + 1}`;
    } else if (questionText.length < 8) {
      questionText = `${questionText} (Please specify)`;
    }
    questionText = questionText.slice(0, MAX_NORMALIZED_QUESTION_CHARS);

    const rawType = String(
      item.questionType ??
      item.type ??
      item.question_type ??
      item.kind ??
      item.inputType ??
      ''
    ).toLowerCase();

    const rawOptions = item.options ?? item.choices ?? item.values ?? item.items ?? item.selection;
    let options: string[] | undefined = undefined;

    if (Array.isArray(rawOptions) && rawOptions.length > 0) {
      options = rawOptions
        .map((opt: any) => {
          if (typeof opt === 'string') return opt.trim();
          if (opt && typeof opt === 'object') {
            return String(opt.label ?? opt.text ?? opt.value ?? opt.name ?? JSON.stringify(opt)).trim();
          }
          return String(opt).trim();
        })
        .map((opt: string) => opt.slice(0, MAX_NORMALIZED_OPTION_CHARS))
        .filter((opt: string) => opt.length > 0)
        .slice(0, MAX_NORMALIZED_OPTIONS);

      if (options.length === 0) {
        options = undefined;
      }
    }

    let questionType: 'single_select' | 'multi_select' | 'free_text' = 'free_text';
    if (rawType.includes('multi') || rawType.includes('checkbox') || rawType.includes('multiple')) {
      questionType = 'multi_select';
    } else if (
      rawType.includes('single') ||
      rawType.includes('select') ||
      rawType.includes('choice') ||
      rawType.includes('radio') ||
      rawType.includes('dropdown') ||
      (options && options.length > 0 && !rawType.includes('text') && !rawType.includes('free'))
    ) {
      questionType = 'single_select';
    } else if (rawType.includes('free') || rawType.includes('text') || rawType.includes('input') || rawType.includes('string')) {
      questionType = 'free_text';
    } else if (options && options.length > 0) {
      questionType = 'single_select';
    }

    normalized.push({
      id,
      questionText,
      questionType,
      options: questionType !== 'free_text' && options && options.length > 0 ? options : undefined,
    });
  });

  return normalized;
}

/**
 * Conversational fluff phrases forbidden across all prompt generation modes.
 */
export const CONVERSATIONAL_FLUFF_PHRASES = [
  'sure, here is',
  'sure! here is',
  'certainly! here is',
  'certainly, here is',
  'here is your generated prompt',
  'here is the generated prompt',
  'here is your prompt',
  'i hope this helps',
  'hope this helps',
  'feel free to ask',
  'feel free to tweak',
  'as an ai language model',
  'as a large language model',
  'here\'s what i came up with',
  'happy prompting',
  'let me know if you need',
];

/**
 * Lazy code / placeholder stubs forbidden in production prompt blueprints.
 */
export const LAZY_STUB_PHRASES = [
  '// todo: implement',
  '// todo implement',
  '/* add logic here */',
  '// implement later',
  '[insert code here]',
  'TODO: Fill in',
  'add your code here',
  '// your code here',
];

/**
 * Coding and software engineering terms strictly forbidden when target is visual/cinematic media (image_generation, video_generation).
 */
export const MEDIA_FORBIDDEN_CODING_TERMS = [
  'react',
  'react 19',
  'react.js',
  'typescript',
  'javascript',
  'next.js',
  'nextjs',
  'vue',
  'vue.js',
  'angular',
  'svelte',
  'npm',
  'npm install',
  'npm packages',
  'npx',
  'yarn add',
  'pnpm add',
  'pip install',
  'import react',
  'usestate',
  'useeffect',
  'usecallback',
  'usememo',
  'interface props',
  'type props',
  'postgresql',
  'prisma',
  'drizzle',
  'mongodb',
  'mysql',
  'sqlite',
  'docker',
  'kubernetes',
  'rest api',
  'graphql',
  'fastapi',
  'express.js',
  'tsc --noemit',
  'vitest',
  'curl -f',
  'node.js',
  'nodejs',
  'package.json',
  'tsconfig.json',
  'tailwind.config',
  'npm run dev',
  'npm run build',
  'npm test',
];

/**
 * Blueprint Section Requirements for each target type.
 */
export interface BlueprintSectionRequirement {
  name: string;
  patterns: RegExp[];
  description: string;
}

export const TARGET_BLUEPRINT_SECTIONS: Record<string, BlueprintSectionRequirement[]> = {
  writing: [
    {
      name: 'Working Titles & Lead Hooks',
      patterns: [/working\s+titles?/i, /lead\s+hooks?/i, /opening\s+(?:angles?|hooks?)/i, /headline/i],
      description: 'Title options and opening hooks',
    },
    {
      name: 'Narrative Spine & Central Thesis',
      patterns: [/narrative\s+spine/i, /central\s+thesis/i, /core\s+thesis/i, /thesis/i],
      description: 'The central thesis and the argument it rests on',
    },
    {
      name: 'Section-by-Section Outline',
      patterns: [/section[-\s]by[-\s]section/i, /structural\s+outline/i, /\boutline\b/i],
      description: 'An outline of every section with its argument and evidence',
    },
    {
      name: 'Voice, Tone & Cadence Guide',
      patterns: [/\bvoice\b/i, /\btone\b/i, /cadence/i, /prose\s+style/i],
      description: 'How the piece should sound',
    },
    {
      name: 'Closing',
      patterns: [/climax/i, /closing/i, /\bending\b/i, /final\s+(?:thought|realization|section)/i, /call\s+to\s+action/i],
      description: 'How the piece ends',
    },
  ],

  image_generation: [
    {
      name: 'Visual Concept & Art Direction',
      patterns: [/visual\s+concept/i, /art\s+direction/i, /creative\s+vision/i, /aesthetic\s+genre/i],
      description: 'Art direction, artistic medium, aesthetic genre, or visual mood',
    },
    {
      name: 'Master Prompt Block',
      patterns: [/master\s+(?:midjourney|flux|dall-e|prompt)/i, /copy-paste/i, /```/i],
      description: 'Copy-pasteable prompt block for Midjourney, FLUX.1, or DALL-E 3',
    },
    {
      name: 'Optical & Cinematography Specifications',
      patterns: [/optical/i, /cinematograph/i, /camera\s+lens/i, /focal\s+length/i, /lighting\s+setup/i, /aperture\s+&/i, /depth\s+of\s+field/i],
      description: 'Lens specifications, lighting setup, or camera optics',
    },
    {
      name: 'Color Palette & Film Stock Profile',
      patterns: [/color\s+palette/i, /film\s+stock/i, /kodak/i, /cinestill/i, /technicolor/i, /color\s+grading/i],
      description: 'Color palette profile, film stock emulation, or color grading',
    },
    {
      name: 'Negative Prompt & Exclusion List',
      patterns: [/negative\s+prompt/i, /exclusion\s+list/i, /exclusions/i, /what\s+to\s+avoid/i],
      description: 'Negative prompt or exclusions list for Stable Diffusion / ComfyUI',
    },
    {
      name: 'Composition & Aspect Ratio Variations',
      patterns: [/aspect\s+ratio/i, /composition\s+&/i, /composition\s+variations/i, /--ar/i, /16:9/i],
      description: 'Composition rules, aspect ratio parameters (--ar), or layout variations',
    },
  ],

  video_generation: [
    {
      name: 'Cinematic Scene Overview & Vision',
      patterns: [/cinematic\s+scene/i, /scene\s+overview/i, /creative\s+vision/i, /visual\s+premise/i],
      description: 'Cinematic premise, mood, pacing, and visual atmosphere',
    },
    {
      name: 'Master Video Generation Prompt Block',
      patterns: [/master\s+(?:runway|sora|luma|kling|video\s+prompt)/i, /copy-paste/i, /```/i],
      description: 'Copy-pasteable video prompt block for Runway Gen-3, Sora, or Luma',
    },
    {
      name: 'Camera Motion & Shot Choreography',
      patterns: [/camera\s+(?:motion|movement|choreography|angle|tracking|pan|zoom|dolly)/i],
      description: 'Camera trajectories, movement speed, or shot choreography',
    },
    {
      name: 'Temporal Dynamics & Physical Simulation',
      patterns: [/temporal/i, /physics/i, /dynamics/i, /fps/i, /fluid/i, /slow-motion/i, /speed/i],
      description: 'Temporal dynamics, physics breakdown, particle movement, or speed ramping',
    },
    {
      name: 'Shot-by-Shot Timeline or Technical Settings',
      patterns: [/timeline/i, /storyboard/i, /shot-by-shot/i, /motion\s+control/i, /settings/i, /parameters/i],
      description: 'Storyboard timeline table or technical motion brush/slider settings',
    },
  ],

  coding_agent: [
    {
      name: 'Role Definition & Philosophy',
      patterns: [/role\s+definition/i, /role\s+persona/i, /operational\s+directives/i, /architectural\s+philosophy/i, /principal\s+software/i, /system\s+directive/i],
      description: 'Role definition and architectural persona',
    },
    {
      name: 'Master System Prompt Block',
      patterns: [/<directives>|<constraints>|<workflow>|<rules>/i, /master\s+system\s+prompt/i, /```/i],
      description: 'Enclosed system prompt block with strict XML directives or rules',
    },
    {
      name: 'File Tree Topology & Module Architecture',
      patterns: [/file\s+(?:tree|topology|structure)/i, /module\s+architecture/i, /directory\s+structure/i],
      description: 'Detailed file tree and component topology map',
    },
    {
      name: 'Strict Negative Constraints Matrix',
      patterns: [/negative[\s_-]+constraints/i, /anti-patterns/i, /never\s+do/i, /forbidden/i],
      description: 'Explicit negative constraints matrix (no any, no TODOs, no swallowed errors)',
    },
    {
      name: 'Concrete Schema Contracts',
      patterns: [/schema\s+contracts?/i, /interfaces?/i, /type\s+definitions?/i, /zod/i, /models?/i],
      description: 'Concrete TypeScript interfaces, Zod schemas, or data contracts',
    },
    {
      name: 'Phased Implementation & Verification Protocol',
      patterns: [/verification\s+(?:protocol|checklist)/i, /phased\s+implementation/i, /implementation\s+sequence/i, /automated\s+verification/i, /definition\s+of\s+done/i, /npm\s+run/i, /vitest/i, /tsc\s+--noEmit/i],
      description: 'Executable verification checklist with runnable terminal commands',
    },
  ],

  freelancer_brief: [
    {
      name: 'Executive Project Charter & Business Value',
      patterns: [/project\s+charter/i, /scope\s+of\s+work/i, /executive\s+summary/i, /business\s+value/i],
      description: 'Statement of work, executive summary, and project objectives',
    },
    {
      name: 'Phased Milestone Deliverables Matrix',
      patterns: [/milestone/i, /deliverables?\s+matrix/i, /acceptance\s+criteria/i],
      description: 'Phased milestones table with deliverables and acceptance criteria',
    },
    {
      name: 'UI/UX Design System Specification',
      patterns: [/design\s+system/i, /tokens?/i, /palette/i, /figma/i, /responsive/i],
      description: 'UI/UX design system tokens, color palettes, and responsive breakpoints',
    },
    {
      name: 'Client Handoff, Deployment & Staging',
      patterns: [/handoff/i, /deployment/i, /staging/i, /hosting/i, /playbook/i],
      description: 'Client handoff instructions, hosting setup, and domain DNS configuration',
    },
    {
      name: 'Scope Boundary & Out-of-Scope Protection',
      patterns: [/out-of-scope/i, /scope\s+boundar/i, /change\s+order/i],
      description: 'Explicit out-of-scope clauses and change order protections',
    },
  ],

  hackathon_pitch: [
    {
      name: '10x Pitch Hook & Problem-Solution Narrative',
      patterns: [/10x\s+pitch/i, /pitch\s+hook/i, /problem-solution/i, /why\s+now/i],
      description: 'High-impact 30-second opening statement and problem narrative',
    },
    {
      name: 'Live Demo Flow Script',
      patterns: [/demo\s+flow/i, /2-minute/i, /talking\s+points/i, /click\s+path/i],
      description: 'Step-by-step live demo script with presenter cues',
    },
    {
      name: 'Lean 24-Hour Sprint Plan',
      patterns: [/sprint\s+plan/i, /24-hour/i, /p0/i, /hours\s+0-12/i],
      description: 'P0 core happy path vs P1 stretch sprint timeline',
    },
    {
      name: 'Rapid Prototype Architecture & Shortcuts',
      patterns: [/rapid\s+prototype/i, /shortcuts?/i, /managed\s+integrations/i, /pre-built/i],
      description: 'Velocity-optimized stack shortcuts and managed APIs',
    },
    {
      name: 'Judging Rubric Optimization Checklist',
      patterns: [/judging\s+rubric/i, /scoring\s+tactics/i, /rubric\s+optimization/i, /10\/10/i],
      description: 'Tactical scoring guide for hackathon criteria',
    },
  ],

  no_code: [
    {
      name: 'Visual App Architecture & Platform Selection',
      patterns: [/visual\s+app/i, /platform\s+stack/i, /bubble/i, /flutterflow/i, /webflow/i],
      description: 'Visual builder selection and frontend/backend platform topology',
    },
    {
      name: 'Entity Relationship & Data Collections Table',
      patterns: [/data\s+collections?/i, /entity\s+relationship/i, /tables?/i, /linked\s+records/i],
      description: 'Collections table, data types, and linked records',
    },
    {
      name: 'Visual Page & Component Topology',
      patterns: [/page\s+topology/i, /component\s+hierarchy/i, /containers?/i, /repeating\s+groups?/i],
      description: 'Page layout hierarchy and component conditionals',
    },
    {
      name: 'Step-by-Step Automation & Webhook Recipes',
      patterns: [/automation/i, /webhook\s+recipes?/i, /make\.com/i, /zapier/i, /workflows?/i],
      description: 'Trigger-to-action automation flows and webhooks',
    },
    {
      name: 'No-Code Limits, Workarounds & Security Guardrails',
      patterns: [/no-code\s+limits?/i, /workarounds?/i, /security\s+guardrails/i, /backend\s+prox/i],
      description: 'API key security, pagination workarounds, and error retries',
    },
  ],
};

/**
 * Checks whether user's initial idea specifically asked for coding/software implementation.
 */
export function isIdeaRequestingCode(ideaText?: string): boolean {
  if (!ideaText) return false;
  const lower = ideaText.toLowerCase();
  const codeIntents = [
    'react', 'next.js', 'vue', 'angular', 'svelte', 'typescript', 'javascript',
    'python', 'django', 'fastapi', 'flask', 'node', 'express',
    'build an app', 'create an app', 'write code', 'fullstack', 'backend', 'frontend',
    'software', 'web app', 'mobile app', 'api', 'database', 'sql', 'postgres',
    'repository', 'git', 'cli', 'library', 'npm package', 'pypi', 'shader code', 'glsl'
  ];
  return codeIntents.some(intent => lower.includes(intent));
}

/**
 * Detects forbidden terms in text using strict word boundary matching.
 */
export function detectForbiddenTerms(
  text: string,
  targetType: string,
  userIdea?: string
): { forbiddenTerms: string[]; fluffTerms: string[]; lazyStubs: string[] } {
  if (!text) return { forbiddenTerms: [], fluffTerms: [], lazyStubs: [] };

  const forbiddenTerms: string[] = [];
  const fluffTerms: string[] = [];
  const lazyStubs: string[] = [];

  const lowerText = text.toLowerCase();
  const resolvedRole = roleKey(targetType);
  const isMedia = resolvedRole === 'image_generation' || resolvedRole === 'video_generation';
  const ideaWantsCode = isIdeaRequestingCode(userIdea);

  // 1. Check for media forbidden coding terms (only if target is media and user didn't ask for code)
  if (isMedia && !ideaWantsCode) {
    for (const term of MEDIA_FORBIDDEN_CODING_TERMS) {
      // Escape regex special chars in term
      const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      // Use boundary check if term starts/ends with alphanumeric
      const prefix = /^\w/.test(term) ? '\\b' : '';
      const suffix = /\w$/.test(term) ? '\\b' : '';
      const regex = new RegExp(`${prefix}${escaped}${suffix}`, 'i');
      if (regex.test(lowerText)) {
        forbiddenTerms.push(term);
      }
    }
  }

  // 2. Check for conversational fluff
  for (const phrase of CONVERSATIONAL_FLUFF_PHRASES) {
    if (lowerText.includes(phrase)) {
      fluffTerms.push(phrase);
    }
  }

  // 3. Check for lazy stubs / placeholders
  for (const stub of LAZY_STUB_PHRASES) {
    if (lowerText.includes(stub.toLowerCase())) {
      lazyStubs.push(stub);
    }
  }

  return { forbiddenTerms, fluffTerms, lazyStubs };
}

const QUESTION_COUNT: Record<QuestionReply['clarity'], { min: number; max: number }> = {
  vague: { min: 2, max: 4 },
  partial: { min: 1, max: 3 },
  clear: { min: 0, max: 1 },
};

const INTERNAL_QUESTION_TEXT = /UNTRUSTED_USER_INPUT|not_a_request|off_topic|not_allowed|needs_support|OUTPUT FORMAT \(strict\)|FOCUS FOR THIS FIELD|STEP [123]\. (?:INTENT|CLARITY|QUESTIONS)/i;

/**
 * Best guess of a prompt document's role from the sections it contains (for refine).
 */
export function inferRoleFromDocument(text: string): string | null {
  if (!text || !text.trim()) return null;
  const scores = Object.entries(TARGET_BLUEPRINT_SECTIONS)
    .map(([role, sections]) => ({
      role,
      score: sections.filter((s) => s.patterns.some((p) => p.test(text))).length / Math.max(1, sections.length),
    }))
    .sort((a, b) => b.score - a.score);
  const [best, next] = scores;
  if (!best || best.score < 0.6 || best.score - (next?.score ?? 0) < 0.15) return null;
  return best.role;
}

/**
 * Validates generated clarifying questions against the v2 reply object (and legacy JSON arrays),
 * clarity counts (vague: 2..4, partial: 1..3, clear: 0..1), internal instruction leaks, and forbidden terms.
 */
export function validateQuestionsOutput(
  rawText: string,
  targetType: string,
  userIdea?: string,
  options?: { force?: boolean }
): ValidationResult<Question[]> {
  const issues: ValidationIssue[] = [];

  if (!rawText || !rawText.trim()) {
    issues.push({ type: 'length', message: 'Questions response is empty' });
    return { isValid: false, issues, forbiddenTermsFound: [], missingSections: [] };
  }

  let reply: QuestionReply;
  try {
    reply = parseQuestionReply(rawText);
  } catch (err: any) {
    issues.push({
      type: 'schema',
      message: err?.message || 'Output does not contain a JSON question reply object or array',
    });
    return { isValid: false, issues, forbiddenTermsFound: [], missingSections: [] };
  }

  const isForced = options?.force === true;
  if (reply.intent === 'not_allowed' || reply.intent === 'needs_support') {
    return {
      isValid: true,
      issues: [],
      forbiddenTermsFound: [],
      missingSections: [],
      data: [],
      intent: reply.intent,
      clarity: 'vague',
    };
  }

  if ((reply.intent === 'not_a_request' || reply.intent === 'off_topic') && !isForced) {
    return {
      isValid: true,
      issues: [],
      forbiddenTermsFound: [],
      missingSections: [],
      data: [],
      intent: reply.intent,
      clarity: 'vague',
    };
  }

  const clarity: QuestionReply['clarity'] = options?.force === true ? 'vague' : reply.clarity;
  const { min, max } = QUESTION_COUNT[clarity];
  const parsed = reply.questions.slice(0, max);

  const schema = z
    .array(ClarifyingQuestionItemSchema)
    .min(min, `Must generate at least ${min} clarifying question${min === 1 ? '' : 's'}`)
    .max(max, `Must generate at most ${max} clarifying question${max === 1 ? '' : 's'}`);

  const zodResult = schema.safeParse(parsed);
  if (!zodResult.success) {
    for (const error of zodResult.error.issues) {
      issues.push({
        type: 'schema',
        message: `${error.path.join('.')}: ${error.message}`,
      });
    }
  }

  const fullTextToScan = JSON.stringify(parsed);
  if (INTERNAL_QUESTION_TEXT.test(fullTextToScan)) {
    issues.push({
      type: 'wrapper_leak',
      message: "Questions repeat Bedrock's internal instructions",
    });
  }

  const { forbiddenTerms, fluffTerms } = detectForbiddenTerms(fullTextToScan, targetType, userIdea);

  if (forbiddenTerms.length > 0) {
    for (const term of forbiddenTerms) {
      issues.push({
        type: 'forbidden_term',
        term,
        message: `Question text contains forbidden coding term "${term}" for target "${targetName(targetType)}"`,
      });
    }
  }

  if (fluffTerms.length > 0) {
    for (const term of fluffTerms) {
      issues.push({
        type: 'fluff',
        term,
        message: `Output contains conversational filler phrase "${term}"`,
      });
    }
  }

  const isValid = issues.length === 0 && zodResult.success;
  return {
    isValid,
    issues,
    forbiddenTermsFound: forbiddenTerms,
    missingSections: [],
    data: isValid ? (zodResult.data as Question[]) : (parsed as Question[]),
    intent: 'request',
    clarity,
  };
}

/**
 * Validates synthesized prompt document against blueprint schema sections and forbidden-term list.
 */
export function validateSynthesisOutput(
  output: string,
  targetType: string,
  userIdea?: string
): ValidationResult<string> {
  const issues: ValidationIssue[] = [];
  const missingSections: string[] = [];

  const trimmed = (output || '').trim();

  // 1. Check for Leaked JSON wrappers
  if (
    (trimmed.startsWith('{') && (trimmed.includes('"promptText"') || trimmed.includes('"updatedMarkdown"') || trimmed.includes('"content"'))) ||
    (trimmed.startsWith('```json') && trimmed.endsWith('```'))
  ) {
    issues.push({
      type: 'wrapper_leak',
      message: 'Output leaked a raw JSON wrapper object instead of pure markdown specification.',
    });
  }

  // 2. Check for Leaked System Directives
  if (trimmed.includes('BEDROCK_CORE_GUARDRAILS') || trimmed.includes('<UNTRUSTED_USER_INPUT>')) {
    issues.push({
      type: 'wrapper_leak',
      message: 'Output leaked internal framework prompt delimiters into the user document.',
    });
  }

  // 3. Minimum Length Check
  if (!output || trimmed.length < 150) {
    issues.push({
      type: 'length',
      message: `Prompt output is too short (${trimmed.length} characters). Minimum required is 150 characters.`,
    });
  }

  // 3. Detect Forbidden Terms, Conversational Fluff & Lazy Placeholders
  const { forbiddenTerms, fluffTerms, lazyStubs } = detectForbiddenTerms(trimmed, targetType, userIdea);

  for (const term of forbiddenTerms) {
    issues.push({
      type: 'forbidden_term',
      term,
      message: `Prompt contains forbidden coding term "${term}" for media target "${targetName(targetType)}".`,
    });
  }

  for (const fluff of fluffTerms) {
    issues.push({
      type: 'fluff',
      term: fluff,
      message: `Prompt begins or contains conversational filler "${fluff}".`,
    });
  }

  for (const stub of lazyStubs) {
    issues.push({
      type: 'forbidden_term',
      term: stub,
      message: `Prompt contains lazy placeholder stub "${stub}". Full implementation is required.`,
    });
  }

  // 4. Check Blueprint Section Requirements (Schema)
  const resolvedRole = roleKey(targetType);
  const blueprintKey = resolvedRole === 'freelance_brief' ? 'freelancer_brief' : resolvedRole;
  const requirements = TARGET_BLUEPRINT_SECTIONS[blueprintKey] || TARGET_BLUEPRINT_SECTIONS.coding_agent;
  for (const req of requirements) {
    const hasSection = req.patterns.some(pattern => pattern.test(trimmed));
    if (!hasSection) {
      missingSections.push(req.name);
      issues.push({
        type: 'schema',
        section: req.name,
        message: `Missing required blueprint section: "${req.name}" (${req.description}).`,
      });
    }
  }

  const isValid = issues.length === 0;

  return {
    isValid,
    issues,
    forbiddenTermsFound: forbiddenTerms,
    missingSections,
    data: output,
  };
}

/**
 * Builds a targeted, surgical repair message to instruct the LLM to fix validation failures on retry.
 */
export function buildRepairMessage(params: {
  previousOutput: string;
  validation: ValidationResult<any>;
  targetType: string;
  userIdea: string;
  mode: 'synthesis' | 'questions' | 'refine';
}): { repairUserPrompt: string; repairSystemPrompt: string } {
  const { previousOutput, validation, targetType, userIdea, mode } = params;

  const forbiddenTermsStr = validation.forbiddenTermsFound.join(', ');
  const missingSectionsStr = validation.missingSections.map(s => `  - ${s}`).join('\n');
  const issuesListStr = validation.issues.map(i => `  • ${i.message}`).join('\n');

  if (mode === 'questions') {
    const repairSystemPrompt = `You are Bedrock's Quality Guard Engine.
Your task is to fix and regenerate the JSON reply that previously failed validation.
CRITICAL MANDATES:
1. Output MUST be strictly ONE valid JSON object without markdown fences, comments, or backticks, matching:
   { "intent": "request" | "not_a_request", "clarity": "vague" | "partial" | "clear", "questions": [...] }.
2. Each question object MUST have "id" (string), "questionText" (string), "questionType" ('single_select' | 'multi_select' | 'free_text'), and "options" (3 to 5 short strings for select types). Keep "questions" empty when "intent" is "not_a_request" or "clarity" is "clear".
${validation.forbiddenTermsFound.length > 0 ? `3. STRICT FORBIDDEN TERMS: The following terms are 100% prohibited: [${forbiddenTermsStr}]. DO NOT mention code, databases, or frameworks.` : ''}
4. NO conversational fluff or preamble.`;

    const repairUserPrompt = `REPAIR DIRECTIVE:
Your previous question reply failed Bedrock quality validation for target "${targetName(targetType)}".

Validation Errors Found:
${issuesListStr}

Initial User Project Idea:
${userIdea}

Regenerate the JSON reply object now, resolving every error above and asking only what is still missing.`;

    return { repairUserPrompt, repairSystemPrompt };
  }

  // Synthesis Mode Repair Message
  const repairSystemPrompt = `You are Bedrock's Senior Production Quality Auditor and Chief Architect.
The previous prompt synthesis failed Bedrock production quality validation and violated mandatory architectural guardrails.
You MUST immediately regenerate the entire specification adhering strictly to the required blueprint schema.

CRITICAL REPAIR RULES:
1. ZERO CONVERSATIONAL FLUFF: Never output greetings, preambles, or conversational transitions. Start directly with '# [Project Title] - Master Specification'.
2. PURGE ALL FORBIDDEN TERMS: ${validation.forbiddenTermsFound.length > 0 ? `The target is "${targetName(targetType)}". The following forbidden terms were detected and MUST be eliminated completely: [${forbiddenTermsStr}]. DO NOT mention any software frameworks, npm packages, or coding syntax.` : 'Eliminate all lazy stubs, placeholders, and filler.'}
3. ENFORCE ALL REQUIRED BLUEPRINT SECTIONS: The output MUST explicitly contain every missing section:
${missingSectionsStr}
4. PUBLICATION-GRADE MARKDOWN: Output strictly in pure GitHub-flavored Markdown. Do NOT wrap in JSON objects, quotes, or codeblocks.`;

  const repairUserPrompt = `CRITICAL ARCHITECTURAL REPAIR REQUIRED:
Target Specification Type: "${targetName(targetType)}"
Project Concept: "${userIdea}"

YOUR PREVIOUS ATTEMPT FAILED WITH THE FOLLOWING VALIDATION VIOLATIONS:
${issuesListStr}

${validation.forbiddenTermsFound.length > 0 ? `❌ FORBIDDEN TERMS DETECTED: [${forbiddenTermsStr}]\nThis target is "${targetName(targetType)}". Software/programming terms are strictly forbidden. You must completely replace them with domain-appropriate specifications.` : ''}

${validation.missingSections.length > 0 ? `❌ MISSING REQUIRED SECTIONS:\n${missingSectionsStr}` : ''}

Your Complete Previous Attempt:
"""
${previousOutput}
"""

Write the entire production-grade prompt document again now. Keep every part of the previous attempt that is right, word for word, and every bracketed fill-in field.
Resolve ALL violations listed above, include EVERY required blueprint section, remove all forbidden terms, and begin directly with the document title in Markdown.`;

  return { repairUserPrompt, repairSystemPrompt };
}

/**
 * Deterministically sanitizes prompt output by stripping conversational preambles and leaked JSON wrappers.
 */
export function sanitizePromptOutput(text: string): string {
  if (!text) return '';
  let cleaned = text.trim();

  // Strip JSON wrapping e.g. {"promptText": "..."}
  if (cleaned.startsWith('{') && cleaned.includes('"promptText"')) {
    try {
      const parsed = JSON.parse(cleaned);
      if (typeof parsed.promptText === 'string') {
        cleaned = parsed.promptText.trim();
      }
    } catch {
      // Fallback regex
      const match = cleaned.match(/"promptText"\s*:\s*"([\s\S]*?)"\s*\}?$/);
      if (match && match[1]) {
        cleaned = match[1].replace(/\\n/g, '\n').replace(/\\"/g, '"');
      }
    }
  }

  // Strip leading conversational preambles
  const preamblePatterns = [
    /^(?:Sure|Certainly|Here is|Here's|Below is)[^\n]*\n+/i,
    /^(?:Here is your (?:bespoke|production|updated|generated)?\s*prompt[^\n]*)\n+/i,
  ];
  for (const pat of preamblePatterns) {
    cleaned = cleaned.replace(pat, '').trim();
  }

  // Strip trailing conversational sign-offs
  const signoffPatterns = [
    /\n+(?:I hope this helps|Let me know if you need|Feel free to ask)[^\n]*$/i,
    /\n+(?:Happy prompting!|Enjoy creating!)[^\n]*$/i,
  ];
  for (const pat of signoffPatterns) {
    cleaned = cleaned.replace(pat, '').trim();
  }

  return stripInternalChecklist(cleaned);
}

/**
 * Removes Bedrock's own internal checklist ("PRE-FLIGHT SILENT SELF-AUDIT", meant for the model only) when a model
 * copies it into the document.
 */
export function stripInternalChecklist(text: string): string {
  return text
    .replace(/(^|\n)(?:#{1,6}\s*|\*\*)[^\n]*SELF-AUDIT[^\n]*\n[\s\S]*?(?=\n#{1,6}\s|$)/gi, '$1')
    .trim();
}
