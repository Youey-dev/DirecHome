/**
 * Builds the branded email templates from the same design as the live notification emails
 * (supabase/functions/send-notification-emails/layout.ts):
 *
 *   emails/resend/*.html         for Resend → Templates (values go in as {{{VARIABLE}}})
 *   emails/supabase-auth/*.html  for Supabase → Authentication → Email Templates
 *
 * npm run emails           rebuild the files after changing the design or wording
 * npm run emails -- push   also create or update them in Resend, and publish them.
 *                          Needs RESEND_API_KEY (full access) in the environment.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { type EmailContent, renderEmail } from '../supabase/functions/send-notification-emails/layout.ts';
import { actionFor, labelFor, REASON } from '../supabase/functions/send-notification-emails/template.ts';

const SITE = 'https://ownersmarket.ca';
const FROM = 'OwnersMarket <notifications@ownersmarket.ca>';
const REPLY_TO = 'hello@ownersmarket.ca';

interface ResendTemplate {
  /** The alias it has in Resend, which Resend sets and the push finds it by */
  alias: string;
  name: string;
  subject: string;
  /** Every value the template takes, with what it shows if none is given */
  variables: Record<string, string>;
  content: Omit<EmailContent, 'site' | 'hello' | 'reason' | 'prefs'>;
}

const v = (name: string) => `{{{${name}}}}`;
const HOME_VARS = {
  HOME_TITLE: 'A home on OwnersMarket',
  HOME_PLACE: 'Canada',
  HOME_PRICE: 'See price on the listing',
  HOME_FACTS: 'See details on the listing',
  HOME_PHOTO: `${SITE}/og-image.png`,
};
const home = { headline: v('HOME_TITLE'), place: v('HOME_PLACE'), price: v('HOME_PRICE'), facts: v('HOME_FACTS'), photo: v('HOME_PHOTO'), thumb: v('HOME_PHOTO') };
const HELLO = { GREETING: 'Hi,' };

/** Button, link and note exactly as the live email of that type has them. */
const like = (type: string) => {
  const a = actionFor(type);
  return { ...labelFor(type), button: a.button, note: a.note, link: `${SITE}${a.path}` };
};

export const RESEND_TEMPLATES: ResendTemplate[] = [
  {
    alias: 'welcome',
    name: 'Welcome',
    subject: 'Welcome to OwnersMarket',
    variables: { ...HELLO },
    content: {
      label: 'Welcome',
      preview: 'List your home yourself, or find one sold directly by its owner.',
      title: 'Welcome to OwnersMarket',
      body: 'Your account is ready. If you’re selling, here’s how it works:',
      steps: [
        'Add your home: photos, details and your asking price.',
        'We review it, usually within 1 business day.',
        'Activate it for $24.99 a month, with no commission. Buyers message you directly.',
      ],
      button: 'List your home',
      link: `${SITE}/sell`,
      note: 'Buying instead? Browse homes on OwnersMarket, save the ones you like and set up an alert for new ones.',
    },
  },
  {
    alias: 'new-message',
    name: 'New message',
    subject: `New message from ${v('SENDER_NAME')}`,
    variables: { ...HELLO, SENDER_NAME: 'someone', HOME_TITLE: HOME_VARS.HOME_TITLE, MESSAGE: 'Open OwnersMarket to read the message.' },
    content: {
      ...like('new_message'),
      preview: v('MESSAGE'),
      title: `New message from ${v('SENDER_NAME')}`,
      body: `About "${v('HOME_TITLE')}":`,
      quote: v('MESSAGE'),
    },
  },
  {
    alias: 'viewing-update',
    name: 'Viewing update',
    subject: v('TITLE'),
    variables: { ...HELLO, TITLE: 'Your viewing was updated', DETAILS: 'Open your dashboard to see the date and time.', ...HOME_VARS },
    content: { ...like('viewing_confirmed'), label: 'Viewing', preview: v('DETAILS'), title: v('TITLE'), body: v('DETAILS'), home, homeStyle: 'compact' },
  },
  {
    alias: 'listing-is-live-1',
    name: 'Listing is live',
    subject: 'Your listing is live',
    variables: { ...HELLO, LISTING_URL: `${SITE}/dashboard?tab=listings`, ...HOME_VARS },
    content: {
      ...like('listing_live'),
      preview: 'Buyers can see your home now. Share the link to get your first messages.',
      title: 'Your listing is live',
      body: 'Buyers can see your home now. Share the link with friends, neighbours and local groups to get your first messages.',
      home,
      homeStyle: 'large',
      button: 'See your listing',
      link: v('LISTING_URL'),
    },
  },
  {
    alias: 'new-offer',
    name: 'New offer',
    subject: `New offer: ${v('OFFER_AMOUNT')}`,
    variables: { ...HELLO, OFFER_AMOUNT: 'see the amount inside', OPEN_UNTIL: 'the date shown in your dashboard', ...HOME_VARS },
    content: {
      ...like('new_offer'),
      preview: `It’s open until ${v('OPEN_UNTIL')}.`,
      title: `New offer: ${v('OFFER_AMOUNT')}`,
      body: `Someone sent an offer on your home. It’s open until ${v('OPEN_UNTIL')}.`,
      home,
      homeStyle: 'compact',
    },
  },
  {
    alias: 'new-home-for-an-alert',
    name: 'New home for an alert',
    subject: 'A new home for your alert',
    variables: { ...HELLO, ALERT_NAME: 'Homes across Canada', LISTING_URL: `${SITE}/dashboard?tab=alerts`, ...HOME_VARS },
    content: {
      ...like('new_listing_match'),
      preview: `${v('HOME_PRICE')} in ${v('HOME_PLACE')}`,
      title: 'A new home for your alert',
      body: `Your alert: ${v('ALERT_NAME')}`,
      home,
      homeStyle: 'large',
      link: v('LISTING_URL'),
    },
  },
];

