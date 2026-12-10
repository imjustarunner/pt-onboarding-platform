import { EMAIL_RESPONSIVE_STYLES } from '../utils/emailResponsiveLayout.js';
import { getMedicalBillingFlags } from './medicalBillingFlags.service.js';
import { publicUploadsUrlFromStoredPath } from '../utils/uploads.js';

import { INNER_STRENGTH_EMAIL_MARK } from '../constants/platformBranding.js';
export const SCHOOL_ENROLLMENT_SENDER_NAME = 'Schools Team';
export const isClinicalPortalIdentity = identity => ['clinical_enrollment_portal', 'clinical_appointment_reminders', 'school_enrollment_portal'].includes(identity?.identity_key);
export const isPortalIdentity = identity => isClinicalPortalIdentity(identity) || identity?.identity_key === 'enrollment_portal';
export const portalSenderName = identity => identity?.identity_key === 'clinical_appointment_reminders' ? 'AuricWell Notifications'
  : identity?.identity_key === 'clinical_enrollment_portal' ? 'AuricWell Portal'
  : identity?.identity_key === 'school_enrollment_portal' ? SCHOOL_ENROLLMENT_SENDER_NAME
  : identity?.display_name;
export const escapePortalHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const publicUrl = value => {
  try { const url = new URL(value); return url.protocol === 'https:' && !/^(localhost|127\.|\[::1\])/.test(url.hostname) ? url.href : ''; } catch { return ''; }
};

export function enrollmentMailBrand({ agency, domain, school = false, channel = null, clinicalOverride }) {
  const clinical = clinicalOverride ?? (!['tutoring', 'learning', 'coaching', 'consulting'].includes(channel)
    && (school || getMedicalBillingFlags(agency?.feature_flags || {}).clinicalChartEnabled));
  const name = agency.official_name || agency.name;
  const rawLogo = agency.logo_url || agency.logo_path || agency.icon_file_path;
  let agencyLogo = publicUrl(rawLogo) || publicUrl(rawLogo ? publicUploadsUrlFromStoredPath(rawLogo) : '');
  const slug = String(agency.slug || agency.portal_url || '').toLowerCase();
  if (slug === 'itsco' || name === 'ITSCO') agencyLogo = 'https://itsco.health/assets/plotline/careers/itsco-logo.png';
  if (['tisi','innerstrength','inner-strength','the-inner-strength-institute'].includes(slug) || /inner strength institute/i.test(name)) agencyLogo = INNER_STRENGTH_EMAIL_MARK;
  if (slug === 'nlu' || name === 'Next Level Up') agencyLogo = 'https://nextleveluplcc.com/assets/nlu/logo.png';
  return {
    clinical, learning: !clinical && ['tutoring','learning'].includes(channel), name, agencyLogo,
    displayName: clinical ? 'AuricWell Portal' : `${name} Portal`,
    fromEmail: clinical ? 'portal@auricwell.com' : `portal@${domain}`,
    replyTo: `support@${domain}`,
    products: [school && 'SchoolCareBridge · school coordination', clinical && 'AuricWell · clinical portal'].filter(Boolean)
  };
}

export function portalMessageHtml({ text, linkUrl, linkLabel = 'Open your portal' }) {
  const href = publicUrl(linkUrl);
  return String(text || '').trim().split(/\n\s*\n/).map(paragraph => {
    if (href && paragraph.trim() === linkUrl) return `<p style="margin:24px 0"><a href="${escapePortalHtml(href)}" style="display:inline-block;background:#16457c;color:#ffffff;padding:14px 22px;border-radius:8px;text-decoration:none;font-weight:700">${escapePortalHtml(linkLabel)}</a></p>`;
    return `<p style="margin:0 0 18px;line-height:1.65">${escapePortalHtml(paragraph).replaceAll('\n', '<br>')}</p>`;
  }).join('\n');
}

