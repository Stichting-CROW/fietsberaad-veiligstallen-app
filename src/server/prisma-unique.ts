/** Prisma P2002. `instanceof Prisma.PrismaClientKnownRequestError` fails in some Next bundles. */
export function isPrismaUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error != null &&
    "code" in error &&
    (error as { code?: unknown }).code === "P2002"
  );
}
