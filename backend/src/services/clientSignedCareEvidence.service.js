import clinicalPool from '../config/clinicalDatabase.js';
import { utcDateToZonedYmd } from '../utils/zonedWallTime.util.js';

const object = value => { try { return typeof value === 'string' ? JSON.parse(value) : value || {}; } catch { return {}; } };
const excluded = /CONTACT|TERMINATION|MISSED|NO_SHOW|NO-SHOW|SCREENING|TREATMENT_SUMMARY/i;
const canceled = /cancel|void|no_show|missed/i;
const instant=value=>value instanceof Date?value:new Date(/(?:Z|[+-]\d{2}:?\d{2})$/i.test(String(value))?value:String(value).replace(' ','T')+'Z');

/** Signed care remains completed care while a supervisor's signature is pending.
 * This read model never rewrites attendance, signed records, or audit history.
 */
export function signedCareEvidence(rows, { agencyId, clientIds, timeZone = 'America/Denver', now = new Date() }) {
  const today = utcDateToZonedYmd(now, timeZone);
  const result = new Map(clientIds.map(id => [Number(id), { clientId:Number(id), firstServiceAt:null, lastCompletedAt:null, parentsContactedAt:null, parentsContactedSuccessful:null, intakeAt:null, intakeAwaitingSupervisor:false, appointmentIds:[] }]));
  for (const row of rows) {
    const item = result.get(Number(row.client_id));
    const meta = object(row.metadata_json), chart = object(meta.structuredChart), context = object(meta.sessionContext);
    if (!item || Number(row.agency_id) !== Number(agencyId) || !row.provider_signed_at || Number(row.is_deleted)
      || [true,1,'true','1'].includes(meta.restricted) || [true,1,'true','1'].includes(meta.privatePsychotherapyNote)) continue;
    const code = String(meta.serviceCode || row.service_code || '').toUpperCase();
    if (!code || excluded.test(row.note_type || '') || ['H0002','H0032','H0023','H0025'].includes(code)
      || canceled.test(row.encounter_status || '') || meta.nonBillable === true
      || ['client_records_import','client_creation_record_import'].includes(meta.source)) continue;
    const serviceDate = /^\d{4}-\d{2}-\d{2}$/.test(meta.dateOfService || '') ? meta.dateOfService
      : row.scheduled_start_at ? utcDateToZonedYmd(instant(row.scheduled_start_at), timeZone) : null;
    if (!serviceDate || serviceDate > today || row.scheduled_start_at && instant(row.scheduled_start_at)>now) continue;
    const completedAt = row.scheduled_start_at || serviceDate;
    if (!item.firstServiceAt || serviceDate < item.firstServiceAt) item.firstServiceAt = serviceDate;
    if (!item.lastCompletedAt || instant(completedAt) > instant(item.lastCompletedAt)) item.lastCompletedAt = completedAt;
    const participants = [context.participants, context.participantsDetail, chart.participantsMode, chart.participantsDetail, chart.participants].filter(Boolean).join(' ');
    // Participant fields are clinician-confirmed attendance, not narrative family history.
    if (/\b(parent|guardian|mother|father|mom|dad)\b/i.test(participants)
      && !/\b(?:no|without)\s+(?:a\s+)?(?:parent|guardian)|(?:parent|guardian)s?\s+(?:not present|absent)/i.test(participants)) {
      if (!item.parentsContactedAt || serviceDate < item.parentsContactedAt) item.parentsContactedAt = serviceDate;
      item.parentsContactedSuccessful = true;
    }
    const kind = meta.narrivaContext?.assessmentKind || meta.assessmentContext?.assessmentKind;
    if (['90791','H0031'].includes(code) && kind !== 'additional' && !/additional/i.test(meta.toolId || '')) {
      if (!item.intakeAt || serviceDate > item.intakeAt) {
        item.intakeAt = serviceDate;
        item.intakeAwaitingSupervisor = !row.supervisor_cosigned_at && meta.requiresSupervisorCosign === true;
      }
    }
    const appointmentId = Number(row.appointment_id || meta.appointmentId || meta.sessionTiming?.appointmentId || 0);
    if (appointmentId && !item.appointmentIds.includes(appointmentId)) item.appointmentIds.push(appointmentId);
  }
  return result;
}

export async function loadClientSignedCareEvidence({ agencyId, clientIds, providerId = null, timeZone = 'America/Denver', db = clinicalPool }) {
  if (!clientIds.length) return new Map();
  const [rows] = await db.execute(`SELECT n.id,n.agency_id,n.client_id,n.note_type,n.provider_signed_at,n.supervisor_cosigned_at,n.metadata_json,
      s.service_code,s.scheduled_start_at,s.encounter_status,s.appointment_id
    FROM clinical_notes n LEFT JOIN clinical_sessions s ON s.id=n.clinical_session_id AND s.agency_id=n.agency_id AND s.client_id=n.client_id
    WHERE n.agency_id=? AND n.client_id IN (${clientIds.map(()=>'?').join(',')}) AND n.is_deleted=0
      AND n.provider_signed_at IS NOT NULL${providerId ? ' AND COALESCE(s.provider_user_id,n.provider_signed_by_user_id)=?' : ''}`,
  [agencyId,...clientIds,...(providerId ? [providerId] : [])]);
  return signedCareEvidence(rows, { agencyId, clientIds, timeZone });
}
