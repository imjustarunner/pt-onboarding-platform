import { createHash } from 'node:crypto';
import pool from '../config/database.js';
import PayrollTimeClaim from '../models/PayrollTimeClaim.model.js';
import { meetingClaimHourlyRate } from './meetingClaimRate.service.js';
import { computeSubmissionWindow } from '../utils/payrollSubmissionWindow.js';
import { isValidTimeZone, zonedWallTimeToUtc, utcDateToZonedParts } from '../utils/zonedWallTime.util.js';

const fail = (status, code, message) => Object.assign(new Error(message), { status, code });
const positiveId = value => Number.isSafeInteger(Number(value)) && Number(value) > 0;
const text = (value, max) => typeof value === 'string' && value.trim().length > 0 && value.trim().length <= max;
export const validPayrollRequestId = value => /^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i.test(value || '');

export function parseRequestedPayrollAction(input, now = new Date()) {
  const common = ['requestId', 'agencyId', 'userId', 'operation', 'approvalReference'];
  const fields = input?.operation === 'bonus' ? [...common, 'periodId', 'amount', 'reason', 'awardedBy']
    : [...common, 'claimDate', 'startTime', 'endTime', 'timeZone', 'purpose', 'rateType'];
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !fields.includes(key))
      || !validPayrollRequestId(input.requestId) || !positiveId(input.agencyId) || !positiveId(input.userId)
      || !['bonus', 'external_meeting'].includes(input.operation)
      || (input.approvalReference != null && !text(input.approvalReference, 200))) {
    throw fail(400, 'PAYROLL_REQUEST_INVALID', 'Provide a unique request ID, company, employee, and supported payroll action.');
  }
  const commonValues = { requestId: input.requestId.toLowerCase(), agencyId: Number(input.agencyId), userId: Number(input.userId),
    operation: input.operation, approvalReference: input.approvalReference?.trim() || null };
  if (input.operation === 'bonus') {
    const amount = Number(input.amount);
    if (!positiveId(input.periodId) || !Number.isFinite(amount) || amount <= 0 || amount > 10000
        || Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-7 || !text(input.reason, 2000) || !text(input.awardedBy, 200)) {
      throw fail(400, 'BONUS_REQUEST_INVALID', 'Choose a pay period, a positive bonus in whole cents, a reason and who it is from.');
    }
    return { ...commonValues, periodId: Number(input.periodId), amount, reason: input.reason.trim(), awardedBy: input.awardedBy.trim() };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.claimDate || '') || !/^([01]\d|2[0-3]):[0-5]\d$/.test(input.startTime || '')
      || !/^([01]\d|2[0-3]):[0-5]\d$/.test(input.endTime || '') || !isValidTimeZone(input.timeZone)
      || !text(input.purpose, 1000) || !['admin_time', 'support_activity', 'indirect'].includes(input.rateType)) {
    throw fail(400, 'MEETING_REQUEST_INVALID', 'Enter the meeting date, start and end times, timezone, purpose and assigned pay category.');
  }
  const [year, month, day] = input.claimDate.split('-').map(Number);
  const instant = wall => {
    const [hour, minute] = wall.split(':').map(Number);
    const value = zonedWallTimeToUtc({ year, month, day, hour, minute, timeZone: input.timeZone });
    const parts = utcDateToZonedParts(value, input.timeZone);
    if (parts.year !== year || parts.month !== month || parts.day !== day || parts.hour !== hour || parts.minute !== minute) {
      throw fail(400, 'MEETING_TIME_INVALID', 'This local time does not exist. Check the date and timezone.');
    }
    return value;
  };
  const start = instant(input.startTime), end = instant(input.endTime);
  const totalMinutes = (end - start) / 60000;
  // Reject ambiguous fall-back hours rather than quietly awarding the wrong duration.
  if (totalMinutes <= 0 || totalMinutes > 720 || end > now
      || [start, end].some(value => [-3600000, 3600000].some(delta => {
        const a = utcDateToZonedParts(value, input.timeZone), b = utcDateToZonedParts(new Date(+value + delta), input.timeZone);
        return a.year === b.year && a.month === b.month && a.day === b.day && a.hour === b.hour && a.minute === b.minute;
      }))) throw fail(400, 'MEETING_DURATION_INVALID', 'Use a completed, same-day meeting of up to 12 hours with unambiguous local times.');
  return { ...commonValues, claimDate: input.claimDate, startTime: input.startTime, endTime: input.endTime,
    timeZone: input.timeZone, purpose: input.purpose.trim(), rateType: input.rateType,
    totalMinutes, startAt: start.toISOString(), endAt: end.toISOString() };
}

