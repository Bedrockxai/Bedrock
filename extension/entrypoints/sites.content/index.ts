import { defineContentScript } from 'wxt/utils/define-content-script';
import { serve } from '../../src/content/serve';
import { SITE_MATCHES } from '../../src/sites/hosts';
import { adapterFor } from '../../src/sites/registry';
import { FieldRuntime } from '../../src/sites/runtime';

export default defineContentScript({
  matches: SITE_MATCHES,
  runAt: 'document_idle',
  main(ctx) {
    ctx.onInvalidated(serve(new FieldRuntime(adapterFor(location.href))));
  },
});
