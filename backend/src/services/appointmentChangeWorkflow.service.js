import { randomUUID } from 'node:crypto';
import { captureCancellationClinicalState } from './appointmentReinstatementClinical.service.js';
import {seriesSummaryDocumentation} from './appointmentSeriesSummaryNote.service.js';
import pool from '../config/database.js';
import Appointment from '../models/Appointment.model.js';
import { queueAppointmentWaiver } from './appointmentWaiver.service.js';
import ClinicalRecordRef from '../models/ClinicalRecordRef.model.js';
import { assertAppointmentChangeDocumentation, blockAppointmentChangeClaims, attachAppointmentChangeNotes } from './appointmentChangeNote.service.js';
import { ensureAppointmentClinicalLink } from './appointmentClinicalLink.service.js';
import { parseUtcDate } from '../utils/officeEventDateTime.util.js';
import { maybeEncryptNotePayload } from './clinicalNoteCrypto.service.js';

const parse = (v) => typeof v === 'string' ? JSON.parse(v) : v;
const fail = (message, status = 409) => { throw Object.assign(new Error(message), { status }); };

export async function getAppointmentChangeWorkflow(appointmentId, db = pool) {
  const [rows] = await db.execute('SELECT * FROM appointment_change_workflows WHERE appointment_id = ?', [appointmentId]);
  const row = rows[0];
  if (!row) return null;
  const value={ ...row, facts: parse(row.facts_json), preview: parse(row.preview_json), result: parse(row.result_json),
    facts_json: undefined, preview_json: undefined, result_json: undefined };
  if(value.status==='completed'&&value.facts?.noShowReviewActive===true) {
    const [[review]]=await db.execute('SELECT id,state FROM appointment_no_show_reviews WHERE appointment_id=? ORDER BY id DESC LIMIT 1',[appointmentId]);
    if(review?.state==='undone')return {...value,status:'withdrawn',withdrawnReviewId:Number(review.id)};
  }
  return value;
}

async function restartWithdrawnWorkflow(appointmentId,workflow,actorUserId,db) {
  if(workflow?.status!=='withdrawn')return workflow;
  await db.beginTransaction();
  try {
    await db.execute('INSERT INTO appointment_change_workflow_history(appointment_id,agency_id,review_id,signed_payload,archived_by_user_id) VALUES (?,?,?,?,?)',
      [appointmentId,workflow.agency_id,workflow.withdrawnReviewId,maybeEncryptNotePayload(JSON.stringify({...workflow,status:'completed'})),actorUserId]);
    await db.execute("UPDATE appointment_change_workflows SET status='draft',facts_json='{}',preview_json=NULL,result_json=NULL,narrative=NULL,signed_by_user_id=NULL,signed_at=NULL,updated_by_user_id=? WHERE appointment_id=?",[actorUserId,appointmentId]);
    await db.commit();return null;
  }catch(error){await db.rollback();throw error;}
}

async function withLock(id, action) {
  const conn = await pool.getConnection();
  let locked = false;
  try {
    const [rows] = await conn.execute('SELECT GET_LOCK(?, 10) AS acquired', [`appointment_change:${id}`]);
    locked = Number(rows[0]?.acquired) === 1;
    if (!locked) fail('This appointment change is being saved. Try again.');
    return await action(conn);
  } finally {
    if (locked) await conn.execute('SELECT RELEASE_LOCK(?)', [`appointment_change:${id}`]);
    conn.release();
  }
}

export async function saveAppointmentChangeDraft(appointmentId, facts, actorUserId) {
  return withLock(appointmentId, async (conn) => {
    const existing = await restartWithdrawnWorkflow(appointmentId,await getAppointmentChangeWorkflow(appointmentId, conn),actorUserId,conn);
    if (existing && existing.status !== 'draft') fail('This change has already been signed or is completing.');
    const appointment = await Appointment.findById(appointmentId);
    await conn.execute(
      `INSERT INTO appointment_change_workflows (appointment_id, agency_id, facts_json, updated_by_user_id)
       VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE facts_json = VALUES(facts_json), updated_by_user_id = VALUES(updated_by_user_id)`,
      [appointmentId, appointment.agencyId, JSON.stringify(facts), actorUserId]
    );
    return getAppointmentChangeWorkflow(appointmentId, conn);
  });
}

