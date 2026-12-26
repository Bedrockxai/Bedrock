# Extension handoff

## State

Everything in the plan is built. The packages for Chrome, Edge and Firefox are ready in `.output` (`node scripts/package.mjs` makes them again), with the source for Mozilla. Nothing is published, pushed or merged.

These points of the brief are not met yet:

1. Nobody has tried ChatGPT, Claude and Lovable on their live pages (phase 5).
2. Nobody has listened to the panel with a screen reader (phase 6). The steps are in `docs/TEST_MATRIX.md`, "Listening to it once".
3. The Safari package is built, but it was never compiled in Xcode. That happens in the workflow, which runs for the first time when the branch is on GitHub (phase 7).
4. Chrome, Edge and Firefox were tried by scripts that move the real browsers, not by a person's hand (phase 7).

What has to happen before the first upload is at the top of `docs/STORE_LISTING.md`.

Signing in is built and tested against a stand-in. It is switched off in the packages, because the website has no page for it yet (EXT-REQ-01).

### Speed and size

Measured on 2026-12-25 on Atharva's laptop with `node tests/e2e/measure.ts` and `measure.ts live`:

| What | Result | Budget |
|---|---|---|
| Script in the page, zipped | 20.5 KB | 25 KB |
| Its work while Bolt loads, until 5 seconds after the button is there | 17 ms, the middle of three loads (17.0, 22.2, 16.6) | 20 ms |
| The same on v0 | 15 ms, the middle of three loads (12.6, 15.0, 40.0) | 20 ms |
| Its work for each key the person types | 0.1 to 0.2 ms, no listener on keys | nothing |
| Panel, first load, zipped | 107.7 KB | 180 KB |
| Whole package, zipped | 380 KB | 2 MB |
| From the press to the panel, and to a box that can be used | 109 ms (the first time after the browser starts: 315 ms) | 300 and 600 ms |
| Longest piece of work while a prompt is written | 22 ms | 50 ms |
| Memory of the panel after 10 prompts | 92 MB, of which 6 MB are ours | 120 MB |

A single load can go over the 20 ms. When the page has changed right before our script looks at it, the browser does the page's own layout work inside of our look. In one such load on v0 that was 14 of 19 ms.

`node scripts/check-size.mjs` stops the build when a size is over its budget.

## Done

- Phase 0 (`f24918e`): `docs/DISCOVERY.md`, `docs/ADR-001-sign-in.md`, `docs/BACKEND_REQUESTS.md`
- Phase 1 (`4f80bd3`): project, four builds, icons, permission test, bundle and size checks, browser tests in Chromium and Firefox
- Phase 2 (`4b431d7`, `268d20b`): messages, stored values, opening the panel, reading, inserting, undo
- Phase 3 (`820a3f2`, `2dd5ea5`, `b827308`, `981334c`, `fa6184c`, `d86aa89`, `4224a76`): the flow, the server client, drafts and recent prompts, all screens, `docs/screens` with the app next to the extension. 532 unit tests, 75 browser tests
- Phase 4 (`1a9cc73`, `2ac2e92`, `adce996`, `3eb5ebe`, `21212aa`): signing in, tokens, the account in the settings, the prompts in the account, tests with recorded answers of the real server, one real prompt. 623 unit tests, 89 browser tests
- Phase 5 (`f42fb5b`, `e733e97`, `f51289e`, `70e251c`, `b3636de`, `8a68f09`, `ad7924f`, `f0c0754`, `b48a66e`, `3617bb1`, and `27344a8` for Vite): the button on the five sites, the drawer for Firefox, small pastes, limits for the Markdown reader, the check build, the live check of Bolt and v0, the test matrix and the security review. 833 unit tests, 121 browser tests
- Phase 6 (`0883cda`, `ddf0a98`, `62f3ecc`, `07bca9b`, `ae6161a`, `014645c`): a third of the work in the page while it loads, everything with the keyboard, contrast themes, text that starts on the right, long prompts drawn in small steps, measuring speed and memory, only the middle of the panel scrolls. `docs/REVIEWER_NOTES.md`. 912 unit tests, 157 browser tests
- Phase 7 (`406f92d`, `3771f7e`, `778fb3c`, `f65ec45` and the commit with this line): pictures and texts for the stores, licences in the packages, one command that makes the packages, the workflow, test names that do not get in the way of the website, `CHANGELOG.md`, a section in the README of the repository. 912 unit tests, 158 browser tests
- Security review (`9b462d1`, `f1e18df` and the commit with this line; OPEN-0217): Insert and Undo take the old text out first, so ProseMirror never takes a new line break for a press of Enter. On ordinary pages the shortcut only shows the text. More boxes for secrets are refused. No text that is asked about at once comes from a guessed box. The two test files of the Security agent are `security-attacks.*`, the wide test in both browsers is `never-sends.e2e.ts`. 955 unit tests, 172 browser tests

