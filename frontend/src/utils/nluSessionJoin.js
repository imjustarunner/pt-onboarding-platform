import { parseScheduleUtcInstant } from './scheduleEventInstants.js';

export function nluOrganization(id, slug) {
  const name = String(slug || '').toLowerCase();
  return (
    ['nlu', 'nextlevelup', 'nextleveluplcc', 'next-level-up'].includes(name) ||
    (Number(id) === 453 && name === 'nlu-qa-demo') ||
    (Number(id) === 454 && name === 'nlu-qa-learning')
  );
}

export function appointmentSessionMode(event, userId, now = Date.now()) {
  if (
    !Number(event?.appointmentId) ||
    !Number(userId) ||
    Number(event.providerId || event.providerUserId) !== Number(userId)
  )
    return null;
  if (
    event.audioOnly ||
    event.isCancelled ||
    event.isMissed ||
    !['unique_session', 'google_meet'].includes(event.videoRoomMode)
  )
    return null;
  if (/cancel|no.show|missed|complete|ended|declin/i.test(event.appointmentStatus || event.status || ''))
    return null;
  if (
    !event.videoVisit &&
    !['VIRTUAL', 'TELEHEALTH', 'VIDEO', 'ONLINE'].includes(String(event.modality || '').toUpperCase())
  )
    return null;
  return (event.endMs || Number(parseScheduleUtcInstant(event.endAt))) > now ? event.videoRoomMode : null;
}
