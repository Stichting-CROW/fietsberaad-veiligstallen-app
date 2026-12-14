import React, { useState, useEffect, useRef } from "react";
import ReportsFilterComponent, {
  type ReportParams,
  type ReportBikepark,
  type ReportState,
  type ReportType,
  type PeriodPreset,
  type ReportsFilterHandle,
  type ReportResultView,
  getAvailableReports,
  PANEL_REPORT_TYPES
} from "./ReportsFilter";
import FinancieelMaandoverzichtPanel from "./FinancieelMaandoverzichtPanel";
import LaagSaldoPanel from "./LaagSaldoPanel";
import PasPanel from "./PasPanel";
import MaandrapportBuurtstallingenPanel from "./MaandrapportBuurtstallingenPanel";
import { type SeriesLabel } from "./WeekdaySelect";
import { type ReportData } from "~/backend/services/reports/ReportFunctions";
import { type AvailableDataDetailedResult } from "~/backend/services/reports/availableData";
import { getStartEndDT } from "./ReportsDateFunctions";
import CollapsibleContent from '~/components/beheer/common/CollapsibleContent';
import moment from 'moment';

import type { VSUserSecurityProfile } from "~/types/securityprofile";
import type { VSContactGemeente } from "~/types/contacts";

import Chart from './Chart';
import ReportSeriesTable from './ReportSeriesTable';
import PeriodSelector from "./PeriodSelector";
import { ReportPrintFooter, ReportPrintStyles, exportPdfButtonClass, reportFilename, stampAndPrint } from "./reportPrint";
import { useSession } from "next-auth/react";
import { getXAxisFormatter, getTooltipFormatter } from "~/backend/services/reports/ReportAxisFunctions";
import { useRouter } from "next/router";

// Color palette for chart series - using a diverse set of colors with better visual separation
const CHART_COLORS = [
  '#008FFB', // Blue
  '#00E396', // Green
  '#FEB019', // Orange
  '#FF4560', // Red
  '#775DD0', // Purple
  '#3F51B5', // Indigo
  '#03A9F4', // Light Blue
  '#4CAF50', // Green
  '#FF9800', // Orange
  '#9C27B0', // Purple
  '#E91E63', // Pink
  '#00BCD4', // Cyan
  '#8BC34A', // Light Green
  '#FFC107', // Amber
  '#795548', // Brown
  '#607D8B', // Blue Grey
  '#9E9E9E', // Grey
  '#F44336', // Red
  '#2196F3', // Blue
  '#009688', // Teal
  '#FF6B6B', // Coral Red
  '#4ECDC4', // Turquoise
  '#45B7D1', // Sky Blue
  '#FFA07A', // Light Salmon
  '#98D8C8', // Mint
  '#F7DC6F', // Yellow
  '#BB8FCE', // Lavender
  '#85C1E2', // Powder Blue
  '#F8B739', // Golden Yellow
  '#52BE80', // Emerald
  '#EC7063', // Soft Red
  '#5DADE2', // Light Blue
  '#F1948A', // Pink
  '#82E0AA', // Light Green
  '#F4D03F', // Yellow
  '#AED6F1', // Light Blue
  '#D7BDE2', // Light Purple
  '#F9E79F', // Light Yellow
  '#A9DFBF', // Light Mint
  '#FAD7A0', // Peach
];

/**
 * Generates a consistent color for a series name using an improved hash function
 * This ensures the same series name always gets the same color with better distribution
 */
const getColorForSeriesName = (name: string): string => {
  // Use djb2 hash algorithm for better distribution
  // This algorithm provides better hash distribution than simple additive hashing
  let hash = 5381;
  for (let i = 0; i < name.length; i++) {
    const char = name.charCodeAt(i);
    hash = ((hash << 5) + hash) + char; // hash * 33 + char
  }
  
  // Use absolute value and modulo to get index in color array
  // The djb2 algorithm can produce negative numbers, so we use Math.abs
  const colorIndex = Math.abs(hash) % CHART_COLORS.length;
  return CHART_COLORS[colorIndex] ?? CHART_COLORS[0]!;
};

