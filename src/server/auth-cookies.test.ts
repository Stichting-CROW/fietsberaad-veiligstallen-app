import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { authCookies } from "./auth-cookies";

describe("auth cookies", () => {
  it("does not use the NextAuth default names", () => {
    for (const secure of [false, true]) {
      const cookies = authCookies(secure);
      for (const cookie of Object.values(cookies)) {
        assert.equal(cookie.name.includes("next-auth"), false, cookie.name);
        assert.match(cookie.name, /veiligstallen\./);
        assert.equal(cookie.options.secure, secure);
        assert.equal(cookie.options.httpOnly, true);
        assert.equal(cookie.options.path, "/");
        assert.equal(cookie.options.sameSite, "lax");
        assert.equal(cookie.options.domain, undefined);
      }
    }
  });

  it("uses the secure prefixes only on https", () => {
    const local = authCookies(false);
    assert.equal(local.sessionToken.name, "veiligstallen.session-token");
    assert.equal(local.csrfToken.name, "veiligstallen.csrf-token");

    const hosted = authCookies(true);
    assert.equal(hosted.sessionToken.name, "__Secure-veiligstallen.session-token");
    assert.equal(hosted.callbackUrl.name, "__Secure-veiligstallen.callback-url");
    assert.equal(hosted.csrfToken.name, "__Host-veiligstallen.csrf-token");
    assert.equal(hosted.pkceCodeVerifier.name, "__Secure-veiligstallen.pkce.code_verifier");
    assert.equal(hosted.state.name, "__Secure-veiligstallen.state");
    assert.equal(hosted.nonce.name, "__Secure-veiligstallen.nonce");
  });
});
