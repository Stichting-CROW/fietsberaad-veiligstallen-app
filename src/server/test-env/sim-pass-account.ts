import type { NextApiRequest } from "next";
import { prisma } from "~/server/db";
import { hashPassword, signSimLogin, verifyPassword } from "~/modules/citizen-accounts/auth";
import { AccountError, councilAccountId, linkPass, registerAccount } from "~/modules/citizen-accounts/service";
import { simulationPassEmail, sleutelhangerId } from "~/modules/citizen-accounts/sim-login";
import { TEST_LOGIN_PASSWORD } from "~/server/test-env/anonymize";
import { TestEnvError } from "~/server/test-env/guard";
import { isSimulationEmail, SIM_EMAIL_DOMAIN, simAccountsMode, type SimAccountsMode } from "~/server/test-env/sim-accounts-policy";
import { assertLocationInCity } from "~/server/services/fms/fms-v3-protected-reads";
import { siteOrigin } from "~/utils/server/site-origin";

export type SimPassAccountAction = "status" | "create" | "link";

export type SimPassAccountView = {
  linked: boolean;
  email: string | null;
  password: string | null;
  loginUrl: string | null;
  suggestedEmail: string;
};

type Owner = { id: string; email: string; passwordHash: string | null };

function fail(message: string): never {
  throw new AccountError(message);
}

async function stallingSiteId(citycode: string, locationId: string): Promise<string> {
  await assertLocationInCity(locationId, citycode);
  const stalling = await prisma.fietsenstallingen.findFirst({
    where: { StallingsID: locationId, Status: "1" },
    select: { SiteID: true },
  });
  if (!stalling?.SiteID) fail("Deze stalling heeft geen gemeente");
  return stalling.SiteID;
}

async function topAccount(passAccountId: string | null): Promise<Owner | null> {
  if (!passAccountId) return null;
  const link = await prisma.gemeenteaccounts.findUnique({
    where: { ID: passAccountId },
    select: { AccountID: true },
  });
  const id = link?.AccountID ?? passAccountId;
  const account = await prisma.accounts.findUnique({
    where: { ID: id },
    select: { ID: true, Email: true, account_type: true, EncryptedPassword: true },
  });
  if (!account?.Email || account.account_type === "SYSTEM" || account.account_type === "DELETED") return null;
  return { id: account.ID, email: account.Email, passwordHash: account.EncryptedPassword };
}

async function linkedUser(pasId: string): Promise<Owner | null> {
  const bare = String(Number(pasId));
  const rows = await prisma.accounts_pasids.findMany({
    where: { PasID: { in: [...new Set([pasId, bare])] }, Pastype: "sleutelhanger" },
    select: { AccountID: true },
  });
  const owners = new Map<string, Owner>();
  for (const row of rows) {
    const owner = await topAccount(row.AccountID);
    if (owner) owners.set(owner.id, owner);
  }
  if (owners.size > 1) fail("Deze pas is aan meerdere accounts gekoppeld");
  return [...owners.values()][0] ?? null;
}

async function knownPassword(owner: Owner): Promise<string | null> {
  if (!isSimulationEmail(owner.email)) return null;
  return (await verifyPassword(TEST_LOGIN_PASSWORD, owner.passwordHash)) ? TEST_LOGIN_PASSWORD : null;
}

async function present(
  owner: Owner,
  siteId: string,
  origin: string,
  suggestedEmail: string,
  mode: SimAccountsMode,
): Promise<SimPassAccountView> {
  if (mode === "acceptance" && !isSimulationEmail(owner.email)) {
    return { linked: true, email: null, password: null, loginUrl: null, suggestedEmail };
  }
  const token = signSimLogin(owner.id, siteId);
  return {
    linked: true,
    email: owner.email,
    password: await knownPassword(owner),
    loginUrl: `${origin}/account/sim-login?token=${encodeURIComponent(token)}`,
    suggestedEmail,
  };
}

