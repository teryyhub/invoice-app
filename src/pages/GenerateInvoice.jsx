// src/pages/GenerateInvoice.jsx
// Redesigned 2-column Create Invoice workspace with exact GST-inclusive math,
// explicit insurance_eligible persistence, year-aware MMM XXX numbering,
// universal A-B scheme tenure calculation, visible Net Loan Amount slot,
// DO boilerplate scrubbing, admin-editable optional service pricing,
// and duplicate IMEI / EMI-DO detection.
import { useState, useMemo, useRef, useEffect } from "react";
import { useNavigate, Link } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Upload,
  FileCheck2,
  AlertTriangle,
  Store,
  Loader2,
  RotateCcw,
  Receipt,
  ShieldCheck,
  ArrowRight,
  FileText,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { Invoice, patchInvoiceInCache } from "@/api/invoices";
import { VendorProfile } from "@/api/vendorProfiles";
import { uploadFile } from "@/api/storage";
import { extractDataFromFile, stripDoBoilerplate } from "@/api/extractor";
import { useAuth } from "@/lib/AuthContext";
import {
  ACKO_ID,
  calculateAckoPlan,
  compileAddonsFromIds,
  getConfiguredAddons,
  syncAddonPricingFromRemote,
} from "@/lib/addons";
import { formatINR2, splitGstInclusive, toNumber } from "@/lib/domain/gst";
import { parseDeliveryDate, todayISO } from "@/lib/domain/dates";
import {
  getNextInvoiceNumber,
  getVendorAddress,
  getVendorCode,
  getVendorGstin,
  getVendorName,
  normalizeMobile,
  parseSchemeCode,
} from "@/lib/domain/vendor";
import { MAX_EMI_TENURE } from "@/lib/domain/emi";
import { PageHeader, SectionCard } from "@/components/shared/PagePrimitives";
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

const EMPTY_FORM = () => ({
  invoice_date: todayISO(),
  delivery_order_number: "",
  customer_name: "",
  customer_mobile: "",
  customer_address: "",
  mode: "CHOLA",
  product_description: "",
  product_model: "",
  imei_serial: "",
  product_price: "",
  scheme_name: "",
  tenure: "",
  loan_amount: "",
  selected_addons: [],
  insurance_eligible: true,
});

const VALID_MONTHS = new Set([
  "JAN",
  "FEB",
  "MAR",
  "APR",
  "MAY",
  "JUN",
  "JUL",
  "AUG",
  "SEP",
  "OCT",
  "NOV",
  "DEC",
]);

function cleanAddress(raw) {
  return stripDoBoilerplate(raw);
}

