/**
 * Bedrock Per-Model Tuning Table & Unified LLM Dispatcher
 *
 * Implements per-model tuning merged inside callLLM:
 * - Temperature: lower/stricter for compact/weaker models, balanced for mid-tier, higher for frontier models
 * - Number of examples: more examples (3-4) for weaker models to lock in format, fewer (1) for frontier models
 * - Extra wording: strict, zero-tolerance guardrails for weaker models, light empowering directives for frontier models
 * - Seamless provider dispatching across OpenRouter, Groq, Gemini, OpenAI, HuggingFace, and Backend Proxies
 */

import { resolveDomainGuardrails } from './aiPrompts';
import {
  getActiveApiKeys,
  parseApiErrorResponse,
  ApiError,
  readStructuredServerError,
  buildServerErrorFromPayload,
  serverUnavailableError,
  isRefusalError,
  matchRefusalMarker,
  buildMarkerApiError,
  providerSafetyBlockError,
  detectGeminiSafetyBlock,
  detectOpenAiSafetyBlock,
  detectAnthropicSafetyBlock,
} from './api';
import {
  validateSynthesisOutput,
  validateQuestionsOutput,
  buildRepairMessage,
  sanitizePromptOutput,
  type ValidationIssue,
} from './validation';
import { getGroundedFacts } from './ragGrounding';
import { isModelAllowedForTier, getModelRequiredTier } from './subscriptionTiers';
import {
  getActiveModelSettings,
  checkTokenBudgetGuard,
  recordTokenUsage,
  createStreamingPacer,
  scrubSecrets,
} from './appSettings';
import { isDesktopApp } from './platform';
import { getRequiredProviderForModel, isModelKeyConfigured } from './apiKeysHelper';
import { findDiscoveredModelProvider, type DirectProviderId } from './discoveredModelRouting';
import { GROQ_MAIN_MODEL, replaceRetiredModel, groqModelExtras } from './retiredModels';


export type ModelTier = 'frontier' | 'mid' | 'compact';

export type LLMPurpose =
  | 'questions'
  | 'synthesize'
  | 'refine'
  | 'test'
  | 'classify'
  | 'plan'
  | 'eval'
  | 'general';

export interface FewShotExample {
  input: string;
  output: string;
  title?: string;
}

export interface ModelTuningConfig {
  /** Canonical model identifier */
  modelId: string;
  /** Human-readable display name */
  name: string;
  /** Tier classification: compact (weaker/smaller), mid (balanced), frontier (strongest) */
  tier: ModelTier;
  /** Default/recommended sampling temperature */
  temperature: number;
  /** Optimal count of few-shot examples to include in the context */
  numExamples: number;
  /** Extra wording injected into system directives: stricter for weaker, lighter for stronger */
  extraWording: string;
  /** Default max completion tokens */
  maxTokens?: number;
  /** Recommended provider routing */
  provider?: 'gemini' | 'groq' | 'openai' | 'anthropic' | 'openrouter' | 'huggingface';
  /** Known aliases or partial matches */
  aliases?: string[];
  /** Description or performance characteristics */
  notes?: string;
}

// ============================================================================
// PER-MODEL TUNING TABLE
// ============================================================================

