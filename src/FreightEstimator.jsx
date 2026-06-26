import React, { useState, useMemo } from "react";
import {
  Package,
  Truck,
  AlertTriangle,
  Scale,
  Ruler,
  DollarSign,
  Settings2,
  ChevronDown,
  ChevronUp,
  ArrowDownToLine,
  CheckCircle2,
} from "lucide-react";

/* ============================================================================
   FREIGHT ESTIMATOR — MEL Supply
   Kills the gap between actual weight and BILLABLE weight (parcel DIM weight /
   LTL freight class) before an item is ever listed. All numbers below are
   EDITABLE DEFAULTS — tune them to your real carrier deals in the RATE
   ASSUMPTIONS panel. Outputs are ESTIMATES, never binding quotes.

   --------------------------------------------------------------------------
   PHASE 2 (NOT BUILT — upgrade path):
   Swap the deterministic rate tables for live, real-time rates via an
   aggregator (EasyPost or Shippo). Route every call through a serverless
   proxy (e.g. a Vercel /api route) that holds the carrier API key SERVER-SIDE
   so it never ships to the client. Keep this client-side estimator as the
   instant-fallback / pre-quote sanity check.
   ========================================================================== */

/* ----------------------------- EDITABLE DEFAULTS -------------------------- */

// Parcel: dimensional divisor (139 and 166 are the common carrier values).
const DEFAULT_DIM_DIVISOR = 139;

// Parcel: estimated blended $/lb by destination zone. EDITABLE ESTIMATES.
const DEFAULT_PARCEL_ZONE_RATES = {
  2: 0.85,
  3: 0.95,
  4: 1.1,
  5: 1.3,
  6: 1.55,
  7: 1.8,
  8: 2.1,
};

// LTL: estimated rate per hundredweight (CWT = per 100 lbs) by freight class.
// Higher class = lower density = higher rate. EDITABLE ESTIMATES.
const DEFAULT_CLASS_RATES = {
  50: 18,
  55: 20,
  60: 22,
  65: 25,
  70: 28,
  77.5: 32,
  85: 36,
  92.5: 40,
  100: 45,
  110: 52,
  125: 60,
  150: 72,
  175: 88,
  200: 105,
  250: 130,
  300: 165,
  400: 220,
  500: 290,
};

// LTL: lane/zone multiplier applied on top of the class CWT rate.
const DEFAULT_LTL_ZONE_FACTORS = {
  2: 1.0,
  3: 1.15,
  4: 1.3,
  5: 1.5,
  6: 1.7,
  7: 1.95,
  8: 2.2,
};

// LTL: absolute minimum charge floor (carriers won't ship a pallet for $12).
const DEFAULT_LTL_MIN_CHARGE = 95;

// LTL: accessorial flat add-ons. EDITABLE.
const DEFAULT_ACCESSORIALS = {
  liftgate: 45,
  residential: 40,
  inside: 65,
  limitedAccess: 55,
};

// Margin: flag RED when freight consumes more than this % of gross margin.
const DEFAULT_MARGIN_THRESHOLD = 30;

/* ------------------------------- FREIGHT MATH ----------------------------- */

// NMFC standard density (pounds per cubic foot) -> freight class.
// Implemented exactly per the standard breakpoint table.
function densityToClass(density) {
  if (!isFinite(density) || density <= 0) return null;
  if (density >= 50) return 50;
  if (density >= 35) return 55;
  if (density >= 30) return 60;
  if (density >= 22.5) return 65;
  if (density >= 15) return 70;
  if (density >= 13.5) return 77.5;
  if (density >= 12) return 85;
  if (density >= 10.5) return 92.5;
  if (density >= 9) return 100;
  if (density >= 8) return 110;
  if (density >= 7) return 125;
  if (density >= 6) return 150;
  if (density >= 5) return 175;
  if (density >= 4) return 200;
  if (density >= 3) return 250;
  if (density >= 2) return 300;
  if (density >= 1) return 400;
  return 500;
}

