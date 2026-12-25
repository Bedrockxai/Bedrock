# Requests to the backend and the website

The extension never edits server or website files. This file says what it needs from them. Nothing here blocks signed-out use, which works with the server as it is today.

## EXT-REQ-01: Connect page and one-time code

**Needed for:** signing in, saved prompts from the account, the personal allowance.

**Blocking:** signing in only. If signed-out use is closed (OPEN-0081), this has to be live before that.

**Contract:**

Website page `/extension/connect?state=<43 characters>&challenge=<43 characters>` (both base64url).

1. Not signed in: the normal sign-in, then back to this address **with a full page load**, `state` and `challenge` unchanged.
2. Signed in: **Connect the Bedrock extension to this account?**, the mail address of the account, **Connect** and **Cancel**. No automatic connect, even when the person is already signed in.
3. **Connect:** ask the server for a code, then `window.postMessage({ type: 'bedrock-extension/connect', version: 1, code, state }, window.location.origin)`.
4. The extension answers on the same window: `{ type: 'bedrock-extension/connected', version: 1, ok: true }` or `ok: false`. Show **Connected. You can close this tab.** or an error. No answer after 5 seconds: **The Bedrock extension did not answer. Open it and try again.**
5. **Cancel:** `{ type: 'bedrock-extension/cancelled', version: 1, state }` the same way.

Server, all on `api/user/profile.ts` because no new function fits the plan:

| Request | Who | Body | Answer 200 |
|---|---|---|---|
| `POST ?action=extension-code` | signed in on the website | `{ challenge }` | `{ code, expiresInSeconds: 120 }` |
| `POST ?action=extension-exchange` | nobody signed in | `{ code, verifier, browser }` | `{ accessToken, expiresInSeconds, refreshToken, account: { email, plan } }` |
| `POST ?action=extension-refresh` | nobody signed in | `{ refreshToken }` | the same as exchange |
| `POST ?action=extension-disconnect` | nobody signed in | `{ refreshToken }` | `{ ok: true }`, also for an unknown token |

- `browser` is one of `chrome`, `edge`, `firefox`, `safari`. It is only for the list in EXT-REQ-03.
- `plan` is the name that the website shows, for example `Free`. The extension writes `Plan: Free` and knows no plans itself.
- `code` has 16 to 512 characters out of letters, digits and `_ - . ~`. `accessToken` has at most 8,192 characters, `refreshToken` at most 1,024. `expiresInSeconds` is at most 86,400.

Errors: `{ error, code }` with status 400 and `EXTENSION_CODE_INVALID` (unknown, used, too old, wrong verifier: always the same answer), 401 and `EXTENSION_SESSION_ENDED` (refresh token unknown, used twice, or switched off).

**Something to try it with:** `extension/tests/e2e/account.ts` on the branch `agent/extension` is a small working version of the page and the four actions. The browser tests of the extension run against it (`tests/e2e/chromium/account.spec.ts`), so they can also be run against the real thing later.

**Security:**

- The code is single use, tied to the challenge, at most 120 seconds, stored only as a hash. `challenge` is `base64url(sha256(verifier))`.
- The refresh token is random, stored only as a hash, and changes with every use. If an old one is used again, end that connection. Allow the previous one for about 30 seconds, because an answer can get lost on the way.
- `extension-disconnect` ends the whole connection with every token of it, also when it gets the previous one.
- A connection that nobody has used for a long time should end by itself. 90 days would be a good start.
- The access token lives about 10 minutes and is accepted only by: questions, synthesize, refine, prompts, reading the profile and the usage. Never by billing, account deletion, profile changes or tickets.
- How the access token is made is the backend's choice. If it is a Clerk session token, `azp` must be one the server accepts (see EXT-REQ-02).
- Rate limits as in EXT-REQ-05. No code or token in logs.

**Fallback until then:** signing in is switched off in the package (`WXT_SIGN_IN`). Everything else works signed out.

**Tests I expect:** a code works once; not after 120 seconds; not with another verifier; a refresh token works once and its reuse ends the connection; an access token is refused by billing and account deletion; the page refuses a missing or malformed `state` or `challenge`; the page never sends the code to another origin.

**Status:** open

## EXT-REQ-02: Accept extension tokens without looking at the origin

**Needed for:** requests with a token from the extension.

**Blocking:** no, part of EXT-REQ-01.

