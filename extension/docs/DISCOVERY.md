# Discovery

Read on 2026-12-25. Two versions of the server matter:

- **main** at `2941f7d`. This is what `https://bedrockxai.com` runs.
- **agent/backend** at `fef23cd`. Not released yet. It adds fields and refusal codes.

The extension has to work with both, because the store version and the server are released at different times. Paths and line numbers are for `main` unless a line says otherwise.

Where this file says "recorded", a real request was sent to the live site, signed out, with the idea `an app that reminds me to water my plants`. Two AI requests were made in total.

## 1. Requests and answers

### Questions: `POST /api/ai/generate-questions`

Code: `api/ai/generate-questions.ts:35-178`.

```json
{ "ideaText": "an app that reminds me to water my plants", "targetType": "coding_agent", "responseVersion": 2, "force": false }
```

`responseVersion: 2` must be sent. Without it the server answers in an older shape (a plain list, always 3 or 4 questions). `force: true` means "Continue anyway" and is only useful after the answer `needs_detail`.

Answer, status 200, one of two shapes (`:63-64`, `:87-88`, `api/_lib/ideaGate.ts`):

```json
{ "status": "questions", "clarity": "vague", "questions": [
  { "id": "q1", "questionText": "...", "questionType": "single_select", "options": ["...", "Not sure, choose for me"] } ],
  "suggestedProfile": "image_generation" }
```

```json
{ "status": "needs_detail", "reason": "not_a_request", "message": "...", "examples": ["...", "...", "..."], "canOverride": true }
```

- `questionType` is `single_select`, `multi_select` or `free_text` (`api/_lib/useCaseProfiles.ts:23-28`).
- `clarity` decides how many questions come back (`generate-questions.ts:26-30`): vague 2 to 4, partial 1 to 3, clear **0** or 1. Zero questions is a normal answer. Then the prompt is written straight away.
- `suggestedProfile` is optional: the server thinks another mode fits better.
- When the AI fails, the server sends its built-in questions with status 200 (`:176`).
- Recorded: 200 after 5.2 s, `clarity: "vague"`, three questions, each with four options. The last option of each was already `Not sure, choose for me`.

`agent/backend` adds `understanding: { goal, audience, result }` and the reasons `off_topic` (can be overruled), `not_allowed` and `needs_support` (cannot).

### Writing: `POST /api/ai/synthesize`

Code: `api/ai/synthesize.ts:42-91` (input), `:194-265` (stream).

```json
{ "idea": { "rawText": "...", "targetType": "coding_agent" },
  "questions": [{ "id": "q1", "questionText": "..." }],
  "answers": [{ "questionId": "q1", "value": "..." }],
  "stream": true }
```

`value` is text or a list of texts. A skipped question is sent in `questions` without an entry in `answers`: the server then decides it and lists it under Assumptions (`:124-136`).

`agent/backend` also accepts `understanding` and `depth`. The extension does not send them in 1.0.

### Changing: `POST /api/ai/refine`

Code: `api/ai/refine.ts:47-116`. No stream.

```json
{ "currentPrompt": "...", "instruction": "make it shorter", "targetType": "coding_agent" }
```

```json
{ "updatedMarkdown": "...", "summary": "...", "modelTarget": "..." }
```

422 `AI_OUTPUT_TRUNCATED` when the new version would be cut off. The old prompt has to stay in that case.

### Account: `GET /api/user/profile` and `GET /api/user/profile?action=usage`

Needs a token. The first returns `email` and `plan` among other fields. The second returns `buckets.generation` and `buckets.assist`, each `{ limit, used, remaining, nextReleaseAt }` (`api/_lib/usage.ts:85-96`).

### Saved prompts: `/api/prompts`

Needs a token, 401 without one. Code: `api/prompts/index.ts`.

- `GET ?limit=&cursor=&summary=1` returns `{ items, nextCursor }` (`:52-116`). An item has `id, title, snippet, contentLength, tags, targetType, createdAt, updatedAt`.
- `GET ?id=` returns one prompt with `fullContent`.
- `POST` saves (`:119-196`), 409 `PROMPT_LIMIT_REACHED` when the account is full.
- `DELETE ?id=` (`:199-211`).

### Limits on length

`api/_lib/aiHttp.ts:37-47`: idea 4,000 characters, answer 1,000, 30 answers, 30 questions, prompt to change 20,000, instruction 2,000.

### Limits on use

Two separate systems:

| | Where | Window | Signed out or free | Paid |
|---|---|---|---|---|
| Speed | `api/_lib/rateLimiter.ts:178-203` | **60 seconds**, sliding | writing 12, questions 24, changes 24, saved prompts 80 | 2.5 times |
| Allowance | `api/_lib/security.ts:84-103` | **5 hours**, sliding | 10 prompts, 100 questions and changes together | 500 and 1,000 |

Signed-out people are counted by IP address, and all of them share one daily total as well.

