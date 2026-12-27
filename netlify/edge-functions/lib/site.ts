/**
 * Shared settings for the link-preview and sitemap edge functions.
 *
 * Link previews (Facebook, Messenger, iMessage, WhatsApp, Slack) and search engines read the
 * page's HTML before any JavaScript runs. The site is a single-page app, so without these
 * functions every address would share the homepage's title, description and image.
 */
import { SUPABASE_ANON_KEY as BUILD_KEY, SUPABASE_URL as BUILD_URL } from './config.ts';
import { PROVINCE_PAGES, PROVINCE_PAGE_BASE, provincePath } from './regions.ts';
import { ARTICLE_META } from './articles.ts';

// The address and key are written at build time; if the build couldn't see them, fall back to
// the site's environment variables at run time (when they are available to edge functions).
const runtimeEnv = (name: string): string => {
  try {
    // deno-lint-ignore no-explicit-any
    return ((globalThis as any).Netlify?.env?.get(name) as string | undefined) ?? '';
  } catch {
    return '';
  }
};
const SUPABASE_URL = (BUILD_URL || runtimeEnv('VITE_SUPABASE_URL')).trim().replace(/\/rest\/v1\/?$/, '').replace(/\/+$/, ''); // same clean-up as src/lib/supabase.ts
const SUPABASE_ANON_KEY = (BUILD_KEY || runtimeEnv('VITE_SUPABASE_ANON_KEY')).trim();

export const SITE_URL = 'https://ownersmarket.ca';
export const DEFAULT_IMAGE = `${SITE_URL}/og-image.png`;

export interface PageMeta {
  title: string;
  description: string;
  image?: string;
  noindex?: boolean;
  /** HTTP status to send (404 for addresses that don't exist). */
  status?: number;
  /** Structured data (schema.org) describing the page for search engines. */
  jsonLd?: Record<string, unknown>[];
}

const DEFAULT_DESCRIPTION =
  'Sell your home yourself anywhere in Canada (Québec coming soon) with no commission. Buyers message you directly to book a viewing, and your own lawyer or notary handles the sale.';

/** Public pages. Keep the titles in step with TAB_TITLES in src/App.tsx. */
export const PAGES: Record<string, PageMeta> = {
  '/': {
    title: 'For Sale by Owner in Canada, No Commission · OwnersMarket',
    description: DEFAULT_DESCRIPTION,
  },
  '/browse': {
    title: 'Homes for Sale by Owner in Canada · OwnersMarket',
    description: 'Homes for sale by their owners across Canada. Message the owner directly to book a viewing. No agents in the middle.',
  },
  '/how-it-works': {
    title: 'How Selling Your Home Privately Works · OwnersMarket',
    description: 'What you get for $24.99 a month: a photo-first listing buyers can find, free printable lawn and window signs and a feature sheet with a QR code, and tools to handle viewings yourself.',
  },
  '/calculator': {
    title: 'Real Estate Commission Calculator · OwnersMarket',
    description: 'Free real estate commission calculator: estimate what a realtor would charge on your home, and what selling it yourself could save. Rates vary by province and are negotiable.',
  },
  '/guides/selling-your-home': {
    title: 'How to Sell Your House Without a Realtor in Canada · OwnersMarket',
    description: 'A free 9-step guide to selling your house without a realtor in Canada: hiring your lawyer, pricing research, disclosure, photos, safe viewings, offers and closing.',
  },
  '/guides/buying-a-home': {
    title: 'How to Buy a House For Sale by Owner in Canada · OwnersMarket',
    description: 'A free 8-step guide to buying a house for sale by owner in Canada: budgeting, checking the title, inspections, making an offer through your lawyer and keeping your deposit safe.',
  },
  '/pricing': {
    title: 'Pricing: $24.99 a Month, No Commission · OwnersMarket',
    description: 'OwnersMarket costs a flat $24.99 a month per active listing, with no commission when your home sells. Create your listing free and pay only once it is approved. Cancel any time.',
  },
  '/about': {
    title: 'About and Contact · OwnersMarket',
    description: 'About OwnersMarket, a Canadian advertising site for homes for sale by owner, run from British Columbia. Contact us at hello@ownersmarket.ca.',
  },
  [PROVINCE_PAGE_BASE]: {
    title: 'For Sale by Owner Across Canada, by Province · OwnersMarket',
    description: 'Homes for sale by owner in every province and territory except Québec, and what selling your own home involves in each: closing, transfer tax and fees.',
  },
  ...Object.fromEntries(PROVINCE_PAGES.map((p) => [provincePath(p.slug), { title: p.title, description: p.description }])),
  '/guides': {
    title: 'Guides to Selling and Buying Privately in Canada · OwnersMarket',
    description: 'Free guides to selling or buying a home without a realtor in Canada: your options compared, costs and commission, paperwork, viewings and your province.',
  },
  // Seller guides written in Markdown (src/content/articles); these override any entry above
  ...Object.fromEntries(ARTICLE_META.map((a) => [a.path, { title: a.title, description: a.description }])),
  '/terms': { title: 'Terms of use · OwnersMarket', description: 'The terms for using OwnersMarket, a Canadian advertising site for homes for sale by owner.' },
  '/privacy': { title: 'Privacy policy · OwnersMarket', description: 'How OwnersMarket collects, uses and protects your personal information.' },
  '/rules': { title: 'Listing rules · OwnersMarket', description: 'Standards for sellers and buyers on OwnersMarket across Canada.' },
};

