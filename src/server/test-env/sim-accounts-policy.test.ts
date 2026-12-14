import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { TestEnvError } from "./guard";
import { isSimulationEmail, simAccountsMode } from "./sim-accounts-policy";

const ACC_DB = "mysql://u:p@10.132.28.68:3306/veiligstallen";
const env = (vars: Record<string, string>) => vars as unknown as NodeJS.ProcessEnv;

describe("sim accounts policy", () => {
  it("never allows production, even with the flag", () => {
    assert.throws(
      () => simAccountsMode(env({ NEXT_PUBLIC_APP_ENV: "production", SIM_ACCOUNTS_ENABLED: "1", DATABASE_URL: ACC_DB })),
      TestEnvError,
    );
  });

  it("needs the flag on acceptance", () => {
    assert.throws(
      () => simAccountsMode(env({ NEXT_PUBLIC_APP_ENV: "acceptance", DATABASE_URL: ACC_DB })),
      TestEnvError,
    );
    assert.equal(
      simAccountsMode(env({ NEXT_PUBLIC_APP_ENV: "acceptance", SIM_ACCOUNTS_ENABLED: "1", DATABASE_URL: ACC_DB })),
      "acceptance",
    );
  });

  it("falls back to the acc_docker guard without an app env", () => {
    assert.throws(
      () => simAccountsMode(env({ SIM_ACCOUNTS_ENABLED: "1", DATABASE_URL: ACC_DB })),
      TestEnvError,
    );
  });

  it("recognises simulation emails only", () => {
    assert.equal(isSimulationEmail("pas000000001234@example.test"), true);
    assert.equal(isSimulationEmail(" Pas1@Example.Test "), true);
    assert.equal(isSimulationEmail("jan@example.test.nl"), false);
    assert.equal(isSimulationEmail("jan@gmail.com"), false);
    assert.equal(isSimulationEmail(null), false);
  });
});
