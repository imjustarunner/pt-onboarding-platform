const NAME_SUFFIXES = new Set(['jr', 'jr.', 'sr', 'sr.', 'ii', 'iii', 'iv', 'v']);

export function normalizeNamePart(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .replace(/-+/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseFullName(fullName) {
  const raw = String(fullName || '').trim();
  if (!raw) return null;
  if (raw.includes(',')) {
    const [lastRaw, restRaw = ''] = raw.split(',');
    const last = normalizeNamePart(lastRaw);
    const restTokens = normalizeNamePart(restRaw).split(' ').filter(Boolean);
    const first = restTokens[0] || '';
    if (!first || !last) return null;
    return { first, last };
  }
  const tokens = normalizeNamePart(raw)
    .split(' ')
    .filter((token) => token && !NAME_SUFFIXES.has(token.replace(/\./g, '')));
  if (tokens.length < 2) return null;
  return { first: tokens[0], last: tokens[tokens.length - 1] };
}

export function nameMatchKey(fullName) {
  const parsed = parseFullName(fullName);
  if (!parsed) return '';
  return `${parsed.first}|${parsed.last}`;
}

// Review groups must retain middle names and suffixes. Collapsing everything
// between the first and last token merges unrelated people (or QA cases).
export function fullNameMatchKey(fullName) {
  const parts = String(fullName || '').split(',').map(normalizeNamePart).filter(Boolean);
  if (parts.length < 2) return parts[0] || '';
  if (NAME_SUFFIXES.has(parts[1])) return parts.join(' ');
  return [parts[1], parts[0], ...parts.slice(2)].join(' ');
}

export function looksLikeInitialsOnly(fullName, initials) {
  const compact = String(fullName || '').replace(/[^\p{L}]/gu, '').toUpperCase();
  const init = String(initials || '').replace(/[^\p{L}]/gu, '').toUpperCase();
  if (!compact) return true;
  if (init && compact === init) return true;
  return compact.length <= 3;
}

export function normalizeDob(value) {
  if (!value) return '';
  const raw = String(value).trim();
  if (!raw) return '';
  const iso = raw.match(/^(\d{4}-\d{2}-\d{2})/);
  if (iso) return iso[1];
  const dt = new Date(raw);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toISOString().slice(0, 10);
}

function validBirthDate(value) {
  const date = normalizeDob(value);
  if (!date || date.startsWith('0000-')) return '';
  const parsed = new Date(`${date}T00:00:00Z`);
  return Number.isFinite(+parsed) && parsed.toISOString().slice(0, 10) === date ? date : '';
}

export function hasMatchingClientBirthDate(a, b) {
  const date = validBirthDate(a.date_of_birth);
  return Boolean(date && date === validBirthDate(b.date_of_birth));
}

export function hasMatchingClientIdentity(a, b) {
  if (!hasMatchingClientBirthDate(a, b)) return false;
  const name = fullNameMatchKey(a.full_name);
  return Boolean(name && name === fullNameMatchKey(b.full_name)
    && !looksLikeInitialsOnly(a.full_name) && !looksLikeInitialsOnly(b.full_name));
}

export function requireMatchingClientIdentities(records) {
  const [first, ...others] = records;
  if (others.some(record => !hasMatchingClientIdentity(first, record))) {
    throw Object.assign(new Error('Charts must have the same legal name and birth date before they can be merged or linked. Review and correct the chart details first.'), { status: 409 });
  }
}

function confidenceForMembers(members) {
  const dobs = members.map((member) => validBirthDate(member.date_of_birth)).filter(Boolean);
  const uniqueDobs = new Set(dobs);
  if (dobs.length === members.length && uniqueDobs.size === 1) return 'high';
  const org = Number(members[0].organization_id);
  if (org > 0 && uniqueDobs.size < 2 && members.every((member) => Number(member.organization_id) === org)) return 'medium';
  return 'low';
}

function initialsMatchKey(value) {
  return normalizeNamePart(value).replace(/[^\p{L}]/gu, '');
}

export function groupClientsByFirstLastName(clients, { minGroupSize = 2 } = {}) {
  const names = new Map();
  const initialsAndBirthDates = new Map();
  const nameKeysById = new Map();
  const add = (groups, key, client) => {
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(client);
  };

  for (const client of clients || []) {
    if (!looksLikeInitialsOnly(client.full_name, client.initials) && parseFullName(client.full_name)) {
      const name = fullNameMatchKey(client.full_name);
      nameKeysById.set(client.id, name);
      add(names, name, client);
    }

    // Older charts sometimes store the initials in the name field.
    const initials = initialsMatchKey(client.initials ||
      (looksLikeInitialsOnly(client.full_name) ? client.full_name : ''));
    const dob = validBirthDate(client.date_of_birth);
    if (initials.length >= 2 && dob) add(initialsAndBirthDates, `${initials}|${dob}`, client);
  }

  const groups = [];
  for (const [key, members] of names) {
    if (members.length < minGroupSize) continue;
    const { first: firstName, last: lastName } = parseFullName(members[0].full_name);
    groups.push({ key, firstName, lastName, confidence: confidenceForMembers(members), memberCount: members.length, members });
  }

  for (const [key, members] of initialsAndBirthDates) {
    if (members.length < minGroupSize) continue;
    const firstNameKey = nameKeysById.get(members[0].id);
    if (firstNameKey && names.get(firstNameKey).length === members.length
      && members.every((member) => nameKeysById.get(member.id) === firstNameKey)) continue;
    // Use a chart ID for the group identifier so the key carries no birth date.
    groups.push({ key: `initials:${members[0].id}`, firstName: key.split('|')[0], lastName: '',
      evidence: 'initials_and_birth_date', confidence: 'medium', memberCount: members.length, members });
  }

  const rank = { high: 0, medium: 1, low: 2 };
  groups.sort((a, b) => (
    (rank[a.confidence] - rank[b.confidence])
    || a.lastName.localeCompare(b.lastName)
    || a.firstName.localeCompare(b.firstName)
  ));
  return groups;
}

export function flaggedClientIdsFromGroups(groups) {
  const ids = new Set();
  for (const group of groups || []) {
    for (const member of group.members || []) {
      const id = Number(member?.id);
      if (id > 0) ids.add(id);
    }
  }
  return ids;
}
