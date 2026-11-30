import clinicalPool from '../config/clinicalDatabase.js';
const fail=()=>Object.assign(new Error('The series summary note could not be verified. Review the cancellation operation before retrying.'),{status:409});
const parse=v=>typeof v==='string'?JSON.parse(v):v;
export function seriesCancellationSummary(items) {
  return `All ${items.length} future recurring scheduled sessions listed below are canceled. This single note records the series change; each visit retains its individual cancellation and billing audit.\n${items.map(item=>item.when).join('\n')}`;
}
// Only the server's series worker supplies this actor metadata. Request-body
// fields cannot suppress chart notes. Independently verify the saved operation.
export async function seriesSummaryDocumentation(appointment,facts,actor,db,{clinical=clinicalPool}={}) {
  if(!actor.seriesSummaryOperationId)return null;
  const [[operation]]=await db.execute('SELECT * FROM guardian_service_cancellations WHERE id=? AND agency_id=? AND actor_user_id=?',[actor.seriesSummaryOperationId,appointment.agencyId,actor.actorUserId]);
  const review=operation&&parse(operation.review_json);
  if(!operation||facts.staffSeriesOperationId!==operation.id||review?.documentationMode!=='series_summary'||!review.items?.some(item=>Number(item.id)===Number(appointment.id)))throw fail();
  const [clients]=await db.execute('SELECT DISTINCT client_id FROM appointment_participants WHERE appointment_id=? AND client_id IS NOT NULL',[appointment.id]);
  if(clients.length!==1||Number(clients[0].client_id)!==Number(operation.client_id))throw fail();
  const anchorId=Number(review.items[0]?.id);
  if(anchorId===Number(appointment.id))return {narrative:review.summaryNarrative,operationId:operation.id};
  const [[anchor]]=await db.execute("SELECT result_json FROM appointment_change_workflows WHERE appointment_id=? AND status='completed' AND signed_by_user_id=?",[anchorId,actor.actorUserId]);
  const result=anchor&&parse(anchor.result_json),noteId=Number(result?.noteId);
  if(!noteId)throw fail();
  const [[note]]=await clinical.execute(`SELECT id FROM clinical_notes WHERE id=? AND agency_id=? AND client_id=? AND provider_signed_by_user_id=? AND provider_signed_at IS NOT NULL AND is_deleted=0 AND note_type='APPOINTMENT_CHANGE' AND JSON_UNQUOTE(JSON_EXTRACT(metadata_json,'$.appointmentId'))=? AND JSON_UNQUOTE(JSON_EXTRACT(metadata_json,'$.seriesCancellationOperationId'))=?`,[noteId,appointment.agencyId,operation.client_id,actor.actorUserId,String(anchorId),operation.id]);
  if(!note)throw fail();
  const [sessions]=await clinical.execute('SELECT id,client_id FROM clinical_sessions WHERE agency_id=? AND (appointment_id=? OR id=? OR office_event_id=?)',[appointment.agencyId,appointment.id,appointment.clinicalSessionId||null,appointment.officeEventId||null]);
  if(sessions.some(s=>Number(s.client_id)!==Number(operation.client_id)))throw fail();
  return {reference:{appointmentId:anchorId,noteId,operationId:operation.id},attendanceNotes:sessions.map(s=>({id:noteId,clientId:s.client_id,clinicalSessionId:s.id}))};
}
