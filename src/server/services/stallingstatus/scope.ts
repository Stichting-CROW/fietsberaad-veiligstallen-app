import type { Session } from "next-auth";
import type { Prisma } from "~/generated/prisma-client";
import { VSContactItemType } from "~/types/contacts";
import { VSSecurityTopic } from "~/types/securityprofile";
import { userHasRight } from "~/types/utils";
import { getOrganisationTypeByID, validateUserSession } from "~/utils/server/database-tools";

/** Same split as reports/controles: Fietsberaad, exploitant, every other organisation as gemeente. */
export type StallingstatusScope =
  | { kind: "fietsberaad" }
  | { kind: "exploitant"; contactId: string }
  | { kind: "gemeente"; contactId: string };

export async function resolveStallingstatusScope(
  session: Session | null,
): Promise<{ scope: StallingstatusScope } | { error: string; status: number }> {
  if (!session?.user) return { error: "Niet ingelogd", status: 401 };

  const profile = session.user.securityProfile;
  if (
    !userHasRight(profile, VSSecurityTopic.rapportages) &&
    !userHasRight(profile, VSSecurityTopic.fietsberaad_superadmin)
  ) {
    return { error: "Geen toegang", status: 403 };
  }

  const validation = await validateUserSession(session);
  if ("error" in validation) return { error: validation.error, status: validation.status };

  const contactId = validation.activeContactId;
  if (!contactId) return { error: "Geen actieve organisatie", status: 403 };
  if (contactId === "1") return { scope: { kind: "fietsberaad" } };
  if ((await getOrganisationTypeByID(contactId)) === VSContactItemType.Exploitant) {
    return { scope: { kind: "exploitant", contactId } };
  }
  return { scope: { kind: "gemeente", contactId } };
}

export function stallingWhereForScope(scope: StallingstatusScope): Prisma.fietsenstallingenWhereInput {
  const base: Prisma.fietsenstallingenWhereInput = { StallingsID: { not: null } };
  if (scope.kind === "exploitant") return { ...base, ExploitantID: scope.contactId };
  if (scope.kind === "gemeente") return { ...base, SiteID: scope.contactId };
  return base;
}