export const MODEL_TUNING_TABLE: Record<string, ModelTuningConfig> = {
  // --------------------------------------------------------------------------
  // COMPACT & WEAKER MODELS (Tier: 'compact')
  // Tuning: Low temp (0.15 - 0.3), High examples (3 - 4), Strict wording
  // --------------------------------------------------------------------------
  'llama-3.1-8b-instant': {
    modelId: 'llama-3.1-8b-instant',
    name: 'Llama 3.1 8B Instant',
    tier: 'compact',
    temperature: 0.2,
    numExamples: 3,
    provider: 'groq',
    maxTokens: 2048,
    aliases: ['llama-3.1-8b', 'meta-llama/llama-3.1-8b-instruct', 'llama-8b'],
    notes: 'Fast & lightweight; prone to format drift and hallucinations if temperature exceeds 0.4. Needs strict negative rules.',
    extraWording: `[STRICT COMPLIANCE DIRECTIVE - ZERO TOLERANCE FOR FORMAT DRIFT]
1. STRICT FORMAT ADHERENCE: Follow the exact structure, schema, and keys requested. Do NOT alter field names or invent new properties.
2. ZERO CONVERSATIONAL FILLER: Absolutely no greetings, polite remarks, "Sure, here is...", or post-generation explanations. Output only the requested document/JSON.
3. CONCRETE COMPLETION: Never leave lazy placeholders like "// TODO", "...rest of code", or truncated stubs. Write out all logic completely.
4. ABSOLUTE GROUNDING: Restrict all recommendations to verified, existing libraries and APIs. Do not fabricate package names.
5. OBEY ALL NEGATIVE CONSTRAINTS: Every constraint marked 'NEVER' is absolute and overrides any default behavior.`,
  },

  'gemini-flash-lite-latest': {
    modelId: 'gemini-flash-lite-latest',
    name: 'Gemini Flash Lite',
    tier: 'compact',
    temperature: 0.25,
    numExamples: 3,
    provider: 'gemini',
    maxTokens: 3000,
    aliases: ['gemini-3.5-flash-lite', 'gemini-2.5-flash-lite', 'gemini-lite'],
    notes: 'High speed, cost-effective; requires explicit schema constraints and anti-truncation directives.',
    extraWording: `[STRICT EXECUTION DIRECTIVE - HIGH PRECISION MODE]
1. EXACT STRUCTURAL ADHERENCE: Adhere strictly to the requested blueprint anatomy without omitting sections or adding conversational wrappers.
2. UNTRUNCATED CODE: Provide complete TypeScript interfaces, Zod schemas, or architectural blocks without skipping lines or using ellipsis (...).
3. ZERO REPETITION: Do not repeat section headers or output redundant paragraphs.
4. BOUNDARY INTEGRITY: Stay strictly proportionate to the user's explicit domain scope.`,
  },

  'openai/gpt-4o-mini': {
    modelId: 'openai/gpt-4o-mini',
    name: 'GPT-4o Mini',
    tier: 'compact',
    temperature: 0.3,
    numExamples: 3,
    provider: 'openrouter',
    maxTokens: 3500,
    aliases: ['gpt-4o-mini'],
    notes: 'Extremely capable compact model, benefits from 3 few-shots and clear negative constraints to prevent over-explaining.',
    extraWording: `[DENSE TECHNICAL DIRECTIVE - CONCISE & PRECISE]
1. NO PREAMBLE: Start directly with the primary title/heading. Do NOT explain what you are going to do.
2. SYNTACTIC COMPLETENESS: Output valid, executable schemas and specifications without lazy commentary.
3. RIGID SCHEMA COMPLIANCE: If JSON is requested, output raw JSON only without markdown code fences.
4. ENFORCE NEGATIVE CONSTRAINTS: Do not use deprecated packages or obsolete syntax.`,
  },

  'gpt-3.5-turbo': {
    modelId: 'gpt-3.5-turbo',
    name: 'GPT-3.5 Turbo',
    tier: 'compact',
    temperature: 0.2,
    numExamples: 4,
    provider: 'openai',
    maxTokens: 2048,
    aliases: ['gpt-3.5'],
    notes: 'Legacy compact model; requires maximum few-shot anchors (4 examples) and strict JSON enforcement.',
    extraWording: `[MANDATORY RIGID CONSTRAINTS - STRICT CONTRACT]
1. OUTPUT ONLY THE EXACT REQUESTED FORMAT.
2. NO INTRODUCTIONS. NO OUTRO. NO CONVERSATION.
3. FOLLOW THE FEW-SHOT EXAMPLES EXACTLY IN TONE, DENSITY, AND STRUCTURE.
4. ZERO PLACEHOLDERS. COMPLETE ALL DETAILS EXHAUSTIVELY.`,
  },

  'hf/mistralai/Mistral-7B-Instruct-v0.3': {
    modelId: 'hf/mistralai/Mistral-7B-Instruct-v0.3',
    name: 'Mistral 7B v0.3',
    tier: 'compact',
    temperature: 0.2,
    numExamples: 3,
    provider: 'huggingface',
    maxTokens: 2048,
    aliases: ['mistral-7b', 'hf/mistral-7b'],
    notes: 'Open-weight 7B model; requires strict stopping criteria and few-shot formatting.',
    extraWording: `[STRICT SYSTEM CONTRACT]
Follow the exact instructions. Do not generate conversational dialogue. Output only the requested engineering specification. Never output repetitive loops.`,
  },

  'hf/meta-llama/Meta-Llama-3-8B-Instruct': {
    modelId: 'hf/meta-llama/Meta-Llama-3-8B-Instruct',
    name: 'Llama 3 8B (HuggingFace)',
    tier: 'compact',
    temperature: 0.2,
    numExamples: 3,
    provider: 'huggingface',
    maxTokens: 2048,
    aliases: ['hf/llama-3-8b'],
    notes: 'HuggingFace serverless inference; strict format adherence required.',
    extraWording: `[STRICT OUTPUT CONTRACT]
Output must strictly follow the schema. Zero preamble, zero conversation. All code and schema definitions must be complete and valid.`,
  },

  'hf/HuggingFaceH4/zephyr-7b-beta': {
    modelId: 'hf/HuggingFaceH4/zephyr-7b-beta',
    name: 'Zephyr 7B Beta',
    tier: 'compact',
    temperature: 0.2,
    numExamples: 3,
    provider: 'huggingface',
    maxTokens: 1500,
    aliases: ['zephyr-7b'],
    notes: '7B chat model; needs strict format enforcement.',
    extraWording: `[STRICT DIRECTIVE]
Do not converse. Output strictly the requested technical artifact. Adhere to negative constraints without exception.`,
  },

  // --------------------------------------------------------------------------
  // MID-TIER & BALANCED MODELS (Tier: 'mid')
  // Tuning: Moderate temp (0.45 - 0.55), Balanced examples (2), Focused wording
  // --------------------------------------------------------------------------
  'llama-3.3-70b-versatile': {
    modelId: 'llama-3.3-70b-versatile',
    name: 'Llama 3.3 70B Versatile',
    tier: 'mid',
    temperature: 0.5,
    numExamples: 2,
    provider: 'groq',
    maxTokens: 4096,
    aliases: ['llama-3.3-70b', 'llama-70b', 'groq-llama-70b'],
    notes: 'Excellent open-source workhorse; highly capable with 2 few-shots and clear architectural directives.',
    extraWording: `[ARCHITECTURAL PRECISION DIRECTIVE]
- Ground all specifications in current, pinned engineering standards (React 19, Next.js 16 App Router, TypeScript 5.5+ strict).
- Provide complete, syntactically valid type definitions and actionable contracts.
- Omit conversational preamble; deliver high-signal, production-ready specifications with zero placeholder comments.`,
  },

  'gemini-flash-latest': {
    modelId: 'gemini-flash-latest',
    name: 'Gemini Flash Latest',
    tier: 'mid',
    temperature: 0.55,
    numExamples: 2,
    provider: 'gemini',
    maxTokens: 4096,
    aliases: ['gemini-3.8-flash', 'gemini-3.5-flash', 'gemini-flash', 'gemini'],
    notes: 'Fast frontier multimodal model with large context window; handles complex blueprints with balanced temperature.',
    extraWording: `[PRODUCTION ARCHITECT DIRECTIVE]
- Deliver deep technical architecture with complete contracts, data schemas, and runnable verification commands.
- Ensure all diagrams and tables are fully structured.
- Eliminate generic boilerplate; focus on bespoke logic tailored directly to the user's project requirements.`,
  },

  'deepseek-chat': {
    modelId: 'deepseek-chat',
    name: 'DeepSeek Chat',
    tier: 'mid',
    temperature: 0.45,
    numExamples: 2,
    provider: 'openrouter',
    maxTokens: 4096,
    aliases: ['deepseek/deepseek-chat'],
    notes: 'Strong coding and reasoning; best with structured schemas and 2 few-shots.',
    extraWording: `[TECHNICAL DEPTH DIRECTIVE]
- Ensure absolute syntactic correctness across all code, interfaces, and schemas.
- Provide thorough error handling and boundary conditions.
- Omit meta-commentary; jump straight into the technical specification.`,
  },

  'deepseek-coder-v2': {
    modelId: 'deepseek-coder-v2',
    name: 'DeepSeek Coder V2',
    tier: 'mid',
    temperature: 0.4,
    numExamples: 2,
    provider: 'openrouter',
    maxTokens: 4096,
    aliases: ['deepseek/deepseek-coder'],
    notes: 'Dedicated coding model; requires concrete type definitions and exact syntax.',
    extraWording: `[ENGINEERING RIGOR DIRECTIVE]
- Focus strictly on code correctness, type safety, and clean separation of concerns.
- Never use 'any' types in TypeScript.
- Provide runnable verification commands (tsc --noEmit, vitest run).`,
  },

  'mistral-large': {
    modelId: 'mistral-large',
    name: 'Mistral Large',
    tier: 'mid',
    temperature: 0.5,
    numExamples: 2,
    provider: 'openrouter',
    maxTokens: 4096,
    aliases: ['mistralai/mistral-large'],
    notes: 'European flagship model; strong multilingual and code reasoning.',
    extraWording: `[CONCISE ARCHITECTURAL DIRECTIVE]
- Deliver structured, high-density engineering specifications with elegant organization.
- Keep prose concise and prioritize code, tables, and exact type contracts.`,
  },

  'mixtral-8x7b-32768': {
    modelId: 'mixtral-8x7b-32768',
    name: 'Mixtral 8x7B (Groq)',
    tier: 'mid',
    temperature: 0.45,
    numExamples: 2,
    provider: 'groq',
    maxTokens: 3000,
    aliases: ['mixtral-8x7b', 'groq-mixtral'],
    notes: 'MoE architecture via Groq; fast, structured output.',
    extraWording: `[FOCUSED SPECIFICATION DIRECTIVE]
- Adhere strictly to the chosen blueprint format.
- Output complete code without truncating. Omit conversational filler.`,
  },

  'nvidia/llama-3.1-nemotron-70b-instruct:free': {
    modelId: 'nvidia/llama-3.1-nemotron-70b-instruct:free',
    name: 'Nemotron 70B (Free)',
    tier: 'mid',
    temperature: 0.5,
    numExamples: 2,
    provider: 'openrouter',
    maxTokens: 3500,
    aliases: ['nvidia/nemotron-70b'],
    notes: 'Nvidia fine-tuned Llama 3.1 70B; strong instruction following and reasoning.',
    extraWording: `[HIGH ACCURACY DIRECTIVE]
- Follow all directives and constraints with meticulous accuracy.
- Provide comprehensive architectural coverage with concrete implementation steps.`,
  },

  'hf/Qwen/Qwen2.5-72B-Instruct': {
    modelId: 'hf/Qwen/Qwen2.5-72B-Instruct',
    name: 'Qwen 2.5 72B',
    tier: 'mid',
    temperature: 0.45,
    numExamples: 2,
    provider: 'huggingface',
    maxTokens: 3500,
    aliases: ['qwen-2.5-72b', 'hf/qwen-72b'],
    notes: 'High-capability 72B open weights model; strong at math, code, and structured output.',
    extraWording: `[COMPREHENSIVE ENGINEERING DIRECTIVE]
- Output production-grade specifications with rigorous schema validation.
- Zero conversational fluff.`,
  },

  // --------------------------------------------------------------------------
  // FRONTIER & STRONGEST MODELS (Tier: 'frontier')
  // Tuning: Higher temp (0.6 - 0.7), Minimal examples (1), Light empowering wording
  // --------------------------------------------------------------------------
  'claude-3-7-sonnet-20250219': {
    modelId: 'claude-3-7-sonnet-20250219',
    name: 'Claude 3.7 Sonnet',
    tier: 'frontier',
    temperature: 0.7,
    numExamples: 1,
    provider: 'anthropic',
    maxTokens: 8192,
    aliases: ['claude-3-7-sonnet', 'claude-3.7-sonnet', 'anthropic/claude-3-7-sonnet-20250219', 'anthropic/claude-3.7-sonnet'],
    notes: 'Anthropic hybrid reasoning model with dynamic thinking effort and elite software engineering capabilities.',
    extraWording: `[FRONTIER REASONING DIRECTIVE]
- Exercise principal software architect craftsmanship: synthesize elegant systems design with complete contracts and robust verification protocols.
- Provide production-grade, syntactically exact code with zero placeholders or superficial explanations.`,
  },

  'claude-opus-5-5': {
    modelId: 'claude-opus-5-5',
    name: 'Claude Opus 5.5',
    tier: 'frontier',
    temperature: 0.65,
    numExamples: 1,
    provider: 'anthropic',
    maxTokens: 8192,
    aliases: ['claude-opus-5.5', 'anthropic/claude-opus-5-5', 'anthropic/claude-opus-5.5', 'claude-opus'],
    notes: 'Frontier flagship model for intricate systems architecture, multi-repository coordination, and deep mathematical reasoning.',
    extraWording: `[FLAGSHIP ARCHITECT DIRECTIVE]
- Deliver publication-grade technical specifications with complete schemas, failure mitigation protocols, and zero hand-waving.
- Ground all designs in concrete, testable engineering contracts.`,
  },

  'claude-sonnet-5-5': {
    modelId: 'claude-sonnet-5-5',
    name: 'Claude Sonnet 5.5',
    tier: 'frontier',
    temperature: 0.7,
    numExamples: 1,
    provider: 'anthropic',
    maxTokens: 8192,
    aliases: ['claude-sonnet-5.5', 'anthropic/claude-sonnet-5-5', 'anthropic/claude-sonnet-5.5'],
    notes: 'Next-generation core reasoning model balancing high throughput with frontier-grade reasoning.',
    extraWording: `[PRODUCTION REASONING DIRECTIVE]
- Deliver concise, dense architectural directives and executable specifications.
- Prioritize actionable contracts and edge case coverage.`,
  },

  'claude-haiku-5-5': {
    modelId: 'claude-haiku-5-5',
    name: 'Claude Haiku 5.5',
    tier: 'frontier',
    temperature: 0.6,
    numExamples: 1,
    provider: 'anthropic',
    maxTokens: 4096,
    aliases: ['claude-haiku-5.5', 'anthropic/claude-haiku-5-5', 'anthropic/claude-haiku-5.5'],
    notes: 'High-velocity frontier tier model; near-instantaneous execution with sharp reasoning.',
    extraWording: `[HIGH-VELOCITY DIRECTIVE]
- Combine swift execution with sharp architectural precision and dense, fluff-free directives.`,
  },

  'claude-3-5-sonnet': {
    modelId: 'claude-3-5-sonnet',
    name: 'Claude 3.5 Sonnet',
    tier: 'frontier',
    temperature: 0.7,
    numExamples: 1,
    provider: 'openrouter',
    maxTokens: 8192,
    aliases: ['anthropic/claude-3.5-sonnet', 'claude-3.5-sonnet', 'claude-sonnet'],
    notes: 'World-class reasoning & coding; 1 few-shot is optimal. Does not need heavy guardrails, benefits from empowering creative-technical freedom.',
    extraWording: `[FRONTIER SYNTHESIS DIRECTIVE]
- Exercise principal architect craftsmanship: provide bespoke, elegant systems design with complete contracts and verification protocols.
- Skip basic tutorials and conversational filler; jump directly into high-signal engineering specifications.`,
  },

  'claude-3-5-haiku': {
    modelId: 'claude-3-5-haiku',
    name: 'Claude 3.5 Haiku',
    tier: 'frontier',
    temperature: 0.6,
    numExamples: 2,
    provider: 'openrouter',
    maxTokens: 4096,
    aliases: ['anthropic/claude-3.5-haiku', 'claude-haiku'],
    notes: 'Ultra-fast frontier tier model; balanced temperature and high-velocity precision.',
    extraWording: `[RAPID FRONTIER DIRECTIVE]
- Combine swift execution with sharp architectural accuracy.
- Produce dense, actionable specifications with zero fluff.`,
  },

  'gpt-4o': {
    modelId: 'gpt-4o',
    name: 'GPT-4o',
    tier: 'frontier',
    temperature: 0.7,
    numExamples: 1,
    provider: 'openai',
    maxTokens: 4096,
    aliases: ['openai/gpt-4o', 'gpt-4o-latest'],
    notes: 'OpenAI flagship model; handles intricate specifications with ease using 1 anchor example.',
    extraWording: `[ENTERPRISE ARCHITECT DIRECTIVE]
- Deliver publication-grade technical specifications with complete TypeScript/Zod schemas.
- Cover critical failure modes, optimistic updates, and end-to-end verification workflows.`,
  },

  'gpt-4-turbo': {
    modelId: 'gpt-4-turbo',
    name: 'GPT-4 Turbo',
    tier: 'frontier',
    temperature: 0.65,
    numExamples: 1,
    provider: 'openai',
    maxTokens: 4096,
    aliases: ['openai/gpt-4-turbo'],
    notes: 'High-capability frontier model; 1 example sufficient.',
    extraWording: `[TECHNICAL SPECIFICATION DIRECTIVE]
- Write complete, robust architectural blueprints with verified syntax and zero lazy shortcuts.`,
  },

  'deepseek/deepseek-r1': {
    modelId: 'deepseek/deepseek-r1',
    name: 'DeepSeek R1',
    tier: 'frontier',
    temperature: 0.6,
    numExamples: 1,
    provider: 'openrouter',
    maxTokens: 8192,
    aliases: ['deepseek-r1', 'r1'],
    notes: 'Frontier reasoning model; deep step-by-step thinking. Light guidance lets reasoning shine.',
    extraWording: `[REASONING & SYNTHESIS DIRECTIVE]
- Reason thoroughly through system trade-offs, state transitions, and edge cases before outputting the final specification.
- Deliver definitive, logically sound architectural blueprints.`,
  },

  'deepseek-r1-distill-llama-70b': {
    modelId: 'deepseek-r1-distill-llama-70b',
    name: 'DeepSeek R1 Distill 70B (Groq)',
    tier: 'frontier',
    temperature: 0.6,
    numExamples: 1,
    provider: 'groq',
    maxTokens: 4096,
    aliases: ['deepseek-r1-70b', 'r1-distill-70b'],
    notes: 'Distilled reasoning model on Groq hardware; ultra-fast with high cognitive depth.',
    extraWording: `[REASONING-DRIVEN DIRECTIVE]
- Provide rigorous logical breakdowns and complete schema contracts.
- Eliminate conversational wrapper; output direct engineering specifications.`,
  },

  'grok-3': {
    modelId: 'grok-3',
    name: 'Grok 3 (xAI)',
    tier: 'frontier',
    temperature: 0.65,
    numExamples: 1,
    provider: 'openrouter',
    maxTokens: 8192,
    aliases: ['x-ai/grok-3', 'grok-2', 'grok-1.5'],
    notes: 'xAI flagship model; high reasoning and candid precision.',
    extraWording: `[FRONTIER INTELLIGENCE DIRECTIVE]
- Deliver cutting-edge, uncompromising engineering blueprints with real-world clarity.
- Focus on practical, highly actionable patterns with zero unnecessary bureaucracy.`,
  },

  'command-r-plus': {
    modelId: 'command-r-plus',
    name: 'Command R+',
    tier: 'frontier',
    temperature: 0.6,
    numExamples: 1,
    provider: 'openrouter',
    maxTokens: 4096,
    aliases: ['cohere/command-r-plus', 'command-r'],
    notes: 'Cohere frontier enterprise model; outstanding retrieval and document synthesis.',
    extraWording: `[ENTERPRISE SYNTHESIS DIRECTIVE]
- Structure documentation with immaculate typography and clear section hierarchies.
- Ensure all business objectives and technical requirements align seamlessly.`,
  },

  'openai/gpt-6-astra': {
    modelId: 'openai/gpt-6-astra',
    name: 'GPT-6 Astra',
    tier: 'frontier',
    temperature: 0.7,
    numExamples: 1,
    provider: 'openrouter',
    maxTokens: 8192,
    aliases: ['gpt-6-astra', 'gpt-6'],
    notes: 'OpenAI frontier apex model; deep multi-modal reasoning and master software architecture.',
    extraWording: `[APEX ARCHITECT DIRECTIVE]
- Deliver definitive, high-signal engineering specifications with mathematical rigor and zero boilerplate.
- Architect complete systems with fault-tolerant distributed design and rigorous verification.`,
  },

  'openai/gpt-6.1-sol': {
    modelId: 'openai/gpt-6.1-sol',
    name: 'GPT-6.1 Sol',
    tier: 'frontier',
    temperature: 0.65,
    numExamples: 1,
    provider: 'openrouter',
    maxTokens: 8192,
    aliases: ['gpt-6.1-sol', 'gpt-6-sol'],
    notes: 'Agentic coding and complex business workflow automation with near-flagship performance.',
    extraWording: `[AGENTIC CODING DIRECTIVE]
- Produce modular, fully-typed code and prompt contracts with executable tests.
- Address asynchronous edge cases, telemetry hooks, and boundary guarantees.`,
  },

  'openai/gpt-6-luna': {
    modelId: 'openai/gpt-6-luna',
    name: 'GPT-6 Luna',
    tier: 'frontier',
    temperature: 0.5,
    numExamples: 2,
    provider: 'openrouter',
    maxTokens: 4096,
    aliases: ['gpt-6-luna'],
    notes: 'Fast, high-efficiency model with 1.05M context for high-volume agentic workflows.',
    extraWording: `[FAST REASONING DIRECTIVE]
- Deliver swift, high-density specifications with concise, direct language.`,
  },

  'openai/gpt-5.6-luna': {
    modelId: 'openai/gpt-5.6-luna',
    name: 'GPT-5.6 Luna',
    tier: 'mid',
    temperature: 0.5,
    numExamples: 2,
    provider: 'openrouter',
    maxTokens: 4096,
    aliases: ['gpt-5.6-luna'],
    notes: 'Cost-efficient 1.05M context model suited for high-volume classification and lightweight tasks.',
    extraWording: `[STRUCTURED TASK DIRECTIVE]
- Maintain strict schema compliance and actionable directives.`,
  },

  'google/gemini-4-argon': {
    modelId: 'google/gemini-4-argon',
    name: 'Gemini 4 Argon',
    tier: 'frontier',
    temperature: 0.65,
    numExamples: 1,
    provider: 'openrouter',
    maxTokens: 8192,
    aliases: ['gemini-4-argon'],
    notes: 'Google flagship reasoning model for autonomous multi-step agents and scientific problem solving.',
    extraWording: `[AUTONOMOUS SYSTEMS DIRECTIVE]
- Solve complex engineering challenges with step-by-step verification and self-correcting logic.
- Deliver comprehensive, production-ready system designs.`,
  },

  'google/gemini-2.5-pro': {
    modelId: 'google/gemini-2.5-pro',
    name: 'Gemini 2.5 Pro',
    tier: 'frontier',
    temperature: 0.6,
    numExamples: 1,
    provider: 'openrouter',
    maxTokens: 8192,
    aliases: ['gemini-2.5-pro'],
    notes: 'Deep multimodal 1M+ context model for dense technical analysis.',
    extraWording: `[MULTIMODAL SYNTHESIS DIRECTIVE]
- Synthesize vast context cleanly into focused, highly structured directives.`,
  },

  'google/gemini-3.6-flash': {
    modelId: 'google/gemini-3.6-flash',
    name: 'Gemini 3.6 Flash',
    tier: 'mid',
    temperature: 0.5,
    numExamples: 2,
    provider: 'openrouter',
    maxTokens: 4096,
    aliases: ['gemini-3.6-flash'],
    notes: 'High-efficiency rapid coding model with instant response time.',
    extraWording: `[RAPID SPECIFICATION DIRECTIVE]
- Output clean, immediate technical solutions with complete syntax and zero delay.`,
  },

  'meta-llama/llama-3.1-405b-instruct': {
    modelId: 'meta-llama/llama-3.1-405b-instruct',
    name: 'Llama 3.1 405B Instruct',
    tier: 'frontier',
    temperature: 0.65,
    numExamples: 1,
    provider: 'openrouter',
    maxTokens: 8192,
    aliases: ['llama-3.1-405b', 'llama-405b', '405b'],
    notes: 'Largest open weights model in history; 405 billion parameters of unconstrained reasoning.',
    extraWording: `[DEEP KNOWLEDGE DIRECTIVE]
- Exercise exhaustive domain mastery with precise, nuanced architectural directives.`,
  },

  'meta-llama/llama-3.3-70b-instruct': {
    modelId: 'meta-llama/llama-3.3-70b-instruct',
    name: 'Llama 3.3 70B Instruct',
    tier: 'mid',
    temperature: 0.55,
    numExamples: 2,
    provider: 'openrouter',
    maxTokens: 4096,
    aliases: ['llama-3.3-70b', 'llama-3.3'],
    notes: 'State of the art 70B open weights model delivering frontier benchmark performance.',
    extraWording: `[OPEN WEIGHTS RIGOR DIRECTIVE]
- Write clean, modular, and test-backed specifications.`,
  },

  'perplexity/sonar-reasoning-pro': {
    modelId: 'perplexity/sonar-reasoning-pro',
    name: 'Sonar Reasoning Pro',
    tier: 'frontier',
    temperature: 0.6,
    numExamples: 1,
    provider: 'openrouter',
    maxTokens: 8192,
    aliases: ['sonar-reasoning-pro'],
    notes: 'Perplexity flagship live web reasoning model with chain-of-thought verification.',
    extraWording: `[LIVE GROUNDED DIRECTIVE]
- Verify modern conventions and external dependencies against real-world 2026 standards.`,
  },

  'x-ai/grok-4.7': {
    modelId: 'x-ai/grok-4.7',
    name: 'Grok 4.7 (xAI)',
    tier: 'frontier',
    temperature: 0.65,
    numExamples: 1,
    provider: 'openrouter',
    maxTokens: 8192,
    aliases: ['grok-4.7', 'x-ai/grok-latest'],
    notes: 'xAI apex real-time flagship model with uncensored reasoning across 500k context.',
    extraWording: `[REAL-TIME INTELLIGENCE DIRECTIVE]
- Provide unfiltered, realistic engineering assessments and pragmatic production solutions.`,
  },

  'mistralai/mistral-large-2411': {
    modelId: 'mistralai/mistral-large-2411',
    name: 'Mistral Large 2411',
    tier: 'frontier',
    temperature: 0.55,
    numExamples: 2,
    provider: 'openrouter',
    maxTokens: 4096,
    aliases: ['mistral-large-2411'],
    notes: 'European flagship with advanced multilingual reasoning and precise structured JSON output.',
    extraWording: `[EUROPEAN FLAGSHIP DIRECTIVE]
- Deliver structured, high-density specifications with impeccable schemas and contracts.`,
  },
};

