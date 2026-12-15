import React, { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";

import "swagger-ui-react/swagger-ui.css";
import ApiDocsNav from "./ApiDocsNav";
import { searchOpenApi, type OpenApiDocument } from "./openapi-search";

const SwaggerUI = dynamic(() => import("swagger-ui-react"), { ssr: false });

const ACTIVE_BY_SPEC: Record<string, string> = {
  "/api/openapi/fms-api-v4": "/docs/api/fms",
  "/api/openapi/reporting-api-v4": "/docs/api/reporting/v4",
  "/api/openapi/fms-api-migrate-v2": "/docs/api/migratie",
  "/api/openapi/fms-api-migrate-v3": "/docs/api/migratie",
  "/api/openapi/fms-api": "/docs/api/migratie",
};

type FmsSwaggerDocsProps = {
  specUrl: string;
};

const specSlugFromUrl = (specUrl: string) => {
  const name = specUrl.replace(/^\/api\/openapi\//, "");
  return name === "fms-api" ? "fms-api-v2-v3" : name;
};

type DocsManifest = {
  generatedAt?: string;
  files?: Record<string, { md?: boolean; pdf?: boolean }>;
};

const FmsSwaggerDocs: React.FC<FmsSwaggerDocsProps> = ({ specUrl }) => {
  const [spec, setSpec] = useState<OpenApiDocument | null>(null);
  const [query, setQuery] = useState("");
  const [manifest, setManifest] = useState<DocsManifest | null>(null);
  const specSlug = specSlugFromUrl(specUrl);
  const cacheBust = manifest?.generatedAt
    ? `?v=${encodeURIComponent(manifest.generatedAt)}`
    : "";
  const fileMeta = manifest?.files?.[specSlug];
  const hasMarkdown = Boolean(fileMeta?.md);
  const hasPdf = Boolean(fileMeta?.pdf);

  useEffect(() => {
    document.documentElement.classList.add("swagger-docs-page");
    document.body.classList.add("swagger-docs-page");
    return () => {
      document.documentElement.classList.remove("swagger-docs-page");
      document.body.classList.remove("swagger-docs-page");
    };
  }, []);

  useEffect(() => {
    fetch(specUrl)
      .then((r) => r.json())
      .then(setSpec)
      .catch(console.error);
  }, [specUrl]);

  useEffect(() => {
    let cancelled = false;
    fetch("/api-docs/manifest.json", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: DocsManifest | null) => {
        if (!cancelled) setManifest(data);
      })
      .catch(() => {
        if (!cancelled) setManifest(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const search = useMemo(
    () => (spec ? searchOpenApi(spec, query) : null),
    [spec, query]
  );
  const searching = query.trim().length >= 2;

  if (!spec || !search) {
    return (
      <div className="container mx-auto px-4 py-8">
        <p>Laden...</p>
      </div>
    );
  }

  return (
    <div className="swagger-docs-container">
      <ApiDocsNav
        activeHref={ACTIVE_BY_SPEC[specUrl]}
        helpSpecIds={[specUrl.replace(/^\/api\/openapi\//, "")]}
      >
        {hasMarkdown && (
          <>
            <span className="text-gray-300">|</span>
            <a href={`/api-docs/${specSlug}.md${cacheBust}`} className="text-blue-700 hover:underline">
              Markdown
            </a>
          </>
        )}
        {hasPdf && (
          <a href={`/api-docs/${specSlug}.pdf${cacheBust}`} className="text-blue-700 hover:underline">
            PDF
          </a>
        )}
      </ApiDocsNav>
      <div className="px-4 py-3 border-b bg-white">
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Zoek, bijvoorbeeld checkintype"
          aria-label="Zoek in paden en schema's"
          className="w-full max-w-lg rounded border border-gray-300 px-3 py-1.5 text-sm"
        />
        {searching && search.hits.length === 0 && (
          <p className="mt-2 text-sm text-gray-600">Geen resultaten voor &quot;{query.trim()}&quot;.</p>
        )}
        {searching && search.hits.length > 0 && (
          <ul className="mt-2 max-h-52 overflow-auto text-sm">
            {search.hits.map((hit) => (
              <li key={hit.id} className="py-1">
                <a href={hit.hash} className="font-medium text-blue-700 hover:underline">
                  {hit.title}
                </a>
                {hit.detail ? <span className="text-gray-600"> — {hit.detail}</span> : null}
              </li>
            ))}
          </ul>
        )}
      </div>
      <SwaggerUI
        key={searching ? "search" : "browse"}
        spec={search.spec}
        docExpansion={searching ? "list" : "none"}
        defaultModelsExpandDepth={1}
        defaultModelExpandDepth={searching ? 2 : 1}
        deepLinking
      />
    </div>
  );
};

export default FmsSwaggerDocs;
