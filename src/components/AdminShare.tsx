import React, { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Download, ExternalLink, Loader2, Share2 } from 'lucide-react';
import type { Listing } from '../types/listing';
import { isListingLive } from '../types/listing';
import { formatCAD } from '../lib/commissionCalc';
import { FACEBOOK_GROUPS_URL, shareOrder, sitePost, sitePostFacebookLink, titleCase } from '../lib/sharePosts';

/** When each home was last shared. Kept in this browser only. */
const SHARED_KEY = 'om-admin-shared';
/** Enough for a good-looking post without a pile of files. */
const PHOTOS_PER_POST = 4;

function readShared(): Record<string, string> {
  try {
    const saved = JSON.parse(localStorage.getItem(SHARED_KEY) ?? '{}');
    return saved && typeof saved === 'object' ? saved : {};
  } catch {
    return {};
  }
}

async function photoFiles(l: Listing): Promise<File[]> {
  const name = l.city.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'home';
  return Promise.all(
    l.photos.slice(0, PHOTOS_PER_POST).map(async (p, i) => {
      const res = await fetch(p.url);
      if (!res.ok) throw new Error('Photo not available');
      const blob = await res.blob();
      const ext = blob.type === 'image/png' ? 'png' : blob.type === 'image/webp' ? 'webp' : 'jpg';
      return new File([blob], `${name}-${l.id.slice(0, 4)}-${i + 1}.${ext}`, { type: blob.type || 'image/jpeg' });
    }),
  );
}

/** Phones and tablets can hand photos straight to the Facebook app. */
function canShareFiles(): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.canShare !== 'function') return false;
  if (!window.matchMedia('(pointer: coarse)').matches) return false;
  return navigator.canShare({ files: [new File(['x'], 'x.jpg', { type: 'image/jpeg' })] });
}

const btn = 'inline-flex items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold min-h-[44px] cursor-pointer disabled:opacity-60';
const outline = `${btn} bg-white border border-slate-300 text-slate-800 hover:bg-slate-100`;

const ShareCard: React.FC<{ listing: Listing; sharedAt?: string; onShared: () => void; onUndo: () => void }> = ({
  listing: l,
  sharedAt,
  onShared,
  onUndo,
}) => {
  const [text, setText] = useState(() => sitePost(l));
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [files, setFiles] = useState<File[] | null>(null);
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);
  const [phone] = useState(canShareFiles);
  const photoCount = Math.min(l.photos.length, PHOTOS_PER_POST);
  const photoWord = photoCount === 1 ? 'photo' : 'photos';

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
      return true;
    } catch {
      setNote({ text: 'Your browser blocked copying. Select the post text above and copy it yourself.', bad: true });
      return false;
    }
  };

  const photos = async () => {
    setBusy(true);
    setNote(null);
    try {
      const ready = files ?? (await photoFiles(l));
      setFiles(ready);
      if (!phone) {
        for (const f of ready) {
          const url = URL.createObjectURL(f);
          const a = document.createElement('a');
          a.href = url;
          a.download = f.name;
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 10_000);
          await new Promise((r) => setTimeout(r, 250)); // some browsers drop downloads fired together
        }
        setNote({ text: `${ready.length} ${photoWord} saved to your downloads. Add them to your post.` });
        return;
      }
      try {
        await navigator.share({ files: ready });
      } catch (e: any) {
        // Loading took too long for the browser to still count the tap; the photos are kept for the next one
        if (e?.name === 'NotAllowedError') setNote({ text: 'Photos are ready. Tap “Share photos” once more.' });
        else if (e?.name !== 'AbortError') throw e;
      }
    } catch {
      setNote({ text: 'The photos didn’t load. Check your connection and try again.', bad: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 grid md:grid-cols-[200px_1fr] gap-4 sm:gap-5">
      <div className="flex md:flex-col gap-3 min-w-0">
        <div className="w-24 md:w-full aspect-[4/3] shrink-0 rounded-lg overflow-hidden bg-slate-100 self-start">
          {l.photos[0] && <img src={l.photos[0].thumbnailUrl || l.photos[0].url} alt="" className="w-full h-full object-cover" loading="lazy" />}
        </div>
        <div className="min-w-0 text-sm">
          <h3 className="font-bold text-slate-900 line-clamp-2">{l.headline}</h3>
          <p className="text-slate-600">
            {titleCase(l.city)}, {l.province} · {formatCAD(l.price)}
          </p>
          <p className={`mt-1 text-xs font-semibold ${sharedAt ? 'text-emerald-800' : 'text-slate-500'}`}>
            {sharedAt
              ? `Shared ${new Date(sharedAt).toLocaleDateString('en-CA', { month: 'short', day: 'numeric' })}`
              : 'Not shared yet'}
          </p>
        </div>
      </div>

      <div className="min-w-0 space-y-3">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-label={`Post for ${l.headline}`}
          rows={10}
          className="block w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-3 text-base sm:text-sm leading-relaxed text-slate-900"
        />
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => void copy()} className={`${btn} bg-slate-900 text-white hover:bg-slate-700`}>
            {copied ? <Check className="w-4 h-4" aria-hidden="true" /> : <Copy className="w-4 h-4" aria-hidden="true" />}
            {copied ? 'Copied' : 'Copy post'}
          </button>
          {photoCount > 0 && (
            <button type="button" onClick={() => void photos()} disabled={busy} className={outline}>
              {busy ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : phone ? (
                <Share2 className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Download className="w-4 h-4" aria-hidden="true" />
              )}
              {phone ? 'Share photos' : `Save ${photoCount} ${photoWord}`}
            </button>
          )}
          <a href={FACEBOOK_GROUPS_URL} target="_blank" rel="noopener noreferrer" className={outline}>
            <ExternalLink className="w-4 h-4" aria-hidden="true" /> Open Facebook groups
          </a>
          <a
            href={sitePostFacebookLink(l.id)}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => void copy().then((ok) => ok && setNote({ text: 'Post copied. Paste it above the preview on Facebook.' }))}
            className={outline}
          >
            <Share2 className="w-4 h-4 text-[#1877F2]" aria-hidden="true" /> Quick share to Facebook
          </a>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          <button type="button" onClick={sharedAt ? onUndo : onShared} className="font-semibold text-emerald-800 underline underline-offset-2 cursor-pointer min-h-[44px]">
            {sharedAt ? 'Mark as not shared' : 'Mark as shared'}
          </button>
          <span role="status" className={note?.bad ? 'text-rose-700' : 'text-slate-600'}>
            {note?.text}
          </span>
        </div>
      </div>
    </article>
  );
};

