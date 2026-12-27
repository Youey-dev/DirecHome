import { readFileSync } from 'node:fs';
import { actionFor, buildEmail, homeCard, type ListingRow } from '../supabase/functions/send-notification-emails/template';
import { AUTH_TEMPLATES, RESEND_TEMPLATES, resendHtml } from '../scripts/email-templates.mts';

export function runEmailTests() {
  console.log('🧪 Testing notification emails...');
  const fail = (m: string) => { throw new Error(m); };
  const base = { id: '1', listing_id: null, conversation_id: null, created_at: '2026-10-17T00:00:00Z' };

  const msg = buildEmail(
    { ...base, type: 'new_message', title: 'New message from <b>Sam</b>', body: 'About "Rancher": is it <script>x</script> available?' },
    { site: 'https://ownersmarket.ca', firstName: 'Ana', address: '' }
  );
  if (msg.html.includes('<script>') || msg.html.includes('<b>Sam')) fail('Email HTML must not contain tags from user text');
  if (!msg.html.includes('https://ownersmarket.ca/dashboard?tab=messages')) fail('Message email should link to messages');
  if (!msg.text.includes('Turn these emails off: https://ownersmarket.ca/notifications')) fail('Every email needs the turn-off link');
  if (!msg.text.includes('never asks for payments')) fail('Message emails carry the scam warning');
  if (!msg.html.includes('Hi Ana,')) fail('Greets by first name');

  if (actionFor('listing_in_review').path !== '/admin') fail('Admin notices link to the admin console');
  if (actionFor('viewing_confirmed').path !== '/dashboard?tab=viewings') fail('Viewing notices link to viewings');
  if (actionFor('listing_paused_admin').path !== '/dashboard?tab=listings') fail('Listing notices link to listings');
  if (actionFor('new_offer').path !== '/dashboard?tab=offers') fail('Offers link to the offers tab');
  const drop = buildEmail(
    { id: 'n1', type: 'price_drop', title: 'Price drop', body: 'x', listing_id: 'abc-123', conversation_id: null, created_at: '2026-11-11' },
    { site: 'https://ownersmarket.ca' },
  );
  if (!drop.html.includes('https://ownersmarket.ca/listing/abc-123')) fail('Price drops link to the home');
  if (actionFor('activation_reminder').path !== '/dashboard?tab=listings' || actionFor('activation_reminder').button !== 'Activate your listing') fail('Activation reminders link to the owner’s listings');

  const withAddress = buildEmail({ ...base, type: 'listing_live', title: 'Your listing is live', body: '' }, { site: 'https://x.ca', address: 'PO Box 1, Mission BC' });
  if (!withAddress.text.includes('PO Box 1, Mission BC')) fail('Mailing address shows when set');

  const quoted = buildEmail({ ...base, type: 'new_message', title: 'New message from Sam', body: 'About "The "big" house": Is it "sold": or not?' }, { site: 'https://x.ca' });
  if (!quoted.html.includes('Is it &quot;sold&quot;: or not?')) fail('The whole message shows as a quote');

  // The home card: public details only, and only for homes this person can see
  const listing: ListingRow = {
    user_id: 'owner', status: 'live', headline: 'Rancher <b>x</b>', city: 'Mission', province: 'BC', price: 799000, price_reduced_from: 825000,
    bedrooms: 3, bathrooms: '2.0', sqft: 1450,
    listing_photos: [
      { url: 'https://p.ca/2.jpg', thumbnail_url: null, is_cover: false, sort_order: 0 },
      { url: 'https://p.ca/1.jpg', thumbnail_url: 'https://p.ca/1_t.jpg', is_cover: true, sort_order: 1 },
    ],
  };
  const card = homeCard(listing, 'buyer', 'price_drop');
  if (card?.photo !== 'https://p.ca/1.jpg' || card.price !== '$799,000' || card.was !== '$825,000' || card.facts !== '3 bed · 2 bath · 1,450 sq ft') fail('Home card shows the cover photo, prices and facts');
  if (homeCard(listing, 'buyer', 'viewing_confirmed')?.was) fail('The old price only shows in price drop emails');
  if (homeCard({ ...listing, status: 'paused' }, 'buyer', 'viewing_confirmed')) fail('Buyers never get details of a hidden listing');
  if (!homeCard({ ...listing, status: 'paused' }, 'owner', 'free_period_ended')) fail('Owners see their own hidden listing');
  if (homeCard({ ...listing, listing_photos: [{ url: 'javascript:alert(1)', thumbnail_url: null, is_cover: true, sort_order: 0 }] }, 'buyer', 'price_drop')?.photo) fail('Only https photos go in emails');

  // Templates: every placeholder is declared, none use a name Resend reserves, and the saved files are current
  for (const t of RESEND_TEMPLATES) {
    const html = resendHtml(t);
    const used = new Set([...(html + t.subject).matchAll(/\{\{\{(\w+)\}\}\}/g)].map((m) => m[1]));
    const declared = Object.keys(t.variables);
    if (declared.some((k) => !used.has(k)) || [...used].some((k) => !declared.includes(k))) fail(`${t.alias}: variables used and declared must match`);
    if (declared.some((k) => ['FIRST_NAME', 'LAST_NAME', 'EMAIL', 'UNSUBSCRIBE_URL', 'RESEND_UNSUBSCRIBE_URL'].includes(k))) fail(`${t.alias}: uses a name Resend reserves`);
    if (readFileSync(`emails/resend/${t.alias}.html`, 'utf8') !== html + '\n') fail(`emails/resend/${t.alias}.html is out of date: run npm run emails`);
  }
  for (const t of AUTH_TEMPLATES) {
    if (!t.html.includes('href="{{ .ConfirmationURL }}"')) fail(`${t.file}: needs the Supabase link`);
    if (t.file === 'confirm-signup' && !t.html.includes('{{ .Token }}</td>')) fail('The sign-up email needs the code people type in');
    if (readFileSync(`emails/supabase-auth/${t.file}.html`, 'utf8') !== t.html + '\n') fail(`emails/supabase-auth/${t.file}.html is out of date: run npm run emails`);
  }
  console.log('✅ Notification emails: safe text, right links, turn-off link in every email\n');
}
