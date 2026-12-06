import {isAuricwellQaAgency} from '../utils/auricwellQaPolicy.js';
export function familyNotificationReplyTo(context) {
  if(isAuricwellQaAgency(context.tenant))return 'testing@itsco.health';
  const domain=String(context.domain||String(context.brand?.replyTo||'').split('@')[1]||'').trim().toLowerCase();
  if(!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain))throw new Error('Configure the agency Messages mailbox domain.');
  return `messages@${domain}`;
}
