# Security review

By the Extension agent, on its own code, 2026-12-25, at the end of Phase 5. Nobody else has looked at it yet. The last section says what a second person should check.

"Test" means that a test repeats the attack on every run. The files are in `tests/`.

## What an attacker could want

1. The person's sign-in.
2. Their ideas, answers and prompts, or what else they do in the browser.
3. To spend their allowance, or to send a message in their name.
4. To run code in the panel, which can do more than a web page.

The most likely attackers are a script in a page we work on, another website, and text: an idea or a finished prompt with something nasty in it.

## What I tried

| Attack | What happened | Test |
|---|---|---|
| Our script in a page asks the background for a token | Refused. Only pages of the extension may ask, and the browser says who is asking, not the message | `account.spec.ts` in both browsers, `receive.test.ts` |
| The same script reads the stored tokens | Chrome and Edge: closed to it. **Firefox: the long-lived token can be read there**, see below | `account.spec.ts` |
| A page presses our button with a script: clicks, mouse events, keys | Nothing opens. Only events that the browser marks as made by a person count | `button-use.spec.ts` |
| A page looks into the button or the drawer | It sees one empty element. No text, no address, no frame in its list of frames | `button-use.spec.ts`, `firefox/button.spec.ts` |
| A page puts our drawer into a frame of its own, without a key, with a made-up key, with an old one | An empty page that does nothing. A key fits one tab and works once | `firefox/button.spec.ts`, `hosts-open.test.ts` |
| A page finds out the drawer's address from the list of loaded files. In Firefox this address is different for every person, so it would be a mark to recognise them by | Not in the list, not in a message, not in the page | `firefox/button.spec.ts` |
| A website sends a false message on the connect page, or a code that belongs to somebody else | Refused: wrong origin, wrong window, wrong shape or unknown `state` | `connect.test.ts`, `account.spec.ts` |
| Look-alike addresses: `chatgpt.com.example.org`, `notchatgpt.com`, `http://`, another port | Treated as any other page: no button, no script | `hosts.test.ts`, `chat.test.ts` |
| A prompt with `<script>`, `onerror`, an SVG with a script, a frame, `javascript:` and `data:` links, a picture from another server | Shown as text. Nothing runs and nothing is loaded, in the panel and in the page it is put into | `security.spec.ts`, `markdown.test.tsx` |
| A prompt that keeps the panel busy: the same sign or line thousands of times | **It did stop the panel.** Fixed, see below | `markdown.test.tsx` |
| Something in the extension talks to another server | One host in a whole run, from the first press to the changed prompt, recorded outside of the browser | `security.spec.ts` |
| The page's address or title leaves the browser | No. The server is not even told on which site the person is | `security.spec.ts`, `flows.spec.ts` |
| The text of the box is read before the person asks for it | No. While a person types nothing is sent, stored or worked out. The script only looks whether the box is empty | `button-use.spec.ts` |
| Putting a prompt in sends the message | 0 sent forms, 0 Enter keys, 0 messages, in four kinds of editors and on the live pages of Bolt and v0 | `insert.spec.ts`, `docs/TEST_MATRIX.md` |
| A password, a card number or a one-time code is read | Refused, also when the person has clicked into it | `fields.test.ts` |
| Another box is filled than the one that was read | The box has a random number that only its own page knows. Another page, a new page in the same tab or a changed text: the person is asked, or offered to copy | `runtime.test.ts`, `flows.spec.ts` |
| Code from outside gets into the panel | The browser's rules for our pages allow only files of the package. No `eval`, no key, no source map and no other address in the built files | `manifest.test.ts`, `scripts/check-bundle.mjs` |
| A new permission comes in unnoticed | A test compares the four packages with a saved list | `manifest.test.ts` |
| A package from npm with a known hole | None in what is shipped. Two in the tools, see below | `npm audit` |

## What I changed

1. **A prompt could stop the panel.** 50,000 open brackets took 13 seconds, as many stars made it fail, and a heading with 12,000 spaces did not end at all. Because the draft is kept, the panel would have stopped again after opening it again. An AI that repeats itself can write such a text without any attacker. Now there are limits around the reader (`src/lib/reader.ts`), and the same texts take a few milliseconds. The reader itself is a copy of the app's file, and the app has no such limits yet. That is reported in the handoff.
2. **The drawer's own page got the whole browser interface wrong in Firefox.** It has fewer rights there than our other pages. It now gets its place and its draft from the background, and only after its key was accepted.
3. **Vite 8.3.5 had a critical hole** (GHSA-p4f5-76q4-ffq7, only for development servers that are open to the network, which ours is not). Updated to 8.3.8.
4. **The package for Firefox declared more data than is sent**: sign-in data, although signing in is off, and usage data, which the extension never collects. Now it declares only the text of the chosen box. Sign-in data comes back into the list together with the sign-in itself.

## What is left

- **The long-lived token in Firefox.** Firefox has no switch that closes `storage.local` to our script in a page. A web page still cannot read it. Somebody would first have to break out of the page into the browser's process for that page. Signing in is off in the packages today, so there is no token yet. The extension already uses the switch and is safe as soon as Firefox has it. If that is not enough, the way out is to keep the token only until the browser closes, in Firefox.
- **`storage.local` is not encrypted.** Somebody who can read the person's files can read drafts and that token, as with the browser's cookies.
- **Firefox tells our server an address that is different for every installation** (`Origin: moz-extension://…`). The browser adds it to each request, and an extension cannot leave it out. No website gets it, only `bedrockxai.com`. The server's code reads this header only to check sign-ins by cookie, which the extension does not use. It is in `docs/PRIVACY.md`.
- **A site can see that Bedrock is there**, because an element with our name stands in the page. It learns nothing else.
- **A site can cover our button or our drawer**, as it can cover anything in its page. A tricked press could put a prompt into the site's own box. It cannot send anything, and the drawer shows no account, no list of prompts and no settings.
- **A text that orders the AI around.** The extension sends the idea as plain input and adds no instructions of its own. The rest is the server's work, and so are all limits.
- **`domutils` has known holes and no fix yet.** WXT uses it to read our own HTML files while building. Nothing from outside gets there, and it is in no package.
- **ChatGPT, Claude and Lovable** were not tried live. They ask automatic browsers whether a person is there, and getting around that is not mine to do. The check build does it in a person's own browser (`docs/TEST_MATRIX.md`).
- **Safari:** nothing has run there.

## For a second person

Please look at these five first. They are the places where one mistake would matter most.

1. `src/messaging/receive.ts`: who may ask for what. Is the browser's information about the sender enough in all three browsers?
2. `src/auth/` and `docs/ADR-001-sign-in.md`, together with the server half when it exists (EXT-REQ-01).
3. `src/hosts/drawer.ts` and `src/content/drawer.ts`: the key of the drawer.
4. `src/sites/insert.ts`: is there an editor in which a paste or the typing command could send a message?
5. `src/components/Inline.tsx`: the only place where text from an AI becomes a link.
