import pool from '../config/database.js';
import { localDayUtcBounds, parseUtcDate, utcToZonedMysqlWall } from '../utils/officeEventDateTime.util.js';
import { dateToMysqlUtcDateTime } from '../utils/zonedWallTime.util.js';

export function attendanceYearBounds(asOf, timeZone) {
  const year = Number(utcToZonedMysqlWall(parseUtcDate(asOf), timeZone).slice(0, 4));
  return { year, start: localDayUtcBounds(`${year}-01-01`, timeZone).startAt,
    end: localDayUtcBounds(`${year + 1}-01-01`, timeZone).startAt };
}

function mapRow(r) {
  if (!r) return null;
  return {
    id: Number(r.id),
    agencyId: Number(r.agency_id),
    clientId: Number(r.client_id),
    appointmentId: r.appointment_id == null ? null : Number(r.appointment_id),
    struckAt: r.struck_at || null,
    expiresAt: r.expires_at || null,
    eventKind: String(r.event_kind || ''),
    terminationRecommendation: !!r.termination_recommendation,
    terminationRecommendationWaived: !!r.termination_recommendation_waived,
    terminationWaiverReason: r.termination_waiver_reason || null,
    terminationWaiverComment: r.termination_waiver_comment || null,
    terminationWaivedByUserId: r.termination_waived_by_user_id == null
      ? null
      : Number(r.termination_waived_by_user_id),
    terminationWaivedAt: r.termination_waived_at || null,
    providerUserId: Number(r.provider_user_id) || null,
    waivedByName: r.waived_by_name || null,
    createdByUserId: r.created_by_user_id == null ? null : Number(r.created_by_user_id),
    createdAt: r.created_at || null
  };
}

class ClientMedicaidAttendanceStrike {
  static async listYear({ agencyId, clientId, asOf = new Date(), db = pool }) {
    if (!Number(agencyId) || !Number(clientId)) return { year: null, records: [] };
    const [[agency]] = await db.execute('SELECT timezone FROM agencies WHERE id = ?', [agencyId]);
    const { year, start, end } = attendanceYearBounds(asOf, agency?.timezone || 'America/Denver');
    const [rows] = await db.execute(
      `SELECT s.*, CONCAT_WS(' ', u.first_name, u.last_name) AS waived_by_name, a.provider_user_id
       FROM client_medicaid_attendance_strikes s LEFT JOIN users u ON u.id=s.termination_waived_by_user_id
       LEFT JOIN appointments a ON a.id=s.appointment_id AND a.agency_id=s.agency_id
       WHERE s.agency_id=? AND s.client_id=? AND s.struck_at>=? AND s.struck_at<?
       ORDER BY s.struck_at, s.id`,
      [agencyId, clientId, start, end]
    );
    return { year, records: rows.map(mapRow) };
  }

  static async countActive(input) {
    return (await this.listActive(input)).length;
  }

  static async listActive(input) {
    const { records } = await this.listYear(input);
    return records.filter(row => !row.terminationRecommendationWaived);
  }

  static async findByAppointmentId(appointmentId, db = pool) {
    const id = Number(appointmentId || 0);
    if (!id) return null;
    const [rows] = await db.execute(
      `SELECT * FROM client_medicaid_attendance_strikes WHERE appointment_id = ? LIMIT 1`,
      [id]
    );
    return mapRow(rows?.[0]);
  }

  static async create({
    agencyId,
    clientId,
    appointmentId = null,
    struckAt = new Date(),
    eventKind,
    terminationRecommendation = false,
    createdByUserId = null,
    db = pool
  } = {}) {
    const struck = parseUtcDate(struckAt);
    const [[agency]] = await db.execute('SELECT timezone FROM agencies WHERE id = ?', [agencyId]);
    const { end } = attendanceYearBounds(struck, agency?.timezone || 'America/Denver');
    const [result] = await db.execute(
      `INSERT INTO client_medicaid_attendance_strikes
        (agency_id, client_id, appointment_id, struck_at, expires_at, event_kind,
         termination_recommendation, created_by_user_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        Number(agencyId),
        Number(clientId),
        appointmentId ? Number(appointmentId) : null,
        dateToMysqlUtcDateTime(struck),
        end,
        String(eventKind || 'no_show'),
        terminationRecommendation ? 1 : 0,
        createdByUserId ? Number(createdByUserId) : null
      ]
    );
    const [rows] = await db.execute(
      `SELECT * FROM client_medicaid_attendance_strikes WHERE id = ? LIMIT 1`,
      [result.insertId]
    );
    return mapRow(rows?.[0]);
  }

  static async waiveTerminationRecommendation(id, {
    reason = null,
    comment = null,
    waivedByUserId = null,
    /** When true, expire the third strike so active count returns to 2. */
    keepAsTwoStrikes = true,
    db = pool
  } = {}) {
    const sid = Number(id || 0);
    if (!sid) return null;
    await db.execute(
      `UPDATE client_medicaid_attendance_strikes
       SET termination_recommendation_waived = 1,
           termination_waiver_reason = ?,
           termination_waiver_comment = ?,
           termination_waived_by_user_id = ?,
           termination_waived_at = UTC_TIMESTAMP(),
           expires_at = IF(?, UTC_TIMESTAMP(), expires_at)
       WHERE id = ? AND termination_recommendation_waived = 0`,
      [
        reason ? String(reason).slice(0, 255) : null,
        comment ? String(comment) : null,
        waivedByUserId ? Number(waivedByUserId) : null,
        keepAsTwoStrikes ? 1 : 0,
        sid
      ]
    );
    const [rows] = await db.execute(
      `SELECT * FROM client_medicaid_attendance_strikes WHERE id = ? LIMIT 1`,
      [sid]
    );
    return mapRow(rows?.[0]);
  }
}

export default ClientMedicaidAttendanceStrike;