function normalizeEmiKey(val) {
  return String(val || "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "");
}

function normalizeImeiKey(val) {
  return String(val || "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "");
}

function normalizeInvoiceNumberFormat(raw, fallbackDate) {
  const cleaned = String(raw || "")
    .trim()
    .toUpperCase()
    .replace(/^DEV\b/, "DEC")
    .replace(/[_/-]+/g, " ")
    .replace(/\s+/g, " ");

  const match = cleaned.match(/^([A-Z]{3})\s*(\d{1,4})$/);
  if (match) {
    const month = match[1] === "DEV" ? "DEC" : match[1];
    if (VALID_MONTHS.has(month)) {
      return `${month} ${match[2].padStart(3, "0")}`;
    }
  }
  return getNextInvoiceNumber([], fallbackDate);
}

function extractSchemeCodeToken(scheme) {
  const raw = String(scheme || "").trim().toUpperCase();
  if (!raw) return "";

  const parts = raw.split(/[_-]+/).filter(Boolean);
  for (const part of parts) {
    if (/^(?:ABV|BLW|MIN|MAX|SUB|NO)\d*[A-Z0-9]*$/i.test(part)) continue;
    if (/^\d{2,3}$/.test(part)) return part;
    if (/^\d{1,2}\/\d+$/.test(part)) return part;
  }

  const fromDomain = parseSchemeCode(raw);
  if (fromDomain) return String(fromDomain);
  return "";
}

function validSubtractTenure(a, b) {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  const diff = a - b;
  if (diff >= 1 && diff <= MAX_EMI_TENURE) return diff;
  return null;
}

function parseSchemeParts(scheme) {
  const raw = String(scheme || "").trim().toUpperCase();
  if (!raw) return null;

  const pairMatch = raw.match(/(?:^|[_-])(\d{1,2})[_-](\d{1,2})(?:$|[_-])/);
  if (pairMatch && !/^(?:ABV|BLW|MIN|MAX|SUB|NO)/i.test(raw)) {
    const a = Number(pairMatch[1]);
    const b = Number(pairMatch[2]);
    const tenure = validSubtractTenure(a, b);
    if (tenure !== null) {
      return { xy: tenure, z: b, code: `${a}_${b}` };
    }
  }

  const token = extractSchemeCodeToken(raw);
  if (token) {
    const slashMatch = token.match(/^(\d{1,2})\/(\d{1,2})$/);
    if (slashMatch) {
      const a = Number(slashMatch[1]);
      const b = Number(slashMatch[2]);
      const tenure = validSubtractTenure(a, b);
      if (tenure !== null) {
        return { xy: tenure, z: b, code: token };
      }
    }

    if (/^\d{3}$/.test(token)) {
      const a = Number(token.slice(0, 2));
      const b = Number(token.slice(2));
      const tenure = validSubtractTenure(a, b);
      if (tenure !== null) {
        return { xy: tenure, z: b, code: token };
      }
    }

    if (/^\d{2}$/.test(token)) {
      const a = Number(token.slice(0, 1));
      const b = Number(token.slice(1));
      const tenure = validSubtractTenure(a, b);
      if (tenure !== null) {
        return { xy: tenure, z: b, code: token };
      }
    }
  }

  const explicitMonths = raw.match(/\b(\d{1,2})\s*(?:M|MO|MOS|MONTHS?)\b/);
  if (explicitMonths) {
    const tenure = Number(explicitMonths[1]);
    if (tenure >= 1 && tenure <= MAX_EMI_TENURE) {
      return { xy: tenure, z: 0, code: token || raw };
    }
  }

  return null;
}

function deriveTenureFromScheme(scheme) {
  const parts = parseSchemeParts(scheme);
  return parts ? String(parts.xy) : "";
}

function formatSchemeFromTenure(tenure, currentScheme = "") {
  const xy = Math.round(toNumber(tenure, 0));
  if (xy < 1 || xy > MAX_EMI_TENURE) return currentScheme;

  const raw = String(currentScheme || "").trim().toUpperCase();
  const existing = parseSchemeParts(raw);
  const z = existing ? existing.z : 0;
  const prefixMatch = raw.match(/^([A-Z]+)[_-]/);
  const prefix = prefixMatch ? `${prefixMatch[1]}_` : "";
  const suffixMatch = raw.match(/[_-]((?:ABV|BLW|MIN|MAX|SUB|NO)\d*[A-Z0-9]*)$/i);
  const suffix = suffixMatch ? `_${suffixMatch[1].toUpperCase()}` : "";
  return `${prefix}${xy}_${z}${suffix}`;
}

export default function GenerateInvoice() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const fileInputRef = useRef(null);

  const [form, setForm] = useState(EMPTY_FORM);
  const [formExpanded, setFormExpanded] = useState(false);
  const [loanDetailsOpen, setLoanDetailsOpen] = useState(false);
  const [tenureManuallyEdited, setTenureManuallyEdited] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [uploadStatus, setUploadStatus] = useState(null);
  const [selectedDoFile, setSelectedDoFile] = useState(null);
  const [archiveDoFile, setArchiveDoFile] = useState(false);
  const [fileUrl, setFileUrl] = useState("");
  const [matchedVendor, setMatchedVendor] = useState(null);
  const [vendorHint, setVendorHint] = useState("");
  const [extractedVendorMeta, setExtractedVendorMeta] = useState({ name: "", address: "" });
  const [availableAddons, setAvailableAddons] = useState(() => getConfiguredAddons());

  useEffect(() => {
    let active = true;
    syncAddonPricingFromRemote().then((fresh) => {
      if (active) setAvailableAddons(fresh);
    });
    return () => {
      active = false;
    };
  }, []);

  const { data: vendors = [], isLoading: loadingVendors } = useQuery({
    queryKey: ["vendor-profiles", user?.id],
    queryFn: () => VendorProfile.list(500),
    enabled: !!user?.id,
    staleTime: Infinity,
  });

  const { data: invoices = [] } = useQuery({
    queryKey: ["invoices", user?.id],
    queryFn: () => Invoice.list(10000),
    enabled: !!user?.id,
    staleTime: Infinity,
  });

  const createMutation = useMutation({
    mutationFn: async ({ payload, fileToArchive }) => {
      let finalUrl = payload.delivery_order_url || "";
      if (fileToArchive) {
        const uploaded = await uploadFile(fileToArchive, "delivery-orders");
        finalUrl = uploaded.file_url;
      }
      return Invoice.create({ ...payload, delivery_order_url: finalUrl });
    },
    onSuccess: (created) => {
      patchInvoiceInCache(queryClient, created);
      toast.success(`Invoice ${created.invoice_number} created!`);
      navigate(`/invoice/${created.id}`);
    },
    onError: (err) => {
      toast.error(err?.message || "Failed to save invoice.");
    },
  });

  const basePrice = toNumber(form.product_price, 0);
  const gst = useMemo(() => splitGstInclusive(basePrice, 0.18), [basePrice]);
  const calculatedAcko = useMemo(() => calculateAckoPlan(basePrice), [basePrice]);

  const duplicateInvoice = useMemo(() => {
    const imei = normalizeImeiKey(form.imei_serial);
    if (imei.length < 5) return null;
    return (
      invoices.find((inv) => normalizeImeiKey(inv?.imei_serial) === imei) || null
    );
  }, [form.imei_serial, invoices]);

  const duplicateEmiInvoice = useMemo(() => {
    const key = normalizeEmiKey(form.delivery_order_number);
    if (key.length < 5) return null;
    return (
      invoices.find((inv) => normalizeEmiKey(inv?.delivery_order_number) === key) || null
    );
  }, [form.delivery_order_number, invoices]);

  const previewInvoiceNumber = useMemo(() => {
    const generated = getNextInvoiceNumber(invoices, form.invoice_date);
    return normalizeInvoiceNumberFormat(generated, form.invoice_date);
  }, [invoices, form.invoice_date]);

  const selectedAddonItems = useMemo(
    () => compileAddonsFromIds(form.selected_addons, basePrice),
    [form.selected_addons, basePrice, availableAddons]
  );
  const addonsTotal = selectedAddonItems.reduce((s, a) => s + toNumber(a.amount, 0), 0);

  const setField = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const toggleAddon = (id) => {
    setForm((prev) => {
      const exists = prev.selected_addons.includes(id);
      const nextIds = exists
        ? prev.selected_addons.filter((x) => x !== id)
        : [...prev.selected_addons, id];
      return {
        ...prev,
        selected_addons: nextIds,
        insurance_eligible: id === ACKO_ID ? !exists : prev.insurance_eligible,
      };
    });
  };

  const resetAll = () => {
    setForm(EMPTY_FORM());
    setFormExpanded(false);
    setTenureManuallyEdited(false);
    setSelectedDoFile(null);
    setArchiveDoFile(false);
    setFileUrl("");
    setUploadStatus(null);
    setMatchedVendor(null);
    setVendorHint("");
    setExtractedVendorMeta({ name: "", address: "" });
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (e.target) e.target.value = "";
    if (!file) return;

    setExtracting(true);
    setUploadStatus(null);

    try {
      const result = await extractDataFromFile(file);
      const d = result?.output || {};

      if (d.imei_serial) {
        const imeiKey = normalizeImeiKey(d.imei_serial);
        const dupe = invoices.find(
          (inv) => normalizeImeiKey(inv?.imei_serial) === imeiKey
        );
        if (dupe) {
          toast.warning(`Duplicate IMEI detected (existing bill ${dupe.invoice_number}).`);
        }
      }

      const doKey = normalizeEmiKey(d.delivery_order_number);
      if (doKey.length >= 5) {
        const dupeDo = invoices.find(
          (inv) => normalizeEmiKey(inv?.delivery_order_number) === doKey
        );
        if (dupeDo) {
          toast.warning(`Duplicate EMI/DO detected (existing bill ${dupeDo.invoice_number}).`);
        }
      }

      setSelectedDoFile(file);
      setFileUrl("");

      if (result.status === "success" && result.output) {
        const code = String(d.vendor_code || "").trim().toUpperCase();
        const foundVendor = code
          ? vendors.find((v) => getVendorCode(v) === code)
          : null;

        if (foundVendor) {
          setMatchedVendor(foundVendor);
          setVendorHint("");
        } else if (code) {
          setMatchedVendor(null);
          setVendorHint(`Vendor code ${code} not found in Vendor Setup. Select a vendor manually below.`);
        }

        const schemeClean = String(d.scheme_name || "").trim().toUpperCase();
        const parsedTenure = deriveTenureFromScheme(schemeClean);
        setTenureManuallyEdited(false);
        setExtractedVendorMeta({
          name: cleanAddress(d.vendor_name),
          address: cleanAddress(d.vendor_address),
        });

        setForm((prev) => ({
          ...prev,
          invoice_date: d.delivery_date ? parseDeliveryDate(d.delivery_date) : prev.invoice_date,
          delivery_order_number: d.delivery_order_number || prev.delivery_order_number,
          customer_name: d.customer_name || prev.customer_name,
          customer_mobile: d.customer_mobile ? normalizeMobile(d.customer_mobile) : prev.customer_mobile,
          customer_address: d.customer_address ? cleanAddress(d.customer_address) : prev.customer_address,
          product_description: [d.manufacturer, d.category].filter(Boolean).join(" ") || prev.product_description,
          product_model: d.model || prev.product_model,
          imei_serial: d.imei_serial || prev.imei_serial,
          product_price: d.product_price != null ? String(d.product_price) : prev.product_price,
          scheme_name: schemeClean || prev.scheme_name,
          tenure: parsedTenure || prev.tenure,
          loan_amount: d.loan_amount != null ? String(d.loan_amount) : prev.loan_amount,
        }));
        setUploadStatus({
          type: "success",
          message: "Delivery Order parsed successfully. Review highlighted fields before saving.",
        });
        setFormExpanded(true);
      } else {
        setUploadStatus({
          type: "manual",
          message: result.message || "File read. Please complete the invoice details manually.",
        });
        setFormExpanded(true);
      }
    } catch (err) {
      console.error("DO upload/extract error:", err);
      setUploadStatus({
        type: "error",
        message: err?.message || "Failed to process Delivery Order file.",
      });
    } finally {
      setExtracting(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!matchedVendor) {
      toast.error("Please select a registered vendor profile.");
      return;
    }
    if (duplicateEmiInvoice) {
      toast.error(
        `An invoice (${duplicateEmiInvoice.invoice_number}) already exists for EMI/DO ${form.delivery_order_number.trim()}.`
      );
      return;
    }
    if (duplicateInvoice) {
      toast.error(
        `An invoice (${duplicateInvoice.invoice_number}) already exists for IMEI ${form.imei_serial.trim()}.`
      );
      return;
    }
    if (!form.customer_name.trim()) {
      toast.error("Customer name is required.");
      return;
    }
    if (basePrice <= 0) {
      toast.error("Enter a valid positive Product Price.");
      return;
    }
    const tenureNum = Math.round(toNumber(form.tenure, 0));
    if (tenureNum < 0 || tenureNum > MAX_EMI_TENURE) {
      toast.error(`Tenure must be between 0 and ${MAX_EMI_TENURE} months.`);
      return;
    }
    const loanNum = toNumber(form.loan_amount, 0);
    if (loanNum < 0) {
      toast.error("Loan amount cannot be negative.");
      return;
    }

    const compiledAddons = compileAddonsFromIds(form.selected_addons, basePrice);
    const hasAcko = compiledAddons.some((a) => a.id === ACKO_ID);
    const invoiceNumber = previewInvoiceNumber;

    createMutation.mutate({
      payload: {
        invoice_number: invoiceNumber,
        invoice_date: form.invoice_date,
        vendor_id: matchedVendor.id,
        vendor_name: extractedVendorMeta.name || getVendorName(matchedVendor),
        vendor_address: extractedVendorMeta.address || getVendorAddress(matchedVendor),
        vendor_gstin: getVendorGstin(matchedVendor),
        vendor_stamp_url: matchedVendor.stamp_url || "",
        customer_name: form.customer_name.trim(),
        customer_mobile: normalizeMobile(form.customer_mobile),
        customer_address: cleanAddress(form.customer_address),
        mode: form.mode.trim() || "CHOLA",
        product_description: form.product_description.trim(),
        product_model: form.product_model.trim(),
        imei_serial: normalizeImeiKey(form.imei_serial),
        quantity: 1,
        product_price: gst.grandTotal,
        rate: gst.rate,
        cgst: gst.cgst,
        sgst: gst.sgst,
        grand_total: gst.grandTotal,
        delivery_order_url: fileUrl,
        delivery_order_number: normalizeEmiKey(form.delivery_order_number),
        scheme_name: form.scheme_name.trim().toUpperCase(),
        tenure: tenureNum || null,
        loan_amount: loanNum || null,
        addons: compiledAddons,
        insurance_eligible: hasAcko,
      },
      fileToArchive: archiveDoFile ? selectedDoFile : null,
    });
  };

  const handleSchemeChange = (e) => {
    const val = e.target.value.toUpperCase();
    const calcTenure = deriveTenureFromScheme(val);
    setForm((prev) => ({
      ...prev,
      scheme_name: val,
      tenure: calcTenure || (tenureManuallyEdited ? prev.tenure : ""),
    }));
  };

  const handleTenureChange = (e) => {
    const val = e.target.value;
    setTenureManuallyEdited(true);
    setForm((prev) => ({
      ...prev,
      tenure: val,
      scheme_name: val ? formatSchemeFromTenure(val, prev.scheme_name) : prev.scheme_name,
    }));
  };

  return (
    <div className="space-y-3.5 animate-fade-up">
      <PageHeader
        title="Create Invoice"
        badge={<Badge variant="default" className="font-mono">Next: {previewInvoiceNumber}</Badge>}
        actions={
          <>
            <Button
              type="button"
              variant={formExpanded ? "outline" : "default"}
              size="sm"
              onClick={() => setFormExpanded((v) => !v)}
            >
              {formExpanded ? (
                <>
                  <ChevronUp className="h-3.5 w-3.5" /> Hide Form
                </>
              ) : (
                <>
                  <ChevronDown className="h-3.5 w-3.5" /> Show Form
                </>
              )}
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => setLoanDetailsOpen(true)}>
              <FileText className="h-3.5 w-3.5" /> Loan Details
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={resetAll}>
              <RotateCcw className="h-3.5 w-3.5" /> Reset Form
            </Button>
          </>
        }
      />

      {!loadingVendors && vendors.length === 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-warning/40 bg-warning/10 px-4 py-3">
          <div className="flex items-start gap-3">
            <Store className="h-5 w-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <p className="text-xs text-foreground">
              <strong>No vendors configured.</strong> Add a dealer profile with GSTIN before creating invoices.
            </p>
          </div>
          <Button asChild size="sm">
            <Link to="/settings">Add Vendor</Link>
          </Button>
        </div>
      )}

      <SectionCard title="1. Delivery Order PDF">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          <label
            htmlFor="do-upload-input"
            className="flex-1 flex items-center justify-center gap-3.5 rounded-2xl border-2 border-dashed border-primary/35 bg-primary/[0.04] px-5 py-7 cursor-pointer hover:border-primary/65 hover:bg-primary/[0.08] transition-all"
          >
            {extracting ? (
              <>
                <Loader2 className="h-5 w-5 animate-spin text-primary" />
                <span className="text-sm font-semibold text-primary">Reading Delivery Order…</span>
              </>
            ) : (
              <>
                <Upload className="h-5 w-5 text-primary shrink-0" />
                <div className="text-left">
                  <div className="text-sm font-bold text-foreground">Click to upload DO PDF or image</div>
                  <div className="text-xs text-muted-foreground">PDF, JPG, PNG, WebP</div>
                </div>
              </>
            )}
          </label>
          <input
            ref={fileInputRef}
            id="do-upload-input"
            type="file"
            accept=".pdf,.png,.jpg,.jpeg,.webp"
            onChange={handleFileUpload}
            className="sr-only"
          />
        </div>

        {uploadStatus && (
          <div
            className={`mt-3 flex items-start gap-2 rounded-lg border px-3 py-2.5 text-xs ${
              uploadStatus.type === "success"
                ? "border-success/30 bg-success/10 text-success"
                : uploadStatus.type === "manual"
                ? "border-warning/30 bg-warning/10 text-amber-700 dark:text-amber-300"
                : "border-destructive/30 bg-destructive/10 text-destructive"
            }`}
          >
            {uploadStatus.type === "success" ? (
              <FileCheck2 className="h-4 w-4 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            )}
            <span>{uploadStatus.message}</span>
          </div>
        )}
      </SectionCard>

      {formExpanded && (
        <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-8 space-y-5">
            <SectionCard title="2. Dealer / Vendor Profile">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2 space-y-1.5">
                  <Label htmlFor="vendor-select">Vendor *</Label>
                  <select
                    id="vendor-select"
                    value={matchedVendor?.id || ""}
                    onChange={(e) => {
                      const found = vendors.find((v) => v.id === e.target.value) || null;
                      setMatchedVendor(found);
                      setVendorHint("");
                    }}
                    className="flex h-10 w-full rounded-xl border border-input/90 bg-card/85 px-3.5 text-sm text-foreground shadow-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:border-primary"
                    required
                  >
                    <option value="">Select vendor profile…</option>
                    {vendors.map((v) => {
                      const code = getVendorCode(v);
                      return (
                        <option key={v.id} value={v.id}>
                          {code ? `[${code}] ` : ""}{getVendorName(v)} — {getVendorGstin(v)}
                        </option>
                      );
                    })}
                  </select>
                  {vendorHint && (
                    <p className="text-xs text-amber-600 dark:text-amber-400">{vendorHint}</p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="inv-date">Invoice Date *</Label>
                  <Input
                    id="inv-date"
                    type="date"
                    value={form.invoice_date}
                    onChange={(e) => setField("invoice_date", e.target.value)}
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor="do-number">Application / DO Number</Label>
                    {duplicateEmiInvoice && (
                      <Badge variant="warning">
                        Duplicate of {duplicateEmiInvoice.invoice_number}
                      </Badge>
                    )}
                  </div>
                  <Input
                    id="do-number"
                    value={form.delivery_order_number}
                    onChange={(e) => setField("delivery_order_number", e.target.value.toUpperCase())}
                    placeholder="CDAP000127B0123456"
                    className="font-mono"
                  />
                </div>
              </div>
            </SectionCard>

            <SectionCard title="3. Customer & Product Details">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="cust-name">Customer Name *</Label>
                  <Input
                    id="cust-name"
                    value={form.customer_name}
                    onChange={(e) => setField("customer_name", e.target.value)}
                    placeholder="Full name"
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="cust-mobile">Mobile Number</Label>
                  <Input
                    id="cust-mobile"
                    inputMode="tel"
                    value={form.customer_mobile}
                    onChange={(e) => setField("customer_mobile", e.target.value.replace(/\D/g, "").slice(0, 12))}
                    placeholder="10-digit mobile"
                    className="font-mono"
                  />
                </div>

                <div className="sm:col-span-2 space-y-1.5">
                  <Label htmlFor="cust-addr">Customer Address</Label>
                  <Input
                    id="cust-addr"
                    value={form.customer_address}
                    onChange={(e) => setField("customer_address", e.target.value)}
                    placeholder="House/Street, Village/City, Pincode"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="prod-desc">Brand / Category</Label>
                  <Input
                    id="prod-desc"
                    value={form.product_description}
                    onChange={(e) => setField("product_description", e.target.value)}
                    placeholder="e.g. VIVO SMARTPHONE or LG TV"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="prod-model">Model Name</Label>
                  <Input
                    id="prod-model"
                    value={form.product_model}
                    onChange={(e) => setField("product_model", e.target.value)}
                    placeholder="e.g. V40 Pro 5G (8/256)"
                  />
                </div>

                <div className="sm:col-span-2 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor="imei-input">IMEI / Serial Number</Label>
                    {duplicateInvoice && (
                      <Badge variant="warning">
                        Duplicate of {duplicateInvoice.invoice_number}
                      </Badge>
                    )}
                  </div>
                  <Input
                    id="imei-input"
                    value={form.imei_serial}
                    onChange={(e) => setField("imei_serial", e.target.value)}
                    placeholder="15-digit IMEI or serial number"
                    className="font-mono"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="scheme-name">Scheme Name</Label>
                  <Input
                    id="scheme-name"
                    value={form.scheme_name}
                    onChange={handleSchemeChange}
                    placeholder="e.g. VIVO_205 or 12_4"
                    className="font-mono"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="tenure">Tenure (Months, 1–{MAX_EMI_TENURE})</Label>
                  <Input
                    id="tenure"
                    type="number"
                    step="1"
                    min="0"
                    max={MAX_EMI_TENURE}
                    inputMode="numeric"
                    value={form.tenure}
                    onChange={handleTenureChange}
                    placeholder="e.g. 8, 10, 12, 15"
                    className="font-mono"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="prod-price">Product Price (Incl. 18% GST) *</Label>
                  <Input
                    id="prod-price"
                    type="number"
                    step="0.01"
                    min="1"
                    inputMode="decimal"
                    value={form.product_price}
                    onChange={(e) => setField("product_price", e.target.value)}
                    placeholder="e.g. 38999"
                    className="font-mono"
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="net-loan-amount">Net Loan Amount (₹)</Label>
                  <Input
                    id="net-loan-amount"
                    type="number"
                    step="0.01"
                    min="0"
                    inputMode="decimal"
                    value={form.loan_amount}
                    onChange={(e) => setField("loan_amount", e.target.value)}
                    placeholder="From DO E. Net Loan Amount"
                    className="font-mono"
                  />
                </div>
              </div>
            </SectionCard>

            <SectionCard title="4. Optional Add-on Plans">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label
                  className={`flex items-start gap-3 rounded-xl border p-3.5 transition-colors cursor-pointer ${
                    form.selected_addons.includes(ACKO_ID)
                      ? "border-primary bg-primary/5"
                      : "border-border bg-card hover:bg-muted/40"
                  } ${!calculatedAcko ? "opacity-60 cursor-not-allowed" : ""}`}
                >
                  <input
                    type="checkbox"
                    disabled={!calculatedAcko}
                    checked={Boolean(calculatedAcko && form.selected_addons.includes(ACKO_ID))}
                    onChange={() => toggleAddon(ACKO_ID)}
                    className="mt-1 h-4 w-4 rounded accent-primary"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-foreground">ACKO ADLD Mobile Insurance</span>
                      <span className="text-xs font-bold font-mono text-primary">
                        {calculatedAcko ? formatINR2(calculatedAcko.amount) : "N/A"}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      {calculatedAcko ? "Auto-priced from product cost (₹10K–₹2L eligible)." : ""}
                    </p>
                  </div>
                </label>

                {availableAddons.map((addon) => {
                  const checked = form.selected_addons.includes(addon.id);
                  return (
                    <label
                      key={addon.id}
                      className={`flex items-start gap-3 rounded-xl border p-3.5 transition-colors cursor-pointer ${
                        checked ? "border-primary bg-primary/5" : "border-border bg-card hover:bg-muted/40"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleAddon(addon.id)}
                        className="mt-1 h-4 w-4 rounded accent-primary"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-foreground">{addon.name}</span>
                          <span className="text-xs font-bold font-mono text-primary">
                            {formatINR2(addon.amount)}
                          </span>
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            </SectionCard>
          </div>

          <aside className="lg:col-span-4 lg:sticky lg:top-20 space-y-4">
            <div className="rounded-2xl surface-card shadow-elevated overflow-hidden">
              <div className="hero-sapphire px-5 py-4 flex items-center justify-between">
                <div className="relative">
                  <p className="eyebrow text-sky-200">Live Tax Preview</p>
                  <p className="text-xl font-extrabold font-mono tracking-tight text-white mt-0.5">
                    {previewInvoiceNumber}
                  </p>
                </div>
                <span className="relative flex h-10 w-10 items-center justify-center rounded-xl bg-white/15 border border-white/20 text-sky-200">
                  <Receipt className="h-5 w-5" />
                </span>
              </div>

              <div className="p-5 space-y-4 text-xs">
                <div className="space-y-1">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Dealer</p>
                  <p className="font-bold text-foreground">
                    {matchedVendor ? getVendorName(matchedVendor) : "Not selected"}
                  </p>
                  {matchedVendor && (
                    <p className="font-mono text-[11px] text-muted-foreground">
                      GSTIN: {getVendorGstin(matchedVendor)}
                    </p>
                  )}
                </div>

                <div className="space-y-1 border-t border-border/70 pt-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Customer</p>
                  <p className="font-bold text-foreground">{form.customer_name || "—"}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {form.product_model || form.product_description || "No product entered"}
                  </p>
                </div>

                <div className="rounded-xl border border-border/70 bg-muted/40 p-3.5 space-y-2 font-mono">
                  <div className="flex justify-between">
                    <span className="font-sans text-muted-foreground">Taxable Base</span>
                    <span className="font-semibold text-foreground">{formatINR2(gst.rate)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="font-sans text-muted-foreground">CGST (9%)</span>
                    <span className="font-semibold text-foreground">{formatINR2(gst.cgst)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="font-sans text-muted-foreground">SGST (9%)</span>
                    <span className="font-semibold text-foreground">{formatINR2(gst.sgst)}</span>
                  </div>
                  <div className="flex justify-between border-t border-border pt-2 text-sm font-extrabold">
                    <span className="font-sans text-foreground">Grand Total</span>
                    <span className="text-primary">{formatINR2(gst.grandTotal)}</span>
                  </div>
                </div>

                {selectedAddonItems.length > 0 && (
                  <div className="border-t border-border/70 pt-3 space-y-1.5">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1">
                      <ShieldCheck className="h-3.5 w-3.5 text-success" /> Add-ons ({selectedAddonItems.length})
                    </p>
                    {selectedAddonItems.map((a) => (
                      <div key={a.id} className="flex justify-between text-[11px]">
                        <span className="truncate pr-2">{a.name}</span>
                        <span className="font-mono font-bold shrink-0">{formatINR2(a.amount)}</span>
                      </div>
                    ))}
                    <div className="flex justify-between pt-1.5 border-t border-dashed border-border font-bold">
                      <span>Add-ons Total</span>
                      <span className="font-mono text-success">{formatINR2(addonsTotal)}</span>
                    </div>
                  </div>
                )}

                <Button
                  type="submit"
                  size="lg"
                  disabled={
                    createMutation.isPending ||
                    vendors.length === 0 ||
                    Boolean(duplicateEmiInvoice) ||
                    Boolean(duplicateInvoice)
                  }
                  className="w-full"
                >
                  {createMutation.isPending ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" /> Saving Invoice…
                    </>
                  ) : (
                    <>
                      <span>Generate Invoice</span>
                      <ArrowRight className="h-4 w-4" />
                    </>
                  )}
                </Button>
              </div>
            </div>
          </aside>
        </form>
      )}

      <Dialog open={loanDetailsOpen} onOpenChange={setLoanDetailsOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Loan Details</DialogTitle>
            <DialogDescription>
              Finance scheme, net loan amount, tenure, and DO archiving preferences.
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 py-1">
            <div className="space-y-1.5">
              <Label htmlFor="loan-amt">Net Loan Amount (₹)</Label>
              <Input
                id="loan-amt"
                type="number"
                step="0.01"
                min="0"
                inputMode="decimal"
                value={form.loan_amount}
                onChange={(e) => setField("loan_amount", e.target.value)}
                placeholder="From DO Net Loan"
                className="font-mono"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="modal-scheme-name">Scheme Name</Label>
              <Input
                id="modal-scheme-name"
                value={form.scheme_name}
                onChange={handleSchemeChange}
                placeholder="e.g. VIVO_205 or 12_4"
                className="font-mono"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="modal-tenure">Tenure (Months, 1–{MAX_EMI_TENURE})</Label>
              <Input
                id="modal-tenure"
                type="number"
                step="1"
                min="0"
                max={MAX_EMI_TENURE}
                inputMode="numeric"
                value={form.tenure}
                onChange={handleTenureChange}
                placeholder="e.g. 8, 10, 12, 15"
                className="font-mono"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="finance-mode">Finance Mode</Label>
              <Input
                id="finance-mode"
                value={form.mode}
                onChange={(e) => setField("mode", e.target.value.toUpperCase())}
                placeholder="CHOLA"
                className="font-mono"
              />
            </div>

            {selectedDoFile && (
              <label className="sm:col-span-2 flex items-center gap-2.5 rounded-xl border border-border bg-muted/40 px-3 py-2.5 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={archiveDoFile}
                  onChange={(e) => setArchiveDoFile(e.target.checked)}
                  className="h-4 w-4 accent-primary"
                />
                <span>
                  Archive <strong>{selectedDoFile.name}</strong> to storage on save (uses extra storage)
                </span>
              </label>
            )}
          </div>
          <DialogFooter>
            <Button type="button" onClick={() => setLoanDetailsOpen(false)}>
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}