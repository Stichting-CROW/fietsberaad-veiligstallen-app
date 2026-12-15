import { buildDocsHelpCatalog } from "./catalog";
import { docHelpSpec, type DocSpecId } from "./options";

/** Relative docs path. No host: a chat site cannot open the acceptance hostname. */
export function docsHelpSwaggerUrl(specId: DocSpecId): string {
  const path = docHelpSpec(specId).swaggerPath;
  return path.startsWith("/docs/api") ? path : "/docs/api/migratie";
}

export function docsHelpOpenApiUrl(specId: DocSpecId): string {
  return `/api/openapi/${specId}`;
}

export function docsHelpPrompt(question: string, specId: DocSpecId): string {
  return [
    "Je beantwoordt een vraag over de VeiligStallen-API.",
    "De specificatie staat hieronder in deze prompt. Haal de documentatiepagina en de OpenAPI-URL niet op via HTTP; die zijn vanaf jouw kant niet bereikbaar.",
    "Gebruik alleen deze specificatie. Verzin geen endpoints, paden of velden.",
    "Noem de HTTP-methode en het API-pad (zoals /api/fms/... of /api/reporting/...). De documentatiepagina is geen API-endpoint.",
    "Schrijf geen programmacode tot ik daarom vraag.",
    "Sluit je uitleg af met de vraag of ik voorbeeldcode wil, en in welke taal.",
    "Schrijf pas code nadat ik ja zeg.",
    "",
    `Documentatiepagina op deze site, niet ophalen: ${docsHelpSwaggerUrl(specId)}`,
    `OpenAPI JSON op deze site, niet ophalen: ${docsHelpOpenApiUrl(specId)}`,
    "",
    "Specificatie:",
    buildDocsHelpCatalog(specId),
    "",
    "Vraag:",
    question.trim(),
  ].join("\n");
}
