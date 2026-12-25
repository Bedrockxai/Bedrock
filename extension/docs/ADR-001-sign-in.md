# ADR-001: How people sign in

Date: 2026-12-25. Status: built in the extension and tested against a stand-in. The server half is requested in [EXT-REQ-01](BACKEND_REQUESTS.md).

## Decision

Option A, the website handoff. The person signs in on `bedrockxai.com` the way they always do, presses **Connect**, and the website gives the extension a one-time code. The extension swaps the code for its own token.

Signing in is optional as long as the server accepts signed-out requests. The first screen is Home, not a sign-in screen.

## Options

| | A. Website handoff | B. Clerk inside the extension | C. Mail code in the panel |
|---|---|---|---|
| Google and GitHub | Yes | Not in a side panel (Clerk's own list says so) | No |
| Extra permission | None | `cookies` for the shared session | None |
| Works the same in Chrome, Edge, Firefox, Safari | Yes | No. Clerk needs a fixed address for the extension, and Firefox makes a new one for each install | Yes |
| Size of the panel | Small | Clerk's code comes on top | Small |
| Password or code typed into the extension | Never | Possible | Yes |
| Server work | Four small actions and one page | Settings in Clerk | New mail code flow |

A is the only one that keeps every way to sign in, works in all browsers and never shows a password field inside an extension. It costs the most server work. That is the price.

## How it works

1. The panel asks the background to start.
2. The background makes `state` (32 random bytes) and a verifier (32 random bytes). Both stay in `storage.session` for 5 minutes. The challenge is the SHA-256 of the verifier.
3. It opens `https://bedrockxai.com/extension/connect?state=...&challenge=...`. Neither value is a secret on its own.
4. The website signs the person in if needed and asks **Connect the Bedrock extension to this account?**
5. On **Connect** the website asks its server for a one-time code that is tied to the challenge and dies after 120 seconds.
6. The page hands `code` and `state` to a small script of the extension. The browser runs the script only on that address and only while a sign-in is waiting. Afterwards it is taken away, at the latest when the browser closes. The script checks that the message comes from the page itself, not from a frame or another window, and its shape.
7. The background compares `state`, deletes it, and sends code and verifier to the server. The server answers with the tokens.
8. The tab says **Connected. You can close this tab.** Every open panel hears about it and goes on: questions that were refused are asked again, but writing only starts when the person presses the button.

Pressing the button again within 5 minutes brings the page that is already open to the front. **Cancel** on the page ends the waiting.

What this stops:

- Another website opens the connect page with its own challenge. It cannot read the code, because the code is only posted inside the Bedrock page. The extension refuses it, because `state` is unknown.
- Somebody tries to sign a person's extension in to a foreign account. Refused for the same reason.
- Somebody steals the code. Useless without the verifier, which never leaves the extension until the exchange.

## Tokens

- **Access token:** about 10 minutes, kept in `storage.session`. It is gone when the browser closes.
- **Refresh token:** kept in `storage.local`, so people do not have to sign in every morning. It works only for this extension, changes with every use, and can be switched off on the website and by signing out.

**`storage.local` is not encrypted.** Somebody with access to the computer account can read it from disk, the same as the browser's own cookies. That is why the refresh token must be limited to what the extension needs: questions, writing, changes, saved prompts, and reading the profile. Never payments, never deleting the account.

Who can read them (tried out in Chromium 161 and Firefox 162, `tests/e2e/*/account.spec.ts`):

| | A web page | Our own script in a page | The panel and the background |
|---|---|---|---|
| Access token | No | No | Yes |
| Refresh token, Chrome and Edge | No | No, the extension closes `storage.local` to it | Yes |
| Refresh token, Firefox | No | **It could.** Firefox has no switch for that yet | Yes |

Our script never reads the storage, and it gets an error when it asks the background for a token. In Firefox somebody would have to break out of the page into the browser's own process for web pages first. The extension already calls the switch, so it works as soon as Firefox has it.

- A token is renewed when it has less than 20 seconds left. Requests at the same time share one renewal.
- When the server refuses a token, it is renewed once. Questions and lists are then asked again. Writing and changing are not: they may have used up part of the allowance, so the person presses **Try again**.
- Without a network the person stays signed in. Only when the server says that the connection has ended is it forgotten, and the idea and the answers stay.
- A token is never logged and never put in a web address.
- Signing out deletes both tokens, tells the server, and asks whether to delete the prompts on this device.

## Until the server is ready

The website page and the server actions do not exist yet. The extension is built and tested against a local stand-in with the same contract (`tests/e2e/account.ts`, about 150 lines, the page included).

Signing in is a switch at build time: `WXT_SIGN_IN=on`. It is **off** in the store packages until the server half is live, and then the script for the connect page is not in the package either. The extension works signed out, shows no sign-in button that leads nowhere, and offers **Open Bedrock on the web** when the server asks for an account.

## What would change this decision

- Clerk starts to support Google and GitHub in side panels and extension addresses that change. Then B needs less server work.
- Atharva decides to close signed-out use (OPEN-0081). Then EXT-REQ-01 has to be live first, otherwise the extension stops working for everybody.
