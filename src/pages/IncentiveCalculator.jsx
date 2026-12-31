// src/pages/IncentiveCalculator.jsx
// Executive Incentive Simulator synced live with AdminPanel slabs,
// contiguous gap-free matching, explicit CD breakdown, and glowing slab ladder.
import { useEffect, useMemo, useState } from "react";
import { Award, Smartphone, Tv, Sparkles, RotateCcw, CheckCircle2 } from "lucide-react";
import {
  SLABS_STORAGE_KEY,
  SLABS_UPDATED_EVENT,
  computeIncentiveMetrics,
  loadSlabConfig,
} from "@/lib/domain/incentives";
import { formatINR, formatINR2, toNumber } from "@/lib/domain/gst";
import { PageHeader, SectionCard } from "@/components/shared/PagePrimitives";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";

export default function IncentiveCalculator() {
  const [slabConfig, setSlabConfig] = useState(loadSlabConfig);

  const [mobileCases, setMobileCases] = useState("0");
  const [cdCases, setCdCases] = useState("0");

  const [mobMode, setMobMode] = useState("rpc"); // 'rev' | 'rpc'
  const [mobInput, setMobInput] = useState("0");

  const [cdMode, setCdMode] = useState("rpc"); // 'rev' | 'rpc'
  const [cdInput, setCdInput] = useState("0");

  const [csMode, setCsMode] = useState("pct"); // 'pct' | 'count'
  const [csInput, setCsInput] = useState("0");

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

  const mCases = Math.max(0, Math.round(toNumber(mobileCases, 0)));
  const cCases = Math.max(0, Math.round(toNumber(cdCases, 0)));
  const totalCases = mCases + cCases;

  const mobileAddonSum =
    mobMode === "rev" ? Math.max(0, toNumber(mobInput, 0)) : Math.max(0, toNumber(mobInput, 0)) * mCases;
  const cdAddonSum =
    cdMode === "rev" ? Math.max(0, toNumber(cdInput, 0)) : Math.max(0, toNumber(cdInput, 0)) * cCases;

  const switchMobMode = (next) => {
    if (next === mobMode) return;
    setMobInput(
      next === "rpc"
        ? mCases > 0 ? String(Math.round(mobileAddonSum / mCases)) : "0"
        : String(Math.round(mobileAddonSum))
    );
    setMobMode(next);
  };

  const switchCdMode = (next) => {
    if (next === cdMode) return;
    setCdInput(
      next === "rpc"
        ? cCases > 0 ? String(Math.round(cdAddonSum / cCases)) : "0"
        : String(Math.round(cdAddonSum))
    );
    setCdMode(next);
  };

  const switchCsMode = (next) => {
    if (next === csMode) return;
    setCsInput(
      next === "count"
        ? String(Math.round((toNumber(csInput, 0) / 100) * totalCases))
        : totalCases > 0 ? ((toNumber(csInput, 0) / totalCases) * 100).toFixed(1) : "0"
    );
    setCsMode(next);
  };

  const result = useMemo(
    () =>
      computeIncentiveMetrics(
        {
          mobileCases: mCases,
          cdCases: cCases,
          mobileAddonSum,
          cdAddonSum,
          crossSellCount: csMode === "count" ? Math.max(0, Math.round(toNumber(csInput, 0))) : 0,
          crossSellPctOverride: csMode === "pct" ? Math.min(500, Math.max(0, toNumber(csInput, 0))) : null,
        },
        slabConfig
      ),
    [mCases, cCases, mobileAddonSum, cdAddonSum, csMode, csInput, slabConfig]
  );

  const reset = () => {
    setMobileCases("0");
    setCdCases("0");
    setMobMode("rpc");
    setMobInput("0");
    setCdMode("rpc");
    setCdInput("0");
    setCsMode("pct");
    setCsInput("0");
  };

  const loadSample = () => {
    setMobileCases("80");
    setCdCases("12");
    setMobMode("rpc");
    setMobInput("1650");
    setCdMode("rpc");
    setCdInput("1500");
    setCsMode("pct");
    setCsInput("140");
  };

  return (
    <div className="space-y-3.5 animate-fade-up">
      <PageHeader
        eyebrow="Payout Forecasting"
        title="Incentive Simulator"
        actions={
          <>
            <Button variant="outline" size="sm" onClick={loadSample}>Sample Scenario</Button>
            <Button variant="outline" size="sm" onClick={reset}>
              <RotateCcw className="h-3.5 w-3.5" /> Clear
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-start">
        {/* Left: Simulator Inputs */}
        <div className="lg:col-span-5 space-y-3.5">
          <SectionCard title="1. Disbursed Cases">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="sim-mob-cases" className="flex items-center gap-1.5">
                  <Smartphone className="h-3.5 w-3.5 text-primary" /> Mobile Cases
                </Label>
                <Input
                  id="sim-mob-cases"
                  type="number"
                  min="0"
                  step="1"
                  value={mobileCases}
                  onChange={(e) => setMobileCases(e.target.value)}
                  className="font-mono"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="sim-cd-cases" className="flex items-center gap-1.5">
                  <Tv className="h-3.5 w-3.5 text-info" /> CD Cases
                </Label>
                <Input
                  id="sim-cd-cases"
                  type="number"
                  min="0"
                  step="1"
                  value={cdCases}
                  onChange={(e) => setCdCases(e.target.value)}
                  className="font-mono"
                />
              </div>
            </div>
            <div className="mt-3.5 rounded-xl border border-border/70 bg-muted/45 px-3.5 py-2.5 flex items-center justify-between text-xs">
              <span className="text-muted-foreground font-semibold">Total Cases · Active Tier</span>
              <span className="font-extrabold text-foreground num">
                {result.totalDisbursed} ({result.disbMatch?.label})
              </span>
            </div>
          </SectionCard>

          <SectionCard title="2. Add-on Revenue / RPC">
            <div className="space-y-4">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="sim-mob-addon">Mobile Add-ons ({mobMode === "rev" ? "Total ₹" : "Avg RPC ₹"})</Label>
                  <div className="inline-flex rounded-lg border border-border/75 bg-muted/55 p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => switchMobMode("rev")}
                      className={`rounded-md px-2.5 py-0.5 font-bold transition-all ${mobMode === "rev" ? "bg-card text-foreground shadow-soft" : "text-muted-foreground"}`}
                    >
                      Rev
                    </button>
                    <button
                      type="button"
                      onClick={() => switchMobMode("rpc")}
                      className={`rounded-md px-2.5 py-0.5 font-bold transition-all ${mobMode === "rpc" ? "bg-card text-foreground shadow-soft" : "text-muted-foreground"}`}
                    >
                      RPC
                    </button>
                  </div>
                </div>
                <Input
                  id="sim-mob-addon"
                  type="number"
                  min="0"
                  step="1"
                  value={mobInput}
                  onChange={(e) => setMobInput(e.target.value)}
                  className="font-mono"
                />
                <p className="text-[11px] text-muted-foreground num">
                  Mobile RPC: <strong className="text-foreground">{formatINR2(result.mobileRpc)}</strong> · Rev: {formatINR(Math.round(result.mobileAddonSum))}
                </p>
              </div>

              <div className="space-y-1.5 pt-3 border-t border-border/60">
                <div className="flex items-center justify-between">
                  <Label htmlFor="sim-cd-addon">CD Add-ons ({cdMode === "rev" ? "Total ₹" : "Avg RPC ₹"})</Label>
                  <div className="inline-flex rounded-lg border border-border/75 bg-muted/55 p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => switchCdMode("rev")}
                      className={`rounded-md px-2.5 py-0.5 font-bold transition-all ${cdMode === "rev" ? "bg-card text-foreground shadow-soft" : "text-muted-foreground"}`}
                    >
                      Rev
                    </button>
                    <button
                      type="button"
                      onClick={() => switchCdMode("rpc")}
                      className={`rounded-md px-2.5 py-0.5 font-bold transition-all ${cdMode === "rpc" ? "bg-card text-foreground shadow-soft" : "text-muted-foreground"}`}
                    >
                      RPC
                    </button>
                  </div>
                </div>
                <Input
                  id="sim-cd-addon"
                  type="number"
                  min="0"
                  step="1"
                  value={cdInput}
                  onChange={(e) => setCdInput(e.target.value)}
                  className="font-mono"
                />
                <p className="text-[11px] text-muted-foreground num">
                  CD RPC: <strong className="text-foreground">{formatINR2(result.cdRpc)}</strong> · Rev: {formatINR(Math.round(result.cdAddonSum))}
                </p>
              </div>
            </div>
          </SectionCard>

          <SectionCard title="3. Cross-Sell Penetration Booster">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="sim-cs-input">
                  Cross-Sell ({csMode === "pct" ? "Penetration %" : "Add-on Count"})
                </Label>
                <div className="inline-flex rounded-lg border border-border/75 bg-muted/55 p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => switchCsMode("pct")}
                    className={`rounded-md px-2.5 py-0.5 font-bold transition-all ${csMode === "pct" ? "bg-card text-foreground shadow-soft" : "text-muted-foreground"}`}
                  >
                    %
                  </button>
                  <button
                    type="button"
                    onClick={() => switchCsMode("count")}
                    className={`rounded-md px-2.5 py-0.5 font-bold transition-all ${csMode === "count" ? "bg-card text-foreground shadow-soft" : "text-muted-foreground"}`}
                  >
                    Count
                  </button>
                </div>
              </div>
              <Input
                id="sim-cs-input"
                type="number"
                min="0"
                max={csMode === "pct" ? "500" : undefined}
                step={csMode === "pct" ? "0.1" : "1"}
                value={csInput}
                onChange={(e) => setCsInput(e.target.value)}
                className="font-mono"
              />
              <p className="text-[11px] text-muted-foreground num">
                Effective: <strong className="text-foreground">{result.totalCrossSellPct.toFixed(2)}%</strong> · Booster:{" "}
                <strong className="text-success">+{result.boosterPct}%</strong>
              </p>
            </div>
          </SectionCard>
        </div>

        {/* Right: Hero Payout + Itemized Breakdown + Slab Ladder */}
        <div className="lg:col-span-7 space-y-3.5">
          <div className="hero-sapphire rounded-2xl p-4 sm:p-5">
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 dot-grid opacity-15" />
            <div className="relative">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 eyebrow text-sky-200">
                  <Award className="h-4 w-4" /> Projected Monthly Incentive
                </div>
                {result.isAbove85 && (
                  <span className="rounded-full bg-emerald-400/20 border border-emerald-300/35 px-2.5 py-0.5 text-[11px] font-bold text-emerald-200">
                    &gt;85 Cases Rate Active
                  </span>
                )}
              </div>
              <div className="mt-2.5 text-4xl sm:text-5xl font-extrabold num tracking-[-0.03em] text-white">
                {formatINR(Math.round(result.totalIncentive))}
              </div>
              <div className="mt-4 grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                <div className="rounded-2xl border border-white/15 bg-white/10 backdrop-blur-md px-3.5 py-2.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-sky-200">Mobile RPC</div>
                  <div className="font-extrabold font-mono text-white mt-0.5">
                    {formatINR(Math.round(result.mobileRpc))} ({result.activeMobPct}%)
                  </div>
                </div>
                <div className="rounded-2xl border border-white/15 bg-white/10 backdrop-blur-md px-3.5 py-2.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-cyan-200">CD RPC</div>
                  <div className="font-extrabold font-mono text-white mt-0.5">
                    {formatINR(Math.round(result.cdRpc))} ({result.activeCdPct}%)
                  </div>
                </div>
                <div className="rounded-2xl border border-white/15 bg-white/10 backdrop-blur-md px-3.5 py-2.5 col-span-2 sm:col-span-1">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-200">CS Booster</div>
                  <div className="font-extrabold font-mono text-white mt-0.5">
                    +{result.boosterPct}% ({result.totalCrossSellPct.toFixed(1)}%)
                  </div>
                </div>
              </div>
            </div>
          </div>

          <SectionCard
            title="Itemized Payout Breakdown"
            description="Every component sums strictly to your Projected Total."
          >
            <div className="divide-y divide-border/60 text-sm">
              <div className="py-3 flex items-center justify-between gap-2">
                <div>
                  <div className="font-semibold text-foreground">Mobile Disbursal Payout</div>
                  <div className="text-[11px] text-muted-foreground num">
                    {result.mobileCases} cases × ₹{result.disbMatch?.mobileAmt || 0} ({result.disbMatch?.label})
                  </div>
                </div>
                <span className="font-bold font-mono text-foreground">{formatINR2(result.mobileDisbIncentive)}</span>
              </div>

              <div className="py-3 flex items-center justify-between gap-2">
                <div>
                  <div className="font-semibold text-foreground">CD Disbursal Payout</div>
                  <div className="text-[11px] text-muted-foreground num">
                    {result.cdCases} cases × ₹{result.disbMatch?.cdAmt || 0} ({result.disbMatch?.label})
                  </div>
                </div>
                <span className="font-bold font-mono text-foreground">{formatINR2(result.cdDisbIncentive)}</span>
              </div>

              <div className="py-3 flex items-center justify-between gap-2">
                <div>
                  <div className="font-semibold text-foreground">Mobile Add-on Commission</div>
                  <div className="text-[11px] text-muted-foreground num">
                    {formatINR(Math.round(result.mobileAddonSum))} × {result.activeMobPct}% ({result.mobRpcMatch?.label})
                  </div>
                </div>
                <span className="font-bold font-mono text-foreground">{formatINR2(result.mobileCsBaseIncentive)}</span>
              </div>

              <div className="py-3 flex items-center justify-between gap-2">
                <div>
                  <div className="font-semibold text-foreground">CD Add-on Commission</div>
                  <div className="text-[11px] text-muted-foreground num">
                    {formatINR(Math.round(result.cdAddonSum))} × {result.activeCdPct}% ({result.cdRpcMatch?.label})
                  </div>
                </div>
                <span className="font-bold font-mono text-foreground">{formatINR2(result.cdCsBaseIncentive)}</span>
              </div>

              <div className="py-3 flex items-center justify-between gap-2">
                <div>
                  <div className="font-semibold text-success flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5" /> CS Penetration Booster
                  </div>
                  <div className="text-[11px] text-muted-foreground num">
                    {formatINR2(result.baseCsIncentive)} base × {result.boosterPct}% ({result.addlCsMatch?.label})
                  </div>
                </div>
                <span className="font-bold font-mono text-success">{formatINR2(result.addlCsBoosterIncentive)}</span>
              </div>

              <div className="pt-3.5 flex items-center justify-between text-base font-extrabold">
                <span>Total Incentive Payout</span>
                <span className="font-mono text-gradient-brand text-xl">
                  {formatINR2(result.totalIncentive)}
                </span>
              </div>
            </div>
          </SectionCard>

          <SectionCard title="Active Disbursal Slab Ladder" description="Your live matching tier is highlighted.">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {slabConfig.disbSlabs.map((slab, i) => {
                const active = i === result.disbMatch?.index;
                return (
                  <div
                    key={slab.label}
                    className={`rounded-xl border p-3 text-xs transition-all ${
                      active
                        ? "border-primary bg-primary/10 shadow-glow"
                        : "border-border/75 bg-muted/35 text-muted-foreground"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className={`font-bold ${active ? "text-primary" : "text-foreground"}`}>
                        {slab.label}
                      </span>
                      {active && <CheckCircle2 className="h-3.5 w-3.5 text-primary shrink-0" />}
                    </div>
                    <div className="mt-1 font-mono text-[11px]">
                      Mob ₹{slab.mobileAmt} · CD ₹{slab.cdAmt}
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="mt-3.5 flex flex-wrap gap-2">
              {slabConfig.addlCsSlabs.map((s, i) => (
                <Badge
                  key={s.label}
                  variant={i === result.addlCsMatch?.index ? "success" : "secondary"}
                  className="font-mono"
                >
                  {s.label}: +{s.boosterPct}%
                </Badge>
              ))}
            </div>
          </SectionCard>
        </div>
      </div>
    </div>
  );
}