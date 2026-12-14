import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/router";
import { FiRefreshCw } from "react-icons/fi";
import { LoadingSpinner } from "../common/LoadingSpinner";
import { Button } from "~/components/common/Button";
import { PageHeader } from "~/components/common/PageHeader";
import { FilterBar, FilterField, filterControlClassName } from "~/components/common/FilterBar";
import { SearchFilter } from "~/components/common/SearchFilter";
import { Table, type Column } from "~/components/common/Table";
import type { StallingstatusOverview, StallingstatusOverviewRow } from "~/types/stallingstatus";
import { ErrorMessage, StatusChip, formatRecent } from "./format";

const StallingstatusOverviewComponent: React.FC = () => {
  const router = useRouter();
  const [data, setData] = useState<StallingstatusOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [exploitantId, setExploitantId] = useState("");
  const [onlyV4, setOnlyV4] = useState(true);
  const [search, setSearch] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const query = exploitantId ? `?exploitantId=${encodeURIComponent(exploitantId)}` : "";
      const response = await fetch(`/api/protected/operator-dashboard/overview${query}`);
      const body = await response.json();
      if (!response.ok) throw new Error((body as { error?: string }).error ?? response.statusText);
      setData(body as StallingstatusOverview);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Onbekende fout");
    } finally {
      setLoading(false);
    }
  }, [exploitantId]);

  useEffect(() => {
    void load();
  }, [load]);

  const rows = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (data?.stallingen ?? []).filter((row) => {
      if (onlyV4 && !row.hasV4Traffic && row.status === "in orde") return false;
      if (!term) return true;
      return [row.title, row.plaats, row.stallingsId, row.exploitant].some((v) => v.toLowerCase().includes(term));
    });
  }, [data, onlyV4, search]);

  const total = data?.stallingen.length ?? 0;

  const columns: Column<StallingstatusOverviewRow>[] = [
    { header: "Status", accessor: (row) => <StatusChip status={row.status} reasons={row.reasons} />, className: "whitespace-nowrap" },
    { header: "Stalling", accessor: "title" },
    { header: "Plaats", accessor: "plaats" },
    { header: "StallingsID", accessor: "stallingsId", className: "whitespace-nowrap" },
    { header: "Exploitant", accessor: "exploitant" },
    { header: "Laatste bericht", accessor: (row) => formatRecent(row.lastMessageAt), className: "whitespace-nowrap" },
    { header: "Stalling", accessor: (row) => row.lastHour.stalling, className: "text-right whitespace-nowrap" },
    { header: "Saldo", accessor: (row) => row.lastHour.saldo, className: "text-right whitespace-nowrap" },
    { header: "Overig", accessor: (row) => row.lastHour.overig, className: "text-right whitespace-nowrap" },
  ];

  return (
    <div>
      <PageHeader
        title="Stallingstatus"
        description="Per stalling of de berichten van de exploitant goed binnenkomen en verwerkt worden. De aantallen per uur zijn berichten die in het afgelopen uur zijn ontvangen."
        actions={
          <Button variant="secondary" icon={FiRefreshCw} onClick={() => void load()} disabled={loading}>
            Vernieuwen
          </Button>
        }
      />

      <FilterBar
        onReset={() => {
          setSearch("");
          setExploitantId("");
          setOnlyV4(true);
        }}
        canReset={!!search || !!exploitantId || !onlyV4}
      >
        <SearchFilter
          id="stallingstatusSearch"
          label="Zoeken"
          placeholder="Stalling, plaats, StallingsID of exploitant"
          value={search}
          onChange={setSearch}
          className="w-72"
          inputClassName={filterControlClassName}
        />
        {data && data.exploitanten.length > 0 && (
          <FilterField label="Exploitant" htmlFor="stallingstatusExploitant">
            <select
              id="stallingstatusExploitant"
              className={filterControlClassName}
              value={exploitantId}
              onChange={(e) => setExploitantId(e.target.value)}
            >
              <option value="">Alle exploitanten</option>
              {data.exploitanten.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
            </select>
          </FilterField>
        )}
        <FilterField label="Tonen" htmlFor="stallingstatusTonen" className="w-80">
          <select
            id="stallingstatusTonen"
            className={filterControlClassName}
            value={onlyV4 ? "v4" : "alle"}
            onChange={(e) => setOnlyV4(e.target.value === "v4")}
          >
            <option value="v4">Alleen met v4-verkeer of een probleem</option>
            <option value="alle">Alle stallingen</option>
          </select>
        </FilterField>
      </FilterBar>

      {error && <ErrorMessage>{error}</ErrorMessage>}
      {loading && !data ? (
        <LoadingSpinner message="Stallingstatus laden" />
      ) : (
        <>
          <p className="text-sm text-gray-500">
            {rows.length} {rows.length === 1 ? "stalling" : "stallingen"}
            {rows.length !== total && ` (van ${total})`}
          </p>
          <Table
            columns={columns}
            data={rows}
            className="mt-2"
            onRowClick={(row) => void router.push(`/beheer/stallingstatus/${encodeURIComponent(row.stallingsId)}`)}
            emptyMessage="Geen stallingen gevonden."
          />
        </>
      )}
    </div>
  );
};

export default StallingstatusOverviewComponent;
