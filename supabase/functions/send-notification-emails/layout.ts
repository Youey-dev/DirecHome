// The look of every OwnersMarket email: header, optional photo or home card, button, footer.
// Used by the notification emails (template.ts) and by the Resend and Supabase sign-in
// templates (scripts/email-templates.mts), so they always match. No imports.
//
// The name, headings and yellow label follow the lawn sign. Email apps can't be relied on to load
// its lettering, so LETTERING falls back to the condensed fonts phones and computers come with.
//
// Email apps are old-fashioned on purpose here: tables, inline styles, no web fonts, and a
// separate button size for Outlook. Change colours in one place, below.

const C = {
  brand: "#0F5A40",
  ink: "#16261D",
  body: "#33433A",
  muted: "#5E6E64",
  page: "#EEF2EF",
  soft: "#F4F6F4",
  fern: "#DCE8DF",
  line: "#D5DED7",
  amber: "#8A4B00",
  amberBg: "#FDF3DC",
  sign: "#F2C14E",
};
const FONT = "'Hanken Grotesk',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const LETTERING = "'Barlow Condensed','Roboto Condensed','Avenir Next Condensed','Arial Narrow','Hanken Grotesk',Arial,sans-serif";

export const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** The home an email is about. Every field is already public on the listing page. */
export interface HomeCard {
  headline: string;
  place: string;
  price: string;
  /** The old price, shown crossed out after a price drop */
  was?: string;
  /** e.g. "3 bed · 2 bath · 1,450 sq ft" */
  facts?: string;
  /** Full-size photo, for the large card */
  photo?: string;
  /** Small photo, for the compact card */
  thumb?: string;
}

export interface EmailContent {
  /** Site address, used for the logo and links */
  site: string;
  /** Small label above the heading, e.g. "Viewing request" */
  label: string;
  /** "amber" for things that need care or were called off */
  tone?: "green" | "amber";
  /** The line shown beside the subject in the inbox */
  preview: string;
  hello: string;
  title: string;
  /** Plain text; line breaks are kept */
  body?: string;
  /** Someone's own words, shown as a quote */
  quote?: string;
  /** A one-time code, shown large. The link becomes a small text link under it. */
  code?: string;
  home?: HomeCard;
  /** Large photo above the heading, or a small row under the text */
  homeStyle?: "large" | "compact";
  steps?: string[];
  button: string;
  link: string;
  note?: string;
  /** Why they got this email */
  reason: string;
  /** Left out for sign-in emails, which can't be turned off */
  prefs?: string;
  address?: string;
}

const table = (attrs = "") => `<table role="presentation" cellpadding="0" cellspacing="0" border="0"${attrs ? ` ${attrs}` : ""}>`;

function priceLine(h: HomeCard, size: number): string {
  const was = h.was ? ` <span style="font-size:14px;font-weight:400;color:${C.muted};text-decoration:line-through;">${escapeHtml(h.was)}</span>` : "";
  return `<span style="font-size:${size}px;font-weight:700;color:${C.ink};">${escapeHtml(h.price)}</span>${was}`;
}

function homeDetails(h: HomeCard, size: number): string {
  return `${priceLine(h, size)}<br>
<span style="font-size:15px;line-height:1.4;color:${C.ink};">${escapeHtml(h.headline)}</span><br>
<span style="font-size:14px;line-height:1.5;color:${C.muted};">${escapeHtml(h.place)}${h.facts ? `<br>${escapeHtml(h.facts)}` : ""}</span>`;
}

function compactHome(h: HomeCard, link: string): string {
  const pic = h.thumb
    ? `<td width="112" valign="top" style="padding:12px 0 12px 12px;"><a href="${escapeHtml(link)}"><img src="${escapeHtml(h.thumb)}" width="100" alt="Photo of the home" style="display:block;width:100px;height:auto;border:0;border-radius:8px;"></a></td>`
    : "";
  return `${table(`width="100%" style="margin:0 0 24px;background:${C.soft};border:1px solid ${C.line};border-radius:12px;"`)}<tr>${pic}
<td valign="top" style="padding:12px 14px;">${homeDetails(h, 17)}</td></tr></table>`;
}

