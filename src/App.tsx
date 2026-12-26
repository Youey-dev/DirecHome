import React, { useRef, Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { clearPendingMessage, readPendingMessage } from './lib/pendingMessage';
import type { AppNotification, Listing } from './types/listing';
import { isListingLive } from './types/listing';
import { db, isGuestUser, withPendingEdit } from './lib/db';
import { isSupabaseConfigured } from './lib/supabase';
import { Header } from './components/Header';
import { Footer } from './components/Footer';
import { LandingPage } from './pages/LandingPage';
import { filtersFromSearch, filtersToSearch, type BrowseFilters } from './lib/browseFilters';
import { draftHasContent, savePrefill } from './lib/listingDraft';
import { OPEN_PROVINCES } from './data/cities';
import { CITY_PATH_RE, PROVINCE_PATH_RE, cityTitle, provinceBySlug } from '../netlify/edge-functions/lib/regions.ts';
import { ARTICLE_META } from '../netlify/edge-functions/lib/articles.ts';
import { SavingsCalculator } from './components/SavingsCalculator';
import { CookieConsentBanner } from './components/CookieConsentBanner';
import { AuthModal } from './components/AuthModal';
import { PasswordRecoveryModal } from './components/PasswordRecoveryModal';
import { SetupNotice } from './components/SetupNotice';
import { PromoBar } from './components/PromoBar';
import type { HomepagePromo } from './lib/promo';
import { AuthProvider, useAuth } from './context/AuthContext';
import { savePendingAction, takePendingAction } from './lib/pendingAction';
import { TAB_PATHS, pathFor } from './lib/routes';
import { openedFromConfirmLink } from './lib/pendingSignup';
import { initAnalytics, trackEvent, trackPageView } from './lib/analytics';

// Every page except the homepage loads only when visited (keeps the first page load fast).
// The two that most visitors open next are fetched quietly once the first page is up.
const loadBrowse = () => import('./pages/BrowsePage');
const loadDetail = () => import('./pages/ListingDetailPage');
const BrowsePage = lazy(() => loadBrowse().then((m) => ({ default: m.BrowsePage })));
const ListingDetailPage = lazy(() => loadDetail().then((m) => ({ default: m.ListingDetailPage })));
const SavedPage = lazy(() => import('./pages/SavedPage').then((m) => ({ default: m.SavedPage })));
const HowItWorksPage = lazy(() => import('./pages/HowItWorksPage').then((m) => ({ default: m.HowItWorksPage })));
const AboutPage = lazy(() => import('./pages/AboutPage').then((m) => ({ default: m.AboutPage })));
const PricingPage = lazy(() => import('./pages/PricingPage').then((m) => ({ default: m.PricingPage })));
const ProvincePage = lazy(() => import('./pages/ProvincePage').then((m) => ({ default: m.ProvincePage })));
const CityPage = lazy(() => import('./pages/ProvincePage').then((m) => ({ default: m.CityPage })));
const RegionsPage = lazy(() => import('./pages/ProvincePage').then((m) => ({ default: m.RegionsPage })));
const WizardPage = lazy(() => import('./pages/WizardPage').then((m) => ({ default: m.WizardPage })));
const DashboardPage = lazy(() => import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage })));
type DashboardIntent = { tab: 'listings' | 'viewings' | 'messages' | 'offers' | 'alerts'; threadId?: string; nonce: number };
const AdminPage = lazy(() => import('./pages/AdminPage').then((m) => ({ default: m.AdminPage })));
const LegalPage = lazy(() => import('./pages/LegalPage').then((m) => ({ default: m.LegalPage })));
// Seller guides written in Markdown: a separate download, only fetched when a guide is opened
const ArticleRoute = lazy(() => import('./pages/ArticlePage').then((m) => ({ default: m.ArticlePage })));
const GuidesIndexRoute = lazy(() => import('./pages/ArticlePage').then((m) => ({ default: m.GuidesIndexPage })));

const GuideRoute = lazy(() =>
  Promise.all([import('./pages/GuidePage'), import('./data/guides')]).then(([page, data]) => ({
    default: ({ tab, onNavigate }: { tab: string; onNavigate: (tab: string) => void }) => (
      <page.GuidePage guide={tab === 'guide-buying' ? data.BUYER_GUIDE : data.SELLER_GUIDE} onNavigate={onNavigate} />
    ),
  })),
);