const num = (v) => {
  const n = parseFloat(v);
  return isFinite(n) && n > 0 ? n : 0;
};

const money = (v) =>
  isFinite(v)
    ? v.toLocaleString("en-US", {
        style: "currency",
        currency: "USD",
        maximumFractionDigits: 2,
      })
    : "—";

/* --------------------------------- UI BITS -------------------------------- */

function Field({ label, value, onChange, suffix, placeholder }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[11px] font-bold uppercase tracking-widest text-zinc-500">
        {label}
      </span>
      <div className="flex items-stretch overflow-hidden rounded-sm border border-zinc-700 bg-zinc-950 focus-within:border-amber-400">
        <input
          type="number"
          inputMode="decimal"
          value={value}
          placeholder={placeholder || "0"}
          onChange={(e) => onChange(e.target.value)}
          className="w-full bg-transparent px-3 py-3 font-mono text-lg text-zinc-100 outline-none placeholder:text-zinc-700"
        />
        {suffix && (
          <span className="flex items-center bg-zinc-800 px-3 font-mono text-xs font-bold uppercase text-zinc-400">
            {suffix}
          </span>
        )}
      </div>
    </label>
  );
}

function RateInput({ label, value, onChange, prefix }) {
  return (
    <label className="flex items-center justify-between gap-3 py-1.5">
      <span className="font-mono text-xs text-zinc-400">{label}</span>
      <div className="flex items-center overflow-hidden rounded-sm border border-zinc-700 bg-zinc-950">
        {prefix && (
          <span className="pl-2 font-mono text-xs text-zinc-500">{prefix}</span>
        )}
        <input
          type="number"
          inputMode="decimal"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="w-20 bg-transparent px-2 py-1.5 text-right font-mono text-sm text-amber-300 outline-none"
        />
      </div>
    </label>
  );
}

/* ================================ MAIN APP ================================= */

