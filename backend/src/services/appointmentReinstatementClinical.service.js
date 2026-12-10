import clinicalPool from '../config/clinicalDatabase.js';
import { APPOINTMENT_CHANGE_CLAIM_BLOCK } from './appointmentChangeNote.service.js';
import { maybeEncryptNotePayload, maybeDecryptNotePayload } from './clinicalNoteCrypto.service.js';
import Appointment from '../models/Appointment.model.js';
import { isProBonoFunding } from '../utils/clinicalFundingPolicy.js';

const marks = ids => ids.map(() => '?').join(',');
const fail = message => Object.assign(new Error(message), { status: 409 });

export async function readReinstatementSessions(appointment, db = clinicalPool, lock = false) {
  const [rows] = await db.execute(
    `SELECT id,client_id,provider_user_id,appointment_id,office_event_id,encounter_status,claim_blocked_reason
     FROM clinical_sessions WHERE agency_id=? AND (appointment_id=? OR id=? OR office_event_id=?)
     ORDER BY id${lock ? ' FOR UPDATE' : ''}`,
    [appointment.agencyId, appointment.id, appointment.clinicalSessionId || null, appointment.officeEventId || null]);
  return rows;
}

export async function captureCancellationClinicalState(appointment) {
  const rows = await readReinstatementSessions(appointment);
  return maybeEncryptNotePayload(JSON.stringify(rows.map(row => ({
    id: Number(row.id), status: row.encounter_status, claimBlock: row.claim_blocked_reason
  }))));
}

async function protectedClinicalRecords(db, agencyId, ids) {
  const [rows] = await db.execute(
    `SELECT id FROM clinical_notes WHERE agency_id=? AND clinical_session_id IN (${marks(ids)})
      AND is_deleted=0 AND (note_type IS NULL OR note_type NOT IN ('APPOINTMENT_CHANGE','APPOINTMENT_WAIVER'))
     UNION ALL SELECT id FROM clinical_claims WHERE agency_id=? AND clinical_session_id IN (${marks(ids)}) LIMIT 1`,
    [agencyId, ...ids, agencyId, ...ids]);
  return rows.length > 0;
}

export async function reviewReinstatementClinical(appointment, clientIds, workflow, db = clinicalPool, billing = Appointment.getBilling.bind(Appointment)) {
  const sessions = await readReinstatementSessions(appointment, db);
  if (sessions.some(row => !clientIds.includes(Number(row.client_id))
      || Number(row.provider_user_id) !== Number(appointment.providerUserId)
      || (row.appointment_id != null && Number(row.appointment_id) !== Number(appointment.id)))) {
    throw fail('The linked clinical record has changed. Ask Support to review this visit.');
  }
  const ids = sessions.map(row => Number(row.id));
  if (!ids.length) return [];
  if (await protectedClinicalRecords(db,appointment.agencyId,ids)) throw fail('Clinical documentation or a claim needs review before this visit can be reinstated.');
  const snapshot = workflow?.facts?.reinstatementClinicalBefore
    ? JSON.parse(maybeDecryptNotePayload(workflow.facts.reinstatementClinicalBefore)) : [];
  // Older workflows did not save the original encounter disposition. Preserve
  // known funding controls, and leave unrelated current claim blocks alone.
  const funding = await billing(appointment.id);
  const baseline = isProBonoFunding({serviceCode:appointment.serviceCode,billing:funding})
    ? 'PRO_BONO: No automatic client charge or insurance claim; an explicit approved payer funding policy is required'
    : funding?.settlementMode === 'self_pay_only' ? 'SELF_PAY_ONLY: Insurance claims are disabled for this appointment' : null;
  return sessions.map(row => {
    const previous = snapshot.find(item => item.id === Number(row.id));
    if (!['scheduled','cancelled'].includes(row.encounter_status)
        || (row.encounter_status === 'cancelled' && row.claim_blocked_reason !== APPOINTMENT_CHANGE_CLAIM_BLOCK)
        || (row.encounter_status === 'cancelled' && !workflow)
        || (previous && previous.status !== 'scheduled')) {
      throw fail('The clinical encounter needs review before this visit can be reinstated.');
    }
    const claimBlock = row.encounter_status === 'scheduled' ? row.claim_blocked_reason
      : previous ? previous.claimBlock : baseline;
    return { id: Number(row.id), clientId: Number(row.client_id), beforeStatus: row.encounter_status,
      beforeBlock: row.claim_blocked_reason, claimBlock };
  });
}

// Reconcile only the exact cancelled encounter. A newly signed record, different
// claim block, or subsequent appointment change must never be overwritten.
export async function applyReinstatementClinical(appointment, sessions, previous, db = clinicalPool) {
  if (!sessions.length) return;
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    const rows = await readReinstatementSessions(appointment, connection, true);
    for (const expected of sessions) {
      const row = rows.find(value => Number(value.id) === expected.id);
      if (!row || Number(row.client_id) !== expected.clientId
          || Number(row.provider_user_id) !== Number(appointment.providerUserId)
          || (row.appointment_id != null && Number(row.appointment_id) !== Number(appointment.id))) throw fail('The clinical encounter link changed.');
      if (row.encounter_status === 'scheduled' && row.claim_blocked_reason === expected.claimBlock
          && previous.startAt === appointment.startAt && previous.endAt === appointment.endAt) continue;
      if (row.encounter_status !== expected.beforeStatus || row.claim_blocked_reason !== expected.beforeBlock) {
        // A prior attempt may already have restored this exact row.
        const [[done]] = await connection.execute(
          'SELECT id FROM clinical_sessions WHERE id=? AND agency_id=? AND encounter_status=\'scheduled\' AND claim_blocked_reason <=> ? AND scheduled_start_at=? AND scheduled_end_at=?',
          [expected.id, appointment.agencyId, expected.claimBlock, appointment.startAt, appointment.endAt]);
        if (done) continue;
        throw fail('The clinical encounter changed after reinstatement.');
      }
      if (await protectedClinicalRecords(connection,appointment.agencyId,[expected.id])) {
        throw fail('Clinical documentation or a claim was added after the appointment was reviewed.');
      }
      await connection.execute(
        `UPDATE clinical_sessions SET encounter_status='scheduled',claim_blocked_reason=?,
           scheduled_start_at=?,scheduled_end_at=?,updated_at=CURRENT_TIMESTAMP
         WHERE id=? AND agency_id=?`,
        [expected.claimBlock, appointment.startAt, appointment.endAt, expected.id, appointment.agencyId]);
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}
