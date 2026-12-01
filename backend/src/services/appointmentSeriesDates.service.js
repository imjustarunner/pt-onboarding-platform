import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import config from '../config/config.js';
import pool from '../config/database.js';
import Appointment from '../models/Appointment.model.js';
import staffTools from './appointmentStaffTools.service.js';
import { appointmentRecurrence } from './appointmentRecurrence.service.js';
import { appointmentSeriesCancellations } from './appointmentSeriesCancellation.service.js';
import { withRecurringScheduleEdit } from './recurringScheduleCancellation.service.js';
import { canonicalBook, completeFacets, checkConflict } from './auricwellAgendaImport.service.js';
import { agendaOfficeReservation, bookAgendaOfficeReservation } from './auricwellAgendaOffice.service.js';
import { linkSchoolAppointment } from './schoolAppointmentTransition.service.js';
import { addDaysYmd, addMonthsYmd, stepDaysForRecurrence, RECURRING_FREQUENCIES } from '../utils/scheduleRecurrence.js';
import { agendaDate } from '../utils/auricwellAgendaPaste.js';
import { parseUtcDate } from '../utils/officeEventDateTime.util.js';
import { sameDayServiceWarnings } from './sameDayServiceWarning.service.js';
import { utcDateToZonedYmd, wallMysqlToUtcMysql } from '../utils/zonedWallTime.util.js';

const fail = (message, status = 409) => Object.assign(new Error(message), { status });
const hash = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const active = row => ['scheduled','confirmed','client_confirmed','in_progress','completed','ended'].includes(String(row.status).toLowerCase());
const upcoming = row => ['scheduled','confirmed','client_confirmed'].includes(String(row.status).toLowerCase());
const dateOf = (value, zone) => utcDateToZonedYmd(parseUtcDate(value), zone);
const wallTime = (value, zone) => new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(parseUtcDate(value));

