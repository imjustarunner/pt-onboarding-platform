import pool from '../config/database.js';
import clinicalPool from '../config/clinicalDatabase.js';
import { appointmentDate } from './clinicalAppointmentAlerts.service.js';

/** Chart viewing uses the actual visit's provider, while authoring APIs retain
 * their own provider-ownership checks. No application identity is substituted.
 */
export async function chartDocumentationContext({actor,agencyId,clientId,appointmentId,clinicalSessionId,dateOfService}, {db=pool,clinical=clinicalPool}={}) {
  let encounter;
  if (Number(appointmentId)>0) {
    const [[row]]=await db.execute(`SELECT a.provider_user_id,a.start_at,a.source_timezone FROM appointments a
      WHERE a.id=? AND a.agency_id=? AND EXISTS(SELECT 1 FROM appointment_participants p WHERE p.appointment_id=a.id AND p.client_id=? AND p.role IN ('client','student'))`,[Number(appointmentId),agencyId,clientId]);
    encounter=row;
  } else if(Number(clinicalSessionId)>0) {
    const [[row]]=await clinical.execute('SELECT provider_user_id,scheduled_start_at AS start_at,source_timezone FROM clinical_sessions WHERE id=? AND agency_id=? AND client_id=?',[Number(clinicalSessionId),agencyId,clientId]);
    encounter=row;
  }
  if((Number(appointmentId)>0 || Number(clinicalSessionId)>0) && !encounter)throw Object.assign(new Error('This visit is not on the selected client chart.'),{status:404});
  return {providerUserId:encounter ? Number(encounter.provider_user_id) : ['admin','super_admin','supervisor'].includes(actor.role) ? null : actor.id,
    dateOfService:encounter?.start_at ? appointmentDate(encounter.start_at,encounter.source_timezone) : dateOfService};
}
