import React, { useEffect } from "react";
import Head from "next/head";
import ApiDocsNav from "~/components/test/ApiDocsNav";

const ApiDocsOverviewPage: React.FC = () => {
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
        <title>API-documentatie VeiligStallen</title>
      </Head>
      <ApiDocsNav activeHref="/docs/api" helpSpecIds={["fms-api-v4", "reporting-api-v4"]} />
      <main className="mx-auto max-w-3xl px-4 py-8 text-gray-900 leading-relaxed">
        <h1 className="text-2xl font-semibold">API-documentatie</h1>
        <p className="mt-4">
          VeiligStallen heeft drie onderdelen. Open data en FMS zijn dezelfde API. Het
          verschil is of je alleen leest, of ook schrijft en beschermde gegevens ziet.
          Rapportage is een aparte API.
        </p>

        <h2 className="mt-8 text-xl font-semibold">Open data (alleen lezen)</h2>
        <p className="mt-3">
          Deze API bevat endpoints waarmee open data opgevraagd kunnen worden over de
          stallingen in de centrale database van VeiligStallen. Iedereen kan deze data
          ophalen, zonder inloggen.
        </p>
        <p className="mt-3">
          De open data gaan over stallingen, zoals adres, openingstijden, capaciteit en bij
          een deel van de stallingen ook de actuele bezetting. Dat zijn de endpoints zonder
          slotje. Ze beginnen bij <code>/v4/citycodes/</code>.
        </p>
        <p className="mt-3">
          Een locationid werkt alleen samen met de citycode. Het pad is{" "}
          <code>/v4/citycodes/{"{citycode}"}/locations/{"{locationid}"}</code>. Alleen een
          locationid invullen is niet genoeg.
        </p>
        <p className="mt-3">
          <a href="/docs/api/fms" className="text-blue-700 hover:underline">
            Open data en FMS
          </a>
          . Basispad: <code>/api/fms/v4/...</code>.
        </p>

        <h2 className="mt-8 text-xl font-semibold">FMS (schrijven en beschermd lezen)</h2>
        <p className="mt-3">
          Daarnaast bevat deze API endpoints voor bedrijven die data over in- en uitchecks,
          transacties en abonnementen uitwisselen met VeiligStallen. Het bedrijf moet
          hiervoor schrijf- en leesrechten hebben.
        </p>
        <p className="mt-3">
          Die endpoints staan op dezelfde pagina, met een slotje. Zonder rechten geeft de
          API geen saldo, abonnementen of transacties terug en accepteert zij geen
          schrijfacties.
        </p>
        <p className="mt-3">
          <a href="/docs/api/fms" className="text-blue-700 hover:underline">
            Open data en FMS
          </a>
          . Basispad: <code>/api/fms/v4/...</code>.
        </p>

        <h2 className="mt-8 text-xl font-semibold">Rapportage</h2>
        <p className="mt-3">
          De API is bedoeld voor data-analisten en biedt toegang tot historische data over
          de bezetting en parkeertransacties. Data-analisten kunnen een account aanvragen via{" "}
          <a href="mailto:info@veiligstallen.nl" className="text-blue-700 hover:underline">
            info@veiligstallen.nl
          </a>
          . Vervolgens kunnen de data-eigenaren (meestal gemeenten) het account van de
          data-analist toegang geven tot hun data.
        </p>
        <p className="mt-3">
          <a href="/docs/api/reporting/v4" className="text-blue-700 hover:underline">
            Rapportage
          </a>
          . Basispad: <code>/api/reporting/v4/...</code>.
        </p>
      </main>
    </div>
  );
};

export default ApiDocsOverviewPage;