async function ensureSimulationAccount(email: string, pasId: string, siteId: string): Promise<string> {
  const existing = await prisma.accounts.findFirst({ where: { Email: email } });
  if (!existing || existing.account_type === "DELETED") {
    const created = await registerAccount({ email, password: TEST_LOGIN_PASSWORD, nieuwsbrief: false, siteId });
    await prisma.accounts.update({
      where: { ID: created.accountId },
      data: { FirstName: "Simulatie", LastName: pasId },
    });
    return created.accountId;
  }
  if (existing.account_type !== "USER") fail("Dit e-mailadres hoort niet bij een eindgebruikersaccount");
  await prisma.accounts.update({
    where: { ID: existing.ID },
    data: { EncryptedPassword: await hashPassword(TEST_LOGIN_PASSWORD), Status: "1" },
  });
  await councilAccountId(existing.ID, siteId);
  return existing.ID;
}

export async function simulationPassAccount(
  input: {
    action: SimPassAccountAction;
    citycode: string;
    locationId: string;
    passCode: string;
    email?: string;
    origin: string;
  },
): Promise<SimPassAccountView> {
  const mode = simAccountsMode();
  let pasId: string;
  try {
    pasId = sleutelhangerId(input.passCode);
  } catch (error) {
    fail(error instanceof Error ? error.message : "Ongeldige sleutelhanger");
  }
  const suggestedEmail = simulationPassEmail(pasId);
  const siteId = await stallingSiteId(input.citycode, input.locationId);
  const owner = await linkedUser(pasId);

  if (input.action === "status") {
    if (!owner) return { linked: false, email: null, password: null, loginUrl: null, suggestedEmail };
    return present(owner, siteId, input.origin, suggestedEmail, mode);
  }

  if (input.action === "create") {
    if (owner) {
      if (isSimulationEmail(owner.email)) {
        const passwordHash = await hashPassword(TEST_LOGIN_PASSWORD);
        await prisma.accounts.update({
          where: { ID: owner.id },
          data: { EncryptedPassword: passwordHash },
        });
        owner.passwordHash = passwordHash;
      }
      return present(owner, siteId, input.origin, suggestedEmail, mode);
    }
    const accountId = await ensureSimulationAccount(suggestedEmail, pasId, siteId);
    await linkPass(accountId, { pasId, pasType: "sleutelhanger", siteId });
    const created = await linkedUser(pasId);
    if (!created) fail("Het account is aangemaakt, maar de pas is niet gekoppeld");
    return present(created, siteId, input.origin, suggestedEmail, mode);
  }

  const email = input.email?.trim() ?? "";
  if (!email.includes("@")) fail("Vul een e-mailadres in");
  if (mode === "acceptance" && !isSimulationEmail(email)) {
    fail(`Op acceptatie kan alleen een ${SIM_EMAIL_DOMAIN}-account gekoppeld worden`);
  }
  const account = await prisma.accounts.findFirst({
    where: { Email: email, account_type: "USER" },
    select: { ID: true },
  });
  if (!account) fail("Geen account met dit e-mailadres");
  if (owner && owner.id !== account.ID) fail("Deze pas is al gekoppeld aan een ander account");
  if (!owner) await linkPass(account.ID, { pasId, pasType: "sleutelhanger", siteId });
  const linked = await linkedUser(pasId);
  if (!linked) fail("De pas is niet gekoppeld");
  return present(linked, siteId, input.origin, suggestedEmail, mode);
}

export function simulationPassAccountError(error: unknown): { status: number; message: string } {
  if (error instanceof TestEnvError) return { status: 403, message: error.message };
  if (error instanceof AccountError) return { status: 400, message: error.message };
  if (error instanceof Error && /^(Stalling|Locatie|Gemeente)/.test(error.message)) {
    return { status: 400, message: error.message };
  }
  return { status: 400, message: "Account koppelen mislukt" };
}

export function simulationRequestOrigin(req: NextApiRequest): string {
  return siteOrigin(req);
}