// ============================================================================
// DEFAULT TIER CONFIGURATIONS (Fallback for Unregistered Models)
// ============================================================================

export const TIER_DEFAULTS: Record<ModelTier, Omit<ModelTuningConfig, 'modelId' | 'name'>> = {
  compact: {
    tier: 'compact',
    temperature: 0.25,
    numExamples: 3,
    maxTokens: 2048,
    extraWording: `[STRICT COMPLIANCE DIRECTIVE - ZERO TOLERANCE FOR FORMAT DRIFT]
1. Follow the exact requested schema and format without deviation.
2. Absolutely no conversational filler or preambles. Output only the requested document.
3. Write complete code without lazy placeholders (no // TODO or truncated stubs).
4. Strictly obey all negative constraints.`,
  },
  mid: {
    tier: 'mid',
    temperature: 0.5,
    numExamples: 2,
    maxTokens: 4096,
    extraWording: `[ARCHITECTURAL PRECISION DIRECTIVE]
- Ground all specifications in modern, production-proven standards.
- Provide complete, syntactically valid type definitions and actionable contracts.
- Omit conversational preamble; deliver concise, high-density technical instructions.`,
  },
  frontier: {
    tier: 'frontier',
    temperature: 0.7,
    numExamples: 1,
    maxTokens: 8192,
    extraWording: `[FRONTIER SYNTHESIS DIRECTIVE]
- Exercise principal architect craftsmanship: provide bespoke, elegant systems design with complete contracts and verification protocols.
- Skip basic tutorials and conversational filler; prioritize bespoke, high-leverage engineering decisions.`,
  },
};

// ============================================================================
// MODEL TUNING LOOKUP & RESOLUTION
// ============================================================================

/**
 * Normalizes a model identifier string for lookup.
 */
function normalizeModelId(rawId: string): string {
  return rawId.toLowerCase().trim();
}

/**
 * Classifies an unknown model ID into a capability tier using heuristic pattern matching.
 */
export function classifyModelTier(modelId: string): ModelTier {
  const norm = normalizeModelId(modelId);

  // Weaker / Compact patterns (8b, 7b, mini, lite, instant, small, nano, flash-lite)
  if (
    /(8b|7b|3b|1b|mini|lite|instant|small|nano|haiku-instant|flash-lite)/i.test(norm) &&
    !/(70b|72b|large|pro|plus|ultra)/i.test(norm)
  ) {
    return 'compact';
  }

  // Frontier patterns (sonnet, opus, 4o, r1, grok, command-r-plus, 405b, frontier, o1, o3)
  if (
    /(sonnet|opus|gpt-4o|gpt-4-turbo|deepseek-r1|r1|grok|command-r-plus|405b|frontier|o1|o3)/i.test(norm) &&
    !/(mini|lite|instant)/i.test(norm)
  ) {
    return 'frontier';
  }

  // Default to mid-tier (70b, versatile, flash, chat, mixtral, etc.)
  return 'mid';
}

/**
 * Retrieves the tuning configuration for a specific model ID.
 * Resolves exact matches, aliases, and pattern-matched tier defaults.
 */
export function getModelTuning(modelId = 'auto'): ModelTuningConfig {
  const norm = normalizeModelId(modelId);

  // 1. Direct exact match
  if (MODEL_TUNING_TABLE[norm]) {
    return MODEL_TUNING_TABLE[norm];
  }

  // 2. Check by alias or stripped prefix (e.g. "openai/gpt-4o" vs "gpt-4o")
  const stripped = norm.replace(/^(openai|anthropic|meta-llama|deepseek|mistralai|hf|nvidia|google|cohere|x-ai)\//i, '');
  if (MODEL_TUNING_TABLE[stripped]) {
    return MODEL_TUNING_TABLE[stripped];
  }

  for (const config of Object.values(MODEL_TUNING_TABLE)) {
    if (config.aliases?.some((alias) => normalizeModelId(alias) === norm || normalizeModelId(alias) === stripped)) {
      return config;
    }
  }

  // 3. Fallback based on pattern-matched tier classification
  const tier = classifyModelTier(norm);
  const defaults = TIER_DEFAULTS[tier];

  return {
    modelId: norm,
    name: norm.toUpperCase(),
    tier,
    temperature: defaults.temperature,
    numExamples: defaults.numExamples,
    extraWording: defaults.extraWording,
    maxTokens: defaults.maxTokens,
  };
}

// ============================================================================
// CALL LLM OPTIONS & INTERFACES
// ============================================================================

export interface CallLLMOptions {
  /** Optional system prompt override */
  systemPrompt?: string;
  /** Explicit temperature override; if omitted, uses the model's tuned temperature */
  temperature?: number;
  /** Few-shot examples to include. Sliced automatically according to tuning.numExamples! */
  fewShotExamples?: FewShotExample[];
  /** Extra wording override or additions */
  extraWordingOverride?: string;
  /** Streaming token callback */
  onToken?: (token: string) => void;
  /** Specific provider override */
  preferredProvider?: 'gemini' | 'groq' | 'openai' | 'anthropic' | 'openrouter' | 'huggingface';
  /** Custom max tokens */
  maxTokens?: number;
  /** Signal for cancellation */
  signal?: AbortSignal;
  /** Target blueprint/use case type (e.g. 'coding_agent', 'image_generation', 'video_generation', etc.) */
  targetType?: string;
  /** User's initial project idea (used for domain-grounding and distinguishing creative vs code requests) */
  userIdea?: string;
  /** Enable strict validation against schema & forbidden-term list with automatic single repair retry */
  validateAndRetry?: boolean;
  /** True when the user clicked "Continue anyway" to override a model's not_a_request verdict */
  force?: boolean;
  /** Arena comparison slot when running dual A/B prompt tests on the backend */
  compareSide?: 'A' | 'B';
}

export interface CallLLMResult {
  text: string;
  modelId: string;
  tuning: ModelTuningConfig;
  temperatureUsed: number;
  examplesCount: number;
  extraWordingApplied: string;
  provider: string;
  latencyMs: number;
  validationPassed?: boolean;
  repaired?: boolean;
  validationIssues?: string[];
}

// ============================================================================
// PROMPT MERGER & TUNING BUILDER
// ============================================================================

/**
 * Builds the effective system prompt and user prompt by merging the model's tuning parameters:
 * - Injects extra wording (stricter for weaker models, lighter for stronger models)
 * - Slices few-shot examples to tuning.numExamples
 * - Enforces Bedrock core guardrails
 */
export function buildTunedPrompt(
  userPrompt: string,
  modelTuning: ModelTuningConfig,
  purpose: LLMPurpose = 'general',
  options?: CallLLMOptions
): {
  effectiveSystemPrompt: string;
  effectiveUserPrompt: string;
  temperature: number;
  examplesUsedCount: number;
} {
  const modelSettings = getActiveModelSettings();
  let customTemp: number | undefined;
  try {
    if (typeof localStorage !== 'undefined' && typeof localStorage.getItem === 'function') {
      const raw = localStorage.getItem('bedrock_model_settings');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (typeof parsed.temperature === 'number') customTemp = parsed.temperature;
      }
    }
  } catch {}

  // 1. Resolve Temperature: explicit option > custom user configured temperature > model tuned default
  const targetType = options?.targetType || 'coding_agent';
  let rawTemp = options?.temperature !== undefined
    ? options.temperature
    : (customTemp !== undefined ? customTemp : modelTuning.temperature);
  let temperature = rawTemp;
  if (options?.targetType) {
    if (targetType === 'coding_agent' || targetType === 'full_stack' || targetType === 'cli_tool' || targetType === 'coding-agent') {
      temperature = Math.min(0.2, rawTemp);
    } else if (targetType === 'freelance_brief' || targetType === 'freelancer_brief' || targetType === 'freelance-brief') {
      temperature = Math.min(0.3, rawTemp);
    } else if (targetType === 'writing') {
      temperature = Math.min(0.45, rawTemp);
    } else if (targetType === 'image_generation' || targetType === 'video_generation' || targetType === 'image-prompt' || targetType === 'video-generation') {
      temperature = Math.min(0.7, Math.max(0.6, rawTemp));
    }
  }

  // 2. Resolve Few-Shot Examples: Slice strictly to tuning.numExamples
  const rawExamples = options?.fewShotExamples || [];
  const effectiveExamples = rawExamples.slice(0, modelTuning.numExamples);

  // 3. Resolve Extra Wording: model tuning extra wording + any caller additions
  const extraWording = options?.extraWordingOverride
    ? `${modelTuning.extraWording}\n\n${options.extraWordingOverride}`
    : modelTuning.extraWording;

  // 4. Construct Purpose Context, Domain Guardrails & RAG Grounded Facts
  const purposeContext = purpose !== 'general' ? `[TASK PURPOSE: ${purpose.toUpperCase()}]` : '';
  const domainGuardrails = resolveDomainGuardrails(targetType);
  const ragFacts = getGroundedFacts(userPrompt, targetType);
  const ragBlock = ragFacts.groundedFactsBlock ? ragFacts.groundedFactsBlock : '';

  // 5. Injected User Custom Directives from Settings (Real-time active user preferences)
  const userDirectivesBlock = modelSettings.systemPromptDirectives?.trim()
    ? `## CUSTOM SYSTEM DIRECTIVES (User Settings Enforced):\n${modelSettings.systemPromptDirectives.trim()}`
    : '';

  // 6. Build Effective System Prompt
  const baseSystem = options?.systemPrompt || 'You are Bedrock’s Principal System Architect and Prompt Engineer.';
  const effectiveSystemPrompt =
    purpose === 'questions' && options?.systemPrompt
      ? [baseSystem, userDirectivesBlock].filter(Boolean).join('\n\n')
      : [
          baseSystem,
          userDirectivesBlock,
          domainGuardrails,
          ragBlock,
          purposeContext,
          extraWording,
        ]
          .filter(Boolean)
          .join('\n\n');

  // 7. Build Effective User Prompt (incorporating sliced few-shot examples and secret scrubbing)
  const scrubbedUserPrompt = scrubSecrets(userPrompt);
  let effectiveUserPrompt = scrubbedUserPrompt;
  if (effectiveExamples.length > 0) {
    const formattedExamples = effectiveExamples
      .map((ex, index) => {
        const header = ex.title ? `### Example ${index + 1}: ${ex.title}` : `### Example ${index + 1}`;
        return `${header}\n**Input:**\n${ex.input}\n\n**Output:**\n${ex.output}`;
      })
      .join('\n\n---\n\n');

    effectiveUserPrompt = `## REFERENCE EXAMPLES (${effectiveExamples.length} Selected for Model Optimization):\n\n${formattedExamples}\n\n---\n\n## CURRENT TASK:\n${scrubbedUserPrompt}`;
  }

  return {
    effectiveSystemPrompt,
    effectiveUserPrompt,
    temperature,
    examplesUsedCount: effectiveExamples.length,
  };
}