/** Admin console → Share: a ready-made public post for every home buyers can see. */
export const AdminShare: React.FC<{ listings: Listing[] }> = ({ listings }) => {
  const [shared, setShared] = useState<Record<string, string>>(readShared);
  const [city, setCity] = useState('');
  // The order is set when the tab opens, so a card doesn't jump away when it's marked
  const [orderedBy] = useState(shared);

  useEffect(() => {
    try {
      localStorage.setItem(SHARED_KEY, JSON.stringify(shared));
    } catch {
      /* private window: the marks last until the page closes */
    }
  }, [shared]);

  const live = useMemo(() => shareOrder(listings.filter((l) => isListingLive(l)), orderedBy), [listings, orderedBy]);
  const cityOf = (l: Listing) => `${titleCase(l.city)}, ${l.province}`;
  const cities = [...new Set(live.map(cityOf))].sort();
  const shown = city && cities.includes(city) ? live.filter((l) => cityOf(l) === city) : live;

  const mark = (id: string, on: boolean) =>
    setShared((s) => {
      const { [id]: _old, ...rest } = s;
      return on ? { ...rest, [id]: new Date().toISOString() } : rest;
    });

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h2 className="font-bold text-slate-900">Share homes publicly</h2>
          <p className="text-sm text-slate-600 max-w-[42em]">
            Copy a post, add the photos, and post it on your page or in local groups that allow it. Check that the owner is happy for you to share
            their home.
          </p>
        </div>
        {cities.length > 1 && (
          <select
            value={city}
            onChange={(e) => setCity(e.target.value)}
            aria-label="City"
            className="bg-white border border-slate-300 rounded-xl px-3 text-base sm:text-sm min-h-[44px]"
          >
            <option value="">All cities</option>
            {cities.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        )}
      </div>
      {shown.map((l) => (
        <ShareCard key={`${l.id}-${l.price}-${l.headline}`} listing={l} sharedAt={shared[l.id]} onShared={() => mark(l.id, true)} onUndo={() => mark(l.id, false)} />
      ))}
      {shown.length === 0 && (
        <div className="bg-white rounded-xl border border-slate-200 p-10 text-center text-sm text-slate-500">
          No homes are up for buyers right now. Homes appear here once they’re live.
        </div>
      )}
    </div>
  );
};