// ---------------------------------------------------------------------------
// Real page addresses (so links can be shared and the back button works)
// ---------------------------------------------------------------------------

const TAB_TITLES: Record<string, string> = {
  landing: 'For Sale by Owner in Canada, No Commission · OwnersMarket',
  browse: 'Homes for Sale by Owner in Canada · OwnersMarket',
  wizard: 'List your home · OwnersMarket',
  dashboard: 'Your dashboard · OwnersMarket',
  admin: 'Admin · OwnersMarket',
  saved: 'Saved homes · OwnersMarket',
  'how-it-works': 'How Selling Your Home Privately Works · OwnersMarket',
  about: 'About and Contact · OwnersMarket',
  pricing: 'Pricing: $24.99 a Month, No Commission · OwnersMarket',
  regions: 'For Sale by Owner Across Canada, by Province · OwnersMarket',
  terms: 'Terms of use · OwnersMarket',
  privacy: 'Privacy policy · OwnersMarket',
  rules: 'Listing rules · OwnersMarket',
  notifications: 'Notification Preferences · OwnersMarket',
  calculator: 'Real Estate Commission Calculator · OwnersMarket',
  'not-found': 'Page not found · OwnersMarket',
  example: 'Page not found · OwnersMarket',
  'guide-selling': ARTICLE_META.find((m) => m.path === '/guides/selling-your-home')?.title ?? 'How to Sell Your House Privately in Canada · OwnersMarket',
  guides: 'Guides to Selling and Buying Privately in Canada · OwnersMarket',
  'guide-bc': ARTICLE_META.find((m) => m.path === '/guides/selling-without-a-realtor-bc')?.title ?? 'Selling Your Own Home in BC Without a Realtor · OwnersMarket',
  'guide-buying': 'How to Buy a House For Sale by Owner in Canada · OwnersMarket',
};

function parsePath(pathname: string): { tab: string; listingId: string | null } {
  const clean = pathname.replace(/\/+$/, '') || '/';
  const detail = clean.match(/^\/listing\/([0-9a-fA-F-]{36})$/);
  if (detail) return { tab: 'detail', listingId: detail[1] };
  const example = clean.match(/^\/example\/([a-z0-9-]{1,60})$/);
  if (example) return { tab: 'example', listingId: `example-${example[1]}` };
  const province = clean.match(PROVINCE_PATH_RE);
  if (province && provinceBySlug(province[1])) return { tab: 'province', listingId: province[1] };
  const city = clean.match(CITY_PATH_RE);
  if (city && provinceBySlug(city[1])) return { tab: 'city', listingId: `${city[1]}/${city[2]}` };
  const found = Object.entries(TAB_PATHS).find(([, p]) => p === clean);
  if (found) return { tab: found[0], listingId: null };
  const guide = clean.match(/^\/guides\/([a-z0-9-]{1,100})$/);
  if (guide && ARTICLE_META.some((m) => m.path === clean)) return { tab: 'article', listingId: guide[1] };
  return { tab: 'not-found', listingId: null };
}


/** The browser tab title: fixed per page, or built from the province or city in the address. */
function titleFor(tab: string, id: string | null): string {
  if (tab === 'province' && id) return provinceBySlug(id)?.title ?? TAB_TITLES.landing;
  if (tab === 'article' && id) return ARTICLE_META.find((m) => m.path === `/guides/${id}`)?.title ?? TAB_TITLES.landing;
  if (tab === 'city' && id) {
    const [p, c] = id.split('/');
    const prov = provinceBySlug(p);
    const name = (c ?? '').replace(/-/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase());
    if (prov) return cityTitle(name, prov);
  }
  return TAB_TITLES[tab] ?? TAB_TITLES.landing;
}

const Loading: React.FC<{ label?: string }> = ({ label = 'Loading…' }) => (
  <div className="flex items-center justify-center py-32 text-sm text-slate-500">{label}</div>
);

