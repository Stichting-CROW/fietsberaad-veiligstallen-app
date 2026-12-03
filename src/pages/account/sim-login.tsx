import type { GetServerSideProps } from "next";
import { citizenCookieHeader, readSimLogin, signCitizenSession } from "~/modules/citizen-accounts/auth";
import { prisma } from "~/server/db";
import { isSimulationEmail, simAccountsMode, type SimAccountsMode } from "~/server/test-env/sim-accounts-policy";

type Props = { error: string };

const INVALID_LINK = "De link is ongeldig of verlopen. Open hem opnieuw vanuit de simulatie.";

export const getServerSideProps: GetServerSideProps<Props> = async (context) => {
  let mode: SimAccountsMode;
  try {
    mode = simAccountsMode();
  } catch {
    return { notFound: true };
  }
  const token = typeof context.query.token === "string" ? context.query.token : undefined;
  const session = readSimLogin(token);
  if (!session) return { props: { error: INVALID_LINK } };
  if (mode === "acceptance") {
    const account = await prisma.accounts.findUnique({
      where: { ID: session.accountId },
      select: { Email: true, account_type: true },
    });
    if (account?.account_type !== "USER" || !isSimulationEmail(account.Email)) {
      return { props: { error: INVALID_LINK } };
    }
  }
  context.res.setHeader("Set-Cookie", citizenCookieHeader(signCitizenSession(session.accountId)));
  const destination = `/account/abonnement?siteId=${encodeURIComponent(session.siteId)}`;
  return { redirect: { destination, permanent: false } };
};

export default function SimLoginPage({ error }: Props) {
  return (
    <main style={{ fontFamily: "sans-serif", maxWidth: 36 * 16, margin: "4rem auto", padding: "0 1rem" }}>
      <h1>Inloggen mislukt</h1>
      <p>{error}</p>
    </main>
  );
}
