import React, { useState } from 'react';
import {
  calculateBCCommission,
  COMMISSION_TAX,
  commissionTax,
  DEFAULT_TAX_PROVINCE,
  formatCAD,
  formatCADCents,
  LISTING_FEE_CAD_PER_MONTH,
  LISTING_FEE_LABEL,
} from '../lib/commissionCalc';
import { NavLink } from './NavLink';
import { Info, ArrowRight, Sparkles } from 'lucide-react';

interface SavingsCalculatorProps {
  initialPrice?: number;
  /** "Start my listing": the price and province chosen here go to the listing form. */
  onApplyToListing?: (price: number, province: string) => void;
  compact?: boolean;
  /** Province code for the GST/HST on the commission. Defaults to the last province page visited, or BC. */
  initialProvince?: string;
  /** When given, the result links to the province's "cost to sell" guide (BC, Ontario, Alberta). */
  onNavigate?: (tab: string, id?: string) => void;
}

/** The "cost to sell a house" guide for each province that has one. */
const COST_GUIDES: Record<string, string> = {
  BC: 'cost-to-sell-a-house-in-bc',
  ON: 'cost-to-sell-a-house-in-ontario',
  AB: 'cost-to-sell-a-house-in-alberta',
};

const SLIDER_MIN = 100_000;
const SLIDER_MAX = 2_500_000;

const LAST_PROVINCE_KEY = 'om-last-province';

/** Remember the province page a visitor last looked at, so the calculator can start there. */
export function rememberProvince(code: string) {
  try {
    window.sessionStorage.setItem(LAST_PROVINCE_KEY, code);
  } catch {
    // Storage blocked (private window, preview): the calculator falls back to BC
  }
}

/** The province to start an estimate with: the last province page visited, or BC. */
export const lastProvince = (): string => startingProvince();

function startingProvince(initial?: string): string {
  const known = (code: string | null | undefined) => (code && COMMISSION_TAX.some((t) => t.code === code) ? code : null);
  if (known(initial)) return initial!;
  if (typeof window === 'undefined') return DEFAULT_TAX_PROVINCE;
  try {
    const fromUrl = new URLSearchParams(window.location.search).get('province')?.toUpperCase();
    return known(fromUrl) ?? known(window.sessionStorage.getItem(LAST_PROVINCE_KEY)) ?? DEFAULT_TAX_PROVINCE;
  } catch {
    return DEFAULT_TAX_PROVINCE;
  }
}

