# Extension handoff

## State

Phases 0 to 5 are done. The Bedrock button stands next to the text box of the five sites and opens the panel with the person's line: the side panel in Chrome and Edge, a drawer in Firefox. On the live pages of Bolt and v0 the whole way from the line to the prompt in the box and back works in Chrome, Edge and Firefox. ChatGPT, Claude and Lovable do not open for an automatic browser, so a person has to try them once with the check build (`docs/TEST_MATRIX.md`). Signing in is built and tested against a stand-in, and it is switched off in the packages for the stores, because the website has no page for it yet (EXT-REQ-01). Finishing touches and measuring are next.

## Done

- Phase 0 (`697a38d`): `docs/DISCOVERY.md`, `docs/ADR-001-sign-in.md`, `docs/BACKEND_REQUESTS.md`
- Phase 1 (`2795c8b`): project, four builds, icons, permission test, bundle and size checks, browser tests in Chromium and Firefox
- Phase 2 (`5571a91`, `3340aef`): messages, stored values, opening the panel, reading, inserting, undo
- Phase 3 (`b8f5476`, `1dfc4b4`, `69079d9`, `a1a89a1`, `9743a02`, `35cec52`, `b19e6fd`): the flow, the server client, drafts and recent prompts, all screens, `docs/screens` with the app next to the extension. 532 unit tests, 75 browser tests
- Phase 4 (`9db04c7`, `e8b06d8`, `a1ad735`, `dc38b9f`, `093e6d3`): signing in, tokens, the account in the settings, the prompts in the account, tests with recorded answers of the real server, one real prompt. 623 unit tests, 89 browser tests
- Phase 5 (`3311dcc`, `2124208`, `38858bd`, `ccd1486`, `120d034`, `fbc30a9`, `a0d0dce`, `3c652d5`, `ef28501`, `efe7902`, and `1c65338` for Vite): the button on the five sites, the drawer for Firefox, small pastes, limits for the Markdown reader, the check build, the live check of Bolt and v0, the test matrix and the security review. 833 unit tests, 121 browser tests

## Open

1. ChatGPT, Claude and Lovable on their live pages. Atharva runs the check build once in their own browser (`docs/TEST_MATRIX.md`, "Trying a site yourself"). Then: put the drawings from the report into `tests/fixtures/sites`, fill in the matrix, and fix what the report shows. A site that does not work well gets `button: false` in `src/sites/hosts.ts`. The shortcut, the menu and the toolbar button stay.
2. **For the Security agent:** please review `docs/SECURITY_REVIEW.md`. Its last section names the five places to look at first.
3. The Android app's Markdown reader (`src/lib/markdown.ts`) has no limits. A prompt with thousands of the same sign, or a heading with thousands of spaces, stops it (`docs/SECURITY_REVIEW.md`, "What I changed"). For the Mobile agent. The extension has limits around its copy (`src/lib/reader.ts`).
4. Signing in with the real website. Blocked by EXT-REQ-01 (server and website). When it is live: build with `WXT_SIGN_IN=on`, run `tests/e2e/chromium/account.spec.ts` against it, change `signIn` in `wxt.config.ts`, the manifest test and `docs/PRIVACY.md`.
5. The new contract on the branch `agent/backend` (length of the prompt, quality, assumptions). Not live yet. The extension ignores the new fields. Preview deployments ask for a Vercel login, so nothing was tried there.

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
| Toolbar button starts the questions everywhere | Only on the five sites. On other pages it opens the panel with the text in the box | On an unknown page the largest box may be the wrong one. The shortcut and the menu line do start the questions |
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
| 2026-12-25 | A Markdown reader with limits | A prompt with 50,000 open brackets took 13 seconds, and some never ended. An AI that repeats itself writes such texts |

## Not verified

See `docs/DISCOVERY.md`, section 8. Settled since then: a request from an extension page reaches the live server without CORS headers, in Chromium and in Firefox (health check, 200).

- The shortcut and the right-click menu in Chromium. The test browser has neither, so the event is sent by hand there. In Firefox both are tested with real keys and a real menu.
- Whether the keyboard goes back into the side panel in Chromium when the panel is already open and the shortcut is pressed again. The test browser says yes for both parts at the same time.
- A screen reader. All screens pass axe, but nobody has listened to them yet (Phase 6).
- Signing in with the real website. The page does not exist yet.
- Signing in in Edge. It is the same code as in Chrome, and the package was only checked for the right name.
- Safari: nothing has run there.
- ChatGPT, Claude and Lovable, and an existing chat or project on all five sites (`docs/TEST_MATRIX.md`).
- Two windows of Firefox that save a draft in the same thousandth of a second, one of them from the drawer. Firefox does not share its locks with a page in a frame, so the older draft could win. It would be at most half a second old.