export function renderEmail(c: EmailContent): string {
  const amber = c.tone === "amber";
  const large = c.home && c.homeStyle === "large" ? c.home : undefined;
  const link = escapeHtml(c.link);
  const p = (s: string, style: string) => `<p style="margin:0 0 20px;${style}">${s}</p>`;

  const photo = large?.photo
    ? `<tr><td style="padding:0;"><a href="${link}"><img src="${escapeHtml(large.photo)}" width="560" alt="Photo of the home" style="display:block;width:100%;max-width:560px;height:auto;border:0;"></a></td></tr>`
    : "";

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light">
<title>${escapeHtml(c.title)}</title>
<style>@media (max-width:480px){.pad{padding-left:20px!important;padding-right:20px!important}}</style>
</head>
<body style="margin:0;padding:0;background:${C.page};font-family:${FONT};color:${C.ink};-webkit-text-size-adjust:100%;">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:${C.page};">${escapeHtml(c.preview)}${"&#847;&zwnj;&nbsp;".repeat(60)}</div>
${table(`width="100%" bgcolor="${C.page}" style="background:${C.page};"`)}
<tr><td align="center" style="padding:24px 12px;">
<!--[if mso]><table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
${table(`width="100%" style="max-width:560px;"`)}
<tr><td style="padding:0 4px 16px;">
<a href="${escapeHtml(c.site)}" style="text-decoration:none;color:${C.brand};">${table()}<tr>
<td valign="middle"><img src="${escapeHtml(c.site)}/apple-touch-icon.png" width="40" height="40" alt="" style="display:block;border:0;border-radius:10px;"></td>
<td valign="middle" style="padding-left:10px;font-family:${LETTERING};font-size:25px;font-weight:700;line-height:1;color:${C.brand};">OwnersMarket</td>
</tr></table></a>
</td></tr>
<tr><td>
${table(`width="100%" bgcolor="#ffffff" style="background:#ffffff;border:1px solid ${C.line};border-top:4px solid ${C.brand};border-radius:14px;border-collapse:separate;overflow:hidden;"`)}
${photo}
<tr><td class="pad" style="padding:28px 32px 32px;font-family:${FONT};">
<span style="display:inline-block;margin:0 0 14px;padding:4px 10px;border-radius:5px;background:${amber ? C.amberBg : C.sign};font-family:${LETTERING};font-size:16px;font-weight:700;line-height:1.3;color:${amber ? C.amber : C.ink};">${escapeHtml(c.label)}</span>
<h1 style="margin:0 0 16px;font-family:${LETTERING};font-size:30px;line-height:1.1;font-weight:700;color:${C.ink};">${escapeHtml(c.title)}</h1>
${p(escapeHtml(c.hello), `font-size:16px;line-height:1.55;color:${C.body};margin-bottom:8px;`)}
${c.body ? p(escapeHtml(c.body), `font-size:16px;line-height:1.55;color:${C.body};white-space:pre-line;`) : ""}
${c.quote ? `${table(`width="100%" style="margin:0 0 24px;"`)}<tr><td style="padding:14px 18px;background:${C.soft};border-left:4px solid ${C.brand};border-radius:0 10px 10px 0;font-size:16px;line-height:1.55;color:${C.ink};white-space:pre-line;">${escapeHtml(c.quote)}</td></tr></table>` : ""}
${large ? `<p style="margin:0 0 24px;padding:16px 0 0;border-top:1px solid ${C.line};line-height:1.5;">${homeDetails(large, 22)}</p>` : ""}
${c.home && !large ? compactHome(c.home, c.link) : ""}
${c.steps?.length ? `${table(`width="100%" style="margin:0 0 24px;"`)}${c.steps.map((s, i) => `<tr><td width="38" valign="top" style="padding:6px 0;"><div style="width:26px;height:26px;border-radius:13px;background:${C.fern};font-size:14px;font-weight:700;line-height:26px;text-align:center;color:${C.brand};">${i + 1}</div></td><td valign="top" style="padding:7px 0;font-size:16px;line-height:1.5;color:${C.body};">${escapeHtml(s)}</td></tr>`).join("")}</table>` : ""}
${c.code ? `${table(`width="100%" style="margin:0 0 20px;"`)}<tr><td align="center" style="padding:18px 12px;background:${C.soft};border:1px solid ${C.line};border-radius:12px;font-size:34px;font-weight:700;line-height:1.2;letter-spacing:6px;color:${C.ink};">${escapeHtml(c.code)}</td></tr></table>
<p style="margin:0;font-size:14px;line-height:1.55;color:${C.muted};">${escapeHtml(c.button)} <a href="${link}" style="color:${C.brand};">Confirm with a link instead</a>.</p>` : `${table()}<tr><td align="center" bgcolor="${C.brand}" style="border-radius:10px;background:${C.brand};mso-padding-alt:14px 26px;">
<a href="${link}" style="display:inline-block;padding:14px 26px;font-family:${FONT};font-size:16px;font-weight:600;line-height:1.25;color:#ffffff;text-decoration:none;">${escapeHtml(c.button)}</a>
</td></tr></table>`}
${c.note ? `<p style="margin:24px 0 0;font-size:14px;line-height:1.55;color:${C.muted};">${escapeHtml(c.note)}</p>` : ""}
</td></tr></table>
</td></tr>
<tr><td class="pad" style="padding:20px 32px 8px;font-family:${FONT};font-size:13px;line-height:1.6;color:${C.muted};">
<strong style="font-weight:600;">OwnersMarket</strong> · For sale by owner across Canada<br>
${escapeHtml(c.reason)}
${c.prefs ? `<a href="${escapeHtml(c.prefs)}" style="color:${C.brand};">Turn these emails off</a>.` : ""}
${c.address ? `<br>${escapeHtml(c.address)}` : ""}
</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table>
</body></html>`.replace(/\n{2,}/g, "\n");
}
