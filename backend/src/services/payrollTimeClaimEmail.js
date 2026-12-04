import { bonusEmailBrand } from './payrollBonusEmail.js';
import { buttonTextColor } from '../utils/agencyBrandColor.js';
export const TIME_CLAIM_EMAIL_TEMPLATE = 'payroll_time_claim_added';
const e = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const money = value => Number(value).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
const wallTime = value => {
  const [hour, minute] = String(value).split(':');
  return `${Number(hour) % 12 || 12}:${minute} ${Number(hour) >= 12 ? 'PM' : 'AM'}`;
};
const zoneName = value => ({ 'America/Denver': 'Mountain time', 'America/Chicago': 'Central time',
  'America/New_York': 'Eastern time', 'America/Los_Angeles': 'Pacific time', 'America/Phoenix': 'Arizona time' })[value] || value;

export function buildPayrollTimeClaimEmail({ agency, recipientName, reason, awardedBy, periodLabel, payrollEmail, appUrl, notice }) {
  const brand = bonusEmailBrand(agency);
  const snapshot = typeof notice.snapshot_json === 'string' ? JSON.parse(notice.snapshot_json) : notice.snapshot_json || {};
  const facts = [
    ['Time recorded', snapshot.totalMinutes > 0 ? `${snapshot.totalMinutes} minutes` : 'See your claim in the app'],
    ['Date', /^\d{4}-\d{2}-\d{2}$/.test(snapshot.claimDate || '') ? new Date(`${snapshot.claimDate}T12:00:00Z`).toLocaleDateString('en-US', { dateStyle: 'long', timeZone: 'UTC' }) : snapshot.claimDate],
    ['Meeting time', snapshot.startTime && snapshot.endTime ? `${wallTime(snapshot.startTime)}–${wallTime(snapshot.endTime)} (${zoneName(snapshot.timeZone)})` : null],
    ['Pay category', snapshot.categoryLabel || 'Time claim'],
    ['Assigned hourly rate', snapshot.hourlyRate > 0 ? money(snapshot.hourlyRate) : 'Payroll will confirm your assigned rate'],
    ['Estimated pay', snapshot.hourlyRate > 0 && snapshot.totalMinutes > 0 ? money(snapshot.hourlyRate * snapshot.totalMinutes / 60) : null],
    ['Added by', awardedBy]
  ].filter(([, value]) => value);
  const subject = `${recipientName}, a time claim was added for you`;
  const html = `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" data-payroll-time-claim-email="1" data-tenant-email-chrome="1" style="font-family:Arial,Helvetica,sans-serif;background:#e8e8df;color:#33483c;">
<tr><td align="center" style="padding:24px 12px;"><table role="presentation" width="600" cellspacing="0" cellpadding="0" style="width:100%;max-width:600px;background:#f8f4eb;border-top:5px solid ${brand.color};">
<tr><td style="padding:30px;color:${brand.color};font-size:22px;font-weight:bold;letter-spacing:2px;">${e(brand.name)}</td></tr>
<tr><td style="padding:12px 30px 24px;"><p style="font-size:11px;letter-spacing:2px;">YOUR TIME MATTERS</p><h1 style="font-family:Georgia,serif;font-size:40px;line-height:1.15;font-weight:normal;color:${brand.color};">Your time,<br><em>taken care of.</em></h1><p style="font-size:16px;line-height:1.8;">${e(recipientName)}, a time claim has been added for you. Thank you for the time and care you bring to our team.</p>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:${brand.color};color:${buttonTextColor(brand.color)};border-radius:12px;">${facts.map(([label, value]) => `<tr><td style="padding:12px 20px;font-size:12px;width:40%;">${e(label)}</td><td style="padding:12px 20px;font-size:14px;overflow-wrap:anywhere;">${e(value)}</td></tr>`).join('')}</table>
<p style="font-size:12px;letter-spacing:1px;margin-top:28px;">WHAT IT’S FOR</p><p style="font-size:16px;line-height:1.8;white-space:pre-line;">${e(reason)}</p><p style="font-size:13px;line-height:1.8;">Submitted for payroll review. ${e(periodLabel)}. Payroll will confirm the final amount before payment.</p>
<a href="${e(appUrl)}" style="display:block;padding:16px 20px;text-align:center;text-decoration:none;border-radius:6px;background:${brand.color};color:${buttonTextColor(brand.color)};font-size:14px;font-weight:bold;">View your time claim in the app ↗</a><p style="font-size:11px;text-align:center;line-height:1.7;">Any estimate is before withholding. Questions or a correction? Contact Payroll.</p></td></tr>
<tr><td style="padding:22px 30px;background:#eeeee2;font-size:12px;line-height:1.8;">${e(agency.name)} Payroll · <a style="color:${brand.color};" href="mailto:${e(payrollEmail)}">${e(payrollEmail)}</a></td></tr></table></td></tr></table>`;
  return { subject, html, text: `${brand.name}\n\n${recipientName}, a time claim has been added for you.\n\n${facts.map(([label, value]) => `${label}: ${value}`).join('\n')}\n\nWhat it’s for: ${reason}\n\nSubmitted for payroll review. ${periodLabel}. Payroll will confirm the final amount before payment.\n\nView your time claim: ${appUrl}\n\n${agency.name} Payroll: ${payrollEmail}` };
}
