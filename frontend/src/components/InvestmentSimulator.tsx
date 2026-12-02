import React, { useState, useEffect } from "react";
import {
  Calculator,
  TrendingUp,
  TrendingDown,
  CheckCircle2,
  AlertCircle,
  Info,
} from "lucide-react";
import { fmtDate, fmtPct, fmtPrice } from "../lib/fmt";
import type { ForecastRunDetail } from "../types";

interface InvestmentSimulatorProps {
  run: ForecastRunDetail;
}

interface ScenarioOutcome {
  endValue: number;
  pnl: number;
  pct: number;
  targetPrice: number;
}

export const InvestmentSimulator: React.FC<InvestmentSimulatorProps> = ({ run }) => {
  const upperTicker = (run?.ticker || "").toUpperCase();
  const isINR = upperTicker.endsWith(".NS") || upperTicker.endsWith(".BO");
  const currencySymbol = isINR ? "₹" : "$";
  const presets = isINR ? [5000, 10000, 25000, 50000, 100000] : [500, 1000, 5000, 10000, 25000];
  const pointsList = Array.isArray(run?.points) ? run.points : [];

  const [amount, setAmount] = useState<string>(isINR ? "10000" : "1000");
  const defaultStep = pointsList[pointsList.length - 1]?.step_ahead ?? 1;
  const [selectedStep, setSelectedStep] = useState<number>(defaultStep);

  useEffect(() => {
    setAmount(isINR ? "10000" : "1000");
  }, [isINR]);

  useEffect(() => {
    const endStep = pointsList[pointsList.length - 1]?.step_ahead ?? 1;
    setSelectedStep(endStep);
  }, [run?.id, pointsList.length]);

  if (
    !run ||
    pointsList.length === 0 ||
    !run.anchor_close_price ||
    run.anchor_close_price <= 0
  ) {
    return null;
  }

  const pt =
    pointsList.find((p) => p.step_ahead === selectedStep) ||
    pointsList[pointsList.length - 1];

  const safeAmount = Math.max(0, Number(amount) || 0);
  const shares = safeAmount / run.anchor_close_price;

  const calcScenario = (targetPrice: number): ScenarioOutcome => {
    const endValue = shares * targetPrice;
    const pnl = endValue - safeAmount;
    const pct = ((targetPrice - run.anchor_close_price) / run.anchor_close_price) * 100;
    return { endValue, pnl, pct, targetPrice };
  };

  const formatSignedMoney = (val: number): string => {
    if (!isFinite(val)) return "—";
    const sign = val > 0 ? "+" : val < 0 ? "-" : "";
    return `${sign}${currencySymbol}${Math.abs(val).toLocaleString(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  };

  const formatPresetChip = (val: number): string => {
    if (isINR && val >= 1000) return `${currencySymbol}${val / 1000}K`;
    if (!isINR && val >= 1000) return `${currencySymbol}${val / 1000}K`;
    return `${currencySymbol}${val}`;
  };

  const downside = calcScenario(pt.lower_80);
  const expected = calcScenario(pt.predicted_close);
  const upside = calcScenario(pt.upper_80);

  const riskReward =
    downside.pnl < 0 && upside.pnl > 0 ? upside.pnl / Math.abs(downside.pnl) : null;

  const actual =
    pt.actual_close !== null && pt.actual_close !== undefined
      ? calcScenario(pt.actual_close)
      : null;

  const hasTail95 =
    pt.lower_95 !== null &&
    pt.lower_95 !== undefined &&
    pt.upper_95 !== null &&
    pt.upper_95 !== undefined;
  const tailLow95 = hasTail95 ? calcScenario(pt.lower_95) : null;
  const tailHigh95 = hasTail95 ? calcScenario(pt.upper_95) : null;

  return (
    <div className="bg-beige-50 rounded-3xl border border-beige-300 p-5 sm:p-6 shadow-tactile-card mt-6">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4 pb-3 border-b border-beige-200">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Calculator className="w-4 h-4 text-terracotta-600 shrink-0" />
            <h3 className="text-sm font-bold text-ink-primary font-sans tracking-tight">
              Investment Scenario Simulator
            </h3>
            <span className="text-[11px] font-mono font-semibold px-2.5 py-0.5 rounded-full bg-beige-200 text-ink-secondary border border-beige-300">
              {shares.toFixed(2)} shares @ {fmtPrice(run.anchor_close_price, run.ticker)}
            </span>
          </div>
          <p className="text-xs text-ink-muted mt-0.5">
            Projected dollar/rupee return range from anchor close ({fmtDate(run.anchor_date)}) to{" "}
            {fmtDate(pt.target_trading_date)}.
          </p>
        </div>

        {run.points.length > 1 && (
          <div className="flex items-center gap-2">
            <label
              htmlFor="sim-horizon-select"
              className="text-[11px] font-mono text-ink-muted uppercase tracking-wider"
            >
              Target Day:
            </label>
            <select
              id="sim-horizon-select"
              value={pt.step_ahead}
              onChange={(e) => setSelectedStep(Number(e.target.value))}
              className="px-3 py-1.5 rounded-xl border border-beige-300 bg-beige-100 text-ink-primary text-xs font-mono font-semibold focus:outline-none focus:ring-2 focus:ring-terracotta-400 cursor-pointer shadow-2xs"
            >
              {run.points.map((p) => (
                <option key={p.step_ahead} value={p.step_ahead}>
                  Day {p.step_ahead} ({fmtDate(p.target_trading_date)})
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Controls Row */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex items-center">
            <span className="absolute left-3 text-xs font-mono font-bold text-ink-muted pointer-events-none">
              {currencySymbol}
            </span>
            <input
              type="number"
              min="0"
              step={isINR ? "500" : "100"}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              aria-label="Hypothetical investment amount"
              className="w-36 sm:w-40 pl-7 pr-3 py-2 rounded-xl bg-white border border-beige-300 text-xs font-mono font-bold text-ink-primary shadow-tactile-well focus:outline-none focus:ring-2 focus:ring-terracotta-400"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {presets.map((preset) => {
              const isSelected = Number(amount) === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setAmount(String(preset))}
                  className={`px-2.5 py-1.5 rounded-xl text-[11px] font-mono font-semibold transition cursor-pointer border ${
                    isSelected
                      ? "bg-terracotta-600 text-white border-terracotta-600 shadow-2xs"
                      : "bg-beige-100 hover:bg-beige-200 text-ink-secondary border-beige-300"
                  }`}
                >
                  {formatPresetChip(preset)}
                </button>
              );
            })}
          </div>
        </div>

        {riskReward !== null && (
          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-beige-100/90 border border-beige-300 text-[11px] font-mono text-ink-secondary shadow-2xs">
            <span>Upside / Downside Ratio:</span>
            <span
              className={`font-bold ${
                riskReward >= 1 ? "text-emerald-700" : "text-terracotta-700"
              }`}
            >
              {riskReward.toFixed(2)}x
            </span>
          </div>
        )}
      </div>

      {/* 3-Column Scenario Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 font-mono">
        {/* Downside Case (Lower 80%) */}
        <div className="p-4 rounded-2xl bg-terracotta-50/70 border border-terracotta-200/90 shadow-2xs">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-terracotta-800">
              Downside Case (Lower 80%)
            </span>
            <TrendingDown className="w-3.5 h-3.5 text-terracotta-600 shrink-0" />
          </div>
          <div className="text-lg font-extrabold text-ink-primary">
            {fmtPrice(downside.endValue, run.ticker)}
          </div>
          <div className="flex items-center gap-2 mt-1 text-xs font-bold">
            <span className={downside.pnl >= 0 ? "text-emerald-700" : "text-terracotta-700"}>
              {formatSignedMoney(downside.pnl)}
            </span>
            <span className="text-ink-muted">({fmtPct(downside.pct)})</span>
          </div>
          <div className="text-[10px] text-ink-muted mt-2 pt-2 border-t border-terracotta-200/60">
            Target Price: {fmtPrice(downside.targetPrice, run.ticker)}
          </div>
        </div>

        {/* Expected Outcome (Median) */}
        <div className="p-4 rounded-2xl bg-white border-2 border-terracotta-400/70 shadow-tactile-btn">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-terracotta-700">
              Expected Outcome (Median)
            </span>
            {expected.pnl >= 0 ? (
              <TrendingUp className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            ) : (
              <TrendingDown className="w-3.5 h-3.5 text-terracotta-600 shrink-0" />
            )}
          </div>
          <div className="text-lg font-extrabold text-ink-primary">
            {fmtPrice(expected.endValue, run.ticker)}
          </div>
          <div className="flex items-center gap-2 mt-1 text-xs font-bold">
            <span className={expected.pnl >= 0 ? "text-emerald-700" : "text-terracotta-700"}>
              {formatSignedMoney(expected.pnl)}
            </span>
            <span className="text-ink-muted">({fmtPct(expected.pct)})</span>
          </div>
          <div className="text-[10px] text-ink-muted mt-2 pt-2 border-t border-beige-200">
            Target Price: {fmtPrice(expected.targetPrice, run.ticker)}
          </div>
        </div>

        {/* Upside Case (Upper 80%) */}
        <div className="p-4 rounded-2xl bg-emerald-50/70 border border-emerald-200/90 shadow-2xs">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-800">
              Upside Case (Upper 80%)
            </span>
            <TrendingUp className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
          </div>
          <div className="text-lg font-extrabold text-ink-primary">
            {fmtPrice(upside.endValue, run.ticker)}
          </div>
          <div className="flex items-center gap-2 mt-1 text-xs font-bold">
            <span className={upside.pnl >= 0 ? "text-emerald-700" : "text-terracotta-700"}>
              {formatSignedMoney(upside.pnl)}
            </span>
            <span className="text-ink-muted">({fmtPct(upside.pct)})</span>
          </div>
          <div className="text-[10px] text-ink-muted mt-2 pt-2 border-t border-emerald-200/60">
            Target Price: {fmtPrice(upside.targetPrice, run.ticker)}
          </div>
        </div>
      </div>

      {/* Actual Realized Outcome (when viewing a verified past forecast) */}
      {actual !== null && (
        <div className="mt-4 p-3.5 rounded-2xl bg-beige-100/80 border border-beige-300 flex flex-wrap items-center justify-between gap-3 text-xs font-mono">
          <div className="flex items-center gap-2">
            {pt.inside_80_band ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
            )}
            <span className="font-bold text-ink-primary">Verified Actual Outcome:</span>
            <span className="font-extrabold text-ink-primary">
              {fmtPrice(actual.endValue, run.ticker)}
            </span>
            <span className={actual.pnl >= 0 ? "font-bold text-emerald-700" : "font-bold text-terracotta-700"}>
              {formatSignedMoney(actual.pnl)} ({fmtPct(actual.pct)})
            </span>
          </div>

          <span
            className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
              pt.inside_80_band
                ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                : "bg-amber-50 text-amber-800 border-amber-200"
            }`}
          >
            {pt.inside_80_band ? "Inside 80% Range" : "Outside 80% Range"} &middot; Close{" "}
            {fmtPrice(actual.targetPrice, run.ticker)}
          </span>
        </div>
      )}

      {/* Footer Note & Optional 95% Tail Summary */}
      <div className="mt-4 pt-3 border-t border-beige-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] text-ink-muted">
        {tailLow95 && tailHigh95 && (
          <span className="font-mono">
            95% Tail P&amp;L Range: {formatSignedMoney(tailLow95.pnl)} to{" "}
            {formatSignedMoney(tailHigh95.pnl)}
          </span>
        )}
        <span className="flex items-center gap-1.5">
          <Info className="w-3.5 h-3.5 text-ink-muted shrink-0" />
          <span>
            Hypothetical scenario derived from calibrated model quantiles &mdash; not guaranteed returns or financial advice.
          </span>
        </span>
      </div>
    </div>
  );
};
