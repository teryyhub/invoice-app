// src/pages/EmiCalculator.jsx
// Compact EMI Calculator preserving the classic Chola A4 Repayment Schedule layout
// (Color/B&W toggle, S.No/Due Date/Principal/EMI Courier table, EN+TE instructions, ACKO/Uninsured box)
// powered by our Auto (Closest) / Floor / Ceil zero-overpayment engine (1–60 mo, month-end clamping).
import { useState, useMemo, useEffect, useRef, useCallback } from "react";
import { useLocation } from "react-router-dom";
import html2canvas from "html2canvas";
import { jsPDF } from "jspdf";
import {
  Calculator,
  Download,
  Image as ImageIcon,
  Share2,
  Printer,
  Settings,
  RotateCcw,
  CalendarClock,
  IndianRupee,
  Loader2,
  AlertCircle,
  ShieldAlert,
  Palette,
  ZoomIn,
  ZoomOut,
  Maximize2,
  FileText,
} from "lucide-react";
import { ACKO_ID, AVAILABLE_ADDONS } from "@/lib/addons";
import {
  MAX_EMI_TENURE,
  calculateEmiSchedule,
  deriveAddonsFromPassedState,
  getDefaultFirstEmiDate,
  loadEmiSettings,
  resolveEmiAddons,
  saveEmiSettings,
} from "@/lib/domain/emi";
import { formatDateIN } from "@/lib/domain/dates";
import { formatINR, round2, sanitizeFileName, toNumber } from "@/lib/domain/gst";
import { exportFile, isShareCancelled } from "@/lib/domain/exports";
import { PageHeader } from "@/components/shared/PagePrimitives";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "sonner";

const ROUNDING_OPTIONS = [
  { id: "auto", label: "Auto (Closest)", hint: "Picks floor or ceil for smallest gap on last EMI" },
  { id: "floor", label: "Floor", hint: "Drop decimals; remainder added to last EMI" },
  { id: "ceil", label: "Ceil", hint: "Round up; difference deducted on last EMI" },
];

const CHOLA_ONE_URL = "https://play.google.com/store/apps/details?id=io.ionic.d2c";
const ACKO_APP_URL = "https://play.google.com/store/apps/details?id=com.acko.android";

const A4_WIDTH = 794;
const A4_MIN_HEIGHT = 1122;

