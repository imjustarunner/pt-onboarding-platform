import {readIntakeAmendments} from './intakeSectionAmendment.service.js';
import ClinicalNoteDraft from '../models/ClinicalNoteDraft.model.js';
import {matchEncounterDraft} from './billingEncounterClinical.service.js';
import {intakeDiagnoses} from './intakeDraftReview.service.js';
import {reviewedDiagnosisRows} from '../../../frontend/src/utils/diagnosisContent.js';
import { intakeDraftChartSummary } from './intakeDraftReview.service.js';
import pool from '../config/database.js';
import clinicalPool from '../config/clinicalDatabase.js';
import { listBillingEncountersForClient } from './billingReportIngest.service.js';
import { mergeMedicalRecordSources } from './medicalRecordTimeline.service.js';
import { parseUtcDate } from '../utils/officeEventDateTime.util.js';
import { utcDateToZonedYmd } from '../utils/zonedWallTime.util.js';
import { collectChartScope } from '../utils/noteAidClientAgency.js';

export async function listClientMedicalRecordRows({ agencyId, clientId, limit = 200 }) {
  const aid = Number(agencyId || 0);
  const cid = Number(clientId || 0);
  const lim = Math.max(1, Math.min(500, Number(limit) || 200));
  if (!aid || !cid) return [];

  const scope = await collectChartScope({ clientId: cid, agencyId: aid });
  const agencyIds = scope.agencyIds.length ? scope.agencyIds : [aid];
  const clientIds = scope.clientIds.length ? scope.clientIds : [cid];
  const inList = agencyIds.map(() => '?').join(',');
  const clientIn = clientIds.map(() => '?').join(',');

  const [[agency]] = await pool.execute('SELECT timezone FROM agencies WHERE id=?', [aid]);
  const timeZone = agency?.timezone || 'America/Denver';
  const now = new Date();
  const today = utcDateToZonedYmd(now, timeZone);

  let billing = [];
  try {
    billing = await listBillingEncountersForClient({
      agencyId: aid,
      agencyIds,
      clientId: cid,
      clientIds,
      throughDate: today,
      limit: lim
    });
  } catch {
    billing = [];
  }

  // Users are in the application database. Joining them inside the clinical
  // connection makes a missing directory table discard the clinical records.
  const [sessions] = await clinicalPool.execute(
    `SELECT cs.* FROM clinical_sessions cs
     WHERE cs.client_id IN (${clientIn}) AND cs.agency_id IN (${inList})
       AND (cs.scheduled_start_at IS NOT NULL OR JSON_UNQUOTE(JSON_EXTRACT(cs.metadata_json,'$.source'))='h0002_digital_screening')
       AND COALESCE(cs.scheduled_end_at,cs.scheduled_start_at,cs.created_at) <= UTC_TIMESTAMP()
     ORDER BY COALESCE(cs.scheduled_start_at,cs.created_at) DESC LIMIT ${lim}`,
    [...clientIds,...agencyIds]
  );

  const screeningSessions = sessions.filter(session => {
    const meta = typeof session.metadata_json === 'string' ? JSON.parse(session.metadata_json) : session.metadata_json;
    return meta?.source === 'h0002_digital_screening';
  });
  if (screeningSessions.length) {
    const [screeningNotes] = await clinicalPool.execute(`SELECT id,clinical_session_id,provider_signed_at,
      JSON_EXTRACT(metadata_json,'$.screeningDraftEnc') IS NOT NULL AS has_screening_draft
      FROM clinical_notes WHERE agency_id IN (${inList}) AND client_id IN (${clientIn}) AND is_deleted=0
      AND JSON_UNQUOTE(JSON_EXTRACT(metadata_json,'$.source'))='h0002_digital_screening'`, [...agencyIds,...clientIds]);
    for (const session of screeningSessions) {
      const note = screeningNotes.find(note => Number(note.clinical_session_id) === Number(session.id));
      session.screening_note_id = note?.id;
      session.screening_note_status = note?.provider_signed_at ? 'signed' : note?.has_screening_draft ? 'draft' : 'not_started';
    }
  }

  // Office events with client_id, plus booked slots linked through appointments.
  let officeEvents = [];
  try {
    const [rows] = await pool.execute(
      `SELECT DISTINCT
              oe.id,
              oe.start_at,
              oe.end_at,
              oe.service_code,
              COALESCE(oe.client_id, ap.client_id) AS client_id,
              oe.status,
              oe.assigned_provider_id,
              oe.booked_provider_id,
              oe.clinical_session_id,
              oe.recurrence_group_id,
              oe.booking_plan_id,
              oe.standing_assignment_id,
              COALESCE(c.agency_id, a.agency_id) AS agency_id,
              u.first_name AS provider_first_name,
              u.last_name AS provider_last_name
       FROM office_events oe
       LEFT JOIN appointments a ON a.office_event_id = oe.id
       LEFT JOIN appointment_participants ap ON ap.appointment_id = a.id
       LEFT JOIN clients c ON c.id = COALESCE(oe.client_id, ap.client_id)
       LEFT JOIN users u ON u.id = COALESCE(oe.booked_provider_id, oe.assigned_provider_id, a.provider_user_id)
       WHERE (
           oe.client_id IN (${clientIn})
           OR ap.client_id IN (${clientIn})
         )
         AND oe.start_at IS NOT NULL
         AND COALESCE(oe.end_at, oe.start_at) <= UTC_TIMESTAMP()
         AND UPPER(COALESCE(oe.status, '')) NOT IN ('CANCELLED', 'CANCELED', 'RELEASED')
       ORDER BY oe.start_at DESC
       LIMIT ${lim}`,
      [...clientIds, ...clientIds]
    );
    officeEvents = rows || [];
  } catch (e) {
    // Older schemas may lack recurrence/booking columns — fall back to client_id only.
    try {
      const [rows] = await pool.execute(
        `SELECT oe.id, oe.start_at, oe.end_at, oe.service_code, oe.client_id, oe.status,
                oe.assigned_provider_id, oe.booked_provider_id, oe.clinical_session_id,
                c.agency_id,
                u.first_name AS provider_first_name, u.last_name AS provider_last_name
         FROM office_events oe
         INNER JOIN clients c ON c.id = oe.client_id
         LEFT JOIN users u ON u.id = COALESCE(oe.booked_provider_id, oe.assigned_provider_id)
         WHERE oe.client_id IN (${clientIn})
           AND oe.start_at IS NOT NULL
           AND COALESCE(oe.end_at, oe.start_at) <= UTC_TIMESTAMP()
           AND UPPER(COALESCE(oe.status, '')) NOT IN ('CANCELLED', 'CANCELED', 'RELEASED')
         ORDER BY oe.start_at DESC
         LIMIT ${lim}`,
        [...clientIds]
      );
      officeEvents = rows || [];
    } catch (e2) {
      console.warn('[medicalRecordTimeline] office_events query failed', e2?.message || e?.message);
      officeEvents = [];
    }
  }

  // Unified appointments (covers telehealth / virtual sessions that never stamped office_events.client_id).
  let appointments = [];
  try {
    const [rows] = await pool.execute(
      `SELECT a.id,
              a.start_at,
              a.source_timezone,
              a.end_at,
              a.service_code,
              a.status,
              a.agency_id,
              a.office_event_id,
              a.provider_schedule_event_id,
              a.clinical_session_id,
              a.provider_user_id,
              ap.client_id,
              u.first_name AS provider_first_name,
              u.last_name AS provider_last_name
       FROM appointments a
       INNER JOIN appointment_participants ap ON ap.appointment_id = a.id
       LEFT JOIN users u ON u.id = a.provider_user_id
       WHERE ap.client_id IN (${clientIn})
         AND a.agency_id IN (${inList})
         AND a.start_at IS NOT NULL
         AND COALESCE(a.end_at, a.start_at) <= UTC_TIMESTAMP()
         AND UPPER(COALESCE(a.status, '')) NOT IN ('CANCELLED', 'CANCELED', 'VOID', 'VOIDED')
       ORDER BY a.start_at DESC
       LIMIT ${lim}`,
      [...clientIds, ...agencyIds]
    );
    appointments = rows || [];
  } catch (e) {
    console.warn('[medicalRecordTimeline] appointments query failed', e?.message || e);
    appointments = [];
  }

  // Provider calendar / virtual sessions booked directly on the clinician schedule.
  let scheduleEvents = [];
  try {
    const [rows] = await pool.execute(
      `SELECT pse.id,
              pse.start_at,
              pse.end_at,
              pse.status,
              pse.client_id,
              pse.agency_id,
              pse.title,
              pse.provider_id AS provider_user_id,
              u.first_name AS provider_first_name,
              u.last_name AS provider_last_name
       FROM provider_schedule_events pse
       LEFT JOIN users u ON u.id = pse.provider_id
       WHERE pse.client_id IN (${clientIn})
         AND pse.agency_id IN (${inList})
         AND pse.start_at IS NOT NULL
         AND COALESCE(pse.end_at, pse.start_at) <= UTC_TIMESTAMP()
         AND UPPER(COALESCE(pse.status, '')) NOT IN ('CANCELLED', 'CANCELED', 'DELETED', 'VOID')
       ORDER BY pse.start_at DESC
       LIMIT ${lim}`,
      [...clientIds, ...agencyIds]
    );
    scheduleEvents = rows || [];
  } catch (e) {
    console.warn('[medicalRecordTimeline] provider_schedule_events query failed', e?.message || e);
    scheduleEvents = [];
  }

  const [notes] = await clinicalPool.execute(
    `SELECT n.id,n.agency_id,n.client_id,n.clinical_session_id,n.title,n.note_type,
       n.provider_signed_at,n.provider_signed_by_user_id,n.created_by_user_id,n.covering_rendered_by_user_id,n.created_at,n.metadata_json,
       r.id AS effective_revision_id,JSON_EXTRACT(r.snapshot_json,'$.metadataJson.structuredChart') AS signed_chart,
       JSON_EXTRACT(r.snapshot_json,'$.encounterContext') AS signed_encounter,
       d.icd10_code AS note_diagnosis_code,d.description AS note_diagnosis_description,
       cs.service_code AS session_service_code,cs.scheduled_start_at AS service_date
     FROM clinical_notes n
     LEFT JOIN clinical_sessions cs ON cs.id=n.clinical_session_id AND cs.agency_id=n.agency_id AND cs.client_id=n.client_id
     LEFT JOIN clinical_note_revision_heads h ON h.clinical_note_id=n.id AND h.agency_id=n.agency_id AND n.provider_signed_at IS NOT NULL
     LEFT JOIN clinical_note_revisions original ON original.id=h.original_revision_id AND original.clinical_note_id=n.id
       AND original.agency_id=n.agency_id AND original.revision_number=1
     LEFT JOIN clinical_note_revisions r ON r.id=h.effective_revision_id AND r.clinical_note_id=n.id AND r.agency_id=n.agency_id AND original.id IS NOT NULL
     LEFT JOIN clinical_diagnoses d ON d.agency_id=n.agency_id AND d.client_id=n.client_id AND d.id=
       (CASE WHEN r.id IS NULL THEN n.primary_diagnosis_id ELSE NULLIF(JSON_UNQUOTE(JSON_EXTRACT(r.snapshot_json,'$.primaryDiagnosisId')),'null') END)
     WHERE n.client_id IN (${clientIn}) AND n.agency_id IN (${inList}) AND n.is_deleted=0
       AND (cs.scheduled_start_at IS NULL OR COALESCE(cs.scheduled_end_at,cs.scheduled_start_at) <= UTC_TIMESTAMP())
       AND (n.provider_signed_at IS NOT NULL OR n.clinical_session_id IS NOT NULL)
     ORDER BY (n.provider_signed_at IS NOT NULL) DESC,COALESCE(n.provider_signed_at,n.updated_at,n.created_at) DESC LIMIT ${lim}`,
    [...clientIds,...agencyIds]
  );
  const providerId = row => Number(row.covering_rendered_by_user_id || row.rendering_provider_user_id || row.provider_user_id || row.provider_signed_by_user_id || row.created_by_user_id);
  const clinicalRows = [...sessions,...notes];
  const ids = [...new Set(clinicalRows.map(providerId).filter(Boolean))];
  if (ids.length) {
    const [users] = await pool.execute(`SELECT id,first_name,last_name FROM users WHERE id IN (${ids.map(()=>'?').join(',')})`,ids);
    const names = new Map(users.map(user=>[Number(user.id),user]));
    for (const row of clinicalRows) {
      const user = names.get(providerId(row));
      row.provider_first_name=user?.first_name || null;
      row.provider_last_name=user?.last_name || null;
    }
  }

  let claims = [];
  try {
    const [rows] = await clinicalPool.execute(
      `SELECT id, clinical_session_id, clinical_note_id, agency_id, client_id, claim_status
       FROM clinical_claims
       WHERE client_id IN (${clientIn})
         AND agency_id IN (${inList})
         AND COALESCE(is_deleted, 0) = 0
         AND UPPER(COALESCE(claim_status, '')) NOT IN ('VOID', 'CANCELLED', 'CANCELED')
       ORDER BY id DESC
       LIMIT ${lim}`,
      [...clientIds, ...agencyIds]
    );
    claims = rows || [];
  } catch (e) {
    console.warn('[medicalRecordTimeline] claims query failed', e?.message || e);
    claims = [];
  }

  const [intakeRows] = await pool.execute(`SELECT id,client_id,agency_id,status,service_code,session_context_enc,scrubbed_input_enc,note_body_enc,note_sections_json_enc,confirmed_dx_json,suggested_dx_json,created_at,updated_at,finalized_at FROM client_intake_note_drafts WHERE client_id IN (${clientIn}) AND agency_id IN (${inList}) AND status!='failed' ORDER BY created_at DESC LIMIT ${lim}`, [...clientIds,...agencyIds]);
  for (const row of intakeRows || []) if(row.status==='final') {
    const reviewed=await readIntakeAmendments({agencyId:row.agency_id,clientId:row.client_id,intakeDraftId:row.id,source:row});
    row.reviewedDiagnoses=reviewed.diagnoses;
  }
  const importedIntakes=(intakeRows||[]).map(row=>({...row,...intakeDraftChartSummary(row)})).filter(row=>row.records_import).map(row=>({
    id:`intake:${row.id}`,record_key:`intake:${row.id}`,intake_draft_id:row.id,source_client_id:row.client_id,agency_id:row.agency_id,
    service_date:row.date_of_service,created_at:row.created_at,service_code:row.service_code,
    note_status:'imported',display_state:'imported',records_import:true,non_billable:true,billing_attached:false,
    clinical_session_id:null,clinical_note_id:null,diagnosis_text:reviewedDiagnosisRows(row.reviewedDiagnoses || intakeDiagnoses(row.confirmed_dx_json || row.suggested_dx_json)).diagnoses.map(d=>[d.icd10_code,d.description].filter(Boolean).join(' — ')).join('; ') || null
  }));
  const hasEnded = row => {
    const end = parseUtcDate(row.scheduled_end_at || row.end_at || row.scheduled_start_at || row.start_at);
    return !end || end <= now;
  };
  const encounters=mergeMedicalRecordSources({
    timeZone,
    now,
    billing,
    sessions: sessions.filter(hasEnded),
    officeEvents: officeEvents.filter(hasEnded),
    appointments: appointments.filter(hasEnded),
    scheduleEvents: scheduleEvents.filter(hasEnded),
    notes,
    claims
  });
  const pastEncounters = encounters.filter(row => {
    return hasEnded(row) && (!row.service_date || String(row.service_date).slice(0, 10) <= today);
  });
  const drafts=await ClinicalNoteDraft.listEncounterReferencesForUser(null,pastEncounters,pool,{includeOtherProviders:true});
  const documented=pastEncounters.map(row=>{const draft=row.note_status!=='signed' && matchEncounterDraft(row,drafts);return draft?{...row,note_status:'draft',draft_id:Number(draft.id),draft_owner_user_id:Number(draft.user_id)}:row;});
  return [...documented,...importedIntakes].sort((a,b)=>new Date(b.service_date||b.created_at||0)-new Date(a.service_date||a.created_at||0)).slice(0,lim);
}

export default { listClientMedicalRecordRows };
