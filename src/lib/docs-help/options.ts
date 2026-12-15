export const DOC_HELP_SPECS = [
  {
    id: "fms-api-v4",
    label: "Open data en FMS",
    swaggerPath: "/docs/api/fms",
  },
  {
    id: "reporting-api-v4",
    label: "Rapportage",
    swaggerPath: "/docs/api/reporting/v4",
  },
  {
    id: "fms-api-migrate-v2",
    label: "Migratie V2 naar V4",
    swaggerPath: "/test/fms-api-docs-migrate-v2",
  },
  {
    id: "fms-api-migrate-v3",
    label: "Migratie V3 naar V4",
    swaggerPath: "/test/fms-api-docs-migrate-v3",
  },
  {
    id: "fms-api",
    label: "V2 en V3",
    swaggerPath: "/test/fms-api-docs",
  },
] as const;

export type DocSpecId = (typeof DOC_HELP_SPECS)[number]["id"];

export const HELP_PROVIDERS = [
  { id: "openai", label: "OpenAI", chatLabel: "ChatGPT", url: "https://chatgpt.com/" },
  { id: "google", label: "Google", chatLabel: "Gemini", url: "https://gemini.google.com/app" },
  { id: "anthropic", label: "Anthropic", chatLabel: "Claude", url: "https://claude.ai/new" },
] as const;

export type HelpProvider = (typeof HELP_PROVIDERS)[number]["id"];

export const DOCS_HELP_MAX_USER_CHARS = 2000;

export function isDocSpecId(value: string): value is DocSpecId {
  return DOC_HELP_SPECS.some((spec) => spec.id === value);
}

export function requireDocSpecId(value: string): DocSpecId {
  if (!isDocSpecId(value)) {
    throw new Error("unknown spec");
  }
  return value;
}

export function docHelpSpec(id: DocSpecId) {
  const spec = DOC_HELP_SPECS.find((item) => item.id === id);
  if (!spec) {
    throw new Error("unknown spec");
  }
  return spec;
}

export function isHelpProvider(value: string): value is HelpProvider {
  return HELP_PROVIDERS.some((provider) => provider.id === value);
}