## Open

1. ChatGPT, Claude and Lovable on their live pages. Atharva runs the check build once in their own browser (`docs/TEST_MATRIX.md`, "Trying a site yourself"). Then: put the drawings from the report into `tests/fixtures/sites`, fill in the matrix, and fix what the report shows. A site that does not work well gets `button: false` in `src/sites/hosts.ts`. The shortcut, the menu and the toolbar button stay.
2. **For the Security agent:** please check the fixes of your points 1 to 3 (`docs/SECURITY_REVIEW.md`, "The review by the Security agent"). Your point 4 is open: a link in a prompt shows only its text, also when it leads to another host than the text says.
3. The Android app's Markdown reader (`src/lib/markdown.ts`) has no limits. A prompt with thousands of the same sign, or a heading with thousands of spaces, stops it (`docs/SECURITY_REVIEW.md`, "What I changed"). For the Mobile agent. The extension has limits around its copy (`src/lib/reader.ts`).
4. Signing in with the real website. Blocked by EXT-REQ-01 (server and website). When it is live: build with `WXT_SIGN_IN=on`, run `tests/e2e/chromium/account.e2e.ts` against it, change `signIn` in `wxt.config.ts`, the manifest test and `docs/PRIVACY.md`.
5. The first run of `.github/workflows/extension.yml`. It cannot run before the branch is on GitHub, and it is the first time that Safari's part is compiled. Look at the job `packages` first: it shows whether a build on Linux gives the same files.
6. Loads of Bolt and v0 in which our script takes more than 20 ms (see "Speed and size"). Next step: only if somebody notices it, look for a moment at which the browser has surely finished its layout.
7. The new contract on the branch `agent/backend` (length of the prompt, quality, assumptions). Not live yet. The extension ignores the new fields. Preview deployments ask for a Vercel login, so nothing was tried there.

## Differences from the brief

See `docs/DISCOVERY.md`, section 5. Since then:

| Brief | What is built | Why |
|---|---|---|
| Alt+B everywhere | Alt+B, but Alt+W in Firefox | In Firefox on Windows Alt+B opens the Bookmarks menu, also with Shift, and never reaches an extension. Tested |
| Typing command first, then a paste | The order depends on the editor. ProseMirror and Quill: typing first. Lexical, Slate, Draft and CKEditor: only a paste. Unknown ones: paste first | With the typing command Lexical shows the text but keeps the old one in its own copy, so the person would send the old line. An editor that does not know pastes ignores ours, so nothing breaks |
| Remove invisible characters | Removed, except U+200C and U+200D | Hindi, Persian and many emoji need them |
| A fixed list of message fields | Three more: `length` (real length of a text that is too long), `captureId`, `blocked` | The panel has to say how long a text is, must not take the same text twice, and must know when a page is off limits |
| `document.execCommand` result decides | The text is read back and compared | The command reports success even when the editor throws the text away |
| Headings with weight 500 | 600 | The app's theme uses the SemiBold cut, and the brief says the token file wins |
| Home with greeting and box | Three example ideas as well | The app shows them. They are the same ones on the same day. A press only fills the box |
| **Skip** always on the right | **Skip** until something is chosen, then **Next question**, **Review answers** or **Save answer** in its place | Where several answers can be chosen, there has to be a clear way on. Two buttons with the same meaning would confuse |
| Quota text "You've used today's free prompts." | "Your allowance is used up for now. It comes back over the next five hours." | The allowance is not counted by day |
| An error code for everything | One more, for a server that cannot be reached at all, and a screen of its own for ideas the server refuses | The server really answers in these ways, and the app shows them the same way |
| **Continue** and **Start over** after closing in the middle | **Keep this** as well | The part that arrived may be enough, and writing again uses up the allowance |
| **Not sure** about an idea that changed | **Ask new questions?** with **Replace answers** and **Keep my answers** | Answers must not be lost without asking. Both ways use the new wording |
| Toolbar button starts the questions everywhere | Only on the five sites. On other pages it opens the panel with the text in the box | On an unknown page the largest box may be the wrong one. The shortcut did start the questions until the security review, and does the same as the button now. Only the menu line still asks right away, because there the person points at the box |
| **Share anonymous usage** | Not built | No server address takes such events. EXT-REQ-06 asks the server to count requests from the extension instead |
| **Keep drafts** off keeps the old ones | It asks, and then deletes them | Otherwise the switch would promise something that is not true |
| Questions may take 30 seconds | 60 seconds | The server waits 20 seconds for one AI provider before it asks the next, and works for up to 50. The one real run took 22 seconds. Giving up earlier would use up the allowance twice |
| After a refused token: renew once and repeat once | Renewed always, repeated only for questions and lists | A writing request must not run twice by itself. The person presses **Try again** |
| `panel/getToken` with `forceRefresh`, and `bg/authChanged` | `refused`, the token that did not work. No message for a change | Two requests that fail together must not renew twice. Every page sees the change in the storage, the same way as the settings |
| A development or preview server for the real prompt | The live server, two requests | Previews are behind a login that is not mine to get around |
| Focus moves to the panel | In Firefox the person presses Shift+F6 | Firefox leaves the keyboard in the page and gives extensions no way to change that. The settings say it. Chromium moves the focus by itself. The drawer gets the keyboard in every browser |
| One adapter file for each site | One file for all chats (`src/sites/chat.ts`), and a short list of names that only one site uses (`registry.ts`) | Two general rules find the box on both sites that could be seen: by its role, and by its structure. They use no class name and no word, so a new look or another language changes nothing. For the three sites nobody has seen, own names would be guesses |
| The button is a child of the site's own elements | It stands on `<html>` and is moved next to the box | Elements inside a site's own part belong to its framework, which removes or breaks what it does not know |
| Five kinds of places (`before`, `after`, …) | Two: in the row of the site's own buttons, or next to the card | The place is measured on the page, point by point. A name for it says nothing about whether there is room |
| No room: at the top right corner outside of the box | At the card's side, then above its corner, then at its other side. When all are taken: no button | On v0 and Bolt the row has room at every width. The other places are for the sites nobody has seen |
| Typing command for ProseMirror | Also a paste, in pieces of at most 600 characters and 8 lines | In Firefox the typing command loses every line break in v0. A long paste becomes an attached file there, from about 1,500 characters or 25 lines |
| The drawer is the panel page in a frame | The same, but the background tells it where it is and keeps its draft | In Firefox a page of ours in a web page has only the rights of a script in that page: no windows, no tabs, no session storage |
| No answer from a panel after 1.5 seconds: take the next way | First the browser is asked whether the panel's page is there. If it is, it gets up to ten more seconds | On a busy computer the page needs three seconds and more. A small window next to a panel that is still loading would be a second panel |
| Firefox: declare `authenticationInfo` and `technicalAndInteraction` | Only `websiteContent` | The list must say what is sent. Signing in is switched off, and there are no usage events. `authenticationInfo` comes back with `WXT_SIGN_IN=on` |
| `use_dynamic_url` for the drawer | Left out. A key that works once protects it | Firefox does not know it. Safari's address changes anyway, and Chrome needs no drawer |

