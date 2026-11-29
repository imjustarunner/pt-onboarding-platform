import crypto from 'node:crypto';
import pool from '../config/database.js';
import { linkedSession, lockAppointment } from './bookedTutoringRoom.service.js';
import { clinicalAudit } from './clinicalSessionAudit.service.js';
import { unpack } from './teachingBoard.service.js';
import { readWorkspace, appendWorkspace } from './therapyWorkspace.service.js';
import { assertClinicalWorkActive } from './clinicalWorkArchiveRead.service.js';

const error = (status, message) => Object.assign(new Error(message), { status });
const secret = () => crypto.randomBytes(32).toString('base64url');
const digest = (token) => crypto.createHash('sha256').update(token).digest();
const denied = () => error(403, 'This student screen is closed. Ask your tutor to pair it again.');
async function transaction(fn) {
  const db = await pool.getConnection();
  try {
    await db.beginTransaction();
    const result = await fn(db);
    await db.commit();
    return result;
  } catch (e) {
    await db.rollback();
    throw e;
  } finally {
    db.release();
  }
}

async function isCurrentBoard(db, sessionId, agencyId, boardId) {
  const [[page]] = await db.execute(
    "SELECT id,payload_envelope FROM therapy_session_artifacts WHERE session_kind='tutoring' AND session_id=? AND agency_id=? AND generation=0 AND artifact_type='share' ORDER BY id DESC LIMIT 1",
    [sessionId, agencyId],
  );
  const shared = page && unpack(page);
  return (
    shared?.mode === 'whiteboard' &&
    !shared.screenOverlay &&
    Number(shared.boardId || page.id) === Number(boardId)
  );
}

export async function manageBoardDevice(ctx, boardId, close = false) {
  if (!ctx.host || !ctx.nluVideoChoice || ctx.appointment.modality !== 'IN_PERSON') throw denied();
  return transaction(async (db) => {
    await lockAppointment(ctx, db);
    const lesson = await linkedSession(ctx, db, true);
    if (
      !lesson ||
      !lesson.actual_started_at ||
      lesson.actual_ended_at ||
      ctx.appointment.status !== 'in_progress'
    )
      throw error(409, 'Start the in-person lesson before pairing a student screen.');
    const audit = {
      kind: 'tutoring',
      sessionId: lesson.id,
      agencyId: ctx.appointment.agencyId,
      actor: ctx.actor,
      role: 'provider',
      req: ctx.req,
    };
    if (!close) {
      if (!(await isCurrentBoard(db, lesson.id, ctx.appointment.agencyId, boardId)))
        throw error(409, 'Open the whiteboard you want to share.');
    }
    await db.execute(
      'UPDATE tutoring_board_devices SET revoked_at=UTC_TIMESTAMP(),invite_hash=NULL,device_hash=NULL WHERE appointment_id=? AND revoked_at IS NULL',
      [ctx.appointment.id],
    );
    if (close) {
      await clinicalAudit(audit, 'student_board_device_revoked', {}, db);
      return { closed: true };
    }
    const token = secret(),
      id = crypto.randomUUID();
    const [created] = await db.execute(
      `INSERT INTO tutoring_board_devices(id,appointment_id,session_id,agency_id,provider_id,client_id,board_id,scheduled_end,invite_hash,exchange_until,expires_at)
      SELECT ?,id,?,?,?,?,?,end_at,?,DATE_ADD(UTC_TIMESTAMP(),INTERVAL 5 MINUTE),
      LEAST(DATE_ADD(UTC_TIMESTAMP(),INTERVAL 3 HOUR),DATE_ADD(end_at,INTERVAL 30 MINUTE)) FROM appointments WHERE id=? AND DATE_ADD(end_at,INTERVAL 30 MINUTE)>UTC_TIMESTAMP()`,
      [
        id,
        lesson.id,
        ctx.appointment.agencyId,
        ctx.appointment.providerUserId,
        ctx.clientId,
        boardId,
        digest(token),
        ctx.appointment.id,
      ],
    );
    if (!created.affectedRows) throw error(410, 'This lesson’s device window has ended.');
    await clinicalAudit(audit, 'student_board_device_issued', { boardId, deviceId: id }, db);
    return { token };
  });
}

