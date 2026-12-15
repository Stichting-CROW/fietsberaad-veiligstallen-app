import React, { useState } from "react";
import ApiHelpDialog from "~/components/docs/ApiHelpDialog";
import { isDocSpecId, type DocSpecId } from "~/lib/docs-help/options";

export const API_DOCS_NAV = [
  { href: "/docs/api", label: "Overzicht" },
  { href: "/docs/api/fms", label: "Open data en FMS" },
  { href: "/docs/api/reporting/v4", label: "Rapportage" },
  { href: "/docs/api/migratie", label: "Migratie" },
] as const;

const DEFAULT_HELP_SPECS: DocSpecId[] = ["fms-api-v4", "reporting-api-v4"];

type ApiDocsNavProps = {
  activeHref?: string;
  children?: React.ReactNode;
  helpSpecIds?: readonly string[];
};

const ApiDocsNav: React.FC<ApiDocsNavProps> = ({ activeHref, children, helpSpecIds }) => {
  const [helpOpen, setHelpOpen] = useState(false);
  const specIds = (helpSpecIds?.length ? helpSpecIds : DEFAULT_HELP_SPECS).filter(isDocSpecId);
  const dialogSpecs = specIds.length > 0 ? specIds : DEFAULT_HELP_SPECS;

  return (
    <>
      <nav className="px-4 py-3 border-b bg-white flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        {API_DOCS_NAV.map((item) => {
          const active = item.href === activeHref;
          return (
            <a
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={active ? "font-semibold text-gray-900" : "text-blue-700 hover:underline"}
            >
              {item.label}
            </a>
          );
        })}
        {children}
        <button
          type="button"
          onClick={() => setHelpOpen(true)}
          className="ml-auto rounded border border-blue-700 px-2 py-0.5 text-blue-700 hover:bg-blue-50"
        >
          Help mij
        </button>
      </nav>
      {helpOpen && <ApiHelpDialog specIds={dialogSpecs} onClose={() => setHelpOpen(false)} />}
    </>
  );
};

export default ApiDocsNav;