export async function runSignedAppointmentChange(appointmentId, facts, actor, { previewChange, applyChange, notifyChange, prepareChange }) {
  const { requireAppointmentRequestProvider, recordGuardianAppointmentApproval } = await import('./guardianAppointments.service.js');
  await requireAppointmentRequestProvider(appointmentId, actor.actorUserId, { onlyPending: true });
  if (facts.signatureConfirmed !== true) fail('Review the generated note and confirm your signature.', 400);
  return withLock(appointmentId, async (conn) => {
    let workflow = await restartWithdrawnWorkflow(appointmentId,await getAppointmentChangeWorkflow(appointmentId, conn),actor.actorUserId,conn);
    if (workflow?.status === 'completed') {
      await recordGuardianAppointmentApproval(appointmentId, actor.actorUserId);
      return { ...workflow.result, notificationDelivery: notifyChange
        ? await notifyChange(appointmentId, workflow.facts, workflow.signed_by_user_id) : workflow.result?.notificationDelivery };
    }
    if (workflow && workflow.status !== 'draft' && Number(workflow.signed_by_user_id) !== Number(actor.actorUserId)) {
      fail('The signing user must finish this appointment change.');
    }
    const appointment = await Appointment.findById(appointmentId);
    if (!workflow || workflow.status === 'draft') {
      if (!['draft', 'scheduled', 'confirmed', 'client_confirmed', 'cancellation_requested', 'reschedule_requested', 'checked_in'].includes(appointment.status)) {
        fail('This appointment already has a final outcome. Review its existing documentation before correcting it.');
      }
      await ensureAppointmentClinicalLink(appointmentId, actor.actorUserId);
      const preview = await previewChange(appointmentId, facts, actor);
      const linkedAppointment = await Appointment.findById(appointmentId);
      await assertAppointmentChangeDocumentation(linkedAppointment);
      if (facts.eventType === 'canceled') facts = { ...facts, cancellationRevision: randomUUID(),
        reinstatementClinicalBefore: await captureCancellationClinicalState(linkedAppointment) };
      const {suppressAppointmentAttendanceCopays}=await import('./familyLedger/copayAttendance.js');
      await suppressAppointmentAttendanceCopays(await Appointment.findById(appointmentId),actor.actorUserId,{checkOnly:true});
      // A queued staff request carries its server-recorded confirmation time, never a client-supplied date.
      const signedAt = (parseUtcDate(actor.cancellationAt)||new Date()).toISOString().slice(0, 19).replace('T', ' ');
      // Reserve an optional payroll benefit and persist the signature together.
      // Insufficient funds must leave the cancellation editable, before side effects.
      if (prepareChange) await conn.beginTransaction();
      try {
        if (prepareChange) await prepareChange({appointmentId,facts,actorUserId:actor.actorUserId,db:conn});
        await conn.execute(
        `INSERT INTO appointment_change_workflows (appointment_id, agency_id, status, facts_json, preview_json,
         signed_at, signed_by_user_id, updated_by_user_id) VALUES (?, ?, 'completing', ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE status = 'completing', facts_json = VALUES(facts_json), preview_json = VALUES(preview_json),
         signed_at = VALUES(signed_at), signed_by_user_id = VALUES(signed_by_user_id), updated_by_user_id = VALUES(updated_by_user_id)`,
        [appointmentId, appointment.agencyId, JSON.stringify(facts), JSON.stringify(preview), signedAt, actor.actorUserId, actor.actorUserId]
      );
        if (prepareChange) await conn.commit();
      } catch (error) { if (prepareChange) await conn.rollback(); throw error; }
      workflow = await getAppointmentChangeWorkflow(appointmentId, conn);
    }
    // Persist the decision before side effects. Retries finish the same decision and signature.
    const linked = await Appointment.findById(appointmentId);
    const {suppressAppointmentAttendanceCopays}=await import('./familyLedger/copayAttendance.js');
    if(workflow.facts.noShowReviewActive!==true){
      await suppressAppointmentAttendanceCopays(linked,actor.actorUserId);
      await blockAppointmentChangeClaims(linked, workflow.facts.eventType);
    }
    let result = workflow.result;
    if (!result) {
      result = await applyChange(appointmentId, workflow.facts, actor, workflow.preview);
      await conn.execute('UPDATE appointment_change_workflows SET result_json = ?, narrative = ? WHERE appointment_id = ?',
        [JSON.stringify(result), result.narrative, appointmentId]);
    }
    const summary=await seriesSummaryDocumentation(linked,workflow.facts,actor,conn);
    const notes = summary?.reference ? [] : await attachAppointmentChangeNotes({ appointment: linked, narrative: summary?.narrative ? `${result.narrative}\n\n${summary.narrative}` : result.narrative,
      seriesCancellationOperationId:summary?.operationId || null, cancellationRevision: workflow.facts.cancellationRevision || null,
      eventType: workflow.facts.eventType, actorUserId: workflow.signed_by_user_id, signedAt: workflow.signed_at, declarationId: result.noShowReview?.id || null });
    const {completeAppointmentAttendanceDocumentation}=await import('./familyLedger/copayAttendance.js');
    if(workflow.facts.noShowReviewActive!==true)await completeAppointmentAttendanceDocumentation(linked,summary?.attendanceNotes || notes);
    if (linked.officeEventId) {
      for (const note of notes) await ClinicalRecordRef.upsert({ agencyId: linked.agencyId, clientId: note.clientId,
        officeEventId: linked.officeEventId, clinicalSessionId: note.clinicalSessionId, recordType: 'note', clinicalRecordId: note.id });
    }
    result = { ...result, ...(summary?.reference ? {seriesSummaryNote:summary.reference} : {}), ok: true, noteId: notes[0]?.id || null, sessionNotes: notes,
      sessionNote: summary?.reference ? null : { appointmentId, narrative: result.narrative, signedAt: workflow.signed_at,
        signedByUserId: workflow.signed_by_user_id, isBillable: false } };
    if(workflow.facts.noShowReviewActive!==true)await queueAppointmentWaiver({ appointmentId, agencyId: linked.agencyId, facts: workflow.facts, actorUserId: workflow.signed_by_user_id }, conn);
    if (notifyChange) result.notificationDelivery = await notifyChange(appointmentId, workflow.facts, workflow.signed_by_user_id);
    await conn.execute("UPDATE appointment_change_workflows SET status = 'completed', result_json = ?, narrative = ? WHERE appointment_id = ?",
      [JSON.stringify(result), result.narrative, appointmentId]);
    await recordGuardianAppointmentApproval(appointmentId, actor.actorUserId);
    return result;
  });
}