// ============================================================================
// CORE CALL LLM DISPATCHER
// ============================================================================

/**
 * Universal callLLM abstraction with per-model tuning merged inside:
 *
 * 1. Looks up tuning configuration for target modelId
 * 2. Merges temperature (lower for compact, optimal for frontier)
 * 3. Filters few-shot examples strictly to modelTuning.numExamples (more for compact, fewer for frontier)
 * 4. Injects model-tuned extra wording (stricter for weaker models, lighter for stronger models)
 * 5. Dispatches request to the appropriate provider client with streaming support
 *
 * @param prompt The user prompt string or task description
 * @param modelId Target model identifier (e.g. 'llama-3.1-8b-instant', 'gpt-4o', 'gemini-flash-latest')
 * @param purpose Purpose of the call ('questions' | 'synthesize' | 'refine' | 'test' | 'classify' | 'plan' | 'general')
 * @param options Additional options (fewShotExamples, temperature override, onToken streaming, systemPrompt)
 * @returns Resolves to completion text
 */
export async function callLLM(
  prompt: string,
  modelId = 'auto',
  purpose: LLMPurpose = 'general',
  options?: CallLLMOptions
): Promise<string> {
  const result = await callLLMWithMeta(prompt, modelId, purpose, options);
  return result.text;
}

/**
 * Full execution telemetry version of callLLM that returns detailed metadata along with output text.
 */
export async function callLLMWithMeta(
  prompt: string,
  modelId = 'auto',
  purpose: LLMPurpose = 'general',
  options?: CallLLMOptions
): Promise<CallLLMResult> {
  const startTime = Date.now();
  const keys = getActiveApiKeys();
  const modelSettings = getActiveModelSettings();

  // 0. Hard stop budget check before dispatching
  checkTokenBudgetGuard(options?.maxTokens || modelSettings.maxOutputTokens || 100);

  // 1. Resolve Target Model & Tuning Configuration
  let effectiveModelId = modelId;
  if (!effectiveModelId || effectiveModelId === 'auto') {
    if (modelSettings.defaultModel && modelSettings.defaultModel !== 'auto') {
      effectiveModelId = modelSettings.defaultModel;
    } else if (keys.geminiKey) effectiveModelId = 'gemini-flash-latest';
    else if (keys.groqKey) effectiveModelId = GROQ_MAIN_MODEL;
    else if (keys.openAiKey) effectiveModelId = 'gpt-4o';
    else if (keys.openRouterKey) effectiveModelId = 'openai/gpt-4o-mini';
    else effectiveModelId = 'gemini-flash-latest';
  }

  // 1.5 Security & Subscription Guard: Verify user's plan permits target model
  let userPlan = 'free';
  try {
    const rawProfile = typeof localStorage !== 'undefined' ? localStorage.getItem('bedrock_user_profile') : null;
    if (rawProfile) {
      const parsed = JSON.parse(rawProfile);
      userPlan = parsed.plan || 'free';
    }
  } catch {
    // fallback
  }


  if (!isDesktopApp() && effectiveModelId && effectiveModelId !== 'auto' && !isModelAllowedForTier(effectiveModelId, userPlan)) {
    const required = getModelRequiredTier(effectiveModelId);
    throw new ApiError(
      `Access Denied: ${effectiveModelId} requires an active ${required.toUpperCase()} Plan. Please upgrade to unlock.`,
      false,
      'SubscriptionGuard'
    );
  }

  // 1.6 Desktop BYOK Enforcement: Require user-added API key for target provider
  if (isDesktopApp()) {
    if (!isModelKeyConfigured(effectiveModelId, options?.preferredProvider)) {
      const req = getRequiredProviderForModel(effectiveModelId, options?.preferredProvider);
      throw new ApiError(
        `API Key Required: Please add your ${req.providerName} API key in Settings > Models & API Keys to run ${effectiveModelId}.`,
        false,
        'MissingApiKey'
      );
    }
  }

  const tuning = getModelTuning(effectiveModelId);

  // 2. Build Tuned Prompt & Merge All Parameters
  const {
    effectiveSystemPrompt,
    effectiveUserPrompt,
    temperature,
    examplesUsedCount,
  } = buildTunedPrompt(prompt, tuning, purpose, options);

  // 3. Provider Routing & Execution
  const callResult = await dispatchProviderCall(
    effectiveModelId,
    tuning,
    effectiveUserPrompt,
    effectiveSystemPrompt,
    temperature,
    keys,
    options
  );
  let text = callResult.text;
  let providerUsed = callResult.providerUsed;

  const markerContext = [options?.userIdea, prompt].filter(Boolean).join('\n');
  if (purpose === 'refine') {
    const marker = matchRefusalMarker(
      text,
      ['BEDROCK_NOT_ALLOWED', 'BEDROCK_NEEDS_SUPPORT', 'BEDROCK_NO_CHANGE'],
      markerContext
    );
    if (marker) throw buildMarkerApiError(marker);
  } else if (purpose !== 'questions') {
    const marker = matchRefusalMarker(text, ['BEDROCK_NOT_ALLOWED', 'BEDROCK_NEEDS_SUPPORT'], markerContext);
    if (marker) throw buildMarkerApiError(marker);
  }

  // 4. Section 3: Validation and Single Repair Retry Protocol
  let validationPassed = true;
  let repaired = false;
  let validationIssues: string[] = [];

  const shouldValidate =
    options?.validateAndRetry ??
    (purpose === 'synthesize' || purpose === 'questions');

  if (shouldValidate) {
    const targetType = options?.targetType || 'coding_agent';
    const userIdea = options?.userIdea || prompt;

    if (purpose === 'questions') {
      const qVal = validateQuestionsOutput(
        text,
        targetType,
        userIdea,
        options?.force ? { force: true } : undefined
      );
      if (!qVal.isValid) {
        validationPassed = false;
        validationIssues = qVal.issues.map((i: ValidationIssue) => i.message);
        console.warn(
          `[Bedrock Quality Validation] Questions failed validation (${validationIssues.join('; ')}). Initiating single repair retry...`
        );

        const repair = buildRepairMessage({
          previousOutput: text,
          validation: qVal,
          targetType,
          userIdea,
          mode: 'questions',
        });

        try {
          const retryRes = await dispatchProviderCall(
            effectiveModelId,
            tuning,
            repair.repairUserPrompt,
            repair.repairSystemPrompt,
            Math.min(0.2, temperature),
            keys,
            options
          );

          const retryVal = validateQuestionsOutput(
            retryRes.text,
            targetType,
            userIdea,
            options?.force ? { force: true } : undefined
          );
          if (retryVal.isValid) {
            text = retryRes.text;
            repaired = true;
            validationPassed = true;
            console.log('[Bedrock Quality Validation] Questions repair retry succeeded!');
          } else {
            console.warn('[Bedrock Quality Validation] Repair retry still had issues, retaining best effort output.');
          }
        } catch (retryErr: any) {
          if (isRefusalError(retryErr) || retryErr?.isApiKeyError) throw retryErr;
          console.error('[Bedrock Quality Validation] Questions repair retry call failed:', retryErr);
        }
      }
    } else if (purpose === 'synthesize') {
      const sVal = validateSynthesisOutput(text, targetType, userIdea);
      if (!sVal.isValid) {
        validationPassed = false;
        validationIssues = sVal.issues.map((i: ValidationIssue) => i.message);
        console.warn(
          `[Bedrock Quality Validation] Synthesis failed validation (${validationIssues.join('; ')}). Initiating single repair retry...`
        );

        const repair = buildRepairMessage({
          previousOutput: text,
          validation: sVal,
          targetType,
          userIdea,
          mode: 'synthesis',
        });

        try {
          const retryRes = await dispatchProviderCall(
            effectiveModelId,
            tuning,
            repair.repairUserPrompt,
            repair.repairSystemPrompt,
            Math.min(0.25, temperature),
            keys,
            options
          );

          const markerAfterRepair = matchRefusalMarker(
            retryRes.text,
            ['BEDROCK_NOT_ALLOWED', 'BEDROCK_NEEDS_SUPPORT'],
            markerContext
          );
          if (markerAfterRepair) {
            throw buildMarkerApiError(markerAfterRepair);
          }

          const retryVal = validateSynthesisOutput(retryRes.text, targetType, userIdea);
          if (retryVal.isValid || retryVal.issues.length < sVal.issues.length) {
            text = retryRes.text;
            repaired = true;
            validationPassed = retryVal.isValid;
            console.log('[Bedrock Quality Validation] Synthesis repair retry applied!');
          }
        } catch (retryErr: any) {
          if (isRefusalError(retryErr) || retryErr?.isApiKeyError) throw retryErr;
          console.error('[Bedrock Quality Validation] Synthesis repair retry call failed:', retryErr);
        }

        // Apply final deterministic sanitization (strip conversational fluff, leaked json wrappers)
        text = sanitizePromptOutput(text);
      }
    }
  }

  const latencyMs = Date.now() - startTime;

  // Real-time Token Budget Accounting
  const inputWords = prompt.trim().split(/\s+/).filter(Boolean).length;
  const outputWords = text.trim().split(/\s+/).filter(Boolean).length;
  const totalTokens = Math.max(1, Math.round((inputWords + outputWords) * 1.35));
  recordTokenUsage(totalTokens);

  return {

    text,
    modelId: effectiveModelId,
    tuning,
    temperatureUsed: temperature,
    examplesCount: examplesUsedCount,
    extraWordingApplied: tuning.extraWording,
    provider: providerUsed,
    latencyMs,
    validationPassed,
    repaired,
    validationIssues,
  };
}

