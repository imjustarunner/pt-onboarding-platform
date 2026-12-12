import { visibleClinicalWork } from './clinicalWorkArchiveRead.service.js';
import { parseUtcDate } from '../utils/officeEventDateTime.util.js';
import { utcDateToZonedYmd } from '../utils/zonedWallTime.util.js';

// A billing import may have an explicit link in either database. Name, code
// and date alone do not establish that two services are the same encounter.
export async function visitsWithoutClaim(agencyId, clientId, main, clinical) {
  const [visits] = await clinical.execute(`SELECT s.id AS clinical_session_id,s.agency_id,s.client_id,s.appointment_id,s.office_event_id,s.billing_encounter_id,
      COALESCE(NULLIF(s.effective_service_code,''),s.service_code) service_code,s.scheduled_start_at,s.source_timezone,
      JSON_UNQUOTE(JSON_EXTRACT(s.metadata_json,'$.serviceDate')) recorded_date
    FROM clinical_sessions s WHERE s.agency_id=? AND s.client_id=? AND s.encounter_status='completed'
      AND NOT EXISTS (SELECT 1 FROM clinical_claims c WHERE c.clinical_session_id=s.id AND c.agency_id=s.agency_id AND c.client_id=s.client_id AND c.is_deleted=0)
      AND NOT EXISTS (SELECT 1 FROM clinical_claim_sessions g JOIN clinical_claims c ON c.id=g.clinical_claim_id AND c.agency_id=g.agency_id
        WHERE g.clinical_session_id=s.id AND g.agency_id=s.agency_id AND c.client_id=s.client_id AND c.is_deleted=0)
      AND NOT EXISTS (SELECT 1 FROM clinical_notes n JOIN clinical_claims c ON c.clinical_note_id=n.id AND c.agency_id=n.agency_id AND c.client_id=n.client_id
        WHERE n.clinical_session_id=s.id AND n.agency_id=s.agency_id AND n.client_id=s.client_id AND c.is_deleted=0)
    ORDER BY s.scheduled_start_at DESC,s.id DESC`,[agencyId,clientId]);
  if (!visits.length) return [];
  const [imports] = await main.execute('SELECT id,clinical_session_id FROM billing_encounters WHERE agency_id=? AND client_id=?',[agencyId,clientId]);
  const importedEncounters = new Set(imports.map(row=>Number(row.id)));
  const importedSessions = new Set(imports.map(row=>Number(row.clinical_session_id)).filter(Boolean));
  const unmatched = visits.filter(row=>!importedSessions.has(Number(row.clinical_session_id)) && !importedEncounters.has(Number(row.billing_encounter_id)));
  const active = await visibleClinicalWork(unmatched,{db:main});
  return active.map(row=>({
    sessionId:Number(row.clinical_session_id),serviceCode:row.service_code || null,
    dateOfService:/^\d{4}-\d{2}-\d{2}$/.test(row.recorded_date || '') ? row.recorded_date :
      row.scheduled_start_at ? utcDateToZonedYmd(parseUtcDate(row.scheduled_start_at),row.source_timezone || 'America/Denver') : null
  }));
}
