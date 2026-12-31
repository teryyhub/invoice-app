// src/pages/VendorSettings.jsx
// Redesigned Vendor Setup fixing canvas CORS cache-poisoning, 12MP OOM risk,
// destructive repeat bg-removal darkening, missing GSTIN regex/uppercase save,
// missing deleteMutation.onError, and Dialog close cleanup.
import { useState, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Plus,
  Store,
  Edit2,
  Trash2,
  Upload,
  Wand2,
  RotateCcw,
  Loader2,
  MapPin,
  ShieldCheck,
} from "lucide-react";
import { VendorProfile, patchVendorInCache, removeVendorFromCache } from "@/api/vendorProfiles";
import { uploadStamp, deleteStorageByUrl } from "@/api/storage";
import { useAuth } from "@/lib/AuthContext";
import {
  getVendorAddress,
  getVendorCode,
  getVendorGstin,
  getVendorName,
  isValidGstin,
  normalizeGstin,
} from "@/lib/domain/vendor";
import {
  PageHeader,
  EmptyState,
  ErrorState,
  LoadingScreen,
} from "@/components/shared/PagePrimitives";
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

const MAX_CANVAS_DIM = 600;
const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

/**
 * Downscales & removes light background non-destructively from an image source.
 * Skips transparent pixels when estimating background brightness so transparent corners
 * never pull threshold to 0.
 */
async function processStampBackground(sourceUrl, tolerance = 210) {
  const img = new Image();
  img.crossOrigin = "anonymous";
  await new Promise((resolve, reject) => {
    img.onload = resolve;
    img.onerror = () => reject(new Error("Could not load stamp image for processing (CORS or invalid file)."));
    img.src = sourceUrl;
  });

  if (!img.naturalWidth || !img.naturalHeight) {
    throw new Error("Image has zero dimensions.");
  }

  const scale = Math.min(1, MAX_CANVAS_DIM / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas context unavailable.");

  ctx.drawImage(img, 0, 0, w, h);
  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;

  // Estimate background luminance from opaque corner samples only
  const sampleCoords = [
    [0, 0], [w - 1, 0], [0, h - 1], [w - 1, h - 1],
  ];
  let sum = 0;
  let count = 0;
  for (const [x, y] of sampleCoords) {
    const idx = (y * w + x) * 4;
    if (d[idx + 3] > 200) {
      sum += 0.299 * d[idx] + 0.587 * d[idx + 1] + 0.114 * d[idx + 2];
      count += 1;
    }
  }
  const bgLum = count > 0 ? sum / count : 245;
  const threshold = Math.min(tolerance, Math.max(150, bgLum - 22));

  for (let i = 0; i < d.length; i += 4) {
    const alpha = d[i + 3];
    if (alpha === 0) continue;
    const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    if (lum >= threshold) {
      d[i + 3] = 0;
    } else if (lum > threshold - 30) {
      // Soft feather anti-aliasing instead of harsh binary cutout
      const factor = (threshold - lum) / 30;
      d[i + 3] = Math.round(alpha * factor);
    }
  }

  ctx.putImageData(imgData, 0, 0);
  // Output compressed WebP (alpha preserved, 60–85% smaller than PNG!)
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("WebP export failed."))),
      "image/webp",
      0.85
    );
  });
}

function emptyForm() {
  return {
    vendor_code: "",
    vendor_name: "",
    gstin: "",
    vendor_address: "",
    stamp_url: "",
  };
}