| Status | `code` | Meaning |
|---|---|---|
| 429 | `RATE_LIMIT_EXCEEDED` | Too fast. `retryAfterSeconds` and `Retry-After` are set. |
| 429 | `FREE_TIER_QUOTA_EXCEEDED` | Free prompts used up. `resetMs` is always 5 hours, not the real wait. |
| 429 | `PLAN_QUOTA_EXCEEDED` | The same for a paid plan. |
| 429 | `AI_USAGE_LIMIT_EXCEEDED` | Questions and changes used up. |
| 429 | `ANONYMOUS_DAILY_LIMIT` | The shared daily total for signed-out use is gone. Signing in helps. |
| 503 | `QUOTA_SERVICE_UNAVAILABLE`, `RATE_LIMITER_UNAVAILABLE` | The server could not check. Not proof of a used-up allowance. |
| 503 | `AI_ALL_PROVIDERS_FAILED`, `AI_DEADLINE_EXCEEDED` | AI service busy. `Retry-After: 15`. |
| 422 | `AI_OUTPUT_TRUNCATED` | Too long to finish. |
| 422 | `IDEA_NEEDS_DETAIL` (backend branch also `IDEA_NOT_ALLOWED`, `IDEA_NEEDS_SUPPORT`, `AI_CONTENT_BLOCKED`) | The text was refused, no fault of the service. |
| 400 | none, only `{ error }` | Input was wrong or too long. |

## 2. The stream

`Content-Type: text/event-stream; charset=utf-8`. Events have no name and no id, only `data:` lines, separated by an empty line (LF). Written at `api/ai/synthesize.ts:216`, `:250-262`.

Recorded (shortened, no personal data):

```
data: {"token":"#"}

data: {"token":" Plant"}

data: {"token":"Water"}

data: {"done":true,"modelTarget":"...","latencyMs":6209,"profileId":"coding_agent","validation":"warning","flaggedTerms":["any","// TODO"],"missingSections":[],"promptText":"# PlantWater ..."}

data: [DONE]

```

First byte after 1.6 s, finished after 6.5 s, 3,095 token events, 12,581 characters.

Rules that follow from the code:

1. The finished text is `promptText` in the event with `done: true`. It replaces everything that was streamed: the server cleans the text (`synthesize.ts:225`), and `agent/backend` may have repaired it.
2. `[DONE]` alone is not a success. A failure after the first byte is `data: {"error","message","code"?,"retryAfterSeconds"?,"requestId"?}` followed by `[DONE]` (`api/_lib/aiHttp.ts:211-221`).
3. `truncated: true` in the last event means the end is missing.
4. No event with `done: true` means the connection broke. The text is kept and marked as incomplete.
5. `agent/backend` can send `{"phase":"checking"}` and then nothing for about 20 seconds. That is not a stall.
6. `agent/backend` can refuse after text was shown (`IDEA_NOT_ALLOWED`, `IDEA_NEEDS_SUPPORT`). The shown text has to be removed.
7. `validation: "warning"` is not shown to people. In the recording it was caused by the prompt's own rule list ("no `any`, no `// TODO`").

## 3. Modes

The website and the Android app offer six (`bedrock-mobile/src/features/generator/flow.ts:79-86`; server names in `api/_lib/useCaseProfiles.ts:740-752`):

| Id | Label | Line under it |
|---|---|---|
| `coding_agent` | Coding Agent | Platform, stack and constraints |
| `image_generation` | Image Generation | Subject, style and composition |
| `video_generation` | Video Generation | Timing, motion and camera |
| `freelancer_brief` | Freelancer | Scope, budget and acceptance |
| `hackathon_pitch` | Hackathon | Problem, audience and demo |
| `no_code` | No-Code | Builder, data and permissions |

The server also knows `writing`, but the app does not offer it, so the extension does not either.

## 4. Sign-in

- The website signs people in with Clerk. The server checks a Clerk session token in `Authorization: Bearer` (`api/_lib/auth.ts`).
- Website tokens carry `azp`, the site they were made for. The server accepts tokens without `azp`, its own origins and the desktop app's local address (`auth.ts:95-115`). A token made for `chrome-extension://...` would be refused.
- **Questions, writing and changes work without signing in.** A wrong or expired token does not give 401 there: the caller is simply treated as signed out. So the extension checks the expiry itself before sending.
- The desktop app gets a one-time ticket from `POST /api/user/profile?action=desktop-ticket` (`api/_lib/desktopTicket.ts`).
- `/extension/connect` does not exist. The address answers with the website's start page, because all unknown paths do (`vercel.json`).
- Vercel's plan allows 12 server functions and all 12 are used, so new server actions have to be `?action=` on an existing file.

Recommended: the website handoff. Reasons in [ADR-001](ADR-001-sign-in.md).

## 5. Differences from the brief

