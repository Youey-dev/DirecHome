import React, { useState } from 'react';
import {
  calculateBCCommission,
  COMMISSION_TAX,
  commissionTax,
  formatCAD,
  formatCADCents,
  LISTING_FEE_CAD_PER_MONTH,
} from '../lib/commissionCalc';
import { lastProvince } from './SavingsCalculator';
import { NavLink } from './NavLink';

const MONTHS = 3;
const START_PRICE = 600_000;

/**
 * The homepage's savings section: type a price, see what selling it yourself could save.
 * Same example rate and wording as the full estimator at /calculator.
 */
export const SavingsQuickLook: React.FC<{
  onNavigate: (tab: string) => void;
  /** "Start my listing" with the price and province chosen here. */
  onStart: (price: number, province: string) => void;
  headingClass: string;
}> = ({ onNavigate, onStart, headingClass }) => {
  const [price, setPrice] = useState(START_PRICE);
  const [province, setProvince] = useState(() => lastProvince());
  const tax = commissionTax(province);
  const commission = calculateBCCommission(price, false, 'fixed', 0, tax.code).traditionalTotalCommission;
  const fees = LISTING_FEE_CAD_PER_MONTH * MONTHS;
  const keep = Math.max(0, commission - fees);
  const field = 'h-[52px] w-full rounded-xl border-[1.5px] border-hairline-strong bg-white text-[18px] text-slate-900';

  return (
    <section aria-labelledby="save-heading" className="py-12 sm:py-16 border-t border-hairline grid grid-cols-1 md:grid-cols-2 gap-10 md:gap-16 md:items-center">
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-3">
          <h2 id="save-heading" className={headingClass}>What could you keep by selling it yourself?</h2>
          <p className="text-[17px] leading-relaxed text-slate-600">Put in a rough price for your home. Nothing is saved or sent anywhere.</p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="flex flex-col gap-1.5">
            <span className="text-[15px] font-medium text-slate-900">Your home’s price</span>
            <span className="relative">
              <span aria-hidden="true" className="absolute left-4 top-1/2 -translate-y-1/2 text-[18px] text-slate-600">$</span>
              <input
                inputMode="numeric"
                autoComplete="off"
                value={price ? price.toLocaleString('en-CA') : ''}
                onChange={(e) => setPrice(Number(e.target.value.replace(/\D/g, '').slice(0, 8)))}
                className={`${field} pl-8 pr-3 font-semibold tabular-nums`}
              />
            </span>
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-[15px] font-medium text-slate-900">Province or territory</span>
            <select value={tax.code} onChange={(e) => setProvince(e.target.value)} className={`${field} px-3`}>
              {COMMISSION_TAX.map((t) => (
                <option key={t.code} value={t.code}>{t.name}</option>
              ))}
            </select>
          </label>
        </div>
        <p className="text-[14px] leading-relaxed text-slate-600">
          An estimate, using an example commission of 7% on the first $100,000 and 2.5% on the rest, plus {tax.label}. Rates vary and are always
          negotiable. Your lawyer or notary fees are extra, and if your buyer uses an agent, that agent may ask you to pay their commission.
        </p>
      </div>

      <div className="rounded-2xl bg-mist p-6 sm:p-8 flex flex-col gap-5">
        <div className="flex flex-col gap-1" aria-live="polite">
          <span className="text-[16px] text-slate-700">You could keep about</span>
          <span className="text-[48px] sm:text-[64px] leading-none font-semibold tracking-[-0.035em] text-emerald-700 tabular-nums">{formatCAD(keep)}</span>
        </div>
        <dl className="flex flex-col text-[16px]">
          <div className="flex justify-between items-baseline gap-4 py-3 border-t border-hairline">
            <dt className="text-slate-600">Example commission</dt>
            <dd className="font-semibold text-slate-900 tabular-nums">{formatCAD(commission)}</dd>
          </div>
          <div className="flex justify-between items-baseline gap-4 py-3 border-t border-hairline">
            <dt className="text-slate-600">OwnersMarket, listed for {MONTHS} months</dt>
            <dd className="font-semibold text-slate-900 tabular-nums">{formatCADCents(fees)}</dd>
          </div>
        </dl>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <button onClick={() => onStart(price, tax.code)} className="om-btn om-btn-primary">Start my listing</button>
          <NavLink to="calculator" onNavigate={onNavigate} className="om-link min-h-[44px] inline-flex items-center">Full estimator</NavLink>
          <NavLink to="pricing" onNavigate={onNavigate} className="om-link min-h-[44px] inline-flex items-center">Pricing</NavLink>
        </div>
      </div>
    </section>
  );
};
