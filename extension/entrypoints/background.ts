import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import { detectCapabilities, sidebarAction } from '../src/hosts/capabilities';

export default defineBackground(() => {
  browser.action.onClicked.addListener((tab) => {
    const opened = detectCapabilities().sidePanel ? browser.sidePanel.open({ windowId: tab.windowId }) : sidebarAction()?.open();
    opened?.catch((error: unknown) => console.error('The panel did not open', error));
  });
});
