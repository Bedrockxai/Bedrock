# The screens of the extension next to the app

Left the app (its build with test data, 400 × 760, December 2026), right the extension at the same size. The pictures of the extension are made by `node tests/e2e/pictures.ts`, with a stand-in for the server.

**The same in both:** colours, fonts, weight and spacing of headings, the logo, the bubble with the idea, the progress line, option rows, the three dots while waiting, groups with thin lines, sheets, the order of the steps and almost every sentence.

**Everywhere different, on purpose:**

- Text is one step smaller than on the phone. A side panel is read from further away than a phone is held, but it is not wider.
- Every sheet has a title and closes with Escape. Everything has a visible ring when it is reached with the keyboard.
- Only the default accent colour and font. The app lets people choose others.

## Home

| App | Extension |
|---|---|
| ![App](app/home.png) | ![Extension](home.png) |

- The three ideas are the same ones as in the app on that day. They stand below each other, because a mouse cannot swipe sideways.
- The box is one line high and grows. There is no **+** and no **Paste**: attaching files is not part of the extension, and a computer has Ctrl+V.
- With a text from a page, the line below the box says where it is from: [home-from-site.png](home-from-site.png).

## What the prompt is for

| App | Extension |
|---|---|
| ![App](app/modes.png) | ![Extension](home-modes.png) |

No difference besides the size.

## Waiting for the questions

| App | Extension |
|---|---|
| ![App](app/loading.png) | ![Extension](loading.png) |

- The idea stays in sight and a calm line says what happens. The app shows letters that sort themselves. The brief asks for no such effects, and next to a web page they would be restless.
- The button says **Cancel**, because nothing has been written yet that could be stopped.

## Questions

| App | Extension |
|---|---|
| ![App](app/question-one.png) | ![Extension](question-one.png) |
| ![App](app/question-many.png) | ![Extension](question-many.png) |
| ![App](app/question-text.png) | ![Extension](question-text.png) |

- The circles and boxes have an outline, so that they can be told from the row (3 to 1, WCAG 1.4.11).
- **Back** and **Skip** stay at the bottom and never scroll away.
- Once something is chosen, a clear button (**Next question**, **Review answers** or **Save answer**) takes the place of **Skip**. In the app the arrow in the box does this.
- An answer in the person's own words joins the list and can be taken back like the others.

## Review

| App | Extension |
|---|---|
| ![App](app/review.png) | ![Extension](review.png) |

No difference besides the size.

## Writing

| App | Extension |
|---|---|
| ![App](app/writing.png) | ![Extension](writing.png) |

The line on top says what happens, in the place where the tools appear afterwards. The stop button is the same.

## Result

| App | Extension |
|---|---|
| ![App](app/result.png) | ![Extension](result-insert.png) |
| ![App](app/result-end.png) | ![Extension](result.png) |

- A main button: **Insert into ChatGPT** with **Copy** next to it, or **Copy prompt** when there is no box to insert into. This is what the extension is for.
- The tools stand above the text instead of below it, so nobody has to scroll to the end of a long prompt.
- The app shows a title above the prompt, which is the idea cut off after some letters. The extension shows the prompt only.
- "Saved to your account" is left out, because the extension does not save to the account.
- The yellow notice about words to check is left out. In the real answer in the picture, all of these words are in the part of the prompt that forbids them.
- Tags such as `<role>` are shown as they are, because they are part of the text that is inserted.

## More, and opening another site

| App | Extension |
|---|---|
| ![App](app/more.png) | ![Extension](result-more.png) |
| ![App](app/open-in.png) | ![Extension](result-open-in.png) |

- No Arena and no workflows. **Change an answer** is new.
- Every site shows its address. Lovable, Bolt and v0 are added. There is no share menu on a computer.

## Export

| App | Extension |
|---|---|
| ![App](app/export.png) | ![Extension](export.png) |

- The title is in the bar, so there is more room for the file.
- The file is shown exactly as it will be written, not as a formatted page.
- **Download** instead of **Share**.

## Menu

| App | Extension |
|---|---|
| ![App](app/menu.png) | ![Extension](home-menu.png) |

A sheet from below instead of a drawer from the side, with only what the extension has.

## Prompts

| App | Extension |
|---|---|
| ![App](app/library.png) | ![Extension](recent.png) |

- The prompts on this device, with the time and whether they were finished. No filters and no pins: there are 50 at most, and the search finds them.

## Settings

| App | Extension |
|---|---|
| ![App](app/settings.png) | ![Extension](settings.png) |

- The text size is chosen with one press.
- **Sites** and **Shortcut** are new. What belongs to other parts of the app is not here.
- The group **Account** is only there when signing in is switched on. The packages for the stores do not have it until the website has its page for connecting (EXT-REQ-01). With somebody signed in: [settings-account.png](settings-account.png), and the question when they sign out: [settings-sign-out.png](settings-sign-out.png).

## Signing in

[sign-in.png](sign-in.png) comes when the server wants an account. The field of dots, the logo and the pill are the app's. The dots stand still. **Continue with Bedrock** opens the website, so there is no field for a mail address or a password.

[recent-account.png](recent-account.png): the prompts in the account stand below the ones on this device.

## Only in the extension

- [refused.png](refused.png): the server says that the text is not something to build. The app has this as well, but not in the pictures here.
- [interrupted.png](interrupted.png): the panel was closed while Bedrock was writing.
- [error-provider.png](error-provider.png), [error-quota.png](error-quota.png), [result-problem.png](result-problem.png): something did not work. The idea, the answers and the prompt are always kept.
- [result-stopped.png](result-stopped.png), [result-changed.png](result-changed.png), [result-changing.png](result-changing.png): a prompt that was stopped, one that was changed, and one that is being changed.
- [question-right-to-left.png](question-right-to-left.png), [result-right-to-left.png](result-right-to-left.png): an idea in Arabic. Its words start on the right, and the buttons stay where they are.
- [home-too-long.png](home-too-long.png), [home-ask-again.png](home-ask-again.png), [question-text-again.png](question-text-again.png): a text over the limit, an idea that was changed after the questions, and own words that are being changed.
