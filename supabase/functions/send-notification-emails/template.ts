// What each notification email says and links to. The look is in layout.ts. Only imports
// layout.ts, so the website's test suite can check it (tests/email.test.ts).
import { type HomeCard, renderEmail } from "./layout.ts";

export interface NotificationRow {
  id: string;
  type: string;
  title: string;
  body: string | null;
  listing_id: string | null;
  conversation_id: string | null;
  created_at: string;
}

interface Action {
  path: string;
  button: string;
  note?: string;
}

const SAFETY =
  "OwnersMarket never asks for payments, deposits or banking details by message. If someone does, don't send money and report the listing.";

export const REASON =
  "You're getting this because you have an OwnersMarket account and this is about your account, listing, messages or viewings.";

export function actionFor(type: string): Action {
  switch (type) {
    case "new_message":
      return {
        path: "/dashboard?tab=messages",
        button: "Read and reply",
        note: `Please reply on OwnersMarket. Replying to this email doesn't reach them. ${SAFETY}`,
      };
    case "viewing_requested":
      return { path: "/dashboard?tab=viewings", button: "See the request", note: "Accept, decline or suggest another time from your dashboard." };
    case "viewing_confirmed":
    case "viewing_declined":
    case "viewing_cancelled":
    case "viewing_rescheduled":
      return { path: "/dashboard?tab=viewings", button: "See your viewings" };
    case "listing_live":
    case "listing_rejected":
    case "listing_rereview":
    case "listing_paused_admin":
      return { path: "/dashboard?tab=listings", button: "Open your listings" };
    case "activation_reminder":
      return {
        path: "/dashboard?tab=listings",
        button: "Activate your listing",
        note: "You can cancel any time from your dashboard. To stop these emails, turn off listing updates in your email preferences.",
      };
    case "listing_deleted_admin":
      return { path: "/dashboard?tab=listings", button: "Open your dashboard", note: "Questions? Reply to this email." };
    case "listing_in_review":
    case "new_report":
      return { path: "/admin", button: "Open the admin console" };
    case "new_offer":
      return { path: "/dashboard?tab=offers", button: "See the offer", note: "Offers on OwnersMarket aren't binding. Accept, counter or decline from your dashboard." };
    case "offer_accepted":
    case "offer_countered":
    case "offer_declined":
    case "offer_withdrawn":
      return { path: "/dashboard?tab=offers", button: "See your offers", note: SAFETY };
    case "new_listing_match":
      return { path: "/listing/:listing", button: "See the home", note: "You're getting this because you set up a home alert. Stop it any time from your dashboard (Alerts)." };
    case "new_listings_match":
      return { path: "/dashboard?tab=alerts", button: "See the new homes", note: "You're getting this because you set up a home alert. Stop it any time from your dashboard (Alerts)." };
    case "price_drop":
      return { path: "/listing/:listing", button: "See the home", note: "You're getting this because you saved this home." };
    case "open_house_going":
    case "open_house_reminder":
    case "open_house_changed":
    case "open_house_cancelled":
      return { path: "/listing/:listing", button: "See the listing" };
    case "promo_applied":
    case "free_period_ending":
    case "free_period_ended":
      return { path: "/dashboard?tab=listings", button: "Open your listings" };
    default:
      return { path: "/dashboard", button: "Open OwnersMarket" };
  }
}

/** The small label above the heading. Amber marks things that were called off or need fixing. */
export function labelFor(type: string): { label: string; tone?: "amber" } {
  switch (type) {
    case "new_message": return { label: "New message" };
    case "viewing_requested": return { label: "Viewing request" };
    case "viewing_confirmed": return { label: "Viewing confirmed" };
    case "viewing_rescheduled": return { label: "Viewing updated" };
    case "viewing_declined":
    case "viewing_cancelled": return { label: "Viewing update", tone: "amber" };
    case "listing_live":
    case "listing_rereview":
    case "promo_applied":
    case "payment_active": return { label: "Your listing" };
    case "listing_rejected":
    case "listing_paused_admin":
    case "listing_deleted_admin":
    case "activation_reminder":
    case "free_period_ending":
    case "free_period_ended": return { label: "Your listing", tone: "amber" };
    case "new_offer": return { label: "New offer" };
    case "offer_accepted":
    case "offer_countered": return { label: "Your offer" };
    case "offer_declined":
    case "offer_withdrawn": return { label: "Offer update", tone: "amber" };
    case "new_listing_match":
    case "new_listings_match": return { label: "Home alert" };
    case "price_drop": return { label: "Price drop" };
    case "open_house_cancelled": return { label: "Open house", tone: "amber" };
    case "open_house_going":
    case "open_house_reminder":
    case "open_house_changed": return { label: "Open house" };
    case "listing_in_review":
    case "new_report": return { label: "Admin" };
    default: return { label: "Account update" };
  }
}

