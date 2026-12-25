import { defineContentScript } from 'wxt/utils/define-content-script';
import { SITE_MATCHES } from '../../src/sites/hosts';

export default defineContentScript({
  matches: [...SITE_MATCHES],
  runAt: 'document_idle',
  main() {
    // The button comes in Phase 5
  },
});
