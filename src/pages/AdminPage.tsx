import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { ConversationThread, Listing, ListingReport, ListingStatus, UserProfile } from '../types/listing';
import { isListingLive } from '../types/listing';
import { ADMIN_DISPLAY_NAME, db, type AdminUserRow } from '../lib/db';
import { formatCAD } from '../lib/commissionCalc';
import { AdminPromotions } from '../components/AdminPromotions';
import { AdminSafety } from '../components/AdminSafety';
import { AdminShare } from '../components/AdminShare';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  Minus,
  Plus,
  Flag,
  Home,
  LayoutDashboard,
  MessageSquare,
  Pause,
  Gift,
  Play,
  Search,
  Ticket,
  Send,
  Share2,
  ShieldCheck,
  ShieldAlert,
  Ban,
  Pencil,
  Trash2,
  Users,
  X,
} from 'lucide-react';

interface AdminPageProps {
  activeUser: UserProfile;
  onNavigate: (tab: string, listingId?: string) => void;
  /** Open a listing in the listing form to fix it for its owner. */
  onEditListing?: (listing: Listing) => void;
}

type AdminTab = 'overview' | 'listings' | 'share' | 'review' | 'people' | 'messages' | 'reports' | 'safety' | 'promotions';

/** What the admin is about to do, shown in the dialog. */
/** "Feb 11, 2027" */
const shortDate = (d: string | Date) =>
  new Date(d).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric' });
const addMonths = (n: number) => {
  const d = new Date();
  d.setMonth(d.getMonth() + n);
  return d;
};

type Pending =
  | { kind: 'pause'; listing: Listing }
  | { kind: 'takedown'; listing: Listing; reportId?: string }
  | { kind: 'reject'; listing: Listing }
  | { kind: 'rejectEdit'; listing: Listing }
  | { kind: 'delete'; listing: Listing }
  | { kind: 'message'; listing: Listing }
  | { kind: 'free'; listing: Listing }
  | { kind: 'endfree'; listing: Listing }
  | { kind: 'views'; listing: Listing };

const STATUS_LABEL: Record<ListingStatus, string> = {
  draft: 'Draft',
  in_review: 'In review',
  live: 'Up',
  paused: 'Paused',
  sold: 'Sold',
  rejected: 'Needs changes',
} as Record<ListingStatus, string>;

const STATUS_STYLE: Record<string, string> = {
  live: 'bg-emerald-100 text-emerald-900',
  paused: 'bg-amber-100 text-amber-900',
  in_review: 'bg-sky-100 text-sky-900',
  rejected: 'bg-rose-100 text-rose-900',
  sold: 'bg-slate-200 text-slate-800',
  draft: 'bg-slate-100 text-slate-600',
};

const BILLING_LABEL: Record<string, string> = {
  active: 'Paying',
  past_due: 'Payment failed',
  complimentary_launch: 'Free · not paid',
  unpaid: 'Not activated',
  canceled: 'Cancelled',
};

const fmtDate = (iso?: string) =>
  iso ? new Date(iso).toLocaleDateString('en-CA', { year: 'numeric', month: 'short', day: 'numeric' }) : '—';

const isPaying = (l: Listing) => ['active', 'past_due'].includes(l.paymentStatus ?? '') && !l.cancelAtPeriodEnd;