/** Emails that lead with a large photo of the home; the rest show a small card. */
const LARGE_PHOTO = new Set(["new_listing_match", "price_drop", "listing_live", "promo_applied"]);
/** No home card: several homes, or the listing is gone. */
const NO_HOME = new Set(["new_listings_match", "listing_deleted_admin"]);

/** The listing columns the email needs. All of them are public on the listing page. */
export interface ListingRow {
  user_id: string;
  status: string;
  headline: string;
  city: string;
  province: string;
  price: number | string;
  price_reduced_from: number | string | null;
  bedrooms: number;
  bathrooms: number | string;
  sqft: number;
  listing_photos: { url: string; thumbnail_url: string | null; is_cover: boolean; sort_order: number }[] | null;
}

const money = (v: number | string) => `$${Math.round(Number(v)).toLocaleString("en-CA")}`;
const httpsOnly = (u: string | null | undefined) => (u && /^https:\/\//.test(u) ? u : undefined);

/** The card for a home, or nothing if this person can't see that listing on the site. */
export function homeCard(l: ListingRow | null | undefined, recipientId: string, type: string): HomeCard | undefined {
  if (!l || NO_HOME.has(type)) return undefined;
  if (l.status !== "live" && l.user_id !== recipientId) return undefined;
  const cover = [...(l.listing_photos ?? [])].sort((a, b) => Number(b.is_cover) - Number(a.is_cover) || a.sort_order - b.sort_order)[0];
  const facts = [
    l.bedrooms > 0 ? `${l.bedrooms} bed` : "",
    Number(l.bathrooms) > 0 ? `${Number(l.bathrooms)} bath` : "",
    l.sqft > 0 ? `${l.sqft.toLocaleString("en-CA")} sq ft` : "",
  ].filter(Boolean).join(" · ");
  const dropped = type === "price_drop" && Number(l.price_reduced_from) > Number(l.price);
  return {
    headline: clean(l.headline).slice(0, 120),
    place: clean(`${l.city}, ${l.province}`),
    price: money(l.price),
    was: dropped ? money(l.price_reduced_from!) : undefined,
    facts,
    photo: httpsOnly(cover?.url),
    thumb: httpsOnly(cover?.thumbnail_url) ?? httpsOnly(cover?.url),
  };
}

/** Strips anything tag-like and control characters from database text before it goes in an email. */
const clean = (s: string | null | undefined) =>
  (s ?? "").replace(/<[^>]*>?/g, "").replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, " ").trim();

export function buildEmail(
  n: NotificationRow,
  opts: { site: string; firstName?: string; address?: string; home?: HomeCard },
): { subject: string; html: string; text: string } {
  const action = actionFor(n.type);
  // Some notices link to the home itself
  const path = action.path.includes(":listing")
    ? (n.listing_id ? action.path.replace(":listing", encodeURIComponent(n.listing_id)) : "/dashboard")
    : action.path;
  const link = `${opts.site}${path}`;
  const prefs = `${opts.site}/notifications`;
  const title = clean(n.title).slice(0, 150) || "You have an update on OwnersMarket";
  const body = clean(n.body).slice(0, 600);
  const hello = opts.firstName ? `Hi ${opts.firstName},` : "Hi,";
  const address = clean(opts.address);

  const text = [
    hello,
    "",
    title,
    body,
    "",
    `${action.button}: ${link}`,
    ...(action.note ? ["", action.note] : []),
    "",
    "—",
    "OwnersMarket · For sale by owner across Canada",
    REASON,
    `Turn these emails off: ${prefs}`,
    ...(address ? [address] : []),
  ].join("\n");

  // Messages read 'About "the home": what they wrote'; show their words as a quote
  const said = n.type === "new_message" ? /^About "([\s\S]*?)": ([\s\S]+)$/.exec(body) : null;

  const html = renderEmail({
    site: opts.site,
    ...labelFor(n.type),
    preview: (said ? said[2] : body || title).replace(/\s+/g, " ").slice(0, 140),
    hello,
    title,
    body: said ? `About "${said[1]}":` : body,
    quote: said?.[2],
    home: opts.home,
    homeStyle: LARGE_PHOTO.has(n.type) ? "large" : "compact",
    button: action.button,
    link,
    note: action.note,
    reason: REASON,
    prefs,
    address,
  });

  return { subject: title, html, text };
}
