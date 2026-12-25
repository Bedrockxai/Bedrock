# Bedrock browser extension

Type one rough idea in ChatGPT, Claude, Lovable, Bolt or v0. Bedrock asks a few questions and puts the full build prompt into the text box. You read it and send it yourself.

One codebase, four packages: Chrome, Edge, Firefox and Safari. What is new is in [CHANGELOG.md](CHANGELOG.md).

## Run it

Needs Node 22.12 or newer.

```
npm ci
npm run dev            # Chrome, reloads while you work
npm run dev:firefox
```

With a Bedrock server on this computer: `WXT_API_ORIGIN=http://localhost:3000 npm run dev`. Other addresses are refused. `WXT_SIGN_IN=on` switches signing in on, which needs the server half first (`docs/BACKEND_REQUESTS.md`, EXT-REQ-01).

To install a finished build:

- **Chrome, Edge, Brave, Opera, Vivaldi, Arc:** `npm run build`, open `chrome://extensions`, switch on Developer mode, press **Load unpacked** and choose the folder `.output/chrome-mv3`.
- **Firefox:** `npm run build:firefox`, open `about:debugging`, **This Firefox**, **Load Temporary Add-on**, and choose `.output/firefox-mv3/manifest.json`.

## Check it

```
npm run check          # everything: lint, types, builds, unit tests, sizes, browser tests. About three minutes
npm test               # only the unit tests
npm run test:e2e       # only the browser tests. Build first: node scripts/build-all.mjs --only-test
                       #                                and: node scripts/build-pages.mjs
```

The browser tests start Chromium and a real Firefox, at most one of each or two Chromium at a time. A small server stands in for Bedrock (`tests/e2e/api.ts`), so nothing costs money and nothing leaves the computer. Playwright brings Chromium (`npx playwright install chromium`). For Firefox: `npx @puppeteer/browsers install firefox@stable --path .browsers`, or set `FIREFOX_PATH`.

## Make the packages

```
npm ci --ignore-scripts
node scripts/package.mjs --verify
```

This makes the zips for Chrome, Edge and Firefox and the source for Mozilla in `.output`. `--verify` also builds the Firefox package again from the source zip, in an empty folder, and compares every file. The same source always gives the same files.

Only the Firefox package, as a reviewer at Mozilla builds it: `npm ci --ignore-scripts`, then `npm run zip:firefox`. System: Ubuntu 24.04, macOS or Windows 11. Node 24.14.0 with its npm, nothing else. The result is `.output/bedrock-1.0.0-firefox.zip`.

Nothing here publishes. [docs/STORE_LISTING.md](docs/STORE_LISTING.md) says how a package gets into a store, and what has to be done before.

## Run by hand

| | |
|---|---|
| `node scripts/build-all.mjs --check` | Builds the extension with one more page, on which a person tries sites that need an account. `docs/TEST_MATRIX.md` says how |
| `node tests/e2e/live.ts chrome bolt v0` | Tries the button, the drawer and a long prompt on the live pages, without an account and without sending anything. Also with `msedge` and `firefox`. What it prints belongs in `docs/TEST_MATRIX.md` |
| `node tests/e2e/measure.ts` | Measures speed and memory. With `live` also on the pages of Bolt and v0 |
| `node tests/e2e/real.ts` | Writes one prompt with the package for Chrome and the real server. It costs two AI requests. Use it once before a release |
| `node tests/e2e/pictures.ts` | Takes the pictures in `docs/screens`. With `forced` also with a contrast theme |
| `node tests/e2e/store.ts` | Takes the pictures for the stores |
| `node tests/e2e/record.ts bolt v0` | Draws the text boxes of the live pages again for our tests, when a site has changed |
| `node scripts/make-licenses.mjs` | Writes `public/licenses.txt` again, after a package got a new version |

## Where things are

| Folder | What |
|---|---|
| `entrypoints/` | The files the browser starts: background, script in the page, panel, window, settings |
| `src/app`, `src/screens`, `src/components` | The panel |
| `src/strings/en.ts` | Every word a person can see |
| `src/sites` | Finding, reading and filling the text box of a site, and the place for the button |
| `src/content` | What stands in the page: the button, and the drawer in Firefox and Safari |
| `src/hosts` | Where the panel opens: side panel, sidebar, drawer or window |
| `src/check` | Trying real sites by hand. It is in no package for a store |
| `src/api` | Talking to the Bedrock server |
| `src/messaging` | Messages between the parts, each one checked |
| `docs/` | Decisions, privacy, permissions, store texts, tests on real sites |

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

Mozilla's check of the package (`web-ext lint`) runs through `npx` and is not in the list, because it would bring hundreds of packages that nothing else needs.
