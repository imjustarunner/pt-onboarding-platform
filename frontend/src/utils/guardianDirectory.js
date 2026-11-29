export function guardianDirectoryMatches(guardian, query) {
  const words=String(query||'').trim().toLowerCase().split(/\s+/).filter(Boolean);
  const text=[guardian.first_name,guardian.last_name,guardian.email,guardian.phone,guardian.agencies,guardian.school_names,
    ...(guardian.linked_clients||[]).map(client=>client.name)].filter(Boolean).join(' ').toLowerCase();
  const digits=String(guardian.phone||'').replace(/\D/g,'');
  return words.every(word=>text.includes(word)||(/^[\d()+.-]+$/.test(word)&&word.replace(/\D/g,'').length>1&&digits.includes(word.replace(/\D/g,''))));
}
export const guardianAccountPath=(id,slug='')=>`${slug?`/${encodeURIComponent(slug)}`:''}/admin/users/${Number(id)}`;

export function scheduleGuardianDestination({ id, slug, role, agencyId, clientId }) {
  const query = agencyId ? { agencyId: String(agencyId) } : {};
  if (['admin', 'support', 'super_admin'].includes(role)) {
    return { path: guardianAccountPath(id, slug), query: { ...query, tab: 'account', section: 'workspace-security' } };
  }
  const prefix = slug ? `/${encodeURIComponent(slug)}` : '';
  if (clientId) query.clientId = String(clientId);
  return { path: `${prefix}/guardian-contacts/${Number(id)}`, query };
}

export function guardianNotificationDelivery(preferences = {}) {
  return {
    email_enabled: ![false, 0, '0', 'false'].includes(preferences.email_enabled),
    sms_enabled: [true, 1, '1', 'true'].includes(preferences.sms_enabled),
    in_app_enabled: true
  };
}