export default function VendorSettings() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const fileRef = useRef(null);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingVendor, setEditingVendor] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [originalStampSrc, setOriginalStampSrc] = useState("");
  const [pendingStampFile, setPendingStampFile] = useState(null);
  const [previewObjectUrl, setPreviewObjectUrl] = useState("");
  const [threshold, setThreshold] = useState(215);
  const [uploading, setUploading] = useState(false);
  const [processing, setProcessing] = useState(false);

  const {
    data: vendors = [],
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ["vendor-profiles", user?.id],
    queryFn: () => VendorProfile.list(500),
    enabled: !!user?.id,
    staleTime: Infinity,
  });

  const saveMutation = useMutation({
    mutationFn: async ({ payload, previousStampUrl, fileToUpload }) => {
      let finalStampUrl = payload.stamp_url || null;
      if (fileToUpload) {
        setUploading(true);
        try {
          const uploaded = await uploadStamp(fileToUpload);
          finalStampUrl = uploaded.file_url;
        } finally {
          setUploading(false);
        }
      }
      const finalPayload = { ...payload, stamp_url: finalStampUrl };
      const saved = editingVendor
        ? await VendorProfile.update(editingVendor.id, finalPayload)
        : await VendorProfile.create(finalPayload);

      // Delete superseded stamp file from Storage so orphans never accumulate
      if (previousStampUrl && previousStampUrl !== finalStampUrl) {
        await deleteStorageByUrl(previousStampUrl, "stamps");
      }
      return saved;
    },
    onSuccess: (savedRow) => {
      patchVendorInCache(queryClient, savedRow);
      closeDialog();
      toast.success(editingVendor ? "Vendor updated." : "Vendor added.");
    },
    onError: (err) => toast.error(err?.message || "Failed to save vendor."),
  });

  const deleteMutation = useMutation({
    mutationFn: (id) => VendorProfile.delete(id),
    onSuccess: (_, deletedId) => {
      removeVendorFromCache(queryClient, deletedId);
      setDeleteTarget(null);
      toast.success("Vendor deleted.");
    },
    onError: (err) => toast.error(err?.message || "Failed to delete vendor."),
  });

  const revokePreview = () => {
    if (previewObjectUrl) {
      URL.revokeObjectURL(previewObjectUrl);
      setPreviewObjectUrl("");
    }
  };

  const closeDialog = () => {
    revokePreview();
    setDialogOpen(false);
    setEditingVendor(null);
    setForm(emptyForm());
    setOriginalStampSrc("");
    setPendingStampFile(null);
    setThreshold(215);
  };

  const openAdd = () => {
    revokePreview();
    setEditingVendor(null);
    setForm(emptyForm());
    setOriginalStampSrc("");
    setPendingStampFile(null);
    setDialogOpen(true);
  };

  const openEdit = (v) => {
    revokePreview();
    setEditingVendor(v);
    setForm({
      vendor_code: getVendorCode(v),
      vendor_name: getVendorName(v, ""),
      gstin: getVendorGstin(v),
      vendor_address: getVendorAddress(v),
      stamp_url: v.stamp_url || "",
    });
    setOriginalStampSrc(v.stamp_url || "");
    setPendingStampFile(null);
    setDialogOpen(true);
  };

  // Hold file locally until Save -> Cancel / re-upload leaves ZERO orphan files in Storage!
  const handleStampFile = async (e) => {
    const file = e.target.files?.[0];
    if (e.target) e.target.value = "";
    if (!file) return;

    if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
      toast.error("Please select a JPG, PNG, or WebP image (HEIC is not supported in WebView).");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error("Source image must be under 5 MB.");
      return;
    }

    revokePreview();
    const localUrl = URL.createObjectURL(file);
    setPreviewObjectUrl(localUrl);
    setPendingStampFile(file);
    setOriginalStampSrc(localUrl);
    setForm((prev) => ({ ...prev, stamp_url: localUrl }));
    toast.success("Stamp ready. Will compress to WebP & upload when you click Save.");
  };

  // Clean BG runs 100% locally -> outputs tiny WebP Blob held until Save (0 orphan uploads!)
  const handleRemoveBg = async () => {
    const source = originalStampSrc || form.stamp_url;
    if (!source) return;
    setProcessing(true);
    try {
      const blob = await processStampBackground(source, threshold);
      const processedFile = new File([blob], `stamp-${Date.now()}.webp`, { type: "image/webp" });
      if (previewObjectUrl && previewObjectUrl !== originalStampSrc) {
        URL.revokeObjectURL(previewObjectUrl);
      }
      const nextUrl = URL.createObjectURL(processedFile);
      setPreviewObjectUrl(nextUrl);
      setPendingStampFile(processedFile);
      setForm((prev) => ({ ...prev, stamp_url: nextUrl }));
      toast.success(`Background cleaned (${Math.round(blob.size / 1024)} KB WebP). Click Save to apply.`);
    } catch (err) {
      toast.error(err?.message || "Background removal failed.");
    } finally {
      setProcessing(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    const code = form.vendor_code.trim().toUpperCase();
    const name = form.vendor_name.trim();
    const gstin = normalizeGstin(form.gstin);
    const addr = form.vendor_address.trim();

    if (!code) {
      toast.error("Dealer / CDAP code is required.");
      return;
    }
    if (!name) {
      toast.error("Business / vendor name is required.");
      return;
    }
    if (!isValidGstin(gstin)) {
      toast.error("Enter a valid 15-character GSTIN (e.g. 37ABCDE1234F1Z5).");
      return;
    }
    const duplicate = vendors.find(
      (v) => v.id !== editingVendor?.id && getVendorCode(v) === code
    );
    if (duplicate) {
      toast.error(`Dealer code ${code} is already registered.`);
      return;
    }

    // Preserve live schema compatibility: `address` stores legacy code, `vendor_address` stores street address
    saveMutation.mutate({
      payload: {
        vendor_name: name,
        gstin,
        address: code,
        vendor_address: addr,
        stamp_url: pendingStampFile ? null : form.stamp_url || null,
      },
      previousStampUrl: editingVendor?.stamp_url || null,
      fileToUpload: pendingStampFile,
    });
  };

  if (isLoading) return <LoadingScreen label="Loading vendor profiles..." />;
  if (isError) {
    return <ErrorState title="Unable to load vendors" message={error?.message} onRetry={() => refetch()} />;
  }

  return (
    <div className="space-y-3.5 animate-fade-up">
      <PageHeader
        eyebrow="Store Configuration"
        title="Vendor Setup"
        actions={
          <Button size="md" onClick={openAdd}>
            <Plus className="h-4 w-4" /> Add Vendor
          </Button>
        }
      />

      {vendors.length === 0 ? (
        <EmptyState
          icon={Store}
          title="No vendors registered yet"
          description="Add your first dealer profile with GSTIN and stamp to start creating tax invoices."
          action={<Button onClick={openAdd}><Plus className="h-4 w-4" /> Add First Vendor</Button>}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {vendors.map((v) => {
            const code = getVendorCode(v);
            const gstin = getVendorGstin(v);
            const addr = getVendorAddress(v);
            return (
              <div key={v.id} className="rounded-2xl surface-card surface-card-interactive p-5 flex flex-col justify-between gap-4">
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      {code && <Badge variant="default" className="font-mono mb-1.5">{code}</Badge>}
                      <h3 className="text-sm font-bold text-foreground leading-snug break-words">
                        {getVendorName(v)}
                      </h3>
                    </div>
                    {v.stamp_url && (
                      <div className="h-12 w-16 shrink-0 rounded-lg border border-border bg-white p-1 flex items-center justify-center">
                        <img
                          src={v.stamp_url}
                          alt="Vendor stamp"
                          crossOrigin="anonymous"
                          className="max-h-full max-w-full object-contain"
                        />
                      </div>
                    )}
                  </div>

                  <div className="space-y-1.5 text-xs">
                    <div className="flex items-center gap-1.5 font-mono text-foreground">
                      <ShieldCheck className="h-3.5 w-3.5 text-success shrink-0" />
                      <span>{gstin || "No GSTIN"}</span>
                    </div>
                    {addr && (
                      <div className="flex items-start gap-1.5 text-muted-foreground">
                        <MapPin className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                        <span className="leading-relaxed break-words">{addr}</span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 pt-3 border-t border-border/60">
                  <Button size="sm" variant="outline" onClick={() => openEdit(v)}>
                    <Edit2 className="h-3.5 w-3.5" /> Edit
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setDeleteTarget(v)}>
                    <Trash2 className="h-3.5 w-3.5 text-destructive" /> Delete
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add / Edit Vendor Dialog */}
      <Dialog open={dialogOpen} onOpenChange={(o) => !o && closeDialog()}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{editingVendor ? "Edit Vendor Profile" : "Add Vendor Profile"}</DialogTitle>
            <DialogDescription>GSTIN is strictly validated and normalized to uppercase before saving.</DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="v-code">Dealer / CDAP Code *</Label>
                <Input
                  id="v-code"
                  value={form.vendor_code}
                  onChange={(e) => setForm((p) => ({ ...p, vendor_code: e.target.value.toUpperCase() }))}
                  placeholder="CDAP000127"
                  className="font-mono uppercase"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="v-gstin">GSTIN (15 chars) *</Label>
                <Input
                  id="v-gstin"
                  value={form.gstin}
                  onChange={(e) => setForm((p) => ({ ...p, gstin: normalizeGstin(e.target.value).slice(0, 15) }))}
                  placeholder="37ABCDE1234F1Z5"
                  className="font-mono uppercase"
                  maxLength={15}
                  required
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="v-name">Business Name *</Label>
              <Input
                id="v-name"
                value={form.vendor_name}
                onChange={(e) => setForm((p) => ({ ...p, vendor_name: e.target.value }))}
                placeholder="M/S Sri Lakshmi Mobiles"
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="v-addr">Store Address</Label>
              <Input
                id="v-addr"
                value={form.vendor_address}
                onChange={(e) => setForm((p) => ({ ...p, vendor_address: e.target.value }))}
                placeholder="Main Road, City, State - Pincode"
              />
            </div>

            {/* Stamp Uploader with Non-Destructive Background Removal */}
            <div className="space-y-2.5 rounded-xl border border-border bg-muted/30 p-3.5">
              <div className="flex items-center justify-between">
                <Label>Authorized Stamp / Signature</Label>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={uploading}
                  onClick={() => fileRef.current?.click()}
                >
                  {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                  Upload
                </Button>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleStampFile}
                  className="sr-only"
                />
              </div>

              {form.stamp_url && (
                <div className="space-y-3">
                  <div className="h-28 rounded-lg border border-border bg-[repeating-conic-gradient(#e2e8f0_0%_25%,#ffffff_0%_50%)] bg-[length:16px_16px] flex items-center justify-center p-2">
                    <img
                      src={form.stamp_url}
                      alt="Stamp preview"
                      crossOrigin="anonymous"
                      className="max-h-full max-w-full object-contain"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="text-muted-foreground">Cutoff:</span>
                    <input
                      type="range"
                      min="155"
                      max="245"
                      value={threshold}
                      onChange={(e) => setThreshold(Number(e.target.value))}
                      className="flex-1 min-w-[90px] accent-primary"
                      aria-label="Background removal threshold"
                    />
                    <span className="font-mono w-8">{threshold}</span>
                    <Button type="button" size="xs" variant="outline" onClick={handleRemoveBg} disabled={processing}>
                      {processing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Wand2 className="h-3.5 w-3.5" />}
                      Clean BG
                    </Button>
                    {originalStampSrc && form.stamp_url !== originalStampSrc && (
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        onClick={() => setForm((p) => ({ ...p, stamp_url: originalStampSrc }))}
                      >
                        <RotateCcw className="h-3.5 w-3.5" /> Reset
                      </Button>
                    )}
                  </div>
                </div>
              )}
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={closeDialog}>Cancel</Button>
              <Button type="submit" disabled={saveMutation.isPending || uploading || processing}>
                {saveMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                {editingVendor ? "Save Changes" : "Add Vendor"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation */}
      <Dialog open={Boolean(deleteTarget)} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete {deleteTarget ? getVendorName(deleteTarget) : "Vendor"}?</DialogTitle>
            <DialogDescription>Existing invoices retain their vendor snapshot fields.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteTarget(null)}>Cancel</Button>
            <Button
              variant="destructive"
              disabled={deleteMutation.isPending}
              onClick={() => deleteMutation.mutate(deleteTarget.id)}
            >
              {deleteMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Delete Vendor
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
