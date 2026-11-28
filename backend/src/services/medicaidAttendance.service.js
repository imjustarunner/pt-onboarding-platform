import pool from '../config/database.js';
import { parseUtcDate } from '../utils/officeEventDateTime.util.js';
import Strike from '../models/ClientMedicaidAttendanceStrike.model.js';
import { readClientInsurance } from './clientInsurance.service.js';
import { hasMedicaidCoverage } from '../utils/insurancePaymentPolicy.js';

export async function recordMedicaidAttendanceStrike({
  agencyId, clientId, appointmentId, struckAt, eventKind, actorUserId, waiver = null
}) {
  const db = await pool.getConnection();
  try {
    await db.beginTransaction();
    // Serialize misses for the same patient, including concurrent visits and retries.
    await db.execute('SELECT id FROM clients WHERE id=? FOR UPDATE', [clientId]);
    const existing = await Strike.findByAppointmentId(appointmentId, db);
    const activeBefore = await Strike.countActive({ agencyId, clientId, asOf:struckAt, db });
    if (existing) {
      await db.commit();
      return { record: existing, activeBefore, activeAfter: activeBefore, created: false };
    }
    const record = await Strike.create({
      agencyId, clientId, appointmentId, struckAt, eventKind,
      terminationRecommendation: activeBefore >= 2, createdByUserId: actorUserId, db
    });
    const saved = waiver ? await Strike.waiveTerminationRecommendation(record.id, { ...waiver, db }) : record;
    await db.commit();
    return { record: saved, activeBefore, activeAfter: activeBefore + (waiver ? 0 : 1), created: true };
  } catch (error) {
    await db.rollback();
    throw error;
  } finally {
    db.release();
  }
}

export function isMedicaidLateCancellation(startAt, canceledAt) {
  const start = parseUtcDate(startAt), cancellation = parseUtcDate(canceledAt);
  if (!start || !cancellation) return false;
  const hoursNotice = (start - cancellation) / 3600000;
  return hoursNotice >= 0 && hoursNotice < 24;
}

export async function recordFamilyMedicaidLateCancel({ appointment, clientId, canceledAt, actorUserId }) {
  if (!clientId || !isMedicaidLateCancellation(appointment.startAt, canceledAt)) return null;
  const [[agency]] = await pool.execute('SELECT medicaid_strike_policy_enabled FROM agencies WHERE id=?', [appointment.agencyId]);
  if (Number(agency?.medicaid_strike_policy_enabled) !== 1 ||
      !hasMedicaidCoverage(await readClientInsurance(clientId, appointment.agencyId))) return null;
  return recordMedicaidAttendanceStrike({ agencyId: appointment.agencyId, clientId, appointmentId: appointment.id,
    struckAt: appointment.startAt, eventKind: 'late_cancel', actorUserId });
}

export async function medicaidAttendanceNotice({ agencyId, clientId }) {
  const [[agency]] = await pool.execute('SELECT medicaid_strike_policy_enabled FROM agencies WHERE id=?', [agencyId]);
  return Number(agency?.medicaid_strike_policy_enabled) === 1 &&
    hasMedicaidCoverage(await readClientInsurance(clientId, agencyId))
    ? 'Late cancellations with less than 24 hours’ notice and missed appointments may count toward the Medicaid attendance policy. Sign in to AuricWell to review the policy and see whether this visit counted.'
    : '';
}

export async function familyMedicaidAttendance({ agencyId, clientId, asOf = new Date() }) {
  const { year, records } = await Strike.listYear({ agencyId, clientId, asOf });
  return records.length ? { year, count: records.filter(row => !row.terminationRecommendationWaived).length,
    visits: records.map(row => ({ appointmentId: row.appointmentId, waived: row.terminationRecommendationWaived })) } : null;
}