| 20 ms of work while a page loads | Met in the middle of three loads on Bolt and v0. Single loads took up to 40 ms (table above) | Both change their page for seconds while it loads, and each change can move the box. Sometimes the page's own layout work falls into our time |
| A ring around everything that has the focus | Text boxes show it with a coloured edge and the cursor. Code blocks, places that scroll and the handle of a sheet have the ring inside | Around a box that is as wide as the panel a ring would be cut off |
| Four jobs in the workflow | A fifth one, `packages` | It builds on the kind of machine that Mozilla's reviewers use and compares the result with a second build from the source zip |
| "You need a free Bedrock account." in the store text | Left out | It works without one, and this version has no sign-in |
| Safari needs a Mac and Xcode | Only for trying it out | Apple has a page now that packs an extension from a zip |
| `npm run test:e2e` with one worker | Two | They fit on this computer and take half the time |

The differences that can be seen are in `docs/screens/README.md`, with pictures.

## Decisions

| Date | What | Why |
|---|---|---|
| 2026-12-25 | Sign-in through the website (ADR-001) | The only way that keeps Google and GitHub, needs no extra permission and works in every browser |
| 2026-12-25 | Sign-in is off in the store packages until EXT-REQ-01 is live | A button that leads to a page that does not exist is worse than no button. Signed-out use works today |
| 2026-12-25 | Playwright 1.66.1 instead of the repo's 1.62.1 | Its Chromium is already on this machine, and the extension has its own lockfile |
| 2026-12-25 | Firefox tests use Firefox's own test protocol (`tests/e2e/firefox.ts`) | Playwright cannot load extensions in Firefox |
| 2026-12-25 | The logo is redrawn as a path from the website's PNG | The repo has no vector file. 98.8% overlap |
| 2026-12-25 | The app's real colours and Fira Code instead of the measured values in the brief | The brief says the real token file wins |
| 2026-12-25 | Browser tests stop when a build is older than the source | An old build passed and failed for the wrong reasons once |
| 2026-12-25 | There is one small window for each browser window, and opening it again brings it to the front | A second press opened a second window, and the text went to the wrong one. Found by the browser tests |
| 2026-12-25 | Tests in Firefox look into the real sidebar | Its test protocol can do it, and a stand-in page would not have shown that the keyboard stays in the page |
| 2026-12-25 | A warning makes a build fail | A style for narrow panels was left out with only a warning |
| 2026-12-25 | One-line boxes are read, but only copy is offered | A prompt has many lines, and an input drops line breaks without a word |
| 2026-12-25 | The script for the connect page is only there while a sign-in is waiting | Nothing of ours runs on bedrockxai.com the rest of the time |
| 2026-12-25 | Prompts from the extension are not saved to the account | The person has not asked for it. The list shows what is there from the website and the app |
| 2026-12-25 | After signing in, questions go on by themselves, writing does not | Writing uses up the allowance, and the person may have looked away meanwhile |
| 2026-12-25 | The shortcut takes the box the person is in, the button always its own | Bolt has a second box far down the page, and a person can be in it |
| 2026-12-25 | The button hides while something lies over the card, and looks for another place only when its own is taken for good | Otherwise it would jump whenever a menu opens |
| 2026-12-25 | After an update the new script goes into pages that are already open | Otherwise the button would be dead there until the page is loaded again |
| 2026-12-25 | What was put in is compared line by line, not only by its letters | v0 in Firefox made one paragraph of 203 lines, and the check said that all was well. Only a picture showed it |
| 2026-12-25 | Before a text goes in, the extension waits until the browser has reported the new selection, for up to a second | v0 in Firefox refused the prompt once, on a slow computer. Its editor did not know yet what was selected, so the first piece went behind the old line. The test page can do the same (`?late=250`) |
| 2026-12-25 | ChatGPT, Claude and Lovable are not opened by a script | They ask automatic browsers whether a person is there. Getting around that is not mine to do. A person tries them with the check build instead, without giving anybody a password |
| 2026-12-25 | The three sites keep their button until somebody has looked | The button measures the page and stays away where it would cover something. The release steps start with the check build |
| 2026-12-25 | Tests are called `.unit.ts` and `.e2e.ts` | The website's CI runs `vitest run api` and `vitest run tests/security` in the whole repository. With the usual names it would run ours too, and they need packages that the website does not have |
| 2026-12-25 | One line in an old commit was changed, so the commits from `f0c0754` on have new hashes | An invented value in a test looked like a real key to the website's secret scanner, which reads the whole history and would have blocked the merge. The branch had never left this computer. The old commits are kept here under `refs/backup/agent-extension-before-key`. Do not push that |
| 2026-12-25 | The licences of React, Zod, Lucide, WXT and Tailwind are in the packages (`public/licenses.txt`) | MIT and ISC ask for that, and the build throws the comments away. A test notices a new version |
| 2026-12-25 | The pictures for the stores show Bolt | It is one of the two sites that let an automatic browser in, and it can be used without an account, so nobody's data is in the picture |
| 2026-12-25 | The short text in the stores names the five sites | The brief has two texts, one for the package with the names and one for the listing without. Chrome and Edge show the one from the package, so there can only be one. They allow names of products when they help people. The text without names is ready in `docs/STORE_LISTING.md` |
| 2026-12-26 | The Firefox of the tests is told not to start with Windows (`tests/e2e/firefox.ts`) | Mozilla switches that on for new profiles, and every test run has a new one. After a restart the test copy opened by itself on Atharva's computer |
| 2026-12-26 | Before a text is typed into an editor, the old one is taken out in a step of its own. If it does not go, nothing is typed | ProseMirror compares old and new. When only a line break was new, it ran the page's Enter action and sent the message. Undo could do it too. Found by the Security agent |
| 2026-12-26 | A text that is asked about at once is never from a guessed box. The guess (last used, else the largest) is only for the toolbar button on ordinary pages, where the person sees the text first | The shortcut could send a half-written mail although the person was in no box. The same was possible with the menu line, and on the five sites when the main box is not found |
| 2026-12-26 | The labels next to a box count as its name when they are short | `<label>API key</label>` is as common as a name on the box itself |
| 2026-12-26 | The messages of the first 42 commits were written again without a co-author line, so they all have new hashes. New commits have none either | Atharva's decision. The files are the same in every commit. The old ones are kept here under `refs/backup/agent-extension-before-reword`. Do not push that |
| 2026-12-25 | A Markdown reader with limits | A prompt with 50,000 open brackets took 13 seconds, and some never ended. An AI that repeats itself writes such texts |

