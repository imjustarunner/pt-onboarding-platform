import pool from '../config/database.js';
import Client from '../models/Client.model.js';
import ClientGuardian from '../models/ClientGuardian.model.js';
import User from '../models/User.model.js';
import UserCallSettings from '../models/UserCallSettings.model.js';
import { isCommunicationStaffActive } from '../utils/communicationReceptionPolicy.js';
import { availableClinicalSmsLine } from './clinicalSmsLine.service.js';
import { assertClinicalSmsRecipient, canTextAcrossCaseloads } from './clinicalSmsAccess.service.js';
import { normalizeSmsPhone } from '../utils/smsThreadIdentity.js';
import { resolveRelayFamily } from './providerSmsRelayIdentity.service.js';
import { sendClinicalSms } from './clinicalSmsSend.service.js';

async function currentSmsStaff(userId) {
  const user = await User.findById(userId);
  if (!isCommunicationStaffActive(user)) return null;
  const settings = await UserCallSettings.getByUserId(userId);
  return [false, 0].includes(settings?.sms_outbound_enabled) ? null : user;
}

export async function listClinicalSmsLines(userId) {
  const user = await currentSmsStaff(userId);
  if (!user) return [];
  const memberships = await User.getAgencies(userId);
  const lines = [];
  for (const agency of memberships) {
    if (agency.organization_type && !['agency', 'life_coach', 'consultant', 'clinical', 'healthcare'].includes(agency.organization_type)) continue;
    const line = await availableClinicalSmsLine(user, agency.id);
    if (line) lines.push(line);
  }
  return lines;
}

const labelFor = person => [person.first_name, person.last_name].filter(Boolean).join(' ').trim();

async function readConfirmedSmsRecipients({ userId, agencyId, numberId, query, browse = false, cursor = null }) {
  const q = String(query || '').trim().slice(0, 80).replace(/[%_]/g, '');
  const empty = { recipients: [], nextCursor: null };
  if (!browse && q.length < 2) return empty;
  const offset = cursor == null ? 0 : Number(cursor);
  if (cursor != null && (!/^\d+$/.test(String(cursor)) || !Number.isSafeInteger(offset))) {
    throw Object.assign(new Error('Invalid recipient page.'), { status: 400 });
  }
  const user = await currentSmsStaff(userId);
  if (!user || !(await User.getAgencies(userId)).some(agency => Number(agency.id) === agencyId)) return empty;
  const line = await availableClinicalSmsLine(user, agencyId);
  if (!line || Number(line.numberId) !== numberId) return empty;

  const like = `%${q}%`;
  // Select the provider's caseload before pagination. As in resolveClientCaregivers,
  // the legacy provider is current only while there are no active assignments.
  // Each row still passes the live access, family identity and send-preview checks.
  const restrictToAssignments = !canTextAcrossCaseloads(user);
  const assignmentFilter = restrictToAssignments ? `AND (
    EXISTS (SELECT 1 FROM client_provider_assignments assigned
      WHERE assigned.client_id=c.id AND assigned.provider_user_id=? AND assigned.is_active=TRUE)
    OR (c.provider_id=? AND NOT EXISTS (
      SELECT 1 FROM client_provider_assignments current_assignment
      WHERE current_assignment.client_id=c.id AND current_assignment.is_active=TRUE
        AND current_assignment.provider_user_id>0
    ))
  )` : '';
  const params = [agencyId, like, like, like];
  if (restrictToAssignments) params.push(user.id, user.id);
  const [candidates] = await pool.execute(`SELECT c.id,c.full_name,c.initials FROM clients c
    WHERE c.agency_id=? AND UPPER(COALESCE(c.status,''))<>'ARCHIVED'
    AND c.compliance_archived_at IS NULL
    AND (c.full_name LIKE ? OR c.initials LIKE ? OR EXISTS (
      SELECT 1 FROM client_guardians cg JOIN users g ON g.id=cg.guardian_user_id
      WHERE cg.client_id=c.id AND cg.access_enabled=1 AND CONCAT_WS(' ',g.first_name,g.last_name) LIKE ?
    )) ${assignmentFilter} ORDER BY c.full_name,c.id LIMIT 25 OFFSET ${offset}`, params);
  const results = [];
  for (const candidate of candidates) {
    const client = await Client.findById(candidate.id, { includeSensitive: true });
    if (!client || Number(client.agency_id) !== agencyId) continue;
    try { await assertClinicalSmsRecipient({ user, client }); }
    catch (error) { if (error.status === 403) continue; throw error; }
    const links = await ClientGuardian.listForClient(client.id);
    const clientName = candidate.full_name || candidate.initials || 'Client';
    const choices = links.map(link => ({ link, phone: link.phone }));
    choices.push({ link: null, phone: client.contact_phone });
    for (const { link, phone } of choices) {
      const confirmed = await resolveRelayFamily(client, phone, links);
      if (!confirmed || Number(confirmed.guardianUserId) !== Number(link?.guardian_user_id || 0)) continue;
      const guardianUserId = confirmed.guardianUserId || null;
      try {
        const preview = await sendClinicalSms({ userId, clientId: client.id, guardianUserId, numberId, body: 'Text eligibility check', preview: true });
        results.push({
          clientId: client.id, guardianUserId, clientName,
          name: link ? labelFor(link) || 'Guardian' : clientName,
          relationship: confirmed.guardian ? link.relationship_title || 'Guardian' : 'Client',
          phoneEnding: normalizeSmsPhone(preview.to)?.slice(-4)
        });
      } catch (error) {
        if (!error.status || error.status >= 500) throw error;
      }
    }
    if (!browse && results.length >= 25) break;
  }
  return {
    recipients: browse ? results : results.slice(0, 25),
    nextCursor: browse && candidates.length === 25 ? String(offset + candidates.length) : null
  };
}

// Preserve the existing search response for callers that request at least two characters.
export async function findConfirmedSmsRecipients(input) {
  return (await readConfirmedSmsRecipients(input)).recipients;
}

export async function browseConfirmedSmsRecipients(input) {
  return readConfirmedSmsRecipients({ ...input, browse: true });
}