export const AdminPage: React.FC<AdminPageProps> = ({ activeUser, onNavigate, onEditListing }) => {
  const [tab, setTab] = useState<AdminTab>('overview');
  const [listings, setListings] = useState<Listing[]>([]);
  const [reports, setReports] = useState<ListingReport[]>([]);
  const [threads, setThreads] = useState<ConversationThread[]>([]);
  const [otherThreads, setOtherThreads] = useState<ConversationThread[]>([]);
  const [msgView, setMsgView] = useState<'mine' | 'others'>('mine');
  const [otherId, setOtherId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [people, setPeople] = useState<AdminUserRow[]>([]);
  const [peopleError, setPeopleError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; bad?: boolean } | null>(null);

  const [pending, setPending] = useState<Pending | null>(null);
  const [text, setText] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [freeMonths, setFreeMonths] = useState(3);
  const [newViews, setNewViews] = useState('0');
  const [busy, setBusy] = useState(false);

  // Listings tab filters
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ListingStatus | 'held' | 'free'>('all');
  const [ownerFilter, setOwnerFilter] = useState<AdminUserRow | null>(null);
  const [peopleQuery, setPeopleQuery] = useState('');

  // Messages tab
  const [threadId, setThreadId] = useState<string | null>(null);
  const [reply, setReply] = useState('');

  useEffect(() => {
    const load = () => {
      // Everyone's listings except the admin's own drafts are what we manage
      setListings(db.getListings());
      setReports(db.getReports());
      setThreads(db.getThreads());
      setOtherThreads(db.getOtherThreads());
    };
    load();
    void db.refresh();
    const unsub = db.subscribe(load);
    return unsub;
  }, [activeUser.id, activeUser.role]);

  const loadPeople = () => {
    db.adminLoadUsers()
      .then((rows) => {
        setPeople(rows);
        setPeopleError(null);
      })
      .catch((e) => setPeopleError(e?.message || 'Could not load accounts.'));
  };
  useEffect(loadPeople, []);

  // Accounts an admin stopped from messaging (Safety tab, People tab)
  const [suspendedIds, setSuspendedIds] = useState<Set<string>>(new Set());
  const loadSuspended = () => void db.adminLoadSuspendedIds().then(setSuspendedIds);
  useEffect(loadSuspended, []);

  const flash = (t: string, bad = false) => {
    setNotice({ text: t, bad });
    setTimeout(() => setNotice(null), 4500);
  };

  const run = async (action: () => Promise<void>, success: string) => {
    setBusy(true);
    try {
      await action();
      flash(success);
      return true;
    } catch (err: any) {
      flash(err?.message || 'Something went wrong.', true);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const open = (p: Pending) => {
    setPending(p);
    if (p.kind === 'views') setNewViews(String(p.listing.viewsCount));
    setText('');
    setConfirmed(false);
  };
  const close = () => setPending(null);

  // ---------------------------------------------------------------------------
  // Numbers
  // ---------------------------------------------------------------------------
  const count = (s: ListingStatus) => listings.filter((l) => l.status === s).length;
  const reviewQueue = listings.filter((l) => l.status === 'in_review');
  // Changes to live listings: the listing stays up while these wait
  const editQueue = listings.filter((l) => l.pendingEdit?.status === 'pending' && ['live', 'paused'].includes(l.status) && !l.adminHold);
  const openReports = reports.filter((r) => r.status === 'pending');
  const adminThreads = threads.filter((t) => t.isAdminThread);
  const unreadAdmin = adminThreads.reduce((n, t) => n + t.unreadCount, 0);
  const listingCountByOwner = useMemo(() => {
    const m = new Map<string, number>();
    listings.forEach((l) => m.set(l.userId, (m.get(l.userId) ?? 0) + 1));
    return m;
  }, [listings]);

  // ---------------------------------------------------------------------------
  // Filtered listings
  // ---------------------------------------------------------------------------
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return listings.filter((l) => {
      if (ownerFilter && l.userId !== ownerFilter.id) return false;
      if (statusFilter === 'held' && !l.adminHold) return false;
      if (statusFilter === 'free' && l.paymentStatus !== 'complimentary_launch') return false;
      if (statusFilter !== 'all' && statusFilter !== 'held' && statusFilter !== 'free' && l.status !== statusFilter) return false;
      if (!q) return true;
      return [l.headline, l.city, l.neighborhood, l.province, l.sellerName, l.sellerEmail, l.streetAddress ?? '', l.postalCode ?? '']
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [listings, query, statusFilter, ownerFilter]);

  const filteredPeople = useMemo(() => {
    const q = peopleQuery.trim().toLowerCase();
    if (!q) return people;
    return people.filter((p) => `${p.fullName} ${p.email} ${p.phone}`.toLowerCase().includes(q));
  }, [people, peopleQuery]);

  // ---------------------------------------------------------------------------
  // Actions
  // ---------------------------------------------------------------------------
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pending || busy) return;
    const reason = text.trim();
    const { listing } = pending;

    if (pending.kind === 'delete') {
      if (!confirmed) return flash('Tick the box to confirm.', true);
      if (reason.length < 5) return flash('Give the owner a short reason (at least 5 characters).', true);
      const ok = await run(() => db.adminDeleteListing(listing.id, reason), 'Listing deleted. The owner was told why.');
      if (ok) close();
      return;
    }
    if (pending.kind === 'message') {
      if (reason.length < 2) return flash('Write a message first.', true);
      setBusy(true);
      try {
        const id = await db.adminMessageSeller(listing.id, reason);
        flash(`Message sent to ${listing.sellerName} as ${ADMIN_DISPLAY_NAME}.`);
        setThreadId(id);
        close();
      } catch (err: any) {
        flash(err?.message || 'Could not send.', true);
      } finally {
        setBusy(false);
      }
      return;
    }
    if (pending.kind === 'free' || pending.kind === 'endfree') {
      const free = pending.kind === 'free';
      const ok = await run(
        async () => {
          await db.adminGiveFreeMonths(listing.id, free ? freeMonths : 0);
          if (reason) await db.adminMessageSeller(listing.id, reason);
        },
        free
          ? `“${listing.headline}” is showing to buyers, free for ${freeMonths} ${freeMonths === 1 ? 'month' : 'months'}. ${listing.sellerName} was told the end date.`
          : `Free listing ended. “${listing.headline}” is hidden until the owner activates it.`,
      );
      if (ok) close();
      return;
    }
    if (pending.kind === 'views') {
      const n = Number(newViews);
      if (!Number.isInteger(n) || n < 0) return flash('Enter a whole number, 0 or more.', true);
      const ok = await run(() => db.adminSetViews(listing.id, n), `Views for “${listing.headline}” set to ${n.toLocaleString('en-CA')}.`);
      if (ok) close();
      return;
    }
    if (reason.length < 5) return flash('Give the owner a reason they can act on (at least 5 characters).', true);

    let ok = false;
    if (pending.kind === 'pause') {
      ok = await run(() => db.adminPauseListing(listing.id, reason), 'Listing paused. The owner sees your reason and can’t put it back up.');
    } else if (pending.kind === 'reject') {
      ok = await run(() => db.rejectListing(listing.id, reason), 'Sent back to the owner with your reason.');
    } else if (pending.kind === 'rejectEdit') {
      ok = await run(() => db.rejectListingEdit(listing.id, reason), 'Changes sent back. The live listing stays as it was.');
    } else if (pending.kind === 'takedown') {
      const reportId = pending.reportId;
      ok = await run(async () => {
        await db.takeDownListing(listing.id, reason);
        if (reportId) await db.resolveReport(reportId, 'resolved');
      }, 'Listing taken down. The owner must fix it and resubmit. Billing ends at the close of the paid month.');
    }
    if (ok) close();
  };

  const resume = (l: Listing) =>
    void run(() => db.adminResumeListing(l.id), 'Listing is back up. The owner has been told.');

  const approveEdit = (l: Listing) =>
    void run(() => db.approveListingEdit(l.id), 'Changes approved. Buyers now see the new version.');

  const approve = (l: Listing) =>
    void run(() => db.approveListing(l.id), 'Approved. The owner can now activate it to publish.');

  const sendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    const t = adminThreads.find((x) => x.id === activeThreadId);
    if (!t || !reply.trim()) return;
    const ok = await run(() => db.replyToThread(t.id, reply.trim()), 'Sent.');
    if (ok) setReply('');
  };

  // ---------------------------------------------------------------------------
  // Messages
  // ---------------------------------------------------------------------------
  const activeThreadId = threadId && adminThreads.some((t) => t.id === threadId) ? threadId : adminThreads[0]?.id ?? null;
  const activeThread = adminThreads.find((t) => t.id === activeThreadId);
  const otherThread = otherThreads.find((t) => t.id === otherId) ?? otherThreads[0];
  const chatEnd = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (tab === 'messages' && msgView === 'mine' && activeThread && activeThread.unreadCount > 0) void db.markThreadRead(activeThread.id);
    chatEnd.current?.scrollIntoView({ block: 'nearest' });
  }, [tab, activeThread?.id, activeThread?.messages.length]);

  // ---------------------------------------------------------------------------
  // Pieces
  // ---------------------------------------------------------------------------
  const heldCount = otherThreads.reduce((n, t) => n + t.messages.filter((m) => m.held).length, 0);
  const tabs: { id: AdminTab; label: string; icon: React.ReactNode; badge?: number }[] = [
    { id: 'overview', label: 'Overview', icon: <LayoutDashboard className="w-4 h-4" /> },
    { id: 'listings', label: 'All listings', icon: <Home className="w-4 h-4" />, badge: listings.length },
    { id: 'share', label: 'Share', icon: <Share2 className="w-4 h-4" /> },
    { id: 'review', label: 'Review queue', icon: <ShieldCheck className="w-4 h-4" />, badge: reviewQueue.length + editQueue.length },
    { id: 'people', label: 'People', icon: <Users className="w-4 h-4" />, badge: people.length },
    { id: 'messages', label: 'Messages', icon: <MessageSquare className="w-4 h-4" />, badge: unreadAdmin },
    { id: 'reports', label: 'Reports', icon: <Flag className="w-4 h-4" />, badge: openReports.length },
    { id: 'safety', label: 'Safety', icon: <ShieldAlert className="w-4 h-4" />, badge: heldCount },
    { id: 'promotions', label: 'Promotions', icon: <Ticket className="w-4 h-4" /> },
  ];

  const StatusBadge = ({ l }: { l: Listing }) => (
    <span className="flex flex-wrap gap-1">
      <span className={`text-[11px] font-bold px-2 py-0.5 rounded ${STATUS_STYLE[l.status] ?? 'bg-slate-100'}`}>
        {STATUS_LABEL[l.status] ?? l.status}
      </span>
      {l.adminHold && <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-amber-300 text-amber-950">Paused by admin</span>}
      {l.paymentStatus === 'complimentary_launch' && (
        <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-amber-100 text-amber-900 ring-1 ring-amber-300" title="Showing to buyers without payment. OwnersMarket collects nothing for it.">
          {l.complimentaryUntil ? `Free until ${shortDate(l.complimentaryUntil)}` : 'Free · not paid'}
        </span>
      )}
      {l.status === 'live' && !isListingLive(l) && (
        <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-600">Hidden: not paid</span>
      )}
    </span>
  );

  const ActionButton = ({
    onClick,
    children,
    tone = 'plain',
    title,
  }: {
    onClick: () => void;
    children: React.ReactNode;
    tone?: 'plain' | 'danger' | 'primary';
    title?: string;
  }) => (
    <button
      type="button"
      title={title}
      disabled={busy}
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg min-h-[40px] cursor-pointer disabled:opacity-50 ${
        tone === 'danger'
          ? 'text-rose-700 border border-rose-200 hover:bg-rose-50'
          : tone === 'primary'
            ? 'bg-emerald-700 hover:bg-emerald-800 text-white'
            : 'text-slate-700 border border-slate-200 hover:bg-slate-50'
      }`}
    >
      {children}
    </button>
  );

  const ListingActions = ({ l }: { l: Listing }) => {
    const mine = l.userId === activeUser.id;
    return (
      <div className="flex flex-wrap gap-2">
        <ActionButton onClick={() => onNavigate('detail', l.id)}>
          <Eye className="w-3.5 h-3.5" /> View
        </ActionButton>
        {onEditListing && l.status !== 'sold' && (
          <ActionButton onClick={() => onEditListing(l)} title={mine ? 'Edit your listing' : `Fix this listing for ${l.sellerName}`}>
            <Pencil className="w-3.5 h-3.5" /> Edit listing
          </ActionButton>
        )}
        {!mine && (
          <ActionButton onClick={() => open({ kind: 'message', listing: l })}>
            <MessageSquare className="w-3.5 h-3.5" /> Message owner
          </ActionButton>
        )}
        {l.status === 'in_review' && (
          <>
            <ActionButton tone="primary" onClick={() => approve(l)}>
              <CheckCircle2 className="w-3.5 h-3.5" /> Approve
            </ActionButton>
            <ActionButton tone="danger" onClick={() => open({ kind: 'reject', listing: l })}>
              Send back
            </ActionButton>
          </>
        )}
        {(l.status === 'live' || (l.status === 'paused' && !l.adminHold)) && (
          <ActionButton onClick={() => open({ kind: 'pause', listing: l })}>
            <Pause className="w-3.5 h-3.5" /> Pause
          </ActionButton>
        )}
        {l.status === 'paused' && l.adminHold && (
          <ActionButton tone="primary" onClick={() => resume(l)}>
            <Play className="w-3.5 h-3.5" /> Resume
          </ActionButton>
        )}
        {l.status === 'live' && !l.adminHold && ['unpaid', 'canceled', undefined].includes(l.paymentStatus) && (
          <ActionButton onClick={() => open({ kind: 'free', listing: l })} title="Show it to buyers free for a few months">
            <Gift className="w-3.5 h-3.5" /> Give free months
          </ActionButton>
        )}
        {l.paymentStatus === 'complimentary_launch' && (
          <ActionButton onClick={() => open({ kind: 'endfree', listing: l })}>
            End free listing
          </ActionButton>
        )}
        {['live', 'paused'].includes(l.status) && (
          <ActionButton tone="danger" onClick={() => open({ kind: 'takedown', listing: l })}>
            Take down
          </ActionButton>
        )}
        <ActionButton onClick={() => open({ kind: 'views', listing: l })}>
          <Eye className="w-3.5 h-3.5" /> Edit views
        </ActionButton>
        <ActionButton tone="danger" onClick={() => open({ kind: 'delete', listing: l })}>
          <Trash2 className="w-3.5 h-3.5" /> Delete
        </ActionButton>
      </div>
    );
  };

  const ListingRow = ({ l }: { l: Listing }) => {
    const cover = l.photos[0];
    return (
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col md:flex-row gap-4">
        <div className="w-full md:w-36 aspect-[4/3] md:aspect-auto md:h-24 shrink-0 rounded-lg overflow-hidden bg-slate-100">
          {cover && <img src={cover.thumbnailUrl || cover.url} alt="" className="w-full h-full object-cover" loading="lazy" />}
        </div>
        <div className="flex-1 min-w-0 space-y-2">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <StatusBadge l={l} />
              <h3 className="font-bold text-slate-900 mt-1 truncate">{l.headline || 'Untitled listing'}</h3>
              <div className="text-xs text-slate-600">
                {l.streetAddress ? `${l.streetAddress}${l.unitNumber ? ` #${l.unitNumber}` : ''}, ` : ''}
                {l.neighborhood ? `${l.neighborhood}, ` : ''}
                {l.city}, {l.province}
              </div>
            </div>
            <div className="text-right">
              <div className="font-extrabold text-slate-900 tabular-nums">{formatCAD(l.price)}</div>
              <div className="text-[11px] text-slate-500">{BILLING_LABEL[l.paymentStatus ?? 'unpaid'] ?? l.paymentStatus}</div>
            </div>
          </div>
          <div className="text-xs text-slate-600 flex flex-wrap gap-x-4 gap-y-1">
            <span>
              <strong className="text-slate-800">Owner:</strong> {l.sellerName}
              {l.sellerEmail ? ` · ${l.sellerEmail}` : ''}
              {l.sellerPhone ? ` · ${l.sellerPhone}` : ''}
            </span>
            <span>Created {fmtDate(l.createdAt)}</span>
            <span>
              {l.viewsCount} views · {l.savesCount} saves · {l.inquiriesCount} inquiries
            </span>
          </div>
          {l.reviewNotes && ['paused', 'rejected'].includes(l.status) && (
            <div className="text-xs bg-amber-50 border border-amber-200 text-amber-900 rounded-lg px-3 py-2">
              <strong>Note to owner:</strong> {l.reviewNotes}
            </div>
          )}
          <ListingActions l={l} />
        </div>
      </div>
    );
  };

  /** One listing's waiting changes: only what changed, live version next to the new one. */
  const EditReview = ({ l }: { l: Listing }) => {
    const e = l.pendingEdit!;
    const list = (a?: string[]) => (a ?? []).join(', ');
    const address = (s?: string, u?: string, pc?: string) => [s, u ? `#${u}` : '', pc].filter(Boolean).join(' ');
    const rows: [string, string, string][] = [
      ['Headline', l.headline, e.headline],
      ['Description', l.description, e.description],
      ['Neighbourhood', l.neighborhood, e.neighborhood],
      ['Highlights', l.neighborhoodHighlights ?? '', e.neighborhoodHighlights ?? ''],
      ['Upgrades', list(l.recentUpgrades), list(e.recentUpgrades)],
      ['Included', list(l.inclusions), list(e.inclusions)],
      ['First name shown', l.ownerFirstName ?? '', e.ownerFirstName ?? ''],
      ['What they love', l.ownerLoves ?? '', e.ownerLoves ?? ''],
      ['City', `${l.city}, ${l.province}`, `${e.city}, ${e.province}`],
      ['Address', address(l.streetAddress, l.unitNumber, l.postalCode), address(e.streetAddress, e.unitNumber, e.postalCode)],
    ];
    const changed = rows.filter(([, a, b]) => (a ?? '').trim() !== (b ?? '').trim());
    const liveUrls = new Set(l.photos.map((p) => p.url));
    const newUrls = new Set(e.photos.map((p) => p.url));
    const added = e.photos.filter((p) => !liveUrls.has(p.url));
    const removed = l.photos.filter((p) => !newUrls.has(p.url));
    const recaptioned = e.photos.filter((p) => {
      const old = l.photos.find((o) => o.url === p.url);
      return old && (old.caption ?? '') !== (p.caption ?? '');
    });
    return (
      <div className="bg-white rounded-xl border border-sky-200 p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <StatusBadge l={l} />
            <h3 className="font-bold text-slate-900 mt-1 truncate">{l.headline}</h3>
            <div className="text-xs text-slate-600">
              {l.sellerName}
              {l.sellerEmail ? ` · ${l.sellerEmail}` : ''} · changes saved {fmtDate(e.updatedAt)}
            </div>
          </div>
        </div>
        {changed.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="text-left text-slate-500">
                  <th className="py-1 pr-3 font-semibold w-28">Field</th>
                  <th className="py-1 pr-3 font-semibold">Live now</th>
                  <th className="py-1 font-semibold">Proposed</th>
                </tr>
              </thead>
              <tbody>
                {changed.map(([label, a, b]) => (
                  <tr key={label} className="border-t border-slate-100 align-top">
                    <td className="py-2 pr-3 font-semibold text-slate-800">{label}</td>
                    <td className="py-2 pr-3 text-slate-500 whitespace-pre-line max-w-[28em]">{a || '—'}</td>
                    <td className="py-2 text-slate-900 whitespace-pre-line max-w-[28em] bg-sky-50/60">{b || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {(added.length > 0 || removed.length > 0 || recaptioned.length > 0) && (
          <div className="space-y-2 text-xs">
            {added.length > 0 && (
              <div>
                <div className="font-semibold text-slate-800 mb-1">New photos ({added.length})</div>
                <div className="flex flex-wrap gap-2">
                  {added.map((p) => (
                    <a key={p.url} href={p.url} target="_blank" rel="noopener noreferrer" className="block w-28">
                      <img src={p.thumbnailUrl || p.url} alt="" className="w-28 h-20 object-cover rounded-md border border-slate-200" loading="lazy" />
                      {p.caption && <span className="block mt-0.5 text-slate-600 truncate">{p.caption}</span>}
                    </a>
                  ))}
                </div>
              </div>
            )}
            {removed.length > 0 && <div className="text-slate-700"><strong>Photos removed:</strong> {removed.length}</div>}
            {recaptioned.length > 0 && (
              <div className="text-slate-700">
                <strong>New captions:</strong> {recaptioned.map((p) => `“${p.caption ?? ''}”`).join(', ')}
              </div>
            )}
          </div>
        )}
        {changed.length === 0 && added.length === 0 && removed.length === 0 && recaptioned.length === 0 && (
          <p className="text-xs text-slate-600">Only small changes (spacing or map position). Approving is safe.</p>
        )}
        <div className="flex flex-wrap gap-2">
          <ActionButton onClick={() => onNavigate('detail', l.id)}>
            <Eye className="w-3.5 h-3.5" /> View live listing
          </ActionButton>
          <ActionButton tone="primary" onClick={() => approveEdit(l)}>
            <CheckCircle2 className="w-3.5 h-3.5" /> Approve changes
          </ActionButton>
          <ActionButton tone="danger" onClick={() => open({ kind: 'rejectEdit', listing: l })}>
            Send back
          </ActionButton>
        </div>
      </div>
    );
  };

  const Stat = ({ label, value, onClick, tone }: { label: string; value: number; onClick?: () => void; tone?: string }) => (
    <button
      type="button"
      onClick={onClick}
      className={`text-left bg-white rounded-xl border border-slate-200 p-4 hover:border-slate-400 cursor-pointer ${tone ?? ''}`}
    >
      <div className="text-3xl font-extrabold text-slate-900 tabular-nums">{value}</div>
      <div className="text-xs font-semibold text-slate-600 mt-1">{label}</div>
    </button>
  );

  const showListings = (s: typeof statusFilter) => {
    setStatusFilter(s);
    setOwnerFilter(null);
    setQuery('');
    setTab('listings');
  };

  // ---------------------------------------------------------------------------
  // Dialog text
  // ---------------------------------------------------------------------------
  const dialog = pending && (() => {
    const l = pending.listing;
    const paying = isPaying(l);
    switch (pending.kind) {
      case 'pause':
        return {
          title: `Pause “${l.headline}”`,
          body: `It's hidden from buyers right away. ${l.sellerName} sees your reason and can't put it back up; only an admin can resume it.${
            paying ? ' Their $24.99/month billing keeps running while it is paused. To stop billing, take it down or delete it instead.' : ''
          }`,
          label: 'Reason the owner will see',
          placeholder: 'e.g. Your photos include a phone number. Please message us once you’ve replaced them.',
          button: 'Pause listing',
          danger: false,
        };
      case 'rejectEdit':
        return {
          title: `Send back the changes to “${l.headline}”`,
          body: 'The listing stays live exactly as it is now. The owner sees your reason on their dashboard and can fix the changes or discard them.',
          label: 'What needs to change',
          placeholder: 'e.g. Please remove the phone number from the new description.',
          button: 'Send back changes',
          danger: true,
        };
      case 'reject':
        return {
          title: `Send back “${l.headline}”`,
          body: 'The owner sees this on their dashboard, fixes the listing and resubmits it for review.',
          label: 'What needs to change',
          placeholder: 'e.g. Please remove the phone number from the description.',
          button: 'Send back',
          danger: true,
        };
      case 'takedown':
        return {
          title: `Take down “${l.headline}”`,
          body: `It's hidden right away and sent back to ${l.sellerName} with your reason. They must fix it and resubmit for review.${
            paying ? ' Their billing ends at the close of the paid month, with no refund.' : ''
          }`,
          label: 'Reason the owner will see',
          placeholder: 'e.g. This listing breaks our listing rules because…',
          button: 'Take down',
          danger: true,
        };
      case 'delete':
        return {
          title: `Delete “${l.headline}”`,
          body: `This removes the listing, its photos, viewings and conversations for good. It can't be undone.${
            paying ? ' Its $24.99/month billing stops today, with no refund for the rest of the month.' : ''
          } ${l.sellerName} gets a notice with your reason.`,
          label: 'Reason the owner will see',
          placeholder: 'e.g. This listing was a duplicate of your other listing.',
          button: 'Delete for good',
          danger: true,
        };
      case 'free':
        return {
          title: `Give “${l.headline}” free months`,
          body: `It shows to buyers right away, free, with no card needed. ${l.sellerName} gets a notice with the end date and a reminder a week before. When the free months end, the listing is hidden (not deleted) until they tap “Activate listing” ($24.99 a month).`,
          label: `Message to ${l.sellerName} (optional)`,
          placeholder: `Hi ${l.sellerName.split(' ')[0] || 'there'}, your listing is now live on OwnersMarket, free for the next few months…`,
          button: 'Make live free',
          danger: false,
        };
      case 'endfree':
        return {
          title: `End the free listing for “${l.headline}”`,
          body: `It's hidden from buyers right away. ${l.sellerName} will see an “Activate listing” button to start paying $24.99 a month and put it back up.`,
          label: `Message to ${l.sellerName} (optional)`,
          placeholder: 'e.g. Your free period has ended. Tap “Activate listing” in your dashboard to keep it up.',
          button: 'End free listing',
          danger: true,
        };
      case 'views':
        return {
          title: `Edit views for “${l.headline}”`,
          body: `It has ${l.viewsCount.toLocaleString('en-CA')} ${l.viewsCount === 1 ? 'view' : 'views'}. Raise or lower the number below.`,
          label: '',
          placeholder: '',
          button: 'Save views',
          danger: false,
        };
      case 'message':
        return {
          title: `Message ${l.sellerName}`,
          body: `About “${l.headline}”. They'll see it in their dashboard messages from ${ADMIN_DISPLAY_NAME}, and can reply.`,
          label: 'Message',
          placeholder: `Hi ${l.sellerName.split(' ')[0] || 'there'}, this is Charles from OwnersMarket…`,
          button: 'Send message',
          danger: false,
        };
    }
  })();

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------
  return (
    <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-6 pb-20 space-y-6">
      {notice && (
        <div
          role="status"
          className={`fixed top-20 right-4 sm:right-8 z-[60] max-w-sm px-4 py-3 rounded-xl shadow-xl text-sm flex items-start gap-2 ${
            notice.bad ? 'bg-rose-700 text-white' : 'bg-slate-900 text-white'
          }`}
        >
          {notice.bad ? <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" /> : <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />}
          <span>{notice.text}</span>
        </div>
      )}

      <div className="border-b border-slate-200 pb-4">
        <div className="flex items-center gap-2 text-xs font-semibold text-amber-700">
          <ShieldCheck className="w-4 h-4" /> OwnersMarket admin
        </div>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 mt-1">Admin console</h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Manage every listing and account. Messages you send go out as {ADMIN_DISPLAY_NAME}. OwnersMarket does not verify ownership.
        </p>
      </div>

      <nav className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1" aria-label="Admin sections">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            aria-current={tab === t.id ? 'page' : undefined}
            className={`shrink-0 inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-xl cursor-pointer min-h-[44px] ${
              tab === t.id ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            {t.icon}
            {t.label}
            {!!t.badge && (
              <span className={`text-[11px] px-1.5 rounded-full ${tab === t.id ? 'bg-white/20' : 'bg-slate-200 text-slate-700'}`}>{t.badge}</span>
            )}
          </button>
        ))}
      </nav>

      {/* Overview */}
      {tab === 'promotions' && <AdminPromotions />}

      {tab === 'share' && <AdminShare listings={listings} />}

      {tab === 'safety' && (
        <AdminSafety
          otherThreads={otherThreads}
          people={people}
          onSuspensionsChanged={loadSuspended}
          onOpenConversation={(id) => {
            setTab('messages');
            setMsgView('others');
            setOtherId(id);
            setConfirmDeleteId(null);
          }}
        />
      )}

      {tab === 'overview' && (
        <div className="space-y-8">
          {(reviewQueue.length > 0 || openReports.length > 0 || unreadAdmin > 0 || heldCount > 0) && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 space-y-2">
              <div className="font-bold text-amber-950">Needs your attention</div>
              <ul className="text-sm text-amber-950 space-y-1">
                {reviewQueue.length > 0 && (
                  <li>
                    <button className="underline cursor-pointer" onClick={() => setTab('review')}>
                      {reviewQueue.length} listing{reviewQueue.length === 1 ? '' : 's'} waiting for review
                    </button>
                  </li>
                )}
                {openReports.length > 0 && (
                  <li>
                    <button className="underline cursor-pointer" onClick={() => setTab('reports')}>
                      {openReports.length} open report{openReports.length === 1 ? '' : 's'}
                    </button>
                  </li>
                )}
                {heldCount > 0 && (
                  <li>
                    <button className="underline cursor-pointer" onClick={() => setTab('safety')}>
                      {heldCount} message{heldCount === 1 ? '' : 's'} waiting for a safety check
                    </button>
                  </li>
                )}
                {unreadAdmin > 0 && (
                  <li>
                    <button className="underline cursor-pointer" onClick={() => setTab('messages')}>
                      {unreadAdmin} unread repl{unreadAdmin === 1 ? 'y' : 'ies'} from owners
                    </button>
                  </li>
                )}
              </ul>
            </div>
          )}

          <section className="space-y-3">
            <h2 className="font-bold text-slate-900">Listings</h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              <Stat label="Up for buyers" value={listings.filter((l) => isListingLive(l)).length} onClick={() => showListings('live')} />
              <Stat label="Paused" value={count('paused')} onClick={() => showListings('paused')} />
              <Stat label="In review" value={reviewQueue.length + editQueue.length} onClick={() => setTab('review')} />
              <Stat label="Needs changes" value={count('rejected')} onClick={() => showListings('rejected')} />
              <Stat label="Sold" value={count('sold')} onClick={() => showListings('sold')} />
              <Stat label="Drafts" value={count('draft')} onClick={() => showListings('draft')} />
            </div>
          </section>

          <section className="space-y-3">
            <h2 className="font-bold text-slate-900">Billing and people</h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              <Stat label="Paying listings" value={listings.filter((l) => l.paymentStatus === 'active').length} onClick={() => showListings('all')} />
              <Stat label="Payment failed" value={listings.filter((l) => l.paymentStatus === 'past_due').length} onClick={() => showListings('all')} />
              <Stat label="Free · not paid" value={listings.filter((l) => l.paymentStatus === 'complimentary_launch').length} onClick={() => showListings('free')} tone="ring-1 ring-amber-300" />
              <Stat label="Accounts" value={people.length} onClick={() => setTab('people')} />
              <Stat label="Paused by admin" value={listings.filter((l) => l.adminHold).length} onClick={() => showListings('held')} />
              <Stat label="Open reports" value={openReports.length} onClick={() => setTab('reports')} />
            </div>
            <p className="text-xs text-slate-500">
              Monthly revenue from active subscriptions: about{' '}
              <strong>{formatCAD(listings.filter((l) => l.paymentStatus === 'active').length * 24.99)}</strong>. Stripe is the source of truth for
              money; check refunds and payouts there.
            </p>
          </section>
        </div>
      )}

      {/* All listings */}
      {tab === 'listings' && (
        <div className="space-y-4">
          <div className="flex flex-col md:flex-row gap-3">
            <label className="flex-1 flex items-center gap-2 bg-white border border-slate-300 rounded-xl px-3 min-h-[44px]">
              <Search className="w-4 h-4 text-slate-500" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search headline, city, address, owner name or email"
                className="flex-1 bg-transparent outline-none text-sm py-2"
              />
            </label>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
              className="bg-white border border-slate-300 rounded-xl px-3 text-sm min-h-[44px]"
            >
              <option value="all">All statuses</option>
              <option value="live">Up</option>
              <option value="paused">Paused</option>
              <option value="held">Paused by admin</option>
              <option value="free">Free · not paid</option>
              <option value="in_review">In review</option>
              <option value="rejected">Needs changes</option>
              <option value="sold">Sold</option>
              <option value="draft">Drafts</option>
            </select>
          </div>
          {ownerFilter && (
            <div className="flex items-center gap-2 text-sm">
              <span className="bg-slate-900 text-white rounded-full pl-3 pr-1 py-1 inline-flex items-center gap-2">
                Owner: {ownerFilter.fullName || ownerFilter.email}
                <button aria-label="Clear owner filter" onClick={() => setOwnerFilter(null)} className="rounded-full hover:bg-white/20 p-1 cursor-pointer">
                  <X className="w-3.5 h-3.5" />
                </button>
              </span>
            </div>
          )}
          <div className="text-xs text-slate-500">
            Showing {filtered.length} of {listings.length} listings
          </div>
          <div className="space-y-3">
            {filtered.map((l) => (
              <ListingRow key={l.id} l={l} />
            ))}
            {filtered.length === 0 && (
              <div className="bg-white rounded-xl border border-slate-200 p-10 text-center text-sm text-slate-500">No listings match.</div>
            )}
          </div>
        </div>
      )}

      {/* Review queue */}
      {tab === 'review' && (
        <div className="space-y-4">
          <div className="bg-slate-50 rounded-xl p-4 border border-slate-200 text-xs text-slate-600 space-y-1.5">
            <div className="font-bold text-slate-900">Quick review checklist</div>
            <ul className="list-disc pl-5 space-y-0.5">
              <li>Photos show a real home and nothing offensive or copied from another site</li>
              <li>Description has no phone numbers, emails or links trying to move buyers off the site</li>
              <li>Price, size and location look plausible (no obvious scam or placeholder)</li>
              <li>Nothing discriminatory or otherwise against the terms of use</li>
            </ul>
          </div>
          {editQueue.length > 0 && (
            <section className="space-y-3">
              <h2 className="font-bold text-slate-900">Edits to live listings ({editQueue.length})</h2>
              <p className="text-xs text-slate-600">These listings stay up as they are while you check the changes. Approve to replace the live version.</p>
              {editQueue.map((l) => (
                <EditReview key={l.id} l={l} />
              ))}
            </section>
          )}
          {editQueue.length > 0 && reviewQueue.length > 0 && (
            <h2 className="font-bold text-slate-900 pt-2">New listings ({reviewQueue.length})</h2>
          )}
          {reviewQueue.length === 0 && editQueue.length === 0 ? (
            <div className="bg-white rounded-xl border border-slate-200 p-10 text-center text-sm text-slate-500">
              Nothing waiting for review.
            </div>
          ) : (
            reviewQueue.map((l) => <ListingRow key={l.id} l={l} />)
          )}
        </div>
      )}

      {/* People */}
      {tab === 'people' && (
        <div className="space-y-4">
          <label className="flex items-center gap-2 bg-white border border-slate-300 rounded-xl px-3 min-h-[44px]">
            <Search className="w-4 h-4 text-slate-500" />
            <input
              value={peopleQuery}
              onChange={(e) => setPeopleQuery(e.target.value)}
              placeholder="Search name, email or phone"
              className="flex-1 bg-transparent outline-none text-sm py-2"
            />
          </label>
          {peopleError && <div className="text-sm text-rose-700">{peopleError}</div>}
          <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3 font-semibold">Name</th>
                  <th className="px-4 py-3 font-semibold">Contact</th>
                  <th className="px-4 py-3 font-semibold">Joined</th>
                  <th className="px-4 py-3 font-semibold">Listings</th>
                  <th className="px-4 py-3 font-semibold">Marketing email</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody>
                {filteredPeople.map((p) => {
                  const n = listingCountByOwner.get(p.id) ?? 0;
                  const theirListings = listings.filter((l) => l.userId === p.id);
                  return (
                    <tr key={p.id} className="border-b border-slate-100 last:border-0 align-top">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">{p.fullName || '—'}</div>
                        {p.role === 'admin' && <span className="text-[11px] font-bold text-amber-800">Admin</span>}
                        {suspendedIds.has(p.id) && <span className="text-[11px] font-bold text-rose-700">Messaging suspended</span>}
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        <div>{p.email}</div>
                        {p.phone && <div className="text-xs text-slate-500">{p.phone}</div>}
                      </td>
                      <td className="px-4 py-3 text-slate-600 whitespace-nowrap">{fmtDate(p.createdAt)}</td>
                      <td className="px-4 py-3 tabular-nums">{n}</td>
                      <td className="px-4 py-3 text-slate-600">{p.marketingOptIn ? 'Yes' : 'No'}</td>
                      <td className="px-4 py-3">
                        <div className="flex gap-2 justify-end">
                          {n > 0 && (
                            <ActionButton
                              onClick={() => {
                                setOwnerFilter(p);
                                setStatusFilter('all');
                                setQuery('');
                                setTab('listings');
                              }}
                            >
                              Listings
                            </ActionButton>
                          )}
                          {n > 0 && p.id !== activeUser.id && (
                            <ActionButton onClick={() => open({ kind: 'message', listing: theirListings[0] })}>
                              <MessageSquare className="w-3.5 h-3.5" /> Message
                            </ActionButton>
                          )}
                          {p.role !== 'admin' &&
                            (suspendedIds.has(p.id) ? (
                              <ActionButton
                                title="Let this account message people again"
                                onClick={() =>
                                  void run(async () => {
                                    await db.adminRestoreMessaging(p.id);
                                    loadSuspended();
                                  }, `${p.fullName || p.email} can message people again.`)
                                }
                              >
                                Allow messaging
                              </ActionButton>
                            ) : (
                              <ActionButton
                                tone="danger"
                                title="Stop this account from messaging anyone, making offers or requesting viewings"
                                onClick={() =>
                                  void run(async () => {
                                    await db.adminSuspendMessaging(p.id, 'Suspended from the People tab');
                                    loadSuspended();
                                  }, `${p.fullName || p.email} can’t message anyone now. Undo here or in Safety.`)
                                }
                              >
                                <Ban className="w-3.5 h-3.5" /> Stop messaging
                              </ActionButton>
                            ))}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {filteredPeople.length === 0 && !peopleError && (
              <div className="p-8 text-center text-sm text-slate-500">No accounts match.</div>
            )}
          </div>
          <p className="text-xs text-slate-500">
            Messages are tied to a listing, so you can message anyone who has one. Only email people who ticked “Marketing email” about promotions (CASL).
          </p>
        </div>
      )}

      {/* Messages */}
      {tab === 'messages' && (
        <div className="flex gap-2 mb-4" role="tablist" aria-label="Which conversations">
          {(
            [
              ['mine', `Your conversations (${adminThreads.length})`],
              ['others', `Buyers and sellers (${otherThreads.length})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              role="tab"
              aria-selected={msgView === id}
              onClick={() => setMsgView(id)}
              className={`px-4 py-2 rounded-full text-sm font-semibold border cursor-pointer min-h-[40px] ${
                msgView === id ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {tab === 'messages' && msgView === 'others' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-4 bg-white rounded-xl border border-slate-200 overflow-hidden">
            {otherThreads.length === 0 ? (
              <div className="p-6 text-sm text-slate-500">No conversations between buyers and sellers yet.</div>
            ) : (
              otherThreads.map((t) => (
                <button
                  key={t.id}
                  onClick={() => {
                    setOtherId(t.id);
                    setConfirmDeleteId(null);
                  }}
                  className={`w-full text-left px-4 py-3 border-b border-slate-100 cursor-pointer ${
                    t.id === (otherThread?.id ?? null) ? 'bg-slate-100' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex justify-between gap-2">
                    <span className="font-semibold text-slate-900 truncate">{t.listingTitle}</span>
                    <span className="text-[11px] text-slate-500 shrink-0">
                      {new Date(t.updatedAt).toLocaleDateString('en-CA', { month: 'short', day: 'numeric' })}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 truncate">
                    {t.buyerName} → {t.sellerName}
                  </div>
                  <div className="text-xs text-slate-600 truncate mt-0.5">{t.messages[t.messages.length - 1]?.content}</div>
                </button>
              ))
            )}
          </div>
          <div className="lg:col-span-8 bg-white rounded-xl border border-slate-200 flex flex-col min-h-[420px]">
            {otherThread ? (
              <>
                <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap justify-between gap-2">
                  <div className="text-sm">
                    <div className="font-bold text-slate-900">{otherThread.listingTitle}</div>
                    <div className="text-xs text-slate-600 mt-0.5">
                      Buyer: {otherThread.buyerName}
                      {otherThread.buyerEmail ? ` (${otherThread.buyerEmail})` : ''} · Seller: {otherThread.sellerName}
                      {otherThread.sellerEmail ? ` (${otherThread.sellerEmail})` : ''}
                    </div>
                  </div>
                  <ActionButton onClick={() => onNavigate('detail', otherThread.listingId)}>
                    <Eye className="w-3.5 h-3.5" /> Listing
                  </ActionButton>
                </div>
                <p className="px-4 py-2 text-xs text-slate-600 bg-slate-50 border-b border-slate-200">
                  Read-only. Opening a conversation here doesn’t mark it as read for the buyer or seller. Delete a message only if it breaks
                  the listing rules (scams, abuse, spam): it’s removed for both people and can’t be undone.
                </p>
                <div className="flex-1 overflow-y-auto p-4 space-y-3 max-h-[520px]">
                  {otherThread.messages.map((m) => {
                    const fromSeller = m.senderId === otherThread.sellerId;
                    return (
                      <div key={m.id} className={`flex flex-col ${fromSeller ? 'items-end' : 'items-start'}`}>
                        <div className="text-[11px] text-slate-500 mb-0.5">
                          {m.senderName} ({fromSeller ? 'seller' : 'buyer'}) ·{' '}
                          {new Date(m.timestamp).toLocaleString('en-CA', { dateStyle: 'medium', timeStyle: 'short' })}
                        </div>
                        <div
                          className={`max-w-[80%] whitespace-pre-wrap rounded-2xl px-4 py-2 text-sm ${
                            fromSeller ? 'bg-emerald-50 text-slate-900 border border-emerald-100' : 'bg-slate-100 text-slate-900'
                          }`}
                        >
                          {m.content}
                        </div>
                        {m.held && (
                          <div className="mt-1 flex items-center gap-2 text-[11px] text-amber-900">
                            <span className="font-bold">Held: not delivered yet.</span>
                            <button
                              disabled={busy}
                              onClick={() => void run(() => db.adminReleaseMessage(m.id), 'Delivered.')}
                              className="px-2 py-0.5 rounded-md bg-emerald-700 text-white font-semibold cursor-pointer disabled:opacity-50"
                            >
                              Deliver
                            </button>
                          </div>
                        )}
                        {confirmDeleteId === m.id ? (
                          <div className="mt-1 flex items-center gap-2 text-xs">
                            <span className="text-slate-700">Delete this message for both people?</span>
                            <button
                              disabled={busy}
                              onClick={async () => {
                                const ok = await run(() => db.adminDeleteMessage(m.id), 'Message deleted.');
                                if (ok) setConfirmDeleteId(null);
                              }}
                              className="px-2.5 py-1 rounded-md bg-red-700 text-white font-semibold cursor-pointer disabled:opacity-50"
                            >
                              Delete
                            </button>
                            <button onClick={() => setConfirmDeleteId(null)} className="px-2.5 py-1 rounded-md border border-slate-300 font-semibold cursor-pointer">
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            onClick={() => setConfirmDeleteId(m.id)}
                            className="mt-1 inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-red-700 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" /> Delete
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </>
            ) : (
              <div className="m-auto text-sm text-slate-500 p-6">Pick a conversation.</div>
            )}
          </div>
        </div>
      )}
      {tab === 'messages' && msgView === 'mine' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-4 bg-white rounded-xl border border-slate-200 overflow-hidden">
            {adminThreads.length === 0 ? (
              <div className="p-6 text-sm text-slate-500">
                No conversations yet. Use “Message owner” on any listing to start one.
              </div>
            ) : (
              adminThreads.map((t) => (
                <button
                  key={t.id}
                  onClick={() => setThreadId(t.id)}
                  className={`w-full text-left px-4 py-3 border-b border-slate-100 cursor-pointer ${
                    t.id === activeThreadId ? 'bg-slate-100' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex justify-between gap-2">
                    <span className="font-semibold text-slate-900 truncate">{t.sellerName}</span>
                    {t.unreadCount > 0 && (
                      <span className="text-[11px] font-bold bg-emerald-700 text-white rounded-full px-2">{t.unreadCount}</span>
                    )}
                  </div>
                  <div className="text-xs text-slate-500 truncate">{t.listingTitle}</div>
                  <div className="text-xs text-slate-600 truncate mt-0.5">{t.messages[t.messages.length - 1]?.content}</div>
                </button>
              ))
            )}
          </div>
          <div className="lg:col-span-8 bg-white rounded-xl border border-slate-200 flex flex-col min-h-[420px]">
            {activeThread ? (
              <>
                <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap justify-between gap-2">
                  <div>
                    <div className="font-bold text-slate-900">{activeThread.sellerName}</div>
                    <div className="text-xs text-slate-500">{activeThread.listingTitle}</div>
                  </div>
                  <ActionButton onClick={() => onNavigate('detail', activeThread.listingId)}>
                    <Eye className="w-3.5 h-3.5" /> Listing
                  </ActionButton>
                </div>
                <div className="flex-1 overflow-y-auto p-4 space-y-3 max-h-[480px]">
                  {activeThread.messages.map((m) => {
                    const mine = m.senderId === activeUser.id;
                    return (
                      <div key={m.id} className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
                        <div className="text-[11px] text-slate-500 mb-0.5">
                          {m.senderName} · {new Date(m.timestamp).toLocaleString('en-CA', { dateStyle: 'medium', timeStyle: 'short' })}
                        </div>
                        <div
                          className={`max-w-[80%] whitespace-pre-wrap rounded-2xl px-4 py-2 text-sm ${
                            mine ? 'bg-emerald-700 text-white' : 'bg-slate-100 text-slate-900'
                          }`}
                        >
                          {m.content}
                        </div>
                      </div>
                    );
                  })}
                  <div ref={chatEnd} />
                </div>
                <form onSubmit={sendReply} className="border-t border-slate-200 p-3 flex gap-2">
                  <textarea
                    value={reply}
                    onChange={(e) => setReply(e.target.value)}
                    rows={2}
                    maxLength={5000}
                    placeholder={`Reply as ${ADMIN_DISPLAY_NAME}`}
                    className="flex-1 p-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-700"
                  />
                  <button
                    type="submit"
                    disabled={busy || !reply.trim()}
                    className="self-end inline-flex items-center gap-1.5 px-4 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold rounded-lg disabled:opacity-50 cursor-pointer"
                  >
                    <Send className="w-4 h-4" /> Send
                  </button>
                </form>
              </>
            ) : (
              <div className="m-auto text-sm text-slate-500 p-6">Pick a conversation.</div>
            )}
          </div>
        </div>
      )}

      {/* Reports */}
      {tab === 'reports' && (
        <div className="space-y-3">
          {reports.length === 0 ? (
            <div className="bg-white rounded-xl border border-slate-200 p-10 text-center text-sm text-slate-500">No reports yet.</div>
          ) : (
            reports.map((r) => {
              const l = listings.find((x) => x.id === r.listingId);
              return (
                <div key={r.id} className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
                  <div className="flex flex-wrap justify-between gap-2">
                    <div>
                      <div className="font-bold text-slate-900">{r.listingTitle}</div>
                      <div className="text-xs text-slate-500">
                        From {r.reporterEmail} · {fmtDate(r.createdAt)}
                      </div>
                    </div>
                    <span
                      className={`self-start text-[11px] font-bold px-2 py-0.5 rounded ${
                        r.status === 'pending' ? 'bg-rose-100 text-rose-900' : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {r.status === 'pending' ? 'Open' : r.status === 'dismissed' ? 'Dismissed' : 'Resolved'}
                    </span>
                  </div>
                  <div className="text-sm text-slate-700 bg-slate-50 p-3 rounded-lg border border-slate-100">
                    <div>
                      <strong>Reason:</strong> {r.reason.replace(/_/g, ' ')}
                    </div>
                    {r.details && <div className="mt-1">“{r.details}”</div>}
                  </div>
                  {r.status === 'pending' && (
                    <div className="flex flex-wrap gap-2 justify-end">
                      {l && (
                        <ActionButton onClick={() => onNavigate('detail', l.id)}>
                          <Eye className="w-3.5 h-3.5" /> View
                        </ActionButton>
                      )}
                      {l && l.userId !== activeUser.id && (
                        <ActionButton onClick={() => open({ kind: 'message', listing: l })}>
                          <MessageSquare className="w-3.5 h-3.5" /> Message owner
                        </ActionButton>
                      )}
                      <ActionButton onClick={() => void run(() => db.resolveReport(r.id, 'dismissed'), 'Report dismissed.')}>
                        Dismiss
                      </ActionButton>
                      {l && ['live', 'paused', 'in_review'].includes(l.status) && (
                        <ActionButton tone="danger" onClick={() => open({ kind: 'takedown', listing: l, reportId: r.id })}>
                          Take down
                        </ActionButton>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Dialog */}
      {pending && dialog && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4"
          onMouseDown={(e) => e.target === e.currentTarget && !busy && close()}
          onKeyDown={(e) => e.key === 'Escape' && !busy && close()}
        >
          <form
            onSubmit={submit}
            role="dialog"
            aria-modal="true"
            aria-labelledby="admin-dialog-title"
            className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl space-y-4"
          >
            <h3 id="admin-dialog-title" className="text-lg font-bold text-slate-900">
              {dialog.title}
            </h3>
            <p className="text-sm text-slate-600">{dialog.body}</p>
            {pending.kind !== 'views' && (
            <label className="block">
              <span className="block text-xs font-semibold text-slate-700 mb-1">{dialog.label}</span>
              <textarea
                autoFocus
                rows={pending.kind === 'message' ? 5 : 3}
                maxLength={pending.kind === 'message' ? 5000 : 500}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder={dialog.placeholder}
                className="w-full p-3 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-700"
              />
            </label>
            )}
            {pending.kind === 'delete' && (
              <label className="flex items-start gap-2 text-sm text-slate-800">
                <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="mt-1 w-4 h-4" />
                I understand this deletes the listing for good.
              </label>
            )}
            {pending.kind === 'views' && (
              <div className="flex items-center gap-2 text-sm text-slate-800 rounded-lg bg-slate-50 border border-slate-200 p-3">
                <button
                  type="button"
                  aria-label="Decrease views"
                  onClick={() => setNewViews((v) => String(Math.max(0, (parseInt(v, 10) || 0) - 1)))}
                  className="w-11 h-11 rounded-lg border border-slate-300 bg-white text-lg font-bold cursor-pointer hover:bg-slate-100"
                >
                  <Minus className="w-4 h-4 mx-auto" aria-hidden="true" />
                </button>
                <input
                  autoFocus
                  type="number"
                  min={0}
                  step={1}
                  inputMode="numeric"
                  aria-label="View count"
                  value={newViews}
                  onChange={(e) => setNewViews(e.target.value)}
                  className="w-28 h-11 px-3 rounded-lg border border-slate-300 bg-white text-base text-center tabular-nums"
                />
                <button
                  type="button"
                  aria-label="Increase views"
                  onClick={() => setNewViews((v) => String((parseInt(v, 10) || 0) + 1))}
                  className="w-11 h-11 rounded-lg border border-slate-300 bg-white text-lg font-bold cursor-pointer hover:bg-slate-100"
                >
                  <Plus className="w-4 h-4 mx-auto" aria-hidden="true" />
                </button>
                <span className="text-slate-600">views</span>
              </div>
            )}
            {pending.kind === 'free' && (
              <label className="flex items-center gap-2 text-sm text-slate-800 rounded-lg bg-emerald-50 border border-emerald-200 p-3 flex-wrap">
                <span className="font-semibold">Give</span>
                <select
                  value={freeMonths}
                  onChange={(e) => setFreeMonths(Number(e.target.value))}
                  className="px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-sm"
                >
                  {[1, 2, 3, 4, 6, 9, 12].map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
                <span className="font-semibold">{freeMonths === 1 ? 'month' : 'months'} free</span>
                <span className="text-slate-600">· until {shortDate(addMonths(freeMonths))}</span>
              </label>
            )}
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={close} disabled={busy} className="px-4 py-2 text-sm text-slate-600 hover:text-slate-900 cursor-pointer">
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className={`px-5 py-2.5 rounded-xl text-sm font-semibold text-white min-h-[44px] cursor-pointer disabled:opacity-50 ${
                  dialog.danger ? 'bg-rose-700 hover:bg-rose-800' : 'bg-emerald-700 hover:bg-emerald-800'
                }`}
              >
                {busy ? 'Working…' : dialog.button}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
