import { defineContentScript } from 'wxt/utils/define-content-script';
import { checkPage } from '../src/check/page';

/** Tries Bedrock on the page it is put into, and answers with what it saw. Only in the check build (docs/TEST_MATRIX.md). */
export default defineContentScript({
  registration: 'runtime',
  matches: [],
  noScriptStartedPostMessage: true,
  main: () => checkPage(),
});
