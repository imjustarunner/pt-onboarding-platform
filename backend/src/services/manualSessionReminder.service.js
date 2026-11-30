import pool from '../config/database.js';
import { withSessionSchedulingLock } from './sessionSchedulingLock.service.js';
import { utcMysqlToIso, dateToMysqlUtcDateTime } from '../utils/zonedWallTime.util.js';
import { sessionRsvpState } from './sessionReminderPolicy.js';

export const EXTRA_REMINDER_COOLDOWN_MS = 24 * 60 * 60 * 1000;
const instant = value => new Date(utcMysqlToIso(value) || value);
const eligible = appointment => appointment && appointment.productOrigin !== 'auricwell_ehr' && ['scheduled', 'confirmed', 'client_confirmed'].includes(appointment.status) && sessionRsvpState(appointment) !== 'declined';
const fail = (status, message, extra = {}) => Object.assign(new Error(message), { status, ...extra });

export function createManualSessionReminders({ db = pool, clock = () => new Date(), lock = withSessionSchedulingLock } = {}) {
  async function state(appointment, executor = db) {
    const [rows] = await executor.execute(`SELECT * FROM appointment_reminders WHERE appointment_id=? ORDER BY scheduled_for,id`, [appointment.id]);
    const manual = rows.filter(row => row.rule_key === 'manual_extra');
    const latest = Math.max(0, ...manual.map(row => +instant(row.created_at)));
    const next = latest ? latest + EXTRA_REMINDER_COOLDOWN_MS : 0;
    const pending = manual.some(row => row.status === 'pending');
    return {
      items: rows.map(row => ({ id: Number(row.id), kind: String(row.kind||'reminder').replace(':in_app',''), channel: String(row.kind||'').includes(':in_app')?'in_app':row.channel, status: row.status,
        scheduledFor: utcMysqlToIso(row.scheduled_for), sentAt: utcMysqlToIso(row.sent_at),
        bodyPreview: row.message_body || '', description: row.error_message || row.skip_reason || '',
        recipientUserId: row.recipient_guardian_user_id || null })),
      canSendAdditionalReminder: eligible(appointment) && +instant(appointment.startAt) > +clock() && !pending && next <= +clock(),
      additionalReminderAvailableAt: next ? new Date(next).toISOString() : null,
      additionalReminderPending: pending,
      rsvpState: sessionRsvpState(appointment),
      additionalReminderUnavailableReason: !['scheduled','confirmed','client_confirmed'].includes(appointment.status) ? 'This session is not scheduled for reminders.' : sessionRsvpState(appointment)==='declined' ? 'The client declined this session. No reminders can be sent.' : ''
    };
  }
  async function queue(appointment, buildPlan, actorUserId, { channels = null, virtualLink = null } = {}) {
    if (channels !== null && (!Array.isArray(channels) || !channels.length || channels.some(channel => !['email','sms','in_app'].includes(channel)))) throw fail(400, 'Choose at least one available reminder channel.');
    return lock(appointment.id, async () => {
      const conn = await db.getConnection();
      try {
        await conn.beginTransaction();
        const current = await state(appointment, conn);
        if (!virtualLink && !current.canSendAdditionalReminder) throw fail(409,
          current.additionalReminderUnavailableReason || (current.additionalReminderPending ? 'An additional reminder is already queued.' : 'Additional reminders are limited to once every 24 hours for an upcoming session.'),
          { availableAt: current.additionalReminderAvailableAt });
        const plan = await buildPlan(appointment.id);
        if(virtualLink){
          if(!plan.appointment || !['scheduled','confirmed','client_confirmed','in_progress'].includes(plan.appointment.status) || sessionRsvpState(plan.appointment)==='declined' || +instant(plan.appointment.endAt)<=+clock())throw fail(409,'The meeting link is available only for an upcoming or ongoing session.');
        }else if (!eligible(plan.appointment) || +instant(plan.appointment.startAt) <= +clock()) throw fail(409, 'Additional reminders are available only for upcoming sessions.');
        if(virtualLink){
          const [recent]=await conn.execute("SELECT id FROM appointment_reminders WHERE appointment_id=? AND rule_key='virtual_link' AND recipient_guardian_user_id=? AND recipient_client_id=? AND channel=? AND (status='pending' OR created_at>DATE_SUB(NOW(),INTERVAL 1 MINUTE)) LIMIT 1",[appointment.id,virtualLink.userId,virtualLink.clientId,virtualLink.channel]);
          if(recent.length)throw fail(409,'A room link was just queued for this recipient. Check delivery before sending again.');
        }
        const seen = new Set();
        const available = new Set((plan.deliveries || []).map(item => item.channel));
        if (channels?.some(channel => !available.has(channel))) throw fail(409, 'A selected reminder channel is unavailable or the recipient has not opted in. Refresh and choose an available channel.');
        const deliveries = (plan.deliveries || []).filter(item => {
          if (item.kind === 'confirmation' || item.recipientRole === 'provider') return false;
          if(virtualLink && (Number(item.recipientGuardianUserId)!==virtualLink.userId || Number(item.recipientClientId || plan.clientId)!==virtualLink.clientId || item.recipientAffiliationId || item.channel!==virtualLink.channel))return false;
          if (channels && !channels.includes(item.channel)) return false;
          const key = JSON.stringify([item.channel, item.recipientGuardianUserId || 0, item.recipientClientId || plan.clientId || 0, item.recipientAffiliationId || 0]);
          if (seen.has(key)) return false;
          seen.add(key); return true;
        });
        if (!deliveries.length) throw fail(409, 'No permitted reminder channel is available for this session.');
        const scheduledFor = dateToMysqlUtcDateTime(new Date(+clock() + 1000));
        for (const item of deliveries) {
          await conn.execute(`INSERT INTO appointment_reminders
            (appointment_id,agency_id,channel,kind,rule_key,recipient_role,requires_confirmation,template_key,is_required,message_body,offset_minutes,scheduled_for,recipient_guardian_user_id,recipient_client_id,recipient_affiliation_id,status)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'pending')`,
          [appointment.id, appointment.agencyId, item.channel === 'in_app' ? 'email' : item.channel,
            item.channel === 'in_app' ? 'additional_reminder:in_app' : 'additional_reminder', virtualLink ? 'virtual_link' : 'manual_extra', item.recipientRole || 'client',
            !virtualLink && item.requiresConfirmation ? 1 : 0, item.templateKey || null, 0, null, 0, scheduledFor,
            item.recipientGuardianUserId || null, item.recipientClientId || plan.clientId || null, item.recipientAffiliationId || null]);
        }
        await conn.execute(`INSERT INTO appointment_communications
          (appointment_id,agency_id,direction,channel,kind,body_preview,metadata_json,created_by_user_id)
          VALUES (?,?,'system','in_app','additional_reminder',?,?,?)`,
        [appointment.id, appointment.agencyId, `Additional reminder queued for ${deliveries.length} delivery channel(s).`, JSON.stringify({ purpose:virtualLink ? 'virtual_link' : 'reminder', count: deliveries.length, deliveryStatus: 'queued' }), actorUserId]);
        await conn.commit();
        return { queued: deliveries.length, additionalReminderAvailableAt: new Date(+clock() + EXTRA_REMINDER_COOLDOWN_MS).toISOString() };
      } catch (error) { await conn.rollback(); throw error; }
      finally { conn.release(); }
    });
  }
  return { state, queue };
}
export default createManualSessionReminders();