export function createAppointmentSeriesDates(overrides = {}) {
  const d = { db: pool, access: staffTools.authorizeEdit, participants: id => Appointment.listParticipants(id),
    cancellations: appointmentSeriesCancellations, lock: withRecurringScheduleEdit, book: canonicalBook, complete: completeFacets, checkConflict,
    sameDay: (user,row)=>sameDayServiceWarnings({agencyId:row.agencyId,user,participants:[{clientId:row.clientId,role:'client'}],occurrences:[{startAt:`${row.startAt.replace(' ','T')}Z`}],timeZone:row.timeZone}),
    findOffice: agendaOfficeReservation, bookOffice: bookAgendaOfficeReservation, linkSchool: linkSchoolAppointment,
    sign: value => jwt.sign(value, config.jwt.secret, { audience: 'appointment-series-dates', expiresIn: '15m' }),
    verify: token => jwt.verify(token, config.jwt.secret, { audience: 'appointment-series-dates' }), now: () => new Date(), batchSize: 4, ...overrides };

  async function context(user, id) {
    const appointment = await d.access(user, Number(id));
    const clients = (await d.participants(id)).filter(row => row.clientId);
    if (clients.length !== 1) return { available: false, reason: 'Edit shared or group appointments individually.' };
    const clientId = Number(clients[0].clientId);
    const [all] = await d.db.execute(`SELECT a.*,t.service_code,p.recurrence_series_id,p.recurrence_frequency,
        e.session_context_json,plan.id AS booking_plan_id,plan.booked_frequency AS booking_plan_frequency,
        plan.session_context_json AS booking_plan_context,e.client_id,
        sl.school_organization_id,l.slot_id AS school_slot_id,
        (SELECT COUNT(*) FROM appointment_participants ap2 WHERE ap2.appointment_id=a.id AND ap2.client_id IS NOT NULL) AS client_count
      FROM appointments a JOIN appointment_participants ap ON ap.appointment_id=a.id AND ap.client_id=?
      LEFT JOIN tenant_services t ON t.id=a.tenant_service_id AND t.agency_id=a.agency_id
      LEFT JOIN provider_schedule_events p ON p.id=a.provider_schedule_event_id AND p.agency_id=a.agency_id AND p.provider_id=a.provider_user_id AND p.client_id=ap.client_id
      LEFT JOIN office_events e ON e.id=a.office_event_id AND e.client_id=ap.client_id AND COALESCE(e.booked_provider_id,e.assigned_provider_id)=a.provider_user_id
      LEFT JOIN office_booking_plans plan ON plan.id=e.booking_plan_id AND plan.standing_assignment_id=e.standing_assignment_id
      LEFT JOIN agency_service_locations sl ON sl.id=a.service_location_id AND sl.agency_id=a.agency_id
      LEFT JOIN school_schedule_appointment_links l ON l.appointment_id=a.id AND l.agency_id=a.agency_id AND l.client_id=ap.client_id
      WHERE a.agency_id=? AND a.provider_user_id=? ORDER BY a.start_at,a.id LIMIT 2001`, [clientId,appointment.agencyId,appointment.providerUserId]);
    if (all.length > 2000) throw fail('This client has too many visits to review safely in one series. Contact scheduling support.');
    const anchor = all.find(row => Number(row.id) === Number(id));
    const recurrence = appointmentRecurrence(anchor);
    if (!recurrence.recurrenceSeriesId) return { available: false, reason: 'This appointment is not part of a recurring client series.' };
    const rows = all.filter(row => appointmentRecurrence(row).recurrenceSeriesId === recurrence.recurrenceSeriesId);
    if (rows.some(row => Number(row.client_count) !== 1)) throw fail('The series contains shared appointments. Review them individually.');
    const frequency = recurrence.recurrenceFrequency || rows.map(row => appointmentRecurrence(row).recurrenceFrequency).find(value => RECURRING_FREQUENCIES.includes(value));
    if (!RECURRING_FREQUENCIES.includes(frequency)) return { available: false, reason: 'Save the agreed repeat frequency before changing the series end date.' };
    let setting;
    try {
      [[setting]] = await d.db.execute('SELECT * FROM appointment_series_end_dates WHERE agency_id=? AND provider_user_id=? AND series_key=?', [appointment.agencyId,appointment.providerUserId,recurrence.recurrenceSeriesId]);
    } catch (error) {
      if (error.code === 'ER_NO_SUCH_TABLE') throw fail('Apply migration 1897 before editing recurring appointment end dates.', 503);
      throw error;
    }
    let operation = null;
    if (setting?.cancellation_operation_id) {
      const [[job]] = await d.db.execute('SELECT id,status,completed_count,error_message FROM guardian_service_cancellations WHERE id=? AND agency_id=?', [setting.cancellation_operation_id,appointment.agencyId]);
      if (job) operation = { id: job.id, appointmentId: setting.cancellation_appointment_id, status: job.status, completed: Number(job.completed_count), error: job.error_message || '' };
    }
    const zone = appointment.sourceTimezone || 'America/Denver';
    const booked = rows.filter(active);
    const last = booked.at(-1);
    return { available: true, appointment, clientId, rows, booked, frequency, seriesKey: recurrence.recurrenceSeriesId, zone, setting, operation,
      untilDate: setting?.until_date ? String(setting.until_date instanceof Date ? setting.until_date.toISOString() : setting.until_date).slice(0,10) : last ? dateOf(last.start_at, zone) : '',
      lastBookedDate: last ? dateOf(last.start_at, zone) : '', revision: Number(setting?.revision || 0) };
  }

  function publicContext(c) {
    if (!c.available) return c;
    const now = d.now();
    const upcomingStarts = c.booked.map(row => parseUtcDate(row.start_at)).filter(start => start > now).map(start => start.toISOString());
    return { available: true, frequency: c.frequency, untilDate: c.untilDate, lastBookedDate: c.lastBookedDate,
      bookedCount: c.booked.length, futureCount: upcomingStarts.length, upcomingStarts, timeZone: c.zone, revision: c.revision, operation: c.operation };
  }
  const get = async (user,id) => publicContext(await context(user,id));
  const factsFor = untilDate => ({ eventType: 'canceled', cancellationScope: 'future', initiator: 'provider', reasons: ['other'],
    reasonOther: `Recurring schedule ends ${untilDate}.`, clientFacingReason: `Your recurring schedule now ends ${untilDate}. Appointments after that date are canceled.`,
    followUpAction: 'client_contact_support', notificationMode: 'send', officeReservationDisposition: 'keep', useSchoolSupportHour: false });
  const templateFingerprint=c=>{
    const row=c.booked.at(-1)||c.rows.at(-1);
    return hash([c.clientId,c.zone,dateOf(c.rows[0].start_at,c.zone),row?.tenant_service_id,row?.service_code,row?.service_location_id,
      row&&wallTime(row.start_at,c.zone),row&&wallTime(row.end_at,c.zone),row?.modality,row?.audio_only,row?.video_room_mode,c.frequency]);
  };

  function extensionRows(c, untilDate) {
    const template = c.booked.at(-1)||c.rows.at(-1);
    if (!template) throw fail('There is no saved session to use for this series.');
    const first = dateOf(c.rows[0].start_at,c.zone);
    const dates=[];
    for(let index=0;index<2000;index++) {
      const date=c.frequency==='MONTHLY'?addMonthsYmd(first,index):addDaysYmd(first,index*stepDaysForRecurrence(c.frequency));
      if(date>untilDate)break;
      dates.push(date);
    }
    const candidates = dates.filter(date => date > (c.lastBookedDate||c.untilDate) && date <= untilDate && date >= dateOf(d.now(),c.zone));
    if (candidates.length > 60) throw fail('Extend at most one year of sessions at a time.');
    const start = wallTime(template.start_at,c.zone), end = wallTime(template.end_at,c.zone);
    if (end <= start) throw fail('Extend sessions crossing midnight through the individual booking workflow.');
    return candidates.map((date,index) => ({ agencyId:c.appointment.agencyId,providerId:c.appointment.providerUserId,clientId:c.clientId,
      date,startAt:wallMysqlToUtcMysql(`${date} ${start}:00`,c.zone),endAt:wallMysqlToUtcMysql(`${date} ${end}:00`,c.zone),timeZone:c.zone,
      tenantServiceId:Number(template.tenant_service_id),serviceCode:template.service_code,serviceLocationId:Number(template.service_location_id),
      modality:template.modality,audioOnly:!!template.audio_only,videoRoomMode:template.video_room_mode,officeLocationId:Number(template.office_location_id)||null,
      schoolId:Number(template.school_organization_id)||null,schoolSlotId:Number(template.school_slot_id)||null,
      seriesKey:c.seriesKey,recurrence:c.frequency,recurrenceIndex:c.rows.length+index,
      source:`series_date:${hash([c.appointment.agencyId,c.appointment.providerUserId,c.seriesKey,c.revision,date]).slice(0,48)}` }));
  }

  async function preview(user,id,input) {
    const c = await context(user,id);
    if (!c.available) throw fail(c.reason);
    if (c.operation && c.operation.status !== 'completed') throw fail('Finish the existing series cancellation before changing its end date again.');
    const untilDate = agendaDate(input.untilDate);
    const today = dateOf(d.now(),c.zone);
    if (!untilDate || untilDate < today || untilDate > addDaysYmd(today,365)) throw fail('Choose an end date from today through one year from today.',400);
    const removed = c.booked.filter(row => dateOf(row.start_at,c.zone) > untilDate);
    if (removed.some(row => !upcoming(row) || parseUtcDate(row.start_at) <= d.now())) throw fail('A completed or started visit cannot be removed by changing the series end date.');
    const additions = untilDate > c.lastBookedDate ? extensionRows(c,untilDate) : [];
    let sameDayWarning=false;
    for(const row of additions) {
      await d.checkConflict(row,null);
      if((await d.sameDay(user,row)).length)sameDayWarning=true;
      if(row.seriesKey.startsWith('office-plan:')) {
        const reservation=row.officeLocationId?await d.findOffice({actor:user,row}):null;
        if(Number(reservation?.bookingPlanId)!==Number(row.seriesKey.slice('office-plan:'.length)))throw fail('The standing room booking does not cover all new dates. Extend that room reservation first, then review this client series again.');
      }
    }
    const facts = factsFor(untilDate);
    const cancellation = removed.length ? await d.cancellations.preview(user,Number(removed[0].id),facts) : null;
    if (cancellation && cancellation.seriesChange.count !== removed.length) throw fail('The linked series dates changed. Refresh before changing its end date.');
    const claims = { kind:'appointment-series-dates',actorId:Number(user.id),appointmentId:Number(id),agencyId:c.appointment.agencyId,
      providerId:c.appointment.providerUserId,seriesKey:c.seriesKey,revision:c.revision,untilDate,additions,sameDayWarning,templateFingerprint:templateFingerprint(c),
      fingerprint:hash([c.rows.map(row=>[row.id,row.status,row.start_at,row.end_at,row.provider_schedule_event_id,row.office_event_id]),c.revision]),
      removedIds:removed.map(row=>Number(row.id)),cancellationReviewToken:cancellation?.seriesChange.reviewToken||null,
      requestId:crypto.randomUUID() };
    return { ...publicContext(c), untilDate, removedCount:removed.length, addedCount:additions.length,
      datesToRemove:removed.map(row=>dateOf(row.start_at,c.zone)),datesToAdd:additions.map(row=>row.date),
      cancellationNotes:cancellation?.seriesChange.appointments||[],cancellationSummaryNote:cancellation?.seriesChange.summaryNote||null,reviewToken:d.sign(claims),sameDayWarning,
      roomNotice: additions.some(row=>row.officeLocationId) ? 'New office visits use an available existing room reservation when one covers the visit. Review any dates saved without a room.' : '' };
  }

  async function saveSetting(c,claims,user,operation=null,executor=null) {
    const db=executor||await d.db.getConnection();
    try {
    if(!executor)await db.beginTransaction();
    const [[current]]=await db.execute('SELECT revision FROM appointment_series_end_dates WHERE agency_id=? AND provider_user_id=? AND series_key=? FOR UPDATE',[c.appointment.agencyId,c.appointment.providerUserId,c.seriesKey]);
    if(Number(current?.revision||0)!==claims.revision)throw fail('The series changed. Review its end date again.');
    await db.execute(`INSERT INTO appointment_series_end_dates
      (agency_id,provider_user_id,series_key,until_date,revision,cancellation_operation_id,cancellation_appointment_id,updated_by_user_id)
      VALUES (?,?,?,?,1,?,?,?) ON DUPLICATE KEY UPDATE until_date=VALUES(until_date),revision=revision+1,
      cancellation_operation_id=VALUES(cancellation_operation_id),cancellation_appointment_id=VALUES(cancellation_appointment_id),updated_by_user_id=VALUES(updated_by_user_id)`,
    [c.appointment.agencyId,c.appointment.providerUserId,c.seriesKey,claims.untilDate,operation?.id||null,operation?.appointmentId||null,user.id]);
    if(!executor)await db.commit();
    }catch(error){if(!executor)await db.rollback();throw error;}finally{if(!executor)db.release();}
  }

  async function commit(user,id,input) {
    if (input.confirm !== true || input.signatureConfirmed !== true) throw fail('Review the dates and cancellation notes and confirm the change.',400);
    let claims;
    try { claims=d.verify(input.reviewToken); } catch { throw fail('This series review expired. Review the dates again.'); }
    if (claims.kind!=='appointment-series-dates'||claims.actorId!==Number(user.id)||claims.appointmentId!==Number(id)) throw fail('This review belongs to another appointment or staff member.',403);
    const c=await context(user,id);
    if (!c.available || c.seriesKey!==claims.seriesKey || Number(c.appointment.agencyId)!==claims.agencyId || Number(c.appointment.providerUserId)!==claims.providerId) throw fail('The series changed. Review its dates again.');
    if(c.operation?.id===claims.requestId && c.untilDate===claims.untilDate)return {complete:c.operation.status==='completed',queued:c.operation.status!=='completed',operation:c.operation,untilDate:c.untilDate};
    if(c.revision!==claims.revision)throw fail('The series changed. Review its dates again.');
    if(claims.sameDayWarning && input.acknowledgeSameDayServices!==true)throw fail('Review and acknowledge the same-day service warning before adding sessions.',400);
    if (claims.removedIds.length) {
      if (claims.fingerprint!==hash([c.rows.map(row=>[row.id,row.status,row.start_at,row.end_at,row.provider_schedule_event_id,row.office_event_id]),c.revision])) throw fail('The series changed. Review its dates again.');
      const operation=await d.cancellations.submit(user,claims.removedIds[0],{...factsFor(claims.untilDate),signatureConfirmed:true,cancellationReviewToken:claims.cancellationReviewToken,cancellationRequestId:claims.requestId},
        {onQueued:db=>saveSetting(c,claims,user,{id:claims.requestId,appointmentId:claims.removedIds[0]},db)});
      return {complete:false,queued:true,operation:{...operation,appointmentId:claims.removedIds[0]},untilDate:claims.untilDate};
    }
    return d.lock(async()=>{
      const fresh=await context(user,id);
      if (!fresh.available || fresh.revision!==claims.revision || fresh.seriesKey!==claims.seriesKey || Number(fresh.appointment.agencyId)!==claims.agencyId || Number(fresh.appointment.providerUserId)!==claims.providerId) throw fail('The series changed. Review its dates again.');
      if(templateFingerprint(fresh)!==claims.templateFingerprint)throw fail('The service, location, or session time changed. Review the series again.');
      if(fresh.booked.some(row=>dateOf(row.start_at,fresh.zone)>claims.untilDate))throw fail('Later sessions were added while you reviewed this change. Review the dates again.');
      const completed=new Set(claims.completedSources||[]),appointments=[];
      let processed=0;
      for (const row of claims.additions) {
        if (completed.has(row.source)) continue;
        if (processed>=d.batchSize) return {complete:false,hasMore:true,completedCount:completed.size,totalCount:claims.additions.length,
          continuationToken:d.sign({...claims,completedSources:[...completed]})};
        const anchor=await d.access(user,Number(id));
        if(Number(anchor.agencyId)!==claims.agencyId||Number(anchor.providerUserId)!==claims.providerId)throw fail('The assigned practice or provider changed. Review this series again.');
        const [existing]=await d.db.execute(`SELECT a.id FROM appointments a
          WHERE a.agency_id=? AND a.provider_user_id=? AND a.status IN ('scheduled','confirmed','client_confirmed')
          AND (a.source=? OR (a.source LIKE 'reserved_office_session:%' AND a.start_at=? AND a.end_at=?
            AND a.tenant_service_id=? AND a.service_location_id=? AND a.created_by_user_id=?
            AND EXISTS(SELECT 1 FROM appointment_participants p WHERE p.appointment_id=a.id AND p.client_id=?)))`,
        [row.agencyId,row.providerId,row.source,row.startAt,row.endAt,row.tenantServiceId,row.serviceLocationId,user.id,row.clientId]);
        if(existing.length>1)throw fail('Multiple saved appointments match this extension date. Review their identity before continuing.');
        let appointment;
        if (existing.length) {
          appointment={...(await d.access(user,Number(existing[0].id)))};
          if(+parseUtcDate(appointment.startAt)!==+parseUtcDate(row.startAt)||+parseUtcDate(appointment.endAt)!==+parseUtcDate(row.endAt)
            ||Number(appointment.tenantServiceId)!==row.tenantServiceId||Number(appointment.serviceLocationId)!==row.serviceLocationId
            ||(await d.participants(appointment.id)).filter(p=>p.clientId).some(p=>Number(p.clientId)!==row.clientId))throw fail('A saved extension appointment changed. Review it before retrying.');
        }
        else {
          const reservation=row.officeLocationId?await d.findOffice({actor:user,row,materialize:true}):null;
          if(row.seriesKey.startsWith('office-plan:')&&Number(reservation?.bookingPlanId)!==Number(row.seriesKey.slice('office-plan:'.length)))throw fail('The standing room reservation changed. Review the dates again.');
          appointment=reservation?await d.bookOffice({actor:user,row,reservation}):await d.book({actor:user,row,acknowledgeSameDayServices:input.acknowledgeSameDayServices===true});
        }
        appointment=await d.complete({actor:user,row,appointment});
        if(appointment.officeEventId) {
          await d.db.execute(`UPDATE office_events e JOIN appointments a ON a.office_event_id=e.id
            SET e.session_context_json=JSON_SET(COALESCE(e.session_context_json,JSON_OBJECT()),'$.appointmentClientSeriesKey',?,'$.reservedSessionBookingFrequency',?,'$.appointmentSeriesExtensionSource',?)
            WHERE a.id=? AND a.agency_id=? AND a.provider_user_id=? AND e.client_id=?`,
          [row.seriesKey,row.recurrence,row.source,appointment.id,row.agencyId,row.providerId,row.clientId]);
        }
        if (row.schoolSlotId) await d.linkSchool({agencyId:row.agencyId,schoolId:row.schoolId,slotId:row.schoolSlotId,appointmentId:appointment.id,actorUserId:user.id,seriesKey:row.seriesKey});
        completed.add(row.source);appointments.push(appointment.id);processed++;
      }
      await saveSetting(fresh,claims,user);
      return {complete:true,untilDate:claims.untilDate,appointmentIds:appointments,addedCount:completed.size};
    });
  }
  return {get,preview,commit};
}
export const appointmentSeriesDates=createAppointmentSeriesDates();
