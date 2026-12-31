// src/api/extractor.js
// Delivery Order PDF extractor with y-coordinate line grouping, decimal + ₹/INR price support,
// honest image handling, and single-flight pdf.js loading.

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

/**
 * Groups PDF text runs into real visual lines by Y-coordinate so multi-run names like
 * "M/S " + "SRI LAKSHMI MOBILES" stay intact instead of truncating.
 */
function groupRunsIntoLines(items = []) {
  const rows = [];
  const Y_TOLERANCE = 3;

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
  return rows.map((r) =>
    r.runs
      .sort((a, b) => a.x - b.x)
      .map((run) => run.text)
      .join(" ")
      .replace(/\s+/g, " ")
      .trim()
  ).filter(Boolean);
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

    let allLines = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const content = await page.getTextContent();
      allLines.push(...groupRunsIntoLines(content.items));
    }

    const fullText = allLines.join(" ").replace(/\s+/g, " ").trim();
    if (!fullText || fullText.length < 10) {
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
  if (!raw) return null;
  const val = toNumber(raw, NaN);
  return Number.isFinite(val) && val >= 0 ? val : null;
}

function parseDeliveryOrderText(text, lines) {
  const cleanText = String(text || "").replace(/\s+/g, " ");
  const extract = (regex) => {
    const match = cleanText.match(regex);
    return match?.[1] ? match[1].trim() : null;
  };

  // 1. Vendor code, name, and address (strict "To:" line match avoids "PHOTO:" / "AUTO:")
  let vendor_code = null;
  let vendor_name = null;
  let vendor_address = null;

  const toIdx = lines.findIndex((l) => /^to\s*:/i.test(l.trim()));
  if (toIdx >= 0) {
    let codeIdx = -1;
    // Handle combined "To: CDAP000127" on same line
    const inlineCode = lines[toIdx].match(/^to\s*:\s*([A-Z]{2,6}\d{4,10})\b/i);
    if (inlineCode) {
      vendor_code = inlineCode[1].toUpperCase();
      codeIdx = toIdx;
    } else {
      for (let i = toIdx + 1; i < lines.length && i < toIdx + 6; i++) {
        const m = lines[i].trim().match(/^([A-Z]{2,6}\d{4,10})$/i);
        if (m) {
          vendor_code = m[1].toUpperCase();
          codeIdx = i;
          break;
        }
      }
    }

    if (codeIdx >= 0) {
      let nameIdx = -1;
      for (let i = codeIdx + 1; i < lines.length && i < codeIdx + 4; i++) {
        const line = lines[i].trim();
        if (!line) continue;
        vendor_name = line;
        nameIdx = i;
        break;
      }

      if (nameIdx >= 0) {
        const addressLines = [];
        for (let i = nameIdx + 1; i < lines.length && i < nameIdx + 8; i++) {
          const line = lines[i].trim();
          if (!line) continue;
          if (
            /^(We hereby|Date\s*:|Please note|CUSTOMER|PRODUCT|Application\s*ID|Dear\s)/i.test(line) ||
            /^\d{1,2}[-\/.]\d{1,2}[-\/.]\d{2,4}/.test(line)
          ) break;
          addressLines.push(line);
        }
        if (addressLines.length > 0) vendor_address = addressLines.join(", ");
      }
    }
  }

  if (!vendor_code) {
    const codeMatch = cleanText.match(/\b(CDAP\d{6,})\b/i);
    if (codeMatch) vendor_code = codeMatch[1].toUpperCase();
  }

  // 2. Delivery date (prefer explicit "DO Date" / "Date:", including dot separators)
  const dateMatch =
    cleanText.match(/(?:DO|Order|Delivery)\s*Date\s*:\s*(\d{1,2}[-\/.]\s*\d{1,2}[-\/.]\s*\d{2,4})/i) ||
    cleanText.match(/\bDate\s*:\s*(\d{1,2}[-\/.]\s*\d{1,2}[-\/.]\s*\d{2,4})/i);
  const delivery_date = dateMatch ? dateMatch[1].replace(/\s+/g, "") : null;

  // 3. Application / DO ID
  const delivery_order_number =
    extract(/Application\s*ID\s*:\s*([A-Z0-9-]+)/i) ||
    extract(/\b(CDAP[A-Z0-9]{10,})\b/i);

  // 4. Customer details (supports +91 / 0 mobile prefix, stops cleanly before next label)
  const customer_name = extract(/Customer\s*Name\s*:\s*(.+?)\s*(?:Mobile|Phone|Contact)\s*:/i);
  const rawMobile = extract(/(?:Customer\s*)?Mobile\s*:\s*(?:\+?91[\s-]?|0)?([6-9]\d{9})/i);
  const customer_mobile = rawMobile ? rawMobile.replace(/\D/g, "") : null;
  const customer_address = extract(/Customer\s*Address\s*:\s*(.+?)\s*PRODUCT\s*DETAILS/i);

  // 5. Product details (allows hyphens, &, /, dots, parentheses)
  const manufacturer = extract(/Manufacturer\s*:\s*(.+?)\s*Category\s*:/i);
  const category = extract(/Category\s*:\s*(.+?)\s*Model\s*:/i);
  const model = extract(/Model\s*:\s*(.+?)\s*IMEI\s*\/\s*Serial/i);
  const imei_serial = extract(/IMEI\s*\/\s*Serial\s*(?:Number|No\.?)?\s*:\s*([\w\/\-]{5,32})/i);

  // Scheme code, e.g. VIVO_81 or 12_4
  const schemeRaw = extract(/Scheme\s*Name\s*:?\s*([A-Z0-9]+_\d{2,4})/i);
  const scheme_name = schemeRaw ? schemeRaw.toUpperCase() : null;

  // 6. Price (supports ₹, Rs., INR, and decimal paisa)
  const moneyToken = "(?:Rs\\.?|₹|INR)?\\s*(\\d[\\d,]*(?:\\.\\d{1,2})?)";
  const priceMatch =
    cleanText.match(new RegExp(`Product\\s*Price\\s*[:\\-]?\\s*${moneyToken}`, "i")) ||
    cleanText.match(new RegExp(`A\\.\\s*Product\\s*Price\\s+${moneyToken}`, "i"));
  const product_price = priceMatch ? parseMoney(priceMatch[1]) : null;

  // 7. Net Loan Amount
  let loan_amount = null;
  const netMatch = cleanText.match(
    new RegExp(`Net\\s*Loan\\s*Amount\\s*(?:\\([^)]*\\))?\\s*[:\\-]?\\s*${moneyToken}`, "i")
  );
  if (netMatch) {
    loan_amount = parseMoney(netMatch[1]);
  } else {
    const loanC = cleanText.match(new RegExp(`Loan\\s*Amount\\s*\\(A-B\\)\\s*[:\\-]?\\s*${moneyToken}`, "i"));
    const initInst = cleanText.match(new RegExp(`Initial\\s*Installment\\s*Amount\\s*[:\\-]?\\s*${moneyToken}`, "i"));
    if (loanC && initInst) {
      const cVal = parseMoney(loanC[1]);
      const iVal = parseMoney(initInst[1]);
      if (cVal !== null && iVal !== null && cVal >= iVal) loan_amount = cVal - iVal;
    }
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
