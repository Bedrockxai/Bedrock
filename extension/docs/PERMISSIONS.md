# Permissions

Version 1.0.0. Every permission the packages ask for, and why. The short texts under "For the store form" can be pasted as they are.

A test compares the finished packages with this list (`tests/security/manifest.unit.ts`). A new permission needs a line here and in `CHANGELOG.md` first.

| | Chrome, Edge | Firefox | Safari |
|---|---|---|---|
| `storage` | yes | yes | yes |
| `activeTab` | yes | yes | yes |
| `scripting` | yes | yes | yes |
| `contextMenus` | yes | yes | yes |
| `sidePanel` | yes | no | no |
| `https://bedrockxai.com/*` | yes | yes | yes |
| The five sites | yes | yes | yes |

## `storage`

- **What it is:** a small store of its own inside the browser, only for this extension.
- **Used for:** keeping the idea, the answers and the unfinished prompt, so that nothing is lost when the panel closes. Also the last 50 prompts and the settings.
- **Without it:** closing the panel would throw away what the person has typed.
- **What it can touch, and what it touches:** only what the extension itself has put there.

> For the store form: Keeps the person's idea, answers, unfinished prompt, recent prompts and settings on their own device, so nothing is lost when the panel closes. Can be turned off and deleted in the settings.

## `activeTab`

- **What it is:** access to the page in front, only after the person has asked for it, and only until they leave the page.
- **Used for:** the shortcut, the toolbar button and the menu line **Write this with Bedrock** on any page that is not one of the five sites. The extension reads the text box the person is in, and later puts the finished prompt there.
- **Without it:** Bedrock would only work on the five sites, or it would have to ask for all websites.
- **What it can touch:** the whole page in front. **What it touches:** the text of the one box the person is in. Fields for passwords, cards, one-time codes, keys, recovery phrases and account numbers are refused. With the shortcut and the toolbar button the person sees the text in the panel before anything is sent.

> For the store form: When the person presses the shortcut, the toolbar button or the menu item, the extension reads the text box they are in and later puts the finished prompt back into it. It reads nothing else on the page and has no access before that.

## `scripting`

- **What it is:** lets the extension start its own file in a page it already has access to.
- **Used for:** starting the small script that reads and fills the text box, on a page where the person has just asked for Bedrock. Also for showing the button in pages of the five sites that were open while the extension was installed.
- **Without it:** nothing could be read from or put into a page outside the five sites.
- **What it can touch:** pages the extension has access to. **What it touches:** as under `activeTab`. Only files from the package run, never code from the network.

> For the store form: Starts the extension's own packaged script in the current page after the person asks for it, to read the text box they are in and to put the finished prompt there. No remote code is used.

## `contextMenus`

- **What it is:** one line in the menu of the right mouse button.
- **Used for:** **Write this with Bedrock**, shown only on text boxes.
- **Without it:** no menu line. The shortcut and the toolbar button would still work.
- **What it touches:** nothing until the line is pressed.

> For the store form: Adds one item, "Write this with Bedrock", to the right-click menu of text boxes.

## `sidePanel` (Chrome and Edge)

- **What it is:** lets the extension show its page in the side panel of the browser.
- **Used for:** the whole conversation with Bedrock: the questions, the prompt and the button that puts it into the page.
- **Without it:** a separate small window would open instead, and cover the page.
- **What it touches:** nothing in pages.

> For the store form: Shows the extension's interface in the browser's side panel, next to the page the person is working on.

## `https://bedrockxai.com/*`

- **What it is:** Bedrock's own server.
- **Used for:** sending the idea and the answers, and receiving the questions and the finished prompt. This is the only server the extension talks to. The browser's rules for the extension's pages allow no other.
- **Without it:** no questions and no prompt.
- **What it touches:** three addresses under `/api/ai/`. With signing in switched on also `/api/prompts` and `/api/user/profile`. It does not read or change pages of the website.

> For the store form: The extension's own server. It receives the idea and the answers the person typed and sends back the questions and the finished prompt.

## The five sites

`https://chatgpt.com/*`, `https://claude.ai/*`, `https://lovable.dev/*`, `https://bolt.new/*`, `https://v0.app/*`

- **What it is:** a small script of the extension runs in the pages of these sites.
- **Used for:** showing the Bedrock button next to the message box, reading that box when the person presses the button, and putting the finished prompt into it.
- **Without it:** no button. The shortcut, the toolbar button and the menu would still work through `activeTab`.
- **What it can touch:** the whole page. **What it touches:** it looks for the message box and for a free place next to it, and it checks whether the box is empty. It does not read the conversation. The text of the box is read when the person presses the button. While the person types, nothing is read, stored or sent.

> For the store form: On these five AI tools the extension shows its button next to the message box. When the person presses it, the text in that box is read, and the finished prompt is put back into the same box. The conversation is never read, and nothing is sent to the site for the person.

## What the extension does not ask for

| Permission | Why not |
|---|---|
| All websites | `activeTab` is enough, and it only counts after a press |
| `tabs` | It would show the addresses of all tabs |
| `cookies` | Signing in works through a page of the website instead |
| `clipboardWrite` | Copying works with the normal function after a press. Tried in Chromium and Firefox |
| `identity`, `history`, `bookmarks`, `downloads`, `webRequest` | Nothing uses them |