## Known limits

- In Firefox, an editor of the ProseMirror kind that knows line breaks can lose one empty line of a very short text, both with Insert and with Undo: `one`, empty line, `two` becomes two lines. All words are there and nothing is sent. Long prompts arrive exactly. It was the same before the security fixes.
- In Firefox, Shift+F6 goes to the first button of the sidebar and not into its box. From there it is Tab.

## Not verified

See `docs/DISCOVERY.md`, section 8. Settled since then: a request from an extension page reaches the live server without CORS headers, in Chromium and in Firefox (health check, 200).

- The shortcut and the right-click menu in Chromium. The test browser has neither, so the event is sent by hand there. In Firefox both are tested with real keys and a real menu.
- Whether the keyboard goes back into the side panel in Chromium when the panel is already open and the shortcut is pressed again. The test browser says yes for both parts at the same time.
- A screen reader. All screens pass axe, and the names, roles and announcements were read out of the browser. Nobody has listened to them. NVDA is not on this computer, and it would have spoken and taken the keyboard while Atharva was using it. One thing to listen for: when the writing starts, the title and the announcement say the same words.
- Contrast themes of Windows. They were tried with the browser's own imitation, not with the real setting.
- The workflow has never run. Its steps were run here one by one, except for the ones for macOS and Linux.
- That a build on Linux gives the same files. On Windows, Node 24.14.0 and 25.9.0 give the same, also from the source zip in an empty folder.
- Signing in with the real website. The page does not exist yet.
- Signing in in Edge. It is the same code as in Chrome, and the package was only checked for the right name.
- Safari: nothing has run there.
- ChatGPT, Claude and Lovable, and an existing chat or project on all five sites (`docs/TEST_MATRIX.md`).
- Two windows of Firefox that save a draft in the same thousandth of a second, one of them from the drawer. Firefox does not share its locks with a page in a frame, so the older draft could win. It would be at most half a second old.