export async function requestedPayrollAction(input, actor, { db = pool, rate = meetingClaimHourlyRate,
  window = computeSubmissionWindow, now = new Date(), preflight = false } = {}) {
  const action = parseRequestedPayrollAction(input, now);
  if (!actor || !['human', 'automation'].includes(actor.type) || !text(actor.name, 200)
      || (actor.type === 'human' ? !positiveId(actor.userId) : !text(actor.subject, 100) || !action.approvalReference)) {
    throw fail(403, 'PAYROLL_ACTOR_REQUIRED', 'A scoped actor and separate request attribution are required.');
  }
  const actorUserId = actor.type === 'human' ? Number(actor.userId) : null;
  const subject = actor.type === 'automation' ? actor.subject : null;
  const hash = createHash('sha256').update(JSON.stringify({ action, actor: { type: actor.type, userId: actorUserId, subject, name: actor.name } })).digest('hex');
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    const [[member]] = await connection.execute(`SELECT u.id,u.first_name,u.last_name FROM users u JOIN user_agencies ua ON ua.user_id=u.id
      WHERE ua.agency_id=? AND u.id=? AND COALESCE(ua.is_active,1)=1 AND COALESCE(u.is_archived,0)=0 FOR UPDATE`, [action.agencyId, action.userId]);
    if (!member) throw fail(404, 'PAYROLL_EMPLOYEE_UNAVAILABLE', 'Choose an active employee in this company.');
    const [[existing]] = await connection.execute('SELECT payload_hash,result_json FROM payroll_requested_actions WHERE request_id=?', [action.requestId]);
    if (existing) {
      if (existing.payload_hash !== hash) throw fail(409, 'PAYROLL_REQUEST_CHANGED', 'This request ID already belongs to different payroll instructions.');
      await connection.commit();
      return { ...(typeof existing.result_json === 'string' ? JSON.parse(existing.result_json) : existing.result_json), status: 'applied', reused: true };
    }
    let result;
    if (action.operation === 'bonus') {
      const [[period]] = await connection.execute('SELECT * FROM payroll_periods WHERE id=? AND agency_id=? FOR UPDATE', [action.periodId, action.agencyId]);
      if (!period || ['posted', 'finalized'].includes(String(period.status).toLowerCase()) || period.posted_at || period.finalized_at) {
        throw fail(409, 'PAYROLL_PERIOD_UNAVAILABLE', 'Choose an open pay period in this company.');
      }
      const [[before]] = await connection.execute('SELECT bonus_amount FROM payroll_adjustments WHERE payroll_period_id=? AND user_id=? FOR UPDATE', [action.periodId, action.userId]);
      const previous = Number(before?.bonus_amount || 0), total = Math.round((previous + action.amount) * 100) / 100;
      result = { requestId: action.requestId, agencyId: action.agencyId, userId: action.userId, operation: action.operation,
        periodId: action.periodId, amount: action.amount, totalAmount: total, payrollStatus: period.status };
      if (!preflight) {
        // Update only the bonus; unrelated mileage, salary, reimbursement and leave remain intact.
        await connection.execute(`INSERT INTO payroll_adjustments (payroll_period_id,agency_id,user_id,bonus_amount,updated_by_user_id)
          VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE bonus_amount=VALUES(bonus_amount),updated_by_user_id=VALUES(updated_by_user_id),updated_at=CURRENT_TIMESTAMP`,
        [action.periodId, action.agencyId, action.userId, total, actorUserId]);
        const [notice] = await connection.execute(`INSERT INTO payroll_bonus_notifications
          (agency_id,payroll_period_id,user_id,actor_user_id,previous_amount,total_amount,amount,reason,awarded_by,automation_subject,approved_by_name,approval_reference)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`, [action.agencyId, action.periodId, action.userId, actorUserId,
          previous, total, action.amount, action.reason, action.awardedBy, subject, actor.name, action.approvalReference]);
        result.notificationId = Number(notice.insertId);
        if (period.status !== 'ran') {
          await connection.execute('DELETE FROM payroll_summaries WHERE payroll_period_id=?', [action.periodId]);
          await connection.execute("UPDATE payroll_periods SET status='staged',ran_at=NULL,ran_by_user_id=NULL WHERE id=?", [action.periodId]);
        }
      }
    } else {
      const category = { admin_time: ['Admin Time', 'admin_duties', 'Administrative time'], support_activity: ['MEETING', 'support_activity', 'Support activity'], indirect: ['INDIRECT', 'indirect_service', 'Indirect time'] }[action.rateType];
      const payload = { source: 'payroll_external_meeting', serviceCode: category[0], categoryGroup: category[1], categoryLabel: category[2],
        purpose: action.purpose, description: action.purpose, totalMinutes: action.totalMinutes, startAt: action.startAt, endAt: action.endAt,
        startTime: action.startTime, endTime: action.endTime, timeZone: action.timeZone, entryMethod: 'manual', allocationMode: 'start_end',
        bucket: 'indirect', attestation: true, allocations: [{ serviceTypeLabel: action.purpose, minutes: action.totalMinutes,
          startTime: action.startTime, endTime: action.endTime, payBucket: { admin_time: 'admin', support_activity: 'support', indirect: 'indirect' }[action.rateType] }],
        payrollNotice: { version: 1, addedBy: actor.type === 'automation' ? `Codex Assistant, at ${actor.name}’s request` : actor.name,
          actorType: actor.type, automationSubject: subject, approvedByName: actor.name, approvalReference: action.approvalReference } };
      const hourlyRate = await rate({ agency_id: action.agencyId, user_id: action.userId, claim_date: action.claimDate, payload }, null);
      if (!(Number(hourlyRate) > 0)) throw fail(409, 'MEETING_RATE_UNAVAILABLE', 'This employee needs an assigned rate for this category on the meeting date.');
      payload.hourlyRateAtSubmission = Number(hourlyRate);
      const submission = await window({ agencyId: action.agencyId, effectiveDateYmd: action.claimDate, submittedAt: now, timeZone: action.timeZone, hardStopPolicy: '60_days' });
      if (!submission.ok) throw fail(submission.status || 409, 'MEETING_SUBMISSION_WINDOW', submission.errorMessage || 'This meeting is outside the submission window.');
      const [sameDay] = await connection.execute(`SELECT id,payload_json FROM payroll_time_claims WHERE agency_id=? AND user_id=? AND claim_date=?
        AND status NOT IN ('withdrawn','rejected') FOR UPDATE`, [action.agencyId, action.userId, action.claimDate]);
      for (const claim of sameDay) {
        const prior = typeof claim.payload_json === 'string' ? JSON.parse(claim.payload_json) : claim.payload_json || {};
        const ranges = prior.startAt && prior.endAt ? [[Date.parse(prior.startAt), Date.parse(prior.endAt)]]
          : [...(prior.startTime && prior.endTime ? [prior] : []), ...(prior.allocations || [])].filter(row => row.startTime && row.endTime).map(row => {
            const convert = value => { const [hour, minute] = value.split(':').map(Number); const [year, month, day] = action.claimDate.split('-').map(Number);
              return +zonedWallTimeToUtc({ year, month, day, hour, minute, timeZone: prior.timeZone || action.timeZone }); };
            return [convert(row.startTime), convert(row.endTime)];
          });
        if (ranges.some(([start, end]) => Date.parse(action.startAt) < end && Date.parse(action.endAt) > start)) {
          throw fail(409, 'MEETING_TIME_OVERLAP', 'This meeting overlaps an existing time claim. Review the existing record before adding time.');
        }
      }
      result = { requestId: action.requestId, agencyId: action.agencyId, userId: action.userId, operation: action.operation,
        totalMinutes: action.totalMinutes, hourlyRate: Number(hourlyRate), estimatedAmount: Math.round(action.totalMinutes / 60 * hourlyRate * 100) / 100,
        periodId: submission.suggestedPayrollPeriodId || null };
      if (!preflight) {
        const claim = await PayrollTimeClaim.create({ agencyId: action.agencyId, userId: action.userId, submittedByUserId: actorUserId,
          automationSubject: subject, claimType: 'indirect_time', claimDate: action.claimDate, payload,
          suggestedPayrollPeriodId: result.periodId, db: connection });
        result.claimId = Number(claim.id);
      }
    }
    if (!preflight) await connection.execute(`INSERT INTO payroll_requested_actions
      (request_id,agency_id,user_id,operation,payload_hash,actor_type,actor_user_id,automation_subject,approved_by_name,approval_reference,result_json)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`, [action.requestId, action.agencyId, action.userId, action.operation, hash, actor.type,
      actorUserId, subject, actor.name, action.approvalReference, JSON.stringify(result)]);
    await connection.commit();
    return { ...result, status: preflight ? 'ready' : 'applied', reused: false };
  } catch (error) { await connection.rollback(); throw error; }
  finally { connection.release(); }
}
