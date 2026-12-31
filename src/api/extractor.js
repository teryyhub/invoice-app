// src/api/extractor.js
// Delivery Order PDF extractor tailored for Chola 2-page DOs:
// - Column-aware line grouping (|)
// - Multi-column label-row -> value-row pairing (Customer & Product tables)
// - Page 2 Disbursement Particulars parsing (Product Price & Net Loan Amount)
// - DO boilerplate scrubbing on vendor name/address
// - Single-flight pdf.js loading.

import { toNumber } from "@/lib/domain/gst";

let pdfJsPromise = null;

function loadPdfJs() {
  if (typeof window !== "undefined" && window.pdfjsLib) {
    return Promise.resolve(window.pdfjsLib);
  }
  if (pdfJsPromise) return pdfJsPromise;

  pdfJsPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js";
    script.crossOrigin = "anonymous";
    script.async = true;
    script.onload = () => {
      if (!window.pdfjsLib) {
        script.remove();
        pdfJsPromise = null;
        reject(new Error("PDF engine failed to initialize."));
        return;
      }
      window.pdfjsLib.GlobalWorkerOptions.workerSrc =
        "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
      resolve(window.pdfjsLib);
    };
    script.onerror = () => {
      script.remove();
      pdfJsPromise = null;
      reject(new Error("Unable to load PDF reader. Check your internet connection or enter fields manually."));
    };
    document.head.appendChild(script);
  });

  return pdfJsPromise;
}

function groupRunsIntoLines(items = []) {
  const rows = [];
  const Y_TOLERANCE = 4;

  for (const item of items) {
    const text = String(item?.str || "").trim();
    if (!text) continue;
    const x = Array.isArray(item.transform) ? item.transform[4] : 0;
    const y = Array.isArray(item.transform) ? item.transform[5] : 0;

    let row = rows.find((r) => Math.abs(r.y - y) <= Y_TOLERANCE);
    if (!row) {
      row = { y, runs: [] };
      rows.push(row);
    }
    row.runs.push({ x, text });
  }

  rows.sort((a, b) => b.y - a.y);
  return rows
    .map((r) => {
      const sorted = r.runs.sort((a, b) => a.x - b.x);
      let line = "";
      let prevEnd = null;
      for (const run of sorted) {
        if (prevEnd !== null && run.x - prevEnd > 24) {
          line += " | ";
        } else if (line) {
          line += " ";
        }
        line += run.text;
        prevEnd = run.x + run.text.length * 4.5;
      }
      return line.replace(/\s+/g, " ").trim();
    })
    .filter(Boolean);
}