/** Pages for the sitemap (only those worth finding in search). */
export const SITEMAP_PATHS = [
  '/',
  '/browse',
  '/how-it-works',
  '/calculator',
  '/guides/selling-your-home',
  '/guides/buying-a-home',
  '/pricing',
  '/about',
  PROVINCE_PAGE_BASE,
  ...PROVINCE_PAGES.map((p) => provincePath(p.slug)),
  '/guides',
  ...ARTICLE_META.map((a) => a.path).filter((p) => p !== '/guides/selling-your-home'),
];

/** Signed-in pages: real app pages, but never shown in search. */
export const PRIVATE_PATHS = ['/sell', '/dashboard', '/admin', '/saved', '/notifications'];

export const hasDatabase = SUPABASE_URL.startsWith('https://') && SUPABASE_ANON_KEY.length > 30;

/** What happened on the last database read: shown in the sitemap as a comment, to help troubleshooting. */
export let lastReadStatus = 'not tried';

/** Reads from the database as an anonymous visitor, so only public (live, paid) listings come back. */
export async function readPublic<T>(pathAndQuery: string): Promise<T | null> {
  if (!hasDatabase) {
    lastReadStatus = 'no database address';
    return null;
  }
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${pathAndQuery}`, {
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) {
      lastReadStatus = `database answered ${res.status}`;
      return null;
    }
    lastReadStatus = 'ok';
    return (await res.json()) as T;
  } catch (err) {
    lastReadStatus = `database not reachable (${err instanceof Error ? err.name : 'error'})`;
    return null;
  }
}

// ---------------------------------------------------------------------------
// Structured data (schema.org JSON-LD). Describes the business and the guides to search
// engines. Only facts that are true and visible on the page go here.
// ---------------------------------------------------------------------------
const ORGANIZATION = {
  '@type': 'Organization',
  '@id': `${SITE_URL}/#organization`,
  name: 'OwnersMarket',
  url: `${SITE_URL}/`,
  logo: `${SITE_URL}/icon-512.png`,
  description: 'A Canadian advertising site for homes for sale by owner. Not a real estate brokerage.',
  areaServed: { '@type': 'Country', name: 'Canada' },
  email: 'hello@ownersmarket.ca',
  contactPoint: { '@type': 'ContactPoint', contactType: 'customer support', email: 'hello@ownersmarket.ca', areaServed: 'CA', availableLanguage: 'English' },
};

const WEBSITE = {
  '@type': 'WebSite',
  '@id': `${SITE_URL}/#website`,
  name: 'OwnersMarket',
  url: `${SITE_URL}/`,
  inLanguage: 'en-CA',
  publisher: { '@id': `${SITE_URL}/#organization` },
};

/** First published and last changed, for each guide. Update dateModified when a guide changes. */
const GUIDE_DATES: Record<string, { published: string; modified: string }> = {
  ...Object.fromEntries(ARTICLE_META.map((a) => [a.path, { published: a.published, modified: a.modified }])),
  '/guides/buying-a-home': { published: '2026-10-14', modified: '2026-10-15' },
};

/** The sitemap's <lastmod> for a page: when the guide's content last changed (never the deploy date). */
export const lastModified = (path: string): string | undefined => GUIDE_DATES[path]?.modified;

const breadcrumbs = (items: { name: string; path: string }[]) => ({
  '@type': 'BreadcrumbList',
  itemListElement: items.map((it, i) => ({
    '@type': 'ListItem',
    position: i + 1,
    name: it.name,
    item: `${SITE_URL}${it.path}`,
  })),
});

/** FAQ structured data from a guide's "Frequently asked questions" section, when it has one. */
function faqPage(path: string): Record<string, unknown>[] {
  const faq = ARTICLE_META.find((a) => a.path === path)?.faq ?? [];
  if (!faq.length) return [];
  return [
    {
      '@type': 'FAQPage',
      url: `${SITE_URL}${path}`,
      mainEntity: faq.map((f) => ({
        '@type': 'Question',
        name: f.question,
        acceptedAnswer: { '@type': 'Answer', text: f.answer },
      })),
    },
  ];
}

const shortTitle = (title: string) => title.replace(/ · OwnersMarket$/, '');

export function structuredData(path: string, meta: PageMeta): Record<string, unknown>[] {
  if (path === '/') return [ORGANIZATION, WEBSITE];
  const dates = GUIDE_DATES[path];
  if (dates) {
    const headline = shortTitle(meta.title);
    return [
      {
        '@type': 'Article',
        headline,
        description: meta.description,
        url: `${SITE_URL}${path}`,
        mainEntityOfPage: `${SITE_URL}${path}`,
        image: DEFAULT_IMAGE,
        datePublished: dates.published,
        dateModified: dates.modified,
        inLanguage: 'en-CA',
        author: { '@id': `${SITE_URL}/#organization` },
        publisher: ORGANIZATION,
      },
      ...faqPage(path),
      breadcrumbs([
        { name: 'Home', path: '/' },
        { name: 'Seller guides', path: '/guides' },
        { name: headline, path },
      ]),
    ];
  }
  const province = PROVINCE_PAGES.find((p) => provincePath(p.slug) === path);
  if (province)
    return [
      breadcrumbs([
        { name: 'Home', path: '/' },
        { name: 'For sale by owner', path: PROVINCE_PAGE_BASE },
        { name: province.name, path },
      ]),
    ];
  if (PAGES[path]) return [breadcrumbs([{ name: 'Home', path: '/' }, { name: shortTitle(meta.title), path }])];
  return [];
}

export const NOT_FOUND: PageMeta = {
  title: 'Page not found · OwnersMarket',
  description: 'This page doesn’t exist. Browse homes for sale by owner, or read our guides to selling and buying without a realtor.',
  noindex: true,
  status: 404,
};
