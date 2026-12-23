import { OffersPanel } from '../components/OffersPanel';
import { OpenHouseManager } from '../components/OpenHouseManager';
import { PromoCodeBox } from '../components/PromoCodeBox';
import React, { useState, useEffect } from 'react';
import { AppNotification, Listing, ViewingRequest, ConversationThread, UserProfile, isListingLive } from '../types/listing';
import { db } from '../lib/db';
import { formatCAD } from '../lib/commissionCalc';
import { SellerChecklist } from '../components/SellerChecklist';
import { PromoteListing } from '../components/PromoteListing';
import { SharePromptModal, sharePromptSeen } from '../components/SharePromptModal';
import { DeleteListingDialog } from '../components/DeleteListingDialog';
import { AlertsPanel } from '../components/AlertsPanel';
import type { BrowseFilters } from '../lib/browseFilters';
import { ScamWarning } from '../components/ScamWarning';
import { ConversationSafetyActions, HeldMessageNote, MessagingBlockedNotice } from '../components/ConversationSafety';
import { findLink, linkBlockedMessage } from '../lib/linkGuard';

// The feature sheet (and its QR code library) loads only when a seller opens it
const FeatureSheet = React.lazy(() => import('../components/FeatureSheet'));
import { 
  Building2, 
  Calendar, 
  MessageSquare, 
  Eye, 
  Heart, 
  CheckCircle2, 
  Pause, 
  Play, 
  Trophy, 
  PlusCircle, 
  Edit3, 
  Trash2, 
  Clock, 
  ShieldCheck, 
  ExternalLink,
  Send,
  AlertCircle,
  CreditCard,
  Printer,
  Download,
  Loader2,
  LifeBuoy,
  X
} from 'lucide-react';

export interface DashboardIntent {
  tab: 'listings' | 'viewings' | 'messages' | 'offers' | 'alerts';
  threadId?: string;
  nonce: number;
}

interface DashboardPageProps {
  activeUser: UserProfile;
  onNavigate: (tab: string, listingId?: string) => void;
  onEditListing: (listing: Listing) => void;
  /** Lets a notification open the right tab (and conversation) when clicked. */
  intent?: DashboardIntent | null;
  /** Opens the browse page with these filters (Alerts → See homes). */
  onBrowse?: (filters: BrowseFilters) => void;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({
  activeUser,
  onNavigate,
  onEditListing,
  intent,
  onBrowse
}) => {
  const [activeTab, setActiveTab] = useState<'listings' | 'viewings' | 'messages' | 'offers' | 'alerts'>('listings');
  // Which sign is being made right now (listing id + kind), so its button can show progress
  const [signBusy, setSignBusy] = useState<string | null>(null);
  // The listing whose feature sheet preview is open
  const [sheetListing, setSheetListing] = useState<Listing | null>(null);
  const [listings, setListings] = useState<Listing[]>([]);
  const [viewings, setViewings] = useState<ViewingRequest[]>([]);
  const [threads, setThreads] = useState<ConversationThread[]>([]);
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);

  useEffect(() => {
    const load = () => {
      setListings(db.getListings());
      setViewings(db.getViewingRequests());
      setThreads(db.getThreads());
      setNotifications(db.getNotifications());
    };
    load();
    void db.refresh();
    const unsub = db.subscribe(load);
    return unsub;
  }, [activeUser.id, activeUser.role]);

  // Returning from Stripe Checkout
  useEffect(() => {
    const flag = new URLSearchParams(window.location.search).get('billing');
    if (!flag) return;
    window.history.replaceState({}, '', window.location.pathname);
    if (flag === 'success') {
      showToast('✅ Payment received. Your listing will go live in a moment.');
      const t1 = setTimeout(() => void db.refresh(), 3000);
      const t2 = setTimeout(() => void db.refresh(), 8000);
      return () => { clearTimeout(t1); clearTimeout(t2); };
    }
    showToast('Checkout cancelled. You have not been charged.');
  }, []);

  // RLS Enforced: Sellers see their own listings in the portal; admins see all
  const myListings = listings.filter((l) => l.userId === activeUser.id);
  const myListingIds = new Set(myListings.map((l) => l.id));

  // "Your home is live, now tell your neighbours": once per listing, after it goes live
  const [sharePromptId, setSharePromptId] = useState<string | null>(null);
  useEffect(() => {
    if (sharePromptId) return;
    const fresh = myListings.find((l) => isListingLive(l) && !sharePromptSeen(l.id));
    if (fresh) setSharePromptId(fresh.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listings]);
  const sharePromptListing = sharePromptId ? myListings.find((l) => l.id === sharePromptId) : undefined;
  // Requests other people made for MY homes
  const myViewings = viewings.filter((v) => myListingIds.has(v.listingId) && v.buyerId !== activeUser.id);
  // Viewings I asked for on OTHER people's homes
  const myRequests = viewings.filter((v) => v.buyerId === activeUser.id);

  const otherName = (t: ConversationThread) => (t.buyerId === activeUser.id ? t.sellerName : t.buyerName);

  const VIEWING_UPDATE_TYPES = ['viewing_confirmed', 'viewing_declined', 'viewing_cancelled', 'viewing_rescheduled'];
  const unreadViewingUpdates = notifications.filter((n) => !n.read && VIEWING_UPDATE_TYPES.includes(n.type)).length;
  const unreadMessages = threads.reduce((sum, t) => sum + t.unreadCount, 0);
  const unreadOfferNews = notifications.filter((n) => !n.read && (n.type === 'new_offer' || n.type.startsWith('offer_'))).length;
  const unreadListingNews = notifications.filter((n) => !n.read && ['listing_live', 'listing_rejected', 'listing_paused_admin', 'listing_deleted_admin'].includes(n.type)).length;

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
  };

  const run = async (action: () => Promise<void>, successMessage: string) => {
    try {
      await action();
      showToast(successMessage);
    } catch (err: any) {
      showToast(`⚠️ ${err.message || 'Something went wrong. Please try again.'}`);
    }
  };

  const handleTogglePause = (id: string, currentStatus: Listing['status']) => {
    if (currentStatus === 'paused') {
      void run(() => db.updateListingStatus(id, 'live'), 'Listing is live again on the marketplace.');
    } else if (currentStatus === 'live') {
      void run(() => db.updateListingStatus(id, 'paused'), 'Listing paused. It is hidden from search.');
    } else {
      showToast('⚠️ Only live or paused listings can be switched. Listings can go live after our team approves them.');
    }
  };

