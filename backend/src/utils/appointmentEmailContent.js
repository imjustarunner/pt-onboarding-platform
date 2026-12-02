import { escapePortalHtml as e } from '../services/portalEmailBranding.service.js';
import {parseUtcDate} from './officeEventDateTime.util.js';

export function appointmentEmailLinks(appointment, links, join, now=Date.now()) {
  if (!join?.url) return links;
  const entry={label:join.label || 'Join tutoring session',url:join.url,action:'join'};
  const start=+parseUtcDate(appointment.startAt),end=+parseUtcDate(appointment.endAt);
  return now>=start-30*60000 && now<=end+30*60000 ? [entry,...links] : [...links,entry];
}

// Inline styles and the appointment marker preserve the action hierarchy in the
// portal email formatter and in clients that strip the document style sheet.
const tutoringButtons = {
  summary: ['#173c68', '#ffffff', '#173c68', '13px 22px', '16px', '700'],
  join: ['#173c68', '#ffffff', '#173c68', '13px 22px', '16px', '700'],
  confirm: ['#096978', '#ffffff', '#096978', '12px 19px', '15px', '700'],
  review: ['#e9f4f8', '#164464', '#aac8d7', '11px 17px', '14px', '700'],
  reschedule: ['#edf4fb', '#25496e', '#b9ccdf', '9px 14px', '14px', '600'],
  cancel: ['#fff2f2', '#8b333d', '#e7c6cb', '8px 13px', '13px', '600']
};
export function appointmentCta({label, url, action = 'review'}, {primary = false, tutoring = true} = {}) {
  const [background,color,border,padding,size,weight] = tutoringButtons[action] || tutoringButtons.review;
  const join = action === 'join';
  const fill = join && !tutoring ? '#16457c' : background;
  return `<p style="margin:${join ? '20px 0' : '10px 0'};text-align:${join ? 'center' : 'left'}"><a data-appointment-action="${primary ? 'primary' : 'secondary'}"${join ? ' data-appointment-join="true"' : ''} href="${e(url)}" style="display:inline-block;max-width:100%;box-sizing:border-box;text-align:center;text-decoration:none;border:1px solid ${join && !tutoring ? fill : border};border-radius:8px;background:${fill};color:${color};padding:${padding};font-size:${size};font-weight:${weight};line-height:1.4">${e(label)}</a></p>`;
}

// Keep the confirmation prominent through the shared automated-email formatter.
export function appointmentActionsHtml(links, {tutoring = false} = {}) {
  return links.map(({label, url, action}, index) => {
    const primary = index === 0;
    if (action === 'join' || tutoring) {
      return appointmentCta({label, url, action}, {primary, tutoring});
    }
    return `<p style="margin:${primary ? '24px 0 14px' : '10px 0'}"><a data-appointment-action="${primary ? 'primary' : 'secondary'}" href="${e(url)}" style="display:block;text-align:center;text-decoration:none;border:1px solid ${primary ? '#16457c' : '#cbd6e3'};border-radius:8px;background:${primary ? '#16457c' : '#ffffff'};color:${primary ? '#ffffff' : '#40536b'};padding:${primary ? '18px 24px' : '9px 14px'};font-size:${primary ? '18px' : '13px'};font-weight:${primary ? '700' : '400'}">${e(label)}</a></p>`;
  }).join('');
}

export function appointmentPortalActionHtml({label='Review my appointments',url}, options={}) {
  if(!url)return '';
  return appointmentCta({label,url,action:'review'},{primary:true,tutoring:false,...options})
    + `<p data-appointment-fallback="true" style="font-size:12px;line-height:1.5;overflow-wrap:anywhere">If the button does not open, use this link: <a href="${e(url)}">${e(url)}</a></p>`;
}