export default function FreightEstimator() {
  const [mode, setMode] = useState("parcel"); // "parcel" | "ltl"

  // shared dimensional inputs
  const [length, setLength] = useState("");
  const [width, setWidth] = useState("");
  const [height, setHeight] = useState("");
  const [weight, setWeight] = useState("");
  const [originZip, setOriginZip] = useState("");
  const [destZip, setDestZip] = useState("");
  const [zone, setZone] = useState(4);

  // margin inputs
  const [salePrice, setSalePrice] = useState("");
  const [itemCost, setItemCost] = useState("");

  // editable rate config (seeded from defaults)
  const [dimDivisor, setDimDivisor] = useState(DEFAULT_DIM_DIVISOR);
  const [parcelRates, setParcelRates] = useState(DEFAULT_PARCEL_ZONE_RATES);
  const [classRates, setClassRates] = useState(DEFAULT_CLASS_RATES);
  const [ltlZoneFactors, setLtlZoneFactors] = useState(DEFAULT_LTL_ZONE_FACTORS);
  const [ltlMinCharge, setLtlMinCharge] = useState(DEFAULT_LTL_MIN_CHARGE);
  const [accFees, setAccFees] = useState(DEFAULT_ACCESSORIALS);
  const [marginThreshold, setMarginThreshold] = useState(
    DEFAULT_MARGIN_THRESHOLD
  );

  // active accessorials (LTL)
  const [acc, setAcc] = useState({
    liftgate: false,
    residential: false,
    inside: false,
    limitedAccess: false,
  });

  const [showRates, setShowRates] = useState(false);

  const L = num(length);
  const W = num(width);
  const H = num(height);
  const actual = num(weight);
  const hasDims = L > 0 && W > 0 && H > 0;
  const hasInput = hasDims && actual > 0;

  /* ----------------------------- PARCEL CALC ----------------------------- */
  const parcel = useMemo(() => {
    if (!hasInput) return null;
    const divisor = num(dimDivisor) || DEFAULT_DIM_DIVISOR;
    const dimWeight = Math.ceil((L * W * H) / divisor);
    const billable = Math.ceil(Math.max(actual, dimWeight));
    const billedBy = dimWeight > actual ? "dim" : "actual";
    const ratePerLb = num(parcelRates[zone]);
    const cost = billable * ratePerLb;
    return { dimWeight, billable, billedBy, ratePerLb, cost };
  }, [hasInput, L, W, H, actual, dimDivisor, parcelRates, zone]);

  /* ------------------------------ LTL CALC ------------------------------- */
  const ltl = useMemo(() => {
    if (!hasInput) return null;
    const cubicFt = (L * W * H) / 1728;
    const density = actual / cubicFt;
    const fclass = densityToClass(density);
    const cwtRate = num(classRates[fclass]);
    const zoneFactor = num(ltlZoneFactors[zone]) || 1;
    const lineHaul = (actual / 100) * cwtRate * zoneFactor;
    const accTotal =
      (acc.liftgate ? num(accFees.liftgate) : 0) +
      (acc.residential ? num(accFees.residential) : 0) +
      (acc.inside ? num(accFees.inside) : 0) +
      (acc.limitedAccess ? num(accFees.limitedAccess) : 0);
    const floored = Math.max(lineHaul, num(ltlMinCharge));
    const cost = floored + accTotal;
    return {
      cubicFt,
      density,
      fclass,
      cwtRate,
      zoneFactor,
      lineHaul,
      accTotal,
      hitMin: lineHaul < num(ltlMinCharge),
      cost,
    };
  }, [
    hasInput,
    L,
    W,
    H,
    actual,
    classRates,
    ltlZoneFactors,
    zone,
    acc,
    accFees,
    ltlMinCharge,
  ]);

  const freightCost = mode === "parcel" ? parcel?.cost : ltl?.cost;

  /* ----------------------------- MARGIN CALC ----------------------------- */
  const margin = useMemo(() => {
    const sale = num(salePrice);
    const cost = num(itemCost);
    if (sale <= 0 || freightCost == null) return null;
    const gross = sale - cost; // margin before freight
    const afterFreight = gross - freightCost;
    const pctOfMargin = gross > 0 ? (freightCost / gross) * 100 : Infinity;
    const danger = pctOfMargin > num(marginThreshold);
    // Recommended freight charge to pass through to listing (rounded up + buffer).
    const recommended = Math.ceil(freightCost);
    return { sale, gross, afterFreight, pctOfMargin, danger, recommended };
  }, [salePrice, itemCost, freightCost, marginThreshold]);

  const setParcelRate = (z, v) =>
    setParcelRates((p) => ({ ...p, [z]: v }));
  const setClassRate = (c, v) => setClassRates((p) => ({ ...p, [c]: v }));
  const setZoneFactor = (z, v) =>
    setLtlZoneFactors((p) => ({ ...p, [z]: v }));
  const setAccFee = (k, v) => setAccFees((p) => ({ ...p, [k]: v }));

  return (
    <div className="min-h-screen bg-zinc-950 px-4 py-6 font-sans text-zinc-200 sm:px-6">
      <div className="mx-auto max-w-5xl">
        {/* ------------------------------- HEADER ------------------------------ */}
        <header className="mb-5 flex items-end justify-between border-b-2 border-amber-400 pb-3">
          <div>
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center bg-amber-400 text-zinc-950">
                <Truck size={20} strokeWidth={2.5} />
              </div>
              <h1 className="font-mono text-2xl font-black uppercase tracking-tight text-zinc-100 sm:text-3xl">
                Freight Estimator
              </h1>
            </div>
            <p className="mt-1 font-mono text-[11px] uppercase tracking-widest text-zinc-500">
              MEL Supply · Billable-weight engine · Estimates, not quotes
            </p>
          </div>
        </header>

        {/* ----------------------------- MODE TOGGLE --------------------------- */}
        <div className="mb-5 grid grid-cols-2 gap-2">
          <button
            onClick={() => setMode("parcel")}
            className={`flex items-center justify-center gap-2 rounded-sm border-2 py-3 font-mono text-sm font-black uppercase tracking-wider transition ${
              mode === "parcel"
                ? "border-amber-400 bg-amber-400 text-zinc-950"
                : "border-zinc-700 bg-zinc-900 text-zinc-400 hover:border-zinc-500"
            }`}
          >
            <Package size={18} strokeWidth={2.5} /> Parcel
          </button>
          <button
            onClick={() => setMode("ltl")}
            className={`flex items-center justify-center gap-2 rounded-sm border-2 py-3 font-mono text-sm font-black uppercase tracking-wider transition ${
              mode === "ltl"
                ? "border-amber-400 bg-amber-400 text-zinc-950"
                : "border-zinc-700 bg-zinc-900 text-zinc-400 hover:border-zinc-500"
            }`}
          >
            <Truck size={18} strokeWidth={2.5} /> LTL Freight
          </button>
        </div>

        <div className="grid gap-5 lg:grid-cols-2">
          {/* ============================= INPUTS ============================= */}
          <div className="space-y-5">
            {/* dimensions */}
            <section className="rounded-sm border border-zinc-800 bg-zinc-900 p-4">
              <h2 className="mb-3 flex items-center gap-2 font-mono text-xs font-bold uppercase tracking-widest text-amber-400">
                <Ruler size={14} /> Dimensions &amp; Weight
              </h2>
              <div className="grid grid-cols-3 gap-2">
                <Field label="Length" value={length} onChange={setLength} suffix="in" />
                <Field label="Width" value={width} onChange={setWidth} suffix="in" />
                <Field label="Height" value={height} onChange={setHeight} suffix="in" />
              </div>
              <div className="mt-2">
                <Field label="Actual Weight" value={weight} onChange={setWeight} suffix="lb" />
              </div>
            </section>

            {/* routing */}
            <section className="rounded-sm border border-zinc-800 bg-zinc-900 p-4">
              <h2 className="mb-3 flex items-center gap-2 font-mono text-xs font-bold uppercase tracking-widest text-amber-400">
                <ArrowDownToLine size={14} /> Routing
              </h2>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Origin ZIP" value={originZip} onChange={setOriginZip} placeholder="opt." />
                <Field label="Dest ZIP" value={destZip} onChange={setDestZip} placeholder="opt." />
              </div>
              <label className="mt-3 block">
                <span className="mb-1 block text-[11px] font-bold uppercase tracking-widest text-zinc-500">
                  {mode === "parcel" ? "Destination Zone" : "Lane Zone"}
                </span>
                <select
                  value={zone}
                  onChange={(e) => setZone(parseInt(e.target.value, 10))}
                  className="w-full rounded-sm border border-zinc-700 bg-zinc-950 px-3 py-3 font-mono text-base text-zinc-100 outline-none focus:border-amber-400"
                >
                  {[2, 3, 4, 5, 6, 7, 8].map((z) => (
                    <option key={z} value={z}>
                      Zone {z}
                    </option>
                  ))}
                </select>
                <span className="mt-1 block font-mono text-[10px] text-zinc-600">
                  ZIPs are reference only — set zone from your carrier chart.
                </span>
              </label>
            </section>

            {/* LTL accessorials */}
            {mode === "ltl" && (
              <section className="rounded-sm border border-zinc-800 bg-zinc-900 p-4">
                <h2 className="mb-3 font-mono text-xs font-bold uppercase tracking-widest text-amber-400">
                  Accessorials
                </h2>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    ["liftgate", "Liftgate"],
                    ["residential", "Residential"],
                    ["inside", "Inside Delivery"],
                    ["limitedAccess", "Limited Access"],
                  ].map(([k, label]) => (
                    <button
                      key={k}
                      onClick={() => setAcc((a) => ({ ...a, [k]: !a[k] }))}
                      className={`flex items-center justify-between rounded-sm border px-3 py-2.5 text-left font-mono text-xs font-bold uppercase transition ${
                        acc[k]
                          ? "border-amber-400 bg-amber-400/10 text-amber-300"
                          : "border-zinc-700 bg-zinc-950 text-zinc-500"
                      }`}
                    >
                      <span>{label}</span>
                      <span>{money(num(accFees[k]))}</span>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {/* margin */}
            <section className="rounded-sm border border-zinc-800 bg-zinc-900 p-4">
              <h2 className="mb-3 flex items-center gap-2 font-mono text-xs font-bold uppercase tracking-widest text-amber-400">
                <DollarSign size={14} /> Margin Protection
                <span className="ml-auto font-mono text-[10px] normal-case text-zinc-600">
                  optional
                </span>
              </h2>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Sale Price" value={salePrice} onChange={setSalePrice} suffix="$" />
                <Field label="Item Cost" value={itemCost} onChange={setItemCost} suffix="$" />
              </div>
            </section>
          </div>

          {/* ============================= OUTPUTS ============================ */}
          <div className="space-y-5">
            {/* primary readout */}
            <section className="rounded-sm border-2 border-zinc-700 bg-zinc-900">
              {!hasInput ? (
                <div className="flex h-48 flex-col items-center justify-center px-4 text-center">
                  <Scale className="mb-3 text-zinc-700" size={32} />
                  <p className="font-mono text-sm uppercase tracking-widest text-zinc-600">
                    Enter dimensions + weight
                  </p>
                </div>
              ) : mode === "parcel" ? (
                <ParcelReadout parcel={parcel} actual={actual} zone={zone} />
              ) : (
                <LtlReadout ltl={ltl} actual={actual} zone={zone} />
              )}
            </section>

            {/* cost */}
            {hasInput && (
              <section className="rounded-sm border-2 border-amber-400 bg-amber-400 px-4 py-5 text-zinc-950">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-black uppercase tracking-widest">
                    Est. Freight Cost
                  </span>
                  <span className="font-mono text-[10px] font-bold uppercase">
                    Estimate
                  </span>
                </div>
                <div className="mt-1 font-mono text-5xl font-black tabular-nums sm:text-6xl">
                  {money(freightCost)}
                </div>
                {mode === "ltl" && ltl && (
                  <div className="mt-2 font-mono text-[11px] font-bold uppercase tracking-wide">
                    Line haul {money(ltl.lineHaul)}
                    {ltl.hitMin && " · min charge applied"}
                    {ltl.accTotal > 0 && ` · +${money(ltl.accTotal)} access.`}
                  </div>
                )}
              </section>
            )}

            {/* margin output */}
            {margin && (
              <section
                className={`rounded-sm border-2 p-4 ${
                  margin.danger
                    ? "border-red-500 bg-red-950/40"
                    : "border-emerald-600 bg-emerald-950/30"
                }`}
              >
                <h2 className="mb-3 flex items-center gap-2 font-mono text-xs font-bold uppercase tracking-widest">
                  {margin.danger ? (
                    <span className="flex items-center gap-2 text-red-400">
                      <AlertTriangle size={14} /> Margin At Risk
                    </span>
                  ) : (
                    <span className="flex items-center gap-2 text-emerald-400">
                      <CheckCircle2 size={14} /> Margin Healthy
                    </span>
                  )}
                </h2>
                <div className="grid grid-cols-3 gap-2 text-center">
                  <Stat label="Margin" value={money(margin.gross)} />
                  <Stat
                    label="After Freight"
                    value={money(margin.afterFreight)}
                    danger={margin.afterFreight < 0}
                  />
                  <Stat
                    label="Freight % of Margin"
                    value={
                      isFinite(margin.pctOfMargin)
                        ? `${margin.pctOfMargin.toFixed(0)}%`
                        : "—"
                    }
                    danger={margin.danger}
                  />
                </div>
                {margin.danger && (
                  <div className="mt-3 rounded-sm border border-red-500/50 bg-red-500/10 p-3">
                    <p className="font-mono text-xs font-bold uppercase tracking-wide text-red-300">
                      Add freight to listing to stay whole:
                    </p>
                    <p className="mt-1 font-mono text-3xl font-black text-red-300">
                      {money(margin.recommended)}
                    </p>
                  </div>
                )}
              </section>
            )}
          </div>
        </div>

        {/* ========================= RATE ASSUMPTIONS ======================== */}
        <section className="mt-6 rounded-sm border border-zinc-800 bg-zinc-900">
          <button
            onClick={() => setShowRates((s) => !s)}
            className="flex w-full items-center justify-between px-4 py-3 font-mono text-xs font-bold uppercase tracking-widest text-zinc-400"
          >
            <span className="flex items-center gap-2">
              <Settings2 size={14} /> Rate Assumptions — editable
            </span>
            {showRates ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </button>

          {showRates && (
            <div className="grid gap-6 border-t border-zinc-800 p-4 md:grid-cols-2">
              {/* parcel config */}
              <div>
                <h3 className="mb-2 font-mono text-xs font-bold uppercase tracking-widest text-amber-400">
                  Parcel
                </h3>
                <RateInput
                  label="DIM Divisor (139 / 166)"
                  value={dimDivisor}
                  onChange={setDimDivisor}
                />
                <div className="mt-2 border-t border-zinc-800 pt-2">
                  <p className="mb-1 font-mono text-[10px] uppercase text-zinc-600">
                    Zone $/lb
                  </p>
                  {[2, 3, 4, 5, 6, 7, 8].map((z) => (
                    <RateInput
                      key={z}
                      label={`Zone ${z}`}
                      prefix="$"
                      value={parcelRates[z]}
                      onChange={(v) => setParcelRate(z, v)}
                    />
                  ))}
                </div>
              </div>

              {/* ltl config */}
              <div>
                <h3 className="mb-2 font-mono text-xs font-bold uppercase tracking-widest text-amber-400">
                  LTL Freight
                </h3>
                <RateInput
                  label="Min Charge"
                  prefix="$"
                  value={ltlMinCharge}
                  onChange={setLtlMinCharge}
                />
                <RateInput
                  label="Margin Alert Threshold %"
                  value={marginThreshold}
                  onChange={setMarginThreshold}
                />
                <div className="mt-2 border-t border-zinc-800 pt-2">
                  <p className="mb-1 font-mono text-[10px] uppercase text-zinc-600">
                    Accessorials $
                  </p>
                  <RateInput label="Liftgate" prefix="$" value={accFees.liftgate} onChange={(v) => setAccFee("liftgate", v)} />
                  <RateInput label="Residential" prefix="$" value={accFees.residential} onChange={(v) => setAccFee("residential", v)} />
                  <RateInput label="Inside Delivery" prefix="$" value={accFees.inside} onChange={(v) => setAccFee("inside", v)} />
                  <RateInput label="Limited Access" prefix="$" value={accFees.limitedAccess} onChange={(v) => setAccFee("limitedAccess", v)} />
                </div>
                <div className="mt-2 border-t border-zinc-800 pt-2">
                  <p className="mb-1 font-mono text-[10px] uppercase text-zinc-600">
                    Zone lane factor
                  </p>
                  {[2, 3, 4, 5, 6, 7, 8].map((z) => (
                    <RateInput
                      key={z}
                      label={`Zone ${z}`}
                      value={ltlZoneFactors[z]}
                      onChange={(v) => setZoneFactor(z, v)}
                    />
                  ))}
                </div>
              </div>

              {/* class rate table */}
              <div className="md:col-span-2">
                <h3 className="mb-2 font-mono text-xs font-bold uppercase tracking-widest text-amber-400">
                  LTL Class Rate ($/CWT)
                </h3>
                <div className="grid grid-cols-2 gap-x-6 sm:grid-cols-3">
                  {Object.keys(classRates).map((c) => (
                    <RateInput
                      key={c}
                      label={`Class ${c}`}
                      prefix="$"
                      value={classRates[c]}
                      onChange={(v) => setClassRate(c, v)}
                    />
                  ))}
                </div>
              </div>
            </div>
          )}
        </section>

        <p className="mt-4 text-center font-mono text-[10px] uppercase tracking-widest text-zinc-700">
          All figures are estimates for listing decisions — not binding carrier quotes.
        </p>
      </div>
    </div>
  );
}

/* ------------------------------ READOUT BLOCKS ---------------------------- */

function Stat({ label, value, danger }) {
  return (
    <div>
      <div
        className={`font-mono text-lg font-black tabular-nums ${
          danger ? "text-red-400" : "text-zinc-100"
        }`}
      >
        {value}
      </div>
      <div className="font-mono text-[9px] uppercase tracking-widest text-zinc-500">
        {label}
      </div>
    </div>
  );
}

function ParcelReadout({ parcel, actual }) {
  if (!parcel) return null;
  const dimBilled = parcel.billedBy === "dim";
  return (
    <div className="p-4">
      <div className="grid grid-cols-2 gap-2">
        <WeightCard
          label="Actual Weight"
          value={`${actual.toFixed(1)} lb`}
          active={!dimBilled}
        />
        <WeightCard
          label="Dimensional Weight"
          value={`${parcel.dimWeight} lb`}
          active={dimBilled}
        />
      </div>

      {dimBilled && (
        <div className="mt-3 flex items-center gap-2 rounded-sm border border-amber-400/50 bg-amber-400/10 px-3 py-2">
          <AlertTriangle size={16} className="text-amber-400" />
          <span className="font-mono text-[11px] font-bold uppercase tracking-wide text-amber-300">
            DIM &gt; actual — carrier bills the bigger number. Margin leak caught.
          </span>
        </div>
      )}

      <div className="mt-3 border-t border-zinc-800 pt-3">
        <div className="font-mono text-[10px] uppercase tracking-widest text-zinc-500">
          Billable Weight
        </div>
        <div className="font-mono text-5xl font-black tabular-nums text-amber-400">
          {parcel.billable}
          <span className="ml-1 text-2xl text-zinc-500">lb</span>
        </div>
        <div className="mt-1 font-mono text-[11px] text-zinc-500">
          @ {money(parcel.ratePerLb)}/lb
        </div>
      </div>
    </div>
  );
}

function WeightCard({ label, value, active }) {
  return (
    <div
      className={`rounded-sm border p-3 ${
        active
          ? "border-amber-400 bg-amber-400/10"
          : "border-zinc-800 bg-zinc-950"
      }`}
    >
      <div className="font-mono text-[10px] uppercase tracking-widest text-zinc-500">
        {label}
        {active && <span className="ml-1 text-amber-400">◄ billed</span>}
      </div>
      <div
        className={`font-mono text-2xl font-black tabular-nums ${
          active ? "text-amber-300" : "text-zinc-400"
        }`}
      >
        {value}
      </div>
    </div>
  );
}

function LtlReadout({ ltl }) {
  if (!ltl) return null;
  return (
    <div className="p-4">
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-sm border border-zinc-800 bg-zinc-950 p-3">
          <div className="font-mono text-[10px] uppercase tracking-widest text-zinc-500">
            Cubic Feet
          </div>
          <div className="font-mono text-2xl font-black tabular-nums text-zinc-200">
            {ltl.cubicFt.toFixed(2)}
          </div>
        </div>
        <div className="rounded-sm border border-zinc-800 bg-zinc-950 p-3">
          <div className="font-mono text-[10px] uppercase tracking-widest text-zinc-500">
            Density (pcf)
          </div>
          <div className="font-mono text-2xl font-black tabular-nums text-zinc-200">
            {ltl.density.toFixed(2)}
          </div>
        </div>
      </div>

      <div className="mt-3 border-t border-zinc-800 pt-3">
        <div className="font-mono text-[10px] uppercase tracking-widest text-zinc-500">
          Freight Class
        </div>
        <div className="font-mono text-6xl font-black tabular-nums text-amber-400">
          {ltl.fclass}
        </div>
        <div className="mt-1 font-mono text-[11px] text-zinc-500">
          {money(ltl.cwtRate)}/CWT × {ltl.zoneFactor.toFixed(2)} lane factor
        </div>
      </div>
    </div>
  );
}
