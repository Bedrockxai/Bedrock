/** Set at build time in wxt.config.ts. Nothing here is secret. */
declare const __API_ORIGIN__: string;
declare const __SIGN_IN__: boolean;
declare const __TEST_BUILD__: boolean;
declare const __CHECK_BUILD__: boolean;

/** Where the server lives. Store builds always use the real address. */
export const API_ORIGIN: string = __API_ORIGIN__;
/** Off until the website's connect page is live (docs/BACKEND_REQUESTS.md, EXT-REQ-01). */
export const SIGN_IN: boolean = __SIGN_IN__;
/** Only true in the build that the browser tests load. */
export const TEST_BUILD: boolean = __TEST_BUILD__;
/** Only true in the build that a person uses to try real sites (docs/TEST_MATRIX.md). */
export const CHECK_BUILD: boolean = __CHECK_BUILD__;

export const WEB_ORIGIN = 'https://bedrockxai.com';
/** The page of the website where the person connects the extension to their account (docs/ADR-001-sign-in.md). */
export const CONNECT_PAGE = `${API_ORIGIN}/extension/connect`;
/** The whole address has to fit. Other pages of the website, and other websites, have no say in signing in. */
export function isConnectPage(address: string): boolean {
  if (!URL.canParse(address)) return false;
  const { origin, pathname } = new URL(address);
  return origin + pathname === CONNECT_PAGE;
}
export const SUPPORT_MAIL = 'bedrockofficialpage@gmail.com';
export const SOURCE_URL = 'https://github.com/Bedrockxai/Bedrock';
