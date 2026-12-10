/**
 * True when the client was created via school paper-packet upload (not digital intake / admin).
 */
const PAPER_SOURCES = new Set(['SCHOOL_UPLOAD', 'SCHOOL_UPLOAD_INTERNAL']);
const DIGITAL_INTAKE_SOURCES = new Set([
  'PUBLIC_INTAKE_LINK',
  'DIGITAL_FORM',
  'PUBLIC_OFFICE_INTAKE',
  'ADAPTIVE_QUICK_PROSPECTIVE',
  'PUBLIC_BOOKING_INQUIRY'
]);

function normalizeSource(client) {
  return String(client?.source || '').trim().toUpperCase();
}

/** App-originated office charts need no legacy record import. */
export function isAppNativeOfficeClient(client) {
  return DIGITAL_INTAKE_SOURCES.has(normalizeSource(client)) && !isSchoolRegistrationClient(client);
}

/** Newly enrolled clients created via digital intake or school paper-packet upload do not need legacy EHR "Bring up to date" import. */
export function isAppNativeNewClient(client) {
  const source = normalizeSource(client);
  return DIGITAL_INTAKE_SOURCES.has(source) || PAPER_SOURCES.has(source) || isPaperPacketClient(client);
}

export function isPaperPacketClient(client) {
  if (!client) return false;
  let docs = client.onboarding_docs_json || {};
  if (typeof docs === 'string') { try { docs = JSON.parse(docs); } catch { docs = {}; } }
  if (docs.paperPacketSource?.classification === 'supporting_document') return false;
  if (Number(docs.paperPacketSource?.documentId) && Number(docs.paperPacketSource?.draftId)) return true;
  const source = normalizeSource(client);

  if (PAPER_SOURCES.has(source)) return true;
  // Digital enrollment / public intake — status may still be PACKET while onboarding.
  if (DIGITAL_INTAKE_SOURCES.has(source) || source.includes('INTAKE')) return false;

  // Legacy rows created before source was reliable.
  const status = String(client.status || '').toUpperCase();
  const documentStatus = String(client.document_status || '').toUpperCase();
  if (!source && (status === 'PACKET' || documentStatus === 'PACKET')) return true;
  return false;
}

/** School registration and paper-packet charts. Their file fields are not an EHR demographics import. */
export function isSchoolRegistrationClient(client) {
  if (!client) return false;
  const type = String(client.client_type || client.clientType || '').trim().toLowerCase();
  const org = String(client.organization_type || client.organizationType || '').trim().toLowerCase();
  return type === 'school' || org === 'school' || isPaperPacketClient(client);
}
