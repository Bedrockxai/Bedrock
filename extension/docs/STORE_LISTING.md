# Putting Bedrock into the stores

Everything for the listings, and the way through each store click by click. Nothing has been sent to any store. The pages of the stores were read on 2026-12-25. A button may have another name by the time you get there.

1. [Before the first upload](#before-the-first-upload)
2. [The packages](#the-packages)
3. [The texts](#the-texts)
4. [The pictures](#the-pictures)
5. [The questions about privacy](#the-questions-about-privacy)
6. [Chrome Web Store](#chrome-web-store)
7. [Edge Add-ons](#edge-add-ons)
8. [Firefox Add-ons](#firefox-add-ons)
9. [Safari](#safari)
10. [After the first upload](#after-the-first-upload)

## Before the first upload

Do these four first. Each one can stop or hurt a release.

- [ ] **Try ChatGPT, Claude and Lovable.** Nobody has seen the button there yet. It takes about five minutes: [TEST_MATRIX.md](TEST_MATRIX.md), "Trying a site yourself".
- [ ] **Put the extension on the privacy page.** All stores ask for the address of a privacy policy that covers the extension, and Google wants one exact sentence on it. The text is ready: [BACKEND_REQUESTS.md](BACKEND_REQUESTS.md), EXT-REQ-07.
- [ ] **Merge the branch `agent/extension` on GitHub.** The listing says that the extension is open source, and the settings link to the repository. Both are only true once the code is there.
- [ ] **Make sure that the server can take more people.** Every person from a store uses Bedrock's own AI keys (OPEN-0061 in the shared handoff file).

No store asks for this one, but it belongs to the plan: listen to the panel once with a screen reader. The steps are in [TEST_MATRIX.md](TEST_MATRIX.md), "Listening to it once".

## The packages

On GitHub, the workflow **Bedrock Browser Extension** makes them and keeps them under **Artifacts** as `bedrock-extension-packages`. It runs on the same kind of machine as Mozilla's reviewers use, so take them from there once the branch is on GitHub.

On this computer, in the folder `extension`:

```
npm ci --ignore-scripts
node scripts/package.mjs --verify
```

| File in `extension/.output` | For |
|---|---|
| `bedrock-1.0.0-chrome.zip` | Chrome Web Store. Brave, Opera, Vivaldi and Arc install from there as well |
| `bedrock-1.0.0-edge.zip` | Edge Add-ons |
| `bedrock-1.0.0-firefox.zip` | Firefox Add-ons |
| `bedrock-1.0.0-sources.zip` | Firefox Add-ons, the source code that Mozilla asks for |

## The texts

The same for all stores.

**Name** (35 characters. Chrome allows 75, Firefox 50):

> Bedrock: Build Prompts for AI Tools

**Short text** (123 characters. Chrome allows 132, Firefox 250):

> Type one rough idea in ChatGPT, Claude, Lovable, Bolt or v0. Bedrock asks a few questions and writes the full build prompt.

Chrome and Edge take the name and the short text from the package, and they cannot be changed in the form. If a store does not want other products named there, change `description` in `wxt.config.ts` to this one (110 characters) and make the packages again:

> Type one rough idea. Bedrock asks a few questions and writes the full build prompt, right where you're typing.

**Description:**

```
You type one lazy line into an AI tool. It guesses the rest. Badly.

Bedrock asks first.

1. Type your idea in ChatGPT, Claude, Lovable, Bolt or v0.
2. Click the Bedrock button.
3. Answer a few short questions, or skip them.
4. Press Insert. The full build prompt replaces your line. Read it, then send it.

It also works in most other text boxes: press the shortcut or right-click. Where the prompt cannot go into the box, you copy it.

What you get
- A complete prompt for a coding agent: rules, file structure, data, routes and what your AI must never do
- Prompts for images, videos, freelancer briefs, hackathon pitches and no-code tools as well
- Export for the coding tool you use
- Changes in plain words: say what should be different
- Undo, which brings your own line back

Your privacy
- Bedrock reads the text box only when you ask it to.
- It never reads your conversation or your browsing history.
- It never sends a message for you.
- Your idea and your answers go to Bedrock's server, which uses an AI service to write the prompt.

You can start without an account. There is a limit on how many prompts you can write within a few hours.

Open source, MIT licensed: github.com/Bedrockxai/Bedrock

Bedrock is an independent project. It is not affiliated with Amazon Web Services, OpenAI, Anthropic, Lovable, StackBlitz or Vercel.
```

The first draft said "You need a free Bedrock account." That is not true today: it works without one, and signing in is not part of this version. If the server ever stops answering people without an account, this line has to change on the same day.

The owners were looked up on 2026-12-25 in the terms of each site: ChatGPT belongs to OpenAI, Claude to Anthropic, Lovable to Lovable Labs, Bolt to StackBlitz, v0 to Vercel.

**Other fields:**

| Field | Text |
|---|---|
| Category | Chrome: **Developer Tools**. Edge: **Developer tools**, or **Productivity** if that is not in the list. Firefox: **Web Development** and **Other** |
| Language | English |
| Website | `https://bedrockxai.com` |
| Support | `bedrockofficialpage@gmail.com` |
| Privacy policy | `https://bedrockxai.com/privacy#extension` (after EXT-REQ-07) |
| Search words (Edge only) | `prompt`, `AI prompt`, `prompt builder`, `vibe coding`, `app builder`, `coding agent` |

## The pictures

In [store/](store/). They show the real extension on the live start page of Bolt, signed out, with questions and a prompt that Bedrock's server once wrote for this idea. `node tests/e2e/store.ts` takes them again.

| Picture | Shows | Text under it, where a store has a field for that |
|---|---|---|
| `1-your-line.png` | A rough line, and the Bedrock button in the box | Type one rough line, then press the Bedrock button. |
| `2-a-question.png` | The first question in the side panel | Bedrock asks about what is missing. |
| `3-ready-when-you-are.png` | All answers | Look over your answers. Tap one to change it. |
| `4-your-prompt.png` | The finished prompt | The full build prompt, next to the page. |
| `5-in-the-text-box.png` | The prompt in the box, with **Undo** | One press puts it into the box. You send it yourself. |

All five are 1280 × 800, which every store takes. `tile-440x280.png` is the small tile for Chrome and Edge. The logo for Edge is `public/icon/128.png`. Edge would like one with 300 × 300, which needs the logo as a vector file.

## The questions about privacy

Chrome and Edge ask nearly the same. The answers have to match [PRIVACY.md](PRIVACY.md) and the code. A difference can cost the whole developer account.

- **Single purpose:**

  > Turns the text in a text box into a complete build prompt by asking the user a few questions.

- **Why each permission is needed:** the short texts "For the store form" in [PERMISSIONS.md](PERMISSIONS.md). For the field about hosts, use the two texts about `https://bedrockxai.com/*` and the five sites together.
- **Remote code:** No, I am not using remote code.
- **What data is collected:** tick **Website content**. That is the text of the box. If the form names the internet address (IP address) as an example somewhere, for instance under **Location**, tick that as well: Bedrock's server counts the free prompts of people without an account by it. The extension never asks where somebody is. Leave everything else empty.
- **The statements below that** (not sold, not used for anything else, not used for loans): all three are true. Tick them.

Firefox reads its answer from the package: `websiteContent`. It shows that to people before they install.

## Chrome Web Store

**Account**

1. Think about which Google account to use. Its mail address cannot be changed later, so an address that belongs to the project is better than a private one.
2. Open <https://chrome.google.com/webstore/devconsole> and sign in. Accept the agreement and pay the registration fee. It is paid once. Google's help page names no amount. It was 5 US dollars when Google last wrote about it (2020).
3. Under **Account**: fill in the name that people will see and confirm the contact address by mail. Turn on 2-step verification for this Google account. Without it nothing can be published.

**Upload**

4. **Add new item**, **Choose file**, `bedrock-1.0.0-chrome.zip`, **Upload**.
5. **Store Listing:** the description, the category, the language, the icon `public/icon/128.png`, the five pictures, the small tile, the website and the support address.
6. **Privacy:** see [above](#the-questions-about-privacy).
7. **Distribution:** free, public, all countries.
8. **Test instructions:** paste "Try it in two minutes" from [REVIEWER_NOTES.md](REVIEWER_NOTES.md). There is no account to fill in.
9. **Submit for Review.** In the window that opens, take the tick away if you want to press the last button yourself. After the review you then have 30 days to publish.

Google says that most reviews take a few days and some a few weeks.

## Edge Add-ons

**Account**

1. Open <https://partner.microsoft.com/dashboard/microsoftedge/public/login?ref=dd> and sign in with a Microsoft account. It costs nothing.
2. Choose the country and **Individual** or **Company**. Neither can be changed later. A company has to be checked by Microsoft, which takes longer.

**Upload**

3. **Create new extension**, then `bedrock-1.0.0-edge.zip`, **Continue**.
4. **Availability:** Public, all markets.
5. **Properties:** category, website, support address.
6. **Privacy:** the same answers as for Chrome.
7. **Store listings**, English: the description, the logo, the small tile, the five pictures, the search words.
8. **Publish.** Paste "Try it in two minutes" into the notes for certification. It takes up to seven working days.

## Firefox Add-ons

**Account**

1. Open <https://addons.mozilla.org/developers/> and sign in with a Mozilla account, or make one. It costs nothing. Set a display name in the profile.

**Upload**

2. **Submit a New Add-on**, **On this site**, **Continue**.
3. **Select a file:** `bedrock-1.0.0-firefox.zip`. The check says 0 errors and three warnings. [REVIEWER_NOTES.md](REVIEWER_NOTES.md) explains them.
4. Platform: **Firefox** only, not Firefox for Android. **Continue**.
5. Source code: **Yes**, and upload `bedrock-1.0.0-sources.zip`. **Continue**.
6. Name, summary (the short text), description, the two categories, support address and website.
7. License: **MIT License**.
8. **This add-on has a privacy policy:** tick it, and paste the text of [PRIVACY.md](PRIVACY.md).
9. **Notes for Reviewers:** paste all of [REVIEWER_NOTES.md](REVIEWER_NOTES.md). The steps for building are in it. Mozilla builds the source and compares.
10. **Submit Version**. The five pictures are added afterwards on the page of the add-on.

## Safari

Later, and only if you want it. The package has never been compiled or run. GitHub's workflow compiles it for the first time once the branch is there (job `safari-compile`), and after that somebody has to try it on a Mac. It needs a paid membership in the Apple Developer Program: 99 US dollars a year on 2026-12-25.

There are two ways:

- **Without a Mac for the packing:** App Store Connect has a page that takes the extension as a zip. Make the app there, then **Users and Access**, **Xcode Cloud**, **Safari Web Extension Packager**, **Upload**. The result can be tried with TestFlight, which still needs a Mac.
- **With a Mac and Xcode:** `npm run build:safari`, then `xcrun safari-web-extension-packager .output/safari-mv3`. Xcode opens the project. Choose your team, run it, then **Product**, **Archive**, **Distribute App**.

## After the first upload

- **The extension's id.** Chrome and Edge each give it one of their own (32 letters). Firefox has `extension@bedrockxai.com`. Write them down here:

  | Store | Id | Address of the listing |
  |---|---|---|
  | Chrome | | |
  | Edge | | |
  | Firefox | `extension@bedrockxai.com` | |

- **On the backend nothing has to be entered.** The server does not look at the id, neither now nor when signing in comes (EXT-REQ-01 and 02 are built that way, because Firefox gives every installation another address).
- **On the website:** links to the three listings, for example on `/download`.
- **A new version:** raise `version` in `package.json`, write it into `CHANGELOG.md`, make the packages, and upload them on the page of the existing item. When a permission is new, browsers ask people again or switch the extension off until they agree. Avoid that.
