# Extension handoff

## State

Phases 0 to 4 are done. The whole way from one rough idea to the finished prompt in the page works, in Chromium and in Firefox, with the mouse or with the keyboard alone. The package for Chrome has written one real prompt with the live server. Signing in is built and tested against a stand-in, and it is switched off in the packages for the stores, because the website has no page for it yet (EXT-REQ-01). The button inside the five sites is next.

## Done

- Phase 0 (`697a38d`): `docs/DISCOVERY.md`, `docs/ADR-001-sign-in.md`, `docs/BACKEND_REQUESTS.md`
- Phase 1 (`2795c8b`): project, four builds, icons, permission test, bundle and size checks, browser tests in Chromium and Firefox
- Phase 2 (`5571a91`, `3340aef`): messages, stored values, opening the panel, reading, inserting, undo
- Phase 3 (`b8f5476`, `1dfc4b4`, `69079d9`, `a1a89a1`, `9743a02`, `35cec52`, `b19e6fd`): the flow, the server client, drafts and recent prompts, all screens, `docs/screens` with the app next to the extension. 532 unit tests, 75 browser tests
- Phase 4 (`9db04c7`, `e8b06d8`, `a1ad735`, `dc38b9f`, `093e6d3`): signing in, tokens, the account in the settings, the prompts in the account, tests with recorded answers of the real server, one real prompt. 623 unit tests, 89 browser tests

## Open

1. Phase 5: site adapters. `src/sites/registry.ts` has the place for them, and `SITES` in `src/sites/hosts.ts` the list. Needs Atharva for the sites that want an account.
2. Signing in with the real website. Blocked by EXT-REQ-01 (server and website). When it is live: build with `WXT_SIGN_IN=on`, run `tests/e2e/chromium/account.spec.ts` against it, change `signIn` in `wxt.config.ts`, the manifest test and `docs/PRIVACY.md`.
3. The new contract on the branch `agent/backend` (length of the prompt, quality, assumptions). Not live yet. The extension ignores the new fields. Preview deployments ask for a Vercel login, so nothing was tried there.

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
| Focus moves to the panel | In Firefox the person presses Shift+F6 | Firefox leaves the keyboard in the page and gives extensions no way to change that. The settings say it. Chromium moves the focus by itself |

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

## Not verified

See `docs/DISCOVERY.md`, section 8. Settled since then: a request from an extension page reaches the live server without CORS headers, in Chromium and in Firefox (health check, 200).

- The shortcut and the right-click menu in Chromium. The test browser has neither, so the event is sent by hand there. In Firefox both are tested with real keys and a real menu.
- Whether the keyboard goes back into the side panel in Chromium when the panel is already open and the shortcut is pressed again. The test browser says yes for both parts at the same time.
- A screen reader. All screens pass axe, but nobody has listened to them yet (Phase 6).
- Signing in with the real website. The page does not exist yet.
- Signing in in Edge. It is the same code as in Chrome, and the package was only checked for the right name.
- Safari: nothing has run there.
