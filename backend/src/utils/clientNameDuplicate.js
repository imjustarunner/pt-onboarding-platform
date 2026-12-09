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

export function validBirthDate(value) {
  const date = normalizeDob(value);
  if (!date || date.startsWith('0000-')) return '';
  const parsed = new Date(`${date}T00:00:00Z`);
  return Number.isFinite(+parsed) && parsed.toISOString().slice(0, 10) === date ? date : '';
}

export function hasMatchingClientBirthDate(a, b) {
  const date = validBirthDate(a.date_of_birth);
  return Boolean(date && date === validBirthDate(b.date_of_birth));
}

export function compatibleClientLegalNames(a,b) {
  const names=[a,b].map(row=>fullNameMatchKey(row.full_name).split(' ').filter(Boolean));
  if(names.some(tokens=>tokens.length<2) || [a,b].some(row=>looksLikeInitialsOnly(row.full_name,row.initials)))return false;
  const suffix=tokens=>NAME_SUFFIXES.has(tokens.at(-1))?tokens.pop():'';
  if(suffix(names[0])!==suffix(names[1]))return false;
  if(names[0].length!==names[1].length)return false;
  return names[0].every((token,index)=>token===names[1][index] || (index>0 && index<names[0].length-1
    && (token.length===1 || names[1][index].length===1) && token[0]===names[1][index][0]));
}
export function hasMatchingClientIdentity(a, b) {
  return hasMatchingClientBirthDate(a,b) && compatibleClientLegalNames(a,b);
}

