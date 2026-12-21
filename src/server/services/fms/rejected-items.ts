import { formatPrismaErrorCompact } from "~/utils/formatPrismaError";

/** One rejected row in an FMS write reply. `index` is the 1-based position in the request. */
export type RejectedItem = {
  index: number;
  id: string | null;
  message: string;
};

/**
 * The whole request is refused and nothing is written.
 * `message` names every rejected row and why, so the caller can read it without the `rejected` list.
 */
export class RejectedItemsError extends Error {
  readonly rejected: RejectedItem[];

  constructor(label: string, rejected: RejectedItem[]) {
    super(
      rejected
        .map((item) => {
          const who = item.id ? `${label} ${item.id}` : `${label} op positie ${item.index}`;
          return `${who} afgekeurd: ${item.message}`;
        })
        .join("; ")
    );
    this.name = "RejectedItemsError";
    this.rejected = rejected;
  }
}

export function throwIfRejected(label: string, rejected: RejectedItem[]): void {
  if (rejected.length > 0) throw new RejectedItemsError(label, rejected);
}

function prismaDetails(error: unknown): { code: string; blob: string } | null {
  if (error == null || typeof error !== "object" || !("code" in error)) return null;
  const code = (error as { code?: unknown }).code;
  if (typeof code !== "string" || !code.startsWith("P")) return null;
  const meta = (error as { meta?: { target?: unknown; modelName?: unknown } }).meta;
  const target = meta?.target;
  const targetText = Array.isArray(target)
    ? target.join(", ")
    : typeof target === "string"
      ? target
      : "";
  const model = typeof meta?.modelName === "string" ? meta.modelName : "";
  const message = error instanceof Error ? error.message : "";
  return { code, blob: `${model} ${targetText} ${message}` };
}

/** Text for `{ message, status: 0 }`. Validation text stays. A database error becomes a reason. */
export function fmsWriteErrorMessage(error: unknown): string {
  if (error instanceof RejectedItemsError) return error.message;

  const prisma = prismaDetails(error);
  if (prisma?.code === "P2002") {
    if (prisma.blob.includes("new_wachtrij_pasids") || prisma.blob.includes("new_wp_uk_transactionDate")) {
      return "Fietsregistratie afgekeurd: op hetzelfde moment is al een registratie opgeslagen voor deze stalling, pas en fiets. Het bericht zelf is geldig. Stuur het opnieuw.";
    }
    if (prisma.blob.includes("new_wachtrij_betalingen") || prisma.blob.includes("new_wb_bikeparkID")) {
      return "Opwaardering afgekeurd: op hetzelfde moment is al een opwaardering met hetzelfde bedrag en betaaltype voor deze pas opgeslagen. Het bericht zelf is geldig. Stuur het opnieuw.";
    }
    const constraint = prisma.blob.match(/constraint: `?([A-Za-z0-9_]+)`?/)?.[1];
    return `Afgekeurd: deze combinatie is al opgeslagen${constraint ? ` (${constraint})` : ""}.`;
  }
  if (prisma) return formatPrismaErrorCompact(error);

  if (error instanceof Error && error.message.trim()) {
    const message = error.message.trim();
    if (message.startsWith("Invalid `prisma.")) return formatPrismaErrorCompact(error);
    return message;
  }
  return "Afgekeurd";
}
