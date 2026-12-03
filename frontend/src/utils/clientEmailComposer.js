import {openEmailComposer} from './emailComposerWindow';
export function isClientRecipient(person) {
  return Number(person?.clientId) > 0 && person?.personKey === `client:${person.clientId}@${person.agencyId}`;
}
export async function resolveClientEmail(api,clientId,agencyId) {
  const key = `client:${clientId}@${agencyId}`;
  const {data} = await api.get(`/messages/hub/people/${encodeURIComponent(key)}`, {params:{agencyId},headers:{'X-Agency-Id':String(agencyId)},skipGlobalLoading:true});
  const person = data?.person;
  if (!isClientRecipient(person) || person.personKey !== key) throw new Error('This client is unavailable for messaging in this agency.');
  if (!person.email) throw new Error('Add the client’s own email in Demographics to send email.');
  return person;
}
export function composeClientEmail(router,person) {
  openEmailComposer(router,{mode:'new',agencyId:person.agencyId,clientId:person.clientId,to:person.email});
}

export function guardianEmailRecipients(guardians, { intakeEmail, intakeName, intakeIsSelf } = {}) {
  const people = new Map();
  const linkedEmails = new Set();
  for (const guardian of guardians || []) {
    const email = String(guardian.email || '').trim().toLowerCase();
    if (!email) continue;
    linkedEmails.add(email);
    let permissions = guardian.permissions_json;
    if (typeof permissions === 'string') {
      try { permissions = JSON.parse(permissions); } catch { continue; }
    }
    if (String(guardian.relationship_type || '').toLowerCase() === 'self' || permissions?.relationshipRevoked) continue;
    const name = [guardian.first_name, guardian.last_name].filter(Boolean).join(' ') || 'Guardian';
    people.set(email, { email, name });
  }
  const email = String(intakeEmail || '').trim().toLowerCase();
  if (email && !intakeIsSelf && !linkedEmails.has(email)) people.set(email, { email, name: intakeName || 'Guardian from intake' });
  return [...people.values()];
}
