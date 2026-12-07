# Bedrock

Universal prompt engineering studio, visual orchestration canvas, and multi-model benchmarking environment.

[Website](https://bedrockxai.com) | [Releases](https://github.com/Bedrockxai/Bedrock/releases/latest) | [Contributing](CONTRIBUTING.md) | [Documentation](#table-of-contents)

---

## Table of Contents

- [Overview](#overview)
- [Workstation vs. Web Architecture](#workstation-vs-web-architecture)
- [Core Workspaces](#core-workspaces)
  - [1. Telemetry Dashboard](#1-telemetry-dashboard)
  - [2. Prompt Generator and Refinement Studio](#2-prompt-generator-and-refinement-studio)
  - [3. Visual Branching Canvas (DAG v2)](#3-visual-branching-canvas-dag-v2)
  - [4. Multi-Model Benchmark Arena](#4-multi-model-benchmark-arena)
  - [5. Prompt Blueprint Library](#5-prompt-blueprint-library)
  - [6. Execution History and Prompt Archive](#6-execution-history-and-prompt-archive)
- [Universal Dynamic BYOK Model Discovery](#universal-dynamic-byok-model-discovery)
- [Subscription Tiers & Frontier Model Entitlements](#subscription-tiers--frontier-model-entitlements)
- [15 Production Export Targets](#15-production-export-targets)
- [System Architecture and Data Flow](#system-architecture-and-data-flow)
- [Security and Resilience Architecture](#security-and-resilience-architecture)
- [Latest Release Highlights (v1.4.9)](#latest-release-highlights-v149)
- [Desktop Releases and Installation](#desktop-releases-and-installation)
- [Getting Started and Local Development](#getting-started-and-local-development)
  - [Prerequisites](#prerequisites)
  - [Installation](#installation)
  - [Environment Configuration](#environment-configuration)
  - [Database Initialization](#database-initialization)
  - [Running Development](#running-development)
  - [Compiling and Packaging](#compiling-and-packaging)
- [Testing and Verification](#testing-and-verification)
- [Project Directory Layout](#project-directory-layout)
- [Featured Directories & Community](#featured-directories--community)
- [Contributing](#contributing)
- [License](#license)

---

## Overview

Bedrock is an engineering-grade workstation designed to synthesize, orchestrate, evaluate, and export structured system prompts and multi-model AI workflows.

Modern AI-assisted software systems require prompt assets that are structurally bounded, grounded against hallucinations, tested across diverse model providers, and exported directly into developer toolchains. Bedrock provides the complete lifecycle:

1. **Synthesize**: Convert rough requirements into structured, anti-hallucination prompt blueprints via interactive scoping interviews across specialized deployment archetypes.
2. **Orchestrate**: Build non-linear AI pipelines across 15 specialized node types—including conditional routers, switch branches, list loops, JSON path extractors, and sandboxed JavaScript—on a visual DAG canvas.
3. **Benchmark**: Execute identical prompts concurrently across two models in the Arena to compare total latency, Time to First Token (TTFT), throughput (`tok/s`), and speed deltas.
4. **Deploy**: Export prompts with detected `{{variable}}` placeholders into 15 production formats across IDE rule files (`.cursorrules`, `CLAUDE.md`, `.windsurfrules`, GitHub Copilot), framework SDKs (Vercel AI SDK, OpenAI, Anthropic, Google Gen AI, LangChain), and API payloads (cURL, JSON, Markdown).

---

## Workstation vs. Web Architecture

Bedrock ships as both a native Electron desktop workstation and a cloud-hosted web application sharing 100% workspace parity across all six core views:

| Dimension | Desktop Workstation (`isDesktopApp() === true`) | Web Application (`isDesktopApp() === false`) |
| :--- | :--- | :--- |
| **Runtime Container** | Native Electron 43 (Windows & macOS) | Modern evergreen browsers (React 19 + Vite 8) |
| **Navigation & Layout** | Fixed left-hand `Sidebar` with full-height workstation views (`h-screen overflow-hidden`) | Floating glassmorphism `Topbar` island with scrolling page views |
| **Keyboard Navigation** | Global hotkeys `Ctrl+1`–`Ctrl+6` (`Cmd+1`–`Cmd+6` on macOS) | Standard browser navigation and tab shortcuts |
| **Model Credentials** | 100% BYOK autonomy: user keys execute directly against upstream provider endpoints | Managed server-side AI proxy routes (`/api/ai/*`) |
| **Credential Storage** | OS-backed encryption via Electron `safeStorage` (Windows DPAPI & macOS Keychain in `userData/secure-store.json`) | Zero client API key storage; provider keys live in serverless runtime env only |
| **Local Inference** | Optional local Ollama runtime (`http://localhost:11434`) configurable in Settings | Cloud-routed serverless inference |
| **Billing & Quota** | 100% free to use: zero token limits, zero DAG node caps, and zero plan gating | Free tier + 30-day access passes (`Pro` at `$20` / `₹1,700`, `Ultimate` at `$50` / `₹4,250`, no auto-renew) |

---

## Core Workspaces

### 1. Telemetry Dashboard
The operational control room for execution observability and quota tracking.
- **KPI Metrics**: Real-time tracking of total runs, token usage, p99 and average response latency, success rate (`%`), and active models (aggregated in Neon PostgreSQL via `trace_totals()`).
- **Live Pipeline Architecture**: Interactive 2D model dispatch topology graph (`NetworkTopology2D`) and Usage Breakdown toggle backed strictly by real user execution traces.
- **Recent Runs Log & Quick Actions**: Filterable execution log (`All Traces`, `Healthy (OK)`, `Errors`) with one-click CSV export, quick-jump workspace cards, and a 5-hour session quota tracker on Web Free accounts.

### 2. Prompt Generator and Refinement Studio
The multi-stage synthesis studio converting raw concepts into structured production blueprints.
- **Target Deployment Archetypes**: Pre-configured synthesis profiles for:
  - **Coding Agent (`DEV`)**: Multi-ecosystem rulebooks (`.cursorrules`, `CLAUDE.md`, `.windsurfrules`, GitHub Copilot) and architecture specifications
  - **Image Generation (`IMG`)**: Prompts tuned for Midjourney v6.1, FLUX.1, DALL-E 3, and Stable Diffusion (SDXL / ComfyUI)
  - **Video Generation (`VIDEO`)**: Shot choreography, timestamps, and Continuity Bible blocks for Runway Gen-3 Alpha, OpenAI Sora, Luma Dream Machine, Kling AI, and Pika 2.0
  - **Freelancer (`BRIEF`)**: Executive Scope of Work (SOW), deliverables, milestones, acceptance criteria, and payment governance
  - **Hackathon (`PITCH`)**: 10-second hooks, 2-minute demo scripts, P0 MVP specs, and judging rubric alignment
  - **No-Code (`NOCODE`)**: Visual database schemas, Airtable/Bubble/Webflow relations, and Make/Zapier webhook flows
  - *(Also includes the `Technical & Long-Form Writing` (`DOCS`) profile in backend/library catalogs for engineering essays and post-mortems)*
- **Scoping Interview**: Analyzes initial ideas (up to 4,000 characters) and asks 3–4 dynamic clarifying questions (`single_select`, `multi_select`, `free_text`) with cross-model schema normalization.
- **Dual-Pane Refinement Studio**: Resizable split-pane conversational refinement chat (with pane swap toggle) paired with a live Markdown blueprint viewer, collapsible web history drawer, and 15-target `ExportModal`.

### 3. Visual Branching Canvas (DAG v2)
Graph-based AI workflow orchestration powered by `@xyflow/react` and a deterministic topological execution engine.
- **15 Specialized Node Types** organized across 5 palette groups:
  - **Start**: `Persona` (system role boundaries), `Data` (pasted text or JSON), `Ask Me` (interactive runtime input prompt)
  - **Think (AI)**: `Prompt` (LLM generation node with optional JSON mode), `Quality Judge` (0–100 rubric grading and critique)
  - **Decide**: `If / Else` (24 condition operators with `all`/`any` rule builder), `Switch` (multi-case rule router with `default` fallback)
  - **Lists & Data**: `For Each` (iterate list items in template or AI mode), `List Tools` (10 array ops: split, filter, sort, take, unique, count, join, pluck, reverse), `Pick from JSON` (JSONPath extraction), `Variable` (`{{vars.name}}` storage), `Merge` (concat, bullets, JSON, or AI synthesis), `Script` (sandboxed JavaScript runner)
  - **Finish**: `Output` (Markdown/Text/JSON result terminal), `Sticky Note` (canvas annotation excluded from plan node limits)
- **Execution Engine & AI Copilot**:
  - `Run All` with live node pulse animation, Step-by-Step mode, single-node execution, and Run-From-Here controls.
  - **Pipeline Doctor**: Automated graph diagnostics catching cycles, disconnected inputs, invalid JSON paths, ReDoS-unsafe regex patterns, and estimated AI call budgets.
  - **AI Workflow Assistant**: `Build it for me` (natural language to sanitized DAG generation) and `Explain` (step-by-step plain-English workflow summary).
- **Templates, Missions, Versioning & Sharing**: Includes 15 built-in recipes & 4 starter templates, 6 Guided Missions, Undo/Redo history, Auto-Arrange, `.bedrock-workflow.json` export, Cloud Version History (up to 20 snapshots per workflow), Run Telemetry & Streaks, and read-only shareable links (`/app/branching?shared=<token>`).
- **Tiered Canvas Capacities**: Web Free (5 nodes), Pro (10 nodes), Ultimate (20 nodes), and Desktop Workstation (unlimited nodes; Sticky Notes never count toward limits).

### 4. Multi-Model Benchmark Arena
Comparative evaluation workbench executing identical prompts across two models concurrently.
- **Concurrent Duel Dispatch**: Runs Side A and Side B simultaneously with live token streaming, shared optional system directives, and quick benchmark presets (`Code Refactor`, `Security Guardrails`, `API Contract`, `System Persona`).
- **Real-Time Telemetry & Speed Winner**: Measures total response latency (`ms`), Time to First Token (`TTFT`), generation throughput (`tok/s`), total token count, and displays a speed delta trophy badge (`+Nms faster`).

### 5. Prompt Blueprint Library
Curated and customizable prompt repository with dual browsing views.
- **16 Verified Built-In Blueprints**: Ships with 16 LLM-tested engineering blueprints across security audits, DDD TypeScript, PostgreSQL tuning, zero-downtime migrations, prompt injection defense, and DevOps—plus custom blueprint creation, editing, duplication, and deletion (Free: 5 custom slots; Pro: 100; Ultimate/Desktop: Unlimited).
- **Grid & Interactive Physics Deck**: Toggle between a responsive Grid view and a draggable Physics Deck supporting `Ctrl + Scroll` zoom from `5%` to `300%`.
- **10 Domain Categories & Instant Export**: Filter across `Coding`, `Architecture`, `Security`, `Database`, `System`, `Agentic`, `DevOps`, `Writing`, `Marketing`, and `Utility`, inspect estimated token counts, copy templates, or export into any of the 15 targets.

### 6. Execution History and Prompt Archive
Centralized archive of generated prompt blueprints, requirements, and in-progress scoping drafts.
- **Master-Detail Split Pane**: Search across titles, requirements, and generated prompts; filter by deployment archetype or pinned status; pin important prompts; and inspect full requirements alongside synthesized outputs.
- **Cross-Workspace Handoff & Export**: Reopen any entry directly in **Generator**, **Result & Refine**, or **Arena (Prompt Tester)**, export individual blueprints via the 15-target exporter, or download the full archive as JSON.
- **Cloud Synchronization & Navigation Parity**: Background synchronization with Neon PostgreSQL and unified access via both the Desktop Sidebar (`Ctrl+6` / `⌘6`) and Website Topbar.

---

## Universal Dynamic BYOK Model Discovery

In Desktop Workstation mode (`isDesktopApp() === true`), supplying provider API keys dynamically queries live upstream endpoints without hardcoded model ceilings:

- **Google Gemini**: Direct query against `/v1beta/models` using `x-goog-api-key` header authentication.
- **Groq**: Queries active LPU endpoints (`/openai/v1/models`), including `openai/gpt-oss-120b`, `openai/gpt-oss-20b`, and `qwen/qwen3.8-27b`.
- **OpenRouter**: Comprehensive querying of `/api/v1/models` across frontier and open-weight checkpoints.
- **Anthropic, OpenAI, Mistral, xAI, DeepSeek, Cohere**: Native model discovery and parameter validation directly against each provider's API.

All discovered models dispatch directly to their native upstream provider endpoints with zero parameter translation or silent model substitution.

---

## Subscription Tiers & Frontier Model Entitlements

Bedrock offers unrestricted local BYOK autonomy on Desktop and 30-day cloud access passes on Web (no auto-renew):

| Tier | Price | Model Access | DAG Nodes | Quota & Limits | Primary Target |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Desktop Workstation** | **$0.00** | 100% unrestricted BYOK across all providers & optional local Ollama | Unlimited | Zero rate limits, zero telemetry gates, unlimited library slots | Engineers seeking full privacy, local keys, and native OS integration |
| **Web Free** | **$0.00** | Universal Auto-Router, Gemini 3.5 Flash Lite / Flash-Lite Latest, Gemma 4 26B, Groq GPT-OSS 120B/20B, Qwen 3.8 27B, OpenRouter Free, Nvidia Nemotron Free, Poolside Laguna S 2.1 | Up to 5 nodes | 10 generations / 5h (50/week client tracker), 100 assist calls / 5h, 5 custom library slots | Fast experimentation and prompt synthesis without providing API keys |
| **Web Pro** | **$20** (`₹1,700`) / 30 days | Claude Sonnet 5.5, Haiku 5.5, 3.7 Sonnet, 3.5 Sonnet/Haiku, GPT-6.1 Sol, GPT-6 Luna, GPT-5.6 Luna, GPT-4o / 4o Mini, o3-mini / o1-mini, DeepSeek R1 / V3 / Coder V2, Grok 4.7 / Latest / 3 / 2, Gemini 2.5 Pro / 3.6 Flash / 2.5 Flash, Mistral Large 2 / 2411 / Codestral / Mixtral 8x22B, Llama 3.3 70B / 3.1 8B, Nvidia Nemotron 70B, Perplexity Sonar / Pro / Huge, Cohere Command R | Up to 10 nodes | Unlimited daily prompts (server fair-use cap: 500 generations & 1,000 assist / 5h; 2,000/week), 100 custom library slots, priority queue | Full-stack developers building agentic workflows and coding assistants |
| **Web Ultimate** | **$50** (`₹4,250`) / 30 days | Everything in Pro plus Claude Opus 5.5, GPT-6 Astra, OpenAI o1, Gemini 4 Argon (1M+ Context), Llama 3.1 405B Instruct, Perplexity Sonar Reasoning Pro, Cohere Command R+, Microsoft Copilot Pro | Up to 20 nodes | Unlimited daily prompts (server fair-use cap: 500 generations & 1,000 assist / 5h), unlimited library slots, automated rubric evals, VIP queue | Architects and teams evaluating frontier reasoning and complex DAGs |

### Billing & Gating Protocol
- **Razorpay Standard Checkout (USD & INR)**: Supports international cards (`$20` / `$50`) and Indian UPI, Cards, and NetBanking (`₹1,700` / `₹4,250`) as 30-day non-renewing passes (extending active passes by +30 days when renewed early, while preserving active Ultimate access if a Pro pass is purchased). Pricing is enforced strictly on the server with atomic HMAC-SHA256 verification, `order.paid` / `payment.captured` webhook reconciliation, Resend email receipts, and live invoice history (`/app/billing`).
- **Strict Entitlement Enforcement**: On the web app, gated models and providers display visual lock indicators (`🔒 PRO` or `🔒 ULTIMATE`).
- **Modal Dismissal Safety Invariant**: Attempting to select a gated model across the Generator, Refinement Studio, or Benchmark Arena opens `UpgradeModal`. Dismissing it (via **`×`**, backdrop click, or `Escape`) automatically resets the selection to **Provider**: `Universal` and **Model**: `Auto-select Best Model` (`auto`).

---

## 15 Production Export Targets

Bedrock compiles synthesized prompts (with automatic `{{variable}}` detection) into 15 ready-to-use files across 3 categories:

| Category | Target / Format | Output Filename | Description |
| :--- | :--- | :--- | :--- |
| **IDE & Agent Rules** | Cursor Rules | `.cursorrules` | System rules and boundaries for Cursor IDE and Composer |
| | Claude Code CLI | `CLAUDE.md` | Project memory and instructions file for Claude Code (`claude`) |
| | Windsurf Rules | `.windsurfrules` | Workspace rule specifications for Windsurf Cascade |
| | GitHub Copilot | `copilot-instructions.md` | Repository instructions for `.github/copilot-instructions.md` |
| **AI SDKs** | Vercel AI SDK | `route.ts` | Streaming Next.js/Node.js route handler using `streamText()` |
| | OpenAI SDK (Python) | `openai_agent.py` | Official Python `OpenAI` chat completions client |
| | OpenAI SDK (TypeScript) | `openai-agent.ts` | Typed TypeScript/Node.js `OpenAI` completions handler |
| | Anthropic SDK (Python) | `claude_agent.py` | Official Python `anthropic.Anthropic` messages client |
| | Anthropic SDK (TypeScript) | `claude-agent.ts` | Typed `@anthropic-ai/sdk` TypeScript messages client |
| | Google Gen AI (Python) | `gemini_agent.py` | `google-genai` Python client with `GenerateContentConfig` |
| | Google Gen AI (TypeScript) | `gemini-agent.ts` | `@google/genai` TypeScript client with `systemInstruction` |
| | LangChain (Python) | `langchain_chain.py` | Runnable LCEL pipeline using `ChatPromptTemplate` |
| **API & Payloads** | cURL Command | `curl-request.sh` | Direct HTTP POST shell request with JSON payload |
| | Raw JSON Payload | `payload.json` | Standard OpenAI-compatible JSON `messages` payload |
| | Raw Markdown (.md) | `system-prompt.md` | Formatted Markdown prompt with YAML frontmatter metadata |

---

## System Architecture and Data Flow

```mermaid
flowchart TD
    subgraph Client ["Client Presentation Layer"]
        Desktop["Desktop Workstation (Electron 43)\n- Sidebar navigation (Ctrl/Cmd+1 to 6)\n- OS safeStorage (DPAPI / Keychain)\n- Direct BYOK Model Execution"]
        Web["Web Application (React 19 + Vite 8)\n- Floating Topbar navigation\n- Clerk Authentication + Enforced CSP\n- Razorpay Checkout & Serverless Proxy"]
    end

    subgraph Gateway ["Serverless Gateway (Vercel - 12 Functions)"]
        WAF["Rate Limiter & Origin Guard\n(Upstash Redis, IPv6 /64, Fail-Closed 503)"]
        Auth["Auth & CSRF Verifier\n(RS256 Clerk JWT, Azp Check, Ticket Auth)"]
        Router["Resilient AI Router\n(15s DB Timeout, 50s Arrival Deadline, Key Pool Failover)"]
    end

    subgraph Data ["Data & Telemetry"]
        Neon[("Neon PostgreSQL\n- Advisory-locked quota & 0001-0021 migrations\n- Branching v2 versions, runs & shares\n- Least-privilege bedrock_app column grants")]
        Redis[("Upstash Redis\n- Distributed rate limiting\n- Circuit breaker state")]
    end

    subgraph Providers ["AI Providers"]
        P_Google["Google Gemini (2.5 Flash / Flash Lite)"]
        P_Groq["Groq LPUs (GPT-OSS 120B / 20B)"]
        P_OpenRouter["OpenRouter (GPT-4o Mini / Frontier)"]
        P_Direct["Direct BYOK (Anthropic / OpenAI / Mistral / xAI / DeepSeek / Perplexity / Cohere)"]
        P_Local["Local Ollama (Optional Desktop)"]
    end

    Desktop -- "Direct BYOK Inference" --> Providers
    Desktop -- "Optional Local" --> P_Local
    Desktop -- "Sync & Ticket Auth" --> Gateway

    Web -- "Authenticated Requests" --> Gateway
    Gateway --> WAF --> Auth --> Router
    Router <--> Redis
    Router <--> Neon
    Router -- "Managed Failover Inference" --> Providers
```

---

## Security and Resilience Architecture

Bedrock enforces defense-in-depth controls across OS, browser, serverless gateway, and database layers:

1. **Hardware-Backed Desktop Keystore & Electron Hardening**:
   - Desktop API keys are encrypted via Electron `safeStorage` (Windows DPAPI `CryptProtectData` and macOS Keychain Services) in `userData/secure-store.json`.
   - Electron fuses disable `runAsNode`, `NODE_OPTIONS`, and `--inspect` flags while enforcing cookie encryption, ASAR integrity validation, strict `127.0.0.1` loopback binding, exact auth-host popups, and `contextIsolation` + `sandbox: true`.
2. **Enforced Content Security Policy (CSP) & Header Hardening**:
   - Production web responses enforce strict `Content-Security-Policy` (no `'unsafe-eval'` on app routes), `Strict-Transport-Security`, `X-Frame-Options: DENY`, `frame-ancestors 'none'`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, restrictive `Permissions-Policy`, and automated CSP violation reporting (`/api/csp-report`).
3. **Sandboxed Code Execution & Static ReDoS Protection**:
   - Branching Canvas Script nodes execute inside an isolated `<iframe sandbox="allow-scripts">` with Web Worker isolation (`worker-src blob:`), an opaque origin (zero access to `localStorage`, cookies, tokens, or desktop bridges), and a **3,000ms watchdog timer**.
   - Conditional regex rules run through a static ReDoS analyzer (`safeRegex.ts`) before execution, and imported/AI-generated DAG graphs pass through strict prototype-stripping sanitization (`importGuard.ts`).
4. **Database Timeout, Retention & Least-Privilege Isolation**:
   - Neon HTTP queries enforce a 15-second abort timeout (`DB_QUERY_TIMEOUT_MS`), returning clean `503 DATABASE_TIMEOUT` responses with `Retry-After: 5`.
   - Migrations `0001`–`0021` implement advisory-locked race-proof quotas (`reserve_quota()`), row immutability triggers, GDPR account erasure (`delete_user_data()` preserving anonymized payment records), column-level `bedrock_app` grants hiding `password_hash`, per-user/24h storage caps (`2,000` prompts, `200` workflows, `5,000` traces / 24h, `2,000` workflow runs / 24h), and automated daily log retention via `/api/cron/purge-logs` (`03:00 UTC` -> `purge_old_logs()`).
5. **Request Arrival Deadlines & Stream Sanitization**:
   - Serverless AI routes compute a 50-second budget from initial HTTP request arrival (staying safely under Vercel's 60-second `maxDuration`), strip `<think>...</think>` blocks from live streams, rotate pooled provider keys on `429`/`5xx`, and log traces post-response via `@vercel/functions` `waitUntil`.
6. **Identity Verification, Billing Integrity & Secret Scanning**:
   - Clerk `RS256` JWT verification with issuer allowlisting, `azp` origin verification, single-use desktop sign-in tickets, and CSRF origin checks on cookie-authenticated writes.
   - Vite client leak guard (`viteEnvGuard.ts`), `npm run scan:secrets` across 1,145+ repository files and compiled bundles, plus blocking **Gitleaks v8.18.4** full-history secret scans and `npm audit --audit-level=high` in GitHub Actions CI.

---

## Latest Release Highlights (v1.4.9)

- **Visual Branching Canvas (DAG v2)**: Expanded from 8 to **15 specialized node types** (`Switch`, `For Each`, `List Tools`, `Pick from JSON`, `Variable`, `Ask Me`, `Sticky Note` + all 8 core nodes), `Build it for me` & `Explain` AI tools, Pipeline Doctor diagnostics, 15 built-in recipes & 4 starter templates, 6 Guided Missions, Cloud Version History (20 snapshots), Run Streaks, and read-only share links (`/app/branching?shared=<token>`).
- **30-Day Cloud Passes & Razorpay Live Billing**: Server-authoritative USD (`$20` / `$50`) and INR (`₹1,700` / `₹4,250`) 30-day access passes with atomic HMAC-SHA256 verification, webhook reconciliation, Resend invoice emails, and live payment history.
- **Tiered Frontier Model Hierarchy**: Full entitlement enforcement across Free, Pro, and Ultimate tiers with lock badges, declared model tier priority, and automatic fallback to `Universal` & `auto` on modal dismissal.
- **Full Workspace Navigation Parity**: 100% parity between Desktop Sidebar (`Ctrl/Cmd+1`–`6`) and Website Topbar across Dashboard, Generator, Branching, Tester, Library, and History.
- **Hardened Production Resilience**: Enforced CSP, Electron security fuses, 15s Neon query timeouts, arrival-based 50s AI budgets, multi-key provider pool failover, and 21 applied PostgreSQL migrations.
- **Desktop Installer & Showcase**: Signed-ready Windows NSIS installer (`Bedrock Setup 1.4.9.exe`) & macOS builds (`.dmg` & `.zip` for Apple Silicon `arm64` & Intel `x64`, e.g. `Bedrock-Mac.dmg`), plus featured community showcase on the landing page.

---

## Desktop Releases and Installation

Official release binaries are published on GitHub Releases:

### Windows (10 / 11 64-bit)
- **Installer**: `Bedrock Setup 1.4.9.exe` (NSIS Installer)
- **Direct Download**: [Download for Windows](https://github.com/Bedrockxai/Bedrock/releases/latest/download/Bedrock-Setup.exe)
- Includes customizable installation path, desktop and start menu shortcuts, and automatic updates via `latest.yml`.

### macOS (Apple Silicon & Intel)
- **Disk Image**: [Download Bedrock-Mac.dmg (v1.4.9)](https://github.com/Bedrockxai/Bedrock/releases/download/v1.4.9-mac/Bedrock-Mac.dmg)
- **ZIP Package**: [Download Bedrock-Mac.zip (v1.4.9)](https://github.com/Bedrockxai/Bedrock/releases/download/v1.4.9-mac/Bedrock-Mac.zip)
- Built via GitHub Actions (`build-mac.yml`, targeting `arm64` Apple Silicon & `x64` Intel Macs; ad-hoc unsigned distribution — right-click -> **Open** or run `xattr -cr /Applications/Bedrock.app` on first launch).

---

## Getting Started and Local Development

### Prerequisites
- Node.js 22.x (Node 20.x+ supported)
- npm 10.x or higher
- Neon PostgreSQL project
- Clerk authentication credentials
- Upstash Redis instance (optional locally; required for distributed production rate limiting)
- Local Ollama runtime (optional, for offline desktop models)

### Installation
```bash
git clone https://github.com/Bedrockxai/Bedrock.git
cd Bedrock
npm install
```

### Environment Configuration
Create a `.env.local` file in the root directory (never prefix server secrets with `VITE_`):

```env
# Client-Safe Public Variables (Vite Inlined)
VITE_CLERK_PUBLISHABLE_KEY=pk_test_...
VITE_RAZORPAY_KEY_ID=rzp_test_...
VITE_POSTHOG_PROJECT_TOKEN=phc_... # (or VITE_POSTHOG_KEY fallback)
VITE_POSTHOG_HOST=https://us.i.posthog.com

# Server-Only Clerk Authentication (Vercel / API Runtime)
CLERK_SECRET_KEY=sk_test_...
CLERK_JWT_KEY=...                                 # Optional PEM public key / JWKS
CLERK_ISSUER=https://...clerk.accounts.dev
CLERK_AUTHORIZED_PARTIES=https://bedrockxai.com,https://www.bedrockxai.com
CLERK_WEBHOOK_SECRET=whsec_...                    # Optional Clerk webhook verification

# Database (Neon Serverless PostgreSQL)
DATABASE_URL="postgresql://user:password@ep-pooler.us-east-1.aws.neon.tech/neondb?sslmode=require"
NEON_DATABASE_URL="postgresql://user:password@ep-pooler.us-east-1.aws.neon.tech/neondb?sslmode=require"
DATABASE_URL_UNPOOLED="postgresql://user:password@ep.us-east-1.aws.neon.tech/neondb?sslmode=require"

# Distributed Rate Limiting & Circuit Breakers (Upstash Redis)
UPSTASH_REDIS_REST_URL="https://...upstash.io"
UPSTASH_REDIS_REST_TOKEN="..."

# Cloud AI Provider Keys (Server-Only; supports _API_KEY, _API_KEYS comma pools, or _1.._10 suffixes)
GEMINI_API_KEY=your_gemini_key
GROQ_API_KEY=your_groq_key
OPENROUTER_API_KEY=your_openrouter_key
HUGGINGFACE_API_KEY=your_huggingface_token        # Optional Hugging Face token

# Billing, Email & Optional Telemetry / Timeouts (Server-Only)
RAZORPAY_KEY_ID=rzp_live_...
RAZORPAY_KEY_SECRET=...
RAZORPAY_WEBHOOK_SECRET=...
RESEND_API_KEY=re_...
RESEND_FROM_EMAIL=...                             # Optional sender override
GMAIL_USER=...                                    # Optional Gmail SMTP fallback
GMAIL_APP_PASSWORD=...
CRON_SECRET=...
DB_QUERY_TIMEOUT_MS=15000                         # Optional Neon HTTP abort timeout
LANGFUSE_PUBLIC_KEY=...                           # Optional Langfuse tracing
LANGFUSE_SECRET_KEY=...
```

### Database Initialization
Manage Neon PostgreSQL migrations (`0001`–`0021`), least-privilege role grants, and schema checks (`db/migrate.mjs` reads `DATABASE_URL_DEV`; write operations require `--yes --host <neon-host>`):

```bash
node db/migrate.mjs status
node db/migrate.mjs up --yes --host <neon-host>
node db/migrate.mjs roles --yes --host <neon-host>
node db/check-schema.mjs
node db/check-app-role.mjs
node db/readiness.mjs
```

### Running Development
```bash
# Start web application on http://localhost:5173
npm run dev

# Start Electron desktop application in development mode
npm run electron:start
```

### Compiling and Packaging
```bash
# Build production web bundle to dist/
npm run build

# Package Windows NSIS installer to release/
npm run electron:build

# Package macOS DMG & ZIP installers
npm run electron:build:mac
```

---

## Testing and Verification

Bedrock enforces automated verification across TypeScript (`tsconfig.app.json` and `tsconfig.api.json`), Vitest suites (89 test files), database migrations (in-memory PGlite), security isolation, secret scanning, and CI workflows:

```bash
# Strict TypeScript checks (Frontend + Serverless API)
npx tsc -p tsconfig.app.json --noEmit
npx tsc -p tsconfig.api.json --noEmit

# Run full Vitest suite (89 test files across client, API, DB, and security)
npx vitest run

# Run security, CSP, sandbox, and desktop isolation tests
npx vitest run tests/security/

# Run database migrations, roles, and Branching v2 tests (in-memory PGlite)
npx vitest run tests/db/

# Run serverless API endpoint, billing, resilience, and PGlite real-SQL tests
npx vitest run api/

# Run prompt quality evaluation harness and k6 load/rate-limit suites
npm run test:eval
npm run test:k6:ratelimit
npm run test:k6:load
npm run test:k6:wizard

# Scan 1,145+ repository files and dist/ bundles for leaked credentials & check npm advisories
npm run scan:secrets
npm audit --audit-level=high

# Run oxlint static analysis across source modules
npm run lint
```

---

## Project Directory Layout

```
Bedrock/
├── .github/workflows/      # CI pipelines (backend, database, security/Gitleaks, build-mac)
├── api/                    # 12 Vercel serverless functions (60s maxDuration)
│   ├── _lib/               # Shared backend modules (ai, auth, billing, db, loadBalancer, rateLimiter, security, workflowActions)
│   ├── ai/                 # AI endpoints (generate-questions, synthesize, refine, test)
│   ├── auth/               # Authenticated sign-in/welcome email notifications
│   ├── billing/            # Razorpay create-order, verify-payment, webhook & billing history
│   ├── prompts/            # Ownership-safe prompt CRUD & keyset pagination
│   ├── traces/             # Execution telemetry, trace_totals & daily purge cron
│   ├── user/               # Profile, onboarding metadata, account erasure & desktop tickets
│   ├── workflows/          # Branching DAG persistence, AI actions, versions, runs & shares
│   └── health.ts           # DB, schema, Redis & CSP report endpoint
├── cloudflare/             # Optional Cloudflare Edge WAF rules & caching worker (`worker.js`, `README.md`)
├── db/                     # Neon PostgreSQL schema tooling & migrations
│   ├── lib/                # Migrator, readiness, anonymizer & stats helpers
│   ├── migrations/         # Ordered up/down SQL migrations (0001 through 0021)
│   ├── check-schema.mjs    # Automated migration & schema drift validator
│   ├── check-app-role.mjs  # Verifies least-privilege `bedrock_app` column grants
│   ├── migrate.mjs         # Lock-safe migration & role CLI runner
│   ├── roles.sql           # Least-privilege bedrock_app column-level grants
│   ├── readiness.mjs       # Production database readiness & schema verification
│   ├── anonymize-dev.mjs   # Dev-branch PII anonymization & safety marker CLI
│   └── *.md                # Database docs (`README.md`, `ROLES.md`, `RUNBOOK.md`, `PRODUCTION.md`, `PAGING.md`)
├── dist-electron/          # Electron main process (safeStorage, fuses, CSP) & preload bridge
├── docs/                   # Legal & security policies (`PRIVACY_POLICY.md`, `TERMS_OF_SERVICE.md`, `DATA_RETENTION_POLICY.md`, `INCIDENT_RESPONSE.md`)
├── public/                 # Static icons, logos, HDR assets, sandbox runner, robots.txt & sitemap.xml
├── remotion/               # Remotion launch video compositions and scenes
├── scripts/                # Secret scanner, eval harness, k6 runner, model probes & release scripts
├── src/                    # Frontend source (React 19 + TypeScript + Tailwind CSS)
│   ├── components/         # UI components (branching, dashboard, generator, landing, layout, onboarding, settings, ui)
│   ├── lib/                # Client logic (workflowEngine, callLLM, dynamicModelDiscovery, exportGenerators, pricing, quotaErrors, sandboxedCode, subscriptionTiers, telemetry, workflowApi)
│   └── pages/              # Workspaces & auth/legal routes (Dashboard, Wizard, Result, BranchingChat, PromptTester, Library, History, Pricing, Billing, Settings, Profile, Landing, Auth, BrowserAuth, BrowserAuthCallback, PopupAuth, SSOCallback, Privacy, Terms)
├── tests/                  # Security, PGlite database, unit, email & k6 load test suites
├── .gitleaks.toml          # Gitleaks secret scanning configuration
├── .oxlintrc.json          # oxlint static analysis rules
├── CONTRIBUTING.md         # Local dev setup, branch conventions & pre-PR verification guide
├── LICENSE                 # MIT License
├── package.json            # Dependencies, build metadata & Electron fuses configuration
├── tsconfig.api.json       # Strict TypeScript config for serverless API
├── tsconfig.app.json       # TypeScript configuration for Vite frontend & Electron renderer
├── vite.config.ts          # Vite bundler, Electron build integration & leak guard wiring
├── viteEnvGuard.ts         # Build-time guard stripping secret VITE_* variables from client bundles
└── vercel.json             # Enforced CSP headers, rewrites, function timeouts & daily purge cron
```

---

## Featured Directories & Community

Bedrock is indexed and featured across major software launch platforms and AI developer communities:

<div align="center">
  <br />
  <a href="https://www.producthunt.com/products/bedrock-6?embed=true&utm_source=badge-featured&utm_medium=badge&utm_campaign=badge-bedrock-7" target="_blank" rel="noopener noreferrer">
    <img src="https://api.producthunt.com/widgets/embed-image/v1/featured.svg?post_id=1316648&theme=dark" alt="Bedrock on Product Hunt" width="220" />
  </a>
  &nbsp;&nbsp;&nbsp;&nbsp;
  <a href="https://launchbuff.com/products/bedrock-8pw783" target="_blank" rel="noopener noreferrer">
    <img src="https://launchbuff.com/badge-featured-dark.svg" alt="Featured on LaunchBuff" width="180" />
  </a>
  &nbsp;&nbsp;&nbsp;&nbsp;
  <a href="https://fazier.com/launches/bedrockxai.com" target="_blank" rel="noopener noreferrer">
    <img src="https://fazier.com/api/v1//public/badges/launch_badges.svg?badge_type=featured&theme=dark" alt="Featured on Fazier" width="180" />
  </a>
  &nbsp;&nbsp;&nbsp;&nbsp;
  <a href="https://twelve.tools/bedrockxai" target="_blank" rel="noopener noreferrer">
    <img src="https://twelve.tools/badge0-white.svg" alt="Featured on Twelve Tools" width="140" />
  </a>
  <br /><br />
  <a href="https://hub.xerj.org/contributors/AtharvaK-XD" target="_blank" rel="noopener noreferrer">
    <img src="https://hub.xerj.org/contributors/AtharvaK-XD/badge.svg" alt="XERJ Corpus Hub contributor" />
  </a>
  <br /><br />
</div>

- **[Product Hunt](https://www.producthunt.com/products/bedrock-6)**: Featured prompt engineering studio and visual orchestration canvas.
- **[LaunchBuff](https://launchbuff.com/products/bedrock-8pw783)**: Featured developer workstation and prompt compilation platform.
- **[Fazier](https://fazier.com/launches/bedrockxai.com)**: Official featured launch for prompt synthesis and multi-model arena testing.
- **[Twelve Tools](https://twelve.tools/bedrockxai)**: Verified AI tool profile and prompt studio directory listing.
- **[XERJ Corpus Hub](https://hub.xerj.org/contributors/AtharvaK-XD)**: Indexed corpus for prompt engineering benchmarks and agent directives.

---

## Contributing

Contributions are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md) for local setup, branch conventions, and required pre-PR verification (`npm run scan:secrets`, `npm run lint`, and `npm run build`).

---

## License

Distributed under the MIT License. See [LICENSE](LICENSE) for full details.
