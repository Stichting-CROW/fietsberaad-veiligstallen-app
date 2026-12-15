import React, { useEffect } from "react";
import Head from "next/head";
import ApiDocsNav from "~/components/test/ApiDocsNav";

const ApiDocsMigrationPage: React.FC = () => {
  useEffect(() => {
    document.documentElement.classList.add("swagger-docs-page");
    document.body.classList.add("swagger-docs-page");
    return () => {
      document.documentElement.classList.remove("swagger-docs-page");
      document.body.classList.remove("swagger-docs-page");
    };
  }, []);

  return (
    <div className="swagger-docs-container bg-white min-h-screen">
      <Head>
        <title>Migratie API VeiligStallen</title>
      </Head>
      <ApiDocsNav
        activeHref="/docs/api/migratie"
        helpSpecIds={["fms-api-migrate-v2", "fms-api-migrate-v3", "fms-api", "fms-api-v4"]}
      />
      <main className="mx-auto max-w-3xl px-4 py-8 text-gray-900 leading-relaxed">
        <h1 className="text-2xl font-semibold">Migratie</h1>
        <p className="mt-4">
          Nieuwe integraties gebruiken v4:{" "}
          <a href="/docs/api/fms" className="text-blue-700 hover:underline">
            open data en FMS
          </a>
          . Bestaande koppelingen op v2 of v3 stappen over via de pagina&apos;s hieronder.
          Daar staat per endpoint het oude en het nieuwe pad.
        </p>

        <h2 className="mt-8 text-xl font-semibold">V2 naar V4</h2>
        <p className="mt-3">
          V2 gebruikt <code>/REST/v1/...</code> en <code>/v2/REST/...</code>, vaak met
          hoofdletter-keys zoals <code>BIKETYPEID</code> en <code>NAME</code>. V4 gebruikt
          kleine letters en resource-URL&apos;s onder <code>/api/fms/v4/...</code>.
        </p>
        <p className="mt-3">
          <a href="/test/fms-api-docs-migrate-v2" className="text-blue-700 hover:underline">
            Migratie V2 → V4
          </a>
        </p>

        <h2 className="mt-8 text-xl font-semibold">V3 naar V4</h2>
        <p className="mt-3">
          Het V4-contract is het V3-contract: dezelfde JSON, andere prefix. Vervang{" "}
          <code>/rest/v3</code> door <code>/api/fms/v4</code>. De resource-paden blijven
          gelijk.
        </p>
        <p className="mt-3">
          <a href="/test/fms-api-docs-migrate-v3" className="text-blue-700 hover:underline">
            Migratie V3 → V4
          </a>
        </p>

        <h2 className="mt-8 text-xl font-semibold">V2 en V3</h2>
        <p className="mt-3">
          De gezamenlijke specificatie van de oude API&apos;s. Endpoints uitproberen kan
          daar. Nieuwe integraties gebruiken v4.
        </p>
        <p className="mt-3">
          <a href="/test/fms-api-docs" className="text-blue-700 hover:underline">
            V2 + V3
          </a>
        </p>
      </main>
    </div>
  );
};

export default ApiDocsMigrationPage;
