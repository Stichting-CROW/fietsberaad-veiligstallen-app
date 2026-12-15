import fmsSpec from "~/lib/openapi/fms-api.json";
import fmsMigrateV2 from "~/lib/openapi/fms-api-migrate-v2.json";
import fmsMigrateV3 from "~/lib/openapi/fms-api-migrate-v3.json";
import fmsV4 from "~/lib/openapi/fms-api-v4.json";
import reportingV4 from "~/lib/openapi/reporting-api-v4.json";
import type { DocSpecId } from "./options";

const DESCRIPTION_MAX = 12000;
const OPERATION_DESCRIPTION_MAX = 240;
const METHODS = ["get", "post", "put", "patch", "delete"] as const;

type Json = Record<string, unknown>;

type OpenApiDocument = {
  info?: { title?: string; description?: string };
  servers?: { url?: string }[];
  security?: unknown[];
  paths?: Record<string, Json | undefined>;
  components?: { parameters?: Record<string, Json | undefined> };
};

const DOCUMENTS: Record<DocSpecId, OpenApiDocument> = {
  "fms-api-v4": fmsV4 as OpenApiDocument,
  "reporting-api-v4": reportingV4 as OpenApiDocument,
  "fms-api-migrate-v2": fmsMigrateV2 as OpenApiDocument,
  "fms-api-migrate-v3": fmsMigrateV3 as OpenApiDocument,
  "fms-api": fmsSpec as OpenApiDocument,
};

function isRecord(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function clip(text: string, max: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= max) return trimmed;
  return `${trimmed.slice(0, max - 1)}…`;
}

function oneLine(value: unknown, max: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const line = value.replace(/\s+/g, " ").trim();
  if (!line) return undefined;
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

function joinBase(base: string, path: string): string {
  const right = path.startsWith("/") ? path : `/${path}`;
  return `${base.replace(/\/$/, "")}${right}`;
}

type NamedParam = { name: string; where?: string; required: boolean };

function resolveParameter(param: unknown, components: OpenApiDocument["components"]): NamedParam | null {
  if (!isRecord(param)) return null;
  const source =
    typeof param.$ref === "string"
      ? components?.parameters?.[param.$ref.split("/").pop() ?? ""]
      : param;
  if (!isRecord(source) || typeof source.name !== "string") {
    if (typeof param.$ref === "string") {
      const key = param.$ref.split("/").pop();
      return key ? { name: key, required: false } : null;
    }
    return null;
  }
  return {
    name: source.name,
    where: typeof source.in === "string" ? source.in : undefined,
    required: source.required === true,
  };
}

function formatParam(param: NamedParam): string {
  const place = param.where ? ` (${param.where}${param.required ? ", verplicht" : ""})` : "";
  return `${param.name}${place}`;
}

function bodyFields(schema: unknown): string[] {
  if (!isRecord(schema)) return [];
  if (Array.isArray(schema.oneOf)) return schema.oneOf.flatMap((item) => bodyFields(item));
  if (Array.isArray(schema.allOf)) return schema.allOf.flatMap((item) => bodyFields(item));
  if (typeof schema.$ref === "string") {
    const name = schema.$ref.split("/").pop();
    return name ? [name] : [];
  }
  if (!isRecord(schema.properties)) return [];
  const required = new Set(
    Array.isArray(schema.required)
      ? schema.required.filter((item): item is string => typeof item === "string")
      : []
  );
  return Object.keys(schema.properties).map((name) => (required.has(name) ? `${name} (verplicht)` : name));
}

function operationBody(operation: Json): string | undefined {
  if (!isRecord(operation.requestBody) || !isRecord(operation.requestBody.content)) return undefined;
  const json = operation.requestBody.content["application/json"];
  if (!isRecord(json)) return undefined;
  const fields = bodyFields(json.schema);
  return fields.length > 0 ? `body: ${fields.join(", ")}` : undefined;
}

function needsAuth(operation: Json, document: OpenApiDocument): boolean {
  if (Array.isArray(operation.security)) return operation.security.length > 0;
  return Array.isArray(document.security) && document.security.length > 0;
}

export function buildDocsHelpCatalog(specId: DocSpecId): string {
  const document = DOCUMENTS[specId];
  const title = document.info?.title?.trim() || specId;
  const base = document.servers?.find((server) => server.url)?.url?.trim() || "";
  const lines: string[] = [`Titel: ${title}`];
  if (base) lines.push(`Basispad: ${base}`);

  const description = document.info?.description ? clip(document.info.description, DESCRIPTION_MAX) : "";
  if (description) lines.push("", "Beschrijving:", description);

  const endpoints: string[] = [];
  for (const [path, item] of Object.entries(document.paths ?? {})) {
    if (!isRecord(item)) continue;
    for (const method of METHODS) {
      const operation = item[method];
      if (!isRecord(operation)) continue;
      const summary = oneLine(operation.summary, 180) ?? "(geen samenvatting)";
      const fullPath = base ? joinBase(base, path) : path;
      const access = needsAuth(operation, document) ? "met authenticatie" : "zonder login";
      endpoints.push(`${method.toUpperCase()} ${fullPath} — ${summary} — ${access}`);

      const params = Array.isArray(operation.parameters)
        ? operation.parameters
            .map((param) => resolveParameter(param, document.components))
            .filter((param): param is NamedParam => param !== null)
        : [];
      const details = params.map(formatParam);
      const body = operationBody(operation);
      if (body) details.push(body);
      if (details.length > 0) endpoints.push(`  parameters: ${details.join(", ")}`);

      const extra = oneLine(operation.description, OPERATION_DESCRIPTION_MAX);
      if (extra && extra !== summary) endpoints.push(`  ${extra}`);
    }
  }

  if (endpoints.length > 0) lines.push("", "Endpoints:", ...endpoints);
  return lines.join("\n");
}