// Normalize series name to a "color key" so related series can share a color
const getColorKeyForSeries = (name: string, reportType?: ReportType): string => {
  if (reportType === 'absolute_bezetting') {
    // For absolute_bezetting we have "<Title> - Capaciteit" and "<Title> - Bezetting"
    // -> strip the suffix so both series for the same stalling share the same color
    return name.replace(/ - (Capaciteit|Bezetting)$/i, '');
  }
  return name;
};

// Mapping between URL slugs and report types
export const CHART_TYPE_MAP: Record<string, ReportType> = {
  'afgeronde-transacties': 'transacties_voltooid',
  'inkomsten': 'inkomsten',
  'abonnementswijzigingen': 'abonnementen',
  'lopende-abonnementen': 'abonnementen_lopend',
  'procentuele-bezetting': 'bezetting',
  'absolute-bezetting': 'absolute_bezetting',
  'stallingsduur': 'stallingsduur',
  'financieel-maandoverzicht': 'financieel_maandoverzicht',
  'saldotekort': 'laag_saldo',
  'pas': 'pas',
  'maandrapport-buurtstallingen': 'maandrapport_buurtstallingen',
};

export const REVERSE_CHART_TYPE_MAP: Record<ReportType, string> = {
  'transacties_voltooid': 'afgeronde-transacties',
  'bezetting': 'procentuele-bezetting',
  'absolute_bezetting': 'absolute-bezetting',
  'stallingsduur': 'stallingsduur',
  'inkomsten': 'inkomsten',
  'abonnementen': 'abonnementswijzigingen',
  'abonnementen_lopend': 'lopende-abonnementen',
  'volmeldingen': 'volmeldingen',
  'gelijktijdig_vol': 'gelijktijdig_vol',
  'downloads': 'downloads',
  'financieel_maandoverzicht': 'financieel-maandoverzicht',
  'laag_saldo': 'saldotekort',
  'pas': 'pas',
  'maandrapport_buurtstallingen': 'maandrapport-buurtstallingen',
};

interface ReportComponentProps {
  showAbonnementenRapporten: boolean;
  showBuurtstallingenRapporten?: boolean;
  firstDate: Date;
  lastDate: Date;
  bikeparks: ReportBikepark[];
  error?: string;
  warning?: string;
  onDataLoaded?: (hasReportData: boolean) => void;
  initialReportType?: ReportType;
  initialFilterState?: Partial<ReportState>;
  persistFilterState?: boolean;
}