// This frame belongs to the portal, not to the staff member initiating a send.
// All text identities remain visible when the recipient blocks remote images.
export function renderPortalEmail({ brand, text, html, linkUrl, linkLabel, locale = 'en' }) {
  if (/data-portal-email="v[12]"/.test(String(html || ''))) return html;
  const e = escapePortalHtml;
  const spanish = locale === 'es';
  const mark = brand.clinical ? 'https://auricwell.com/auricwell/logo.png' : brand.agencyLogo;
  const name = brand.clinical ? 'AuricWell' : brand.name;
  const label = brand.clinical ? brand.displayName.replace(/^AuricWell\s*/, '') : 'Portal';
  const agencyTag = brand.clinical ? `<td class="email-header-agency" align="right" valign="middle" style="padding-left:16px"><table role="presentation" cellspacing="0" cellpadding="0" align="right"><tr>${brand.agencyLogo ? `<td valign="middle" style="padding-right:7px"><img src="${e(brand.agencyLogo)}" alt="" width="38" style="display:block;width:38px;height:auto;border:0"></td>` : ''}<td valign="middle" style="font-size:19px;font-weight:700;color:#234166;line-height:1.3">${e(brand.name)}</td></tr></table></td>` : '';
  const school = brand.products.some(p => p.startsWith('SchoolCareBridge'));
  const scbIcon = 'https://mh4kidz.org/assets/schoolcarebridge/icon.png';
  const mh4Logo = 'https://mh4kidz.org/assets/mh4kidz/logo.webp';
  const schoolHeader = school
    ? `<table role="presentation" cellspacing="0" cellpadding="0" style="padding-top:10px"><tr><td valign="middle" style="padding-right:6px"><img src="${scbIcon}" width="18" height="18" alt="SchoolCareBridge" style="display:block;width:18px;height:18px;object-fit:contain;border:0"></td><td valign="middle" style="font-size:11px;color:#627187">${spanish ? 'Coordinación escolar mediante SchoolCareBridge' : 'School coordination through SchoolCareBridge'}</td></tr></table>`
    : '';
  const schoolFooter = school
    ? `<table role="presentation" data-schoolcarebridge="portal-footer" width="100%" cellspacing="0" cellpadding="0" style="margin-top:18px;background:#eef7f2;border:1px solid #cfe3d8;border-radius:8px;color:#183d35"><tr><td width="48" valign="middle" style="padding:12px 0 12px 14px"><img src="${scbIcon}" width="38" height="38" alt="SchoolCareBridge" style="display:block;width:38px;height:38px;object-fit:contain;border:0"></td><td valign="middle" style="padding:12px 12px;font-size:12px;line-height:1.45;color:#183d35"><strong>Part of the SchoolCareBridge network</strong><br>A program of MH4Kidz</td><td align="right" valign="middle" style="padding:12px 14px 12px 0"><img src="${mh4Logo}" width="72" alt="MH4Kidz" style="display:block;width:72px;height:auto;border:0"></td></tr></table>`
    : '';
  return `<!doctype html><html lang="${spanish ? 'es' : 'en'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${EMAIL_RESPONSIVE_STYLES}</head><body style="margin:0;padding:0"><table role="presentation" data-portal-email="v2" width="100%" cellspacing="0" cellpadding="0" style="background:#f4f6f9;font-family:Arial,Helvetica,sans-serif;color:#26364a"><tr><td align="center" class="email-frame" style="padding:12px 8px">
<table role="presentation" class="email-card" width="600" cellspacing="0" cellpadding="0" style="width:100%;max-width:600px;background:#ffffff;border:1px solid #dce4ed;border-top:3px solid #16457c;border-radius:8px">
<tr><td class="email-content-cell" style="padding:20px 24px;border-bottom:1px solid #e6ebf1">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" aria-label="${e(brand.displayName)}"><tr>
<td class="email-header-brand" valign="middle"><table role="presentation" cellspacing="0" cellpadding="0"><tr>${mark ? `<td width="42" valign="middle"><img src="${e(mark)}" alt="" width="32" style="display:block;width:32px;height:auto;border:0"></td>` : ''}
<td valign="middle"><div style="font-size:21px;line-height:1.15;font-weight:700;letter-spacing:-0.5px;color:#163e70">${e(name)}</div><div style="font-size:11px;line-height:1.4;letter-spacing:1.1px;color:#627187;margin-top:3px">${e(label).toUpperCase()}</div></td></tr></table></td>${agencyTag}
</tr></table>${schoolHeader}</td></tr>
<tr><td class="email-content-cell" style="padding:24px 24px 12px;font-size:15px;line-height:1.65;overflow-wrap:anywhere">${html || portalMessageHtml({ text, linkUrl, linkLabel })}</td></tr>
<tr><td class="email-content-cell" style="padding:20px 24px;border-top:1px solid #e6ebf1;font-size:12px;line-height:1.6;color:#627187"><strong style="color:#40536b">${e(brand.name)}</strong><span style="color:#a2adba"> &nbsp;·&nbsp; </span><a href="mailto:${e(brand.replyTo)}" style="color:#16457c;text-decoration:none">${spanish ? 'Contacte a su equipo de atención' : `Contact your ${brand.clinical ? 'care team' : 'team'}`}</a><br>${spanish ? `Enviado por ${e(brand.displayName)} para ${e(brand.name)}.` : brand.clinical ? `Delivered by ${e(brand.displayName)} for ${e(brand.name)}.` : `Delivered by ${e(brand.displayName)}.`}${schoolFooter}</td></tr>
</table></td></tr></table></body></html>`;
}