export function stripDoBoilerplate(raw) {
  return String(raw || "")
    .replace(
      /\b(?:We\s+hereby\s+request|Please\s+note\s+that\s+this\s+delivery\s+order|CUSTOMER\s+DETAILS|Kindly\s+arrange)\b[\s\S]*$/i,
      ""
    )
    .replace(/\s*\|\s*/g, ", ")
    .replace(/(?:,\s*){2,}/g, ", ")
    .replace(/^,\s*|,\s*$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export async function extractDataFromFile(file) {
  if (!file) {
    return { status: "error", message: "No file provided.", output: null };
  }

  const mime = String(file.type || "").toLowerCase();
  const isImage = mime.startsWith("image/") || /\.(png|jpe?g|webp|heic)$/i.test(file.name || "");
  if (isImage) {
    return {
      status: "manual",
      message: "Image uploaded. Automatic OCR is not available for images—please enter details manually.",
      output: {
        vendor_code: null, vendor_name: null, vendor_address: null,
        delivery_order_number: null, delivery_date: null,
        customer_name: null, customer_mobile: null, customer_address: null,
        manufacturer: null, category: null, model: null,
        imei_serial: null, product_price: null,
        scheme_name: null, loan_amount: null,
      },
    };
  }

  try {
    const pdfjsLib = await loadPdfJs();
    const arrayBuffer = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;

    const allLines = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const content = await page.getTextContent();
      allLines.push(...groupRunsIntoLines(content.items));
    }

    const fullText = allLines.join("\n").replace(/\r/g, "");
    if (!fullText || fullText.trim().length < 10) {
      return {
        status: "manual",
        message: "PDF appears to be a scanned image with no selectable text. Please fill fields manually.",
        output: null,
      };
    }

    const output = parseDeliveryOrderText(fullText, allLines);
    return { status: "success", output };
  } catch (err) {
    console.error("PDF extraction error:", err);
    return {
      status: "error",
      message: err?.message || "Failed to read PDF file.",
      output: null,
    };
  }
}

function parseMoney(raw) {
  if (raw == null || raw === "") return null;
  const cleaned = String(raw)
    .replace(/[₹,\s]/g, "")
    .replace(/^(?:INR|RS\.?)/i, "")
    .trim();
  if (!cleaned) return null;
  const direct = Number(cleaned);
  if (Number.isFinite(direct) && direct >= 0) return direct;
  const fallback = toNumber(cleaned, NaN);
  return Number.isFinite(fallback) && fallback >= 0 ? fallback : null;
}

function extractCurrencyCandidates(text, minValue = 100) {
  const normalized = String(text || "").replace(/(?:INR|RS\.?|₹)/gi, " ₹ ");
  const matches = [
    ...normalized.matchAll(
      /(?:₹\s*)?(\d{1,2}(?:,\d{2}){1,3}(?:\.\d{1,2})?|\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d{3,7}(?:\.\d{1,2})?)/g
    ),
  ];
  return matches
    .map((m) => ({
      raw: m[0],
      value: parseMoney(m[1]),
      hasCurrencySymbol: /₹/.test(m[0]) || /,/.test(m[1]),
    }))
    .filter((x) => x.value != null && x.value >= minValue);
}

function extractAmountAfterLabel(lineList, labelRegex, minValue = 100) {
  const idx = lineList.findIndex((l) => labelRegex.test(l));
  if (idx < 0) return null;

  const labelLine = lineList[idx];
  const match = labelLine.match(labelRegex);
  const afterLabel = match ? labelLine.slice(match.index + match[0].length) : labelLine;

  const firstValueCol = afterLabel
    .replace(/^\s*\([^)]*\)\s*/, "")
    .split("|")
    .map((s) => s.trim())
    .find(Boolean);

  if (firstValueCol) {
    const colCandidates = extractCurrencyCandidates(firstValueCol, minValue);
    if (colCandidates.length > 0) {
      return colCandidates[0].value;
    }
  }

  const sameLineCandidates = extractCurrencyCandidates(afterLabel, minValue);
  if (sameLineCandidates.length > 0) {
    return sameLineCandidates[0].value;
  }

  for (let i = idx + 1; i < lineList.length && i <= idx + 3; i++) {
    const col0 = (lineList[i] || "").split("|")[0] || "";
    const nextCandidates = extractCurrencyCandidates(col0, minValue);
    if (nextCandidates.length > 0) {
      return nextCandidates[0].value;
    }
  }

  return null;
}

function splitCols(line) {
  return String(line || "")
    .split("|")
    .map((s) => s.trim())
    .filter(Boolean);
}

function cleanValue(val) {
  if (!val) return null;
  const out = stripDoBoilerplate(val);
  if (!out || /^(application\s*id|customer\s*name|mobile|manufacturer|category|model|imei\s*\/?\s*serial\s*number|scheme\s*name|validation|-+)$/i.test(out)) {
    return null;
  }
  return out;
}

function collectValueRows(lines, startIdx, maxRows = 4) {
  const rows = [];
  for (let i = startIdx; i < lines.length && rows.length < maxRows; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed) continue;
    if (/^(Customer\s*Address|PRODUCT\s*DETAILS|In\s+this\s+regard|Disbursement\s+Particulars)/i.test(trimmed)) {
      break;
    }
    const cols = splitCols(trimmed);
    if (cols.length > 0) rows.push(cols);
  }
  return rows;
}

