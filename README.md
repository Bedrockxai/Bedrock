# Bedrock

Universal prompt engineering studio, visual orchestration canvas, and multi-model benchmarking environment.

[Website](https://bedrockxai.com) | [Android App](https://bedrockxai.com/download) | [Releases](https://github.com/Bedrockxai/Bedrock/releases) | [Contributing](CONTRIBUTING.md) | [Documentation](#table-of-contents)

---

## Table of Contents

- [Overview](#overview)
- [What's New](#whats-new)
- [Workstation vs. Web Architecture](#workstation-vs-web-architecture)
- [Bedrock Mobile (Android)](#bedrock-mobile-android)
- [Bedrock Browser Extension](#bedrock-browser-extension)
- [Core Workspaces](#core-workspaces)
  - [1. Telemetry Dashboard](#1-telemetry-dashboard)
  - [2. Prompt Generator and Refinement Studio](#2-prompt-generator-and-refinement-studio)
  - [3. Visual Branching Canvas (DAG v2)](#3-visual-branching-canvas-dag-v2)
  - [4. Multi-Model Benchmark Arena](#4-multi-model-benchmark-arena)
  - [5. Prompt Blueprint Library](#5-prompt-blueprint-library)
  - [6. Execution History and Prompt Archive](#6-execution-history-and-prompt-archive)
- [Universal Dynamic BYOK Model Discovery](#universal-dynamic-byok-model-discovery)
- [Subscription Tiers & Limits](#subscription-tiers--limits)
- [15 Production Export Targets](#15-production-export-targets)
- [System Architecture and Data Flow](#system-architecture-and-data-flow)
- [Security and Resilience Architecture](#security-and-resilience-architecture)
- [Downloads and Installation](#downloads-and-installation)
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
3. **Benchmark**: Run the same prompt twice side by side in the Arena to compare the answers, total latency, Time to First Token (TTFT), throughput (`tok/s`), and speed deltas.
4. **Deploy**: Export prompts with detected `{{variable}}` placeholders into 15 production formats across IDE rule files (`.cursorrules`, `CLAUDE.md`, `.windsurfrules`, GitHub Copilot), framework SDKs (Vercel AI SDK, OpenAI, Anthropic, Google Gen AI, LangChain), and API payloads (cURL, JSON, Markdown).

---

## What's New

**December 2026**

- **Bedrock Mobile for Android**: generator, workflows, Arena, library and history on your phone, with the same account and plan as the website. Newest version: **1.2.2**. See [Bedrock Mobile](#bedrock-mobile-android).
- **Download page**: [bedrockxai.com/download](https://bedrockxai.com/download) always offers the newest phone release. On an Android phone the download starts by itself.
- **Idea check**: text that is clearly not an idea ("hii", "test", key mashing) no longer uses an AI call or your quota. Bedrock shows example ideas instead. If the AI decides a text is not a request, **Continue anyway** overrules it.
- **Fewer, better questions**: Bedrock asks only about what is missing. A vague idea gets 3–4 questions, a detailed one gets one or none. Every question can be skipped, and skipped ones are listed under Assumptions.
- **Arena answers from two models**: the server can now give each side of a comparison a different model. The phone app uses this from version 1.2.2.
- **Honest endings**: an answer that breaks off or is stopped by a provider is no longer reported as complete, and Bedrock names the model that really answered.
- **Safer key storage on desktop**: API keys are never written to disk as plain text, and backup files contain only approved entries. This reaches installed apps with the next desktop release.

**Version 1.4.9**

- **Visual Branching Canvas (DAG v2)**: from 8 to **15 node types**, `Build it for me` and `Explain`, Pipeline Doctor, 15 recipes and 4 starter templates, 6 Guided Missions, Cloud Version History (20 snapshots), Run Streaks, and read-only share links.
- **30-day cloud passes**: USD and INR payments through Razorpay, with receipts by email and payment history.
- **Production resilience**: enforced CSP, Electron security fuses, 15s database timeouts, 50s AI budgets, and failover between AI providers.

---

## Workstation vs. Web Architecture

The native Electron desktop workstation and the cloud-hosted web application share the same six core views. The Android app is described [below](#bedrock-mobile-android).

| Dimension | Desktop Workstation (`isDesktopApp() === true`) | Web Application (`isDesktopApp() === false`) |
| :--- | :--- | :--- |
| **Runtime Container** | Native Electron 43 (Windows & macOS) | Modern evergreen browsers (React 19 + Vite 8) |
| **Navigation & Layout** | Fixed left-hand `Sidebar` with full-height workstation views (`h-screen overflow-hidden`) | Floating glassmorphism `Topbar` island with scrolling page views |
| **Keyboard Navigation** | Global hotkeys `Ctrl+1`–`Ctrl+6` (`Cmd+1`–`Cmd+6` on macOS) | Standard browser navigation and tab shortcuts |
| **Model Credentials** | Your own provider keys (BYOK). Arena and Branching calls go from the app to the provider. The Generator asks Bedrock's server first and uses your keys when the server is not available | Managed server-side AI proxy routes (`/api/ai/*`) |
| **Credential Storage** | OS-backed encryption via Electron `safeStorage` (Windows DPAPI & macOS Keychain in `userData/secure-store.json`) | Zero client API key storage; provider keys live in serverless runtime env only |
| **Local Inference** | Optional local Ollama runtime (`http://localhost:11434`) configurable in Settings | Cloud-routed serverless inference |
| **Billing & Quota** | Free to use: no DAG node caps, no library caps, and no plan gating | Free tier + 30-day access passes (`Pro` at `$20` / `₹1,700`, `Ultimate` at `$50` / `₹4,250`, no auto-renew) |

---

## Bedrock Mobile (Android)

The phone app turns a rough idea into a finished prompt wherever you are. Prompts, workflows and your plan are the same as on the website.

**Get it:** open [bedrockxai.com/download](https://bedrockxai.com/download) on your phone, or take the APK from [release mobile-v1.2.2](https://github.com/Bedrockxai/Bedrock/releases/tag/mobile-v1.2.2). It is free and needs Android 7 or newer. There is no iPhone app yet; Bedrock works in the iPhone's browser.

- **All main workspaces**: generate and refine prompts, build and run workflows, compare two answers in the Arena, browse the library, and open your history.
- **Sync with the website**: what you change or delete on one side shows up on the other. If a prompt or workflow was changed in both places, both copies are kept.
- **Open in another app**: copy a finished prompt and open ChatGPT, Claude, Gemini, Perplexity or Grok to paste it there, or share it as a picture.
- **Home screen**: a widget that shows how many generations are left, icon shortcuts, and a quick settings button.
- **Notifications, only if you allow them**: your prompt is ready, you can generate again, your plan ends in 3 days, a new version is out. They never contain what you wrote.
- **Usage in Account**: what is left of your 5-hour limit, and what you used in the last 7 days.
- **Update notices**: every installed version from 1.1.0 on tells you when a newer one is available.
- **Private by design**: data on the phone is stored in an encrypted database, signing out clears widget and notifications, and the app contains no provider keys.

The app needs an internet connection and a Bedrock account. Its source code is not part of this repository.

---

## Bedrock Browser Extension

Bedrock right where you are typing. Write one rough line in ChatGPT, Claude, Lovable, Bolt or v0 and press the Bedrock button next to the message box. Bedrock asks a few questions, and the full build prompt replaces your line. You read it and send it yourself.

**Get it:** it is not in the stores yet. [extension/README.md](extension/README.md) says how to build and install it for Chrome, Edge and Firefox.

- **On other pages** it opens with a shortcut, the toolbar button or the right-click menu.
- **Works without an account**, within the free allowance.
- **Reads a text box only when you ask it to.** It never reads your conversation and never sends a message for you. Details: [privacy](extension/docs/PRIVACY.md) and [permissions](extension/docs/PERMISSIONS.md).
- **Undo** brings back what was in the box before.

---

## Core Workspaces

### 1. Telemetry Dashboard
The operational control room for execution observability and quota tracking.
- **KPI Metrics**: Real-time tracking of total runs, token usage, p99 and average response latency, success rate (`%`), and active models (aggregated in Neon PostgreSQL).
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
- **Idea Check**: Greetings, test text and key mashing are recognised before any AI call, so they cost no quota. The answer is a short hint with example ideas for the chosen archetype.
- **Scoping Interview**: Analyzes initial ideas (up to 4,000 characters), decides how clear they are, and asks up to 4 clarifying questions (`single_select`, `multi_select`, `free_text`) about what is still missing, in the language of the idea. All questions are optional.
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
Comparative evaluation workbench that runs the same prompt twice at the same time.
- **Concurrent Duel Dispatch**: Runs Side A and Side B simultaneously with live token streaming, shared optional system directives, and quick benchmark presets (`Code Refactor`, `Security Guardrails`, `API Contract`, `System Persona`).
- **Real-Time Telemetry & Speed Winner**: Measures total response latency (`ms`), Time to First Token (`TTFT`), generation throughput (`tok/s`), total token count, and displays a speed delta trophy badge (`+Nms faster`).
- **Which Models Answer**: On desktop, the two models you pick, with your own keys. In the phone app, the server gives each side a different model. On the website the server picks a model for each side, and both can land on the same one.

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

Discovered models are called at their own provider, exactly as chosen. For models from the built-in catalog, **automatic fallback** (on by default, can be switched off in Settings) moves a failed call to another provider you have a key for.

---

## Subscription Tiers & Limits

The desktop app is free with your own keys. The website and the phone app share one account and one plan: Free, or a 30-day pass that does not renew by itself.

| Tier | Price | AI Models | DAG Nodes | AI Usage per 5 Hours | Custom Library Slots |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Desktop Workstation** | **$0** | Your own keys for any supported provider, optional local Ollama | Unlimited | Set by your provider | Unlimited |
| **Web Free** | **$0** | Managed by Bedrock | Up to 5 | 10 generations, 100 assist calls | 5 |
| **Web Pro** | **$20** (`₹1,700`) / 30 days | Managed by Bedrock | Up to 10 | 500 generations, 1,000 assist calls | 100 |
| **Web Ultimate** | **$50** (`₹4,250`) / 30 days | Managed by Bedrock | Up to 20 | 500 generations, 1,000 assist calls | Unlimited |

- A **generation** is one finished prompt. **Assist calls** are questions, refinements, Arena answers and workflow steps, so one Arena comparison uses two.
- The website also counts prompts per week in the browser: 50 on Free and 2,000 on a paid plan.
- **Managed by Bedrock** means the server picks the model and moves on to the next one when a provider is busy: GPT-OSS 120B and 20B (Groq), Gemini Flash and Flash Lite (Google), and GPT-4o Mini (OpenRouter). Each result names the model that answered.
- To use a specific model such as Claude or a larger GPT or Gemini model, use the desktop app with your own key.

### Billing & Gating Protocol
- **Razorpay Standard Checkout (USD & INR)**: Supports international cards (`$20` / `$50`) and Indian UPI, Cards, and NetBanking (`₹1,700` / `₹4,250`) as 30-day non-renewing passes (extending active passes by +30 days when renewed early, while preserving active Ultimate access if a Pro pass is purchased). Pricing is enforced strictly on the server with atomic HMAC-SHA256 verification, `order.paid` / `payment.captured` webhook reconciliation, Resend email receipts, and live invoice history (`/app/billing`).
- **Plan Limits**: Usage limits are enforced on the server. Reaching a plan limit on the website opens `UpgradeModal`.
- **Closing the Upgrade Window**: Dismissing `UpgradeModal` (via **`×`**, backdrop click, or `Escape`) resets the model menu to **Provider**: `Universal` and **Model**: `Auto-select Best Model` (`auto`).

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
        Mobile["Bedrock Mobile (Android)\n- Same account and plan as the web\n- Encrypted local database"]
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
        P_Google["Google Gemini (Flash / Flash Lite)"]
        P_Groq["Groq LPUs (GPT-OSS 120B / 20B)"]
        P_OpenRouter["OpenRouter (GPT-4o Mini)"]
        P_Direct["Direct BYOK (Anthropic / OpenAI / Mistral / xAI / DeepSeek / Perplexity / Cohere)"]
        P_Local["Local Ollama (Optional Desktop)"]
    end

    Desktop -- "Direct BYOK Inference" --> Providers
    Desktop -- "Optional Local" --> P_Local
    Desktop -- "Sync & Ticket Auth" --> Gateway

    Web -- "Authenticated Requests" --> Gateway
    Mobile -- "Authenticated Requests" --> Gateway
    Gateway --> WAF --> Auth --> Router
    Router <--> Redis
    Router <--> Neon
    Router -- "Managed Failover Inference" --> Providers
```

---

## Security and Resilience Architecture

Bedrock enforces defense-in-depth controls across OS, browser, serverless gateway, and database layers:

1. **OS-Encrypted Desktop Keystore & Electron Hardening**:
   - Desktop API keys are encrypted via Electron `safeStorage` (Windows DPAPI `CryptProtectData` and macOS Keychain Services) in `userData/secure-store.json`. If encryption fails, keys stay in memory until the app closes and are never written as plain text.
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
   - Vite client leak guard (`viteEnvGuard.ts`), `npm run scan:secrets` across the repository and compiled bundles, plus blocking **Gitleaks v8.18.4** full-history secret scans and `npm audit --audit-level=high` in GitHub Actions CI.

---

## Downloads and Installation

Official release files are published on [GitHub Releases](https://github.com/Bedrockxai/Bedrock/releases):

### Android (7 or newer)
- **Download**: [bedrockxai.com/download](https://bedrockxai.com/download), or [Bedrock-Mobile.apk (v1.2.2)](https://github.com/Bedrockxai/Bedrock/releases/download/mobile-v1.2.2/Bedrock-Mobile.apk)
- Open the file, allow your browser to install apps if Android asks, and tap **Install**. Later versions install over the old one and keep your data.

### Windows (10 / 11 64-bit)
- **Installer**: [Download Bedrock-Setup.exe (v1.4.7)](https://github.com/Bedrockxai/Bedrock/releases/latest/download/Bedrock-Setup.exe)
- The newest published Windows version is 1.4.7. It includes a customizable installation path, desktop and start menu shortcuts, and automatic updates via `latest.yml`.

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

Bedrock enforces automated verification across TypeScript (`tsconfig.app.json` and `tsconfig.api.json`), Vitest suites (105 test files), database migrations (in-memory PGlite), security isolation, secret scanning, and CI workflows:

```bash
# Strict TypeScript checks (Frontend + Serverless API)
npx tsc -p tsconfig.app.json --noEmit
npx tsc -p tsconfig.api.json --noEmit

# Run full Vitest suite (105 test files across client, API, DB, and security)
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

# Scan the repository and dist/ bundles for leaked credentials & check npm advisories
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
