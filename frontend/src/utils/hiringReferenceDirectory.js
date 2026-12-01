// Historical requests belong to the authorized workspace response, not to the
// current application contact list. This display projection never restores
// consent or enables a historical send. Retain the original reference index for
// API writes, but do not assign an old person's answers to a replacement contact.
export function hiringReferenceDirectory(references = [], requests = [], contacts = []) {
  const entries = new Map();
  const normalize = value => String(value || '').trim().toLowerCase();
  references.forEach((person, index) => {
    if (person && typeof person === 'object') entries.set(`current:${index}`, {
      ...person, key: `current:${index}`, index, historyOnly: false, requests: [], contacts: []
    });
  });
  const history = [...requests.map(row => ({row, type: 'requests'})), ...contacts.map(row => ({row, type: 'contacts'}))]
    .sort((a, b) => Number(b.row.id) - Number(a.row.id));
  for (const {row, type} of history) {
    if (row.reference_index === null || row.reference_index === undefined || row.reference_index === '') continue;
    const index = Number(row.reference_index);
    if (!Number.isSafeInteger(index) || index < 0) continue;
    const snapshot = row.referenceContact || row.responses_json?.referenceContactSnapshot || {};
    const name = snapshot.referenceName || row.reference_name || row.responses_json?.referenceName || '';
    const email = row.reference_email || snapshot.referenceEmail || row.responses_json?.referenceEmail || '';
    const current = entries.get(`current:${index}`);
    const matchesCurrent = current && (email ? normalize(email) === normalize(current.email)
      : name ? normalize(name) === normalize(current.name) : true);
    const key = matchesCurrent ? current.key : `history:${index}:${normalize(email) || normalize(name) || 'unknown'}`;
    if (!entries.has(key)) entries.set(key, {
      key, index, historyOnly: true, name: name || `Reference ${index + 1}`, email,
      phone: snapshot.referencePhone || row.responses_json?.referencePhone || '', requests: [], contacts: []
    });
    entries.get(key)[type].push(row);
  }
  return [...entries.values()].sort((a, b) => a.index - b.index || Number(a.historyOnly) - Number(b.historyOnly));
}