// A board device has no app login, family identity, media admission or attendance visit.
export async function useBoardDevice(req, operation) {
  const token = operation === 'exchange' ? req.body?.invite : req.get('X-Student-Board');
  if (typeof token !== 'string' || !/^[-_a-zA-Z0-9]{43}$/.test(token)) throw denied();
  return transaction(async (db) => {
    const field = operation === 'exchange' ? 'invite_hash' : 'device_hash';
    const [[d]] = await db.execute(
      `SELECT d.* FROM tutoring_board_devices d JOIN appointments a ON a.id=d.appointment_id
      JOIN tutoring_appointment_sessions link ON link.appointment_id=a.id AND link.session_id=d.session_id
      JOIN learning_class_sessions s ON s.id=d.session_id AND s.provider_user_id=d.provider_id
      JOIN learning_program_classes c ON c.id=s.learning_class_id AND c.organization_id=d.agency_id
      WHERE d.${field}=? AND d.revoked_at IS NULL AND d.expires_at>UTC_TIMESTAMP()
      ${operation === 'exchange' ? 'AND d.exchange_until>UTC_TIMESTAMP()' : ''}
      AND a.status='in_progress' AND a.modality='IN_PERSON' AND a.end_at=d.scheduled_end
      AND a.provider_user_id=d.provider_id AND a.agency_id=d.agency_id AND s.status='live' AND s.actual_ended_at IS NULL
      AND (SELECT COUNT(*) FROM appointment_participants p WHERE p.appointment_id=a.id AND p.client_id IS NOT NULL)=1
      AND EXISTS(SELECT 1 FROM appointment_participants p WHERE p.appointment_id=a.id AND p.client_id=d.client_id)
      AND EXISTS(SELECT 1 FROM tutoring_session_clients sc WHERE sc.session_id=s.id AND sc.client_id=d.client_id)
      FOR UPDATE`,
      [digest(token)],
    );
    if (!d) throw denied();
    await assertClinicalWorkActive(
      { id: d.appointment_id, archiveResourceType: 'appointment' },
      { db, currentRead: true },
    );
    const scope = {
      kind: 'tutoring',
      learningWorkspace: true,
      teachingTools: true,
      actor: 'board-device:' + d.id,
      role: 'client',
      boardDevice: d.id,
      boardId: Number(d.board_id),
      sessionId: d.session_id,
      agencyId: d.agency_id,
      providerId: d.provider_id,
      appointmentId: d.appointment_id,
      clientId: d.client_id,
      req: { ...req, user: null },
    };
    if (operation !== 'leave' && !(await isCurrentBoard(db, d.session_id, d.agency_id, d.board_id)))
      throw denied();
    if (operation === 'exchange') {
      const proof = secret();
      await db.execute('UPDATE tutoring_board_devices SET invite_hash=NULL,device_hash=? WHERE id=?', [
        digest(proof),
        d.id,
      ]);
      await clinicalAudit(scope, 'student_board_device_connected', { boardId: d.board_id }, db);
      return { proof };
    }
    if (operation === 'leave') {
      await db.execute(
        'UPDATE tutoring_board_devices SET revoked_at=UTC_TIMESTAMP(),device_hash=NULL WHERE id=?',
        [d.id],
      );
      await clinicalAudit(scope, 'student_board_device_closed', { boardId: d.board_id }, db);
      return { closed: true };
    }
    if (operation === 'read') {
      const data = await readWorkspace({ ...scope, afterId: req.query?.afterId }, db);
      return { ...data, boardId: scope.boardId };
    }
    if (
      !['board_tool_action', 'drawing', 'board_visibility', 'board_answer'].includes(req.body?.type) ||
      req.body?.payload?.shareId !== scope.boardId
    )
      throw denied();
    return appendWorkspace(scope, req.body, db);
  });
}
