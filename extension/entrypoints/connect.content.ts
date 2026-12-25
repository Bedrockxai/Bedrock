import { defineContentScript } from 'wxt/utils/define-content-script';
import { hearWebsite } from '../src/content/connect';

/** Only on the website's connect page, and only while a sign-in is waiting (src/auth/signIn.ts). It adds nothing to the page. */
export default defineContentScript({
  registration: 'runtime',
  matches: [],
  noScriptStartedPostMessage: true,
  main(ctx) {
    ctx.onInvalidated(hearWebsite());
  },
});
