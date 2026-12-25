import { SettingsPage } from '../../src/app/SettingsPage';
import { bootSettings } from '../../src/app/boot';
import { mount } from '../../src/app/mount';
import { AppContext } from '../../src/app/useApp';

void mount(async () => (
  <AppContext value={await bootSettings()}>
    <SettingsPage />
  </AppContext>
));