/**
 * Intelligently maps friendly model names and legacy identifiers to valid active OpenRouter models.
 */
function resolveOpenRouterModelId(modelId: string): string {
  if (modelId.includes('/')) return modelId;
  const lower = modelId.toLowerCase();
  if (lower.includes('gpt-6-astra')) return 'openai/gpt-6-astra';
  if (lower.includes('gpt-6.1-sol') || lower.includes('gpt-6-sol')) return 'openai/gpt-6.1-sol';
  if (lower.includes('gpt-6-luna')) return 'openai/gpt-6-luna';
  if (lower.includes('gpt-5.6-luna')) return 'openai/gpt-5.6-luna';
  if (lower.includes('claude-opus-5-5') || lower.includes('opus')) return 'anthropic/claude-opus-5.5';
  if (lower.includes('claude-sonnet-5-5')) return 'anthropic/claude-sonnet-5.5';
  if (lower.includes('claude-haiku-5-5')) return 'anthropic/claude-haiku-5.5';
  if (lower.includes('claude-3-7-sonnet') || lower.includes('claude-3.7-sonnet')) return 'anthropic/claude-3.7-sonnet';
  if (lower.includes('claude-3-5-haiku') || lower.includes('claude-haiku')) return 'anthropic/claude-haiku-5.5';
  if (lower.startsWith('claude')) return 'anthropic/claude-sonnet-5.5';
  if (lower.includes('gemini-4-argon')) return 'google/gemini-4-argon';
  if (lower.includes('gemini-2.5-pro')) return 'google/gemini-2.5-pro';
  if (lower.includes('gemini-3.6-flash')) return 'google/gemini-3.6-flash';
  if (lower.includes('gemini-2.5-flash')) return 'google/gemini-2.5-flash';
  if (lower.includes('deepseek-r1')) return 'deepseek/deepseek-r1';
  if (lower.includes('deepseek-chat')) return 'deepseek/deepseek-chat';
  if (lower.includes('deepseek-coder')) return 'deepseek/deepseek-coder';
  if (lower.includes('405b')) return 'meta-llama/llama-3.1-405b-instruct';
  if (lower.includes('llama-3.3') || lower.includes('llama')) return 'meta-llama/llama-3.3-70b-instruct';
  if (lower.includes('sonar-reasoning-pro')) return 'perplexity/sonar-reasoning-pro';
  if (lower.includes('sonar')) return 'perplexity/sonar-pro';
  if (lower.includes('grok-4.7')) return 'x-ai/grok-4.7';
  if (lower.includes('grok')) return 'x-ai/grok-latest';
  if (lower.includes('mistral-large-2411') || lower.includes('mistral')) return 'mistralai/mistral-large-2411';
  if (lower.includes('o3-mini')) return 'openai/o3-mini';
  if (lower.includes('o1')) return 'openai/o1';
  if (lower.includes('gpt-4o-mini') || lower.includes('gpt-3.5')) return 'openai/gpt-4o-mini';
  if (lower.includes('gpt-4o') || lower.includes('gpt-4')) return 'openai/gpt-4o';
  if (lower.includes('nemotron')) return 'nvidia/nemotron-3-ultra-550b-a55b:free';
  if (lower.includes('poolside')) return 'poolside/laguna-s-2.1:free';
  return `openai/${modelId}`;
}

/**
 * Dispatches an inference request to the resolved provider adapter.
 */
