// Owner's November 30 rollout list. Labels are suggestions, never database IDs
// or authority to activate a provider. Every match is shown in a reviewed batch.
export const schoolCutoverDate = '2026-11-30';
export const schoolCutoverNames = ['Jessica Archuleta-Trujillo','Giovanni Franco-Diaz','Haley Colchin','Ryn Pantoya','Dayana F','Caitlyn S','Grace T','Paige T','Paige W','Danica','Lindsey','Mariela','Lily','Aunya','Megan','Glendy','Kate','Bobby','Mia','Jade','Oneisha','Kimi','Destiny','Tatainya'];
const norm = value => String(value || '').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^a-z0-9]/g,'');
export function matchSchoolCutoverProviders(providers) {
  return schoolCutoverNames.map(label => {
    const [given, ...rest] = label.split(' '), surname = norm(rest.join(' '));
    const matches = providers.filter(provider => [provider.first_name,provider.preferred_name].some(name => norm(name) === norm(given))
      && (!surname || (surname.length === 1 ? norm(provider.last_name).startsWith(surname) : norm(provider.last_name) === surname)));
    return { label, providerId: matches.length === 1 ? Number(matches[0].id) : null, status: matches.length > 1 ? 'ambiguous' : matches.length ? 'matched' : 'not_found' };
  });
}
