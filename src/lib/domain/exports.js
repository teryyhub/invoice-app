// src/lib/domain/exports.js
// Unified safe export helpers for web & Android Capacitor:
// - preferShare: true  -> Cache + native Share sheet / Web Share API
// - preferShare: false -> Direct save to device Downloads/Documents (no Share sheet)
// - CSV export with spreadsheet formula-injection protection + UTF-8 BOM for Excel.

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

function base64ToBlob(base64, mimeType) {
  const binStr = atob(base64);
  const len = binStr.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) bytes[i] = binStr.charCodeAt(i);
  return new Blob([bytes], { type: mimeType });
}

/**
 * Saves a binary file directly to device storage (Downloads/Documents) when
 * preferShare is false, or opens the native Share sheet when preferShare is true.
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

    if (preferShare) {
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

    const downloadPath = `Download/invoice-app/${safeName}`;
    try {
      const res = await Filesystem.writeFile({
        path: downloadPath,
        data,
        directory: Directory.ExternalStorage,
        recursive: true,
      });
      return { mode: "download", path: downloadPath, uri: res.uri };
    } catch {
      const fallbackPath = `invoice-app/${safeName}`;
      const res = await Filesystem.writeFile({
        path: fallbackPath,
        data,
        directory: Directory.Documents,
        recursive: true,
      });
      return { mode: "download", path: `Documents/${fallbackPath}`, uri: res.uri };
    }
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
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  return { mode: "download" };
}

export async function exportCsv({ headers, rows, fileName, title = "Export CSV" }) {
  const lines = [
    headers.map(escapeCsvField).join(","),
    ...rows.map((row) => row.map(escapeCsvField).join(",")),
  ];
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
  return (
    err.name === "AbortError" ||
    msg.includes("cancel") ||
    msg.includes("canceled") ||
    msg.includes("cancelled")
  );
}