1. **Number of questions.** The brief says three or four. The server sends 0 to 4, and three kinds of question instead of one. The extension shows what comes.
2. **"Not sure, choose for me"** is usually already in the server's list. It is added only when it is missing.
3. **An idea can be refused** (`needs_detail`, and refusals on the backend branch). The brief has no screen for that. The extension shows the reason, the server's examples and **Continue anyway** when that is allowed.
4. **Speed limits** are per 60 seconds, not per 15 minutes.
5. **"You've used today's free prompts."** is not true: the allowance comes back over five hours. The text says that instead.
6. **Signed-out use works today**, so the first screen is Home and signing in is only asked for when the server asks. If Atharva closes signed-out use (OPEN-0081 in the bridge file), the extension needs the new sign-in from EXT-REQ-01 first.
7. **"Build, test and connect prompts with your Bedrock account."** The extension neither tests nor connects prompts. It uses the second sentence from the brief: **Write full build prompts with your Bedrock account.**
8. **Colours and font.** The app's real values are used (section 6). The accent is `#7CDBCB`, not `#78d9ca`. The mono font is Fira Code, not JetBrains Mono.
9. **401 and one retry** does not apply to AI requests, because they never answer 401 today. The app never repeats an AI request on its own, because each one may cost a unit. The extension does the same. Reading requests are repeated once.
10. **Support** has no page. The website links to the support mail address.
11. **"Open in"** has five entries in the app, with Grok.
12. **Shared handoff file.** It is in `Desktop\agent-sync\HANDOFF.md`, not in the repo.

## 6. What can be reused

The website's files can be copied when they do not import anything. The same way as the Android app does it: a script reads the file from a fixed commit, writes it with a header, and a test fails when the copy and the source differ.

| Source | Used for | How |
|---|---|---|
| `src/lib/exportGenerators.ts` | The 15 export formats, names and file names | Copied unchanged from `2941f7d` |
| `src/lib/inputGate.ts` | "hii" and "test" are answered without a request | Copied unchanged from `2941f7d` |
| `bedrock-mobile/src/lib/markdown.ts` | Reads the prompt into blocks. No HTML involved | Copied. The mobile folder has no commits yet, so the header names the date and a hash of the content |
| `bedrock-mobile/src/ui/theme.ts` | Colours and text sizes | Values copied into `src/styles/tokens.css` |
| `bedrock-mobile/src/app/index.tsx`, `src/ui/*.tsx` | Words, order and sizes on screen | Read as the model. React Native code cannot be reused |

Both repositories belong to Bedrock, and the website is MIT licensed, so bundling is allowed. The licence file in the mobile folder is still the one from the Expo template, also MIT.

Colours: background `#000000`, surfaces `#0B0F10`, `#13191A`, `#1D2526`, accent `#7CDBCB` (light `#B2EBDF`, mid `#4FB0A1`), text on accent `#04211C`, text `#F4F7F7`, muted `#9DA8A8`, faint `#7F8A8A`, line `rgba(255,255,255,0.09)`, warning `#F4C76B`, error `#FF9191`, code `#B5C9FA`.

Logo: only pictures exist (`public/logo.png`, 512 by 512, transparent). `public/favicon.svg` is not the Bedrock logo, it is the default picture of the build tool.

## 7. Browsers and stores

| Question | Answer | Source |
|---|---|---|
| Can a click on our button in the page open the side panel? | Chrome and Edge: yes, from version 116, if it is the first thing the listener does | developer.chrome.com/docs/extensions/reference/api/sidePanel |
| And in Firefox? | No. A click passed on by message does not count as a click. So the drawer is used | MDN, "User actions" |
| Can a content script read `storage.session`? | No, by default, in Chrome and Firefox | Chrome `storage` docs, MDN `storage.session` |
| How long does the background live? | 30 seconds without work, 5 minutes for one task | Chrome service worker lifecycle |
| Firefox data consent | Built in from desktop 140 and Android 142, needed for every new extension | extensionworkshop.com, "Firefox built-in consent" |
| Hosts in Firefox | Asked at install from version 127. New hosts in an update are not shown to the user | MDN `host_permissions` |
| WXT | Builds Firefox and Safari as Manifest V2 unless told otherwise. We force V3 | wxt.dev, "Target different browsers" |
| Automated tests | Playwright loads extensions only in its own Chromium. Chrome and Edge no longer accept the switch for it | playwright.dev, "Chrome extensions" |
| Clerk inside a side panel | No Google or GitHub sign-in | clerk.com/docs, Chrome extension feature support |
| Length limits | Name 75, short description 132 (Chrome), Edge description 250 to 10,000 | Chrome and Edge store docs |

The five sites in the brief are right: `chatgpt.com`, `claude.ai`, `lovable.dev`, `bolt.new`, `v0.app`. `v0.dev` and `www.v0.app` forward to `v0.app`.

## 8. Not verified

- Whether a request from an extension page to `bedrockxai.com` works. The server sends no CORS headers. With host permission the browser does not need them. This is tested in Phase 1.
- Whether Vivaldi, Opera and Arc support the side panel. Not installed on this machine. The code asks the browser and does not look at names.
- Whether Clerk allows the server to create a session for the extension on the production plan. That is for the backend to find out in EXT-REQ-01.
- Safari: nothing can be tested on this machine.