function ordinal(n) {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

function formatExactINR(value, showSymbol = false) {
  const rounded = round2(value);
  return formatINR(rounded, {
    decimals: Number.isInteger(rounded) ? 0 : 2,
    showSymbol,
  });
}

function buildQrSrc(targetUrl) {
  return `https://api.qrserver.com/v1/create-qr-code/?size=210x210&margin=4&data=${encodeURIComponent(
    targetUrl
  )}`;
}

async function waitForImages(container, timeoutMs = 2500) {
  const imgs = Array.from(container.querySelectorAll("img"));
  if (imgs.length === 0) return;
  await Promise.race([
    Promise.all(
      imgs.map((img) => {
        if (img.complete) return Promise.resolve();
        return new Promise((resolve) => {
          const done = () => resolve();
          img.addEventListener("load", done, { once: true });
          img.addEventListener("error", done, { once: true });
        });
      })
    ),
    new Promise((resolve) => setTimeout(resolve, timeoutMs)),
  ]);
}

export default function EmiCalculator() {
  const location = useLocation();
  const sheetRef = useRef(null);
  const previewWrapRef = useRef(null);

  const initialSettings = useMemo(() => loadEmiSettings(), []);
  const [defaultDay, setDefaultDay] = useState(initialSettings.defaultDay);
  const [roundingMode, setRoundingMode] = useState(initialSettings.roundingMode);
  const [draftDay, setDraftDay] = useState(String(initialSettings.defaultDay));
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [loanDetailsOpen, setLoanDetailsOpen] = useState(false);

  const [loanNo, setLoanNo] = useState("");
  const [productCost, setProductCost] = useState("");
  const [baseLoanAmount, setBaseLoanAmount] = useState("");
  const [tenureMonths, setTenureMonths] = useState("12");
  const [firstEmiDate, setFirstEmiDate] = useState(() =>
    getDefaultFirstEmiDate("", initialSettings.defaultDay)
  );
  const [selectedAddons, setSelectedAddons] = useState([]);
  const [passedAckoAmount, setPassedAckoAmount] = useState(null);
  const [productEdited, setProductEdited] = useState(false);

  const [isColorTheme, setIsColorTheme] = useState(false);
  const [fitScale, setFitScale] = useState(1);
  const [userZoom, setUserZoom] = useState(1);
  const [exporting, setExporting] = useState("");

  useEffect(() => {
    const s = location.state;
    if (!s) return;
    setLoanNo(String(s.loanNo || ""));
    setProductCost(s.productCost != null && s.productCost !== "" ? String(s.productCost) : "");
    setBaseLoanAmount(
      s.netLoanAmount != null && s.netLoanAmount !== "" ? String(s.netLoanAmount) : ""
    );
    setTenureMonths(
      s.tenure ? String(Math.min(MAX_EMI_TENURE, Math.max(1, Math.round(toNumber(s.tenure, 12))))) : "12"
    );
    setFirstEmiDate(getDefaultFirstEmiDate(s.doDate || "", defaultDay));
    const derived = deriveAddonsFromPassedState(s);
    setSelectedAddons(derived.ids);
    setPassedAckoAmount(derived.passedAckoAmount);
    setProductEdited(false);
  }, [location.state, defaultDay]);

  const { items: addonItems, activeAcko } = useMemo(
    () =>
      resolveEmiAddons(
        selectedAddons,
        productCost,
        productEdited ? null : passedAckoAmount
      ),
    [selectedAddons, productCost, productEdited, passedAckoAmount]
  );

  const totalAddons = useMemo(
    () => addonItems.reduce((sum, item) => sum + toNumber(item.amount, 0), 0),
    [addonItems]
  );

  const isDeviceInsurance = Boolean(activeAcko && selectedAddons.includes(ACKO_ID));

  const calc = useMemo(
    () =>
      calculateEmiSchedule({
        baseLoanAmount,
        addonsTotal: totalAddons,
        tenureMonths,
        firstEmiDate,
        billingDay: null,
        roundingMode,
      }),
    [baseLoanAmount, totalAddons, tenureMonths, firstEmiDate, roundingMode]
  );

  const computeFit = useCallback(() => {
    const el = previewWrapRef.current;
    if (!el) return;
    const avail = (el.clientWidth || window.innerWidth) - 16;
    if (avail > 0) setFitScale(Math.min(1, avail / A4_WIDTH));
  }, []);

  useEffect(() => {
    if (calc.schedule.length === 0) return;
    computeFit();
    const raf = requestAnimationFrame(computeFit);
    window.addEventListener("resize", computeFit, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", computeFit);
    };
  }, [calc.schedule.length, computeFit]);

  const effectiveScale = Math.max(0.35, Math.min(1.6, fitScale * userZoom));

  const handleRoundingChange = (nextMode) => {
    const clean = saveEmiSettings({ defaultDay, roundingMode: nextMode });
    setRoundingMode(clean.roundingMode);
  };

  const toggleAddon = (id) => {
    setSelectedAddons((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const resetAll = () => {
    setLoanNo("");
    setProductCost("");
    setBaseLoanAmount("");
    setTenureMonths("12");
    setFirstEmiDate(getDefaultFirstEmiDate("", defaultDay));
    setSelectedAddons([]);
    setPassedAckoAmount(null);
    setProductEdited(false);
    setUserZoom(1);
  };

  const openSettings = () => {
    setDraftDay(String(defaultDay));
    setSettingsOpen(true);
  };

  const saveSettings = () => {
    const clean = saveEmiSettings({ defaultDay: draftDay, roundingMode });
    setDefaultDay(clean.defaultDay);
    setFirstEmiDate(getDefaultFirstEmiDate("", clean.defaultDay));
    setSettingsOpen(false);
    toast.success(`Default EMI day saved (${ordinal(clean.defaultDay)} of every month).`);
  };

  const dueBeforeDay = Math.max(1, defaultDay - 1);
  const fundBeforeDay = defaultDay > 7 ? defaultDay - 7 : Math.max(1, 28 + defaultDay - 7);

  // Clone into an unscaled 794px offscreen stage so exports are always razor-sharp A4
  // regardless of mobile/desktop preview zoom.
  const renderCanvas = async () => {
    const src = sheetRef.current;
    if (!src) throw new Error("Schedule sheet is not ready.");

    if (document.fonts?.ready) {
      try {
        await document.fonts.ready;
      } catch {
        // continue
      }
    }

    const host = document.createElement("div");
    host.style.position = "fixed";
    host.style.left = "-12000px";
    host.style.top = "0px";
    host.style.width = `${A4_WIDTH}px`;
    host.style.background = "#ffffff";
    host.style.zIndex = "-1";
    host.style.pointerEvents = "none";

    const clone = src.cloneNode(true);
    clone.style.transform = "none";
    clone.style.position = "relative";
    clone.style.top = "0";
    clone.style.left = "0";
    clone.style.width = `${A4_WIDTH}px`;
    host.appendChild(clone);
    document.body.appendChild(host);

    try {
      await waitForImages(clone);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      return await html2canvas(clone, {
        scale: 2,
        useCORS: true,
        allowTaint: false,
        backgroundColor: "#ffffff",
        width: A4_WIDTH,
        windowWidth: 1024,
        scrollX: 0,
        scrollY: 0,
        logging: false,
      });
    } finally {
      document.body.removeChild(host);
    }
  };

  const safeBaseName = `Repayment_Schedule_${sanitizeFileName(loanNo || "Chola", "Chola")}`;

  const handleExportPdf = async () => {
    if (calc.schedule.length === 0) {
      toast.error("Enter a valid loan amount and tenure first.");
      return;
    }
    setExporting("pdf");
    try {
      const canvas = await renderCanvas();
      const imgData = canvas.toDataURL("image/jpeg", 0.95);
      const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
      const pageW = pdf.internal.pageSize.getWidth();
      const pageH = pdf.internal.pageSize.getHeight();
      const imgH = (canvas.height * pageW) / canvas.width;

      let left = imgH;
      let pos = 0;
      pdf.addImage(imgData, "JPEG", 0, pos, pageW, pageH < imgH ? imgH : pageH);
      left -= pageH;
      while (left > 2) {
        pos = left - imgH;
        pdf.addPage();
        pdf.addImage(imgData, "JPEG", 0, pos, pageW, imgH);
        left -= pageH;
      }

      const res = await exportFile({
        blob: pdf.output("blob"),
        fileName: `${safeBaseName}.pdf`,
        mimeType: "application/pdf",
        title: `Repayment Schedule ${loanNo}`,
      });
      toast.success(res.mode === "native-share" ? "PDF ready to share or save." : "EMI PDF downloaded.");
    } catch (err) {
      toast.error(err?.message || "Failed to export EMI PDF.");
    } finally {
      setExporting("");
    }
  };

  const handleExportJpg = async () => {
    if (calc.schedule.length === 0) {
      toast.error("Enter a valid loan amount and tenure first.");
      return;
    }
    setExporting("jpg");
    try {
      const canvas = await renderCanvas();
      const blob = await new Promise((resolve, reject) =>
        canvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error("Image export failed."))),
          "image/jpeg",
          0.95
        )
      );
      await exportFile({
        blob,
        fileName: `${safeBaseName}.jpg`,
        mimeType: "image/jpeg",
        title: `Repayment Schedule ${loanNo}`,
      });
      toast.success("EMI JPG exported.");
    } catch (err) {
      toast.error(err?.message || "Failed to export JPG.");
    } finally {
      setExporting("");
    }
  };

  const handleShare = async () => {
    if (calc.schedule.length === 0) {
      toast.error("Enter a valid loan amount and tenure first.");
      return;
    }
    setExporting("share");
    try {
      const canvas = await renderCanvas();
      const blob = await new Promise((resolve, reject) =>
        canvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error("Share image failed."))),
          "image/jpeg",
          0.92
        )
      );
      await exportFile({
        blob,
        fileName: `${safeBaseName}.jpg`,
        mimeType: "image/jpeg",
        title: `Repayment Schedule ${loanNo}`,
        preferShare: true,
      });
      toast.success("Schedule shared.");
    } catch (err) {
      if (!isShareCancelled(err)) toast.error(err?.message || "Share failed.");
    } finally {
      setExporting("");
    }
  };

  const useTwoCols = calc.schedule.length > 12;
  const mid = Math.ceil(calc.schedule.length / 2);
  const col1 = useTwoCols ? calc.schedule.slice(0, mid) : calc.schedule;
  const col2 = useTwoCols ? calc.schedule.slice(mid) : [];
  const isDenseRows = calc.schedule.length > 24;

  const sheetBorder = isColorTheme ? "#153f74" : "#222222";
  const headerBg = isColorTheme ? "#153f74" : "#ffffff";
  const headerSubBg = isColorTheme ? "#0d3c6c" : "#ffffff";
  const headerText = isColorTheme ? "#ffffff" : "#000000";
  const headerDivider = isColorTheme ? "#1e4d8c" : "#000000";
  const cellBorder = isColorTheme ? "#cbd5e1" : "#666666";

  const exactPrintStyle = { WebkitPrintColorAdjust: "exact", printColorAdjust: "exact" };

  return (
    <div className="space-y-3.5 animate-fade-up">
      <PageHeader
        eyebrow="Repayment Planner"
        title="EMI Repayment Schedule"
        actions={
          <>
            <Button variant="default" size="sm" onClick={() => setLoanDetailsOpen(true)}>
              <FileText className="h-3 w-3" /> Loan Details
            </Button>
            <label className="inline-flex h-7 items-center gap-1.5 rounded-md border border-border bg-card/85 px-2.5 text-[11px] font-semibold cursor-pointer select-none">
              <input
                type="checkbox"
                checked={isColorTheme}
                onChange={(e) => setIsColorTheme(e.target.checked)}
                className="h-3.5 w-3.5 accent-primary"
              />
              <Palette className="h-3 w-3 text-primary" />
              <span>Color</span>
            </label>
            <Button variant="outline" size="sm" onClick={openSettings}>
              <Settings className="h-3 w-3" /> Day ({ordinal(defaultDay)})
            </Button>
            <Button variant="outline" size="sm" onClick={resetAll}>
              <RotateCcw className="h-3 w-3" /> Reset
            </Button>
          </>
        }
      />

      {/* Compact KPI + Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl surface-glass px-3 py-2">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
          <span className="inline-flex items-center gap-1 font-bold text-primary num">
            <IndianRupee className="h-3 w-3" /> {formatExactINR(calc.regularEmi, true)}/mo
          </span>
          <span className="text-muted-foreground">
            Total: <strong className="text-foreground num">{formatExactINR(calc.totalPayment, true)}</strong>
          </span>
          <span className="text-muted-foreground">
            Add-ons: <strong className="text-success num">{formatINR(calc.addons)}</strong>
          </span>
          {calc.endDateISO && (
            <span className="inline-flex items-center gap-1 text-muted-foreground">
              <CalendarClock className="h-3 w-3 text-info" /> Ends{" "}
              <strong className="text-foreground num">{formatDateIN(calc.endDateISO, "dd MMM yy")}</strong>
            </span>
          )}
          {calc.schedule.length > 1 && calc.lastEmi !== calc.regularEmi && (
            <Badge variant="default" className="font-mono text-[10px]">
              {calc.schedule.length - 1}× {formatExactINR(calc.regularEmi, true)} + Last{" "}
              {formatExactINR(calc.lastEmi, true)}
              {roundingMode === "auto" ? ` (${calc.appliedMode})` : ""}
            </Badge>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {calc.schedule.length > 0 && (
            <div className="inline-flex items-center gap-0.5 rounded-md border border-border bg-card/80 px-1 py-0.5 mr-1">
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label="Zoom out"
                onClick={() => setUserZoom((z) => Math.max(0.5, Number((z - 0.1).toFixed(2))))}
              >
                <ZoomOut className="h-3 w-3" />
              </Button>
              <button
                type="button"
                onClick={() => setUserZoom(1)}
                title="Fit to screen"
                className="inline-flex items-center gap-1 px-1.5 text-[10px] font-mono font-bold text-foreground hover:text-primary"
              >
                <Maximize2 className="h-2.5 w-2.5" /> {Math.round(effectiveScale * 100)}%
              </button>
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label="Zoom in"
                onClick={() => setUserZoom((z) => Math.min(1.6, Number((z + 0.1).toFixed(2))))}
              >
                <ZoomIn className="h-3 w-3" />
              </Button>
            </div>
          )}
          <Button
            size="xs"
            variant="outline"
            onClick={handleExportJpg}
            disabled={Boolean(exporting) || calc.schedule.length === 0}
          >
            {exporting === "jpg" ? <Loader2 className="h-3 w-3 animate-spin" /> : <ImageIcon className="h-3 w-3" />} JPG
          </Button>
          <Button
            size="xs"
            variant="default"
            onClick={handleExportPdf}
            disabled={Boolean(exporting) || calc.schedule.length === 0}
          >
            {exporting === "pdf" ? <Loader2 className="h-3 w-3 animate-spin" /> : <Download className="h-3 w-3" />} PDF
          </Button>
          <Button
            size="xs"
            variant="outline"
            onClick={handleShare}
            disabled={Boolean(exporting) || calc.schedule.length === 0}
          >
            <Share2 className="h-3 w-3" /> Share
          </Button>
          <Button size="xs" variant="outline" onClick={() => window.print()} disabled={calc.schedule.length === 0}>
            <Printer className="h-3 w-3" /> Print
          </Button>
        </div>
      </div>

      {/* Classic Fixed A4 Repayment Schedule Preview */}
      {calc.schedule.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-card/50 px-6 py-12 text-center space-y-2.5">
          <Calculator className="h-7 w-7 mx-auto text-muted-foreground/50" />
          <p className="text-xs font-bold text-foreground">
            Enter Net Loan Amount &amp; Tenure in Loan Details to preview schedule
          </p>
          <p className="text-[11px] text-muted-foreground">
            Classic A4 layout with Auto (Closest) / Floor / Ceil zero-overpayment rounding.
          </p>
          <Button size="sm" onClick={() => setLoanDetailsOpen(true)}>
            <FileText className="h-3.5 w-3.5" /> Open Loan Details
          </Button>
        </div>
      ) : (
        <div
          ref={previewWrapRef}
          className="w-full overflow-auto rounded-xl border border-border/70 bg-muted/30 py-3 px-2 flex justify-center items-start dot-grid"
        >
          <div
            style={{
              width: `${Math.round(A4_WIDTH * effectiveScale)}px`,
              minHeight: `${Math.round(A4_MIN_HEIGHT * effectiveScale)}px`,
            }}
            className="relative shrink-0 bg-white shadow-elevated"
          >
            <div
              ref={sheetRef}
              id="printable-emi-sheet"
              style={{
                width: `${A4_WIDTH}px`,
                minHeight: `${A4_MIN_HEIGHT}px`,
                transform: `scale(${effectiveScale})`,
                transformOrigin: "top left",
                position: "absolute",
                top: 0,
                left: 0,
                padding: "12px 20px",
                boxSizing: "border-box",
                border: `2px solid ${sheetBorder}`,
                backgroundColor: "#ffffff",
                color: "#000000",
                fontSize: "13px",
                ...exactPrintStyle,
              }}
              className="flex flex-col justify-between gap-2"
            >
              <div className="space-y-1.5">
                {/* Classic Chola Header Block */}
                <div
                  className="relative border"
                  style={{
                    backgroundColor: headerBg,
                    color: headerText,
                    borderColor: sheetBorder,
                    ...exactPrintStyle,
                  }}
                >
                  {/* Chola One QR Code (1.5x) */}
                  <div
                    className="absolute right-1.5 top-1.5 w-[96px] rounded border bg-white p-1 flex flex-col items-center justify-center text-center"
                    style={{
                      borderColor: isColorTheme ? "#0f2d59" : "#000000",
                      color: isColorTheme ? "#153f74" : "#000000",
                      ...exactPrintStyle,
                    }}
                  >
                    <img
                      src={buildQrSrc(CHOLA_ONE_URL)}
                      alt="Chola One QR"
                      crossOrigin="anonymous"
                      onError={(e) => {
                        e.currentTarget.style.display = "none";
                      }}
                      className="h-[72px] w-[72px] object-contain"
                    />
                    <span className="text-[8.5px] font-extrabold leading-tight mt-0.5">Chola One</span>
                  </div>

                  <div
                    className="py-2.5 flex items-center justify-between px-3 pr-28 border-b"
                    style={{
                      backgroundColor: headerSubBg,
                      borderColor: headerDivider,
                      ...exactPrintStyle,
                    }}
                  >
                    <h2 className="text-xs font-extrabold uppercase tracking-widest flex items-center gap-2">
                      <u>Repayment Schedule</u>
                      {loanNo && (
                        <span
                          className="border px-2 py-0.5 rounded text-[11px] font-bold font-mono"
                          style={{ borderColor: isColorTheme ? "#93c5fd" : "#000000" }}
                        >
                          Loan No: {loanNo}
                        </span>
                      )}
                    </h2>
                    <span
                      className="text-[9px] font-bold border px-1.5 py-0.5 rounded"
                      style={{ borderColor: isColorTheme ? "#93c5fd" : "#000000" }}
                    >
                      Insurance Eligibility: {addonItems.length > 0 ? "Yes" : "No"}
                    </span>
                  </div>

                  <div
                    className="grid grid-cols-4 divide-x py-1.5 px-2 text-center pr-28"
                    style={{
                      backgroundColor: headerBg,
                      borderColor: headerDivider,
                      ...exactPrintStyle,
                    }}
                  >
                    <div style={{ borderColor: headerDivider }}>
                      <p className="text-[9px] font-bold uppercase tracking-wide opacity-90">Principal Amount</p>
                      <p className="text-[12px] font-extrabold mt-0.5 font-mono">
                        {formatExactINR(calc.totalPrincipal, true)}
                      </p>
                    </div>
                    <div style={{ borderColor: headerDivider }}>
                      <p className="text-[9px] font-bold uppercase tracking-wide opacity-90">Total EMIs</p>
                      <p className="text-[12px] font-extrabold mt-0.5 font-mono">{calc.schedule.length}</p>
                    </div>
                    <div style={{ borderColor: headerDivider }}>
                      <p className="text-[9px] font-bold uppercase tracking-wide opacity-90">EMI Amount</p>
                      <p className="text-[12px] font-extrabold mt-0.5 font-mono">
                        {formatExactINR(calc.regularEmi, true)}
                      </p>
                    </div>
                    <div style={{ borderColor: headerDivider }}>
                      <p className="text-[9px] font-bold uppercase tracking-wide opacity-90">Starting Date</p>
                      <p className="text-[12px] font-extrabold mt-0.5 font-mono">
                        {formatDateIN(firstEmiDate, "dd/MM/yyyy")}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Classic Courier Monospace Tables */}
                <div className={`grid ${useTwoCols ? "grid-cols-2" : "grid-cols-1"} gap-1.5`}>
                  {[col1, col2].filter((g) => g.length > 0).map((group, gi) => (
                    <div key={gi} className="border bg-white" style={{ borderColor: sheetBorder }}>
                      <table
                        className="w-full border-collapse"
                        style={{ fontFamily: "'Courier New', Courier, monospace", ...exactPrintStyle }}
                      >
                        <thead>
                          <tr>
                            {["S.No", "Due Date", "Principal", "EMI"].map((label, hi) => (
                              <th
                                key={label}
                                className="text-center font-bold"
                                style={{
                                  width: hi === 0 ? "44px" : undefined,
                                  fontSize: isDenseRows ? "11px" : "14px",
                                  padding: isDenseRows ? "1px 3px" : "2px 4px",
                                  backgroundColor: isColorTheme ? "#153f74" : "#ffffff",
                                  color: isColorTheme ? "#ffffff" : "#000000",
                                  border: `1px solid ${isColorTheme ? "#153f74" : "#333333"}`,
                                  letterSpacing: "-0.3px",
                                  ...exactPrintStyle,
                                }}
                              >
                                {label}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {group.map((row) => (
                            <tr key={row.installment} className="bg-white">
                              <td
                                className="text-center font-bold text-black"
                                style={{
                                  fontSize: isDenseRows ? "11px" : "14px",
                                  padding: isDenseRows ? "1px 3px" : "2px 4px",
                                  border: `1px solid ${cellBorder}`,
                                }}
                              >
                                {row.installment}
                              </td>
                              <td
                                className="text-center font-semibold text-black"
                                style={{
                                  fontSize: isDenseRows ? "11px" : "14px",
                                  padding: isDenseRows ? "1px 3px" : "2px 4px",
                                  border: `1px solid ${cellBorder}`,
                                }}
                              >
                                {formatDateIN(row.dueDate, "dd/MM/yyyy")}
                              </td>
                              <td
                                className="text-center font-bold text-black"
                                style={{
                                  fontSize: isDenseRows ? "11px" : "14px",
                                  padding: isDenseRows ? "1px 3px" : "2px 4px",
                                  border: `1px solid ${cellBorder}`,
                                }}
                              >
                                ₹ {formatExactINR(row.opening, false)}
                              </td>
                              <td
                                className="text-center font-bold text-black"
                                style={{
                                  fontSize: isDenseRows ? "11px" : "14px",
                                  padding: isDenseRows ? "1px 3px" : "2px 4px",
                                  border: `1px solid ${cellBorder}`,
                                }}
                              >
                                ₹ {formatExactINR(row.emiAmount, false)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ))}
                </div>

                {/* Classic Total Payable Bar */}
                <div
                  className="border py-1.5 px-3 flex justify-between items-center text-xs font-black"
                  style={{
                    backgroundColor: headerBg,
                    color: headerText,
                    borderColor: sheetBorder,
                    ...exactPrintStyle,
                  }}
                >
                  <span><u>Total Payable</u></span>
                  <div className="flex gap-8 font-mono">
                    <span>Principal: <strong>{formatExactINR(calc.totalPrincipal, true)}</strong></span>
                    <span>EMI: <strong>{formatExactINR(calc.totalPayment, true)}</strong></span>
                  </div>
                </div>

                {/* Bilingual Instructions & Finance Guidelines (EN + TE) */}
                <div
                  className="p-2 border text-black space-y-1"
                  style={{
                    backgroundColor: isColorTheme ? "#f9fafb" : "#ffffff",
                    borderColor: isColorTheme ? "#d1d5db" : "#000000",
                    fontSize: "10.5px",
                    lineHeight: 1.22,
                    ...exactPrintStyle,
                  }}
                >
                  <p className="font-black uppercase tracking-wider underline">
                    Instructions &amp; Finance Guidelines /{" "}
                    <span className="telugu-text font-bold">నిబంధనలు మరియు మార్గదర్శకాలు</span>
                  </p>
                  <ol className="list-decimal list-outside pl-4 space-y-1.5 font-medium">
                    <li>
                      The device given in finance are only for consumer use and <u>only the customer is responsible</u>{" "}
                      for loan amount, charges and emi&apos;s.<br />
                      <span className="telugu-text font-semibold">
                        ఫైనాన్స్‌లో ఇవ్వబడిన పరికరం కేవలం వినియోగదారుల వినియోగం కోసం మాత్రమే మరియు{" "}
                        <u>లోన్ మొత్తం, ఛార్జీలు మరియు ఈఎంఐలకు కస్టమర్ మాత్రమే బాధ్యత వహిస్తారు.</u>
                      </span>
                    </li>
                    <li>
                      <strong><u>Keep amount in account before {ordinal(dueBeforeDay)} of every month.</u></strong>{" "}
                      Otherwise <strong className="underline">Rs.749/-</strong> charges should be paid extra to unlock
                      the device. And bank may incur charges according to their own policies.<br />
                      <span className="telugu-text font-semibold">
                        <u>ప్రతి నెలా {ordinal(dueBeforeDay)} తేదీకి ముందే ఖాతాలో తగిన మొత్తం ఉంచండి.</u> లేదంటే
                        పరికరాన్ని అన్‌లాక్ చేయడానికి <u>రూ. 749/-</u> అదనంగా చెల్లించాలి. మరియు బ్యాంక్ నిబంధనల
                        ప్రకారం అదనపు ఛార్జీలు పడవచ్చు.
                      </span>
                    </li>
                    <li>
                      Prevent double deductions by making payment online as an <i>advance EMI</i> before 7 days of the
                      due date (which is by the <strong>{ordinal(fundBeforeDay)}</strong> of the previous month).<br />
                      <span className="telugu-text font-semibold">
                        డబుల్ డిడక్షన్ (రెండుసార్లు కట్ కావడం) నివారించడానికి, గడువు తేదీకి 7 రోజుల ముందే (అంటే
                        మునుపటి నెల {ordinal(fundBeforeDay)} తేదీ నాటికి) <i>ఆన్‌లైన్‌లో అడ్వాన్స్ EMI</i> చెల్లించండి.
                      </span>
                    </li>
                    <li>
                      The device financed in Chola comes with a <u>locking mechanism</u>. If there is pending due; the
                      functions in device will be locked and they are only retrieved only after clearing the pending
                      dues.<br />
                      <span className="telugu-text font-semibold">
                        చోళాలో ఫైనాన్స్ చేయబడిన పరికరం <u>లాకింగ్ మెకానిజంతో</u> వస్తుంది. బకాయి ఉంటే పరికరంలోని
                        ఫంక్షన్‌లు లాక్ చేయబడతాయి మరియు బకాయిలన్నీ చెల్లించిన తర్వాత మాత్రమే అన్‌లాక్ చేయబడతాయి.
                      </span>
                    </li>
                    <li>
                      Chola is not responsible for any kind of theft and losing of product, and{" "}
                      <i>the emis are not meant to be skipped</i>.<br />
                      <span className="telugu-text font-semibold">
                        ఉత్పత్తి దొంగతనానికి లేదా పోగొట్టుకోవడానికి చోళా బాధ్యత వహించదు, మరియు{" "}
                        <i>ఈఎంఐలను ఎట్టి పరిస్థితుల్లోనూ ఆపివేయడానికి వీలులేదు.</i>
                      </span>
                    </li>
                  </ol>
                </div>

                {/* Conditional Device Insurance / Uninsured Box */}
                {isDeviceInsurance ? (
                  <div
                    className="p-2 border flex justify-between items-center gap-2"
                    style={{
                      backgroundColor: isColorTheme ? "#eff6ff" : "#ffffff",
                      borderColor: isColorTheme ? "#93c5fd" : "#000000",
                      color: isColorTheme ? "#172554" : "#000000",
                      fontSize: "10.5px",
                      lineHeight: 1.22,
                      ...exactPrintStyle,
                    }}
                  >
                    <div className="space-y-0.5 flex-1">
                      <p className="font-black uppercase tracking-wider underline flex items-center gap-1">
                        <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                        Device Insurance Policy (ACKO Mobile Insurance){" "}
                        <span className="telugu-text font-bold">మొబైల్ ఇన్సూరెన్స్ సమాచారం</span>
                      </p>
                      <ul className="list-disc list-outside pl-4 space-y-0.5 font-medium">
                        <li>
                          This device is secured by ACKO mobile insurance, which can be claimed for accidental damage and
                          liquid damage.<br />
                          <span className="telugu-text font-semibold">
                            ఈ పరికరం ACKO మొబైల్ ఇన్సూరెన్స్ ద్వారా రక్షించబడింది, దీనిని యాక్సిడెంటల్ డ్యామేజ్ మరియు
                            లిక్విడ్ డ్యామేజ్ కోసం క్లెయిమ్ చేయవచ్చు.
                          </span>
                        </li>
                        <li>
                          <strong><u>Strict Note:</u></strong> This plan <i>cannot be claimed for Theft cases</i> under
                          any circumstances.<br />
                          <span className="telugu-text font-semibold">
                            <u>గమనిక:</u> దొంగతనం (Theft) కేసులకు ఈ ప్లాన్ <i>వర్తించదు.</i>
                          </span>
                        </li>
                        <li>
                          Insurance coverage is valid for <strong>1 year</strong> and can be claimed for{" "}
                          <strong>once</strong> only.<br />
                          <span className="telugu-text font-semibold">
                            ఈ ఇన్సూరెన్స్ <strong>1 సంవత్సరం</strong> వరకు మరియు కేవలం <strong>ఒకసారి</strong> మాత్రమే
                            క్లెయిమ్ చేయడానికి చెల్లుబాటు అవుతుంది.
                          </span>
                        </li>
                        <li>
                          Insurance coverage gets completely void if the device is repaired at any service center other
                          than an authorized service center.<br />
                          <span className="telugu-text font-semibold">
                            అధికారిక సర్వీస్ సెంటర్ కాకుండా ఇతర సెంటర్లలో రిపేర్ చేస్తే ఇన్సూరెన్స్ వర్తించదు.
                          </span>
                        </li>
                      </ul>
                    </div>
                    <div className="bg-white p-1 rounded border border-black shrink-0 w-[96px] flex flex-col items-center justify-center text-center text-black">
                      <img
                        src={buildQrSrc(ACKO_APP_URL)}
                        alt="ACKO App QR"
                        crossOrigin="anonymous"
                        onError={(e) => {
                          e.currentTarget.style.display = "none";
                        }}
                        className="h-[72px] w-[72px] object-contain"
                      />
                      <span className="text-[8.5px] font-extrabold leading-tight mt-0.5">ACKO App</span>
                    </div>
                  </div>
                ) : (
                  <div
                    className="p-2 border flex items-start gap-1.5"
                    style={{
                      backgroundColor: isColorTheme ? "#fef2f2" : "#ffffff",
                      borderColor: isColorTheme ? "#fca5a5" : "#000000",
                      color: isColorTheme ? "#450a0a" : "#000000",
                      fontSize: "10.5px",
                      lineHeight: 1.22,
                      ...exactPrintStyle,
                    }}
                  >
                    <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <div className="space-y-0.5">
                      <p className="font-bold uppercase tracking-wider underline">
                        Insurance Status: Not Insured /{" "}
                        <span className="telugu-text font-bold">బీమా స్థితి: బీమా లేదు</span>
                      </p>
                      <p className="font-medium">
                        <i>The financed device is not insured and not covered by policy.</i><br />
                        <span className="telugu-text font-semibold">
                          <i>ఫైనాన్స్ చేయబడిన పరికరానికి ఎలాంటి ఇన్సూరెన్స్ లేదా పాలసీ వర్తించదు.</i>
                        </span>
                      </p>
                    </div>
                  </div>
                )}
              </div>

              {/* Classic Notice Footer */}
              <div className="pt-1 border-t border-black">
                <div
                  className="p-1.5 border flex items-start gap-1.5"
                  style={{
                    backgroundColor: isColorTheme ? "#fffbeb" : "#ffffff",
                    borderColor: isColorTheme ? "#fcd34d" : "#000000",
                    color: isColorTheme ? "#451a03" : "#000000",
                    fontSize: "10.5px",
                    lineHeight: 1.2,
                    ...exactPrintStyle,
                  }}
                >
                  <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                  <p>
                    <strong><u>Important Notice:</u></strong> Ensure funds are deposited before the{" "}
                    <strong>{ordinal(dueBeforeDay)} of every month</strong> to prevent automatic device locking and{" "}
                    <u>Rs. 749/-</u> unlock penalty charges.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Loan Details Dialog */}
      <Dialog open={loanDetailsOpen} onOpenChange={setLoanDetailsOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Loan Details</DialogTitle>
            <DialogDescription>
              Update loan numbers, tenure, first EMI date, split rule, and add-ons.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-1">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <Label htmlFor="emi-loan-no" className="text-[11px]">Loan No.</Label>
                <Input
                  id="emi-loan-no"
                  value={loanNo}
                  onChange={(e) => setLoanNo(e.target.value)}
                  placeholder="CDAP000127..."
                  className="font-mono"
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="emi-base-loan" className="text-[11px]">Net Loan (₹)</Label>
                <Input
                  id="emi-base-loan"
                  type="number"
                  min="0"
                  step="0.01"
                  inputMode="decimal"
                  value={baseLoanAmount}
                  onChange={(e) => setBaseLoanAmount(e.target.value)}
                  placeholder="Excl. add-ons"
                  className="font-mono"
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="emi-product-cost" className="text-[11px]">Product Cost (₹)</Label>
                <Input
                  id="emi-product-cost"
                  type="number"
                  min="0"
                  step="0.01"
                  inputMode="decimal"
                  value={productCost}
                  onChange={(e) => {
                    setProductEdited(true);
                    setProductCost(e.target.value);
                  }}
                  placeholder="For ACKO slab"
                  className="font-mono"
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="emi-tenure" className="text-[11px]">Tenure (1–{MAX_EMI_TENURE}m)</Label>
                <Input
                  id="emi-tenure"
                  type="number"
                  min="1"
                  max={MAX_EMI_TENURE}
                  step="1"
                  inputMode="numeric"
                  value={tenureMonths}
                  onChange={(e) => {
                    const raw = e.target.value;
                    if (raw === "") return setTenureMonths("");
                    const n = Math.min(MAX_EMI_TENURE, Math.max(0, Math.round(toNumber(raw, 0))));
                    setTenureMonths(String(n));
                  }}
                  className="font-mono"
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="emi-first-date" className="text-[11px]">First EMI Date</Label>
                <Input
                  id="emi-first-date"
                  type="date"
                  value={firstEmiDate}
                  onChange={(e) => setFirstEmiDate(e.target.value)}
                />
              </div>

              <div className="space-y-1">
                <Label className="text-[11px]">Split Rule</Label>
                <div className="grid grid-cols-3 gap-1">
                  {ROUNDING_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      title={opt.hint}
                      onClick={() => handleRoundingChange(opt.id)}
                      className={`h-8 rounded-md border px-1 text-[10px] font-bold transition-colors truncate ${
                        roundingMode === opt.id
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-card text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {opt.id === "auto" ? "Auto" : opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="space-y-1.5 pt-2 border-t border-border/60">
              <Label className="text-[11px]">Add-ons</Label>
              <div className="flex flex-wrap items-center gap-1.5">
                <label
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[10.5px] font-semibold cursor-pointer transition-colors ${
                    isDeviceInsurance
                      ? "border-primary bg-primary/10 text-foreground"
                      : "border-border bg-card text-muted-foreground"
                  } ${!activeAcko ? "opacity-50 cursor-not-allowed" : ""}`}
                >
                  <input
                    type="checkbox"
                    disabled={!activeAcko}
                    checked={isDeviceInsurance}
                    onChange={() => toggleAddon(ACKO_ID)}
                    className="h-3 w-3 accent-primary"
                  />
                  <span>ACKO ({activeAcko ? formatINR(activeAcko.amount) : "N/A"})</span>
                </label>

                {AVAILABLE_ADDONS.map((addon) => {
                  const checked = selectedAddons.includes(addon.id);
                  return (
                    <label
                      key={addon.id}
                      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[10.5px] font-semibold cursor-pointer transition-colors ${
                        checked
                          ? "border-primary bg-primary/10 text-foreground"
                          : "border-border bg-card text-muted-foreground"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleAddon(addon.id)}
                        className="h-3 w-3 accent-primary"
                      />
                      <span>{addon.name} ({formatINR(addon.amount)})</span>
                    </label>
                  );
                })}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button onClick={() => setLoanDetailsOpen(false)}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Billing Day Settings Dialog */}
      <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Default EMI Billing Day</DialogTitle>
            <DialogDescription>
              Saved on this device. Short months (e.g. February) automatically clamp to the last valid day.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5 py-1">
            <Label htmlFor="draft-day-input">Day of Month (1–31)</Label>
            <Input
              id="draft-day-input"
              type="number"
              min="1"
              max="31"
              step="1"
              value={draftDay}
              onChange={(e) => setDraftDay(e.target.value)}
              className="font-mono"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSettingsOpen(false)}>
              Cancel
            </Button>
            <Button onClick={saveSettings}>Save Setting</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}