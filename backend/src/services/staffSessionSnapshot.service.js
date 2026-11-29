import pool from '../config/database.js';
import clinicalPool from '../config/clinicalDatabase.js';
import { appointmentCancellationOriginSql } from '../utils/appointmentCancellationOrigin.js';
import { dateToMysqlUtcDateTime, isValidTimeZone, utcDateToZonedYmd, utcMysqlToIso, zonedWallTimeToUtc } from '../utils/zonedWallTime.util.js';
import { fiscalPeriod, loadAgencyFiscalSessions } from './clientFiscalSessions.service.js';
import { visibleClinicalWork } from './clinicalWorkArchiveRead.service.js';

const reportingHours = 24;
const dayMs = 86400000;
const priorWeeks = 12;
const visitThreshold = 24;
const clinicalTypes = "'mental_health','healthcare','clinical','counseling','therapy','behavioral_health'";
const placeholders = ids => ids.map(() => '?').join(',');
const instant = value => Date.parse(utcMysqlToIso(value) || '');
const shift = (day, days) => new Date(Date.parse(day) + days * dayMs).toISOString().slice(0, 10);
const ratio = (base, count) => base ? Math.round(100 * count / base) : null;
const average = (total, count) => count ? Math.round(10 * total / count) / 10 : null;
const change = (previous, current) => previous ? ratio(previous, current - previous) : null;
const errorWithStatus = (status, message) => Object.assign(new Error(message), { status });

function midnight(day, timeZone) {
  const [year, month, date] = day.split('-').map(Number);
  return zonedWallTimeToUtc({ year, month, day: date, hour: 0, minute: 0, timeZone });
}

export function dashboardPeriods({ now, timeZone, weeksAgo = 0 }) {
  const today = utcDateToZonedYmd(now, timeZone);
  const weekday = new Date(today).getUTCDay();
  const weekStart = shift(today, -((weekday + 6) % 7) - weeksAgo * 7);
  const weekEnd = shift(weekStart, 7);
  const lastDay = shift(weekEnd, -1);
  const asOf = today < lastDay ? today : lastDay;
  const fiscalStart = fiscalPeriod(asOf).start;
  const fiscalEnd = shift(fiscalStart, 364);
  return {
    weekStart, weekEnd, lastDay, asOf,
    priorStart: shift(weekStart, -7),
    historyStart: shift(weekStart, -priorWeeks * 7),
    terminationStart: shift(asOf, -364),
    fiscal: { start: fiscalStart, end: fiscalEnd, today: asOf < fiscalEnd ? asOf : fiscalEnd }
  };
}

export function summarizeStaffWeek(rows, cutoff, signatures = new Map()) {
  const weekly = {
    scheduled: rows.length, completed: 0, noShows: 0, waitingAttendance: 0, canceled: 0,
    providerCanceled: 0, clientCanceled: 0, otherCanceled: 0, office: 0, telehealth: 0,
    otherSettings: 0, officeUnconfirmed: 0, documentationSessions: 0, signed: 0,
    signedWithin24Hours: 0, overdue: 0, awaitingSignature: 0
  };
  let signingMinutes = 0;
  for (const row of rows) {
    if (row.cancellation_origin) {
      weekly.canceled++;
      if (row.cancellation_origin === 'provider') weekly.providerCanceled++;
      else if (row.cancellation_origin === 'family') weekly.clientCanceled++;
      else weekly.otherCanceled++;
    } else if (row.status === 'no_show') weekly.noShows++;
    else if (row.status === 'completed') weekly.completed++;
    else if (instant(row.end_at) <= cutoff) weekly.waitingAttendance++;

    if (row.setting === 'office') {
      weekly.office++;
      if (!row.cancellation_origin && !row.confirmed) weekly.officeUnconfirmed++;
    } else if (row.setting === 'telehealth') weekly.telehealth++;
    else weekly.otherSettings++;

    if (row.status !== 'completed' || !row.is_clinical) continue;
    const end = instant(row.end_at);
    if (!Number.isFinite(end) || end > cutoff) continue;
    for (const signature of signatures.get(Number(row.id)) || [null]) {
      weekly.documentationSessions++;
      if (Number.isFinite(signature) && signature <= cutoff) {
        const minutes = Math.max(0, (signature - end) / 60000);
        weekly.signed++;
        signingMinutes += minutes;
        if (minutes <= reportingHours * 60) weekly.signedWithin24Hours++;
      } else {
        weekly.awaitingSignature++;
        if (cutoff - end >= reportingHours * 3600000) weekly.overdue++;
      }
    }
  }
  weekly.completionRate = ratio(weekly.scheduled, weekly.completed);
  weekly.keptRate = ratio(weekly.completed + weekly.noShows + weekly.canceled, weekly.completed);
  weekly.cancellationRate = ratio(weekly.scheduled, weekly.canceled);
  weekly.officeEligible = rows.filter(row => row.setting === 'office' && !row.cancellation_origin).length;
  weekly.officeUnconfirmedRate = ratio(weekly.officeEligible, weekly.officeUnconfirmed);
  weekly.within24Rate = ratio(weekly.signed, weekly.signedWithin24Hours);
  weekly.averageSigningMinutes = weekly.signed ? Math.round(signingMinutes / weekly.signed) : null;
  return weekly;
}

