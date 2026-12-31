// src/pages/InvoiceView.jsx
// Redesigned Invoice View with multi-page PDF export (allowTaint: false + useCORS: true),
// safe Android cache+Share export, accurate ACKO resolution, and full cache invalidation.
import { useState, useRef, useEffect } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import html2canvas from "html2canvas";
import { jsPDF } from "jspdf";
import {
  ArrowLeft,
  Download,
  Image as ImageIcon,
  Share2,
  Printer,
  Trash2,
  ShieldPlus,
  Calculator,
  ZoomIn,
  ZoomOut,
  Loader2,
} from "lucide-react";
import { Invoice, patchInvoiceInCache, removeInvoicesFromCache } from "@/api/invoices";
import { VendorProfile } from "@/api/vendorProfiles";
import { useAuth } from "@/lib/AuthContext";
import {
  ACKO_ID,
  AVAILABLE_ADDONS,
  calculateAckoPlan,
  compileAddonsFromIds,
  resolveInvoiceAddons,
} from "@/lib/addons";
import { formatINR, sanitizeFileName, toNumber } from "@/lib/domain/gst";
import { exportFile, isShareCancelled } from "@/lib/domain/exports";
import { MAX_EMI_TENURE } from "@/lib/domain/emi";
import InvoiceTemplate from "@/components/invoice/InvoiceTemplate";
import { ErrorState, LoadingScreen } from "@/components/shared/PagePrimitives";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "sonner";

