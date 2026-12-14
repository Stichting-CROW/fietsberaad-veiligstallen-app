import React from "react";

export const API_DOCS_NAV = [
  { href: "/docs/api", label: "Overzicht" },
  { href: "/docs/api/fms", label: "Open data en FMS" },
  { href: "/docs/api/reporting/v4", label: "Rapportage" },
  { href: "/docs/api/migratie", label: "Migratie" },
] as const;

type ApiDocsNavProps = {
  activeHref?: string;
  children?: React.ReactNode;
};

const ApiDocsNav: React.FC<ApiDocsNavProps> = ({ activeHref, children }) => {
  return (
    <nav className="px-4 py-3 border-b bg-white flex flex-wrap gap-x-4 gap-y-1 text-sm">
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
    </nav>
  );
};

export default ApiDocsNav;