async function getAppointments(db, { userId, agencyId, start, end }) {
  const [rows] = await db.execute(`SELECT a.id, a.start_at, a.end_at, a.status, a.clinical_session_id, a.office_event_id,
    a.provider_schedule_event_id,
    ${appointmentCancellationOriginSql} AS cancellation_origin,
    CASE WHEN UPPER(a.modality) IN ('VIRTUAL','TELEHEALTH','VIDEO','ONLINE','AUDIO_ONLY')
      OR sl.place_of_service IN ('02','10') THEN 'telehealth'
      WHEN sl.place_of_service='11' OR (sl.id IS NULL AND a.room_id IS NOT NULL
        AND LOWER(a.business_type) IN ('learning','tutoring') AND UPPER(a.modality)='IN_PERSON') THEN 'office'
      ELSE 'other' END AS setting,
    (a.status IN ('confirmed','client_confirmed')
      OR COALESCE(JSON_UNQUOTE(JSON_EXTRACT(a.cancellation_recommendation_json,'$.clientReply')) IN ('confirm','confirmed','yes'),0)
      OR JSON_EXTRACT(a.cancellation_recommendation_json,'$.staffConfirmationRecordedAt') IS NOT NULL) AS confirmed,
    (LOWER(COALESCE(a.business_type,'')) IN (${clinicalTypes})
      OR (NULLIF(a.business_type,'') IS NULL AND a.clinical_session_id IS NOT NULL)) AS is_clinical
    FROM appointments a
    LEFT JOIN office_events oe ON oe.id=a.office_event_id
    LEFT JOIN agency_service_locations sl ON sl.id=COALESCE(a.service_location_id,oe.service_location_id) AND sl.agency_id=a.agency_id
    WHERE a.provider_user_id=? AND a.agency_id=? AND a.start_at>=? AND a.start_at<?
      AND a.status NOT IN ('voided','draft','rescheduled')
      AND EXISTS (SELECT 1 FROM appointment_participants p WHERE p.appointment_id=a.id
        AND p.client_id IS NOT NULL AND p.role IN ('client','student'))`,
  [userId, agencyId, start, end]);
  return visibleClinicalWork(rows, { db, kind: 'appointment' });
}