const Gate: React.FC<{ title: string; text: string; action?: { label: string; onClick: () => void } }> = ({
  title,
  text,
  action,
}) => (
  <div className="max-w-xl mx-auto px-4 py-24 text-center">
    <h1 className="text-2xl font-extrabold text-slate-900">{title}</h1>
    <p className="mt-3 text-slate-600">{text}</p>
    {action && (
      <button
        onClick={action.onClick}
        className="mt-6 rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700"
      >
        {action.label}
      </button>
    )}
  </div>
);

function MainApp() {
  const { user: activeUser, initializing, recoveryMode } = useAuth();

  const initial = parsePath(window.location.pathname);
  const [currentTab, setCurrentTab] = useState<string>(initial.tab);
  const [selectedListingId, setSelectedListingId] = useState<string | null>(initial.listingId);
  const [listings, setListings] = useState<Listing[]>([]);
  const [savedIds, setSavedIds] = useState<string[]>([]);
  // The offer chosen in Admin → Promotions → Homepage offer (none until it loads)
  const [homepagePromo, setHomepagePromo] = useState<HomepagePromo | null>(null);
  useEffect(() => {
    void db.loadHomepagePromo().then(setHomepagePromo);
  }, []);
  const [hasDraft, setHasDraft] = useState<boolean>(false);
  const [dataReady, setDataReady] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState<boolean>(false);
  const [authModalMode, setAuthModalMode] = useState<'signin' | 'signup'>('signin');
  // The listing being edited. Null means the wizard creates a brand-new listing.
  const [editListing, setEditListing] = useState<Listing | null>(null);
  const adminEditingOthers = !!editListing && activeUser.role === 'admin' && editListing.userId !== activeUser.id;
  // Email links can open a dashboard section directly: /dashboard?tab=messages
  const [dashboardIntent, setDashboardIntent] = useState<DashboardIntent | null>(() => {
    if (typeof window === 'undefined' || initial.tab !== 'dashboard') return null;
    const t = new URLSearchParams(window.location.search).get('tab');
    return t === 'listings' || t === 'viewings' || t === 'messages' || t === 'offers' || t === 'alerts' ? { tab: t, nonce: Date.now() } : null;
  });
  const [unreadCount, setUnreadCount] = useState(0);
  // The browse page reads its filters from the page address. This number changes each time someone
  // arrives there (a menu click, a search, Back), so the page starts again from the new address.
  const [browseVisit, setBrowseVisit] = useState(0);
  const [dashboardBadge, setDashboardBadge] = useState(0);

  // Keep the screen in sync with the database cache
  useEffect(() => {
    const sync = () => {
      setListings(db.getListings());
      setSavedIds(db.getSavedIds());
      setHasDraft(draftHasContent(db.getDraft()));
      setDataReady(db.isLoaded());
      setLoadError(db.getLoadError());
      setUnreadCount(db.getUnreadNotificationCount());
      const me = db.getListings().filter((l) => l.userId === activeUser.id).map((l) => l.id);
      const pendingForMe = db
        .getViewingRequests()
        .filter((v) => me.includes(v.listingId) && v.buyerId !== activeUser.id && v.status === 'pending').length;
      const updates = db
        .getNotifications()
        .filter((n) => !n.read && ['viewing_confirmed', 'viewing_declined', 'viewing_cancelled', 'viewing_rescheduled', 'listing_live', 'listing_rejected', 'listing_rereview', 'listing_paused_admin', 'listing_deleted_admin'].includes(n.type)).length;
      setDashboardBadge(db.getUnreadMessageCount() + pendingForMe + updates);
    };
    sync();
    return db.subscribe(sync);
  }, [activeUser.id]);

  // Browser back / forward buttons: the page, its filters, and how far down it was scrolled
  const restoreScroll = useRef<number | null>(null);
  useEffect(() => {
    const onPop = () => {
      const { tab, listingId } = parsePath(window.location.pathname);
      restoreScroll.current = Number(window.history.state?.scrollY) || 0;
      setCurrentTab(tab);
      setSelectedListingId(listingId);
      setBrowseVisit((n) => n + 1);
      setEditListing(null);
    };
    // Remember the scroll position with each page in the history
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onScroll = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        window.history.replaceState({ ...window.history.state, scrollY: Math.round(window.scrollY) }, '');
      }, 250);
    };
    window.addEventListener('popstate', onPop);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      clearTimeout(timer);
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('scroll', onScroll);
    };
  }, []);
  useEffect(() => {
    const y = restoreScroll.current;
    if (y === null) return;
    restoreScroll.current = null;
    // The page may still be drawing (or downloading), so wait until it's tall enough, up to a second
    const started = performance.now();
    let frame = 0;
    const settle = () => {
      if (document.documentElement.scrollHeight >= y + window.innerHeight || performance.now() - started > 1000) {
        window.scrollTo({ top: y, behavior: 'instant' });
      } else frame = requestAnimationFrame(settle);
    };
    frame = requestAnimationFrame(settle);
    return () => cancelAnimationFrame(frame);
  }, [currentTab, selectedListingId, browseVisit]);

  // Fetch the pages people open next, once the browser has nothing better to do
  useEffect(() => {
    const t = setTimeout(() => {
      void loadBrowse().catch(() => {});
      void loadDetail().catch(() => {});
    }, 2500);
    return () => clearTimeout(t);
  }, []);

  const pageTitle = titleFor(currentTab, selectedListingId);
  useEffect(() => {
    document.title = unreadCount > 0 ? `(${unreadCount}) ${pageTitle}` : pageTitle;
  }, [pageTitle, unreadCount]);

  // Google Analytics: starts only if the visitor already accepted; counts each page change
  useEffect(() => { initAnalytics(); }, []);
  useEffect(() => {
    trackPageView(pathFor(currentTab, selectedListingId), titleFor(currentTab, selectedListingId));
  }, [currentTab, selectedListingId]);

  const showToast = useCallback((message: string) => {
    setToast(message);
    setTimeout(() => setToast(null), 4500);
  }, []);

  // A message written before signing up is sent as soon as the person is signed in
  const pendingSending = useRef(false);
  useEffect(() => {
    if (isGuestUser(activeUser) || !dataReady || pendingSending.current) return;
    const pending = readPendingMessage();
    if (!pending) return;
    const listing = db.getListingById(pending.listingId);
    if (!listing || listing.userId === activeUser.id) {
      clearPendingMessage();
      return;
    }
    pendingSending.current = true;
    db.sendMessageToSeller(listing, pending.text)
      .then(() => {
        clearPendingMessage();
        trackEvent('send_message', { first: true, after_signup: true });
        showToast('Your message was sent to the owner. Replies appear in your dashboard and by email.');
      })
      .catch((err) => showToast(err?.message || 'We couldn’t send your saved message. Please open the listing and try again.'))
      .finally(() => {
        pendingSending.current = false;
      });
  }, [activeUser.id, dataReady]);

  // Pop-up banner when something new arrives while the site is open
  useEffect(() => {
    return db.onIncomingNotification((n) => showToast(`🔔 ${n.title}`));
  }, [showToast]);

  const handleNavigate = useCallback((tab: string, listingId?: string, search = '') => {
    const nextListing = ['detail', 'example', 'province', 'city', 'article'].includes(tab) ? listingId ?? null : null;
    setSelectedListingId(nextListing);
    setEditListing(null); // every normal "List your home" starts a NEW listing
    setCurrentTab(tab);
    const path = pathFor(tab, nextListing) + search;
    // Keep this page's scroll position for the Back button before leaving it
    if (window.location.pathname + window.location.search !== path) {
      window.history.replaceState({ ...window.history.state, scrollY: Math.round(window.scrollY) }, '');
      // "Back to homes" on a listing returns to the list it was opened from
      const fromList = tab === 'detail' && /^\/($|browse|saved|for-sale-by-owner)/.test(window.location.pathname);
      window.history.pushState(fromList ? { fromList } : {}, '', path);
    }
    setBrowseVisit((n) => n + 1);
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, []);
  const handleBrowse = useCallback((filters: BrowseFilters) => handleNavigate('browse', undefined, filtersToSearch(filters)), [handleNavigate]);

  const [authCopy, setAuthCopy] = useState<{ title?: string; subtitle?: string }>({});
  const handleOpenAuth = (mode: 'signin' | 'signup' = 'signin', opts: { title?: string; subtitle?: string } = {}) => {
    setAuthModalMode(mode);
    setAuthCopy(opts);
    setAuthModalOpen(true);
  };

  // Clicking a notification takes the person straight to the right place
  const handleOpenNotification = (n: AppNotification) => {
    const nonce = Date.now();
    if (n.type === 'new_message') {
      setDashboardIntent({ tab: 'messages', threadId: n.conversationId, nonce });
      handleNavigate('dashboard');
    } else if (n.type.startsWith('viewing_')) {
      setDashboardIntent({ tab: 'viewings', nonce });
      handleNavigate('dashboard');
    } else if (['listing_live', 'listing_rejected', 'listing_rereview', 'listing_paused_admin', 'listing_deleted_admin', 'activation_reminder'].includes(n.type)) {
      setDashboardIntent({ tab: 'listings', nonce });
      handleNavigate('dashboard');
    } else if (n.type === 'new_offer' || n.type.startsWith('offer_')) {
      setDashboardIntent({ tab: 'offers', nonce });
      handleNavigate('dashboard');
    } else if (n.type === 'new_listings_match') {
      setDashboardIntent({ tab: 'alerts', nonce });
      handleNavigate('dashboard');
    } else if ((n.type === 'price_drop' || n.type === 'new_listing_match' || n.type.startsWith('open_house_')) && n.listingId) {
      handleNavigate('detail', n.listingId);
    } else if (['promo_applied', 'free_period_ending', 'free_period_ended'].includes(n.type)) {
      setDashboardIntent({ tab: 'listings', nonce });
      handleNavigate('dashboard');
    } else if (['listing_in_review', 'new_report', 'new_user_report', 'message_held'].includes(n.type)) {
      handleNavigate('admin');
    } else {
      handleNavigate('dashboard');
    }
  };

  // The confirmation link can land on the homepage: take people who were mid-listing back to it
  const returnedToDraft = useRef(false);
  useEffect(() => {
    if (!openedFromConfirmLink || returnedToDraft.current || isGuestUser(activeUser)) return;
    returnedToDraft.current = true;
    if (currentTab === 'landing' && draftHasContent(db.getDraft())) handleNavigate('wizard');
  }, [activeUser.id]);

  // A home someone tried to save while signed out is saved once they're in
  useEffect(() => {
    if (isGuestUser(activeUser) || !dataReady) return;
    const id = takePendingAction((a) => a.action === 'save')?.listingId;
    if (!id || db.getSavedIds().includes(id)) return;
    db.toggleFavorite(id)
      .then(() => showToast('Saved. Find it under Saved homes.'))
      .catch((err) => showToast(err?.message || 'Could not update your saved homes.'));
  }, [activeUser.id, dataReady]);

  const handleToggleFavorite = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    if (isGuestUser(activeUser)) {
      savePendingAction(id, 'save');
      handleOpenAuth('signup', { title: 'Create a free account to save this home', subtitle: 'We’ll keep it in your saved homes and tell you if the price drops.' });
      return;
    }
    try {
      await db.toggleFavorite(id);
    } catch (err: any) {
      showToast(err.message || 'Could not update your saved homes.');
    }
  };

  const handleSelectListing = (id: string) => handleNavigate(id.startsWith('example-') ? 'example' : 'detail', id);

  const currentListing = selectedListingId ? db.getListingById(selectedListingId) : undefined;

  if (!isSupabaseConfigured) return <SetupNotice />;
  if (initializing) return <Loading label="Loading OwnersMarket…" />;

  const signedIn = !isGuestUser(activeUser);
  const needsSignIn = (
    <Gate
      title="Please sign in to continue"
      text="You need a free account to see this page."
      action={{ label: 'Sign in', onClick: () => handleOpenAuth('signin') }}
    />
  );

  return (
    <div className="min-h-screen flex flex-col bg-white text-slate-900">
      {currentTab === 'landing' && <PromoBar promo={homepagePromo} onStart={() => handleNavigate('wizard')} />}
      <Header
        currentTab={currentTab}
        onNavigate={handleNavigate}
        activeUser={activeUser}
        savedCount={savedIds.length}
        hasDraft={hasDraft}
        onOpenAuth={handleOpenAuth}
        onOpenNotification={handleOpenNotification}
        dashboardBadge={dashboardBadge}
      />

      {loadError && (
        <div className="bg-red-50 border-b border-red-200 px-4 py-2 text-center text-sm text-red-700">
          We couldn’t load the latest listings. Please refresh the page. If this keeps happening, try again in a few minutes.
        </div>
      )}

      <main className="flex-1">
        <Suspense fallback={<Loading />}>
          {currentTab === 'landing' && (
            <LandingPage
              listings={listings.filter((l) => isListingLive(l))}
              savedIds={savedIds}
              onToggleFavorite={handleToggleFavorite}
              onSelectListing={handleSelectListing}
              onNavigate={handleNavigate}
              promo={homepagePromo}
              onSearch={handleBrowse}
            />
          )}

          {currentTab === 'browse' &&
            (dataReady ? (
              <BrowsePage
                key={browseVisit}
                initialFilters={filtersFromSearch(window.location.search, OPEN_PROVINCES.map((p) => p.code))}
                onNavigate={handleNavigate}
                listings={listings.filter((l) => isListingLive(l))}
                savedIds={savedIds}
                onToggleFavorite={handleToggleFavorite}
                onSelectListing={handleSelectListing}
                signedIn={!isGuestUser(activeUser)}
                onSignIn={() => handleOpenAuth('signin', { title: 'Sign in to get home alerts', subtitle: 'It’s free. We’ll email you new homes that match your search.' })}
              />
            ) : (
              <Loading label="Loading homes…" />
            ))}

          {currentTab === 'detail' &&
            (currentListing ? (
              <ListingDetailPage
                key={currentListing.id}
                listing={currentListing}
                otherListings={listings}
                savedIds={savedIds}
                onSelectListing={handleSelectListing}
                onNavigate={handleNavigate}
                activeUser={activeUser}
                isFavorited={savedIds.includes(currentListing.id)}
                onToggleFavorite={handleToggleFavorite}
                onBack={() => {
                  // Opened from a list of homes: go back to it, filters, scroll position and all
                  if (window.history.state?.fromList) window.history.back();
                  else handleNavigate('browse');
                }}
                onOpenAuth={handleOpenAuth}
              />
            ) : dataReady ? (
              <Gate
                title="This listing isn’t available"
                text="It may have been sold, paused, or removed by the owner."
                action={{ label: 'Browse homes', onClick: () => handleNavigate('browse') }}
              />
            ) : (
              <Loading label="Loading home…" />
            ))}

          {/* Example listings were removed: old /example/ links land here */}
          {currentTab === 'example' && (
            <Gate
              title="This page isn’t available"
              text="Browse homes for sale by owner instead."
              action={{ label: 'Browse homes', onClick: () => handleNavigate('browse') }}
            />
          )}

          {/* Anyone can fill in a listing; the account is created at the last step */}
          {currentTab === 'wizard' && (
            <WizardPage
              key={signedIn ? editListing?.id ?? 'new' : 'new'}
              editListing={signedIn ? editListing : null}
              activeUser={activeUser}
              onListingCreated={() => handleNavigate(adminEditingOthers ? 'admin' : 'dashboard')}
              onCancel={() => handleNavigate(adminEditingOthers ? 'admin' : signedIn ? 'dashboard' : 'landing')}
              onOpenAuth={handleOpenAuth}
            />
          )}

          {currentTab === 'dashboard' &&
            (signedIn ? (
              <DashboardPage
                activeUser={activeUser}
                onNavigate={handleNavigate}
                intent={dashboardIntent}
                onBrowse={handleBrowse}
                onEditListing={(listing) => {
                  handleNavigate('wizard');
                  // Continue any changes still waiting for review
                  setEditListing(withPendingEdit(listing));
                }}
              />
            ) : (
              needsSignIn
            ))}

          {currentTab === 'admin' &&
            (activeUser.role === 'admin' ? (
              <AdminPage
                activeUser={activeUser}
                onNavigate={handleNavigate}
                onEditListing={(listing) => {
                  // Open the live version (not any changes the owner has waiting for review)
                  handleNavigate('wizard');
                  setEditListing(listing);
                }}
              />
            ) : (
              <Gate title="Restricted area" text="This page is only available to OwnersMarket administrators." />
            ))}

          {currentTab === 'saved' &&
            (signedIn ? (
              <SavedPage
                listings={listings.filter((l) => isListingLive(l))}
                savedIds={savedIds}
                onToggleFavorite={handleToggleFavorite}
                onSelectListing={handleSelectListing}
                onNavigate={handleNavigate}
              />
            ) : (
              needsSignIn
            ))}

          {currentTab === 'not-found' && (
            <Gate
              title="Page not found"
              text="This page doesn’t exist. It may have moved, or the link may have a typo."
              action={{ label: 'Go to the homepage', onClick: () => handleNavigate('landing') }}
            />
          )}

          {currentTab === 'how-it-works' && <HowItWorksPage onNavigate={handleNavigate} />}
          {currentTab === 'about' && <AboutPage onNavigate={handleNavigate} />}
          {currentTab === 'pricing' && <PricingPage onNavigate={handleNavigate} />}
          {currentTab === 'regions' && <RegionsPage onNavigate={handleNavigate} />}
          {(currentTab === 'province' || currentTab === 'city') && selectedListingId && (() => {
            const Page = currentTab === 'province' ? ProvincePage : CityPage;
            return (
              <Page
                key={selectedListingId}
                slug={selectedListingId}
                listings={listings}
                savedIds={savedIds}
                onToggleFavorite={handleToggleFavorite}
                onSelectListing={handleSelectListing}
                onNavigate={handleNavigate}
              />
            );
          })()}

          {/* The Canada-wide and BC seller guides are Markdown articles; the buyer guide keeps its own page */}
          {currentTab === 'guide-selling' && <ArticleRoute key="selling-your-home" slug="selling-your-home" onNavigate={handleNavigate} />}
          {currentTab === 'guide-bc' && <ArticleRoute key="selling-without-a-realtor-bc" slug="selling-without-a-realtor-bc" onNavigate={handleNavigate} />}
          {currentTab === 'article' && selectedListingId && <ArticleRoute key={selectedListingId} slug={selectedListingId} onNavigate={handleNavigate} />}
          {currentTab === 'guides' && <GuidesIndexRoute onNavigate={handleNavigate} />}
          {currentTab === 'guide-buying' && (
            <GuideRoute key={currentTab} tab={currentTab} onNavigate={handleNavigate} />
          )}

          {['terms', 'privacy', 'rules', 'notifications'].includes(currentTab) && (
            <LegalPage initialTab={currentTab as any} activeUser={activeUser} onNavigate={handleNavigate} />
          )}

          {currentTab === 'calculator' && (
            <div className="max-w-[1000px] mx-auto px-4 sm:px-6 py-8">
              <div className="mb-6">
                <h1 className="text-[38px] font-semibold text-slate-900 leading-[1.1]">
                  Real estate commission calculator
                </h1>
                <p className="text-base text-slate-600 mt-3 max-w-[40em]">
                  Estimate what you could save using an example commission rate. Commission rates vary by province and are negotiable. All figures are estimates.
                </p>
              </div>
              <SavingsCalculator
                onApplyToListing={(price, province) => {
                  savePrefill({ price, province });
                  handleNavigate('wizard');
                }}
                onNavigate={handleNavigate}
              />
            </div>
          )}
        </Suspense>
      </main>

      <Footer onNavigate={handleNavigate} />
      <CookieConsentBanner onNavigateLegal={handleNavigate} />

      <AuthModal
        isOpen={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        initialMode={authModalMode}
        title={authCopy.title}
        subtitle={authCopy.subtitle}
      />

      {recoveryMode && <PasswordRecoveryModal />}

      {toast && (
        <div
          role="status"
          className="fixed bottom-6 left-1/2 z-[90] -translate-x-1/2 rounded-lg bg-slate-900 px-4 py-3 text-sm text-white shadow-xl"
        >
          {toast}
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <MainApp />
    </AuthProvider>
  );
}
