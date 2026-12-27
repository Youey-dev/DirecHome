import { SearchBox } from '../components/SearchBox';
import { parseQuery } from '../lib/placeSearch';
import { rememberPromo, type HomepagePromo } from '../lib/promo';
import React, { useState } from 'react';
import { Listing, isListingLive } from '../types/listing';
import { ListingCard } from '../components/ListingCard';
import { SavingsQuickLook } from '../components/SavingsQuickLook';
import { savePrefill } from '../lib/listingDraft';
import type { BrowseFilters } from '../lib/browseFilters';
import { NavLink } from '../components/NavLink';

interface LandingPageProps {
  listings: Listing[];
  savedIds: string[];
  onToggleFavorite: (e: React.MouseEvent, id: string) => void;
  onSelectListing: (id: string) => void;
  onNavigate: (tab: string, listingId?: string) => void;
  /** The offer chosen in Admin → Promotions → Homepage offer, if any */
  promo?: HomepagePromo | null;
  onSearch?: (filters: BrowseFilters) => void;
}

export const LandingPage: React.FC<LandingPageProps> = ({
  listings,
  savedIds,
  onToggleFavorite,
  onSelectListing,
  onNavigate,
  promo = null,
  onSearch
}) => {
  const liveListings = listings.filter((l) => isListingLive(l));
  const shownListings = liveListings.slice(0, 6);

  const [query, setQuery] = useState('');

  const go = (filters: BrowseFilters) => {
    if (onSearch) onSearch(filters);
    else onNavigate('browse');
  };
  const submitSearch = (v: string) => {
    // "BC", "Ontario"… on their own open that province
    const p = parseQuery(v);
    if (p.province && !p.text && !p.postal) go({ province: p.province });
    else go({ query: v.trim() || undefined });
  };

  const startListing = () => {
    if (promo) rememberPromo(promo.code);
    onNavigate('wizard');
  };

  const h2 = 'text-[28px] sm:text-[34px] leading-[1.1] font-semibold tracking-[-0.03em] text-slate-900';
  const link = 'font-semibold text-emerald-700 hover:text-slate-900 underline underline-offset-[3px]';

  return (
    <div className="max-w-[1200px] mx-auto px-4 sm:px-6">
      {/* One question */}
      <section className="mx-auto max-w-[760px] pt-4 pb-10 sm:pt-10 sm:pb-16 flex flex-col items-center gap-5 sm:gap-7 text-center">
        {/* The lawn sign, standing on the search box. It reads as one sentence. */}
        <div className="w-full flex flex-col items-center">
          <h1 className="om-board om-sign w-full sm:w-auto text-slate-900">
            <span className="om-board-title">
              Homes for sale <br />
              by owner{' '}
            </span>
            <span className="om-board-strip">across Canada. No commission.</span>
          </h1>
          <div className="om-posts" aria-hidden="true"><i /><i /></div>
          <SearchBox
          size="large"
          value={query}
          onChange={setQuery}
          listings={liveListings}
          onSubmit={submitSearch}
          onPick={(sug) => go({ query: sug.query || undefined, province: sug.province ?? undefined })}
          />
        </div>
        <p className="text-[17px] sm:text-[18px] leading-normal text-slate-600 text-balance">
          Search by city or neighbourhood. Have a home to sell?{' '}
          <NavLink to="wizard" onNavigate={onNavigate} className={link} onClick={() => promo && rememberPromo(promo.code)}>
            List it yourself
          </NavLink>
        </p>
      </section>

      {/* Real homes */}
      <section aria-label="Homes for sale" className="flex flex-col items-center gap-10">
        {shownListings.length > 0 && (
          <div className="w-full grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-7 gap-y-10">
            {shownListings.map((listing, i) => (
              // Phones show the first three, so what comes after isn't six screens away
              <div key={listing.id} className={i > 2 ? 'max-sm:hidden' : ''}>
              <ListingCard
                priority={i === 0}
                listing={listing}
                isFavorited={savedIds.includes(listing.id)}
                onToggleFavorite={onToggleFavorite}
                onSelect={onSelectListing}
              />
              </div>
            ))}
          </div>
        )}
        <NavLink to="browse" onNavigate={onNavigate} className={`${link} text-[17px] min-h-[44px] inline-flex items-center`}>
          {liveListings.length > 0 ? 'See all homes' : 'Browse homes for sale'}
        </NavLink>
      </section>

      {/* For sellers: what it is, what it takes, and the way in */}
      <section aria-labelledby="sell-heading" className="mt-16 sm:mt-24 rounded-2xl bg-fern p-6 sm:p-10 lg:p-12 flex flex-col gap-8">
        <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-6 lg:gap-12">
          <div className="flex flex-col gap-3 max-w-[36em]">
            <h2 id="sell-heading" className="om-title text-slate-900">
              Selling? List it yourself.
            </h2>
            <p className="text-[17px] sm:text-[19px] leading-normal text-slate-700">
              Add your photos and price, and buyers message you directly. No commission
              {promo
                ? promo.message?.trim()
                  ? `. ${promo.message.trim()}`
                  : `, and ${promo.months === 1 ? 'your first month is' : `your first ${promo.months} months are`} free.`
                : '.'}
            </p>
          </div>
          <button onClick={startListing} className="self-start lg:self-auto flex-none om-btn om-btn-primary !min-h-[56px] !px-[30px] !text-[17px]">
            List your home
          </button>
        </div>
        <ul className="grid grid-cols-1 sm:grid-cols-3 gap-x-8 gap-y-5 pt-7 border-t border-emerald-200 text-[16px] leading-normal text-slate-700">
          {[
            ['Free to create', 'No account or card to start. You pay only after your listing is approved and you choose to go live.'],
            ['You stay in charge', 'You set the price, answer buyers and pick the viewing times. Your address stays private until you say so.'],
            ['Signs included', 'Print a lawn sign, window sign and feature sheet. Each has a QR code that opens your listing.'],
          ].map(([title, text]) => (
            <li key={title}>
              <b className="block font-semibold text-[17px] text-slate-900">{title}</b>
              {text}
            </li>
          ))}
        </ul>
      </section>

      {/* The details, kept quiet: how it works for buyers and sellers, what it could save, and the guides */}
      <section aria-labelledby="how-heading" className="py-14 sm:py-20 flex flex-col gap-10">
        <h2 id="how-heading" className={h2}>How it works</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-10 md:gap-16">
          {[
            {
              title: 'Buying from an owner',
              steps: [
                'Message the owner to ask questions and request a viewing time. No agent in the middle.',
                'The owner confirms a time and shares the exact address with you.',
                'Your lawyer or notary prepares the offer and handles the deposit and closing.',
              ],
              more: { to: 'guide-buying', label: 'Read the buyer’s guide' },
            },
            {
              title: 'Selling yours',
              steps: [
                'Take 10 to 25 photos on your phone and add the basics: price, rooms, size and taxes. Most owners finish in about 15 minutes.',
                'We review every listing for spam, scams and anything inappropriate, usually within a day, before it goes live on a flat monthly plan.',
                'Buyers message you and request viewing times; you accept the ones that suit you. A free printable for-sale sign with a QR code comes with every listing.',
              ],
              more: { to: 'how-it-works', label: 'See how selling works' },
            },
          ].map((col) => (
            <div key={col.title} className="flex flex-col gap-4">
              <h3 className="text-[20px] font-semibold text-slate-900">{col.title}</h3>
              <ol className="flex flex-col gap-3 text-[16px] leading-relaxed text-slate-600 list-decimal pl-5 marker:text-slate-900 marker:font-semibold">
                {col.steps.map((t) => (
                  <li key={t} className="pl-1">{t}</li>
                ))}
              </ol>
              <NavLink to={col.more.to} onNavigate={onNavigate} className={`${link} self-start min-h-[44px] inline-flex items-center`}>
                {col.more.label}
              </NavLink>
            </div>
          ))}
        </div>
      </section>

      <SavingsQuickLook
        onNavigate={onNavigate}
        headingClass={h2}
        onStart={(price, province) => {
          savePrefill({ price, province });
          startListing();
        }}
      />

      <section aria-labelledby="guides-heading" className="pt-12 sm:pt-14 border-t border-hairline flex flex-col gap-6">
        <h2 id="guides-heading" className={h2}>Free step-by-step guides</h2>
        <ul className="grid grid-cols-1 md:grid-cols-3 gap-x-10 gap-y-6">
          {[
            {
              tab: 'guide-selling',
              title: 'How to sell your house without a realtor in Canada',
              text: 'Nine steps from pricing research and paperwork to safe viewings, offers and handing over the keys.',
            },
            {
              tab: 'guide-bc',
              title: 'Selling without a realtor in BC',
              text: 'What\u2019s different in British Columbia: lawyer or notary, disclosure, strata Form B, the 3-day rescission period and the flipping tax.',
            },
            {
              tab: 'guide-buying',
              title: 'How to buy a house for sale by owner in Canada',
              text: 'Eight steps from pre-approval to moving in, including how to check the title and keep your deposit safe.',
            },
          ].map((g) => (
            <li key={g.tab} className="flex flex-col gap-1.5">
              <NavLink to={g.tab} onNavigate={onNavigate} className="text-[18px] font-semibold tracking-[-0.015em] text-slate-900 hover:text-emerald-700 underline-offset-[3px] hover:underline">
                {g.title}
              </NavLink>
              <span className="text-[15px] leading-relaxed text-slate-600">{g.text}</span>
            </li>
          ))}
        </ul>
        <p className="text-[14px] text-slate-600">
          Every listing is reviewed before it goes live. OwnersMarket is an advertising site, not a brokerage.
        </p>
      </section>
    </div>
  );
};
