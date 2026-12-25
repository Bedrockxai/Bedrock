import Settings from '../screens/Settings';
import { Overlays } from './Overlays';

/** The settings on a page of their own, opened from the browser's list of extensions. */
export function SettingsPage() {
  return (
    <>
      <Settings />
      <Overlays />
    </>
  );
}
