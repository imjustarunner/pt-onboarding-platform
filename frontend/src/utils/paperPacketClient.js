/**
 * True when the client was created via school paper-packet upload.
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

export function isPaperPacketClient(client) {
  if (!client) return false;
  let docs = client.onboarding_docs_json || {};
  if (typeof docs === 'string') { try { docs = JSON.parse(docs); } catch { docs = {}; } }
  if (docs.paperPacketSource?.classification === 'supporting_document') return false;
  if (docs.paperPacketSource?.classification === 'enrollment_packet' && Number(docs.paperPacketSource?.documentId)) return true;
  if (Number(docs.paperPacketSource?.documentId) && Number(docs.paperPacketSource?.draftId)) return true;
  if (client.is_paper_packet === true || client.is_paper_packet === 1) return true;
  const source = normalizeSource(client);

  if (PAPER_SOURCES.has(source)) return true;
  if (DIGITAL_INTAKE_SOURCES.has(source) || source.includes('INTAKE')) return false;

  const status = String(client.status || '').toUpperCase();
  const documentStatus = String(client.document_status || '').toUpperCase();
  if (!source && (status === 'PACKET' || documentStatus === 'PACKET')) return true;
  return false;
}

export function isPaperPacketProcessed(client) {
  if (!client) return false;
  if (client.paper_packet_processed_at) return true;
  let docs = client.onboarding_docs_json || {};
  if (typeof docs === 'string') { try { docs = JSON.parse(docs); } catch { docs = {}; } }
  return Boolean(docs?.paperProcessing?.processedAt);
}

const UNPROCESSED_PACKET_STATUS_KEYS = new Set([
  '',
  'packet',
  'in_process',
  'pending_review',
  'pending',
  'new',
  'received',
  'intake',
  'onboarding'
]);

/**
 * True when an unprocessed paper-packet client must be gated behind the
 * "Process this packet" splash screen before staff can edit the chart,
 * change status, or assign a provider.
 *
 * Clients who already have a provider assigned or have already been moved
 * to another status (e.g. Ready to Schedule, Waitlist, Current) are never
 * locked out.
 */
export function isPaperPacketChartLocked(client) {
  if (!client) return false;
  if (!isPaperPacketClient(client) || isPaperPacketProcessed(client)) return false;

  if (Number(client.provider_id) > 0) return false;
  if (
    Array.isArray(client.provider_assignments) &&
    client.provider_assignments.some(
      (a) => Number(a?.provider_user_id || a?.provider_id || a?.user_id) > 0 && a?.is_active !== false
    )
  ) {
    return false;
  }
  if (Number(client.assigned_provider_count || 0) > 0) return false;

  const statusKey = String(
    client.client_status_key || client.status_key || client.client_status_label || client.status || ''
  )
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');

  return UNPROCESSED_PACKET_STATUS_KEYS.has(statusKey);
}
