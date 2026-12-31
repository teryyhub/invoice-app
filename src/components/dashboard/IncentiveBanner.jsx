// src/components/dashboard/IncentiveBanner.jsx
// Compact Executive Sapphire payout banner placed at top of Dashboard.
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Award, ArrowRight, Smartphone, Tv, Sparkles } from "lucide-react";
import {
  computeIncentivesFromInvoices,
  loadSlabConfig,
  SLABS_STORAGE_KEY,
  SLABS_UPDATED_EVENT,
} from "@/lib/domain/incentives";
import { formatINR } from "@/lib/domain/gst";

export default function IncentiveBanner({ invoices = [], periodLabel = "Selected Period" }) {
  const [slabConfig, setSlabConfig] = useState(loadSlabConfig);

  useEffect(() => {
    const reload = () => setSlabConfig(loadSlabConfig());
    const onStorage = (e) => {
      if (!e.key || e.key === SLABS_STORAGE_KEY) reload();
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener(SLABS_UPDATED_EVENT, reload);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(SLABS_UPDATED_EVENT, reload);
    };
  }, []);

  const stats = useMemo(
    () => computeIncentivesFromInvoices(invoices, slabConfig),
    [invoices, slabConfig]
  );

  return (
    <section className="hero-sapphire rounded-2xl px-4 py-3.5 sm:px-5 sm:py-4">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 dot-grid opacity-15" />
      <div className="relative flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        {/* Headline Total */}
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-white/15 border border-white/20 text-sky-200">
              <Award className="h-3.5 w-3.5" />
            </span>
            <span className="eyebrow text-sky-200">
              Estimated Incentive · {periodLabel}
            </span>
            {stats.boosterPct > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-400/20 border border-emerald-300/35 px-2 py-0.5 text-[10px] font-bold text-emerald-200">
                <Sparkles className="h-2.5 w-2.5" /> +{stats.boosterPct}% CS Booster
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
            <span className="text-2xl sm:text-[28px] font-extrabold tracking-[-0.03em] text-white num leading-tight">
              {formatINR(Math.round(stats.totalIncentive))}
            </span>
            <span className="text-[11px] text-white/75">
              Disb{" "}
              <strong className="text-white num">
                {formatINR(Math.round(stats.totalDisbIncentive))}
              </strong>
              {" + "}CS{" "}
              <strong className="text-white num">
                {formatINR(Math.round(stats.totalCrossSellIncentive))}
              </strong>
            </span>
          </div>
        </div>

        {/* Compact Frosted Metric Tiles */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 shrink-0">
          <div className="rounded-xl border border-white/15 bg-white/10 backdrop-blur-md px-2.5 py-1.5">
            <div className="flex items-center gap-1 text-[9.5px] font-bold uppercase tracking-wider text-sky-200">
              <Smartphone className="h-2.5 w-2.5" /> Mobile RPC
            </div>
            <div className="text-xs font-extrabold text-white num leading-tight mt-0.5">
              {formatINR(Math.round(stats.mobileRpc))}
            </div>
            <div className="text-[9.5px] text-white/75 font-medium num">
              {stats.activeMobPct}% · {stats.totalAddonRev} Revenue
            </div>
          </div>

          <div className="rounded-xl border border-white/15 bg-white/10 backdrop-blur-md px-2.5 py-1.5">
            <div className="flex items-center gap-1 text-[9.5px] font-bold uppercase tracking-wider text-cyan-200">
              <Tv className="h-2.5 w-2.5" /> CD RPC
            </div>
            <div className="text-xs font-extrabold text-white num leading-tight mt-0.5">
              {formatINR(Math.round(stats.cdRpc))}
            </div>
            <div className="text-[9.5px] text-white/75 font-medium num">
              {stats.activeCdPct}% · {stats.totalCdRev} Revenue
            </div>
          </div>

          <div className="rounded-xl border border-white/15 bg-white/10 backdrop-blur-md px-2.5 py-1.5">
            <div className="text-[9.5px] font-bold uppercase tracking-wider text-white/75">
              CS Penetration
            </div>
            <div className="text-xs font-extrabold text-white num leading-tight mt-0.5">
              {stats.totalCrossSellPct.toFixed(1)}%
            </div>
            <div className="text-[9.5px] text-white/75 font-medium num">
              {stats.crossSellCount} / {stats.totalDisbursed}
            </div>
          </div>

          <div className="rounded-xl border border-white/15 bg-white/10 backdrop-blur-md px-2.5 py-1.5">
            <div className="text-[9.5px] font-bold uppercase tracking-wider text-emerald-200">
              Disbursal Tier
            </div>
            <div className="text-xs font-extrabold text-white truncate leading-tight mt-0.5">
              {stats.disbMatch?.label || "—"}
            </div>
            <div className="text-[9.5px] text-emerald-200 font-semibold num">
              ₹{stats.disbMatch?.mobileAmt || 0}/m · ₹{stats.disbMatch?.cdAmt || 0}/cd
            </div>
          </div>
        </div>
      </div>

      {/* Compact Slab Progress Bar */}
      <div className="relative mt-2.5 pt-2.5 border-t border-white/15 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between text-[10.5px] font-medium mb-1">
            {stats.nextDisbSlab ? (
              <span className="text-white/80">
                <strong className="text-white num">{stats.disbRemaining}</strong> more bill
                {stats.disbRemaining === 1 ? "" : "s"} to unlock{" "}
                <strong className="text-sky-200">{stats.nextDisbSlab.label}</strong> (₹
                {stats.nextDisbSlab.mobileAmt}/mob)
              </span>
            ) : (
              <span className="text-emerald-200 font-bold">
                Top disbursal slab unlocked!
              </span>
            )}
            <span className="text-white/75 num ml-2 shrink-0">
              {stats.totalDisbursed} bills
            </span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-white/15 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-sky-300 via-cyan-200 to-emerald-300 transition-all duration-500"
              style={{ width: `${Math.max(stats.totalDisbursed > 0 ? 4 : 0, stats.disbProgress)}%` }}
            />
          </div>
        </div>

        <Link
          to="/incentive-calculator"
          className="inline-flex items-center gap-1 rounded-lg bg-white/15 hover:bg-white/25 border border-white/20 px-2.5 py-1 text-[11px] font-bold text-white transition-colors shrink-0"
        >
          Simulator <ArrowRight className="h-3 w-3" />
        </Link>
      </div>
    </section>
  );
}
