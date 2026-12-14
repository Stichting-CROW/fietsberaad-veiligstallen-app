import React from "react";

const pad = (n: number) => String(n).padStart(2, "0");

/** Wall-clock moment the PDF is made, in the browser's local time. */
export const formatGeneratedAt = (date: Date) =>
  `${pad(date.getDate())}-${pad(date.getMonth() + 1)}-${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;

export const reportFilename = (name: string, date = new Date()) => {
  const stamp = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`;
  const slug = name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `${slug || "rapport"}_${stamp}`;
};

const printReport = (filename: string) => {
  const previousTitle = document.title;
  document.title = filename;
  const restore = () => {
    document.title = previousTitle;
    window.removeEventListener("afterprint", restore);
  };
  window.addEventListener("afterprint", restore);
  window.print();
};

/** Writes the generation moment into the footer, then opens the print dialog. */
export const stampAndPrint = (filename: string, footer: HTMLElement | null) => {
  if (footer) footer.textContent = `Gegenereerd op ${formatGeneratedAt(new Date())}`;
  printReport(filename);
};

export const exportPdfButtonClass =
  "h-10 rounded-md bg-sky-700 px-4 text-sm font-semibold text-white disabled:opacity-50 print:hidden";

/** Footer and page margin shared by every beheer report PDF. */
export const ReportPrintStyles: React.FC = () => (
  <style>{`
    .report-print-footer { display: none; }
    @media print {
      @page { size: 297mm 210mm; margin: 10mm 10mm 16mm; }
      html, body, #__next {
        height: auto !important;
        overflow: visible !important;
        background: white !important;
      }
      .h-screen, .overflow-hidden, .overflow-auto, .overflow-y-auto {
        height: auto !important;
        max-height: none !important;
        overflow: visible !important;
      }
      #ReportComponent.container {
        max-width: none !important;
        width: 100% !important;
      }
      #ReportComponent .report-chart-sheet {
        position: static !important;
        inset: auto !important;
        width: 100% !important;
        height: auto !important;
        overflow: visible !important;
      }
      #ReportComponent .apexcharts-canvas,
      #ReportComponent .apexcharts-svg {
        width: 100% !important;
        max-width: 100% !important;
      }
      #ReportComponent .apexcharts-svg {
        height: auto !important;
        max-height: 150mm !important;
      }
      .report-print-footer {
        display: block;
        position: fixed;
        bottom: 0;
        left: 0;
        right: 0;
        border-top: 0.2mm solid #999;
        padding-top: 2mm;
        font-size: 9pt;
        color: #333;
      }
      .apexcharts-toolbar, .apexcharts-menu { display: none !important; }
    }
  `}</style>
);

export const ReportPrintFooter = React.forwardRef<HTMLDivElement>((_, ref) => (
  <div ref={ref} className="report-print-footer" />
));
ReportPrintFooter.displayName = "ReportPrintFooter";