export default function InvoiceView() {
  const { id } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const templateRef = useRef(null);

  const [exporting, setExporting] = useState("");
  const [stampScale, setStampScale] = useState(1);
  const [previewZoom, setPreviewZoom] = useState(0.85);
  const [editOpen, setEditOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editAddonIds, setEditAddonIds] = useState([]);
  const [emiOpen, setEmiOpen] = useState(false);
  const [emiTenure, setEmiTenure] = useState("12");
  const [emiBaseLoan, setEmiBaseLoan] = useState("");

  useEffect(() => {
    const updateZoom = () => {
      const w = window.innerWidth;
      if (w < 480) setPreviewZoom(Math.max(0.4, (w - 32) / 794));
      else if (w < 900) setPreviewZoom(Math.max(0.55, (w - 64) / 794));
      else setPreviewZoom(0.92);
    };
    updateZoom();
    window.addEventListener("resize", updateZoom);
    return () => window.removeEventListener("resize", updateZoom);
  }, []);

  const {
    data: invoice,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ["invoice", id],
    queryFn: async () => {
      // Check in-memory list cache first -> 0 Postgres egress when navigating from list!
      const cachedList = queryClient.getQueryData(["invoices", user?.id]);
      const fromList = Array.isArray(cachedList) ? cachedList.find((r) => r.id === id) : null;
      if (fromList && (fromList.vendor_address !== undefined || fromList.vendor_stamp_url !== undefined)) {
        return fromList;
      }
      return Invoice.getFullById(id);
    },
    enabled: Boolean(id && user?.id),
    staleTime: Infinity,
  });

  const { data: vendor } = useQuery({
    queryKey: ["vendor-profile", invoice?.vendor_id],
    queryFn: async () => {
      // Resolve vendor from cached list first -> 0 extra Postgres request!
      const cachedVendors = queryClient.getQueryData(["vendor-profiles", user?.id]);
      if (Array.isArray(cachedVendors)) {
        const hit = cachedVendors.find((v) => v.id === invoice.vendor_id);
        if (hit) return hit;
      }
      const list = await VendorProfile.list(500);
      queryClient.setQueryData(["vendor-profiles", user?.id], list);
      return list.find((v) => v.id === invoice.vendor_id) || null;
    },
    enabled: Boolean(invoice?.vendor_id),
    staleTime: Infinity,
  });

  const updateMutation = useMutation({
    mutationFn: (patch) => Invoice.update(id, patch),
    onSuccess: (updatedRow) => {
      patchInvoiceInCache(queryClient, updatedRow);
      setEditOpen(false);
      toast.success("Invoice add-ons updated.");
    },
    onError: (err) => toast.error(err?.message || "Failed to update add-ons."),
  });

  const deleteMutation = useMutation({
    mutationFn: () => Invoice.delete(id),
    onSuccess: () => {
      removeInvoicesFromCache(queryClient, [id]);
      toast.success("Invoice deleted.");
      navigate("/invoices", { replace: true });
    },
    onError: (err) => toast.error(err?.message || "Failed to delete invoice."),
  });

  const resolvedAddons = invoice ? resolveInvoiceAddons(invoice) : { ids: [], insuranceEligible: false };
  const productPrice = toNumber(invoice?.product_price || invoice?.grand_total, 0);
  const ackoPlan = calculateAckoPlan(productPrice);
  const activeAddons = compileAddonsFromIds(resolvedAddons.ids, productPrice);
  const activeAddonsTotal = activeAddons.reduce((s, a) => s + toNumber(a.amount, 0), 0);

  const openEditAddons = () => {
    setEditAddonIds(resolvedAddons.ids);
    setEditOpen(true);
  };

  const openEmiModal = () => {
    const t = Math.min(MAX_EMI_TENURE, Math.max(1, Math.round(toNumber(invoice?.tenure, 12))));
    setEmiTenure(String(t));
    // Always keep base loan clear (excl. add-ons) to prevent double-counting
    const rawLoan = toNumber(invoice?.loan_amount, 0);
    setEmiBaseLoan(rawLoan > 0 ? String(rawLoan) : String(Math.max(0, productPrice)));
    setEmiOpen(true);
  };

  const goToEmiCalculator = () => {
    const tenureNum = Math.min(MAX_EMI_TENURE, Math.max(1, Math.round(toNumber(emiTenure, 12))));
    navigate("/emi-calculator", {
      state: {
        loanNo: invoice?.delivery_order_number || invoice?.invoice_number || "",
        doDate: invoice?.invoice_date || "",
        productCost: productPrice,
        netLoanAmount: Math.max(0, toNumber(emiBaseLoan, 0)),
        tenure: tenureNum,
        addons: activeAddons,
        hasAcko: activeAddons.some((a) => a.id === ACKO_ID),
        ackoAmount: activeAddons.find((a) => a.id === ACKO_ID)?.amount || null,
      },
    });
  };

  const renderCanvas = async () => {
    const src = templateRef.current;
    if (!src) throw new Error("Invoice template is not ready.");

    if (document.fonts?.ready) {
      try {
        await document.fonts.ready;
      } catch {
        // continue with fallback metrics
      }
    }

    // Clone into a fresh, unscaled 794px offscreen stage so html2canvas NEVER inherits
    // the preview wrapper's CSS transform: scale(...) (which caused squished/overlapping text).
    const host = document.createElement("div");
    host.style.position = "fixed";
    host.style.left = "-12000px";
    host.style.top = "0px";
    host.style.width = "794px";
    host.style.background = "#ffffff";
    host.style.zIndex = "-1";
    host.style.pointerEvents = "none";
    host.style.transform = "none";

    const clone = src.cloneNode(true);
    clone.style.transform = "none";
    clone.style.width = "794px";
    clone.style.maxWidth = "794px";
    clone.style.margin = "0";
    clone.style.boxSizing = "border-box";
    // Compensate html2canvas 1.4.1 inline-block pill baseline offset so exported badges center cleanly
    clone.querySelectorAll("[data-export-pill]").forEach((el) => {
      el.style.paddingTop = "1px";
      el.style.paddingBottom = "7px";
      el.style.lineHeight = "1.1";
    });
    host.appendChild(clone);
    document.body.appendChild(host);

    try {
      const imgs = Array.from(clone.querySelectorAll("img"));
      await Promise.all(
        imgs.map((img) =>
          img.complete
            ? Promise.resolve()
            : new Promise((resolve) => {
                img.addEventListener("load", resolve, { once: true });
                img.addEventListener("error", resolve, { once: true });
                setTimeout(resolve, 3500);
              })
        )
      );

      // Give browser one layout tick at exact 794px
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

      return await html2canvas(clone, {
        scale: 2,
        useCORS: true,
        allowTaint: false,
        backgroundColor: "#ffffff",
        width: 794,
        windowWidth: 1024,
        scrollX: 0,
        scrollY: 0,
        logging: false,
      });
    } finally {
      document.body.removeChild(host);
    }
  };

  const safeBaseName = sanitizeFileName(invoice?.invoice_number || "invoice", "invoice");

  const handleDownloadPdf = async () => {
    setExporting("pdf");
    try {
      const canvas = await renderCanvas();
      const imgData = canvas.toDataURL("image/png");
      const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
      const pageW = pdf.internal.pageSize.getWidth();
      const pageH = pdf.internal.pageSize.getHeight();
      const imgH = (canvas.height * pageW) / canvas.width;

      let heightLeft = imgH;
      let position = 0;
      pdf.addImage(imgData, "PNG", 0, position, pageW, imgH);
      heightLeft -= pageH;

      // Multi-page loop prevents silent bottom truncation for tall invoices
      while (heightLeft > 1) {
        position = heightLeft - imgH;
        pdf.addPage();
        pdf.addImage(imgData, "PNG", 0, position, pageW, imgH);
        heightLeft -= pageH;
      }

      const blob = pdf.output("blob");
      const res = await exportFile({
        blob,
        fileName: `${safeBaseName}.pdf`,
        mimeType: "application/pdf",
        title: `Invoice ${invoice?.invoice_number}`,
      });
      toast.success(res.mode === "native-share" ? "PDF ready to share or save." : "PDF downloaded.");
    } catch (err) {
      console.error("PDF export error:", err);
      toast.error(err?.message || "Could not export PDF. Check stamp image CORS headers.");
    } finally {
      setExporting("");
    }
  };

  const handleDownloadJpg = async () => {
    setExporting("jpg");
    try {
      const canvas = await renderCanvas();
      const blob = await new Promise((resolve, reject) =>
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Image generation failed."))), "image/jpeg", 0.95)
      );
      await exportFile({
        blob,
        fileName: `${safeBaseName}.jpg`,
        mimeType: "image/jpeg",
        title: `Invoice ${invoice?.invoice_number}`,
      });
      toast.success("JPG exported.");
    } catch (err) {
      toast.error(err?.message || "Could not export JPG.");
    } finally {
      setExporting("");
    }
  };

  const handleShare = async () => {
    setExporting("share");
    try {
      const canvas = await renderCanvas();
      const blob = await new Promise((resolve, reject) =>
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Share image failed."))), "image/jpeg", 0.92)
      );
      const res = await exportFile({
        blob,
        fileName: `${safeBaseName}.jpg`,
        mimeType: "image/jpeg",
        title: `Invoice ${invoice?.invoice_number}`,
        preferShare: true,
      });
      if (res.mode === "download") toast.info("Direct sharing unavailable; image downloaded instead.");
      else toast.success("Invoice shared.");
    } catch (err) {
      if (!isShareCancelled(err)) {
        toast.error(err?.message || "Could not share invoice.");
      }
    } finally {
      setExporting("");
    }
  };

  if (isLoading) return <LoadingScreen label="Loading invoice..." />;
  if (isError) {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-background p-4">
        <ErrorState title="Failed to load invoice" message={error?.message} onRetry={() => refetch()} />
      </div>
    );
  }
  if (!invoice) {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-background p-4">
        <ErrorState
          title="Invoice not found"
          message="It may have been deleted or you may not have permission to view it."
          onRetry={() => navigate("/invoices")}
        />
      </div>
    );
  }

  return (
    <div className="min-h-dvh flex flex-col bg-transparent text-foreground">
      {/* Floating Glass Action Bar */}
      <header className="sticky top-0 z-30 px-3 sm:px-6 pt-3 pt-safe">
        <div className="mx-auto max-w-6xl rounded-2xl surface-glass overflow-hidden shadow-card">
          <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 sm:px-4">
            <div className="flex items-center gap-2.5 min-w-0">
              <Button variant="outline" size="icon-sm" aria-label="Back to invoices" onClick={() => navigate("/invoices")}>
                <ArrowLeft className="h-4 w-4" />
              </Button>
              <div className="min-w-0">
                <div className="font-mono text-sm font-extrabold text-foreground truncate">{invoice.invoice_number}</div>
                <div className="text-[11px] text-muted-foreground truncate">{invoice.customer_name}</div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <Button size="xs" variant="outline" onClick={openEditAddons}>
                <ShieldPlus className="h-3.5 w-3.5" /> Add-ons ({activeAddons.length})
              </Button>
              <Button size="xs" variant="outline" onClick={openEmiModal}>
                <Calculator className="h-3.5 w-3.5" /> EMI Sheet
              </Button>
              <Button size="xs" variant="outline" onClick={handleDownloadJpg} disabled={Boolean(exporting)}>
                {exporting === "jpg" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImageIcon className="h-3.5 w-3.5" />} JPG
              </Button>
              <Button size="xs" variant="default" onClick={handleDownloadPdf} disabled={Boolean(exporting)}>
                {exporting === "pdf" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />} PDF
              </Button>
              <Button size="xs" variant="outline" onClick={handleShare} disabled={Boolean(exporting)}>
                {exporting === "share" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Share2 className="h-3.5 w-3.5" />}
              </Button>
              <Button size="xs" variant="outline" onClick={() => window.print()} aria-label="Print invoice">
                <Printer className="h-3.5 w-3.5" />
              </Button>
              <Button size="xs" variant="ghost" onClick={() => setConfirmDelete(true)} aria-label="Delete invoice">
                <Trash2 className="h-3.5 w-3.5 text-destructive" />
              </Button>
            </div>
          </div>

          {/* Zoom & Stamp Scale Strip */}
          <div className="border-t border-border/60 bg-muted/40 px-4 py-1.5">
            <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
              <div className="flex items-center gap-2">
                <span className="font-semibold">Stamp Scale:</span>
                <input
                  type="range"
                  min="0.6"
                  max="2.2"
                  step="0.1"
                  value={stampScale}
                  onChange={(e) => setStampScale(Number(e.target.value))}
                  className="w-24 accent-primary"
                  aria-label="Stamp scale"
                />
                <span className="font-mono font-bold text-foreground">{stampScale.toFixed(1)}×</span>
              </div>
              <div className="flex items-center gap-1.5">
                <Button size="icon-xs" variant="ghost" aria-label="Zoom out" onClick={() => setPreviewZoom((z) => Math.max(0.35, Number((z - 0.1).toFixed(2))))}>
                  <ZoomOut className="h-3.5 w-3.5" />
                </Button>
                <span className="font-mono font-bold text-foreground w-11 text-center">{Math.round(previewZoom * 100)}%</span>
                <Button size="icon-xs" variant="ghost" aria-label="Zoom in" onClick={() => setPreviewZoom((z) => Math.min(1.3, Number((z + 0.1).toFixed(2))))}>
                  <ZoomIn className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          </div>
        </div>
      </header>

      {/* Preview Canvas */}
      <main className="relative flex-1 overflow-auto p-4 sm:p-8 flex justify-center pb-safe dot-grid">
        <div
          className="origin-top shadow-elevated rounded-xl overflow-hidden bg-white ring-1 ring-border/50"
          style={{
            width: `${794 * previewZoom}px`,
            minHeight: `${1050 * previewZoom}px`,
          }}
        >
          <div
            style={{
              transform: `scale(${previewZoom})`,
              transformOrigin: "top left",
              width: "794px",
            }}
          >
            <InvoiceTemplate ref={templateRef} invoice={invoice} vendor={vendor} stampScale={stampScale} />
          </div>
        </div>
      </main>

      {/* Edit Add-ons Dialog */}
      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Add-ons — {invoice.invoice_number}</DialogTitle>
            <DialogDescription>Changes save immediately to this invoice with explicit insurance status.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <label className={`flex items-center justify-between rounded-xl border p-3 cursor-pointer ${editAddonIds.includes(ACKO_ID) ? "border-primary bg-primary/5" : "border-border"} ${!ackoPlan ? "opacity-60 cursor-not-allowed" : ""}`}>
              <div className="flex items-center gap-2.5">
                <input
                  type="checkbox"
                  disabled={!ackoPlan}
                  checked={Boolean(ackoPlan && editAddonIds.includes(ACKO_ID))}
                  onChange={() =>
                    setEditAddonIds((prev) => prev.includes(ACKO_ID) ? prev.filter((x) => x !== ACKO_ID) : [...prev, ACKO_ID])
                  }
                  className="h-4 w-4 rounded accent-primary"
                />
                <span className="text-xs font-bold">ACKO ADLD Mobile Insurance</span>
              </div>
              <span className="font-mono text-xs font-bold text-primary">{ackoPlan ? formatINR(ackoPlan.amount) : "N/A"}</span>
            </label>

            {AVAILABLE_ADDONS.map((addon) => {
              const checked = editAddonIds.includes(addon.id);
              return (
                <label key={addon.id} className={`flex items-center justify-between rounded-xl border p-3 cursor-pointer ${checked ? "border-primary bg-primary/5" : "border-border"}`}>
                  <div className="flex items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setEditAddonIds((prev) => prev.includes(addon.id) ? prev.filter((x) => x !== addon.id) : [...prev, addon.id])
                      }
                      className="h-4 w-4 rounded accent-primary"
                    />
                    <span className="text-xs font-bold">{addon.name}</span>
                  </div>
                  <span className="font-mono text-xs font-bold text-primary">{formatINR(addon.amount)}</span>
                </label>
              );
            })}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditOpen(false)}>Cancel</Button>
            <Button
              disabled={updateMutation.isPending}
              onClick={() => {
                const compiled = compileAddonsFromIds(editAddonIds, productPrice);
                updateMutation.mutate({
                  addons: compiled,
                  insurance_eligible: compiled.some((a) => a.id === ACKO_ID),
                });
              }}
            >
              {updateMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Save Add-ons
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Open in EMI Calculator Dialog (no double counting!) */}
      <Dialog open={emiOpen} onOpenChange={setEmiOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Generate EMI Schedule</DialogTitle>
            <DialogDescription>
              Enter the <strong>base loan amount excluding add-ons</strong>. Selected add-ons ({formatINR(activeAddonsTotal)}) will be added once in the calculator.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="modal-base-loan">Base Loan Amount (excl. Add-ons)</Label>
              <Input
                id="modal-base-loan"
                type="number"
                min="0"
                step="0.01"
                value={emiBaseLoan}
                onChange={(e) => setEmiBaseLoan(e.target.value)}
                className="font-mono"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="modal-tenure">Tenure (1–{MAX_EMI_TENURE} Months)</Label>
              <Input
                id="modal-tenure"
                type="number"
                min="1"
                max={MAX_EMI_TENURE}
                step="1"
                value={emiTenure}
                onChange={(e) => setEmiTenure(e.target.value)}
                className="font-mono"
              />
            </div>
            <div className="rounded-xl bg-muted/60 p-3 text-xs space-y-1 font-mono">
              <div className="flex justify-between"><span className="font-sans text-muted-foreground">Base Loan</span><span>{formatINR(toNumber(emiBaseLoan))}</span></div>
              <div className="flex justify-between"><span className="font-sans text-muted-foreground">Add-ons ({activeAddons.length})</span><span>{formatINR(activeAddonsTotal)}</span></div>
              <div className="flex justify-between border-t border-border pt-1 font-bold"><span className="font-sans">Total EMI Principal</span><span className="text-primary">{formatINR(toNumber(emiBaseLoan) + activeAddonsTotal)}</span></div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEmiOpen(false)}>Cancel</Button>
            <Button onClick={goToEmiCalculator}>Open EMI Calculator</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation */}
      <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete {invoice.invoice_number}?</DialogTitle>
            <DialogDescription>This permanently removes the invoice from your account.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmDelete(false)}>Cancel</Button>
            <Button variant="destructive" disabled={deleteMutation.isPending} onClick={() => deleteMutation.mutate()}>
              {deleteMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Delete Invoice
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
