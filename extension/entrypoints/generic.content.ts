import { defineContentScript } from 'wxt/utils/define-content-script';
import { serve } from '../src/content/serve';
import { generic } from '../src/sites/generic';
import { FieldRuntime } from '../src/sites/runtime';

/** For pages that are not one of the five sites. Put in only after the person asked for it, and it adds nothing to the page. */
export default defineContentScript({
  registration: 'runtime',
  matches: [],
  noScriptStartedPostMessage: true,
  main(ctx) {
    ctx.onInvalidated(serve(new FieldRuntime(generic)));
  },
});