export const SavingsCalculator: React.FC<SavingsCalculatorProps> = ({
  initialPrice = 600000,
  onApplyToListing,
  compact = false,
  initialProvince,
  onNavigate,
}) => {
  const [price, setPrice] = useState<number>(initialPrice);
  const [province, setProvince] = useState<string>(() => startingProvince(initialProvince));
  const tax = commissionTax(province);
  const costGuide = COST_GUIDES[tax.code];

  const [monthsListed, setMonthsListed] = useState<number>(3);

  const breakdown = calculateBCCommission(price, false, 'fixed', 0, tax.code);
  const listingFees = LISTING_FEE_CAD_PER_MONTH * monthsListed;
  const estimatedNet = Math.max(0, breakdown.netSellerSavingsWithCashback - listingFees);

  return (
    <div className={`bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm ${compact ? 'p-5' : 'p-6 sm:p-8'}`}>
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6 pb-6 border-b border-slate-100">
        <div>
          <div className="flex items-center gap-2 text-[13px] font-semibold text-emerald-800">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Commission savings estimator (estimates only)</span>
          </div>
          <h3 className="text-xl sm:text-2xl font-bold text-slate-900 mt-1">
            See what you could keep
          </h3>
          <p className="text-sm text-slate-500 mt-0.5">
            Without a listing brokerage, you could avoid a large commission. All figures are estimates.
          </p>
        </div>

        {/* Quick presets for common home prices */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-[13px] text-slate-500 mr-1">Quick values:</span>
          {[300000, 500000, 750000, 1000000].map((val) => (
            <button
              key={val}
              type="button"
              onClick={() => setPrice(val)}
              className={`px-3 min-h-[40px] text-[14px] rounded-full font-medium tabular-nums transition-colors cursor-pointer ${
                price === val 
                  ? 'bg-emerald-100 text-emerald-800 font-semibold' 
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {formatCAD(val)}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left: Interactive Controls */}
        <div className="lg:col-span-6 space-y-6">
          {/* Province: sets the GST or HST on the commission */}
          <div>
            <label htmlFor="calculator-province" className="text-sm font-semibold text-slate-900 block mb-2">
              Your province or territory
            </label>
            <select
              id="calculator-province"
              value={tax.code}
              onChange={(e) => setProvince(e.target.value)}
              className="w-full border border-slate-300 rounded-lg px-3 py-2.5 text-[15px] bg-white text-slate-900"
            >
              {COMMISSION_TAX.map((t) => (
                <option key={t.code} value={t.code}>
                  {t.name} ({t.label} on commission)
                </option>
              ))}
            </select>
          </div>

          {/* Price: type it, or drag */}
          <div>
            <label htmlFor="calculator-asking-price" className="text-sm font-semibold text-slate-900 block mb-2">
              Your home’s price (a rough one is fine)
            </label>
            <span className="relative block">
              <span aria-hidden="true" className="absolute left-4 top-1/2 -translate-y-1/2 text-[20px] text-slate-600">$</span>
              <input
                id="calculator-asking-price"
                inputMode="numeric"
                autoComplete="off"
                value={price ? price.toLocaleString('en-CA') : ''}
                onChange={(e) => setPrice(Number(e.target.value.replace(/\D/g, '').slice(0, 8)))}
                className="w-full h-14 pl-9 pr-4 rounded-xl border border-slate-300 bg-white text-[22px] font-semibold text-slate-900 tabular-nums"
              />
            </span>
            <input
              type="range"
              aria-label="Home price slider"
              min={SLIDER_MIN}
              max={SLIDER_MAX}
              step={10000}
              value={Math.min(SLIDER_MAX, Math.max(SLIDER_MIN, price))}
              onChange={(e) => setPrice(Number(e.target.value))}
              className="w-full h-2.5 mt-4 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-emerald-700"
            />
            <div className="flex justify-between text-[13px] text-slate-600 mt-1 tabular-nums">
              <span>{formatCAD(SLIDER_MIN)}</span>
              <span>{formatCAD(SLIDER_MAX)}</span>
            </div>
          </div>

          <div className="flex items-start gap-2.5 text-[13px] text-slate-500 bg-slate-50 p-3 rounded-xl border border-slate-200/80">
            <Info className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
            <p>
              <strong>Example commission rate used for this estimate:</strong> 7% on the first $100k + 2.5% on the balance, plus {tax.label} on the commission in {tax.name}. This is an example only, not a standard or required rate. Commissions in Canada are negotiable, vary by brokerage and province, and are not set by law. This estimate assumes no real estate agent is involved. If your buyer uses an agent, that agent may ask you to pay their commission, which would reduce your savings.
            </p>
          </div>
        </div>

        {/* Right: Results Comparison Panel */}
        <div className="lg:col-span-6 bg-slate-50 rounded-2xl p-6 border border-slate-200">
          <div className="text-[13px] font-semibold text-slate-500 mb-4">
            Estimate for {formatCAD(price)}
          </div>

          {/* Traditional Cost */}
          <div className="flex items-center justify-between py-2.5 border-b border-slate-200 text-sm">
            <span className="text-slate-600">Estimated commission at example rate (7% / 2.5% + {tax.label})</span>
            <span className="font-semibold text-rose-700 tabular-nums">
              {formatCAD(breakdown.traditionalTotalCommission)}
            </span>
          </div>

          {/* OwnersMarket cost */}
          <div className="flex items-center justify-between py-2.5 border-b border-slate-200 text-sm">
            <span className="text-slate-600">OwnersMarket commission</span>
            <span className="font-semibold text-emerald-800 tabular-nums">
              $0.00
            </span>
          </div>

          {/* OwnersMarket listing fee */}
          <div className="flex items-center justify-between gap-3 py-2.5 border-b border-slate-200 text-sm">
            <span className="text-slate-600">
              OwnersMarket listing fee: {LISTING_FEE_LABEL}/month ×{' '}
              <label htmlFor="calculator-months" className="sr-only">Months listed</label>
              <select
                id="calculator-months"
                value={monthsListed}
                onChange={(e) => setMonthsListed(Number(e.target.value))}
                className="border border-slate-300 rounded-md px-1 py-0.5 text-sm bg-white"
              >
                {[1, 2, 3, 4, 6, 9, 12].map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>{' '}
              {monthsListed === 1 ? 'month' : 'months'} listed
            </span>
            <span className="font-semibold text-slate-900 tabular-nums">
              -{formatCADCents(listingFees)}
            </span>
          </div>

          {/* Gross savings */}
          <div className="flex items-center justify-between py-2.5 border-b border-slate-200 text-sm font-medium">
            <span className="text-slate-800">Estimated commission avoided</span>
            <span className="font-bold text-emerald-800 tabular-nums">
              +{formatCAD(breakdown.traditionalTotalCommission)}
            </span>
          </div>

          {/* NET HERO SAVINGS */}
          <div className="mt-5 p-4 rounded-xl bg-emerald-50 border border-emerald-200/80">
            <div className="flex items-center justify-between">
              <div>
                <span className="text-[13px] font-bold text-emerald-900 block">
                  Estimated amount you could keep
                </span>
                <span className="text-[13px] text-emerald-700">
                  Estimate after {formatCADCents(listingFees)} in listing fees
                </span>
              </div>
              <div className="text-2xl sm:text-3xl font-extrabold text-emerald-800 tabular-nums">
                {formatCAD(estimatedNet)}
              </div>
            </div>
          </div>

          <p className="mt-4 text-[13px] text-slate-600 leading-relaxed">
            All figures are estimates, not quotes. Your actual costs and any commission you would otherwise pay depend on your situation and are negotiable.
          </p>

          {onNavigate && costGuide && (
            <p className="mt-4 text-sm text-slate-700">
              <NavLink to="article" listingId={costGuide} onNavigate={onNavigate} className="font-semibold text-emerald-800 underline underline-offset-2">
                Every cost of selling a house in {tax.code === 'BC' ? 'BC' : tax.name}
              </NavLink>
              : commission, your lawyer, your mortgage and who pays which taxes.
            </p>
          )}

          {onApplyToListing && (
            <button
              onClick={() => onApplyToListing(price, tax.code)}
              className="mt-4 w-full py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white font-semibold text-sm rounded-xl transition-all flex items-center justify-center gap-2 cursor-pointer"
            >
              <span>Start my listing at this price</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