  // "Message the OwnersMarket team": opens (or reuses) the admin thread for one of their listings
  const [contactOpen, setContactOpen] = useState(false);
  const [contactListingId, setContactListingId] = useState('');
  const [contactText, setContactText] = useState('');
  const [contactBusy, setContactBusy] = useState(false);
  const [contactError, setContactError] = useState<string | null>(null);
  const openContact = () => {
    setContactListingId(myListings[0]?.id ?? '');
    setContactText('');
    setContactError(null);
    setContactOpen(true);
  };
  const sendContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (contactBusy) return;
    if (contactText.trim().length < 2) return setContactError('Write your question first.');
    setContactBusy(true);
    setContactError(null);
    try {
      const id = await db.contactAdmin(contactListingId, contactText.trim());
      setContactOpen(false);
      setActiveTab('messages');
      setSelectedThreadId(id);
      showToast('Message sent. We usually reply within 1 business day, here in Messages and by email.');
    } catch (err: any) {
      setContactError(err?.message || 'Your message could not be sent. Please email hello@ownersmarket.ca.');
    } finally {
      setContactBusy(false);
    }
  };

  // Changes waiting for review: "Discard" asks once before dropping them
  const [discardAsk, setDiscardAsk] = useState<string | null>(null);
  const handleDiscardChanges = (id: string) => {
    setDiscardAsk(null);
    void run(() => db.discardPendingEdit(id), 'Changes discarded. Your listing stays as it is.');
  };

  // Which listing's checkout is opening: the button changes straight away, while the server works
  const [checkoutBusy, setCheckoutBusy] = useState<string | null>(null);
  const handleActivate = async (id: string) => {
    if (checkoutBusy) return;
    setCheckoutBusy(id);
    try {
      await db.startCheckout(id); // goes to Stripe; the page is left behind
    } catch (err: any) {
      setCheckoutBusy(null);
      showToast(`⚠️ ${err.message || 'We could not start checkout. Please try again.'}`);
    }
  };
  // Coming back from Stripe with the browser's Back button: the old page can be restored as it was
  useEffect(() => {
    const reset = (e: PageTransitionEvent) => e.persisted && setCheckoutBusy(null);
    window.addEventListener('pageshow', reset);
    return () => window.removeEventListener('pageshow', reset);
  }, []);

  // A listing waiting to be activated: wake the checkout server now, so the click is quick
  const needsActivation = myListings.some(
    (l) => (l.status === 'live' || l.status === 'paused') && ['unpaid', 'canceled', undefined].includes(l.paymentStatus),
  );
  useEffect(() => {
    if (needsActivation) db.warmCheckout();
  }, [needsActivation]);

  const handleBilling = () => {
    void run(() => db.openBillingPortal(), 'Opening billing…');
  };

  const fmtDate = (iso?: string) =>
    iso ? new Date(iso).toLocaleDateString('en-CA', { year: 'numeric', month: 'short', day: 'numeric' }) : '';

  const handleDownloadSign = async (listingId: string, kind: 'lawn' | 'window') => {
    setSignBusy(`${listingId}:${kind}`);
    try {
      // The sign maker loads only when it's needed
      const { downloadSign } = await import('../lib/signPdf');
      await downloadSign(listingId, kind);
    } catch {
      showToast('We couldn’t make your sign. Please check your connection and try again.');
    } finally {
      setSignBusy(null);
    }
  };

  // "Mark as sold" asks in a small dialog, with the choice to appear under "Recently sold by owners"
  const [soldTarget, setSoldTarget] = useState<Listing | null>(null);
  const [showAsSold, setShowAsSold] = useState(true);
  const handleMarkSold = (id: string) => {
    const l = listings.find((x) => x.id === id);
    if (!l) return;
    setShowAsSold(true);
    setSoldTarget(l);
  };
  const confirmMarkSold = () => {
    if (!soldTarget) return;
    const { id } = soldTarget;
    const show = showAsSold;
    setSoldTarget(null);
    void run(() => db.markListingSold(id, show), '🎉 Congratulations on selling your home! Marked as sold. Remember to take down your for-sale sign.');
  };
  const soldPaying =
    !!soldTarget && ['active', 'past_due'].includes(soldTarget.paymentStatus ?? '') && !soldTarget.cancelAtPeriodEnd;

  // The listing waiting for delete confirmation (shown in a full-size dialog)
  const [deleteTarget, setDeleteTarget] = useState<Listing | null>(null);
  const [deleting, setDeleting] = useState(false);

  const handleDelete = (id: string) => {
    const l = listings.find((x) => x.id === id);
    if (l) setDeleteTarget(l);
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    const paying = ['active', 'past_due'].includes(deleteTarget.paymentStatus ?? '');
    setDeleting(true);
    await run(
      () => db.deleteListing(deleteTarget.id),
      paying ? 'Listing deleted. Its subscription has stopped and you won’t be charged again for it.' : 'Listing deleted.'
    );
    setDeleting(false);
    setDeleteTarget(null);
  };

  const handleViewingStatus = (id: string, status: ViewingRequest['status']) => {
    void run(
      () => db.updateViewingStatus(id, status),
      status === 'confirmed'
        ? 'Viewing confirmed. The buyer can now see your exact address on the listing page.'
        : `Viewing request marked ${status}.`
    );
  };

  const replyLink = findLink(replyText);

  const handleSendReply = (e: React.FormEvent, thread: ConversationThread) => {
    e.preventDefault();
    const text = replyText.trim();
    if (!text || replyLink) return; // links are blocked (anti-scam); the hint under the box explains
    setReplyText('');
    void run(() => db.replyToThread(thread.id, text), 'Reply sent.');
  };

  // Opening a conversation marks the buyer's messages as read
  useEffect(() => {
    const t = threads.find((x) => x.id === selectedThreadId) || threads[0];
    if (activeTab === 'messages' && t && t.unreadCount > 0) void db.markThreadRead(t.id);
  }, [activeTab, selectedThreadId, threads]);

  // A clicked notification opens the right tab / conversation
  useEffect(() => {
    if (!intent) return;
    setActiveTab(intent.tab);
    if (intent.threadId) setSelectedThreadId(intent.threadId);
  }, [intent?.nonce]);

  // Opening a tab marks its notifications as seen
  useEffect(() => {
    if (activeTab === 'viewings') {
      void db.markNotificationsReadByType(['viewing_requested', ...VIEWING_UPDATE_TYPES]);
    } else if (activeTab === 'listings') {
      void db.markNotificationsReadByType(['listing_live', 'listing_rejected', 'listing_paused_admin', 'listing_deleted_admin']);
    }
  }, [activeTab, notifications.length]);

  const activeThread = threads.find((t) => t.id === selectedThreadId) || threads[0];
  const otherId = (t: ConversationThread) => (t.buyerId === activeUser.id ? t.sellerId : t.buyerId);
  const replyBlocked = !!activeThread && !activeThread.isAdminThread && db.isBlocked(otherId(activeThread));
  const replySuspended = !!activeThread && !activeThread.isAdminThread && db.isMessagingSuspended();

  // Aggregate Metrics
  const totalViews = myListings.reduce((sum, l) => sum + l.viewsCount, 0);
  const totalSaves = myListings.reduce((sum, l) => sum + l.savesCount, 0);
  const pendingViewings = myViewings.filter((v) => v.status === 'pending').length;

  return (
    <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-6 pb-20 space-y-6">
      {sharePromptListing && <SharePromptModal listing={sharePromptListing} onClose={() => setSharePromptId('')} />}
      
      {sheetListing && (
        <React.Suspense fallback={null}>
          <FeatureSheet listing={sheetListing} onClose={() => setSheetListing(null)} />
        </React.Suspense>
      )}

      {deleteTarget && (
        <DeleteListingDialog
          listing={deleteTarget}
          busy={deleting}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={() => void confirmDelete()}
          onMarkSold={() => {
            const id = deleteTarget.id;
            setDeleteTarget(null);
            handleMarkSold(id);
          }}
        />
      )}

      {soldTarget && (
        <div className="fixed inset-0 z-[70] bg-black/40 flex items-end sm:items-center justify-center p-0 sm:p-4" role="dialog" aria-modal="true" aria-labelledby="sold-title">
          <div className="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl p-5 sm:p-6 space-y-4 shadow-xl">
            <h2 id="sold-title" className="text-lg font-bold text-slate-900">
              Mark “{soldTarget.headline}” as sold?
            </h2>
            <p className="text-sm text-slate-600">
              Congratulations! Your listing stops taking messages and viewing requests
              {soldPaying ? ', and your subscription ends at the close of the month you’ve paid for. You won’t be charged again.' : '.'}
            </p>
            <label className="flex items-start gap-3 rounded-xl border border-slate-200 p-3 cursor-pointer">
              <input
                type="checkbox"
                checked={showAsSold}
                onChange={(e) => setShowAsSold(e.target.checked)}
                className="mt-0.5 w-5 h-5 accent-emerald-700 shrink-0"
              />
              <span>
                <span className="block text-sm font-semibold text-slate-900">Show my home as “Sold” on OwnersMarket for 90 days</span>
                <span className="block text-xs text-slate-600 mt-0.5">
                  It appears under “Recently sold by owners” with your cover photo, area, asking price and the month it sold. Your sale price
                  is never shown. Untick to take it off the site completely.
                </span>
              </span>
            </label>
            <div className="flex justify-end gap-2">
              <button onClick={() => setSoldTarget(null)} className="px-4 py-2.5 text-sm font-semibold text-slate-600 hover:text-slate-900 rounded-xl min-h-[44px] cursor-pointer">
                Cancel
              </button>
              <button
                onClick={confirmMarkSold}
                className="px-5 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white font-semibold text-sm rounded-xl min-h-[44px] cursor-pointer"
              >
                Mark as sold
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed top-20 right-4 sm:right-8 z-50 bg-slate-900 text-white px-4 py-3 rounded-xl shadow-xl text-sm flex items-center gap-2 animate-bounce">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Top Banner & Title */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-emerald-800">
            <Building2 className="w-3.5 h-3.5" />
            <span>Your homes, messages and viewings</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 mt-1 tracking-tight">
            My dashboard
          </h1>
          <p className="text-xs sm:text-sm text-slate-500">
            Logged in as <strong>{activeUser.name}</strong> ({activeUser.email})
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={openContact}
            className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors min-h-[44px] flex items-center gap-1.5 cursor-pointer"
          >
            <LifeBuoy className="w-4 h-4 text-emerald-700" />
            <span>Message the OwnersMarket team</span>
          </button>

          <button
            onClick={() => onNavigate('privacy')}
            className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors min-h-[44px] flex items-center gap-1.5 cursor-pointer"
            title="Download your data or delete your account"
          >
            <ShieldCheck className="w-4 h-4 text-emerald-700" />
            <span>Privacy and data tools</span>
          </button>

          <button
            onClick={() => onNavigate('wizard')}
            className="px-5 py-2.5 bg-emerald-700 hover:bg-emerald-800 active:scale-[0.98] text-white font-semibold text-sm rounded-xl transition-all shadow-sm flex items-center gap-2 cursor-pointer min-h-[44px]"
          >
            <PlusCircle className="w-4 h-4" />
            <span>List your home</span>
          </button>
        </div>
      </div>

      {/* Message the OwnersMarket team */}
      {contactOpen && (
        <div className="fixed inset-0 z-[70] bg-black/40 flex items-end sm:items-center justify-center p-0 sm:p-4" role="dialog" aria-modal="true" aria-labelledby="contact-title">
          <form onSubmit={sendContact} className="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl p-5 sm:p-6 space-y-4 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="contact-title" className="text-lg font-bold text-slate-900">Message the OwnersMarket team</h2>
                <p className="text-xs text-slate-600 mt-1">
                  Questions about your listing, payments or the site. We usually reply within 1 business day, in Messages and by email.
                </p>
              </div>
              <button type="button" onClick={() => setContactOpen(false)} aria-label="Close" className="p-2 -m-2 text-slate-500 hover:text-slate-700 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            {myListings.length === 0 ? (
              <p className="text-sm text-slate-700">
                Email us at{' '}
                <a href="mailto:hello@ownersmarket.ca" className="font-semibold text-emerald-800 underline">
                  hello@ownersmarket.ca
                </a>{' '}
                and we’ll get back to you. Once you’ve started a listing, you can message us right here.
              </p>
            ) : (
              <>
                {myListings.length > 1 && (
                  <div>
                    <label htmlFor="contact-listing" className="block text-xs font-semibold text-slate-700 mb-1">About which listing?</label>
                    <select
                      id="contact-listing"
                      value={contactListingId}
                      onChange={(e) => setContactListingId(e.target.value)}
                      className="w-full border border-slate-300 rounded-lg px-3 py-2.5 text-sm bg-white"
                    >
                      {myListings.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.headline || 'Untitled listing'}{l.city ? ` · ${l.city}` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <div>
                  <label htmlFor="contact-text" className="block text-xs font-semibold text-slate-700 mb-1">Your question</label>
                  <textarea
                    id="contact-text"
                    rows={5}
                    maxLength={5000}
                    value={contactText}
                    onChange={(e) => setContactText(e.target.value)}
                    placeholder="e.g. How do I change my cover photo?"
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                  />
                </div>
                {contactError && <p role="alert" className="text-xs text-rose-700">{contactError}</p>}
                <button
                  type="submit"
                  disabled={contactBusy}
                  className="w-full px-5 py-3 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-70 text-white font-semibold text-sm rounded-xl min-h-[48px] flex items-center justify-center gap-2 cursor-pointer"
                >
                  {contactBusy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Send className="w-4 h-4" aria-hidden="true" />}
                  <span>{contactBusy ? 'Sending…' : 'Send message'}</span>
                </button>
              </>
            )}
          </form>
        </div>
      )}

      {/* What needs attention */}
      {(unreadMessages > 0 || pendingViewings > 0 || unreadViewingUpdates > 0 || unreadListingNews > 0) && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
          <div className="flex items-center gap-2 text-sm font-bold text-emerald-950">
            <AlertCircle className="w-4 h-4 text-emerald-700" />
            <span>Needs your attention</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {unreadMessages > 0 && (
              <button
                onClick={() => setActiveTab('messages')}
                className="px-3 py-2 rounded-xl bg-white border border-emerald-200 text-xs font-semibold text-emerald-900 hover:bg-emerald-100 min-h-[40px] cursor-pointer"
              >
                💬 {unreadMessages} unread {unreadMessages === 1 ? 'message' : 'messages'}
              </button>
            )}
            {pendingViewings > 0 && (
              <button
                onClick={() => setActiveTab('viewings')}
                className="px-3 py-2 rounded-xl bg-white border border-emerald-200 text-xs font-semibold text-emerald-900 hover:bg-emerald-100 min-h-[40px] cursor-pointer"
              >
                📅 {pendingViewings} viewing {pendingViewings === 1 ? 'request needs' : 'requests need'} your answer
              </button>
            )}
            {unreadViewingUpdates > 0 && (
              <button
                onClick={() => setActiveTab('viewings')}
                className="px-3 py-2 rounded-xl bg-white border border-emerald-200 text-xs font-semibold text-emerald-900 hover:bg-emerald-100 min-h-[40px] cursor-pointer"
              >
                ✅ {unreadViewingUpdates} update{unreadViewingUpdates === 1 ? '' : 's'} on your viewing requests
              </button>
            )}
            {unreadListingNews > 0 && (
              <button
                onClick={() => setActiveTab('listings')}
                className="px-3 py-2 rounded-xl bg-white border border-emerald-200 text-xs font-semibold text-emerald-900 hover:bg-emerald-100 min-h-[40px] cursor-pointer"
              >
                🏠 News about your listing
              </button>
            )}
          </div>
        </div>
      )}

      {/* Top Stats Overview */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
          <div className="flex items-center justify-between text-slate-500 text-xs">
            <span>Views</span>
            <Eye className="w-4 h-4 text-slate-500" />
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-2 tabular-nums">
            {totalViews.toLocaleString()}
          </div>
          <div className="text-[13px] text-emerald-800 font-medium mt-1">Across all properties</div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
          <div className="flex items-center justify-between text-slate-500 text-xs">
            <span>Saved by buyers</span>
            <Heart className="w-4 h-4 text-rose-400" />
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-2 tabular-nums">
            {totalSaves.toLocaleString()}
          </div>
          <div className="text-[13px] text-slate-500 mt-1">Direct buyer interest</div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
          <div className="flex items-center justify-between text-slate-500 text-xs">
            <span>Viewing appointments</span>
            <Calendar className="w-4 h-4 text-emerald-700" />
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-2 tabular-nums">
            {myViewings.length}
          </div>
          <div className="text-[13px] text-emerald-800 font-medium mt-1">
            {pendingViewings} pending confirmation
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
          <div className="flex items-center justify-between text-slate-500 text-xs">
            <span>Conversations</span>
            <MessageSquare className="w-4 h-4 text-blue-500" />
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-2 tabular-nums">
            {threads.length}
          </div>
          <div className="text-[13px] text-slate-500 mt-1">{unreadMessages} unread</div>
        </div>
      </div>

      {/* Segmented Navigation Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-200 pb-2 overflow-x-auto">
        <button
          onClick={() => setActiveTab('listings')}
          className={`px-4 py-2 text-sm font-semibold rounded-xl transition-colors cursor-pointer min-h-[44px] ${
            activeTab === 'listings'
              ? 'bg-slate-900 text-white'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
          }`}
        >
          <span className="flex items-center gap-1.5">
            My Homes ({myListings.length})
            {unreadListingNews > 0 && (
              <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[11px] font-bold flex items-center justify-center">
                {unreadListingNews}
              </span>
            )}
          </span>
        </button>

        <button
          onClick={() => setActiveTab('viewings')}
          className={`px-4 py-2 text-sm font-semibold rounded-xl transition-colors cursor-pointer min-h-[44px] flex items-center gap-1.5 ${
            activeTab === 'viewings'
              ? 'bg-slate-900 text-white'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
          }`}
        >
          <span>Viewings ({myViewings.length + myRequests.length})</span>
          {pendingViewings + unreadViewingUpdates > 0 && (
            <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[11px] font-bold flex items-center justify-center">
              {pendingViewings + unreadViewingUpdates}
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveTab('messages')}
          className={`px-4 py-2 text-sm font-semibold rounded-xl transition-colors cursor-pointer min-h-[44px] ${
            activeTab === 'messages'
              ? 'bg-slate-900 text-white'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
          }`}
        >
          <span className="flex items-center gap-1.5">
            Messages ({threads.length})
            {unreadMessages > 0 && (
              <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[11px] font-bold flex items-center justify-center">
                {unreadMessages}
              </span>
            )}
          </span>
        </button>

        <button
          onClick={() => setActiveTab('offers')}
          className={`px-4 py-2 text-sm font-semibold rounded-xl transition-colors cursor-pointer min-h-[44px] ${
            activeTab === 'offers'
              ? 'bg-slate-900 text-white'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
          }`}
        >
          <span className="flex items-center gap-1.5">
            Offers
            {unreadOfferNews > 0 && (
              <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[11px] font-bold flex items-center justify-center">
                {unreadOfferNews}
              </span>
            )}
          </span>
        </button>

        <button
          onClick={() => setActiveTab('alerts')}
          className={`px-4 py-2 text-sm font-semibold rounded-xl transition-colors cursor-pointer min-h-[44px] ${
            activeTab === 'alerts'
              ? 'bg-slate-900 text-white'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
          }`}
        >
          Alerts
        </button>
      </div>

      {activeTab === 'alerts' && (
        <AlertsPanel onToast={showToast} onBrowse={(f) => (onBrowse ? onBrowse(f) : onNavigate('browse'))} />
      )}

      {activeTab === 'offers' && (
        <OffersPanel
          onToast={showToast}
          onOpenListing={(id) => onNavigate('detail', id)}
          onMessageBuyer={(listingId, buyerId) => {
            void db.refresh().then(() => {
              const t = db.getThreads().find((x) => x.listingId === listingId && x.buyerId === buyerId);
              setActiveTab('messages');
              if (t) setSelectedThreadId(t.id);
            });
          }}
        />
      )}

      {/* TAB 1: My Listings Management */}
      {activeTab === 'listings' && (
        <div className="space-y-4">
          {myListings.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center max-w-md mx-auto space-y-4">
              <Building2 className="w-10 h-10 text-slate-500 mx-auto" />
              <h3 className="text-lg font-bold text-slate-900">No listings created yet</h3>
              <p className="text-xs text-slate-500">
                You can create a complete listing with direct photos in under 15 minutes.
              </p>
              <button
                onClick={() => onNavigate('wizard')}
                className="px-5 py-2.5 bg-emerald-700 text-white text-sm font-semibold rounded-xl"
              >
                List your home
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
              {myListings.map((listing) => (
                <div
                  key={listing.id}
                  className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm flex flex-col"
                >
                  <div className="p-5 flex gap-4">
                    {/* Cover photo thumbnail */}
                    <div className="w-28 h-24 rounded-xl overflow-hidden bg-slate-100 shrink-0">
                      <img
                        src={listing.photos[0]?.thumbnailUrl || listing.photos[0]?.url}
                        alt=""
                        className="w-full h-full object-cover"
                      />
                    </div>

                    {/* Basic details */}
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`text-[13px] font-bold px-2 py-0.5 rounded-full  ${
                            listing.status === 'live' && !isListingLive(listing)
                              ? 'bg-amber-100 text-amber-900'
                              : listing.status === 'live'
                              ? 'bg-emerald-100 text-emerald-900'
                              : listing.status === 'in_review'
                              ? 'bg-amber-100 text-amber-900'
                              : listing.status === 'sold'
                              ? 'bg-purple-100 text-purple-900'
                              : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {listing.status === 'in_review'
                            ? 'In review'
                            : listing.status === 'live' && !isListingLive(listing)
                            ? 'Approved · not published'
                            : ({ live: 'Live', paused: listing.adminHold ? 'Paused by OwnersMarket' : 'Paused', sold: 'Sold', draft: 'Draft', rejected: 'Needs changes' } as Record<string, string>)[listing.status] ?? listing.status}
                        </span>

                        <span className="text-xs text-slate-500 tabular-nums">
                          {listing.viewsCount} views
                        </span>
                      </div>

                      <div className="text-lg font-bold text-slate-900 tabular-nums">
                        {formatCAD(listing.price)}
                      </div>

                      <div className="text-xs text-slate-600 truncate font-medium">
                        {listing.streetAddress}, {listing.city}
                      </div>

                      <div className="text-[13px] text-slate-500">
                        {listing.bedrooms} bds · {listing.bathrooms} ba · {listing.sqft} sqft
                      </div>
                    </div>
                  </div>

                  {/* Paused by OwnersMarket */}
                  {listing.adminHold && listing.status === 'paused' && (
                    <div className="px-5 py-3 border-t border-amber-200 bg-amber-50 text-xs text-amber-950">
                      <strong>Paused by OwnersMarket:</strong> {listing.reviewNotes || 'Please message us.'}{' '}
                      Buyers can’t see it right now. Reply in <strong>Messages</strong> and we’ll put it back up once it’s sorted.
                    </div>
                  )}

                  {/* Sent back by the review team */}
                  {listing.status === 'rejected' && (
                    <div className="px-5 py-3 border-t border-rose-100 bg-rose-50 text-xs text-rose-900">
                      <strong>Changes needed:</strong> {listing.reviewNotes || 'Please review your listing and resubmit.'}{' '}
                      Tap <strong>Edit</strong>, fix it, and submit again.
                    </div>
                  )}

                  {/* Changes waiting for review (the live version stays up meanwhile) */}
                  {listing.pendingEdit && ['live', 'paused'].includes(listing.status) && !listing.adminHold && (
                    <div
                      className={`px-5 py-3 border-t text-xs flex flex-col gap-2 ${
                        listing.pendingEdit.status === 'rejected' ? 'border-rose-100 bg-rose-50 text-rose-900' : 'border-sky-100 bg-sky-50 text-sky-950'
                      }`}
                    >
                      <p>
                        {listing.pendingEdit.status === 'rejected' ? (
                          <>
                            <strong>Your changes need a fix:</strong> {listing.pendingEdit.reviewNotes || 'Please review your changes and save them again.'}{' '}
                            Your listing is still showing as it was.
                          </>
                        ) : (
                          <>
                            <strong>Changes in review.</strong> Your listing stays {listing.status === 'paused' ? 'as it is' : 'live'} while we check them, usually within 1
                            business day.
                          </>
                        )}
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          onClick={() => onEditListing(listing)}
                          className="px-3 py-1.5 bg-white hover:bg-slate-100 text-slate-800 font-semibold rounded-lg border border-slate-300 cursor-pointer min-h-[44px]"
                        >
                          {listing.pendingEdit.status === 'rejected' ? 'Fix my changes' : 'Edit my changes'}
                        </button>
                        {discardAsk === listing.id ? (
                          <>
                            <span className="font-medium">Discard your changes?</span>
                            <button
                              onClick={() => handleDiscardChanges(listing.id)}
                              className="px-3 py-1.5 bg-rose-700 hover:bg-rose-800 text-white font-semibold rounded-lg cursor-pointer min-h-[44px]"
                            >
                              Yes, discard
                            </button>
                            <button onClick={() => setDiscardAsk(null)} className="px-3 py-1.5 font-medium underline cursor-pointer min-h-[44px]">
                              Keep them
                            </button>
                          </>
                        ) : (
                          <button onClick={() => setDiscardAsk(listing.id)} className="px-3 py-1.5 font-medium underline cursor-pointer min-h-[44px]">
                            Discard changes
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Open houses: approved listings */}
                  {(listing.status === 'live' || listing.status === 'paused') && (
                    <OpenHouseManager listing={listing} onToast={showToast} />
                  )}

                  {/* Put up free of charge by OwnersMarket (no end date: the first free listings) */}
                  {listing.status === 'live' && listing.paymentStatus === 'complimentary_launch' && !listing.complimentaryUntil && (
                    <div className="px-5 py-3 border-t border-emerald-100 bg-emerald-50 text-xs text-emerald-950">
                      <strong>Free listing:</strong> OwnersMarket has put this listing up at no charge. You won’t be billed for it.
                    </div>
                  )}

                  {/* Free months (promo code or given by OwnersMarket), with an end date */}
                  {(listing.status === 'live' || listing.status === 'paused') && listing.paymentStatus === 'complimentary_launch' && listing.complimentaryUntil && (() => {
                    const endsSoon = new Date(listing.complimentaryUntil).getTime() - Date.now() < 7 * 86400000;
                    return (
                      <div className={`px-5 py-3 border-t text-xs flex items-center justify-between gap-3 flex-wrap ${
                        endsSoon ? 'bg-amber-50 border-amber-200 text-amber-950' : 'bg-emerald-50 border-emerald-100 text-emerald-950'
                      }`}>
                        <div>
                          {endsSoon ? (
                            <span>
                              <strong>Your free period ends {fmtDate(listing.complimentaryUntil)}.</strong> Activate now to keep your listing up after
                              that: $24.99 a month, and you won’t be charged before {fmtDate(listing.complimentaryUntil)}. If you do nothing, it’s
                              hidden from buyers but not deleted.
                            </span>
                          ) : (
                            <span>
                              <strong>Free until {fmtDate(listing.complimentaryUntil)}.</strong> No card needed. We’ll remind you a week before it ends.
                            </span>
                          )}
                        </div>
                        <button
                          onClick={() => void handleActivate(listing.id)}
                          disabled={checkoutBusy !== null}
                          aria-busy={checkoutBusy === listing.id}
                          className={`px-3 py-1.5 font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer min-h-[44px] disabled:opacity-80 disabled:cursor-wait ${
                            endsSoon ? 'bg-emerald-700 hover:bg-emerald-800 text-white' : 'bg-white hover:bg-emerald-100 text-emerald-900 border border-emerald-200'
                          }`}
                        >
                          {checkoutBusy === listing.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> : <CreditCard className="w-3.5 h-3.5" />}
                          <span>{checkoutBusy === listing.id ? 'Opening secure checkout…' : endsSoon ? 'Activate listing' : 'Activate early'}</span>
                        </button>
                      </div>
                    );
                  })()}

                  {/* Billing */}
                  {(listing.status === 'live' || listing.status === 'paused') && listing.paymentStatus !== 'complimentary_launch' && (
                    <div className={`px-5 py-3 border-t text-xs flex items-center justify-between gap-3 flex-wrap ${
                      listing.paymentStatus === 'past_due' ? 'bg-red-50 border-red-100' : 'bg-white border-slate-100'
                    }`}>
                      <div className="text-slate-700">
                        {(listing.paymentStatus === 'unpaid' || listing.paymentStatus === 'canceled' || !listing.paymentStatus) && (
                          <span>Approved. Activate your listing to publish it to buyers: <strong>$24.99 CAD / month</strong>, cancel any time.</span>
                        )}
                        {listing.paymentStatus === 'active' && !listing.cancelAtPeriodEnd && (
                          <span>Subscription active{listing.nextBillingAt ? `, renews ${fmtDate(listing.nextBillingAt)}` : ''}.</span>
                        )}
                        {listing.paymentStatus === 'active' && listing.cancelAtPeriodEnd && (
                          <span>Cancelled. Your listing stays live until <strong>{fmtDate(listing.nextBillingAt)}</strong>, then comes down.</span>
                        )}
                        {listing.paymentStatus === 'past_due' && (
                          <span className="text-red-800 font-medium">Payment failed. Update your card now or your listing will be hidden from buyers within 24 hours.</span>
                        )}
                      </div>
                      {(listing.paymentStatus === 'unpaid' || listing.paymentStatus === 'canceled' || !listing.paymentStatus) ? (
                        <button
                          onClick={() => void handleActivate(listing.id)}
                          disabled={checkoutBusy !== null}
                          aria-busy={checkoutBusy === listing.id}
                          className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-80 disabled:cursor-wait text-white font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer min-h-[44px]"
                        >
                          {checkoutBusy === listing.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                          ) : (
                            <CreditCard className="w-3.5 h-3.5" />
                          )}
                          <span>{checkoutBusy === listing.id ? 'Opening secure checkout…' : 'Activate listing'}</span>
                        </button>
                      ) : (
                        <button
                          onClick={handleBilling}
                          className="px-3 py-1.5 bg-white hover:bg-slate-100 text-slate-700 font-medium rounded-lg border border-slate-200 flex items-center gap-1.5 cursor-pointer min-h-[44px]"
                        >
                          <CreditCard className="w-3.5 h-3.5 text-slate-500" />
                          <span>Manage billing</span>
                        </button>
                      )}
                      {(listing.paymentStatus === 'unpaid' || listing.paymentStatus === 'canceled' || !listing.paymentStatus) && (
                        <div className="w-full">
                          <PromoCodeBox listingId={listing.id} onDone={showToast} />
                        </div>
                      )}
                    </div>
                  )}

                  {/* Paid listing waiting for review (after edits) or sent back for changes */}
                  {['in_review', 'rejected', 'draft'].includes(listing.status) && ['active', 'past_due'].includes(listing.paymentStatus ?? '') && (
                    <div className="px-5 py-3 border-t border-slate-100 bg-white text-xs flex items-center justify-between gap-3 flex-wrap">
                      <div className="text-slate-700">
                        {listing.cancelAtPeriodEnd
                          ? <span>Subscription cancelled. It ends on <strong>{fmtDate(listing.nextBillingAt)}</strong>.</span>
                          : <span>Your subscription is still active. The listing is hidden from buyers until it’s approved.</span>}
                      </div>
                      <button
                        onClick={handleBilling}
                        className="px-3 py-1.5 bg-white hover:bg-slate-100 text-slate-700 font-medium rounded-lg border border-slate-200 flex items-center gap-1.5 cursor-pointer min-h-[44px]"
                      >
                        <CreditCard className="w-3.5 h-3.5 text-slate-500" />
                        <span>Manage billing</span>
                      </button>
                    </div>
                  )}

                  {/* Share the listing: ready-made posts, share buttons, weekly reminder (live listings only) */}
                  {isListingLive(listing) && <PromoteListing listing={listing} />}

                  {/* Printable for-sale signs (live listings only) */}
                  {isListingLive(listing) && (
                    <div className="px-5 py-4 border-t border-slate-100 bg-white text-xs space-y-2.5">
                      <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                        <Printer className="w-4 h-4 text-emerald-700" aria-hidden="true" />
                        <span>Print materials</span>
                      </div>
                      <p className="text-slate-600 leading-relaxed">
                        Free to download. Each has a QR code that opens this listing so people can see every photo and book a viewing.
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {([
                          ['lawn', 'Lawn sign (24 × 18 in)'],
                          ['window', 'Window sign (Letter)'],
                        ] as const).map(([kind, label]) => (
                          <button
                            key={kind}
                            onClick={() => handleDownloadSign(listing.id, kind)}
                            disabled={signBusy !== null}
                            className="px-3 py-1.5 bg-white hover:bg-slate-100 disabled:opacity-60 text-slate-800 font-semibold rounded-lg border border-slate-300 flex items-center gap-1.5 cursor-pointer min-h-[44px]"
                          >
                            <Download className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                            <span>{signBusy === `${listing.id}:${kind}` ? 'Making your sign…' : label}</span>
                          </button>
                        ))}
                        <button
                          onClick={() => setSheetListing(listing)}
                          className="px-3 py-1.5 bg-white hover:bg-slate-100 text-slate-800 font-semibold rounded-lg border border-slate-300 flex items-center gap-1.5 cursor-pointer min-h-[44px]"
                        >
                          <Printer className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                          <span>Feature sheet (letter)</span>
                        </button>
                      </div>
                      <p className="text-slate-500 leading-relaxed">
                        Print the lawn sign at a print shop as an 18 × 24 in coroplast (plastic) sign with a wire stake; paper won’t last outside. Print the window sign and feature sheets at home. Place your sign on your own property, check your city’s and strata’s sign rules, and take it down when your home sells.
                      </p>
                    </div>
                  )}

                  {/* Step-by-step selling checklist */}
                  {listing.status !== 'sold' && (
                    <SellerChecklist listingId={listing.id} userId={activeUser.id} onNavigate={(tab) => onNavigate(tab)} />
                  )}

                  {/* Actions Toolbar (kept at the bottom of the card) */}
                  <div className="mt-auto px-5 py-3 bg-slate-50 border-t border-slate-100 flex items-center justify-between gap-2 flex-wrap text-xs">
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => onNavigate('detail', listing.id)}
                        className="px-3 py-1.5 bg-white hover:bg-slate-100 text-slate-700 font-medium rounded-lg border border-slate-200 flex items-center gap-1.5 cursor-pointer min-h-[44px]"
                      >
                        <ExternalLink className="w-3.5 h-3.5 text-slate-500" />
                        <span>Preview</span>
                      </button>

                      <button
                        onClick={() => onEditListing(listing)}
                        className="px-3 py-1.5 bg-white hover:bg-slate-100 text-slate-700 font-medium rounded-lg border border-slate-200 flex items-center gap-1.5 cursor-pointer min-h-[44px]"
                      >
                        <Edit3 className="w-3.5 h-3.5 text-slate-500" />
                        <span>Edit</span>
                      </button>
                    </div>

                    <div className="flex items-center gap-2">
                      {listing.status !== 'sold' && (
                        <>
                          {!listing.adminHold && <button
                            onClick={() => handleTogglePause(listing.id, listing.status)}
                            className="px-3 py-1.5 bg-white hover:bg-slate-100 text-slate-700 font-medium rounded-lg border border-slate-200 flex items-center gap-1.5 cursor-pointer min-h-[44px]"
                            title={listing.status === 'live' ? 'Hide from buyers' : 'Make live'}
                          >
                            {listing.status === 'live' ? (
                              <>
                                <Pause className="w-3.5 h-3.5 text-slate-500" />
                                <span>Pause</span>
                              </>
                            ) : (
                              <>
                                <Play className="w-3.5 h-3.5 text-emerald-700" />
                                <span>Unpause</span>
                              </>
                            )}
                          </button>}

                          <button
                            onClick={() => handleMarkSold(listing.id)}
                            className="px-3 py-1.5 bg-purple-50 hover:bg-purple-100 text-purple-900 font-semibold rounded-lg border border-purple-200 flex items-center gap-1.5 cursor-pointer min-h-[44px]"
                          >
                            <Trophy className="w-3.5 h-3.5 text-purple-700" />
                            <span>Mark sold</span>
                          </button>
                        </>
                      )}

                      <button
                        onClick={() => handleDelete(listing.id)}
                        className="p-2 text-slate-500 hover:text-rose-600 rounded-lg min-h-[44px] min-w-[44px] flex items-center justify-center cursor-pointer"
                        title="Delete listing"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: Viewing Requests */}
      {activeTab === 'viewings' && (
        <div className="space-y-4">
          {myViewings.length === 0 && myRequests.length === 0 && (
            <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center max-w-md mx-auto space-y-3">
              <Calendar className="w-10 h-10 text-slate-500 mx-auto" />
              <h3 className="text-lg font-bold text-slate-900">No viewings yet</h3>
              <p className="text-xs text-slate-500">
                Requests from buyers for your homes will appear here, and so will the viewings you ask for on other homes.
              </p>
            </div>
          )}

          {myViewings.length > 0 && (
            <div className="space-y-3">
              <h2 className="text-sm font-bold text-slate-900">Requests for your homes</h2>
              {myViewings.map((viewing) => (
                <div
                  key={viewing.id}
                  className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
                    <div>
                      <div className="text-sm font-bold text-slate-900">
                        {viewing.buyerName} ({viewing.buyerEmail} · {viewing.buyerPhone})
                      </div>
                      <div className="text-xs text-slate-500">{viewing.listingAddress}</div>
                    </div>

                    <div className="flex items-center gap-2">
                      <span
                        className={`text-[13px] font-bold px-2 py-0.5 rounded-full  ${
                          viewing.status === 'confirmed'
                            ? 'bg-emerald-100 text-emerald-900'
                            : viewing.status === 'declined'
                            ? 'bg-rose-100 text-rose-900'
                            : 'bg-amber-100 text-amber-900'
                        }`}
                      >
                        {viewing.status.charAt(0).toUpperCase() + viewing.status.slice(1)}
                      </span>
                      <span className="text-xs text-slate-500">
                        Requested {new Date(viewing.createdAt).toLocaleDateString()}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                    <div className="p-3 bg-slate-50 rounded-xl space-y-1">
                      <div className="font-semibold text-slate-700">Requested appointment time:</div>
                      <div className="text-sm font-bold text-slate-900">
                        {viewing.preferredDate} ({viewing.preferredTimeSlot.toUpperCase()})
                      </div>
                    </div>

                    {viewing.notes && (
                      <div className="p-3 bg-slate-50 rounded-xl space-y-1">
                        <div className="font-semibold text-slate-700">Buyer notes:</div>
                        <div className="text-slate-600 italic whitespace-pre-wrap">"{viewing.notes}"</div>
                      </div>
                    )}
                  </div>

                  {/* Actions for seller */}
                  {viewing.status === 'pending' && (
                    <div className="pt-2 flex items-center justify-end gap-2">
                      <button
                        onClick={() => handleViewingStatus(viewing.id, 'declined')}
                        className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-rose-700 rounded-xl min-h-[44px]"
                      >
                        Decline
                      </button>
                      <button
                        onClick={() => handleViewingStatus(viewing.id, 'confirmed')}
                        className="px-5 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold rounded-xl min-h-[44px] shadow-sm flex items-center gap-1.5"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Confirm viewing and share the address</span>
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {myRequests.length > 0 && (
            <div className="space-y-3">
              <h2 className="text-sm font-bold text-slate-900">Viewings you asked for</h2>
              {myRequests.map((v) => {
                const chip =
                  v.status === 'confirmed'
                    ? { text: 'Confirmed ✓', cls: 'bg-emerald-100 text-emerald-900' }
                    : v.status === 'declined'
                    ? { text: 'Declined / cancelled', cls: 'bg-rose-100 text-rose-900' }
                    : v.status === 'rescheduled'
                    ? { text: 'Updated by homeowner', cls: 'bg-sky-100 text-sky-900' }
                    : v.status === 'completed'
                    ? { text: 'Completed', cls: 'bg-slate-200 text-slate-800' }
                    : { text: 'Waiting for homeowner', cls: 'bg-amber-100 text-amber-900' };
                return (
                  <div key={v.id} className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <div className="text-sm font-bold text-slate-900">{v.listingTitle}</div>
                        <div className="text-xs text-slate-500">{v.listingAddress}</div>
                      </div>
                      <span className={`self-start text-[13px] font-bold px-2.5 py-1 rounded-full  ${chip.cls}`}>
                        {chip.text}
                      </span>
                    </div>
                    <div className="p-3 bg-slate-50 rounded-xl text-sm font-bold text-slate-900">
                      {v.preferredDate} ({v.preferredTimeSlot.toUpperCase()})
                    </div>
                    {v.status === 'confirmed' && (
                      <p className="text-xs text-emerald-900 bg-emerald-50 border border-emerald-100 rounded-xl p-3">
                        The homeowner confirmed this viewing. The exact address is shown above and on the listing page.
                      </p>
                    )}
                    {v.status === 'declined' && (
                      <p className="text-xs text-rose-900 bg-rose-50 border border-rose-100 rounded-xl p-3">
                        This request was declined or cancelled. You can request another time or send a message from the listing page.
                      </p>
                    )}
                    <div className="flex items-center justify-end gap-2">
                      <button
                        onClick={() => onNavigate('detail', v.listingId)}
                        className="px-3 py-2 text-xs font-semibold text-emerald-800 hover:underline min-h-[40px] cursor-pointer"
                      >
                        View listing
                      </button>
                      {(v.status === 'pending' || v.status === 'confirmed') && (
                        <button
                          onClick={() => {
                            if (confirm('Cancel this viewing request?')) handleViewingStatus(v.id, 'declined');
                          }}
                          className="px-3 py-2 text-xs font-semibold text-rose-700 border border-rose-200 hover:bg-rose-50 rounded-xl min-h-[40px] cursor-pointer"
                        >
                          Cancel request
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: Messages Inbox */}
      {activeTab === 'messages' && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm grid grid-cols-1 md:grid-cols-12 min-h-[500px]">
          {/* Threads list (4 cols) */}
          <div className="md:col-span-4 border-r border-slate-200 overflow-y-auto max-h-[600px] divide-y divide-slate-100">
            {threads.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No conversations yet. Messages you send or receive about a home will appear here.
              </div>
            ) : (
              threads.map((thread) => (
                <button
                  key={thread.id}
                  onClick={() => setSelectedThreadId(thread.id)}
                  className={`w-full text-left p-4 transition-colors cursor-pointer block ${
                    activeThread?.id === thread.id ? 'bg-emerald-50/60' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex justify-between items-baseline mb-1">
                    <span className="font-bold text-sm text-slate-900 truncate flex items-center gap-1.5">
                      {thread.unreadCount > 0 && <span className="w-2 h-2 rounded-full bg-rose-600 shrink-0" aria-label="Unread" />}
                      {otherName(thread)}
                      {thread.isAdminThread && thread.buyerId !== activeUser.id && (
                        <span className="text-[13px] font-bold bg-amber-200 text-amber-950 px-1.5 py-0.5 rounded">OwnersMarket</span>
                      )}
                    </span>
                    <span className="text-[13px] text-slate-500">
                      {new Date(thread.updatedAt).toLocaleDateString([], { month: 'short', day: 'numeric' })}
                    </span>
                  </div>
                  <div className="text-xs text-slate-600 truncate font-medium">
                    {thread.listingTitle}
                  </div>
                  <div className="text-xs text-slate-500 truncate mt-1">
                    {thread.messages[thread.messages.length - 1]?.content || 'Started chat'}
                  </div>
                </button>
              ))
            )}
          </div>

          {/* Thread messages & reply view (8 cols) */}
          <div className="md:col-span-8 flex flex-col justify-between h-[600px] bg-slate-50/40">
            {activeThread ? (
              <>
                {/* Thread Header */}
                <div className="p-4 bg-white border-b border-slate-200 flex items-center justify-between">
                  <div>
                    <div className="font-bold text-sm text-slate-900">{otherName(activeThread)}</div>
                    <div className="text-xs text-slate-500">
                      About: {activeThread.listingTitle}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {!activeThread.isAdminThread && (
                      <ConversationSafetyActions
                        conversationId={activeThread.id}
                        otherUserId={otherId(activeThread)}
                        otherName={otherName(activeThread)}
                        onDone={showToast}
                      />
                    )}
                    <button
                      onClick={() => onNavigate('detail', activeThread.listingId)}
                      className="text-xs text-emerald-800 hover:underline font-medium"
                    >
                      View listing
                    </button>
                  </div>
                </div>

                {!activeThread.isAdminThread && <ScamWarning />}

                {/* Messages Body */}
                <div className="flex-1 p-4 overflow-y-auto space-y-3">
                  {activeThread.messages.map((msg) => {
                    const isSellerMe = msg.senderId === activeUser.id;
                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${isSellerMe ? 'items-end' : 'items-start'}`}
                      >
                        <div className="text-[13px] text-slate-500 mb-0.5 px-1">
                          {msg.senderName} · {new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </div>
                        <div
                          className={`max-w-[75%] rounded-2xl px-4 py-2 text-sm shadow-sm leading-relaxed whitespace-pre-wrap break-words ${
                            isSellerMe
                              ? 'bg-emerald-700 text-white rounded-br-none'
                              : 'bg-white text-slate-900 border border-slate-200 rounded-bl-none'
                          }`}
                        >
                          {msg.content}
                        </div>
                        {isSellerMe && msg.held && <HeldMessageNote />}
                      </div>
                    );
                  })}
                </div>

                {/* Reply Input Form */}
                {replySuspended || replyBlocked ? (
                  <MessagingBlockedNotice kind={replySuspended ? 'suspended' : 'blocked'} otherName={otherName(activeThread)} />
                ) : (
                <>
                {replyLink && (
                  <p role="alert" className="px-4 pt-2 bg-white border-t border-slate-200 text-[13px] text-rose-700">
                    {linkBlockedMessage(replyLink)}
                  </p>
                )}
                <form
                  onSubmit={(e) => handleSendReply(e, activeThread)}
                  className={`p-3 bg-white flex items-center gap-2 ${replyLink ? '' : 'border-t border-slate-200'}`}
                >
                  <input
                    type="text"
                    placeholder={`Reply to ${otherName(activeThread)}...`}
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    className="flex-1 px-4 py-2.5 bg-slate-100 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-700 focus:bg-white"
                  />
                  <button
                    type="submit"
                    disabled={!replyText.trim() || !!replyLink}
                    className="px-4 py-2.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 text-white font-semibold text-sm rounded-xl min-h-[44px] flex items-center gap-1.5"
                  >
                    <Send className="w-4 h-4" />
                    <span>Send</span>
                  </button>
                </form>
                </>
                )}
              </>
            ) : (
              <div className="h-full flex items-center justify-center text-slate-500 text-xs">
                Select a conversation thread to view messages
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
