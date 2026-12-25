import { defineContentScript } from 'wxt/utils/define-content-script';
import { serve } from '../../src/content/serve';
import { runOnSite } from '../../src/content/site';
import { SITE_MATCHES } from '../../src/sites/hosts';
import { adapterFor } from '../../src/sites/registry';
import { FieldRuntime } from '../../src/sites/runtime';

export default defineContentScript({
  matches: SITE_MATCHES,
  runAt: 'document_idle',
  // The page's own scripts have no need to hear that we are here
  noScriptStartedPostMessage: true,
  main(ctx) {
    const adapter = adapterFor(location.href);
    const runtime = new FieldRuntime(adapter);
    ctx.onInvalidated(serve(runtime));
    ctx.onInvalidated(runOnSite(adapter, runtime, () => ctx.isValid));
  },
});
