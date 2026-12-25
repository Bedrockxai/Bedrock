import { App } from './App';
import { boot } from './boot';
import { mount } from './mount';
import { AppContext, type Drawer, type Host } from './useApp';

/** Starts the panel, wherever it is shown. */
export const start = (host: Host, drawer?: Drawer) =>
  mount(async () => (
    <AppContext value={await boot(host, drawer)}>
      <App />
    </AppContext>
  ));
