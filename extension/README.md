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

To load a finished build: `npm run build`, then open `chrome://extensions`, switch on Developer mode and choose **Load unpacked** with the folder `.output/chrome-mv3`. In Firefox: `npm run build:firefox`, open `about:debugging`, **This Firefox**, **Load Temporary Add-on**, and choose `.output/firefox-mv3/manifest.json`.

## Check it

```
npm run check          # everything: lint, types, builds, unit tests, sizes, browser tests
npm test               # only the unit tests
npm run test:e2e       # only the browser tests. Build first: node scripts/build-all.mjs --only-test
                       #                                and: node scripts/build-pages.mjs
```

The browser tests start Chromium and a real Firefox. Playwright brings Chromium (`npx playwright install chromium`). For Firefox: `npx @puppeteer/browsers install firefox@stable --path .browsers`, or set `FIREFOX_PATH`.

## Where things are

| Folder | What |
|---|---|
| `entrypoints/` | The files the browser starts: background, script in the page, panel, window, settings |
| `src/app`, `src/screens`, `src/components` | The panel |
| `src/sites` | Finding, reading and filling the text box of a site |
| `src/api` | Talking to the Bedrock server |
| `src/messaging` | Messages between the parts, each one checked |
| `docs/` | Decisions, privacy, permissions, store texts |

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
| `@playwright/test`, `@axe-core/playwright` | Browser and accessibility tests |
| `lexical`, `@lexical/*`, `prosemirror-*` | Only for tests: real editors of the kind chat sites use (`tests/pages`) |