async function getSignatures(db, careDb, { userId, agencyId, appointments }) {
  if (!appointments.length) return new Map();
  const appIds = appointments.map(row => Number(row.id));
  const sessionIds = [...new Set(appointments.map(row => Number(row.clinical_session_id)).filter(Boolean))];
  const officeIds = [...new Set(appointments.map(row => Number(row.office_event_id)).filter(Boolean))];
  const refs = [
    ['s.appointment_id', appIds], ['s.id', sessionIds], ['s.office_event_id', officeIds]
  ].filter(([, ids]) => ids.length);
  const [notes] = await careDb.execute(`SELECT n.id, s.id AS sessionId, s.appointment_id, s.office_event_id, n.provider_signed_at
    FROM clinical_sessions s LEFT JOIN clinical_notes n ON n.clinical_session_id=s.id
      AND n.agency_id=s.agency_id AND n.client_id=s.client_id
      AND n.provider_signed_by_user_id=? AND n.is_deleted=0 AND n.provider_signed_at IS NOT NULL
      AND UPPER(COALESCE(n.note_type,'')) NOT IN ('TREATMENT_PLAN','DISCHARGE_SUMMARY','TERMINATION',
        'TERMINATION_NOTE','TREATMENT_SUMMARY','CONTACT','CONTACT_NOTE','MISSED_APPOINTMENT',
        'APPOINTMENT_CHANGE','APPOINTMENT_WAIVER','CONFIDENTIAL_NOTE')
      WHERE s.agency_id=? AND (${refs.map(([field, ids]) => `${field} IN (${placeholders(ids)})`).join(' OR ')})`,
  [userId, agencyId, ...refs.flatMap(([, ids]) => ids)]);
  // An archived note can leave its active encounter outstanding.
  const encounterRows = notes.map(row => ({ ...row, id: null, provider_signed_at: null }));
  const noteRows = await visibleClinicalWork([...encounterRows, ...notes], { db, kind: 'note' });
  const byKey = field => new Map(appointments.filter(row => row[field] != null).map(row => [Number(row[field]), Number(row.id)]));
  const byAppointment = byKey('id');
  const bySession = byKey('clinical_session_id');
  const byOfficeEvent = byKey('office_event_id');
  const byEncounter = new Map();
  for (const note of noteRows) {
    const appointmentId = note.appointment_id
      ? byAppointment.get(Number(note.appointment_id))
      : bySession.get(Number(note.sessionId)) || byOfficeEvent.get(Number(note.office_event_id));
    const timestamp = instant(note.provider_signed_at);
    if (!appointmentId) continue;
    if (!byEncounter.has(appointmentId)) byEncounter.set(appointmentId, new Map());
    const encounter = byEncounter.get(appointmentId);
    const sessionId = Number(note.sessionId);
    const earliest = encounter.get(sessionId) ?? Infinity;
    encounter.set(sessionId, Number.isFinite(timestamp) ? Math.min(earliest, timestamp) : earliest);
  }
  return new Map([...byEncounter].map(([id, encounters]) => [id, [...encounters.values()]]));
}

async function getTerminations(db, { userId, agencyId, periods, timeZone }) {
  const [clients] = await db.execute(`SELECT c.id, COALESCE(DATE_FORMAT(c.termination_effective_date,'%Y-%m-%d'),DATE_FORMAT(c.terminated_at,'%Y-%m-%d')) AS end_date
    FROM clients c WHERE c.agency_id=? AND c.termination_last_provider_id=? AND c.terminated_at IS NOT NULL
      AND COALESCE(c.termination_effective_date,DATE(c.terminated_at)) BETWEEN ? AND ?`,
  [agencyId, userId, periods.terminationStart, periods.asOf]);
  if (!clients.length) return { clients: 0, visits: 0 };
  const cutoffByClient = new Map(clients.map(row => [Number(row.id), midnight(shift(row.end_date, 1), timeZone).getTime()]));
  const [rows] = await db.execute(`SELECT DISTINCT a.id, a.start_at, a.clinical_session_id, a.office_event_id,
      a.provider_schedule_event_id, p.client_id
    FROM appointments a JOIN appointment_participants p ON p.appointment_id=a.id AND p.role IN ('client','student')
    WHERE a.provider_user_id=? AND a.agency_id=? AND a.status='completed' AND a.start_at<?
      AND p.client_id IN (${placeholders(clients)})`,
  [userId, agencyId, dateToMysqlUtcDateTime(midnight(shift(periods.asOf, 1), timeZone)), ...clients.map(row => row.id)]);
  const visits = await visibleClinicalWork(rows, { db, kind: 'appointment' });
  const total = visits.filter(row => instant(row.start_at) < cutoffByClient.get(Number(row.client_id))).length;
  return { clients: clients.length, visits: total };
}