**Contract:** the server decides by the token alone. No `Access-Control-Allow-Origin` is needed: extension pages with permission for the site may read answers without it. Please do **not** add `*` or a list of extension addresses: Firefox gives every install a different one.

**Security:** requests are sent without cookies (`credentials: 'omit'`), so there is no way to act for somebody who is signed in on the website.

**Fallback until then:** signed out.

**Tests I expect:** a request with a valid extension token and the header `Origin: moz-extension://<anything>` is accepted. The same request with a website cookie and no token is treated as signed out.

**Status:** open

## EXT-REQ-03: See and remove connected extensions

**Needed for:** the sentence in the privacy text that a connection can be switched off on the website.

**Blocking:** no, but it should go live together with EXT-REQ-01.

**Contract:** `GET /api/user/profile?action=extension-connections` returns `{ items: [{ id, browser, createdAt, lastUsedAt }] }`. `DELETE ?action=extension-connections&id=` ends one. Both need the website sign-in, not an extension token. A list with **Remove** in the website's settings.

**Security:** only the owner's connections. `browser` is one word (`chrome`, `edge`, `firefox`, `safari`) that the extension sends in the exchange, not the whole browser identification.

**Fallback until then:** signing out in the extension ends the connection.

**Tests I expect:** one account never sees or ends a connection of another.

**Status:** open

## EXT-REQ-04: Say when the allowance comes back

**Needed for:** a true text when the free prompts are used up.

**Blocking:** no.

**Contract:** in the 429 answers `FREE_TIER_QUOTA_EXCEEDED`, `PLAN_QUOTA_EXCEEDED` and `AI_USAGE_LIMIT_EXCEEDED`, add `nextReleaseAt` (ISO time), the same value as `GET ?action=usage` already has (`api/_lib/usage.ts:96`). Today `resetMs` is always five hours, even when the next prompt is free in two minutes.

**Security:** nothing new, the caller only sees their own allowance.

**Fallback until then:** the text says that prompts come back over five hours, without a time.

**Tests I expect:** the time is that of the oldest counted request plus five hours.

**Status:** open

## EXT-REQ-05: Limits for the new actions

**Needed for:** EXT-REQ-01.

**Blocking:** part of EXT-REQ-01.

**Contract:** `extension-code` 10 per minute and account, like the desktop ticket (`rateLimiter.ts`, `desktopTicket`). `extension-exchange`, `extension-refresh` and `extension-disconnect` 30 per minute and IP address, counted before the database is asked. The same 429 answer as everywhere else.

**Security:** a code has 32 random bytes, so guessing is hopeless anyway. The limit protects the database.

**Fallback until then:** none needed.

**Tests I expect:** the eleventh `extension-code` in a minute gets 429.

**Status:** open

## EXT-REQ-06: Count requests from the extension separately

**Needed for:** knowing whether the extension is used and whether it fails more often than the website. The brief also asks for a switch **Share anonymous usage** in the settings. There is no server address that takes such events, and a switch without an effect would be a lie, so version 1.0 has none. Counting the requests on the server answers the most important questions without following anybody.

**Blocking:** no.

**Contract:** every request carries `X-Bedrock-Client: extension/<version>`. Please write it to the request log (`logAiRequest`) when it matches `^extension/\d+\.\d+\.\d+$`, and ignore anything else.

**Security:** the header can be faked. Never use it to decide what somebody may do.

**Fallback until then:** the server ignores the header.

**Tests I expect:** a header with other content is not logged.

**Status:** open

## EXT-REQ-07: A section about the extension on the privacy page

**Needed for:** the stores. All of them ask for the address of a privacy policy that covers the extension, and the Chrome Web Store wants a sentence about "Limited Use" on a page of the website.

**Blocking:** publishing in the stores. Nothing in the extension.

**Contract:** a new section on `/privacy` with the heading "The Bedrock browser extension" and an `id` of `extension`, so that a link can lead straight to it. The text can be taken from [PRIVACY.md](PRIVACY.md), which is checked against the code. This sentence has to be in it word for word:

> The use of information received from Google APIs will adhere to the Chrome Web Store User Data Policy, including the Limited Use requirements.

While somebody is on that page: it names Hugging Face as an AI provider. The server code uses Groq, Google Gemini and OpenRouter only (`api/_lib/loadBalancer.ts`).

**Security:** none.

**Fallback until then:** the link **Privacy** in the extension's settings opens `/privacy` as it is.

**Tests I expect:** the page has an element with the id `extension`.

**Status:** open
