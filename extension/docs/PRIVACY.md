# Privacy in the Bedrock extension

Version 1.0.0, 2026-12-26. This page is about the browser extension. For the website and for accounts, the policy at <https://bedrockxai.com/privacy> applies.

## In short

- Bedrock reads a text box only when you ask for it: with the Bedrock button, the shortcut, the toolbar button or the right-click menu.
- It never reads your conversations, your other tabs or your history.
- Your idea and your answers are sent to Bedrock, which writes your prompt with the help of an AI service.
- Your drafts and your last prompts stay on your device. You can turn that off or delete them.
- Nothing is sold and nothing is used for ads. The extension does not record how you use it.

## What leaves your browser

| What | When |
|---|---|
| Your idea and the kind of prompt you chose | when Bedrock makes its questions, and again when it writes the prompt |
| The questions and your answers | when it writes the prompt |
| The finished prompt and the change you ask for | when you ask for a change |
| The version of the extension | with each of these |

All of it goes to `bedrockxai.com` and to no other address. Bedrock is not told which page or which site you are on.

As with every website, your browser adds a few things of its own: your internet address, the browser's name and the extension's own address. In Firefox that last one is different for every installation. Bedrock does not use it to recognise you.

Bedrock passes the text on to one of these AI services, because they do the writing: Groq, Google (Gemini) or OpenRouter. Please do not put passwords or other secrets into an idea.

Bedrock's server works with your text to answer you and does not store it in its database. It does count requests, so that the free allowance works. Without an account it counts them by your internet address.

## What stays on your device

| What | How long |
|---|---|
| The idea, answers and prompt you are working on | 7 days, or until you start a new prompt |
| Your last 50 prompts with their ideas | until you delete them |
| Your settings | until you delete them |
| Which text box a prompt belongs to | until the browser closes |

- **Settings, Keep drafts on this device:** when you turn it off, drafts and recent prompts are deleted, and new ones are gone when you close the browser.
- **Settings, Clear local data** deletes all of it at once.
- In a private window nothing is kept after you close it.
- Removing the extension deletes everything it has stored.
- These files are not encrypted. Somebody who can use your computer account could read them, as with your browser's history.

## What happens on a page

On ChatGPT, Claude, Lovable, Bolt and v0 the extension looks for the message box, to show its button next to it. It checks whether the box is empty, and nothing more. The text is read when you press the button or use the shortcut, and Bedrock then asks its questions right away.

On every other page the extension does nothing until you ask for it. Then it reads the box you are in. With the shortcut and the toolbar button you see the text in the panel first, and nothing is sent until you press the arrow. The line in the right-click menu asks the questions right away, about the box you clicked. If you are in no box, the shortcut opens an empty panel, and the toolbar button shows the text of the box you used last or of the largest one.

The extension refuses fields that are named as fields for passwords, cards, one-time codes, keys, recovery phrases or account numbers. It can only go by the name of a field, so please look at the text before you send it.

When you press **Insert**, the prompt goes into the same box. The extension never sends a message for you. **Undo** brings your old text back.

## Signing in

Signing in is not part of this version. When it comes, this page will say what is stored for it.

## Questions

Write to <bedrockofficialpage@gmail.com>. The code is open: <https://github.com/Bedrockxai/Bedrock>.