const ReportComponent: React.FC<ReportComponentProps> = ({
  showAbonnementenRapporten,
  showBuurtstallingenRapporten = false,
  firstDate,
  lastDate,
  bikeparks,
  error,
  warning,
  onDataLoaded,
  initialReportType,
  initialFilterState,
  persistFilterState = true,
}) => {
  const { data: session } = useSession()
  const router = useRouter()

  const [errorState, setErrorState] = useState(error);
  const [warningState, setWarningState] = useState(warning);

  const [gemeenteInfo, setGemeenteInfo] = useState<VSContactGemeente | undefined>(undefined);

  const [reportData, setReportData] = useState<ReportData | undefined>(undefined);

  const [bikeparksWithData, setBikeparksWithData] = useState<ReportBikepark[]>([]);
  const [loading, setLoading] = useState(false);

  const [filterState, setFilterState] = useState<ReportState | undefined>(undefined);
  const availableReports = React.useMemo(
    () => getAvailableReports(showAbonnementenRapporten, showBuurtstallingenRapporten),
    [showAbonnementenRapporten, showBuurtstallingenRapporten]
  );
  const [selectedReportType, setSelectedReportType] = useState<ReportType | undefined>(initialReportType);
  const [resultView, setResultView] = useState<ReportResultView>("chart");
  const filterComponentRef = React.useRef<ReportsFilterHandle>(null);
  const footerRef = useRef<HTMLDivElement>(null);
  const ownerBikeparkIDs = React.useMemo(
    () => bikeparks.flatMap((bp) => (bp.StallingsID ? [bp.StallingsID] : [])),
    [bikeparks],
  );

  const selectedReportTitle = React.useMemo(() => {
    if (!selectedReportType) return '';
    return (
      availableReports.find(r => r.id === selectedReportType)?.title ||
      (selectedReportType === "maandrapport_buurtstallingen" ? "Maandrapport buurtstallingen" : "") ||
      reportData?.title ||
      ''
    );
  }, [availableReports, selectedReportType, reportData?.title]);

  // Update selectedReportType when initialReportType changes
  useEffect(() => {
    if (initialReportType) {
      setSelectedReportType(initialReportType);
    }
  }, [initialReportType]);

  useEffect(() => {
    if (selectedReportType === "abonnementen" || selectedReportType === "abonnementen_lopend") {
      setResultView("table");
    }
  }, [selectedReportType]);

  const handlePresetSelect = React.useCallback((preset: PeriodPreset) => {
    filterComponentRef.current?.applyPreset(preset);
  }, []);

  const handleCustomRangeChange = React.useCallback((start: Date, end: Date) => {
    filterComponentRef.current?.applyCustomRange(start, end);
  }, []);

  const handleFilterChange = (newState: ReportState) => {
    setFilterState(newState);
    setSelectedReportType(newState.reportType);
  };

  useEffect(() => {
    const abortController = new AbortController();

    const fetchReportData = async () => {
      if (undefined === filterState || PANEL_REPORT_TYPES.includes(filterState.reportType)) {
        return;
      }

      if (filterState.reportType === "absolute_bezetting") {
        const { startDT, endDT } = getStartEndDT(filterState, firstDate, lastDate);
        const DAY_IN_MS = 24 * 60 * 60 * 1000;
        const isValidPeriod = endDT >= startDT;
        const periodInDays = isValidPeriod ? Math.floor((endDT.getTime() - startDT.getTime()) / DAY_IN_MS) + 1 : 0;
        const MAX_DAYS_ABSOLUTE_BEZETTING = 14;

        if (!isValidPeriod || periodInDays > MAX_DAYS_ABSOLUTE_BEZETTING) {
          setReportData(undefined);
          setWarningState(`Absolute bezetting is alleen beschikbaar als je maximaal ${MAX_DAYS_ABSOLUTE_BEZETTING} dagen selecteert.`);
          onDataLoaded && onDataLoaded(false);
          return;
        }
      }

      // Subscriptions belong to the organisation, not to a stalling. Utrecht's
      // stalling list is large and is cleared while it reloads; waiting for it
      // wiped this report and left the pane blank.
      const isSubscriptionReport =
        filterState.reportType === "abonnementen" || filterState.reportType === "abonnementen_lopend";
      if (!isSubscriptionReport && ownerBikeparkIDs.length === 0) {
        setReportData(undefined);
        setLoading(false);
        onDataLoaded && onDataLoaded(false);
        return;
      }

      setLoading(true);
      try {
        const { startDT, endDT } = getStartEndDT(filterState, firstDate, lastDate);

        const apiEndpoint = `/api/reports/${filterState.reportType}`;
        const ownerIdSet = new Set(ownerBikeparkIDs);

        // The stalling dialog passes only that stalling and does not keep a saved selection.
        // Use that list as-is, so a rapportage filter for every stalling cannot widen this chart.
        let bikeparkIDs = persistFilterState
          ? (filterState.selectedBikeparkIDs ?? []).filter((id) => ownerIdSet.has(id))
          : ownerBikeparkIDs;
        if (persistFilterState && filterState.reportType === 'bezetting' && bikeparkIDs.length === 0 && filterState.bikeparkDataSources && filterState.bikeparkDataSources.length > 0) {
          bikeparkIDs = filterState.bikeparkDataSources
            .map(bp => bp.StallingsID)
            .filter((id) => ownerIdSet.has(id));
        }
        const bikeparkDataSources = (filterState.bikeparkDataSources ?? []).filter((bp) => ownerIdSet.has(bp.StallingsID));
        
        const response = await fetch(apiEndpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            reportParams: {
              reportType: filterState.reportType,
              reportCategories: filterState.reportCategories,
              reportGrouping: filterState.reportGrouping,
              reportRangeUnit: filterState.reportRangeUnit,
              bikeparkIDs: bikeparkIDs,
              bikeparkDataSources: bikeparkDataSources,
              startDT,
              endDT,
              fillups: filterState.fillups,
              source: filterState.source,
              dayBeginsAt: gemeenteInfo?.DayBeginsAt
            }
          }),
          signal: abortController.signal
        });

        if (!response.ok) {
          throw new Error(`Error: ${response.statusText}`);
        }
        const data = await response.json();

        // Validate shape before using it
        if (!data || !Array.isArray(data.series)) {
          setReportData(undefined);
          setErrorState("Geen geldige rapportdata ontvangen");
          onDataLoaded && onDataLoaded(false);
          return;
        }

        setReportData(data);
        setErrorState("");
        setWarningState("");
        
        const hasReportData = data.series.some((series: any) => Array.isArray(series.data) && series.data.length > 0);
        onDataLoaded && onDataLoaded(hasReportData);
      } catch (error) {
        if (error instanceof Error && error.name !== 'AbortError') {
          console.error(error);
          setErrorState("Unable to fetch report data");
          setReportData(undefined);
        }
      } finally {
        if (!abortController.signal.aborted) {
          setLoading(false);
        }
      }
    };

    fetchReportData();

    return () => {
      abortController.abort();
    };
  }, [
    filterState,
    gemeenteInfo?.DayBeginsAt,
    ownerBikeparkIDs,
    persistFilterState,
    bikeparksWithData?.length ?? 0// Force reloading data if available bikeparks change
  ]);

  useEffect(() => {
    // Only check what bikeparks have data if a start and end time are set
    if (!filterState || !bikeparks) return;

    // Skip API call for report types that don't support availableDataPerBikepark
    // getSQLPerBikepark only supports: "inkomsten", "stallingsduur", "transacties_voltooid", "bezetting", "absolute_bezetting"
    const supportedReportTypes = ["inkomsten", "stallingsduur", "transacties_voltooid", "bezetting", "absolute_bezetting"];
    if (filterState.reportType && !supportedReportTypes.includes(filterState.reportType)) {
      // For unsupported types, use all bikeparks directly
      setBikeparksWithData(bikeparks);
      setErrorState(""); // Clear any previous error
      return;
    }

    // Get start date and end date from filterState
    const { startDT, endDT } = getStartEndDT(filterState, firstDate, lastDate);

    const abortController = new AbortController();

    const fetchBikeparksWithData = async () => {
      if (undefined === filterState) {
        return;
      }

      try {
        const apiEndpoint = "/api/protected/database/availableDataPerBikepark";
        const response = await fetch(apiEndpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            reportType: filterState.reportType,
            bikeparkIDs: bikeparks.filter(bp => bp.StallingsID !==  null).map(bp => bp.StallingsID),
            startDT: startDT,
            endDT: endDT
          }),
          signal: abortController.signal
        });

        if (!response.ok) {
          throw new Error(`Error: ${response.statusText}`);
        }
        const data = await response.json() as AvailableDataDetailedResult[] | false;
        if (data) {
          setBikeparksWithData(bikeparks.filter(bp => data.map(d => d.locationID).includes(bp.StallingsID||"")));
          setErrorState(""); // Clear error on success
        } else {
          // API returned false - this is expected for unsupported report types
          // Don't set error, just use all bikeparks
          setBikeparksWithData(bikeparks);
          setErrorState("");
        }
      } catch (error) {
        if (error instanceof Error && error.name !== 'AbortError') {
          console.error(error);
          setErrorState("Unable to fetch list of bikeparks with data");
          setBikeparksWithData([]);
        }
      } finally {
        if (!abortController.signal.aborted) {
          // setLoading(false);
        }
      }
    };

    fetchBikeparksWithData();

    return () => {
      abortController.abort();
    };
  }, [filterState?.reportType, bikeparks?.length ?? 0]);

  // const profile = session?.user?.securityProfile as VSUserSecurityProfile | undefined;
  const selectedGemeenteID = session?.user?.activeContactId || "";

  useEffect(() => {
    if (!selectedGemeenteID) {
      setGemeenteInfo(undefined);
      return;
    }

    const controller = new AbortController();
    const fetchGemeenteInfo = async () => {
      try {
        const response = await fetch(`/api/contacts?ID=${encodeURIComponent(selectedGemeenteID)}`, {
          signal: controller.signal,
        });
        const data = await response.json();
        if (!controller.signal.aborted) {
          setGemeenteInfo(data);
        }
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') return;
        console.error(error);
      }
    };
    fetchGemeenteInfo();

    return () => {
      controller.abort();
    };
  }, [selectedGemeenteID]);

  const renderReportParams = (params: ReportParams) => {
    const formatValue = (value: any) => {
      if (Array.isArray(value)) {
        return value.join(', ');
      }
      return value instanceof Date ? value.toLocaleString() : value;
    };

    return (
      <table className="min-w-full border-collapse border border-gray-300">
        <thead>
          <tr>
            <th className="border border-gray-300 px-4 py-2">Parameter</th>
            <th className="border border-gray-300 px-4 py-2">Value</th>
          </tr>
        </thead>
        <tbody>
          {Object.entries(params).map(([key, value]) => (
            <tr key={key}>
              <td className="border border-gray-300 px-4 py-2">{key}</td>
              <td className="border border-gray-300 px-4 py-2">{formatValue(value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  }

  const handleReportTypeClick = (reportId: ReportType) => {
    if (reportId === selectedReportType) {
      return;
    }
    setSelectedReportType(reportId);
    
    // Navigate to the new URL path
    const chartTypeSlug = REVERSE_CHART_TYPE_MAP[reportId];
    if (chartTypeSlug) {
      router.push(`/beheer/report/${chartTypeSlug}`);
    }
  };

  if (selectedReportType && PANEL_REPORT_TYPES.includes(selectedReportType)) {
    return (
      <div className="flex h-full min-h-0 w-full flex-col container mx-auto print:block print:h-auto print:max-w-none print:overflow-visible" id="ReportComponent">
        <h2 className={`mb-4 text-2xl font-semibold text-gray-900${selectedReportType === "financieel_maandoverzicht" || selectedReportType === "maandrapport_buurtstallingen" ? " print:hidden" : ""}`}>{selectedReportTitle}</h2>
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border border-gray-300 bg-white p-2 md:p-6 print:block print:h-auto print:overflow-visible print:border-0 print:bg-white print:p-0">
          {selectedReportType === "financieel_maandoverzicht" && <FinancieelMaandoverzichtPanel />}
          {selectedReportType === "laag_saldo" && <LaagSaldoPanel />}
          {selectedReportType === "pas" && <PasPanel />}
          {selectedReportType === "maandrapport_buurtstallingen" && <MaandrapportBuurtstallingenPanel />}
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 w-full flex-col container mx-auto print:block print:h-auto print:overflow-visible" id="ReportComponent">
      <ReportPrintStyles />
      <div className="mb-4 flex w-full items-start gap-4 print:mb-2">
        {selectedReportType && (
          <div className="flex-1">
            <h2 className="text-2xl font-semibold text-gray-900">
              {selectedReportTitle}
            </h2>
          </div>
        )}
        <div className="ml-auto flex flex-none items-end gap-4 print:hidden">
          <button
            type="button"
            onClick={() => stampAndPrint(reportFilename(selectedReportTitle || "rapport"), footerRef.current)}
            disabled={!reportData || loading}
            className={exportPdfButtonClass}
          >
            Exporteer PDF
          </button>
          <PeriodSelector
            firstDate={firstDate}
            lastDate={lastDate}
            currentState={filterState}
            onSelectPreset={handlePresetSelect}
            onCustomRangeChange={handleCustomRangeChange}
          />
        </div>
      </div>
      <div className="flex min-h-0 w-full flex-1 flex-col">
        <div className={`flex min-h-0 flex-1 flex-col gap-2 rounded-md border border-gray-300 bg-white p-2 md:p-6 ${(filterState?.reportType === "abonnementen" || filterState?.reportType === "abonnementen_lopend") ? "overflow-auto" : "overflow-hidden"}`}>
          <div className="flex min-h-0 flex-1 flex-col gap-2">

            {/* <div className="flex-none">
              <GemeenteFilter
                gemeenten={gemeenten}
                users={users}
                onFilterChange={setFilteredGemeenten}
                showStallingenFilter={true}
                showUsersFilter={true}
                showExploitantenFilter={true}
              />
            </div> */}

            <div className="flex-none print:hidden">
              <ReportsFilterComponent
                ref={filterComponentRef}
                showAbonnementenRapporten={showAbonnementenRapporten}
                showBuurtstallingenRapporten={showBuurtstallingenRapporten}
                firstDate={firstDate}
                lastDate={lastDate}
                bikeparks={bikeparksWithData}
                activeReportType={selectedReportType}
                onStateChange={handleFilterChange}
                initialFilterState={initialFilterState}
                persistFilterState={persistFilterState}
                resultView={resultView}
                onResultViewChange={setResultView}
              />
            </div>

            <div className="flex-none flex flex-col space-y-2">
              {errorState && <div style={{ color: "red", fontWeight: "bold" }}>{errorState}</div>}
              {warningState && <div style={{ color: "orange", fontWeight: "bold" }}>{warningState}</div>}
            </div>

            {loading ? (
              <div className="flex min-h-[24rem] flex-1 items-center justify-center">
                <div className="spinner">
                  <div className="loader"></div>
                </div>
              </div>
            ) : (
              <div
                className={`relative min-h-0 flex-1 ${(filterState?.reportType === "abonnementen" || filterState?.reportType === "abonnementen_lopend") ? "min-h-[24rem] overflow-auto" : "overflow-hidden"}`}
              >
                {reportData ? (
                  <div className={(filterState?.reportType === "abonnementen" || filterState?.reportType === "abonnementen_lopend") ? "report-chart-sheet min-h-[24rem] overflow-auto" : resultView === "chart" ? "report-chart-sheet absolute inset-0" : "absolute inset-0 overflow-x-hidden overflow-y-auto"}>
                    {(() => {
                        if (
                          resultView === "table" &&
                          (filterState?.reportType === "abonnementen" || filterState?.reportType === "abonnementen_lopend")
                        ) {
                          return (
                            <SubscriptionNumbersTable
                              series={reportData.series}
                              categories={reportData.options?.xaxis?.categories ?? []}
                            />
                          );
                        }

                        const shouldRenderAbsoluteBezettingChart = (() => {
                          if (filterState?.reportType !== "absolute_bezetting") return true;
                          const { startDT, endDT } = getStartEndDT(filterState, firstDate, lastDate);
                          const DAY_IN_MS = 24 * 60 * 60 * 1000;
                          const isValidPeriod = endDT >= startDT;
                          const periodInDays = isValidPeriod ? Math.floor((endDT.getTime() - startDT.getTime()) / DAY_IN_MS) + 1 : 0;
                          const MAX_DAYS_ABSOLUTE_BEZETTING = 14;
                          return isValidPeriod && periodInDays <= MAX_DAYS_ABSOLUTE_BEZETTING;
                        })();

                        if (!shouldRenderAbsoluteBezettingChart) {
                          return (
                            <div className="p-4 border border-orange-300 bg-orange-50 text-orange-800 rounded">
                              De absolute bezetting grafiek wordt alleen getoond als je maximaal 14 dagen selecteert.
                            </div>
                          );
                        }

                        const isAbsoluteBezetting = filterState?.reportType === 'absolute_bezetting';
                        
                        const filteredSeries = reportData.series
                          .filter(series => {
                            // For bezetting reports, filter by selectedSeries
                            if (filterState?.reportType === 'bezetting' && filterState?.selectedSeries) {
                              return filterState.selectedSeries.includes(series.name as SeriesLabel);
                            }
                            return true;
                          })
                          .map(series => ({
                            ...series,
                            color: getColorForSeriesName(
                              getColorKeyForSeries(series.name, filterState?.reportType)
                            )
                          }));

                        // Create markers config for per-series marker configuration in absolute_bezetting
                        // For absolute_bezetting, use array for size to control per-series markers
                        const markersConfig = isAbsoluteBezetting
                          ? {
                              size: filteredSeries.map(series => {
                                const isCapaciteitSeries = typeof series.name === 'string' && series.name.includes('- Capaciteit');
                                return isCapaciteitSeries ? 0 : 4;
                              }),
                              hover: {
                                size: filteredSeries.map(series => {
                                  const isCapaciteitSeries = typeof series.name === 'string' && series.name.includes('- Capaciteit');
                                  return isCapaciteitSeries ? 0 : 6;
                                })
                              }
                            }
                          : {
                              size: 4,
                              hover: {
                                size: 6
                              }
                            };

                        const categories =
                          reportData.options?.xaxis?.categories ?? [];

                        return (
                          <>
                          {resultView === "chart" ? (
                          <Chart
                            height={400}
                            type={filterState?.reportType === 'stallingsduur' ? 'bar' : "line"}
                            options={{
                              chart: {
                                id: `line-chart-${Math.random()}`,//https://github.com/apexcharts/react-apexcharts/issues/349#issuecomment-966461811
                                stacked: false,
                                zoom: {
                                  enabled: false
                                },
                                // toolbar: {
                                //   show: true
                                // },
                                toolbar: {
                                  show: true,
                                  tools: {
                                    download: '<img src="https://dashboarddeelmobiliteit.nl/components/StatsPage/icon-download-to-csv.svg" class="ico-download" width="20">',
                                    selection: true,
                                    zoom: true,
                                    zoomin: true,
                                    zoomout: true,
                                    pan: true,
                                    reset: '<img src="/static/icons/reset.png" width="20">',
                                    customIcons: []
                                  },
                                  export: {
                                    csv: {
                                      filename: `${moment().format('YYYY-MM-DD HH_mm')} VeiligStallen ${filterState?.reportType}`,
                                    },
                                    svg: {
                                      filename: `${moment().format('YYYY-MM-DD HH_mm')} VeiligStallen ${filterState?.reportType}`,
                                    },
                                    png: {
                                      filename: `${moment().format('YYYY-MM-DD HH_mm')} VeiligStallen ${filterState?.reportType}`,
                                    }
                                  },
                                  autoSelected: 'zoom'
                                },
                                animations: {
                                  enabled: false
                                }
                              },
                              colors: reportData.series.map(series =>
                                getColorForSeriesName(
                                  getColorKeyForSeries(series.name, filterState?.reportType)
                                )
                              ),
                              responsive: [{
                                breakpoint: undefined,
                                options: {},
                              }],
                              dataLabels: {
                                enabled: false,
                              },
                              stroke: {
                                curve: 'straight',
                                width: 3,
                                dashArray: 0
                              },
                              title: {
                                text: reportData.title || '',
                                align: 'left'
                              },
                              grid: {
                                borderColor: '#e7e7e7',
                                row: {
                                  colors: ['#f3f3f3', 'transparent'],
                                  opacity: 0.5
                                },
                              },
                              markers: markersConfig,
                              // Cap x-axis ticks to keep labels readable, especially for long ranges.
                              // (ApexCharts will skip labels; data is unaffected.)
                              xaxis: {
                                // Responsive-ish tick cap based on viewport width. This runs only on the client.
                                ...(typeof window !== 'undefined'
                                  ? {
                                      tickAmount: Math.min(
                                        reportData.options?.xaxis?.categories?.length ?? 0,
                                        window.innerWidth < 768 ? 10 : 30
                                      )
                                    }
                                  : {}),
                                // Respect backend-provided axis type/categories; fallback to categories.
                                ...(reportData.options?.xaxis || { type: 'categories' }),
                                labels: {
                                  // In category mode the label is already the category string; don't treat it as a timestamp.
                                  formatter:
                                    (reportData.options?.xaxis?.type === 'category' ||
                                      reportData.options?.xaxis?.type === 'categories')
                                      ? ((v: string | number) => String(v))
                                      : getXAxisFormatter(filterState?.reportGrouping || 'per_hour'),
                                  datetimeUTC: false,
                                  rotate: -45,
                                  // trim: true,
                                  hideOverlappingLabels: true,
                                },
                                title: {
                                  text: reportData.options?.xaxis?.title?.text || 'Time',
                                  align: 'left'
                                }
                              },
                              yaxis: reportData.options?.yaxis || {
                                title: {
                                  text: 'Aantal afgeronde transacties'
                                },
                              },
                              legend: {
                                position: 'top',
                                horizontalAlign: 'center',
                                floating: false,
                                // offsetY: 25,
                              },
                              tooltip: {
                                enabled: true,
                                shared: filteredSeries.length <= 5,
                                intersect: filteredSeries.length > 5,
                                followCursor: true,
                                x: {
                                  // Note: ApexCharts can pass the category *index* as `value` in category mode.
                                  // Map index -> label using the known categories to keep tooltip titles correct.
                                  formatter: (value: string | number, opts?: any) => {
                                    const cats = reportData.options?.xaxis?.categories ?? [];
                                      const idx = opts?.dataPointIndex ?? opts?.index;
                                      if (typeof idx === 'number' && cats[idx] !== undefined) {
                                        return String(cats[idx]);
                                      }
                                      if (typeof value === 'number' && cats[value] !== undefined) {
                                        return String(cats[value]);
                                      }
                                    return getTooltipFormatter(filterState?.reportGrouping || 'per_hour')(value, opts);
                                  }
                                },
                                // y: {
                                //   formatter: (value: number) => value.toFixed(2)
                                // }
                              }
                            }}
                            series={filteredSeries}
                          />
                          ) : (
                          <ReportSeriesTable
                            series={filteredSeries}
                            categories={categories}
                            reportCategories={filterState?.reportCategories}
                            csvFilename={`${moment().format('YYYY-MM-DD HH_mm')} VeiligStallen ${filterState?.reportType}`}
                          />
                          )}
                          </>
                        );
                      })()}
                  </div>
                ) : (
                  <div className="flex min-h-[24rem] items-center justify-center">
                    Geen data beschikbaar
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
      <ReportPrintFooter ref={footerRef} />
    </div>
  );
};

/** Plain numbers table for the subscription reports. Stays in normal flow so it is not clipped by the chart box. */
const SubscriptionNumbersTable: React.FC<{
  series: Array<{ name: string; data: number[] }>;
  categories: string[];
}> = ({ series, categories }) => {
  const columnCount = Math.max(
    categories.length,
    ...series.map((s) => (Array.isArray(s.data) ? s.data.length : 0)),
  );
  const headers = Array.from({ length: columnCount }, (_, i) => categories[i] ?? String(i + 1));
  if (series.length === 0 || columnCount === 0) {
    return <p className="p-4 text-gray-800">Geen rijen voor deze periode.</p>;
  }
  return (
    <table className="w-full border-collapse text-sm text-gray-900">
      <thead>
        <tr>
          <th className="border border-gray-300 bg-gray-100 px-2 py-1 text-left"> </th>
          {headers.map((label, i) => (
            <th key={`${i}-${label}`} className="border border-gray-300 bg-gray-100 px-2 py-1 text-right">{label}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {series.map((row) => (
          <tr key={row.name}>
            <td className="border border-gray-300 px-2 py-1">{row.name}</td>
            {headers.map((_, i) => (
              <td key={i} className="border border-gray-300 px-2 py-1 text-right tabular-nums">
                {Number(row.data?.[i] ?? 0).toLocaleString("nl-NL")}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
};

export default ReportComponent;