function parseDeliveryOrderText(text, lines) {
  const flat = String(text || "").replace(/\s+/g, " ").trim();

  // 1. Vendor code, name, and address (stops before DO body boilerplate)
  let vendor_code = null;
  let vendor_name = null;
  let vendor_address = null;

  const toIdx = lines.findIndex((l) => /^to\s*:/i.test(l.trim()));
  if (toIdx >= 0) {
    const inlineCode = lines[toIdx].match(/^to\s*:\s*([A-Z]{2,6}\d{4,10})\b/i);
    let codeIdx = -1;
    if (inlineCode) {
      vendor_code = inlineCode[1].toUpperCase();
      codeIdx = toIdx;
    } else {
      for (let i = toIdx + 1; i < lines.length && i < toIdx + 5; i++) {
        const m = lines[i].trim().match(/^([A-Z]{2,6}\d{4,10})\b/i);
        if (m) {
          vendor_code = m[1].toUpperCase();
          codeIdx = i;
          break;
        }
      }
    }

    if (codeIdx >= 0) {
      const addrParts = [];
      for (let i = codeIdx + 1; i < lines.length && i < codeIdx + 8; i++) {
        const line = lines[i].trim();
        if (
          !line ||
          /^date\s*:/i.test(line) ||
          /^(?:We\s+hereby\s+request|Please\s+note|CUSTOMER\s+DETAILS)\b/i.test(line)
        ) {
          break;
        }
        const firstCol = splitCols(line)[0] || "";
        if (!vendor_name) {
          vendor_name = cleanValue(firstCol);
        } else {
          const cleanedPart = cleanValue(firstCol);
          if (cleanedPart) addrParts.push(cleanedPart);
          if (/\b(?:We\s+hereby\s+request|Please\s+note)\b/i.test(line)) break;
        }
      }
      vendor_address = cleanValue(addrParts.join(", "));
    }
  }

  if (!vendor_code) {
    const m = flat.match(/\b(CDAP\d{5,10})\b/i);
    if (m) vendor_code = m[1].toUpperCase();
  }

  // 2. Date (handles split "Date: 31-" + "12-2026")
  let delivery_date = null;
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/(?:DO|Order|Delivery)?\s*Date\s*:\s*(.+)$/i);
    if (m) {
      const combined = `${m[1]} ${lines[i + 1] || ""}`.replace(/\s+/g, "");
      const dm = combined.match(/(\d{1,2}[-\/.]\d{1,2}[-\/.]\d{2,4})/);
      if (dm) {
        delivery_date = dm[1];
        break;
      }
    }
  }

  // 3. Customer table (Application ID | Customer Name | Mobile)
  let delivery_order_number = null;
  let customer_name = null;
  let customer_mobile = null;

  const custHdrIdx = lines.findIndex((l) => /Application\s*ID/i.test(l) && /Customer\s*Name/i.test(l));
  if (custHdrIdx >= 0) {
    const valRows = collectValueRows(lines, custHdrIdx + 1, 2);
    const flatVals = valRows.flat();
    const cdap = flatVals.find((v) => /^CDAP[A-Z0-9]{8,}$/i.test(v));
    const mob = flatVals.find((v) => /(?:\+?91[\s-]?|0)?[6-9]\d{9}$/.test(v.replace(/\s+/g, "")));
    const name = flatVals.find((v) => v !== cdap && v !== mob && !/mobile/i.test(v));

    delivery_order_number = cdap ? cdap.toUpperCase() : null;
    customer_name = cleanValue(name);
    if (mob) {
      const digits = mob.replace(/\D/g, "").slice(-10);
      if (/^[6-9]\d{9}$/.test(digits)) customer_mobile = digits;
    }
  }

  if (!delivery_order_number) {
    const m = flat.match(/\b(CDAP[A-Z0-9]{8,})\b/i);
    if (m) delivery_order_number = m[1].toUpperCase();
  }

  // 4. Customer Address
  let customer_address = null;
  const addrIdx = lines.findIndex((l) => /^Customer\s*Address\s*:/i.test(l.trim()));
  if (addrIdx >= 0) {
    const inlineAddr = lines[addrIdx].replace(/^Customer\s*Address\s*:/i, "").trim();
    const nextLine = (lines[addrIdx + 1] || "").trim();
    const merged = inlineAddr || (/^PRODUCT\s*DETAILS/i.test(nextLine) ? "" : nextLine);
    customer_address = cleanValue(merged);
  }

  // 5. Product table (Manufacturer | Category | Model)
  let manufacturer = null;
  let category = null;
  let model = null;

  const prodHdrIdx = lines.findIndex((l) => /Manufacturer/i.test(l) && /Model/i.test(l));
  if (prodHdrIdx >= 0) {
    const valRows = collectValueRows(lines, prodHdrIdx + 1, 3);
    const row0 = valRows[0] || [];
    const row1 = valRows[1] || [];

    manufacturer = cleanValue(row0[0]);
    category = cleanValue(row0[1]);

    const modelParts = [
      ...(row0.slice(2)),
      ...(row1.filter((v) => !/^(IMEI|Scheme)/i.test(v))),
    ].filter(Boolean);
    model = cleanValue(modelParts.join(" "));
  }

  // 6. IMEI / Serial Number & Scheme Name
  let imei_serial = null;
  let scheme_name = null;

  const imeiHdrIdx = lines.findIndex((l) => /IMEI\s*\/?\s*Serial/i.test(l) && /Scheme/i.test(l));
  if (imeiHdrIdx >= 0) {
    const valRows = collectValueRows(lines, imeiHdrIdx + 1, 2);
    const flatVals = valRows.flat();
    const imeiCandidate = flatVals.find((v) => /\d{12,20}/.test(v.replace(/\s+/g, "")));
    const schemeCandidate = flatVals.find((v) => /^[A-Z0-9]+(?:[-_][A-Z0-9]+)+$/i.test(v.trim()));

    if (imeiCandidate) {
      const m = imeiCandidate.match(/(\d{12,20})/);
      imei_serial = m ? m[1] : cleanValue(imeiCandidate);
    }
    if (schemeCandidate) {
      scheme_name = schemeCandidate.trim().toUpperCase();
    }
  }

  if (!imei_serial) {
    const m = flat.match(/\b(\d{15})\b/);
    if (m) imei_serial = m[1];
  }
  if (!scheme_name) {
    const m = flat.match(/\b([A-Z]{2,10}_[A-Z0-9_]{1,36})\b/i);
    if (m) scheme_name = m[1].toUpperCase();
  }

  // 7. Page 2 Disbursement Particulars (Product Price & Net Loan Amount)
  let product_price = extractAmountAfterLabel(
    lines,
    /(?:A\.\s*)?(?:Product\s*Price|Asset\s*Cost|Invoice\s*Value|Total\s*Price)/i,
    1000
  );

  let loan_amount = extractAmountAfterLabel(
    lines,
    /(?:(?:E\.\s*)?Net\s*Loan\s*(?:Amount|Amt\.?)|Disbursal\s*Amount|Disbursement\s*Amount)/i,
    1000
  );

  if (product_price == null) {
    const pm = flat.match(
      /(?:A\.\s*)?Product\s*Price(?:\s*\([^)]*\))?\s*(?:\|\s*)?₹?\s*(\d{1,2}(?:,\d{2}){1,3}(?:\.\d{1,2})?|\d{4,7}(?:\.\d{1,2})?)/i
    );
    if (pm) product_price = parseMoney(pm[1]);
  }

  if (loan_amount == null) {
    const lm = flat.match(
      /(?:E\.\s*)?Net\s*Loan\s*(?:Amount|Amt\.?)(?:\s*\([^)]*\))?\s*(?:\|\s*)?₹?\s*(\d{1,2}(?:,\d{2}){1,3}(?:\.\d{1,2})?|\d{4,7}(?:\.\d{1,2})?)/i
    );
    if (lm) loan_amount = parseMoney(lm[1]);
  }

  return {
    vendor_code,
    vendor_name,
    vendor_address,
    delivery_order_number,
    delivery_date,
    customer_name,
    customer_mobile,
    customer_address,
    manufacturer,
    category,
    model,
    imei_serial,
    scheme_name,
    product_price,
    loan_amount,
  };
}