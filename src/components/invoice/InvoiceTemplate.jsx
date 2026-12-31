// src/components/invoice/InvoiceTemplate.jsx
// Crisp A4 GST Tax Invoice template hardened for exact html2canvas PDF/JPG rendering
// (normal tracking, solid print colors, explicit widths, crossOrigin stamp, exact paisa split).
import { forwardRef } from "react";
import { formatDateIN } from "@/lib/domain/dates";
import { formatINR2, splitGstInclusive, toNumber } from "@/lib/domain/gst";
import { getVendorAddress, getVendorGstin, getVendorName } from "@/lib/domain/vendor";
import { isCdProduct } from "@/lib/domain/incentives";

const InvoiceTemplate = forwardRef(function InvoiceTemplate({ invoice, vendor, stampScale = 1 }, ref) {
  if (!invoice) return null;

  const grandTotal = toNumber(invoice.grand_total || invoice.product_price, 0);
  const storedRate = toNumber(invoice.rate, 0);
  const storedCgst = toNumber(invoice.cgst, 0);
  const storedSgst = toNumber(invoice.sgst, 0);
  const storedSum = Math.round((storedRate + storedCgst + storedSgst) * 100) / 100;
  const exact =
    Math.abs(storedSum - grandTotal) <= 0.01 && storedSum > 0
      ? { rate: storedRate, cgst: storedCgst, sgst: storedSgst }
      : splitGstInclusive(grandTotal, 0.18);

  const vendorName = invoice.vendor_name || getVendorName(vendor, "Authorized Dealer");
  const vendorAddress = invoice.vendor_address || getVendorAddress(vendor);
  const vendorGstin = invoice.vendor_gstin || getVendorGstin(vendor);
  const stampUrl = invoice.vendor_stamp_url || vendor?.stamp_url || "";
  const qty = Math.max(0, Number(invoice.quantity ?? 1));
  const safeScale = Math.min(2.5, Math.max(0.5, toNumber(stampScale, 1)));
  const isCd = isCdProduct(invoice);

  const printColor = { WebkitPrintColorAdjust: "exact", printColorAdjust: "exact" };

  return (
    <div
      ref={ref}
      id="printable-invoice-container"
      style={{
        width: "794px",
        minHeight: "1050px",
        padding: "24px 28px",
        boxSizing: "border-box",
        backgroundColor: "#ffffff",
        color: "#0f172a",
        fontFamily: "'Plus Jakarta Sans', 'Inter', Arial, Helvetica, sans-serif",
        fontVariantNumeric: "tabular-nums",
        letterSpacing: "0px",
        lineHeight: 1.38,
      }}
    >
      <div
        style={{
          border: "1.5px solid #cbd5e1",
          borderRadius: "8px",
          minHeight: "996px",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          backgroundColor: "#ffffff",
          overflow: "hidden",
        }}
      >
        <div>
          {/* Top Accent Bar */}
          <div style={{ height: "6px", backgroundColor: "#0d2f6e", ...printColor }} />

          {/* Letterhead */}
          <table style={{ width: "100%", borderCollapse: "collapse", borderBottom: "1px solid #cbd5e1", backgroundColor: "#f8fafc", ...printColor }}>
            <tbody>
              <tr>
                <td style={{ padding: "18px 20px", verticalAlign: "top" }}>
                  <div style={{ marginBottom: "6px" }}>
                    <span
                      data-export-pill="1"
                      style={{
                        display: "inline-block",
                        backgroundColor: "#0d2f6e",
                        color: "#ffffff",
                        fontSize: "9.5px",
                        fontWeight: 700,
                        padding: "3px 9px",
                        borderRadius: "999px",
                        textTransform: "uppercase",
                        marginRight: "8px",
                        ...printColor,
                      }}
                    >
                      Tax Invoice
                    </span>
                    <span style={{ fontSize: "10px", fontWeight: 600, color: "#64748b", textTransform: "uppercase" }}>
                      Original for Recipient
                    </span>
                  </div>
                  <div style={{ fontSize: "24px", fontWeight: 800, color: "#0f172a", textTransform: "uppercase", lineHeight: 1.15 }}>
                    {vendorName}
                  </div>
                  {vendorAddress && (
                    <div style={{ marginTop: "5px", fontSize: "11.5px", fontWeight: 500, color: "#334155", lineHeight: 1.4 }}>
                      {vendorAddress}
                    </div>
                  )}
                  {vendorGstin && (
                    <div
                      data-export-pill="1"
                      style={{
                        display: "inline-block",
                        marginTop: "8px",
                        border: "1px solid #cbd5e1",
                        backgroundColor: "#ffffff",
                        borderRadius: "4px",
                        padding: "3px 9px",
                        fontSize: "11px",
                        fontWeight: 700,
                        color: "#0f172a",
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      GSTIN: {vendorGstin}
                    </div>
                  )}
                </td>

                <td style={{ width: "245px", padding: "18px 20px", verticalAlign: "top" }}>
                  <div
                    style={{
                      border: "1px solid #cbd5e1",
                      backgroundColor: "#ffffff",
                      borderRadius: "6px",
                      padding: "10px 12px",
                      fontSize: "11px",
                    }}
                  >
                    <table style={{ width: "100%", borderCollapse: "collapse" }}>
                      <tbody>
                        <tr style={{ borderBottom: "1px solid #e2e8f0" }}>
                          <td style={{ padding: "2px 0 7px", color: "#64748b", fontWeight: 700, fontSize: "10px", textTransform: "uppercase" }}>
                            Invoice No.
                          </td>
                          <td style={{ padding: "2px 0 7px", textAlign: "right", color: "#0d2f6e", fontWeight: 800, fontSize: "16px", fontVariantNumeric: "tabular-nums" }}>
                            {invoice.invoice_number || "—"}
                          </td>
                        </tr>
                        <tr>
                          <td style={{ padding: "6px 0 2px", color: "#64748b", fontSize: "10.5px", fontWeight: 600 }}>Invoice Date</td>
                          <td style={{ padding: "6px 0 2px", textAlign: "right", fontWeight: 700, fontSize: "11.5px", color: "#0f172a", fontVariantNumeric: "tabular-nums" }}>
                            {formatDateIN(invoice.invoice_date || invoice.created_at, "dd/MM/yyyy")}
                          </td>
                        </tr>
                        <tr>
                          <td style={{ padding: "2px 0", color: "#64748b", fontSize: "10.5px", fontWeight: 600 }}>Finance Mode</td>
                          <td style={{ padding: "2px 0", textAlign: "right", fontWeight: 700, fontSize: "11.5px", color: "#0f172a", textTransform: "uppercase" }}>
                            {invoice.mode || "CHOLA"}
                          </td>
                        </tr>
                        {invoice.scheme_name && (
                          <tr>
                            <td style={{ padding: "2px 0", color: "#64748b", fontSize: "10.5px", fontWeight: 600 }}>Scheme</td>
                            <td style={{ padding: "2px 0", textAlign: "right", fontWeight: 700, fontSize: "11px", color: "#0f172a" }}>
                              {invoice.scheme_name}
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>

          {/* Buyer + Finance Reference */}
          <table style={{ width: "100%", borderCollapse: "collapse", borderBottom: "1px solid #cbd5e1" }}>
            <tbody>
              <tr>
                <td style={{ width: "58%", padding: "16px 20px", verticalAlign: "top", borderRight: "1px solid #e2e8f0" }}>
                  <div style={{ fontSize: "9.5px", fontWeight: 700, color: "#1354c7", textTransform: "uppercase", marginBottom: "4px" }}>
                    Bill To (Customer)
                  </div>
                  <div style={{ fontSize: "15.5px", fontWeight: 800, color: "#0f172a", textTransform: "uppercase", lineHeight: 1.25 }}>
                    {invoice.customer_name || "—"}
                  </div>
                  {invoice.customer_address && (
                    <div style={{ marginTop: "4px", fontSize: "11.5px", fontWeight: 500, color: "#334155", lineHeight: 1.42, whiteSpace: "pre-line" }}>
                      {invoice.customer_address}
                    </div>
                  )}
                  {invoice.customer_mobile && (
                    <div style={{ marginTop: "7px", fontSize: "12px", fontWeight: 700, color: "#0f172a", fontVariantNumeric: "tabular-nums" }}>
                      Mobile: {invoice.customer_mobile}
                    </div>
                  )}
                </td>

                <td style={{ width: "42%", padding: "16px 20px", verticalAlign: "top", backgroundColor: "#f8fafc", ...printColor }}>
                  <div style={{ fontSize: "9.5px", fontWeight: 700, color: "#64748b", textTransform: "uppercase", marginBottom: "6px" }}>
                    Finance Reference
                  </div>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "11.5px" }}>
                    <tbody>
                      {invoice.delivery_order_number ? (
                        <tr>
                          <td style={{ padding: "3px 0", color: "#64748b", fontWeight: 600 }}>App. / DO ID</td>
                          <td style={{ padding: "3px 0", textAlign: "right", fontWeight: 700, color: "#0f172a", fontVariantNumeric: "tabular-nums" }}>
                            {invoice.delivery_order_number}
                          </td>
                        </tr>
                      ) : (
                        <tr>
                          <td style={{ color: "#94a3b8", fontStyle: "italic" }}>Standard retail billing</td>
                        </tr>
                      )}
                      {invoice.tenure ? (
                        <tr>
                          <td style={{ padding: "3px 0", color: "#64748b", fontWeight: 600 }}>Tenure</td>
                          <td style={{ padding: "3px 0", textAlign: "right", fontWeight: 700, color: "#0f172a", fontVariantNumeric: "tabular-nums" }}>
                            {invoice.tenure} Months
                          </td>
                        </tr>
                      ) : null}
                    </tbody>
                  </table>
                </td>
              </tr>
            </tbody>
          </table>

          {/* Line Items Table */}
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "11px" }}>
            <thead>
              <tr style={{ backgroundColor: "#0f172a", color: "#ffffff", fontSize: "10px", fontWeight: 700, textTransform: "uppercase", ...printColor }}>
                <th style={{ padding: "10px 10px", textAlign: "center", width: "42px" }}>#</th>
                <th style={{ padding: "10px 14px", textAlign: "left" }}>Description of Goods</th>
                <th style={{ padding: "10px 10px", textAlign: "center", width: "76px" }}>HSN</th>
                <th style={{ padding: "10px 10px", textAlign: "center", width: "52px" }}>Qty</th>
                <th style={{ padding: "10px 14px", textAlign: "right", width: "112px" }}>Taxable Value</th>
                <th style={{ padding: "10px 14px", textAlign: "right", width: "112px" }}>Amount (₹)</th>
              </tr>
            </thead>
            <tbody>
              <tr style={{ borderBottom: "1px solid #e2e8f0", verticalAlign: "top" }}>
                <td style={{ padding: "22px 10px", textAlign: "center", fontWeight: 700, fontSize: "12px", color: "#64748b", fontVariantNumeric: "tabular-nums" }}>
                  01
                </td>
                <td style={{ padding: "22px 14px" }}>
                  <div style={{ fontSize: "14px", fontWeight: 800, color: "#0f172a", textTransform: "uppercase", lineHeight: 1.3 }}>
                    {[invoice.product_description, invoice.product_model].filter(Boolean).join(" — ") || "Electronic Item"}
                  </div>
                  {invoice.imei_serial && (
                    <div
                      data-export-pill="1"
                      style={{
                        display: "inline-block",
                        marginTop: "7px",
                        backgroundColor: "#f1f5f9",
                        border: "1px solid #cbd5e1",
                        borderRadius: "4px",
                        padding: "3px 9px",
                        fontSize: "11px",
                        fontWeight: 700,
                        color: "#0f172a",
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      IMEI / Serial: {invoice.imei_serial}
                    </div>
                  )}
                  <div style={{ marginTop: "7px", fontSize: "10.5px", fontWeight: 500, color: "#64748b" }}>
                    Price inclusive of 18% GST (CGST 9% + SGST 9%)
                  </div>
                </td>
                <td style={{ padding: "22px 10px", textAlign: "center", color: "#1e293b", fontWeight: 700, fontSize: "12px", fontVariantNumeric: "tabular-nums" }}>
                  {isCd ? "8528" : "8517"}
                </td>
                <td style={{ padding: "22px 10px", textAlign: "center", color: "#0f172a", fontWeight: 800, fontSize: "12.5px", fontVariantNumeric: "tabular-nums" }}>
                  {qty}
                </td>
                <td style={{ padding: "22px 14px", textAlign: "right", color: "#1e293b", fontWeight: 700, fontSize: "12.5px", fontVariantNumeric: "tabular-nums" }}>
                  {formatINR2(exact.rate, false)}
                </td>
                <td style={{ padding: "22px 14px", textAlign: "right", color: "#0f172a", fontWeight: 800, fontSize: "13px", fontVariantNumeric: "tabular-nums" }}>
                  {formatINR2(grandTotal, false)}
                </td>
              </tr>
            </tbody>
          </table>

          {/* Breathing Room */}
          <div style={{ height: "180px", borderBottom: "1px solid #e2e8f0" }} />

          {/* Tax Breakdown Summary */}
          <table style={{ width: "100%", borderCollapse: "collapse", borderBottom: "1px solid #cbd5e1", fontSize: "11px" }}>
            <tbody>
              <tr>
                <td style={{ width: "58%", padding: "16px 20px", verticalAlign: "top", borderRight: "1px solid #e2e8f0", backgroundColor: "#f8fafc", ...printColor }}>
                  <div style={{ fontSize: "9.5px", fontWeight: 700, color: "#64748b", textTransform: "uppercase", marginBottom: "5px" }}>
                    Amount in Words (INR)
                  </div>
                  <div style={{ fontSize: "13px", fontWeight: 800, color: "#0f172a", lineHeight: 1.38 }}>
                    {numberToIndianWords(grandTotal)}
                  </div>
                  <div style={{ marginTop: "16px", paddingTop: "10px", borderTop: "1px dashed #cbd5e1", fontSize: "10.5px", color: "#475569" }}>
                    <div style={{ fontWeight: 700, color: "#1e293b", textTransform: "uppercase", marginBottom: "2px" }}>GST Summary</div>
                    <div style={{ fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>
                      Taxable: {formatINR2(exact.rate)} · CGST (9%): {formatINR2(exact.cgst)} · SGST (9%): {formatINR2(exact.sgst)}
                    </div>
                  </div>
                </td>

                <td style={{ width: "42%", padding: 0, verticalAlign: "top" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "11.5px" }}>
                    <tbody>
                      <tr style={{ borderBottom: "1px solid #e2e8f0" }}>
                        <td style={{ padding: "9px 18px", color: "#475569", fontWeight: 600 }}>Taxable Value</td>
                        <td style={{ padding: "9px 18px", textAlign: "right", fontWeight: 700, color: "#0f172a", fontVariantNumeric: "tabular-nums" }}>
                          {formatINR2(exact.rate)}
                        </td>
                      </tr>
                      <tr style={{ borderBottom: "1px solid #e2e8f0" }}>
                        <td style={{ padding: "9px 18px", color: "#475569", fontWeight: 600 }}>CGST (9%)</td>
                        <td style={{ padding: "9px 18px", textAlign: "right", fontWeight: 700, color: "#0f172a", fontVariantNumeric: "tabular-nums" }}>
                          {formatINR2(exact.cgst)}
                        </td>
                      </tr>
                      <tr style={{ borderBottom: "1px solid #e2e8f0" }}>
                        <td style={{ padding: "9px 18px", color: "#475569", fontWeight: 600 }}>SGST (9%)</td>
                        <td style={{ padding: "9px 18px", textAlign: "right", fontWeight: 700, color: "#0f172a", fontVariantNumeric: "tabular-nums" }}>
                          {formatINR2(exact.sgst)}
                        </td>
                      </tr>
                      <tr style={{ backgroundColor: "#0d2f6e", color: "#ffffff", ...printColor }}>
                        <td style={{ padding: "12px 18px", fontWeight: 800, fontSize: "12.5px", textTransform: "uppercase" }}>
                          Grand Total
                        </td>
                        <td style={{ padding: "12px 18px", textAlign: "right", fontWeight: 800, fontSize: "15px", fontVariantNumeric: "tabular-nums" }}>
                          {formatINR2(grandTotal)}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Terms & Authorised Signatory */}
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "10px", lineHeight: 1.45 }}>
          <tbody>
            <tr>
              <td style={{ width: "58%", padding: "16px 20px", verticalAlign: "top", borderRight: "1px solid #e2e8f0", color: "#334155" }}>
                <div style={{ fontWeight: 700, color: "#0f172a", textTransform: "uppercase", marginBottom: "6px" }}>
                  Terms &amp; Conditions
                </div>
                <ol style={{ margin: 0, paddingLeft: "16px" }}>
                  <li style={{ marginBottom: "3px" }}>Goods once sold will not be taken back or exchanged.</li>
                  {isCd ? (
                    <li style={{ marginBottom: "3px" }}>Warranty is covered directly by the manufacturer&apos;s authorized service center as per policy.</li>
                  ) : (
                    <li style={{ marginBottom: "3px" }}>Handset, battery, and charger warranty is covered by the manufacturer&apos;s authorized service center only.</li>
                  )}
                  <li style={{ marginBottom: "3px" }}>Physical damage, liquid damage, and unauthorized repairs void manufacturer warranty.</li>
                  <li>Subject to local jurisdiction only. E. &amp; O.E.</li>
                </ol>
              </td>

              <td style={{ width: "42%", padding: "16px 20px", verticalAlign: "top", textAlign: "center" }}>
                <div style={{ fontSize: "10px", fontWeight: 700, color: "#1e293b", textTransform: "uppercase" }}>
                  For {vendorName}
                </div>
                <div style={{ height: "96px", display: "flex", alignItems: "center", justifyContent: "center", margin: "8px 0", overflow: "hidden" }}>
                  {stampUrl ? (
                    <img
                      src={stampUrl}
                      alt="Authorized dealer stamp"
                      crossOrigin="anonymous"
                      style={{
                        maxHeight: "90px",
                        maxWidth: "220px",
                        objectFit: "contain",
                        transform: `scale(${safeScale})`,
                        transformOrigin: "center center",
                      }}
                    />
                  ) : (
                    <span style={{ fontSize: "10px", color: "#94a3b8", fontStyle: "italic" }}>[Stamp / Signature]</span>
                  )}
                </div>
                <div style={{ display: "inline-block", borderTop: "1px solid #94a3b8", padding: "4px 16px 0", fontSize: "10px", fontWeight: 700, color: "#0f172a", textTransform: "uppercase" }}>
                  Authorised Signatory
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
});

export default InvoiceTemplate;

function numberToIndianWords(amount) {
  const num = Math.round(toNumber(amount, 0));
  if (num === 0) return "Rupees Zero Only";

  const ones = [
    "", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten",
    "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen",
  ];
  const tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

  const twoDigits = (n) => (n < 20 ? ones[n] : tens[Math.floor(n / 10)] + (n % 10 ? " " + ones[n % 10] : ""));
  const threeDigits = (n) => {
    const h = Math.floor(n / 100);
    const rem = n % 100;
    return (h ? ones[h] + " Hundred" + (rem ? " " : "") : "") + (rem ? twoDigits(rem) : "");
  };

  let n = num;
  const parts = [];
  const crore = Math.floor(n / 10000000);
  if (crore) { parts.push(`${twoDigits(crore)} Crore`); n %= 10000000; }
  const lakh = Math.floor(n / 100000);
  if (lakh) { parts.push(`${twoDigits(lakh)} Lakh`); n %= 100000; }
  const thousand = Math.floor(n / 1000);
  if (thousand) { parts.push(`${twoDigits(thousand)} Thousand`); n %= 1000; }
  if (n) parts.push(threeDigits(n));

  return `Rupees ${parts.join(" ").trim()} Only`;
}
