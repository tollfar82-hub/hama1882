import { OAUTH_STATE_COOKIE } from "@shared/const";

export function createOAuthStateCookie(nonce: string): string {
  return `${OAUTH_STATE_COOKIE}=${nonce}; Path=/; Max-Age=600; SameSite=Lax; Secure`;
}
