import { assertTargetDatabase, TestEnvError } from "./guard";

/**
 * Where the stalling simulation may create, link and log in citizen accounts.
 * - "local": the acc_docker test database (assertTargetDatabase). Any account.
 * - "acceptance": Azure acceptance with SIM_ACCOUNTS_ENABLED=1. Only @example.test accounts,
 *   because acceptance holds a copy of production users.
 * Production never qualifies.
 */
export type SimAccountsMode = "local" | "acceptance";

export const SIM_EMAIL_DOMAIN = "@example.test";

export function simAccountsMode(env: NodeJS.ProcessEnv = process.env): SimAccountsMode {
  if (env.NEXT_PUBLIC_APP_ENV === "production") {
    throw new TestEnvError("De simulatie-accounts zijn niet beschikbaar op productie");
  }
  if (env.NEXT_PUBLIC_APP_ENV === "acceptance") {
    if (env.SIM_ACCOUNTS_ENABLED !== "1") {
      throw new TestEnvError("De simulatie-accounts staan uit op acceptatie (SIM_ACCOUNTS_ENABLED=1)");
    }
    return "acceptance";
  }
  assertTargetDatabase(env.DATABASE_URL, env.PROD_DATABASE_URL);
  return "local";
}

export function isSimulationEmail(email: string | null | undefined): boolean {
  return !!email && email.trim().toLowerCase().endsWith(SIM_EMAIL_DOMAIN);
}
