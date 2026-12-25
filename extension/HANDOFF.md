# Extension handoff

## State

Phase 0 (discovery) is written down. No code yet. Next is Phase 1, the skeleton.

## Done

- Phase 0: `docs/DISCOVERY.md`, `docs/ADR-001-sign-in.md`, `docs/BACKEND_REQUESTS.md`

## Open

1. Phase 1: set up WXT, React, TypeScript, Tailwind, Oxlint, Vitest and Playwright in `extension/`, build for four browsers, open an empty panel.

## Differences from the brief

See `docs/DISCOVERY.md`, section 5. New ones are added here.

## Decisions

| Date | What | Why |
|---|---|---|
| 2026-12-25 | Sign-in through the website (ADR-001) | The only way that keeps Google and GitHub, needs no extra permission and works in every browser |
| 2026-12-25 | Sign-in is off in the store packages until EXT-REQ-01 is live | A button that leads to a page that does not exist is worse than no button. Signed-out use works today |
| 2026-12-25 | The app's real colours and Fira Code instead of the measured values in the brief | The brief says the real token file wins |

## Not verified

See `docs/DISCOVERY.md`, section 8.
