// src/lib/domain/exports.js
// Unified safe export helpers for web & Android Capacitor (handles scoped storage + formula injection).

import { Capacitor } from "@capacitor/core";
import { Directory, Filesystem } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";
import { sanitizeFileName } from "./gst";
import { todayISO } from "./dates";

/** Neutralizes spreadsheet formula injection (=, +, -, @, tab, CR). */
export function sanitizeCsvCell(value) {
  if (value === null || value === undefined) return "";
  const s = String(value);
  if (/^[=+\-@\t\r]/.test(s)) return `'${s}`;
  return s;
}

export function escapeCsvField(value) {
  const safe = sanitizeCsvCell(value);
  if (/[",\n\r]/.test(safe)) return `"${safe.replace(/"/g, '""')}"`;
  return safe;
}

export function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result || "");
      const idx = result.indexOf(",");
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

/**
 * Saves/shares a binary file safely on both Android 11+ (uses Directory.Cache + Share sheet,
 * avoiding blocked WRITE_EXTERNAL_STORAGE / Directory.ExternalStorage) and web browsers.
 */
export async function exportFile({
  blob,
  base64,
  fileName,
  mimeType = "application/octet-stream",
  title = "Export File",
  preferShare = false,
}) {
  const safeName = sanitizeFileName(fileName, `export_${todayISO()}`);

  if (Capacitor.isNativePlatform()) {
    const data = base64 || (blob ? await blobToBase64(blob) : "");
    const res = await Filesystem.writeFile({
      path: safeName,
      data,
      directory: Directory.Cache,
      recursive: true,
    });
    await Share.share({
      title,
      url: res.uri,
      dialogTitle: title,
    });
    return { mode: "native-share", uri: res.uri };
  }

  const finalBlob = blob || base64ToBlob(base64, mimeType);
  if (preferShare && typeof navigator !== "undefined" && navigator.share && typeof File !== "undefined") {
    const file = new File([finalBlob], safeName, { type: mimeType });
    if (!navigator.canShare || navigator.canShare({ files: [file] })) {
      await navigator.share({ title, files: [file] });
      return { mode: "web-share" };
    }
  }

  const url = URL.createObjectURL(finalBlob);
  const a = document.createElement("a");
  a.href = url;
  a.download = safeName;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  // Delay revoke so Safari / slow WebViews finish reading the blob
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  return { mode: "download" };
}

function base64ToBlob(base64, mimeType) {
  const binStr = atob(base64);
  const len = binStr.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) bytes[i] = binStr.charCodeAt(i);
  return new Blob([bytes], { type: mimeType });
}

export async function exportCsv({ headers, rows, fileName, title = "Export CSV" }) {
  const lines = [
    headers.map(escapeCsvField).join(","),
    ...rows.map((row) => row.map(escapeCsvField).join(",")),
  ];
  // UTF-8 BOM ensures ₹ displays correctly in Microsoft Excel on Windows
  const csv = "\uFEFF" + lines.join("\r\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  return exportFile({
    blob,
    fileName: fileName.endsWith(".csv") ? fileName : `${fileName}.csv`,
    mimeType: "text/csv",
    title,
  });
}

export function isShareCancelled(err) {
  if (!err) return false;
  const msg = String(err.message || "").toLowerCase();
  return err.name === "AbortError" || msg.includes("cancel") || msg.includes("canceled") || msg.includes("cancelled");
}