export function requireMatchingClientIdentities(records) {
  if(records.some((row,index)=>records.slice(index+1).some(other=>!hasMatchingClientIdentity(row,other)))) {
    throw Object.assign(new Error('Charts must have the same legal name and birth date before they can be merged or linked. A middle initial may match its full middle name; conflicting names or dates require correction first.'), { status: 409 });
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

export function initialsMatchKey(value) {
  return normalizeNamePart(value).replace(/[^\p{L}]/gu, '');
}

export function isSchoolChart(row) {
  return row?.client_type === 'school' || row?.organization_type === 'school' || Number(row?.has_school_assignment) === 1 || schoolChartOrganizationIds(row).length > 0;
}

export function schoolChartOrganizationIds(row) {
  const ids = String(row?.school_organization_ids || '').split(',').map(Number).filter(id => id > 0);
  if (row?.organization_type === 'school' || (row?.client_type === 'school' && !row.organization_type)) {
    if (Number(row.organization_id) > 0) ids.push(Number(row.organization_id));
  }
  return [...new Set(ids)];
}

function sharesSchool(a, b) {
  const schools = new Set(schoolChartOrganizationIds(a));
  return schoolChartOrganizationIds(b).some(id => schools.has(id));
}

export function clientInitialsKeys(row) {
  const values=new Set();
  const stored=initialsMatchKey(row.initials || (looksLikeInitialsOnly(row.full_name)?row.full_name:''));
  if(stored.length>=2)values.add(stored);
  const parsed=!looksLikeInitialsOnly(row.full_name,row.initials)&&parseFullName(row.full_name);
  if(parsed)values.add(initialsMatchKey(parsed.first.slice(0,3)+parsed.last.slice(0,3)));
  return [...values];
}

/** A review candidate is not permission to merge. Missing DOB requires source verification. */
export function schoolReconciliationIdentity(records) {
  if (records.length !== 2 || !records.some(isSchoolChart)
    || !Number(records[0].agency_id) || Number(records[0].agency_id) !== Number(records[1].agency_id)) return null;
  const [a,b] = records;
  const aDob=validBirthDate(a.date_of_birth),bDob=validBirthDate(b.date_of_birth);
  if (aDob && bDob && aDob !== bDob) return null;
  const aKeys=clientInitialsKeys(a),bKeys=new Set(clientInitialsKeys(b));
  const matchingKey=aKeys.find(key=>bKeys.has(key));
  const exact=hasMatchingClientIdentity(a,b);
  const sameLegalName=fullNameMatchKey(a.full_name) && fullNameMatchKey(a.full_name)===fullNameMatchKey(b.full_name)
    && !looksLikeInitialsOnly(a.full_name,a.initials) && !looksLikeInitialsOnly(b.full_name,b.initials);
  const initialsMatch=!!matchingKey;
  const oneLegacy=looksLikeInitialsOnly(a.full_name,a.initials) || looksLikeInitialsOnly(b.full_name,b.initials);
  const sameSchool = sharesSchool(a, b);
  const namesDifferByMiddleName = !oneLegacy && sameSchool && aDob && bDob
    && nameMatchKey(a.full_name) && nameMatchKey(a.full_name) === nameMatchKey(b.full_name)
    && [a, b].some(row => fullNameMatchKey(row.full_name).split(' ').length === 2)
    && [a, b].every(row => !fullNameMatchKey(row.full_name).split(' ').some(token => NAME_SUFFIXES.has(token)));
  // Different complete legal names cannot be reconciled through an initials shortcut.
  if (!exact && !namesDifferByMiddleName && !(sameLegalName && sameSchool) && (!initialsMatch || !oneLegacy || (!(aDob && bDob) && !sameSchool))) return null;
  return {kind:exact?'legal_name_and_birth_date':sameLegalName?'legal_name_and_school':namesDifferByMiddleName?'school_name_and_birth_date':aDob && bDob?'initials_and_birth_date':'initials_and_school',
    initials:matchingKey||aKeys[0]||null,birthDate:aDob || bDob || null,missingBirthDate:!aDob || !bDob,
    requiresSourceVerification:!exact};
}

export function groupClientsByFirstLastName(clients, { minGroupSize = 2 } = {}) {
  const names = new Map();
  const initialsAndBirthDates = new Map();
  const schoolInitials = new Map();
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
    const dob = validBirthDate(client.date_of_birth);
    for(const initials of clientInitialsKeys(client)){
    if (initials.length >= 2 && dob) add(initialsAndBirthDates, `${initials}|${dob}`, client);
    if (initials.length >= 2 && Number(client.agency_id) > 0) {
      for (const schoolId of schoolChartOrganizationIds(client)) {
        add(schoolInitials, `${client.agency_id}:${schoolId}:${initials}`, client);
      }
    }
    }
  }

  const groups = [];
  for (const [key, members] of names) {
    if (members.length < minGroupSize) continue;
    const { first: firstName, last: lastName } = parseFullName(members[0].full_name);
    groups.push({ key, firstName, lastName, confidence: confidenceForMembers(members), memberCount: members.length, members });
  }

  const namedDobGroups=new Map();
  for(const client of clients || []){
    if(!parseFullName(client.full_name) || looksLikeInitialsOnly(client.full_name,client.initials) || !validBirthDate(client.date_of_birth))continue;
    add(namedDobGroups,`${nameMatchKey(client.full_name)}|${validBirthDate(client.date_of_birth)}`,client);
  }
  for(const candidates of namedDobGroups.values()){
    if(candidates.length<minGroupSize || !candidates.some((row,index)=>candidates.slice(index+1).some(other=>compatibleClientLegalNames(row,other)&&fullNameMatchKey(row.full_name)!==fullNameMatchKey(other.full_name))))continue;
    const members=candidates.filter(row=>candidates.some(other=>other!==row&&compatibleClientLegalNames(row,other)));
    if(members.length<minGroupSize)continue;
    for(let i=groups.length-1;i>=0;i--)if(groups[i].members.every(row=>members.some(other=>Number(other.id)===Number(row.id))))groups.splice(i,1);
    const name=parseFullName(members[0].full_name);
    groups.push({key:`name-dob:${members[0].id}`,firstName:name.first,lastName:name.last,evidence:'name_variant_and_birth_date',confidence:'medium',memberCount:members.length,members});
  }

  for (const [key, members] of initialsAndBirthDates) {
    if (members.length < minGroupSize) continue;
    const firstNameKey = nameKeysById.get(members[0].id);
    if (firstNameKey && names.get(firstNameKey).length === members.length
      && members.every((member) => nameKeysById.get(member.id) === firstNameKey)) continue;
    if(groups.some(group=>members.every(row=>group.members.some(other=>Number(other.id)===Number(row.id)))))continue;
    // Use a chart ID for the group identifier so the key carries no birth date.
    groups.push({ key: `initials:${members[0].id}`, firstName: key.split('|')[0], lastName: '',
      evidence: 'initials_and_birth_date', confidence: 'medium', memberCount: members.length, members });
  }

  // Do not connect missing-DOB charts transitively to unrelated children sharing initials.
  // Present each legacy/full-chart pair separately so every identity is reviewed.
  const seenPairs=new Set(groups.flatMap(group=>group.members.flatMap((a,i)=>group.members.slice(i+1).map(b=>[Number(a.id),Number(b.id)].sort((x,y)=>x-y).join(':')))));
  for (const members of schoolInitials.values()) for (let i=0;i<members.length;i++) for (let j=i+1;j<members.length;j++) {
    const pair=[members[i],members[j]],identity=schoolReconciliationIdentity(pair);
    const key=pair.map(row=>Number(row.id)).sort((a,b)=>a-b).join(':');
    if (!identity || !identity.missingBirthDate || seenPairs.has(key)) continue;
    seenPairs.add(key);
    groups.push({key:`school-initials:${key}`,firstName:identity.initials || '',lastName:'',
      evidence:'school_initials_missing_birth_date',confidence:'low',memberCount:2,members:pair});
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
