import { buttonTextColor } from '../utils/agencyBrandColor.js';

export const BONUS_EMAIL_TEMPLATE = 'payroll_bonus_applied';
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
const money = amount => Number(amount).toLocaleString('en-US', { style: 'currency', currency: 'USD' });

export function bonusEmailBrand(agency) {
  const slug = String(agency.slug || agency.portal_url || '').toLowerCase();
  let palette = agency.color_palette || {};
  if (typeof palette === 'string') { try { palette = JSON.parse(palette); } catch { palette = {}; } }
  const primary = /^#[a-f0-9]{6}$/i.test(palette.primary || '') ? palette.primary : null;
  // Owner-approved bonus colors take precedence over older dashboard palettes.
  if (/nlu|nextlevel/.test(slug)) return { name: 'Next Level Up', color: '#2458a6', image: 'nlu', label: 'Appreciation bonus' };
  if (/tisi|innerstrength/.test(slug)) return { name: 'Inner Strength', color: '#183453', image: 'innerstrength', label: 'Appreciation bonus' };
  if (slug === 'itsco') return { name: 'ITSCO', color: '#173f2e', image: 'itsco', label: 'Appreciation bonus' };
  return { name: agency.name || 'Your team', color: primary || '#173f2e', image: 'itsco', label: 'Appreciation bonus' };
}

export function buildPayrollBonusEmail({ agency, recipientName, amount, totalAmount = amount, reason, awardedBy, periodLabel, payrollEmail, appUrl, assetBaseUrl, correction = false }) {
  const brand = bonusEmailBrand(agency);
  const e = escapeHtml;
  const textColor = buttonTextColor(brand.color);
  const subject = correction ? `${recipientName}, your bonus was updated` : `${recipientName}, a little extra thanks from ${awardedBy}`;
  const title = correction ? 'Your bonus<br>has been updated.' : 'A little extra,<br><em>just for you.</em>';
  const amountParts = money(correction ? totalAmount : amount).slice(1).split('.');
  const displayedAmount = money(correction ? totalAmount : amount);
  const explanation = correction ? `Your bonus total for this pay period is now ${displayedAmount}.` : `${displayedAmount} has been added to your pay period.`;
  const imageUrl = `${String(assetBaseUrl).replace(/\/$/, '')}/email-branding/${brand.image}/bonus-gift.jpg`;
  const body = `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" data-payroll-bonus-email="1" data-tenant-email-chrome="1" style="background:#e8e8df;font-family:Arial,Helvetica,sans-serif;color:#394b3b;">
<tr><td align="center" style="padding:24px 12px;"><table role="presentation" width="600" cellspacing="0" cellpadding="0" style="width:100%;max-width:600px;background:#f8f4eb;border-top:5px solid ${brand.color};">
<tr><td style="padding:28px 36px 20px;font-size:22px;letter-spacing:2px;font-weight:bold;color:${brand.color};">${e(brand.name)}</td></tr>
<tr><td align="center" style="padding:18px 24px 0;"><div style="font-size:11px;letter-spacing:1px;color:#5e6d54;">${correction ? 'BONUS UPDATE FOR' : 'A THANK-YOU FOR'} ${e(recipientName.toUpperCase())}</div><h1 style="font-family:Georgia,serif;font-weight:normal;font-size:49px;line-height:1.08;letter-spacing:-1px;margin:14px 0 6px;color:${brand.color};">${title}</h1></td></tr>
${correction ? '' : `<tr><td><img src="${e(imageUrl)}" alt="A gift envelope with an ivory note and gold ribbon" width="600" style="width:100%;max-width:600px;height:auto;display:block;border:0;"></td></tr>`}
<tr><td style="padding:12px 28px 0;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:${brand.color};color:${textColor};border-radius:12px;"><tr><td style="padding:25px 28px 12px;font-size:11px;letter-spacing:1px;">${e(correction ? 'UPDATED BONUS TOTAL' : brand.label.toUpperCase())}<div style="font-size:13px;letter-spacing:0;margin-top:8px;">From ${e(awardedBy)}</div><div style="font-size:76px;line-height:1.1;letter-spacing:-3px;margin:14px 0;"><span style="font-size:29px;vertical-align:top;line-height:1.5;">$</span>${e(amountParts[0])}<span style="font-size:30px;vertical-align:top;line-height:1.5;">.${amountParts[1]}</span></div></td></tr><tr><td style="padding:0 28px 23px;font-size:12px;line-height:1.7;">${e(correction ? 'Updated in your pay period' : 'Applied to your pay period')}<br>${e(periodLabel)}</td></tr></table></td></tr>
<tr><td style="padding:28px 36px 0;font-size:16px;line-height:1.8;"><p style="margin:0 0 16px;font-weight:bold;color:${brand.color};">${e(recipientName)},</p><div style="white-space:pre-line;">${e(reason)}</div>${correction ? `<p>${e(explanation)}</p>` : `<p style="font-family:Georgia,serif;font-size:28px;line-height:1.3;color:${brand.color};margin:24px 0 18px;">You are appreciated!</p>`}<p style="font-size:12px;margin:20px 0 0;">With gratitude,<br><span style="font-family:Georgia,serif;font-style:italic;font-size:26px;color:${brand.color};">${e(awardedBy)}</span></p></td></tr>
<tr><td style="padding:25px 36px 28px;"><a href="${e(appUrl)}" style="display:block;text-align:center;background:${brand.color};color:${textColor};border-radius:6px;padding:15px 20px;text-decoration:none;font-size:14px;font-weight:bold;">View your bonus in the app &nbsp;↗</a><p style="font-size:11px;line-height:1.6;text-align:center;color:#68715e;margin:12px 0 0;">Included in the pay period above. Amount shown before withholding.</p></td></tr>
<tr><td style="background:#eeeee2;padding:20px 36px;font-size:12px;line-height:1.7;color:#53644c;">${e(agency.name)} Payroll · <a href="mailto:${e(payrollEmail)}" style="color:${brand.color};">${e(payrollEmail)}</a></td></tr>
</table></td></tr></table>`;
  return { subject, html: body, text: `${brand.name}\n\n${recipientName},\n\n${explanation}\nPay period ${periodLabel}\n\n${reason}\n\n${correction ? '' : 'You are appreciated!\n\n'}With gratitude,\n${awardedBy}\n\nView your bonus in the app\n${appUrl}\n\n${agency.name} Payroll · ${payrollEmail}\nAmount shown before withholding.` };
}
