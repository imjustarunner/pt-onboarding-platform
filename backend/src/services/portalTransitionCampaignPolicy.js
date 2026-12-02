import {createHash} from 'node:crypto';

export const TRANSITION_TEMPLATE = 'portal_transition_campaign';
export const TRANSITION_ACTOR = 'auricwell_transition_campaign';
export const TRANSITION_BATCH_SIZE = 50;
export const TRANSITION_TIME_ZONE = 'America/Denver';
export const transitionHash = value => createHash('sha256').update(String(value || '').trim().toLowerCase()).digest('hex');
export const transitionEmail = value => String(value || '').trim().toLowerCase();
const slugs = {itsco:'itsco',nlu:'nlu',nextlevelup:'nlu',nextleveluplcc:'nlu','next-level-up':'nlu'};
export function transitionPractice(slug) {
  const key = slugs[String(slug || '').toLowerCase()];
  return key ? {key,from:key === 'itsco' ? 'support@itsco.health' : 'support@nextleveluplcc.com',
    guide:`https://auricwell.com/${key}transition`} : null;
}
export function transitionEnabled(env = process.env) {
  return env.PORTAL_TRANSITION_CAMPAIGN_ENABLED === 'true'
    && /^[\w .:/-]{8,200}$/.test(env.PORTAL_TRANSITION_CAMPAIGN_APPROVAL_REFERENCE || '');
}

// A short recovery window tolerates instance restarts. Missed windows are never
// caught up later, and the persisted window key is independent of UTC/DST.
export function transitionWindow(now = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {timeZone:TRANSITION_TIME_ZONE,
    year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
    .formatToParts(now).map(p=>[p.type,p.value]));
  if (!['09','15'].includes(parts.hour) || Number(parts.minute) >= 30) return null;
  return `${parts.year}-${parts.month}-${parts.day}:${parts.hour}`;
}
export function permittedTransitionRelationship(row) {
  let p;
  try {p = typeof row?.permissions_json === 'string' ? JSON.parse(row.permissions_json) : row?.permissions_json || {};} catch {return false;}
  return Number(row?.access_enabled) === 1 && p && typeof p === 'object' && !Array.isArray(p)
    && !['pendingGuardianVerification','coGuardianInviteRestricted','noView','noViewOtherGuardian','noContact',
      'no_contact','contactRestricted','revoked','relationshipRevoked','billingOnly'].some(key=>p[key]);
}
export function transitionCandidateAllowed(row) {
  const email = transitionEmail(row.email);
  return !!transitionPractice(row.agency_slug) && permittedTransitionRelationship(row)
    && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)
    && !/@(?:example\.(?:com|org|net)|test\.com|localhost)$/.test(email)
    && email !== 'testing@itsco.health' && !Number(row.has_password) && !Number(row.has_signed_in)
    && !Number(row.previous_invite) && !Number(row.ambiguous_email);
}

// The store serializes this work under a database advisory lock. Attempts are
// reserved durably before delivery; a crash can never create a second allowance.
export async function dispatchTransitionWindow({store,prepare,deliver,now=()=>new Date(),canRun}) {
  const key = transitionWindow(now());
  if (!key || !await canRun()) return {status:'outside_window',attempted:0};
  const window = await store.openWindow(key);
  if (window.completed_at) return {status:'completed',attempted:0};
  let attempted = 0;
  while (transitionWindow(now()) === key && await canRun()) {
    const item = await store.claimNext(key);
    if (!item) {await store.completeWindow(key); return {status:'completed',attempted};}
    attempted++;
    let message;
    try {message = await prepare(item);}
    catch {await store.finish(item,'held','preparation_failed'); continue;}
    if (!message?.ready) {
      await store.finish(item,message?.ineligible ? 'waiting' : 'held',message?.reason || 'not_ready');
      continue;
    }
    if (transitionWindow(now()) !== key || !await canRun()) {
      await store.finish(item,'held','window_closed'); break;
    }
    try {
      const result = await deliver(item,message);
      if (result?.id && !result.redirected) await store.finish(item,'sent',null,result);
      else if (result?.skipped) await store.finish(item,'held',result.reason || 'delivery_held',result);
      else await store.finish(item,'unknown','delivery_unconfirmed',result);
    } catch {
      // A provider can accept a message before a connection fails. Never retry
      // an uncertain send automatically, even if a later receipt write failed.
      await store.finish(item,'unknown','delivery_unconfirmed');
    }
  }
  return {status:'paused',attempted};
}