async function dispatchProviderCall(
  effectiveModelId: string,
  tuning: ModelTuningConfig,
  effectiveUserPrompt: string,
  effectiveSystemPrompt: string,
  temperature: number,
  keys: ReturnType<typeof getActiveApiKeys>,
  options?: CallLLMOptions
): Promise<{ text: string; providerUsed: string }> {
  const modelSettings = getActiveModelSettings();
  const maxOutputTokens = options?.maxTokens || modelSettings.maxOutputTokens || 4096;
  const topP = modelSettings.topP ?? 0.95;
  const streamSpeed = modelSettings.streamSpeed || 'smooth';
  const strictJsonMode = modelSettings.strictJsonMode || false;
  const autoFallback = modelSettings.autoFallback ?? true;

  const rawOnToken = options?.onToken;
  const onToken = rawOnToken ? createStreamingPacer(streamSpeed, rawOnToken) : undefined;

  // Strict Website Invariant: On website (isDesktopApp() === false), users strictly use the developer's
  // server API keys via the Bedrock backend proxy. BYOK client inference is strictly desktop-only.
  if (!isDesktopApp()) {
    return {
      text: await callBackendProxy(
        effectiveUserPrompt,
        effectiveSystemPrompt,
        effectiveModelId,
        temperature,
        onToken,
        maxOutputTokens,
        topP,
        strictJsonMode,
        options?.compareSide
      ),
      providerUsed: 'Bedrock Cloud Backend',
    };
  }

  // Desktop BYOK: a model the user picked from their discovered list goes, exactly as listed, to the provider that
  // listed it. No renaming, no substitute model, no silent switch to another provider: if it fails, the user sees
  // that provider's error for the model they chose.
  // (Only with that provider's own key: the Anthropic list also holds curated models that a user without an
  // Anthropic key still reaches through OpenRouter below.)
  const discoveredProvider = findDiscoveredModelProvider(effectiveModelId, options?.preferredProvider);
  if (discoveredProvider && directProviderKey(discoveredProvider, keys)) {
    return dispatchExactModel(discoveredProvider, effectiveModelId, effectiveUserPrompt, effectiveSystemPrompt, temperature, keys, {
      maxOutputTokens,
      topP,
      strictJsonMode,
      onToken,
    });
  }

  const lowerModel = effectiveModelId.toLowerCase();
  let text = '';
  let providerUsed = tuning.provider || 'unknown';

  // A. Local Ollama Runtime (Air-gapped private inference)
  if (lowerModel.startsWith('ollama/') || lowerModel.includes('ollama')) {
    providerUsed = 'Ollama Local';
    text = await callOllamaDirect(
      effectiveUserPrompt,
      effectiveSystemPrompt,
      keys.ollamaEndpoint || 'http://localhost:11434',
      effectiveModelId,
      temperature,
      onToken,
      maxOutputTokens,
      topP,
      strictJsonMode
    );
  }
  // B. Perplexity AI (Sonar Live Grounding)
  else if (
    (lowerModel.startsWith('sonar') || lowerModel.includes('perplexity')) &&
    keys.perplexityKey
  ) {
    providerUsed = 'Perplexity AI';
    text = await callPerplexityDirect(
      effectiveUserPrompt,
      effectiveSystemPrompt,
      keys.perplexityKey,
      effectiveModelId,
      temperature,
      onToken,
      maxOutputTokens,
      topP
    );
  }
  // C. Google Gemini
  else if (
    (options?.preferredProvider === 'gemini' ||
      tuning.provider === 'gemini' ||
      lowerModel.includes('gemini')) &&
    keys.geminiKey
  ) {
    providerUsed = 'Google Gemini';
    const targetGemini =
      lowerModel === 'gemini' || lowerModel === 'gemini-2.5-flash'
        ? 'gemini-3.5-flash-lite'
        : effectiveModelId;

    try {
      text = await callGeminiDirect(
        effectiveUserPrompt,
        effectiveSystemPrompt,
        keys.geminiKey,
        targetGemini,
        temperature,
        onToken,
        maxOutputTokens,
        topP,
        strictJsonMode
      );
    } catch (geminiErr: any) {
      if (!autoFallback || isRefusalError(geminiErr) || geminiErr?.isApiKeyError) throw geminiErr;
      console.warn('[Bedrock] Gemini call failed, attempting auto-fallback...', geminiErr);
      if (keys.groqKey) {
        providerUsed = 'Groq (Auto-Fallback)';
        text = await callGroqDirect(
          effectiveUserPrompt,
          effectiveSystemPrompt,
          keys.groqKey,
          GROQ_MAIN_MODEL,
          temperature,
          onToken,
          maxOutputTokens,
          topP,
          strictJsonMode
        );
      } else if (keys.openAiKey) {
        providerUsed = 'OpenAI (Auto-Fallback)';
        text = await callOpenAiDirect(
          effectiveUserPrompt,
          effectiveSystemPrompt,
          keys.openAiKey,
          'gpt-4o-mini',
          temperature,
          onToken,
          maxOutputTokens,
          topP,
          strictJsonMode
        );
      } else {
        throw geminiErr;
      }
    }
  }
  // D. Groq (Qwen, GPT-OSS, DeepSeek, Mixtral)
  else if (
    (options?.preferredProvider === 'groq' ||
      tuning.provider === 'groq' ||
      lowerModel.includes('groq') ||
      lowerModel.includes('mixtral') ||
      lowerModel.includes('qwen') ||
      lowerModel.includes('gpt-oss') ||
      lowerModel.includes('deepseek-r1-distill') ||
      (lowerModel.includes('llama') && !keys.openRouterKey)) &&
    keys.groqKey
  ) {
    providerUsed = 'Groq';
    const targetGroq =
      effectiveModelId === 'llama' || effectiveModelId === 'groq' || lowerModel.includes('llama')
        ? 'qwen/qwen3.8-27b'
        : effectiveModelId;

    try {
      text = await callGroqDirect(
        effectiveUserPrompt,
        effectiveSystemPrompt,
        keys.groqKey,
        targetGroq,
        temperature,
        onToken,
        maxOutputTokens,
        topP,
        strictJsonMode
      );
    } catch (groqErr: any) {
      if (!autoFallback || isRefusalError(groqErr) || groqErr?.isApiKeyError) throw groqErr;
      console.warn('[Bedrock] Groq call failed, attempting auto-fallback...', groqErr);
      if (keys.geminiKey) {
        providerUsed = 'Google Gemini (Auto-Fallback)';
        text = await callGeminiDirect(
          effectiveUserPrompt,
          effectiveSystemPrompt,
          keys.geminiKey,
          'gemini-flash-latest',
          temperature,
          onToken,
          maxOutputTokens,
          topP,
          strictJsonMode
        );
      } else if (keys.openAiKey) {
        providerUsed = 'OpenAI (Auto-Fallback)';
        text = await callOpenAiDirect(
          effectiveUserPrompt,
          effectiveSystemPrompt,
          keys.openAiKey,
          'gpt-4o-mini',
          temperature,
          onToken,
          maxOutputTokens,
          topP,
          strictJsonMode
        );
      } else {
        throw groqErr;
      }
    }
  }
  // E. OpenAI Direct
  else if (
    (options?.preferredProvider === 'openai' ||
      tuning.provider === 'openai' ||
      (lowerModel.startsWith('gpt-') && !lowerModel.includes('/'))) &&
    keys.openAiKey
  ) {
    providerUsed = 'OpenAI';
    try {
      text = await callOpenAiDirect(
        effectiveUserPrompt,
        effectiveSystemPrompt,
        keys.openAiKey,
        effectiveModelId,
        temperature,
        onToken,
        maxOutputTokens,
        topP,
        strictJsonMode
      );
    } catch (openAiErr: any) {
      if (!autoFallback || isRefusalError(openAiErr) || openAiErr?.isApiKeyError) throw openAiErr;
      console.warn('[Bedrock] OpenAI call failed, attempting auto-fallback...', openAiErr);
      if (keys.geminiKey) {
        providerUsed = 'Google Gemini (Auto-Fallback)';
        text = await callGeminiDirect(
          effectiveUserPrompt,
          effectiveSystemPrompt,
          keys.geminiKey,
          'gemini-flash-latest',
          temperature,
          onToken,
          maxOutputTokens,
          topP,
          strictJsonMode
        );
      } else if (keys.groqKey) {
        providerUsed = 'Groq (Auto-Fallback)';
        text = await callGroqDirect(
          effectiveUserPrompt,
          effectiveSystemPrompt,
          keys.groqKey,
          GROQ_MAIN_MODEL,
          temperature,
          onToken,
          maxOutputTokens,
          topP,
          strictJsonMode
        );
      } else {
        throw openAiErr;
      }
    }
  }
  // F. Anthropic Direct (Claude 3.7 Sonnet, Opus 5.5, Sonnet 5.5, Haiku 5.5, etc.)
  else if (
    (options?.preferredProvider === 'anthropic' ||
      tuning.provider === 'anthropic' ||
      lowerModel.includes('claude') ||
      lowerModel.startsWith('anthropic/')) &&
    keys.anthropicKey
  ) {
    providerUsed = 'Anthropic Claude';
    try {
      text = await callAnthropicDirect(
        effectiveUserPrompt,
        effectiveSystemPrompt,
        keys.anthropicKey,
        effectiveModelId,
        temperature,
        onToken,
        maxOutputTokens,
        topP
      );
    } catch (anthropicErr: any) {
      if (!autoFallback || isRefusalError(anthropicErr) || anthropicErr?.isApiKeyError) throw anthropicErr;
      console.warn('[Bedrock] Anthropic direct call failed, attempting auto-fallback...', anthropicErr);
      if (keys.openRouterKey) {
        providerUsed = 'OpenRouter (Claude Fallback)';
        const targetOpenRouter = resolveOpenRouterModelId(effectiveModelId);
        text = await callOpenRouterDirect(
          effectiveUserPrompt,
          effectiveSystemPrompt,
          keys.openRouterKey,
          targetOpenRouter,
          temperature,
          onToken,
          maxOutputTokens,
          topP,
          strictJsonMode
        );
      } else if (keys.openAiKey) {
        providerUsed = 'OpenAI (Auto-Fallback)';
        text = await callOpenAiDirect(
          effectiveUserPrompt,
          effectiveSystemPrompt,
          keys.openAiKey,
          'gpt-4o',
          temperature,
          onToken,
          maxOutputTokens,
          topP,
          strictJsonMode
        );
      } else {
        throw anthropicErr;
      }
    }
  }
  // F. Hugging Face with resilient zero-cost fallback
  else if (
    (effectiveModelId.startsWith('hf/') || tuning.provider === 'huggingface') &&
    keys.huggingFaceKey
  ) {
    providerUsed = 'Hugging Face';
    try {
      text = await callHuggingFaceDirect(
        effectiveUserPrompt,
        effectiveSystemPrompt,
        keys.huggingFaceKey,
        effectiveModelId.replace(/^hf\//, ''),
        temperature,
        maxOutputTokens
      );
    } catch (hfErr: any) {
      if (!autoFallback || isRefusalError(hfErr) || hfErr?.isApiKeyError) throw hfErr;
      console.warn('[Bedrock] Hugging Face serverless unavailable, routing to OpenRouter free:', hfErr);
      if (keys.openRouterKey) {
        providerUsed = 'OpenRouter (HF Free Fallback)';
        const fallbackTarget = resolveOpenRouterModelId(effectiveModelId);
        text = await callOpenRouterDirect(
          effectiveUserPrompt,
          effectiveSystemPrompt,
          keys.openRouterKey,
          fallbackTarget,
          temperature,
          onToken,
          maxOutputTokens,
          topP,
          strictJsonMode
        );
      } else if (keys.groqKey) {
        providerUsed = 'Groq (HF Fallback)';
        text = await callGroqDirect(
          effectiveUserPrompt,
          effectiveSystemPrompt,
          keys.groqKey,
          'qwen/qwen3.8-27b',
          temperature,
          onToken,
          maxOutputTokens,
          topP,
          strictJsonMode
        );
      } else {
        throw hfErr;
      }
    }
  }
  // G. OpenRouter (Frontier Multi-Model Router for Claude, GPT, Grok, etc.)
  else if (keys.openRouterKey) {
    providerUsed = 'OpenRouter';
    const targetOpenRouter = resolveOpenRouterModelId(effectiveModelId);

    try {
      text = await callOpenRouterDirect(
        effectiveUserPrompt,
        effectiveSystemPrompt,
        keys.openRouterKey,
        targetOpenRouter,
        temperature,
        onToken,
        maxOutputTokens,
        topP,
        strictJsonMode
      );
    } catch (openRouterErr: any) {
      if (!autoFallback || isRefusalError(openRouterErr) || openRouterErr?.isApiKeyError) throw openRouterErr;
      if (keys.geminiKey) {
        providerUsed = 'Google Gemini (Auto-Fallback)';
        text = await callGeminiDirect(
          effectiveUserPrompt,
          effectiveSystemPrompt,
          keys.geminiKey,
          'gemini-flash-latest',
          temperature,
          onToken,
          maxOutputTokens,
          topP,
          strictJsonMode
        );
      } else if (keys.groqKey) {
        providerUsed = 'Groq (Auto-Fallback)';
        text = await callGroqDirect(
          effectiveUserPrompt,
          effectiveSystemPrompt,
          keys.groqKey,
          GROQ_MAIN_MODEL,
          temperature,
          onToken,
          maxOutputTokens,
          topP,
          strictJsonMode
        );
      } else {
        throw openRouterErr;
      }
    }
  }
  // H. Fallback: Any configured key
  else if (autoFallback && keys.geminiKey) {
    providerUsed = 'Google Gemini (Fallback)';
    text = await callGeminiDirect(
      effectiveUserPrompt,
      effectiveSystemPrompt,
      keys.geminiKey,
      'gemini-flash-latest',
      temperature,
      onToken,
      maxOutputTokens,
      topP,
      strictJsonMode
    );
  } else if (autoFallback && keys.groqKey) {
    providerUsed = 'Groq (Fallback)';
    text = await callGroqDirect(
      effectiveUserPrompt,
      effectiveSystemPrompt,
      keys.groqKey,
      GROQ_MAIN_MODEL,
      temperature,
      onToken,
      maxOutputTokens,
      topP,
      strictJsonMode
    );
  } else if (autoFallback && keys.openAiKey) {
    providerUsed = 'OpenAI (Fallback)';
    text = await callOpenAiDirect(
      effectiveUserPrompt,
      effectiveSystemPrompt,
      keys.openAiKey,
      'gpt-4o-mini',
      temperature,
      onToken,
      maxOutputTokens,
      topP,
      strictJsonMode
    );
  }
  // I. Backend API Proxy Fallback
  else {
    providerUsed = 'Bedrock Backend Proxy';
    text = await callBackendProxy(
      effectiveUserPrompt,
      effectiveSystemPrompt,
      effectiveModelId,
      temperature,
      onToken,
      maxOutputTokens,
      topP,
      strictJsonMode,
      options?.compareSide
    );
  }

  return { text, providerUsed };
}

const DIRECT_PROVIDER_NAMES: Record<DirectProviderId, string> = {
  openai: 'OpenAI',
  anthropic: 'Anthropic Claude',
  gemini: 'Google Gemini',
  groq: 'Groq',
  mistral: 'Mistral AI',
  xai: 'xAI (Grok)',
  deepseek: 'DeepSeek',
  cohere: 'Cohere',
  ollama: 'Ollama Local',
  openrouter: 'OpenRouter',
};

/** OpenAI-compatible chat endpoints of the providers that have no adapter of their own. */
const OPENAI_COMPATIBLE_ENDPOINTS: Partial<Record<DirectProviderId, string>> = {
  mistral: 'https://api.mistral.ai/v1/chat/completions',
  xai: 'https://api.x.ai/v1/chat/completions',
  deepseek: 'https://api.deepseek.com/chat/completions',
};

/** The user's key for a provider ('' when not set). Ollama runs locally and needs none. */
function directProviderKey(provider: DirectProviderId, keys: ReturnType<typeof getActiveApiKeys>): string {
  const keyByProvider: Record<DirectProviderId, string> = {
    openai: keys.openAiKey,
    anthropic: keys.anthropicKey,
    gemini: keys.geminiKey,
    groq: keys.groqKey,
    mistral: keys.mistralKey,
    xai: keys.xaiKey,
    deepseek: keys.deepSeekKey,
    cohere: keys.cohereKey,
    ollama: 'local',
    openrouter: keys.openRouterKey,
  };
  return keyByProvider[provider] || '';
}

/**
 * Runs exactly `modelId` on `provider` with the user's own key. Used for desktop models from the discovered list.
 */
async function dispatchExactModel(
  provider: DirectProviderId,
  modelId: string,
  userPrompt: string,
  systemPrompt: string,
  temperature: number,
  keys: ReturnType<typeof getActiveApiKeys>,
  opts: {
    maxOutputTokens: number;
    topP: number;
    strictJsonMode: boolean;
    onToken?: (token: string) => void | Promise<void>;
  }
): Promise<{ text: string; providerUsed: string }> {
  const providerUsed = DIRECT_PROVIDER_NAMES[provider];
  const { maxOutputTokens, topP, strictJsonMode, onToken } = opts;
  const apiKey = directProviderKey(provider, keys);
  if (!apiKey) {
    throw new ApiError(
      `API Key Required: Please add your ${providerUsed} API key in Settings > Models & API Keys to run ${modelId}.`,
      false,
      'MissingApiKey'
    );
  }

  let text: string;
  switch (provider) {
    case 'openai':
      text = await callOpenAiDirect(userPrompt, systemPrompt, apiKey, modelId, temperature, onToken, maxOutputTokens, topP, strictJsonMode, true);
      break;
    case 'anthropic':
      text = await callAnthropicDirect(userPrompt, systemPrompt, apiKey, modelId, temperature, onToken, maxOutputTokens, topP, true);
      break;
    case 'gemini':
      text = await callGeminiDirect(userPrompt, systemPrompt, apiKey, modelId, temperature, onToken, maxOutputTokens, topP, strictJsonMode, true);
      break;
    case 'groq':
      text = await callGroqDirect(userPrompt, systemPrompt, apiKey, modelId, temperature, onToken, maxOutputTokens, topP, strictJsonMode, true);
      break;
    case 'openrouter':
      text = await callOpenRouterDirect(userPrompt, systemPrompt, apiKey, modelId, temperature, onToken, maxOutputTokens, topP, strictJsonMode);
      break;
    case 'ollama':
      text = await callOllamaDirect(userPrompt, systemPrompt, keys.ollamaEndpoint || 'http://localhost:11434', modelId, temperature, onToken, maxOutputTokens, topP, strictJsonMode);
      break;
    case 'cohere':
      text = await callCohereDirect(userPrompt, systemPrompt, apiKey, modelId, temperature, onToken, maxOutputTokens, topP, strictJsonMode);
      break;
    default:
      text = await callOpenAiCompatibleDirect(
        providerUsed,
        OPENAI_COMPATIBLE_ENDPOINTS[provider] as string,
        userPrompt,
        systemPrompt,
        apiKey,
        modelId,
        temperature,
        onToken,
        maxOutputTokens,
        topP,
        strictJsonMode
      );
  }
  return { text, providerUsed };
}

// ============================================================================
// DIRECT CLIENT TRANSPORT ADAPTERS
// ============================================================================

/** Reads an OpenAI-style SSE stream ("data: {...}" lines) and returns the joined text. */
async function readOpenAiStyleStream(
  body: ReadableStream<Uint8Array>,
  pick: (json: any) => string,
  onToken?: (token: string) => void | Promise<void>,
  safetyProvider?: string
): Promise<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let accumulated = '';
  let buffer = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) continue;
      const dataStr = trimmed.slice(5).trim();
      if (!dataStr || dataStr === '[DONE]') continue;
      let parsed: any;
      try {
        parsed = JSON.parse(dataStr);
      } catch {
        continue;
      }
      if (safetyProvider && detectOpenAiSafetyBlock(parsed)) {
        throw providerSafetyBlockError(safetyProvider);
      }
      const chunk = pick(parsed);
      if (chunk) {
        accumulated += chunk;
        if (onToken) await onToken(chunk);
      }
    }
  }
  return accumulated;
}

/** Mistral, xAI and DeepSeek: OpenAI-compatible chat completions, one exact model, no substitute. */
async function callOpenAiCompatibleDirect(
  providerName: string,
  url: string,
  prompt: string,
  systemPrompt: string | undefined,
  apiKey: string,
  targetModel: string,
  temperature: number,
  onToken: ((token: string) => void | Promise<void>) | undefined,
  maxOutputTokens: number,
  topP: number,
  strictJsonMode: boolean
): Promise<string> {
  const isStreaming = typeof onToken === 'function';
  const response = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: targetModel,
      messages: [
        ...(systemPrompt ? [{ role: 'system', content: systemPrompt }] : []),
        { role: 'user', content: prompt },
      ],
      temperature,
      max_tokens: maxOutputTokens,
      top_p: topP,
      stream: isStreaming,
      ...(strictJsonMode ? { response_format: { type: 'json_object' } } : {}),
    }),
  });
  if (!response.ok) {
    throw parseApiErrorResponse(providerName, response.status, await response.text());
  }
  if (isStreaming && response.body) {
    const streamed = await readOpenAiStyleStream(
      response.body,
      (j) => j.choices?.[0]?.delta?.content || '',
      onToken,
      providerName
    );
    if (streamed) return streamed;
    return '';
  }
  const data = await response.json();
  if (detectOpenAiSafetyBlock(data)) {
    throw providerSafetyBlockError(providerName);
  }
  return data.choices?.[0]?.message?.content || '';
}

