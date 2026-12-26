# Test matrix: the five sites

This page says what was seen on the real sites. "not tested" means that nobody has looked yet, not that it is broken.

All tests so far: 2026-12-25, Windows 11, Chrome 159, Edge 159 and Firefox 162. Signed out, without any account. Nothing was sent. The questions and the prompt came from a stand-in for Bedrock's server, so nobody's allowance was used. After the fixes of the security review the wide rows of Bolt and v0 were tried again on 2026-12-26 in Chrome and Firefox, with the same result. Edge was not tried again. Its package differs from Chrome's only in the name of the browser in `background.js`.

| Site | State | Chrome | Edge | Firefox | Button placed | Read | Insert | Undo | Long prompt | Notes, date |
|---|---|---|---|---|---|---|---|---|---|---|
| Bolt | New chat, 1280 px wide | yes | yes | yes | yes, in the row of Bolt's own buttons, covers nothing | yes | yes | yes | yes, all 203 lines the same | 2026-12-25 |
| Bolt | New chat, narrow | yes, 390 px | yes, 390 px | yes, 500 px | yes, covers nothing | not tested | not tested | not tested | not tested | Firefox does not make its window narrower than 500 px. 2026-12-25 |
| Bolt | Inside a project | not tested | not tested | not tested | not tested | not tested | not tested | not tested | not tested | Needs an account |
| v0 | New chat, 1280 px wide | yes | yes | yes | yes, in the row of v0's own buttons, covers nothing | yes | yes | yes | yes, all 203 lines the same | v0 adds one character that nobody sees (U+2060) before a word it takes for a web address. 2026-12-25 |
| v0 | New chat, narrow | yes, 390 px | yes, 390 px | yes, 500 px | yes, covers nothing | not tested | not tested | not tested | not tested | 2026-12-25 |
| v0 | Inside a chat | not tested | not tested | not tested | not tested | not tested | not tested | not tested | not tested | Needs an account |
| ChatGPT | New chat | not tested | not tested | not tested | not tested | not tested | not tested | not tested | not tested | The site asks an automatic browser whether a person is there. We do not get around that. 2026-12-25 |
| ChatGPT | Inside a chat | not tested | not tested | not tested | not tested | not tested | not tested | not tested | not tested | The same, and needs an account |
| Claude | New chat | not tested | not tested | not tested | not tested | not tested | not tested | not tested | not tested | The same as ChatGPT, and needs an account |
| Claude | Inside a chat | not tested | not tested | not tested | not tested | not tested | not tested | not tested | not tested | The same |
| Lovable | New chat | not tested | not tested | not tested | not tested | not tested | not tested | not tested | not tested | The same as ChatGPT |
| Lovable | Inside a project | not tested | not tested | not tested | not tested | not tested | not tested | not tested | not tested | The same, and needs an account |

What the words mean:

- **Button placed:** the button stands beside the box and lies on no text, button or picture of the site.
- **Read:** a press opens the panel, and the typed line is in it. In Chrome and Edge this is the side panel, in Firefox the drawer.
- **Insert:** the prompt stands in the box instead of the line. The page's address is the same as before. In Chrome and Edge it was also recorded that the page sent the text to nobody.
- **Undo:** the line is back.
- **Long prompt:** 12,581 characters in 203 lines, compared line by line.

## What this showed

- **v0 makes an attached file of a long paste**, from about 1,500 characters or 25 lines. That is why the extension puts a prompt in with small pastes where it cannot type.
- **v0 in Firefox knows no line breaks when a script types.** The first version made one long line of the whole prompt. Now every line is compared.
- **On a slow computer the prompt was refused in v0 with Firefox once.** The person's line was put back and copy was offered, so nothing was lost. The extension now waits until the editor knows what is selected. After that the same check went through while the computer was much slower.
- **Bolt has a second box** far down on its start page. The button goes to the first one.

## The other three sites

ChatGPT, Claude and Lovable keep their button, although nobody has seen it there yet. The extension has no fixed place for it. It measures the page, and where the button would cover something, there is no button. If a site turns out not to work well, one word in `src/sites/hosts.ts` (`button: false`) takes the button away there. The shortcut, the right-click menu and the toolbar button stay.

**Do not send the extension to a store before somebody has tried these three.** It takes about five minutes:

## Trying a site yourself

This needs a special build that is only for this check. It works in your own browser, where you are signed in already. Nobody else gets your password or your session.

1. Open `chrome://extensions` in Chrome, or `edge://extensions` in Edge.
2. Turn on **Developer mode**, press **Load unpacked** and choose the folder `extension/.output/chrome-mv3-check`. If it is not there: `node scripts/build-all.mjs --check`.
3. A page opens by itself: **Try Bedrock on real sites**. Open a new chat and an old chat or project on ChatGPT, Claude and Lovable, and a project on Bolt and v0. Leave the message boxes empty.
4. Go back to that page and press **2. Check the open pages**. Do not type or click until it comes back. It takes about half a minute for each page.
5. Press **3. Save the report**. The file is in your downloads.
6. Remove the extension again.

The check writes one line into the empty box, puts a long sample in, takes it out again and leaves the box empty. It sends nothing. The report holds sizes, yes and no, and common words from the names of buttons. It holds no text from your chats, no names, no titles and no addresses.

Afterwards the report goes into this page, and its drawings of the pages go into `tests/fixtures/sites`.

## Listening to it once

All screens pass the automatic check for accessibility, and the names and announcements were read out of the browser. Nobody has heard them yet. It takes about five minutes, and one prompt of the free allowance.

1. Load `extension/.output/chrome-mv3` as above.
2. Open `https://bolt.new`, which works without an account, and type one line into its box.
3. Turn on the screen reader of Windows with **Ctrl + Windows + Enter**. The same keys turn it off. NVDA works as well, it is free and has to be installed.
4. Press **Alt + B**. From here on use only the keyboard: Tab, the arrow keys, Space and Enter.

| When | You should hear |
|---|---|
| A question comes | "Question 1 of 4" and the question, without pressing a key |
| You go through the answers with the arrow keys | Each answer, and whether it is chosen |
| All questions are answered | "Ready when you are" |
| Bedrock starts to write | "Writing your prompt". It may come twice: once as the title, once as the message. If that is annoying, one of them should go |
| The prompt is complete | "Your prompt is ready", and nothing of the text before that |
| You press **Insert into Bolt**, then **Undo** | That it was put in, and that your own text is back |

Everything that is missing, comes twice or makes no sense is worth a line here.

## Repeating the test on Bolt and v0

```
node scripts/build-all.mjs --only-test
node tests/e2e/live.ts chrome bolt v0
node tests/e2e/live.ts msedge bolt v0
FIREFOX_PATH=<path to firefox> node tests/e2e/live.ts firefox bolt v0
```

It stops when a site asks whether a person is there. Pictures are in `.output/live`.

## Other pages and other browsers

- **Any other page:** the shortcut, the menu and the toolbar button were tested in Chromium and Firefox on pages of our own, with a plain text box, a React form, ProseMirror and Lexical. They were not tested on real websites.
- **Brave, Opera, Vivaldi, Arc:** not tested. They are not on this computer. They take the same package as Chrome.
- **Safari on a Mac, iPhone or iPad:** not tested. The package is built, and nobody has run it.
- **Firefox on Android:** not tested.
