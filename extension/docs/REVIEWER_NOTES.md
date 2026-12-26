# Notes for store reviewers

Bedrock turns the text in a text box into a complete build prompt by asking the user a few questions. Version 1.0.0.

## Try it in two minutes

No account is needed. Without one, the server allows 10 prompts in 5 hours from one internet address.

1. Install the extension and open <https://bolt.new/> or <https://v0.app/>. You do not have to sign in there.
2. Type a short idea into the message box, for example: `an app that tells me which plant needs water today`.
3. Press the small Bedrock button in the row below your text. The panel opens with your line. In Chrome and Edge it is the side panel, in Firefox a drawer on the page.
4. Answer the questions, or press **Skip**. The questions can take up to half a minute to arrive.
5. Press **Write my prompt**. The prompt is written while you watch.
6. Press **Insert into Bolt** (or v0). The prompt replaces your line. **Undo** brings your line back. The extension never sends the message.

On any other page: put the cursor into a text box with several lines and press **Alt+B** (in Firefox **Alt+W**). The panel opens with your text, and nothing is sent until you press the arrow. Or right-click the box and choose **Write this with Bedrock**: then the questions come right away.

## Permissions

| Permission | Why |
|---|---|
| `storage` | Keeps the idea, the answers, the unfinished prompt, the last 50 prompts and the settings on the device |
| `activeTab`, `scripting` | On a page that is not one of the five sites: reads the text box after the user has asked for it, and puts the prompt back |
| `contextMenus` | The menu line **Write this with Bedrock** on text boxes |
| `sidePanel` (Chrome, Edge) | Shows the extension next to the page |
| `https://bedrockxai.com/*` | The extension's own server, which writes the questions and the prompt |
| `chatgpt.com`, `claude.ai`, `lovable.dev`, `bolt.new`, `v0.app` | Shows the button next to the message box of these five sites, reads that box when the button is pressed, and fills it |

The long version is in `docs/PERMISSIONS.md`.

## Data

- The text of the box is read when the user presses the button, the shortcut or the menu line. Before that the extension only checks whether the box is empty, to know whether it can help.
- The idea, the answers and the finished prompt go to `https://bedrockxai.com` over HTTPS, and nowhere else. The address of the page is not sent.
- Nothing about usage is recorded. There are no ads and no trackers.
- The whole list is in `docs/PRIVACY.md`.

## No remote code

Every script, style and font is in the package. The extension's own rules for its pages (`content_security_policy`) allow scripts only from the package and connections only to `https://bedrockxai.com`. There is no `eval` and no `new Function`. What the server sends is text. It is shown as text and never run.

## What Mozilla's check reports

`web-ext lint` finds no errors and three warnings:

- **Unsafe assignment to innerHTML**, twice: both are in React's own code (`react-dom` 19.2.8). The extension never uses that function of React. Search the source for `dangerouslySetInnerHTML`: there is none.
- **`strict_min_version` and Firefox for Android:** this version is only for Firefox on computers. The manifest has no `gecko_android`.

## Build it from the source

The scripts are bundled and made smaller by Vite, so the source comes with the package. The steps give exactly the same files as in the package.

- **System:** Ubuntu 24.04, macOS or Windows 11. Nothing besides Node has to be installed.
- **Node:** 24.14.0 with the npm that comes with it. Built with 24.14.0 and with 25.9.0, the files were the same.

In the folder with `package.json`:

```
npm ci --ignore-scripts
npm run zip:firefox
```

The result is `.output/bedrock-1.0.0-firefox.zip`. The same files are unpacked in `.output/firefox-mv3`. It takes less than a minute. For Chrome: `npm run zip`, for Edge: `npm run zip:edge`.

The network is only needed for `npm ci`. All packages come from npm with the exact versions of `package-lock.json`. The three files in `src/vendor` are Bedrock's own code, copied from its website and its Android app.

## Signing in

This version has no sign-in, so there is nothing to test and no test account is needed. The code for it is in the source and switched off in the package (`WXT_SIGN_IN` in `wxt.config.ts`). For a later version with sign-in: **Atharva adds the test account here.**