/** Cohere v2 Chat API (its own request and stream format), one exact model, no substitute. */
async function callCohereDirect(
  prompt: string,
  systemPrompt: string | undefined,
  apiKey: string,
  targetModel: string,
  temperature: number,
  onToken: ((token: string) => void | Promise<void>) | undefined,
  maxOutputTokens: number,
  topP: number,
  strictJsonMode: boolean
): Promise<string> {
  const isStreaming = typeof onToken === 'function';
  const response = await fetch('https://api.cohere.com/v2/chat', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: targetModel,
      messages: [
        ...(systemPrompt ? [{ role: 'system', content: systemPrompt }] : []),
        { role: 'user', content: prompt },
      ],
      temperature,
      max_tokens: maxOutputTokens,
      // Cohere's nucleus sampling parameter is "p", at most 0.99
      p: Math.min(0.99, Math.max(0.01, topP)),
      stream: isStreaming,
      ...(strictJsonMode ? { response_format: { type: 'json_object' } } : {}),
    }),
  });
  if (!response.ok) {
    throw parseApiErrorResponse('Cohere', response.status, await response.text());
  }
  if (isStreaming && response.body) {
    return readOpenAiStyleStream(
      response.body,
      (j) => (j.type === 'content-delta' ? j.delta?.message?.content?.text || '' : ''),
      onToken
    );
  }
  const data = await response.json();
  const parts = Array.isArray(data.message?.content) ? data.message.content : [];
  return parts.filter((c: any) => c?.type === 'text').map((c: any) => c.text || '').join('');
}

async function callOllamaDirect(
  prompt: string,
  systemPrompt?: string,
  endpoint = 'http://localhost:11434',
  targetModel = 'llama3.2',
  temperature = 0.7,
  onToken?: (token: string) => void | Promise<void>,
  maxOutputTokens = 4096,
  topP = 0.95,
  strictJsonMode = false
): Promise<string> {
  const cleanModel = targetModel.replace(/^ollama\//, '');
  const url = `${endpoint.replace(/\/$/, '')}/v1/chat/completions`;
  const isStreaming = typeof onToken === 'function';

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: cleanModel,
        messages: [
          ...(systemPrompt ? [{ role: 'system', content: systemPrompt }] : []),
          { role: 'user', content: prompt },
        ],
        temperature,
        stream: isStreaming,
        options: {
          num_predict: maxOutputTokens,
          top_p: topP,
        },
        ...(strictJsonMode ? { format: 'json' } : {}),
      }),
    });

    if (!response.ok) {
      const errText = await response.text();
      throw new ApiError(`Ollama local error (${response.status}): ${errText}`, false, 'Ollama Local');
    }

    if (isStreaming && response.body) {
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let accumulated = '';
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed || !trimmed.startsWith('data: ')) continue;
          const dataStr = trimmed.slice(6);
          if (dataStr === '[DONE]') continue;
          try {
            const json = JSON.parse(dataStr);
            const chunk = json.choices?.[0]?.delta?.content || '';
            if (chunk) {
              accumulated += chunk;
              if (onToken) await onToken(chunk);
            }
          } catch {}
        }
      }
      if (accumulated) return accumulated;
    }

    const data = await response.json();
    return data.choices?.[0]?.message?.content || '';
  } catch (err: any) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(
      `Cannot connect to Ollama at ${endpoint}. Please ensure Ollama is installed and running ('ollama serve').`,
      false,
      'Ollama Local'
    );
  }
}

async function callPerplexityDirect(
  prompt: string,
  systemPrompt?: string,
  apiKey?: string,
  targetModel = 'sonar-pro',
  temperature = 0.7,
  onToken?: (token: string) => void | Promise<void>,
  maxOutputTokens = 4096,
  topP = 0.95
): Promise<string> {
  const isStreaming = typeof onToken === 'function';
  const response = await fetch('https://api.perplexity.ai/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: targetModel,
      messages: [
        ...(systemPrompt ? [{ role: 'system', content: systemPrompt }] : []),
        { role: 'user', content: prompt },
      ],
      temperature,
      max_tokens: maxOutputTokens,
      top_p: topP,
      stream: isStreaming,
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    const parsed = parseApiErrorResponse('Perplexity', response.status, errText);
    throw parsed;
  }

  if (isStreaming && response.body) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let accumulated = '';
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || !trimmed.startsWith('data: ')) continue;
        const dataStr = trimmed.slice(6);
        if (dataStr === '[DONE]') continue;
        let json: any;
        try {
          json = JSON.parse(dataStr);
        } catch {
          continue;
        }
        if (detectOpenAiSafetyBlock(json)) {
          throw providerSafetyBlockError('Perplexity');
        }
        const chunk = json.choices?.[0]?.delta?.content || '';
        if (chunk) {
          accumulated += chunk;
          if (onToken) await onToken(chunk);
        }
      }
    }
    if (accumulated) return accumulated;
    return '';
  }

  const data = await response.json();
  if (detectOpenAiSafetyBlock(data)) {
    throw providerSafetyBlockError('Perplexity');
  }
  return data.choices?.[0]?.message?.content || '';
}