async function getUtilization(db, careDb, { userId, agencyId, periods }) {
  const [clients] = await db.execute(`SELECT c.id FROM clients c
    WHERE c.agency_id=? AND c.terminated_at IS NULL AND c.compliance_archived_at IS NULL
      AND UPPER(COALESCE(c.status,''))<>'ARCHIVED'
      AND (c.provider_id=? OR EXISTS (SELECT 1 FROM client_provider_assignments p
        WHERE p.client_id=c.id AND p.provider_user_id=? AND p.is_active=1))`,
  [agencyId, userId, userId]);
  const counts = await loadAgencyFiscalSessions({ agencyId, clientIds: clients.map(client => client.id), period: periods.fiscal }, db, careDb);
  const results = [...counts.values()];
  const unavailable = results.some(row => row.unavailable);
  return {
    ...periods.fiscal, threshold: visitThreshold, clients: clients.length,
    overThreshold: unavailable ? null : results.filter(row => row.total > visitThreshold).length,
    atThreshold: unavailable ? null : results.filter(row => row.total === visitThreshold).length
  };
}

export async function loadStaffSessionSnapshot({ userId, agencyId, agencyIds = [agencyId], weeksAgo, timeZone, now = new Date() }, db = pool, careDb = clinicalPool) {
  const offset = weeksAgo == null ? 0 : Number(weeksAgo);
  if (!Number.isInteger(offset) || offset < 0 || offset > 12) throw errorWithStatus(400,'Choose a week from the past 12 weeks.');
  const zone = isValidTimeZone(timeZone) ? timeZone : 'America/Denver';
  const periods = dashboardPeriods({ now, timeZone: zone, weeksAgo: offset });
  const boundary = date => midnight(date, zone).getTime();
  const start = boundary(periods.weekStart);
  const end = boundary(periods.weekEnd);
  const priorStart = boundary(periods.priorStart);
  const agencies = await Promise.all([...new Set(agencyIds)].map(async id => {
    const limits = { userId, agencyId: id, periods, timeZone: zone };
    const [appointments, termination, utilization] = await Promise.all([
      getAppointments(db, { ...limits, start: dateToMysqlUtcDateTime(boundary(periods.historyStart)), end: dateToMysqlUtcDateTime(end) }),
      getTerminations(db, limits),
      getUtilization(db, careDb, limits)
    ]);
    const signatures = await getSignatures(db, careDb, {
      ...limits, appointments: appointments.filter(row => row.is_clinical && row.status === 'completed' && instant(row.start_at) >= start)
    });
    return { appointments, termination, utilization, signatures };
  }));
  const appointments = agencies.flatMap(agency => agency.appointments);
  const signatures = new Map(agencies.flatMap(agency => [...agency.signatures]));
  const sum = (group, field) => agencies.reduce((total, agency) => total + agency[group][field], 0);
  const terminated = sum('termination', 'clients');
  // The client source is disjoint by home agency. The limit is still measured
  // within each agency using its canonical fiscal visit counter.
  const utilizationAvailable = agencies.every(agency => agency.utilization.overThreshold !== null);
  const current = [], previous = [], history = [];
  for (const row of appointments) {
    const time = instant(row.start_at);
    if (time >= start) current.push(row);
    else {
      history.push(row);
      if (time >= priorStart) previous.push(row);
    }
  }
  // Attendance is measured as of the read. Signed notes after the week still
  // count toward turnaround for that week's visits.
  const weekly = summarizeStaffWeek(current, +now, signatures);
  const prior = summarizeStaffWeek(previous, +now);
  return {
    timeZone: zone, weekStart: periods.weekStart, weekEnd: periods.lastDay, asOf: periods.asOf,
    weekly, reportingHours,
    comparison: {
      priorCompleted: prior.completed, completedChange: change(prior.completed, weekly.completed),
      priorOfficeUnconfirmed: prior.officeUnconfirmed,
      officeUnconfirmedChange: change(prior.officeUnconfirmed, weekly.officeUnconfirmed),
      averageScheduled: average(history.length, priorWeeks),
      averageCompleted: average(history.filter(row => row.status === 'completed').length, priorWeeks),
      weeks: priorWeeks
    },
    termination: {
      clients: terminated, averageSessions: average(sum('termination', 'visits'), terminated),
      start: periods.terminationStart, end: periods.asOf
    },
    utilization: {
      ...periods.fiscal, threshold: visitThreshold, clients: sum('utilization', 'clients'),
      overThreshold: utilizationAvailable ? sum('utilization', 'overThreshold') : null,
      atThreshold: utilizationAvailable ? sum('utilization', 'atThreshold') : null
    }
  };
}
