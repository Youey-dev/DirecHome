import React from 'react';
import { NavLink } from './NavLink';

/**
 * A quiet row inviting homeowners to list, shown at the end of the pages buyers read most
 * (browse and listing pages). Many buyers have a home of their own to sell.
 */
export const SellerPrompt: React.FC<{ title?: string; onNavigate: (tab: string) => void }> = ({
  title = 'Selling your own home?',
  onNavigate,
}) => (
  <section aria-label="Sell your home" className="rounded-2xl bg-fern p-6 sm:p-8 flex flex-col md:flex-row md:items-center md:justify-between gap-5 md:gap-10">
    <div className="flex flex-col gap-1.5 max-w-[38em]">
      <h2 className="text-[22px] sm:text-[26px] leading-[1.15] font-semibold tracking-[-0.025em] text-slate-900">{title}</h2>
      <p className="text-[16px] leading-normal text-slate-700">
        List it here with no commission. It’s free to create your listing, and you only pay once it’s approved and you choose to go live.
      </p>
    </div>
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 shrink-0">
      <NavLink to="wizard" onNavigate={onNavigate} className="om-btn om-btn-primary">
        List your home
      </NavLink>
      <NavLink to="calculator" onNavigate={onNavigate} className="om-link min-h-[44px] inline-flex items-center">
        See what you could keep
      </NavLink>
    </div>
  </section>
);