export const resendHtml = (t: ResendTemplate) =>
  renderEmail({ ...t.content, site: SITE, hello: v('GREETING'), reason: REASON, prefs: `${SITE}/notifications` });

const AUTH_REASON = 'You’re getting this because this address was used on OwnersMarket. If that wasn’t you, you can ignore this email.';
export const AUTH_TEMPLATES = [
  {
    file: 'confirm-signup',
    subject: '{{ .Token }} is your OwnersMarket code',
    html: renderEmail({
      site: SITE,
      label: 'One last step',
      preview: 'Enter this code on OwnersMarket to finish setting up your account.',
      hello: 'Hi,',
      title: 'Your confirmation code',
      body: 'Go back to the OwnersMarket page you had open and enter this code. Anything you started there is still waiting for you.',
      code: '{{ .Token }}',
      button: 'Still in the same browser?',
      link: '{{ .ConfirmationURL }}',
      note: 'The code works once and expires after a while. If it stops working, choose “Send a new code” on the page. Never share this code with anyone.',
      reason: AUTH_REASON,
    }),
  },
  {
    file: 'reset-password',
    subject: 'Reset your OwnersMarket password',
    html: renderEmail({
      site: SITE,
      label: 'Account',
      preview: 'Tap the button to choose a new password.',
      hello: 'Hi,',
      title: 'Choose a new password',
      body: 'Someone asked to reset the password for this account. If it was you, tap the button to choose a new one.',
      button: 'Choose a new password',
      link: '{{ .ConfirmationURL }}',
      note: 'If you didn’t ask for this, ignore this email and your password stays the same. OwnersMarket never asks for your password by email or message.',
      reason: AUTH_REASON,
    }),
  },
];

const resendBody = (t: ResendTemplate) => ({
  name: t.name,
  alias: t.alias,
  from: FROM,
  reply_to: REPLY_TO,
  subject: t.subject,
  html: resendHtml(t),
  variables: Object.entries(t.variables).map(([key, fallback_value]) => ({ key, type: 'string', fallback_value })),
});

function build() {
  const out = new URL('../emails/', import.meta.url);
  mkdirSync(new URL('resend/', out), { recursive: true });
  mkdirSync(new URL('supabase-auth/', out), { recursive: true });
  for (const t of RESEND_TEMPLATES) writeFileSync(new URL(`resend/${t.alias}.html`, out), resendHtml(t) + '\n');
  for (const t of AUTH_TEMPLATES) writeFileSync(new URL(`supabase-auth/${t.file}.html`, out), t.html + '\n');
  console.log(`Built ${RESEND_TEMPLATES.length} Resend and ${AUTH_TEMPLATES.length} Supabase sign-in templates in emails/`);
}

async function push() {
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new Error('Set RESEND_API_KEY to a full-access key first.');
  const call = async (method: string, path: string, body?: unknown) => {
    await new Promise((r) => setTimeout(r, 600)); // stay under Resend's requests-per-second limit
    const res = await fetch(`https://api.resend.com${path}`, {
      method,
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 404 && method === 'GET') return null;
    if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`);
    return res.json() as Promise<{ id: string }>;
  };
  for (const t of RESEND_TEMPLATES) {
    const existing = await call('GET', `/templates/${t.alias}`);
    const saved = existing
      ? await call('PATCH', `/templates/${existing.id}`, resendBody(t))
      : await call('POST', '/templates', resendBody(t));
    await call('POST', `/templates/${saved!.id}/publish`);
    console.log(`${existing ? 'Updated' : 'Created'} and published: ${t.name}`);
  }
}

if (process.argv[1]?.endsWith('email-templates.mts')) {
  build();
  if (process.argv.includes('push')) await push();
}