async function callGeminiDirect(
  prompt: string,
  systemInstruction?: string,
  apiKey?: string,
  targetModel = 'gemini-3.5-flash-lite',
  temperature = 0.7,
  onToken?: (token: string) => void | Promise<void>,
  maxOutputTokens = 4096,
  topP = 0.95,
  strictJsonMode = false,
  /** true: run exactly targetModel (a model the user picked), with no renaming and no substitute models */
  exactModel = false
): Promise<string> {
  const normalized =
    !exactModel &&
    (targetModel === 'gemini-flash-latest' ||
      targetModel.includes('2.5') ||
      targetModel.includes('1.5') ||
      targetModel.includes('3.8'))
      ? 'gemini-3.5-flash-lite'
      : targetModel;

  const modelsToTry = exactModel
    ? [targetModel]
    : [normalized, 'gemini-3.5-flash-lite', 'gemini-flash-lite-latest', 'gemma-4-26b-a4b-it'];
  const uniqueModels = Array.from(new Set(modelsToTry));
  let lastError: Error | null = null;
  const isStreaming = typeof onToken === 'function';

  for (const model of uniqueModels) {
    try {
      // The key goes in a header, never in the URL: URLs end up in browser history, proxies and crash-report breadcrumbs
      const endpoint = isStreaming ? 'streamGenerateContent?alt=sse' : 'generateContent';
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:${endpoint}`;
      const body: any = {
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          temperature,
          maxOutputTokens,
          topP,
          ...(strictJsonMode ? { responseMimeType: 'application/json' } : {}),
        },
      };
      if (systemInstruction) {
        body.systemInstruction = { parts: [{ text: systemInstruction }] };
      }

      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey || '' },
        body: JSON.stringify(body),
      });

      if (response.ok) {
        if (isStreaming && response.body) {
          const reader = response.body.getReader();
          const decoder = new TextDecoder();
          let accumulated = '';
          let buffer = '';

          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split('\n');
            buffer = lines.pop() || '';

            for (const line of lines) {
              const trimmed = line.trim();
              if (!trimmed || !trimmed.startsWith('data: ')) continue;
              const dataStr = trimmed.slice(6);
              if (dataStr === '[DONE]') continue;
              let json: any;
              try {
                json = JSON.parse(dataStr);
              } catch {
                continue;
              }
              if (detectGeminiSafetyBlock(json)) {
                throw providerSafetyBlockError('Google Gemini');
              }
              const chunk = json.candidates?.[0]?.content?.parts?.[0]?.text || '';
              if (chunk) {
                accumulated += chunk;
                if (onToken) await onToken(chunk);
              }
            }
          }
          if (accumulated) return accumulated;
          throw new ApiError('Empty response from Google Gemini', false, 'Google Gemini', response.status);
        }

        const data = await response.json();
        if (detectGeminiSafetyBlock(data)) {
          throw providerSafetyBlockError('Google Gemini');
        }
        const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
        if (text) return text;
        throw new ApiError('Empty response from Google Gemini', false, 'Google Gemini', response.status);
      }

      const errText = await response.text();
      const parsedErr = parseApiErrorResponse('Google Gemini', response.status, errText);
      if (parsedErr.isApiKeyError || isRefusalError(parsedErr)) throw parsedErr;
      lastError = parsedErr;
    } catch (err: any) {
      if (err?.isApiKeyError || isRefusalError(err)) throw err;
      lastError = err;
    }
  }

  throw lastError || new ApiError('Failed to generate response from Google Gemini', false, 'Google Gemini');
}

async function callGroqDirect(
  prompt: string,
  systemPrompt?: string,
  apiKey?: string,
  targetModel = 'qwen/qwen3.8-27b',
  temperature = 0.5,
  onToken?: (token: string) => void | Promise<void>,
  maxOutputTokens = 4096,
  topP = 0.95,
  strictJsonMode = false,
  /** true: run exactly targetModel (a model the user picked), with no renaming and no substitute models */
  exactModel = false
): Promise<string> {
  // A retired model (for example from an old saved workflow) is swapped for its replacement first
  const requestedModel = replaceRetiredModel(targetModel);
  const modelsToTry = exactModel
    ? [requestedModel]
    : [
        requestedModel.includes('llama') ? 'qwen/qwen3.8-27b' : requestedModel,
        'qwen/qwen3.8-27b',
        'openai/gpt-oss-120b',
        'openai/gpt-oss-20b',
      ];
  const uniqueModels = Array.from(new Set(modelsToTry));
  let lastError: Error | null = null;
  const isStreaming = typeof onToken === 'function';

  for (const model of uniqueModels) {
    try {
      const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model,
          messages: [
            ...(systemPrompt ? [{ role: 'system', content: systemPrompt }] : []),
            { role: 'user', content: prompt },
          ],
          temperature,
          ...groqModelExtras(model, maxOutputTokens),
          top_p: topP,
          stream: isStreaming,
          ...(strictJsonMode ? { response_format: { type: 'json_object' } } : {}),
        }),
      });

      if (response.ok) {
        if (isStreaming && response.body) {
          const reader = response.body.getReader();
          const decoder = new TextDecoder();
          let accumulated = '';
          let buffer = '';

          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split('\n');
            buffer = lines.pop() || '';

            for (const line of lines) {
              const trimmed = line.trim();
              if (!trimmed || !trimmed.startsWith('data: ')) continue;
              const dataStr = trimmed.slice(6);
              if (dataStr === '[DONE]') continue;
              let json: any;
              try {
                json = JSON.parse(dataStr);
              } catch {
                continue;
              }
              if (detectOpenAiSafetyBlock(json)) {
                throw providerSafetyBlockError('Groq');
              }
              const chunk =
                json.choices?.[0]?.delta?.content ||
                json.choices?.[0]?.delta?.reasoning ||
                '';
              if (chunk) {
                accumulated += chunk;
                if (onToken) await onToken(chunk);
              }
            }
          }
          if (accumulated) return accumulated;
          throw new ApiError('Empty response from Groq', false, 'Groq', response.status);
        }

        const data = await response.json();
        if (detectOpenAiSafetyBlock(data)) {
          throw providerSafetyBlockError('Groq');
        }
        const text = data.choices?.[0]?.message?.content || data.choices?.[0]?.message?.reasoning;
        if (text) return text;
        throw new ApiError('Empty response from Groq', false, 'Groq', response.status);
      }

      const errText = await response.text();
      const parsedErr = parseApiErrorResponse('Groq', response.status, errText);
      if (parsedErr.isApiKeyError || isRefusalError(parsedErr)) throw parsedErr;
      lastError = parsedErr;
    } catch (err: any) {
      if (err?.isApiKeyError || isRefusalError(err)) throw err;
      lastError = err;
    }
  }

  throw lastError || new ApiError('Failed to generate response from Groq', false, 'Groq');
}

async function callAnthropicDirect(
  prompt: string,
  systemPrompt?: string,
  apiKey?: string,
  targetModel = 'claude-3-7-sonnet-20250219',
  temperature = 0.7,
  onToken?: (token: string) => void | Promise<void>,
  maxOutputTokens = 4096,
  // Kept for the call signature; not sent (see the request body below)
  _topP = 0.95,
  /** true: run exactly targetModel (a model the user picked), with no renaming and no substitute models */
  exactModel = false
): Promise<string> {
  const cleanTarget = targetModel.replace(/^anthropic\//i, '').trim();
  const lower = cleanTarget.toLowerCase();
  let normalizedModel = cleanTarget;
  if (lower === 'claude-3-7-sonnet' || lower === 'claude-3.7-sonnet') normalizedModel = 'claude-3-7-sonnet-20250219';
  else if (lower === 'claude-3-5-sonnet' || lower === 'claude-3.5-sonnet') normalizedModel = 'claude-3-5-sonnet-20241022';
  else if (lower === 'claude-3-5-haiku' || lower === 'claude-3.5-haiku') normalizedModel = 'claude-3-5-haiku-20241022';

  const models = exactModel
    ? [cleanTarget]
    : [normalizedModel, 'claude-3-7-sonnet-20250219', 'claude-3-5-sonnet-20241022', 'claude-3-5-haiku-20241022'];
  const uniqueModels = Array.from(new Set(models));
  let lastError: Error | null = null;
  const isStreaming = typeof onToken === 'function';
  const clampedTemp = Math.max(0, Math.min(1, temperature));

  for (const model of uniqueModels) {
    try {
      const response = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'x-api-key': apiKey || '',
          'anthropic-version': '2023-06-01',
          'Content-Type': 'application/json',
          'anthropic-dangerous-direct-browser-access': 'true',
        },
        body: JSON.stringify({
          model,
          max_tokens: maxOutputTokens,
          ...(systemPrompt?.trim() ? { system: systemPrompt.trim() } : {}),
          messages: [{ role: 'user', content: prompt }],
          // temperature only: current Claude models refuse a request that sets both temperature and top_p
          temperature: clampedTemp,
          stream: isStreaming,
        }),
      });

      if (response.ok) {
        if (isStreaming && response.body) {
          const reader = response.body.getReader();
          const decoder = new TextDecoder();
          let accumulated = '';
          let buffer = '';

          while (true) {
            const { done, value } = await reader.read();
            if (done) break;

            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split('\n');
            buffer = lines.pop() || '';

            for (const line of lines) {
              const trimmed = line.trim();
              if (!trimmed.startsWith('data:')) continue;
              const dataStr = trimmed.slice(5).trim();
              if (!dataStr || dataStr === '[DONE]') continue;

              let json: any;
              try {
                json = JSON.parse(dataStr);
              } catch {
                continue;
              }
              if (detectAnthropicSafetyBlock(json)) {
                throw providerSafetyBlockError('Anthropic');
              }
              if (json.type === 'content_block_delta' && json.delta?.type === 'text_delta') {
                const chunk = json.delta.text || '';
                if (chunk) {
                  accumulated += chunk;
                  if (onToken) await onToken(chunk);
                }
              }
            }
          }
          if (accumulated) return accumulated;
          throw new ApiError('Empty response from Anthropic', false, 'Anthropic', response.status);
        }

        const data = await response.json();
        if (detectAnthropicSafetyBlock(data)) {
          throw providerSafetyBlockError('Anthropic');
        }
        const textBlocks = Array.isArray(data.content)
          ? data.content.filter((c: any) => c.type === 'text').map((c: any) => c.text || '')
          : [];
        return textBlocks.join('') || '';
      }

      const errText = await response.text();
      const parsedErr = parseApiErrorResponse('Anthropic', response.status, errText);
      if (parsedErr.isApiKeyError || isRefusalError(parsedErr)) throw parsedErr;
      lastError = parsedErr;
    } catch (err: any) {
      if (err?.isApiKeyError || isRefusalError(err)) throw err;
      lastError = err;
    }
  }

  throw lastError || new ApiError('Failed to generate response from Anthropic', false, 'Anthropic');
}

async function callOpenAiDirect(
  prompt: string,
  systemPrompt?: string,
  apiKey?: string,
  targetModel = 'gpt-4o',
  temperature = 0.7,
  onToken?: (token: string) => void | Promise<void>,
  maxOutputTokens = 4096,
  topP = 0.95,
  strictJsonMode = false,
  /** true: run exactly targetModel (a model the user picked), with no renaming and no substitute models */
  exactModel = false
): Promise<string> {
  const models = exactModel ? [targetModel] : [targetModel, 'gpt-4o-mini', 'gpt-4o'];
  const uniqueModels = Array.from(new Set(models));
  let lastError: Error | null = null;
  const isStreaming = typeof onToken === 'function';

  for (const model of uniqueModels) {
    // Reasoning models (o1, o3, o4-mini, gpt-5 ...) refuse temperature / top_p and the old max_tokens name
    const isReasoningModel = /^(o\d|gpt-5)/i.test(model);
    try {
      const response = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model,
          messages: [
            ...(systemPrompt ? [{ role: 'system', content: systemPrompt }] : []),
            { role: 'user', content: prompt },
          ],
          ...(isReasoningModel
            ? { max_completion_tokens: maxOutputTokens }
            : { temperature, max_tokens: maxOutputTokens, top_p: topP }),
          stream: isStreaming,
          ...(strictJsonMode ? { response_format: { type: 'json_object' } } : {}),
        }),
      });

      if (response.ok) {
        if (isStreaming && response.body) {
          const reader = response.body.getReader();
          const decoder = new TextDecoder();
          let accumulated = '';
          let buffer = '';

          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split('\n');
            buffer = lines.pop() || '';

            for (const line of lines) {
              const trimmed = line.trim();
              if (!trimmed || !trimmed.startsWith('data: ')) continue;
              const dataStr = trimmed.slice(6);
              if (dataStr === '[DONE]') continue;
              let json: any;
              try {
                json = JSON.parse(dataStr);
              } catch {
                continue;
              }
              if (detectOpenAiSafetyBlock(json)) {
                throw providerSafetyBlockError('OpenAI');
              }
              const chunk = json.choices?.[0]?.delta?.content || '';
              if (chunk) {
                accumulated += chunk;
                if (onToken) await onToken(chunk);
              }
            }
          }
          if (accumulated) return accumulated;
          throw new ApiError('Empty response from OpenAI', false, 'OpenAI', response.status);
        }

        const data = await response.json();
        if (detectOpenAiSafetyBlock(data)) {
          throw providerSafetyBlockError('OpenAI');
        }
        return data.choices?.[0]?.message?.content || '';
      }

      const errText = await response.text();
      const parsedErr = parseApiErrorResponse('OpenAI', response.status, errText);
      if (parsedErr.isApiKeyError || isRefusalError(parsedErr)) throw parsedErr;
      lastError = parsedErr;
    } catch (err: any) {
      if (err?.isApiKeyError || isRefusalError(err)) throw err;
      lastError = err;
    }
  }

  throw lastError || new ApiError('Failed to generate response from OpenAI', false, 'OpenAI');
}

async function callOpenRouterDirect(
  prompt: string,
  systemPrompt?: string,
  apiKey?: string,
  targetModel = 'openai/gpt-4o-mini',
  temperature = 0.7,
  onToken?: (token: string) => void | Promise<void>,
  maxOutputTokens = 4096,
  topP = 0.95,
  strictJsonMode = false
): Promise<string> {
  const isStreaming = typeof onToken === 'function';
  const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': 'https://bedrock.app',
      'X-Title': 'Bedrock Studio',
    },
    body: JSON.stringify({
      model: targetModel,
      messages: [
        ...(systemPrompt ? [{ role: 'system', content: systemPrompt }] : []),
        { role: 'user', content: prompt },
      ],
      temperature,
      max_tokens: maxOutputTokens,
      top_p: topP,
      stream: isStreaming,
      ...(strictJsonMode ? { response_format: { type: 'json_object' } } : {}),
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw parseApiErrorResponse('OpenRouter', response.status, errText);
  }

  if (isStreaming && response.body) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let accumulated = '';
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || !trimmed.startsWith('data: ')) continue;
        const dataStr = trimmed.slice(6);
        if (dataStr === '[DONE]') continue;
        let json: any;
        try {
          json = JSON.parse(dataStr);
        } catch {
          continue;
        }
        if (detectOpenAiSafetyBlock(json)) {
          throw providerSafetyBlockError('OpenRouter');
        }
        const chunk =
          json.choices?.[0]?.delta?.content ||
          json.choices?.[0]?.delta?.reasoning ||
          json.choices?.[0]?.delta?.text ||
          '';
        if (chunk) {
          accumulated += chunk;
          if (onToken) await onToken(chunk);
        }
      }
    }
    if (accumulated) return accumulated;
    throw new ApiError('Empty response from OpenRouter', false, 'OpenRouter', response.status);
  }

  const data = await response.json();
  if (detectOpenAiSafetyBlock(data)) {
    throw providerSafetyBlockError('OpenRouter');
  }
  const choice = data.choices?.[0];
  return choice?.message?.content || choice?.message?.reasoning || choice?.text || '';
}

async function callHuggingFaceDirect(
  prompt: string,
  systemPrompt?: string,
  apiKey?: string,
  model = 'mistralai/Mistral-7B-Instruct-v0.3',
  temperature = 0.2,
  maxOutputTokens = 2048
): Promise<string> {
  const res = await fetch(`https://api-inference.huggingface.co/models/${model}/v1/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      messages: [
        ...(systemPrompt ? [{ role: 'system', content: systemPrompt }] : []),
        { role: 'user', content: prompt },
      ],
      temperature,
      max_tokens: maxOutputTokens,
    }),
  });

  if (res.ok) {
    const data = await res.json();
    if (detectOpenAiSafetyBlock(data)) {
      throw providerSafetyBlockError('Hugging Face');
    }
    return data.choices?.[0]?.message?.content || '';
  }

  const errText = await res.text();
  throw parseApiErrorResponse('Hugging Face', res.status, errText);
}

async function callBackendProxy(
  prompt: string,
  systemPrompt?: string,
  targetModel = 'auto',
  temperature = 0.7,
  onToken?: (token: string) => void | Promise<void>,
  maxOutputTokens = 4096,
  topP = 0.95,
  strictJsonMode = false,
  compareSide?: 'A' | 'B'
): Promise<string> {
  const isStreaming = typeof onToken === 'function';
  // Attach the Clerk session token when available so usage is metered per account
  let authHeader: Record<string, string> = {};
  try {
    const token = await (window as any).Clerk?.session?.getToken?.();
    if (token) authHeader = { Authorization: `Bearer ${token}` };
  } catch {
    // anonymous request
  }
  const response = await fetch('/api/ai/test', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...authHeader,
      ...(isStreaming ? { Accept: 'text/event-stream' } : {}),
    },
    body: JSON.stringify({
      targetModel,
      systemPrompt,
      prompt,
      temperature,
      maxOutputTokens,
      topP,
      strictJsonMode,
      ...(compareSide ? { compareSide } : {}),
      stream: isStreaming,
    }),
  });

  if (response.ok) {
    const contentType = response.headers?.get?.('content-type') || '';
    if (isStreaming && contentType.includes('text/event-stream') && response.body) {
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let accumulated = '';
      let streamFailure: ApiError | null = null;
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed || !trimmed.startsWith('data: ')) continue;
          const dataStr = trimmed.slice(6);
          if (dataStr === '[DONE]') continue;
          let json: any;
          try {
            json = JSON.parse(dataStr);
          } catch {
            continue;
          }
          if (json.token) {
            accumulated += json.token;
            if (onToken) await onToken(json.token);
          }
          if (json.error || (json.code && !json.done)) {
            streamFailure = buildServerErrorFromPayload(json, json.retryAfterSeconds ? 503 : 500);
          }
        }
      }
      if (streamFailure && (!accumulated || isRefusalError(streamFailure))) {
        throw streamFailure;
      }
      if (accumulated) return accumulated;
      if (isDesktopApp()) {
        throw new ApiError(
          'Please enter your Google Gemini, Groq, or OpenAI API key in Settings to call models directly.',
          true,
          'Bedrock Workspace',
          401
        );
      }
      throw serverUnavailableError();
    }

    const data = await response.json();
    return data.text || data.content || data.promptText || data.choices?.[0]?.message?.content || '';
  }

  const structuredErr = await readStructuredServerError(response).catch(() => null);
  if (structuredErr && (!isDesktopApp() || (response.status !== 401 && response.status !== 403))) {
    throw structuredErr;
  }

  throw new ApiError(
    isDesktopApp()
      ? 'Please enter your Google Gemini, Groq, or OpenAI API key in Settings to call models directly.'
      : structuredErr?.message || 'Please sign in to run prompts on Bedrock.',
    isDesktopApp(),
    'Bedrock Workspace',
    response.status || 401
  );
}

