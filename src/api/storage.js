// src/api/storage.js
// Low-egress, validated, user-scoped storage uploads with 1-year immutable Cache-Control.
// Immutable UUID paths never change content, so max-age=31536000 eliminates repeat Storage egress.
import { supabase } from "./supabaseClient";

const IMMUTABLE_CACHE_SECONDS = "31536000"; // 1 year

const ALLOWED_RULES = {
  "delivery-orders": {
    maxBytes: 2 * 1024 * 1024, // 2 MB (compressed images; PDFs extracted locally by default)
    mimeTypes: new Set(["application/pdf", "image/jpeg", "image/png", "image/webp"]),
    exts: new Set(["pdf", "jpg", "jpeg", "png", "webp"]),
  },
  stamps: {
    maxBytes: 2 * 1024 * 1024, // 2 MB (compressed to ~30–60 KB WebP before upload)
    mimeTypes: new Set(["image/jpeg", "image/png", "image/webp"]),
    exts: new Set(["jpg", "jpeg", "png", "webp"]),
  },
};

function randomKey() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
  return `${Date.now()}-${Array.from(crypto.getRandomValues(new Uint8Array(8)))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")}`;
}

function getValidatedExt(file, rules) {
  const name = String(file?.name || "");
  const dot = name.lastIndexOf(".");
  const rawExt = dot >= 0 ? name.slice(dot + 1).toLowerCase() : "";
  if (rawExt && rules.exts.has(rawExt)) return rawExt;
  const mime = String(file?.type || "").toLowerCase();
  if (mime === "application/pdf") return "pdf";
  if (mime === "image/png") return "png";
  if (mime === "image/webp") return "webp";
  if (mime === "image/jpeg" || mime === "image/jpg") return "jpg";
  return null;
}

/** Compresses stamp images client-side (max 800px, WebP/PNG) to drastically reduce Storage egress. */
export async function compressStampFile(file, maxDim = 600, quality = 0.85) {
  if (!file || !String(file.type || "").startsWith("image/")) return file;
  try {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = reject;
        img.src = url;
      });
      if (!img.naturalWidth || !img.naturalHeight) return file;

      const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
      if (scale === 1 && file.type === "image/webp" && file.size < 80 * 1024) return file;

      const w = Math.max(1, Math.round(img.naturalWidth * scale));
      const h = Math.max(1, Math.round(img.naturalHeight * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) return file;
      ctx.drawImage(img, 0, 0, w, h);

      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/webp", quality));
      if (!blob || blob.size >= file.size) return file;
      return new File([blob], `img-${Date.now()}.webp`, { type: "image/webp" });
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    return file;
  }
}

/** Extracts bucket object path from a Supabase public/signed storage URL. */
export function extractStoragePath(url, bucket) {
  if (!url || !bucket) return null;
  const s = String(url);
  const markers = [
    `/storage/v1/object/public/${bucket}/`,
    `/storage/v1/object/sign/${bucket}/`,
    `/object/public/${bucket}/`,
  ];
  for (const m of markers) {
    const idx = s.indexOf(m);
    if (idx >= 0) {
      const rest = s.slice(idx + m.length).split("?")[0];
      return rest ? decodeURIComponent(rest) : null;
    }
  }
  return null;
}

/** Best-effort deletion of an orphaned/superseded storage object. Never throws. */
export async function deleteStorageByUrl(url, bucket) {
  try {
    const path = extractStoragePath(url, bucket);
    if (!path) return false;
    const { error } = await supabase.storage.from(bucket).remove([path]);
    if (error) {
      console.warn("Storage cleanup skipped:", error.message);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function uploadFile(file, bucket = "delivery-orders") {
  if (!file) throw new Error("No file selected.");
  const rules = ALLOWED_RULES[bucket] || ALLOWED_RULES["delivery-orders"];

  // Automatically compress image uploads before size validation & upload
  const finalFile = String(file.type || "").startsWith("image/")
    ? await compressStampFile(file, bucket === "stamps" ? 600 : 1200, bucket === "stamps" ? 0.85 : 0.78)
    : file;

  if (finalFile.size > rules.maxBytes) {
    throw new Error(`File too large. Maximum allowed size is ${Math.round(rules.maxBytes / (1024 * 1024))} MB.`);
  }
  const mime = String(finalFile.type || "").toLowerCase();
  const ext = getValidatedExt(finalFile, rules);
  if (!ext || (mime && !rules.mimeTypes.has(mime))) {
    throw new Error(`Unsupported file type. Allowed: ${Array.from(rules.exts).join(", ").toUpperCase()}.`);
  }

  const { data: sessionData } = await supabase.auth.getSession();
  const uid = sessionData?.session?.user?.id || "anon";
  const path = `${uid}/${randomKey()}.${ext}`;

  const { error } = await supabase.storage.from(bucket).upload(path, finalFile, {
    cacheControl: IMMUTABLE_CACHE_SECONDS,
    upsert: false,
    contentType: mime || undefined,
  });

  if (error) {
    console.error("Storage upload failed", { bucket, code: error.statusCode, message: error.message });
    throw new Error(error.message || "File upload failed. Please try again.");
  }

  const { data } = supabase.storage.from(bucket).getPublicUrl(path);
  return { file_url: data.publicUrl, path };
}

export async function uploadStamp(file) {
  return uploadFile(file, "stamps");
}

export async function getSignedUrl(bucket, path, expiresInSeconds = 3600) {
  const { data, error } = await supabase.storage
    .from(bucket)
    .createSignedUrl(path, expiresInSeconds);
  if (error) throw error;
  return data?.signedUrl || "";
}
