import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readCitizenSession, readSimLogin, signAction, signCitizenSession, signPasswordReset, signSimLogin } from "./auth";
import { simulationPassEmail } from "./sim-login";

describe("simulation pass account", () => {
  it("builds a predictable email from a sleutelhanger", () => {
    assert.equal(simulationPassEmail("1234"), "pas000000001234@example.test");
    assert.equal(simulationPassEmail("000000001234"), "pas000000001234@example.test");
  });

  it("roundtrips a simulation login token and rejects a stale one", () => {
    process.env.NEXTAUTH_SECRET = "test-secret";
    const now = Date.parse("2026-12-03T09:00:00Z");
    const token = signSimLogin("ACCOUNT-1", "site-1", now);
    assert.deepEqual(readSimLogin(token, now + 1000), {
      accountId: "ACCOUNT-1",
      siteId: "site-1",
      purpose: "sim-login",
      exp: now + 1000 * 60 * 60 * 2,
    });
    assert.equal(readSimLogin(token, now + 1000 * 60 * 60 * 3), null);
    assert.equal(readSimLogin("nope", now), null);
  });

  it("accepts only a session token as the citizen cookie", () => {
    process.env.NEXTAUTH_SECRET = "test-secret";
    const now = Date.parse("2026-12-03T09:00:00Z");
    assert.equal(readCitizenSession(signCitizenSession("ACCOUNT-1", now), now)?.accountId, "ACCOUNT-1");
    assert.equal(readCitizenSession(signSimLogin("ACCOUNT-1", "site-1", now), now), null);
    assert.equal(
      readCitizenSession(signAction({ accountId: "ACCOUNT-1", action: "accept", targetId: "T-1" }, now), now),
      null
    );
    assert.equal(readCitizenSession(signPasswordReset("a@example.test", now), now), null);
  });
});
