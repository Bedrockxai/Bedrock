# Bedrock browser extension

Type one rough idea in ChatGPT, Claude, Lovable, Bolt or v0. Bedrock asks a few questions and puts the full build prompt into the text box. You read it and send it yourself.

One codebase, four packages: Chrome, Edge, Firefox and Safari.

## Run it

Needs Node 22.12 or newer.

```
npm ci
npm run dev            # Chrome, reloads while you work
npm run dev:firefox
```

With a Bedrock server on this computer: `WXT_API_ORIGIN=http://localhost:3000 npm run dev`. Other addresses are refused. `WXT_SIGN_IN=on` switches signing in on, which needs the server half first (`docs/BACKEND_REQUESTS.md`, EXT-REQ-01).

To load a finished build: `npm run build`, then open `chrome://extensions`, switch on Developer mode and choose **Load unpacked** with the folder `.output/chrome-mv3`. In Firefox: `npm run build:firefox`, open `about:debugging`, **This Firefox**, **Load Temporary Add-on**, and choose `.output/firefox-mv3/manifest.json`.

## Check it

```
npm run check          # everything: lint, types, builds, unit tests, sizes, browser tests
npm test               # only the unit tests
npm run test:e2e       # only the browser tests. Build first: node scripts/build-all.mjs --only-test
                       #                                and: node scripts/build-pages.mjs
```

`node tests/e2e/pictures.ts` takes the pictures of all screens in `docs/screens`.

Four things are only run by hand:

| | |
|---|---|
| `node tests/e2e/live.ts chrome bolt v0` | Tries the button, the drawer and a long prompt on the live pages, without an account and without sending anything. Also with `msedge` and `firefox`. What it prints belongs in `docs/TEST_MATRIX.md` |
| `node scripts/build-all.mjs --check` | Builds the extension with one more page, on which a person tries sites that need an account. `docs/TEST_MATRIX.md` says how |
| `node tests/e2e/record.ts bolt v0` | Draws the text boxes of the live pages again for our tests, when a site has changed |
| `node tests/e2e/real.ts` | Writes one prompt with the package for Chrome and the real server. It costs two AI requests. Use it once before a release |

The browser tests start Chromium and a real Firefox, at most one of each or two Chromium at a time. A small server stands in for Bedrock (`tests/e2e/api.ts`), so nothing costs money and nothing leaves the computer. Playwright brings Chromium (`npx playwright install chromium`). For Firefox: `npx @puppeteer/browsers install firefox@stable --path .browsers`, or set `FIREFOX_PATH`.

## Where things are

| Folder | What |
|---|---|
| `entrypoints/` | The files the browser starts: background, script in the page, panel, window, settings |
| `src/app`, `src/screens`, `src/components` | The panel |
| `src/sites` | Finding, reading and filling the text box of a site, and the place for the button |
| `src/content` | What stands in the page: the button, and the drawer in Firefox and Safari |
| `src/hosts` | Where the panel opens: side panel, sidebar, drawer or window |
| `src/check` | Trying real sites by hand. It is in no package for a store |
| `src/api` | Talking to the Bedrock server |
| `src/messaging` | Messages between the parts, each one checked |
| `docs/` | Decisions, privacy, permissions, store texts |

## Fonts

They are in `public/fonts`, each with its licence (SIL Open Font License 1.1). Nothing is loaded from the network.

| Font | For | Taken from |
|---|---|---|
| Space Grotesk | Headings | `@fontsource-variable/space-grotesk` 5.3.1 |
| Inter | Everything else | `@fontsource-variable/inter` 5.3.2 |
| Fira Code | Code | `@fontsource-variable/fira-code` 5.3.1 |

## Packages it uses

| Package | Why |
|---|---|
| `react`, `react-dom` | The panel. The same version as the website |
| `zod` | Checks every message, server answer and stored value |
| `lucide-react` | Icons, the same set as the website and the app |
| `wxt`, `@wxt-dev/module-react`, `vite`, `@vitejs/plugin-react` | Builds the four packages |
| `tailwindcss`, `postcss`, `autoprefixer` | Styles |
| `typescript`, `oxlint` | Types and lint |
| `vitest`, `@vitest/coverage-v8`, `happy-dom` | Unit tests |
| `@playwright/test`, `axe-core` | Browser and accessibility tests |
| `lexical`, `@lexical/*`, `prosemirror-*` | Only for tests: real editors of the kind chat sites use (`tests/pages`) |
