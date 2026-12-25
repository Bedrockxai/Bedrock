# Extension handoff

## State

Phases 0 to 2 are done. The panel still shows only the logo, but the part underneath works: the toolbar button, the shortcut and the right-click menu open the panel, the text of the box is read, and a prompt can be put in and taken back. Tested with real text boxes built with React, ProseMirror and Lexical, in real Chromium and real Firefox. Next is Phase 3, the screens with a stand-in server.

## Done

- Phase 0 (`697a38d`): `docs/DISCOVERY.md`, `docs/ADR-001-sign-in.md`, `docs/BACKEND_REQUESTS.md`
- Phase 1 (`2795c8b`): project, four builds, icons, permission test, bundle and size checks, browser tests in Chromium and Firefox
- Phase 2: messages, stored values, opening the panel, reading, inserting, undo. 218 unit tests, 23 browser tests

## Open

1. Phase 3: the flow as a reducer, all screens, a stand-in server for tests, screenshots of every screen.

## Differences from the brief

See `docs/DISCOVERY.md`, section 5. Since then:

| Brief | What is built | Why |
|---|---|---|
| Alt+B everywhere | Alt+B, but Alt+W in Firefox | In Firefox on Windows Alt+B opens the Bookmarks menu, also with Shift, and never reaches an extension. Tested |
| Typing command first, then a paste | The order depends on the editor. ProseMirror and Quill: typing first. Lexical, Slate, Draft and CKEditor: only a paste. Unknown ones: paste first | With the typing command Lexical shows the text but keeps the old one in its own copy, so the person would send the old line. An editor that does not know pastes ignores ours, so nothing breaks |
| Remove invisible characters | Removed, except U+200C and U+200D | Hindi, Persian and many emoji need them |
| A fixed list of message fields | Three more: `length` (real length of a text that is too long), `captureId`, `blocked` | The panel has to say how long a text is, must not take the same text twice, and must know when a page is off limits |
| `document.execCommand` result decides | The text is read back and compared | The command reports success even when the editor throws the text away |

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
| 2026-12-25 | One-line boxes are read, but only copy is offered | A prompt has many lines, and an input drops line breaks without a word |

## Not verified

See `docs/DISCOVERY.md`, section 8. Settled since then: a request from an extension page reaches the live server without CORS headers, in Chromium and in Firefox (health check, 200).

- The shortcut and the right-click menu in Chromium. The test browser has neither, so the event is sent by hand there. In Firefox both are tested with real keys and a real menu.
- Safari: nothing has run there.
