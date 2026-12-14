import type { CookiesOptions } from "next-auth";

/**
 * NextAuth's default names (`next-auth.session-token` and friends) are shared
 * by every Next.js app on the same host. Browsers ignore the port, so a
 * session on localhost:3000 is also sent to other local apps. These names
 * belong to this app only.
 */
const COOKIE_STEM = "veiligstallen";

type AuthCookieOptions = CookiesOptions[keyof CookiesOptions]["options"];

function cookieOptions(secure: boolean, maxAge?: number): AuthCookieOptions {
  return {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure,
    ...(maxAge === undefined ? {} : { maxAge }),
  };
}

export function useSecureAuthCookies(): boolean {
  return process.env.NEXTAUTH_URL?.startsWith("https://") ?? false;
}

export function authCookies(secure = useSecureAuthCookies()): CookiesOptions {
  const prefix = secure ? "__Secure-" : "";
  const hostPrefix = secure ? "__Host-" : "";
  return {
    sessionToken: {
      name: `${prefix}${COOKIE_STEM}.session-token`,
      options: cookieOptions(secure),
    },
    callbackUrl: {
      name: `${prefix}${COOKIE_STEM}.callback-url`,
      options: cookieOptions(secure),
    },
    csrfToken: {
      name: `${hostPrefix}${COOKIE_STEM}.csrf-token`,
      options: cookieOptions(secure),
    },
    pkceCodeVerifier: {
      name: `${prefix}${COOKIE_STEM}.pkce.code_verifier`,
      options: cookieOptions(secure, 60 * 15),
    },
    state: {
      name: `${prefix}${COOKIE_STEM}.state`,
      options: cookieOptions(secure, 60 * 15),
    },
    nonce: {
      name: `${prefix}${COOKIE_STEM}.nonce`,
      options: cookieOptions(secure),
    },
  };
}
