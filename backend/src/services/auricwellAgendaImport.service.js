import { createHash, createHmac } from 'node:crypto';
import jwt from 'jsonwebtoken';
import pool from '../config/database.js';
import config from '../config/config.js';
import User from '../models/User.model.js';
import Agency from '../models/Agency.model.js';
import AgencyServiceLocation from '../models/AgencyServiceLocation.model.js';
import Appointment from '../models/Appointment.model.js';
import { assertAppointmentWindowAvailable } from './appointmentConflict.service.js';
import { sameDayServiceWarnings } from './sameDayServiceWarning.service.js';
import { requireClientSessionBooking } from './clientSessionBookingRollout.service.js';
import { withClientSchedulingLock } from './clientSchedulingGuard.service.js';
import { agendaOfficeReservation, bookAgendaOfficeReservation } from './auricwellAgendaOffice.service.js';
import { expandAppointmentRecurrence } from '../utils/appointmentRecurrence.js';
import { agendaClock, agendaDate, addAgendaDays, agendaLocationKind, inferAgendaRecurrence, matchAgendaClients, parseAuricwellAgendaPaste, suggestAgendaLocation, validateAgendaWeek } from '../utils/auricwellAgendaPaste.js';
import { isValidTimeZone, wallMysqlToUtcMysql, utcMysqlToZonedWallMysql } from '../utils/zonedWallTime.util.js';
import { clientProviderCaseloadSql } from '../utils/clientProviderCaseloadSql.js';
import { canUseTransitionScheduleImport, transitionSchedulingAdministrator, withTransitionSchedulingContext } from './transitionSchedulingContext.service.js';

const fail = (status, message, code = 'AGENDA_IMPORT_REVIEW') => Object.assign(new Error(message), { status, code });
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const sqlTime = value => value instanceof Date ? value.toISOString().slice(0, 19).replace('T', ' ') : String(value || '').replace('T', ' ').replace(/Z$/, '').slice(0, 19);
const validId = value => Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : null;
const recurrences = new Set(['ONCE', 'WEEKLY', 'BIWEEKLY', 'EVERY_4_WEEKS']);
const plannerRecurrences = new Set([...recurrences, 'EVERY_3_WEEKS', 'MONTHLY']);
const sourceFor = row => `aw_agenda:${digest([row.agencyId, row.providerId, row.clientId, row.startAt, row.endAt, row.tenantServiceId, row.serviceLocationId, row.modality]).slice(0, 50)}`;
const contextSnapshot = context => digest([context.provider, context.clients, context.services, context.locations, context.schoolSlots, context.schoolAssignments]);
function calendarIdentity(appointment, row) {
  const signature = createHmac('sha256', config.jwt.secret).update(JSON.stringify(['aw-agenda-calendar-v1', Number(appointment.id), row.source, row.agencyId, row.providerId, row.clientId, row.startAt, row.endAt])).digest('hex').slice(0, 32);
  return `AW_AGENDA:${Number(appointment.id)}:${signature}`.toUpperCase();
}
const seriesFor = row => {
  const hex = digest([row.agencyId, row.providerId, row.clientId, row.date, row.startTime, row.tenantServiceId, row.serviceLocationId, row.recurrence]);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
};

function clientSchoolIds(context, client) {
  const explicit = (context.schoolAssignments || []).filter(link => Number(link.client_id) === Number(client?.id)).map(link => Number(link.organization_id));
  // Legacy primary-school assignments are still real affiliations. Include them
  // only when the selected practice has that school's service location.
  const primary = Number(client?.organization_id);
  if (primary && context.locations.some(location => Number(location.school_organization_id) === primary)) explicit.push(primary);
  return [...new Set(explicit)];
}

export async function authorizeAgendaProvider({ actor, agencyId, providerId, planner = false }) {
  const administrator = transitionSchedulingAdministrator(actor);
  const transitionStaff = !planner && await canUseTransitionScheduleImport(actor,agencyId);
  if (!administrator && !planner && !transitionStaff) throw fail(403, 'Transition scheduling access is required for an agenda import.');
  if (!administrator && planner && Number(actor?.id) !== providerId) throw fail(403, 'You can only plan your own schedule.');
  if (!validId(agencyId) || !validId(providerId)) throw fail(400, 'Select a practice and provider.');
  if (!['super_admin','superadmin'].includes(String(actor.role).toLowerCase()) && !(await User.getAgencies(actor.id)).some(agency => Number(agency.id) === agencyId && ![false, 0, '0'].includes(agency.is_active))) throw fail(403, planner ? 'You do not have access to this practice.' : 'You do not administer this practice.');
  const [providers] = await pool.execute(`SELECT u.id,u.first_name,u.last_name,u.role,u.status,u.is_active,u.is_archived,ua.agency_role
    FROM users u JOIN user_agencies ua ON ua.user_id=u.id AND ua.agency_id=? AND COALESCE(ua.is_active,1)=1
    WHERE u.id=? LIMIT 1`, [agencyId, providerId]);
  const provider = providers[0];
  if (!provider || !Number(provider.is_active) || Number(provider.is_archived) || ['terminated', 'inactive'].includes(provider.status)) throw fail(403, 'Select an active provider assigned to this practice.');
  // The shared rollout gate also checks active tenant membership, the assigned
  // care role/provider access, and Sees clients. It supports staff with dual roles.
  await requireClientSessionBooking(agencyId, providerId, undefined, { actorUserId: actor.id, ...((planner || String(provider.agency_role || provider.role).trim().toLowerCase() === 'tutor') ? { businessType: 'any' } : {}) });
  return provider;
}

async function loadContext({ actor, agencyId, providerId, planner }) {
  const provider = await authorizeAgendaProvider({ actor, agencyId, providerId, planner });
  const assignment = clientProviderCaseloadSql({ agencyId, providerId });
  const [clients] = await pool.execute(`SELECT DISTINCT c.id,c.full_name,c.initials,c.grade,c.client_type,c.status,c.client_status_id,c.organization_id,c.provider_id,c.updated_at,
    c.service_day,CASE WHEN c.agency_id=? THEN c.default_service_location_id ELSE caa.default_service_location_id END AS default_service_location_id,
    CASE WHEN c.agency_id=? THEN c.default_office_location_id ELSE caa.default_office_location_id END AS default_office_location_id
    FROM clients c LEFT JOIN client_agency_assignments caa ON caa.client_id=c.id AND caa.agency_id=? AND caa.is_active=1
    WHERE ${assignment.sql}
      AND c.compliance_archived_at IS NULL AND UPPER(COALESCE(c.status,''))<>'ARCHIVED'
    ORDER BY c.full_name,c.id LIMIT 501`, [agencyId, agencyId, agencyId, ...assignment.params]);
  if (clients.length > 500) throw fail(409, 'This provider has more than 500 clients. Review and narrow the active caseload before importing the agenda.');
  const { resolveBookingOptions } = await import('./appointment.service.js');
  const booking = await resolveBookingOptions({ agencyId, providerId, sessionOnly: !!planner });
  const services = booking.services.filter(service => service.isActive && service.isStaffBookable && service.allowsIndividual && service.serviceCode
    && !['90785', '90833', '90836', '90838', '90840', '99051'].includes(String(service.serviceCode).toUpperCase()));
  const locations = (await AgencyServiceLocation.listByAgency(agencyId))
    .filter(location => !planner || Number(actor.id) !== providerId || ![false, 0, '0'].includes(location.is_provider_visible));
  const clientIds = clients.map(client => Number(client.id));
  const schoolIds = [...new Set(locations.map(location => Number(location.school_organization_id)).filter(Boolean))];
  let schoolSlots = [], schoolAssignments = [], schoolDays = [];
  if (schoolIds.length && clientIds.length) {
    const clientParams = clientIds.map(() => '?').join(',');
    const schoolParams = schoolIds.map(() => '?').join(',');
    [[schoolSlots], [schoolAssignments], [schoolDays]] = await Promise.all([
      pool.execute(`SELECT id,school_organization_id,client_id,weekday,start_time,end_time
        FROM soft_schedule_slots WHERE provider_user_id=? AND (client_id IN (${clientParams}) OR client_id IS NULL)
          AND school_organization_id IN (${schoolParams}) ORDER BY school_organization_id,weekday,slot_index,id`,
      [providerId, ...clientIds, ...schoolIds]),
      pool.execute(`SELECT client_id,organization_id FROM client_organization_assignments WHERE is_active=1
        AND client_id IN (${clientParams}) AND organization_id IN (${schoolParams}) ORDER BY client_id,organization_id`,
      [...clientIds, ...schoolIds]),
      planner ? pool.execute(`SELECT client_id,organization_id,service_day FROM client_provider_assignments
        WHERE provider_user_id=? AND is_active=1 AND service_day IS NOT NULL
          AND client_id IN (${clientParams}) AND organization_id IN (${schoolParams})`, [providerId, ...clientIds, ...schoolIds]) : [[]]
    ]);
  }
  const agency = await Agency.findById(agencyId);
  return { agencyId, providerId, provider, clients, services, locations, schoolSlots, schoolAssignments, schoolDays, timeZone: agency?.timezone || 'America/Denver' };
}

export async function findExisting(row) {
  const [found] = await pool.execute(`SELECT DISTINCT a.* FROM appointments a WHERE a.agency_id=? AND a.provider_user_id=?
    AND a.status NOT IN ('canceled_by_provider','canceled_by_client','canceled_by_guardian','canceled_by_organization','late_canceled','rescheduled','voided')
    AND (a.source=? OR (a.start_at=? AND a.end_at=? AND EXISTS (SELECT 1 FROM appointment_participants p WHERE p.appointment_id=a.id AND p.client_id=?)))
    ORDER BY a.id LIMIT 3`, [row.agencyId, row.providerId, row.source, row.startAt, row.endAt, row.clientId]);
  if (!found.length) return null;
  let appointment;
  for(const record of found) {
    const candidate=Appointment.mapRow(record);
    const participants=await Appointment.listParticipants(candidate.id);
    if (candidate.productOrigin !== 'full_suite' || !['scheduled', 'confirmed', 'client_confirmed', 'reschedule_requested', 'cancellation_requested'].includes(candidate.status) || sqlTime(candidate.startAt) !== row.startAt || sqlTime(candidate.endAt) !== row.endAt
    || candidate.tenantServiceId !== row.tenantServiceId || candidate.serviceLocationId !== row.serviceLocationId
    || (candidate.serviceCode && String(candidate.serviceCode).toUpperCase()!==String(row.serviceCode).toUpperCase())
    || candidate.modality !== row.modality || participants.filter(item => ['client', 'student'].includes(item.role)).length !== 1
    || !participants.some(item => Number(item.clientId) === row.clientId)) {
      continue;
    }
    appointment=candidate;break;
  }
  if(!appointment) throw fail(409, `An appointment already occupies this client’s imported time but has different details or an incomplete setup. Review appointment #${found[0].id} before retrying.`, 'AGENDA_EXISTING_CHANGED');
  if (appointment.source === row.source && !appointment.providerScheduleEventId && !appointment.officeEventId) {
    appointment.agendaRecoverableEventId = (await findOwnedCalendarEvent(row, appointment))?.id || null;
  }
  return appointment;
}

async function findOwnedCalendarEvent(row, appointment) {
  const [events] = await pool.execute(`SELECT pse.id,pse.agency_id,pse.provider_id,pse.client_id,pse.start_at,pse.end_at,pse.status,pse.kind,a.id AS linked_appointment_id
    FROM provider_schedule_events pse LEFT JOIN appointments a ON a.provider_schedule_event_id=pse.id
    WHERE pse.reason_code=? AND pse.agency_id=? AND pse.provider_id=? LIMIT 3`, [calendarIdentity(appointment, row), row.agencyId, row.providerId]);
  if (!events.length) return null;
  const event = events[0];
  if (events.length !== 1 || Number(event.client_id) !== row.clientId || sqlTime(event.start_at) !== row.startAt || sqlTime(event.end_at) !== row.endAt
    || event.kind !== 'PERSONAL_EVENT' || event.status !== 'ACTIVE' || (event.linked_appointment_id && Number(event.linked_appointment_id) !== Number(appointment.id))) {
    throw fail(409, `Calendar recovery for appointment #${appointment.id} needs review. Its saved event identity or details changed.`, 'AGENDA_CALENDAR_RECOVERY_REVIEW');
  }
  return { id: Number(event.id) };
}

export async function checkConflict(row, existing) {
  await assertAppointmentWindowAvailable(pool, { agencyId: row.agencyId, providerUserId: row.providerId, status: 'scheduled', startAt: row.startAt, endAt: row.endAt,
    sourceTimezone: row.timeZone, providerScheduleEventId: existing?.providerScheduleEventId || existing?.agendaRecoverableEventId || null, officeEventId: existing?.officeEventId || null }, existing?.id || null);
  const [clientBookings] = await pool.execute(`SELECT a.id FROM appointments a JOIN appointment_participants p ON p.appointment_id=a.id
    WHERE p.client_id=? AND a.start_at<? AND a.end_at>? AND a.id<>?
      AND a.status NOT IN ('draft','canceled_by_provider','canceled_by_client','canceled_by_guardian','canceled_by_organization','late_canceled','rescheduled','voided') LIMIT 1`,
  [row.clientId, row.endAt, row.startAt, existing?.id || 0]);
  if (clientBookings.length) throw fail(409, 'This client already has an overlapping appointment.');
}

export async function canonicalBook({ actor, row, acknowledgeSameDayServices }) {
  const { createAppointmentHandler } = await import('../controllers/appointment.controller.js');
  let status = 200, body;
  const response = { status(value) { status = value; return this; }, json(value) { body = value; return this; } };
  await createAppointmentHandler({ user: actor, params: {}, appointmentCalendarSeries: row.seriesKey ? {seriesId:row.seriesKey,frequency:row.recurrence,index:row.recurrenceIndex || 0} : null, appointmentCalendarIdentity: appointment => calendarIdentity(appointment, row), body: {
    agencyId: row.agencyId, providerUserId: row.providerId, tenantServiceId: row.tenantServiceId,
    serviceCode: row.serviceCode, startAt: `${row.startAt.replace(' ', 'T')}Z`, endAt: `${row.endAt.replace(' ', 'T')}Z`,
    timeZone: row.timeZone, modality: row.modality, serviceLocationId: row.serviceLocationId,
    ...(row.audioOnly !== undefined ? {audioOnly:row.audioOnly} : {}),
    ...(row.videoRoomMode ? {videoRoomMode:row.videoRoomMode} : {}),
    ...(row.officeLocationId ? { officeLocationId: row.officeLocationId } : {}),
    participants: [{ clientId: row.clientId, role: 'client' }], recurrence: 'ONCE', occurrenceCount: 1,
    source: row.source, title: 'Session', createProviderScheduleEvent: true, acknowledgeSameDayServices
  } }, response, error => { throw error; });
  if (status >= 400 || !body?.appointment?.id) throw Object.assign(fail(status >= 400 ? status : 500, body?.error?.message || 'The appointment could not be completed.', body?.error?.code), { createdAppointmentIds: body?.createdAppointmentIds || [] });
  return body.googleCalendarWarning ? {...body.appointment,schedulingWarnings:[body.googleCalendarWarning]} : body.appointment;
}

export async function completeFacets({ actor, row, appointment }) {
  const { ensureAppointmentClinicalLink } = await import('./appointmentClinicalLink.service.js');
  const requiredClientId = ['clinical', 'school'].includes(row.clientType) ? row.clientId : null;
  const sessions = await ensureAppointmentClinicalLink(appointment.id, actor.id, { requiredClientId });
  appointment.clinicalSessionId = sessions.find(session => Number(session?.client_id) === row.clientId)?.id || null;
  // Only repair calendar linkage for this importer’s durable source. Existing appointments keep their own series.
  if (appointment.source === row.source && !appointment.providerScheduleEventId && !appointment.officeEventId) {
    const { default: ProviderScheduleEvent } = await import('../models/ProviderScheduleEvent.model.js');
    const { linkProviderScheduleEvent } = await import('./appointment.service.js');
    const recovered = await findOwnedCalendarEvent(row, appointment);
    const saved = recovered || await ProviderScheduleEvent.create({ agencyId: row.agencyId, providerId: row.providerId, clientId: row.clientId,
      eventTimezone: row.timeZone, kind: 'PERSONAL_EVENT', title: 'Session', description: null, isPrivate: false, allDay: false,
      reasonCode: calendarIdentity(appointment, row), startAt: row.startAt, endAt: row.endAt, createdByUserId: actor.id });
    await linkProviderScheduleEvent(appointment.id, saved.id);
    appointment.providerScheduleEventId = Number(saved.id);
  }
  if (appointment.source === row.source && appointment.providerScheduleEventId && row.seriesKey) {
    await pool.execute(`UPDATE provider_schedule_events SET recurrence_series_id=?,recurrence_frequency=?,recurrence_policy='future_only',recurrence_index=? WHERE id=? AND provider_id=? AND agency_id=?`,
      [row.seriesKey, row.recurrence, row.recurrenceIndex, appointment.providerScheduleEventId, row.providerId, row.agencyId]);
  }
  if (!appointment.officeEventId && !appointment.roomId && row.officeLocationId) {
    const linked=await (await import('./automaticOfficeReservation.service.js')).automaticOfficeReservations.assign(appointment.id,actor.id,{agencyId:row.agencyId,providerId:row.providerId});
    if(linked.linked){appointment.roomId=linked.roomId;appointment.officeLocationId=linked.officeLocationId;}
  }
  return appointment;
}

async function importLock({ agencyId, providerId }, work) {
  const connection = await pool.getConnection(), key = `aw-agenda-import:${agencyId}:${providerId}`;
  let acquired = false;
  try {
    const [[row]] = await connection.execute('SELECT GET_LOCK(?,8) AS acquired', [key]);
    acquired = Number(row?.acquired) === 1;
    if (!acquired) throw fail(409, 'Another agenda import for this provider is running. Wait for its result before retrying.');
    return await work();
  } finally {
    if (acquired) await connection.execute('SELECT RELEASE_LOCK(?)', [key]).catch(() => {});
    connection.release();
  }
}

function strictInstant(date, time, timeZone) {
  const wall = `${date} ${time}:00`, instant = wallMysqlToUtcMysql(wall, timeZone);
  if (!instant || utcMysqlToZonedWallMysql(instant, timeZone) !== wall) throw fail(400, 'This local time does not exist because of a daylight-saving change. Choose a valid time.');
  // Refuse repeated fall-back wall times instead of silently selecting one offset.
  const epoch = Date.parse(`${instant.replace(' ', 'T')}Z`);
  for (const offset of [-7200000, -3600000, -1800000, 1800000, 3600000, 7200000]) {
    if (utcMysqlToZonedWallMysql(new Date(epoch + offset), timeZone) === wall) throw fail(400, 'This time repeats during a daylight-saving change. Book that occurrence individually with an explicit offset.');
  }
  return instant;
}

export function createAuricwellAgendaImporter(overrides = {}) {
  const deps = {
    loadContext, findExisting, checkConflict, book: input=>withTransitionSchedulingContext(input,()=>canonicalBook(input)), completeFacets, lock: importLock,
    findOffice: agendaOfficeReservation, bookOffice: input=>withTransitionSchedulingContext(input,()=>bookAgendaOfficeReservation(input)),
    clientLock: (row, work) => withClientSchedulingLock([row.clientId], work),
    sameDay: async ({ actor, row, existing }) => sameDayServiceWarnings({ agencyId: row.agencyId, user: actor, participants: [{ clientId: row.clientId, role: 'client' }], occurrences: [{ startAt: `${row.startAt.replace(' ', 'T')}Z` }], timeZone: row.timeZone, excludeAppointmentId: existing?.id || 0 }),
    checkSchool: async input => (await import('./schoolAppointmentTransition.service.js')).schoolAgendaLinkContext(input),
    linkSchool: async input => (await import('./schoolAppointmentTransition.service.js')).linkSchoolAppointment(input),
    sign: claims => jwt.sign(claims, config.jwt.secret, { expiresIn: '15m', audience: 'auricwell-agenda-import' }),
    verify: token => jwt.verify(token, config.jwt.secret, { audience: 'auricwell-agenda-import' }),
    now: () => Date.now(), batchSize: 4, batchBudgetMs: 15000, ...overrides
  };

  async function options({ actor, agencyId, providerId, planner = false }) {
    const context = await deps.loadContext({ actor, agencyId: Number(agencyId), providerId: Number(providerId), planner });
    return { agencyId: context.agencyId, providerId: context.providerId, timeZone: context.timeZone,
      clients: context.clients.filter(client => !planner || !/archived|terminated|inactive/i.test(String(client.status || ''))).map(client => ({
        id: Number(client.id), label: client.full_name || client.initials || `Client #${client.id}`,grade:client.grade??null,
        schoolLabels:clientSchoolIds(context,client).map(id=>context.locations.find(location=>Number(location.school_organization_id)===id)?.name).filter(Boolean),
        schoolIds: clientSchoolIds(context, client),
        ...(planner ? {
          defaultLocationId: validId(client.default_service_location_id),
          defaultOfficeId: validId(client.default_office_location_id),
          schools: clientSchoolIds(context, client).map(schoolId => {
            const days = (context.schoolDays || []).filter(day => Number(day.client_id) === Number(client.id) && Number(day.organization_id) === schoolId).map(day => day.service_day);
            if (Number(client.provider_id) === context.providerId && Number(client.organization_id) === schoolId && client.service_day) days.push(client.service_day);
            return { id: schoolId, name: context.locations.find(location => Number(location.school_organization_id) === schoolId)?.name || `School #${schoolId}`, days: [...new Set(days)] };
          })
        } : {})
      })),
      services: context.services.map(service => ({ id: service.id, name: service.name, serviceCode: service.serviceCode, modality: service.modality, ...(planner ? { defaultDurationMinutes: service.defaultDurationMinutes } : {}) })),
      locations: context.locations.map(location => ({ id: Number(location.id), name: location.name, placeOfService: location.place_of_service, schoolId: Number(location.school_organization_id) || null, officeId: validId(location.physical_office_location_id), billing_office_name: location.billing_office_name, street_address: location.street_address, city: location.city,
        ...(planner ? { billingOfficeId: validId(location.billing_office_location_id), state: location.state, postalCode: location.postal_code,
          defaultModifiers: location.default_modifiers, requiresCredentialing: !!Number(location.requires_credentialing), locationKind: location.location_kind } : {}) })),
      schoolSlots: (context.schoolSlots || []).map(slot => ({ id: Number(slot.id), schoolId: Number(slot.school_organization_id), clientId: Number(slot.client_id), weekday: slot.weekday,
        label: `${slot.weekday} ${String(slot.start_time || '').slice(0, 5)}–${String(slot.end_time || '').slice(0, 5)} · slot #${slot.id}` })) };
  }

  async function prepare({ actor, input, issueToken = true, planner = false, review = null }) {
    const agencyId = Number(input.agencyId), providerId = Number(input.providerId);
    const context = await deps.loadContext({ actor, agencyId, providerId, planner });
    const weekStart = validateAgendaWeek(input.weekStart), timeZone = String(input.timeZone || '');
    if (!isValidTimeZone(timeZone)) throw fail(400, 'Choose the agenda’s IANA time zone explicitly.');
    const mode = planner ? 'as_sent' : input.scheduleMode || 'legacy';
    const plannedDate = planner ? agendaDate(input.date) : null;
    if (planner && (!plannedDate || !Array.isArray(input.rows))) throw fail(400, 'Choose a date and add appointments to the day planner.');
    if (!['legacy', 'as_sent', 'recurring'].includes(mode)) throw fail(400, 'Choose how to schedule the pasted agenda.');
    const untilDate = mode === 'recurring' ? agendaDate(input.untilDate) : null;
    if (mode === 'recurring' && (!untilDate || untilDate < weekStart || untilDate > addAgendaDays(weekStart, 364))) {
      throw fail(400, 'Choose a last appointment date within one year of the first week.');
    }
    const resolveClient = row => {
      const candidates = matchAgendaClients(context.clients, row.clientInput);
      return { clientId: validId(row.clientId) || (candidates.length === 1 ? Number(candidates[0].id) : null), candidates };
    };
    let supplied = input.rows || parseAuricwellAgendaPaste(input.text, weekStart, { multipleWeeks: mode !== 'legacy' });
    if (!Array.isArray(supplied) || !supplied.length || supplied.length > 200) throw fail(400, 'Review between 1 and 200 appointment rows at a time.');
    if (mode === 'recurring') {
      // A newly chosen chart must receive the same cadence analysis as the paste.
      // Older API callers with an explicit frequency retain their manual choice.
      supplied = inferAgendaRecurrence(supplied.map(row => ({ ...row, clientId: resolveClient(row).clientId,
        recurrenceSource: row.recurrenceSource || (input.rows && row.recurrence ? 'manual' : 'default') })));
    }
    const defaults = input.defaults || {}, rows = [], occurrences = [], seen = new Map();
    for (const [index, suppliedRow] of supplied.entries()) {
      if (suppliedRow.include === false) continue;
      const row = {
        rowId: String(suppliedRow.rowId || `row-${index + 1}`).slice(0, 50), sourceLine: String(suppliedRow.sourceLine || '').slice(0, 500), clientInput: String(suppliedRow.clientInput || '').slice(0, 150),
        sourceCanceled: suppliedRow.sourceCanceled === true || /\(cancel(?:ed|led)\)/i.test(String(suppliedRow.sourceLine || '')),
        serviceCodeInput: String(suppliedRow.serviceCodeInput || '').slice(0, 12), locationInput: String(suppliedRow.locationInput || '').slice(0, 200),
        pastedDates: Array.isArray(suppliedRow.pastedDates) ? suppliedRow.pastedDates.filter(agendaDate).slice(0, 52) : [],
        clientId: validId(suppliedRow.clientId), date: suppliedRow.date || '', startTime: agendaClock(suppliedRow.startTime) || '', endTime: agendaClock(suppliedRow.endTime) || '',
        durationMinutes: Number(suppliedRow.durationMinutes || defaults.durationMinutes) || null,
        tenantServiceId: validId(suppliedRow.tenantServiceId || defaults.tenantServiceId), serviceLocationId: validId(suppliedRow.serviceLocationId || defaults.serviceLocationId),
        modality: '', recurrence: mode === 'as_sent' && !planner ? 'ONCE' : String(suppliedRow.recurrence || (mode === 'recurring' ? 'ONCE' : defaults.recurrence) || '').toUpperCase(),
        recurrenceSource: suppliedRow.recurrenceSource || 'default',
        ...(planner ? { attendance: 'CLIENT_ONLY', untilDate: agendaDate(suppliedRow.untilDate) || addAgendaDays(plannedDate, 29) } : {}),
        serviceOverride: !!input.rows && suppliedRow.serviceOverride === true,
        locationOverride: !planner && !!input.rows && suppliedRow.locationOverride === true && !!validId(suppliedRow.serviceLocationId),
        occurrenceCount: Number(suppliedRow.occurrenceCount || defaults.occurrenceCount) || 1, schoolSlotId: validId(suppliedRow.schoolSlotId), errors: [], warnings: []
      };
      rows.push(row);
      const { clientId, candidates } = resolveClient(suppliedRow);
      row.clientId = clientId;
      row.clientCandidateIds = candidates.map(client => Number(client.id));
      const client = context.clients.find(client => Number(client.id) === clientId);
      const schoolIds = clientSchoolIds(context, client);
      const locationKind = agendaLocationKind(row.locationInput);
      const schoolWeekday = agendaDate(row.date) ? new Date(`${row.date}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' }) : '';
      const matchingSchoolIds = [...new Set((context.schoolSlots || []).filter(slot => Number(slot.client_id) === clientId
        && slot.weekday === schoolWeekday && schoolIds.includes(Number(slot.school_organization_id))).map(slot => Number(slot.school_organization_id)))];
      const suggestedLocation = row.locationInput ? suggestAgendaLocation(row, context.locations, matchingSchoolIds.length ? matchingSchoolIds : schoolIds, { preferredLocationId: client?.default_service_location_id || defaults.serviceLocationId, preferredOfficeId: client?.default_office_location_id }) : null;
      row.serviceLocationId = validId(suppliedRow.serviceLocationId)
        || (row.locationInput ? validId(suggestedLocation?.id) : validId(defaults.serviceLocationId));
      const location = context.locations.find(location => Number(location.id) === row.serviceLocationId);
      const pos = String(location?.place_of_service || '').padStart(2, '0');
      const remoteLocation = ['02', '10'].includes(pos);
      row.modality = String((row.locationOverride && location ? (remoteLocation ? 'TELEHEALTH' : 'IN_PERSON') : suppliedRow.modality) || (locationKind === 'remote' ? 'TELEHEALTH' : '') || (!row.locationInput ? defaults.modality : '') || (location ? (remoteLocation ? 'TELEHEALTH' : 'IN_PERSON') : '') || '').toUpperCase();
      const services = context.services.filter(service => String(service.serviceCode).toUpperCase() === row.serviceCodeInput.toUpperCase()
        && (!row.modality || ['EITHER', row.modality].includes(service.modality)));
      const exactServices = services.filter(service => service.modality === row.modality);
      const suggestedServices = exactServices.length ? exactServices : services;
      const defaultService = services.find(service => Number(service.id) === Number(defaults.tenantServiceId));
      row.tenantServiceId = validId(suppliedRow.tenantServiceId)
        || (row.serviceCodeInput ? (suggestedServices.length === 1 ? validId(suggestedServices[0].id) : validId(defaultService?.id)) : validId(defaults.tenantServiceId));
      const service = context.services.find(service => Number(service.id) === row.tenantServiceId);
      try {
        if (row.sourceCanceled) throw fail(400, 'This pasted visit is canceled. Exclude it from the import.');
        if (planner && (suppliedRow.date !== plannedDate || !row.clientId)) throw fail(400, 'Choose an assigned client for the selected day.');
        if (Array.isArray(suppliedRow.parseErrors) && suppliedRow.parseErrors.length) throw fail(400, suppliedRow.parseErrors.join(' '));
        if (!client) throw fail(400, candidates.length > 1
          ? 'Multiple clients match. Choose the correct chart.'
          : 'Choose the client from this provider’s caseload.');
        row.clientType = String(client.client_type || '').toLowerCase();
        row.clientLabel = client.full_name || client.initials || `Client #${clientId}`;
        if (/archived|terminated|inactive/i.test(String(client.status || ''))) throw fail(409, 'Review this client’s active status before scheduling.');
        row.date = agendaDate(suppliedRow.date);
        row.startTime = agendaClock(suppliedRow.startTime);
        row.endTime = agendaClock(suppliedRow.endTime);
        const lastDate = mode === 'legacy' ? addAgendaDays(weekStart, 6) : untilDate || addAgendaDays(weekStart, 364);
        if (!row.date || row.date < weekStart || row.date > lastDate) throw fail(400, 'Choose an appointment date within the selected date range.');
        if (!row.startTime) throw fail(400, 'Enter a start time using 24-hour time or explicit AM/PM.');
        let minutes = Number(suppliedRow.durationMinutes || defaults.durationMinutes);
        if (row.endTime) minutes = (Number(row.endTime.slice(0, 2)) * 60 + Number(row.endTime.slice(3))) - (Number(row.startTime.slice(0, 2)) * 60 + Number(row.startTime.slice(3)));
        if (!Number.isInteger(minutes) || minutes < 5 || minutes > 240) throw fail(400, 'Enter an end time or an explicit duration between 5 and 240 minutes.');
        row.durationMinutes = minutes;
        if (!row.endTime) {
          const endMinutes = Number(row.startTime.slice(0, 2)) * 60 + Number(row.startTime.slice(3)) + minutes;
          if (endMinutes >= 1440) throw fail(400, 'Book appointments crossing midnight individually.');
          row.endTime = `${String(Math.floor(endMinutes / 60)).padStart(2, '0')}:${String(endMinutes % 60).padStart(2, '0')}`;
        }
        if (!service) throw fail(400, row.serviceCodeInput ? `Choose a service for code ${row.serviceCodeInput}.` : 'Choose an active individual service assigned to this provider.');
        row.serviceCode = service.serviceCode;
        if (!location) throw fail(400, locationKind === 'school' ? 'Choose the client’s assigned school.' : locationKind === 'remote' ? 'Choose the telehealth location for the correct office. The pasted setting is already selected.' : 'Choose an active service location in this practice.');
        row.locationLabel = location.name;
        row.schoolId = validId(location.school_organization_id);
        row.officeVisit = mode !== 'legacy' && pos === '11';
        row.officeLocationId = row.officeVisit ? validId(location.physical_office_location_id) : null;
        if (!['IN_PERSON', 'TELEHEALTH'].includes(row.modality) || !['EITHER', row.modality].includes(service.modality)) throw fail(400, 'Choose an in-person or telehealth setting allowed for this service.');
        if ((row.modality === 'TELEHEALTH') !== remoteLocation) throw fail(400, 'Choose a location whose place of service matches in-person or telehealth care.');
        if ((row.schoolId || row.officeLocationId) && mode !== 'legacy' && timeZone !== context.timeZone) throw fail(400, 'Use the practice time zone for in-person agenda appointments.');
        if (pos === '03' && !row.schoolId) throw fail(400, 'Choose the specific school location.');
        if (planner && mode !== 'legacy' && row.schoolId && !schoolIds.includes(row.schoolId)) throw fail(400, 'Choose a school assigned to this client.');
        if (!row.locationOverride && locationKind === 'school' && !row.schoolId) throw fail(400, 'This visit needs the client’s assigned school location.');
        if (!row.locationOverride && locationKind === 'office' && pos !== '11') throw fail(400, 'This visit needs an office location.');
        if (!row.locationOverride && locationKind === 'remote' && !remoteLocation) throw fail(400, 'This visit needs a telehealth location.');
        if (row.locationOverride && ((locationKind === 'remote' && !remoteLocation) || (locationKind === 'school' && !row.schoolId) || (locationKind === 'office' && pos !== '11'))) {
          row.warnings.push(`Reviewed location replaces the pasted ${row.locationInput} location. Confirm the actual visit setting.`);
        }
        const rowUntilDate = planner ? row.untilDate : untilDate;
        if (planner && (rowUntilDate < plannedDate || rowUntilDate > addAgendaDays(plannedDate, 29))) {
          throw fail(400, 'Bulk scheduling is limited to 30 days from the selected schedule date. Extend the recurring schedule later.');
        }
        row.occurrenceCount = row.recurrence === 'ONCE' ? 1 : planner ? 30 : mode === 'recurring' ? 53 : Number(suppliedRow.occurrenceCount || defaults.occurrenceCount);
        if (!(planner ? plannerRecurrences : recurrences).has(row.recurrence) || !Number.isInteger(row.occurrenceCount) || row.occurrenceCount < 1 || row.occurrenceCount > (mode === 'recurring' ? 53 : 52)) throw fail(400, planner ? 'Choose once, weekly, every 2, 3 or 4 weeks, or monthly.' : 'Choose once, weekly, every two weeks, or every four weeks and an explicit count from 1 to 52.');
        strictInstant(row.date, row.startTime, timeZone);
        strictInstant(row.date, row.endTime, timeZone);
        const expanded = expandAppointmentRecurrence({ startAt: `${row.date} ${row.startTime}:00`, endAt: `${row.date} ${row.endTime}:00`, timeZone,
          recurrence: row.recurrence, occurrenceCount: row.occurrenceCount, untilDate: rowUntilDate });
        row.occurrenceDates = expanded.map(occurrence => occurrence.startAt.slice(0, 10));
        if (row.pastedDates.some(date => !row.occurrenceDates.includes(date))) throw fail(400, 'This series leaves out a pasted visit. Review the frequency and last date, or switch to Schedule as pasted.');
        // Importing a confirmed school visit reserves the standing day itself.
        // Ignore cached legacy grid IDs returned by an older preview/UI.
        row.schoolSlotId = null;
        if (occurrences.length + expanded.length > 200) throw fail(400, 'Import at most 200 appointment occurrences at a time.');
        row.newCount = 0; row.existingCount = 0; row.duplicateCount=0;
        row.officeRooms = [];
        const seriesKey = (expanded.length > 1 || (planner && row.recurrence !== 'ONCE')) ? seriesFor({ ...row, agencyId, providerId }) : null;
        const rowOccurrences = [];
        for (const [recurrenceIndex, occurrence] of expanded.entries()) {
          const candidate = { ...row, agencyId, providerId, timeZone, seriesKey, recurrenceIndex, date: occurrence.startAt.slice(0, 10),
            startAt: strictInstant(occurrence.startAt.slice(0, 10), row.startTime, timeZone), endAt: strictInstant(occurrence.endAt.slice(0, 10), row.endTime, timeZone) };
          if (planner && Date.parse(`${candidate.startAt.replace(' ', 'T')}Z`) <= deps.now()) throw fail(400, 'Provider day planning creates future appointments. Use the staff transition import for earlier visits.');
          if(!planner && Date.parse(`${candidate.startAt.replace(' ', 'T')}Z`) <= deps.now()) row.warnings.push('Includes an earlier appointment. Importing its schedule does not mark attendance, sign a note, or submit a claim.');
          candidate.source = sourceFor(candidate);
          if (seen.has(candidate.source)) { row.duplicateCount++;row.warnings.push(`Repeated visit already included in row ${seen.get(candidate.source)}; skipped automatically.`);continue; }
          for (const prior of occurrences) if (prior.startAt < candidate.endAt && prior.endAt > candidate.startAt) throw fail(409, `This time overlaps another imported appointment in row ${prior.rowNumber}.`);
          // Rebuild and hash the entire requested plan, but query live appointment,
          // school and office records only for this batch. Other occurrences keep
          // their signed review until their turn; completed work is never rescanned.
          const deferred = review && !review.sources.has(candidate.source);
          if (deferred) {
            const prior = review.occurrences[candidate.source];
            if (!prior) throw fail(409, 'The agenda changed. Preview the appointments again.', 'AGENDA_PREVIEW_STALE');
            Object.assign(candidate, prior, { rowNumber: index + 1 });
            rowOccurrences.push(candidate);
            if (candidate.existingAppointmentId) row.existingCount++; else row.newCount++;
            continue;
          }
          if (candidate.schoolId) {
            if (timeZone !== context.timeZone) throw fail(400, 'Use the practice time zone for school agenda appointments.');
            const school = await deps.checkSchool({ agencyId, providerId, clientId, schoolId: candidate.schoolId, slotId: row.schoolSlotId, date: candidate.date, startTime: row.startTime, endTime: row.endTime, actorUserId: actor.id,allowImportSetup:true,requireExistingSchoolAffiliation:planner });
            candidate.schoolSlotId = null;
            candidate.schoolTransitionState = digest({schoolId:school.schoolId,agencyId:school.agencyId,providerId:school.providerId,clientId:school.clientId,
              planningWeekday:school.planningWeekday,effectiveDate:undefined});
            row.schoolSlotWillBeAssigned = school.needsAssignment === true;
            if(school.capacityWarning) row.warnings.push(school.capacityWarning);
            if(recurrenceIndex===0) {
              if(school.needsTransitionSetup)row.warnings.push(`School appointment connection will be established from ${school.effectiveDate}.`);
              if(school.needsProviderDaySetup)row.warnings.push(`The provider’s ${school.planningWeekday} assignment at this school will be added. New-day capacity needs review; no openings are advertised.`);
              if(school.needsSchoolAffiliation)row.warnings.push('This school will be added to the client’s affiliations.');
            }
            row.replacesSchoolHold = true;
          }
          const existing = await deps.findExisting(candidate);
          if (candidate.officeLocationId && !existing) {
            const room = await deps.findOffice({ actor, row: candidate });
            if (room) row.officeRooms.push({ date: candidate.date, label: room.label });
          }
          if(!existing || (!existing.providerScheduleEventId&&!existing.officeEventId)) await deps.checkConflict(candidate, existing);
          const warnings = existing ? [] : await deps.sameDay({ actor, row: candidate, existing });
          if (warnings.length) { row.sameDayWarning = true; row.warnings.push('This client already has another service on this date. Review the same-day service warning.'); }
          if (occurrences.some(prior => prior.clientId === clientId && prior.date === candidate.date)) { row.sameDayWarning = true; row.warnings.push('Another imported row schedules this client on the same date.'); }
          candidate.existingAppointmentId = existing?.id || null;
          candidate.existingState = existing ? digest([existing.id, existing.status, existing.providerUserId, sqlTime(existing.startAt), sqlTime(existing.endAt), existing.tenantServiceId, existing.serviceLocationId, existing.modality, existing.providerScheduleEventId, existing.officeEventId, existing.officeLocationId, existing.roomId, existing.agendaRecoverableEventId]) : null;
          candidate.rowNumber = index + 1;
          rowOccurrences.push(candidate);
          if (existing) row.existingCount += 1; else row.newCount += 1;
        }
        for (const candidate of rowOccurrences) seen.set(candidate.source, index + 1);
        occurrences.push(...rowOccurrences);
      } catch (error) {
        if (review && error.code === 'AGENDA_PREVIEW_STALE') throw error;
        row.errors.push(error.message);
        row.newCount = 0;
        row.existingCount = 0;
      }
      row.warnings = [...new Set(row.warnings)];
      row.status = row.errors.length ? 'blocked' : row.newCount ? 'ready' : row.existingCount ? 'existing' : 'duplicate';
    }
    if (!rows.length) throw fail(400, 'Select at least one appointment row to import.');
    const plan = occurrences.map(({ agencyId, providerId, clientId, startAt, endAt, tenantServiceId, serviceLocationId, modality, source, seriesKey, recurrence, recurrenceIndex, schoolSlotId, schoolTransitionState }) => ({ agencyId, providerId, clientId, startAt, endAt, tenantServiceId, serviceLocationId, modality, source, seriesKey, recurrence, recurrenceIndex, schoolSlotId, schoolTransitionState }));
    const claims = { kind: 'auricwell-agenda-preview', actorId: Number(actor.id), agencyId, providerId, weekStart, timeZone, mode, untilDate, ...(planner ? { planner } : {}),
      planHash: digest(plan), snapshotHash: contextSnapshot(context),
      occurrenceReviews: Object.fromEntries(occurrences.map(row => [row.source, {
        schoolTransitionState: row.schoolTransitionState, existingAppointmentId: row.existingAppointmentId, existingState: row.existingState
      }])),
      existingStates: Object.fromEntries(occurrences.filter(row => row.existingState).map(row => [row.source, row.existingState])) };
    const summary = {
      rows: rows.length, appointments: occurrences.length,
      newAppointments: rows.reduce((sum, row) => sum + (row.newCount || 0), 0),
      existingAppointments: rows.reduce((sum, row) => sum + (row.existingCount || 0), 0),
      duplicatePastedAppointments: rows.reduce((sum,row)=>sum+(row.duplicateCount||0),0),
      blockedRows: rows.filter(row => row.errors.length).length,
      sameDayWarning: rows.some(row => row.sameDayWarning),
      telehealthAppointments: occurrences.filter(row => row.modality === 'TELEHEALTH').length,
      telehealthRows: rows.filter(row => row.modality === 'TELEHEALTH').length,
      inPersonRows: rows.filter(row => row.modality === 'IN_PERSON').length,
      schoolRows: rows.filter(row => row.schoolId).length,
      unresolvedLocations: rows.filter(row => !row.serviceLocationId).length
    };
    return { rows, summary, occurrences, claims, previewToken: issueToken && !summary.blockedRows ? deps.sign(claims) : null, expiresInSeconds: 900 };
  }

  async function preview({ actor, input, planner = false }) {
    const result = await prepare({ actor, input, planner });
    const { occurrences, claims, ...response } = result;
    return response;
  }

  async function commit({ actor, input, planner = false }) {
    if (input.confirm !== true) throw fail(400, 'Confirm the reviewed appointments before scheduling.');
    let claims;
    try { claims = deps.verify(String(input.previewToken || '')); } catch { throw fail(409, 'This agenda preview expired or is invalid. Preview the appointments again.', 'AGENDA_PREVIEW_EXPIRED'); }
    if (Boolean(claims.planner) !== planner || claims.kind !== 'auricwell-agenda-preview' || Number(claims.actorId) !== Number(actor.id) || claims.agencyId !== Number(input.agencyId) || claims.providerId !== Number(input.providerId)) throw fail(403, 'This preview belongs to another user, practice, or provider.');
    return deps.lock({ agencyId: claims.agencyId, providerId: claims.providerId }, async () => {
      const completedSources = new Set(claims.completedSources || []);
      const pendingSources = Object.keys(claims.occurrenceReviews || {}).filter(source => !completedSources.has(source));
      const review = claims.occurrenceReviews ? { sources: new Set(pendingSources.slice(0, deps.batchSize)), occurrences: claims.occurrenceReviews } : null;
      const prepared = await prepare({ actor, input, issueToken: false, planner, review });
      if (prepared.summary.blockedRows) throw Object.assign(fail(409, 'Some appointments now need review. Preview again before scheduling.'), { preview: { rows: prepared.rows, summary: prepared.summary } });
      if (claims.planHash !== prepared.claims.planHash || claims.snapshotHash !== prepared.claims.snapshotHash || claims.weekStart !== prepared.claims.weekStart || claims.timeZone !== prepared.claims.timeZone || claims.mode !== prepared.claims.mode || claims.untilDate !== prepared.claims.untilDate) throw fail(409, 'The agenda or practice records changed. Preview the appointments again.', 'AGENDA_PREVIEW_STALE');
      for (const [source, state] of Object.entries(claims.existingStates || {})) {
        if (completedSources.has(source) || (review && !review.sources.has(source))) continue;
        if (prepared.claims.existingStates[source] !== state) throw fail(409, 'An existing appointment changed after this preview. Preview the appointments again.', 'AGENDA_PREVIEW_STALE');
      }
      if (prepared.summary.sameDayWarning && input.acknowledgeSameDayServices !== true) throw fail(409, 'Review and acknowledge the same-day service warning before scheduling.', 'SAME_DAY_SERVICE_WARNING');
      const appointments = [];
      let createdSoFarCount = Number(claims.createdSoFarCount || 0), reusedSoFarCount = Number(claims.reusedSoFarCount || 0);
      const progress = () => ({ completedCount: completedSources.size, totalCount: prepared.occurrences.length,
        createdSoFarCount, reusedSoFarCount, remainingCount: prepared.occurrences.length - completedSources.size });
      const startedAt = deps.now();
      let processed = 0;
      for (const row of prepared.occurrences) {
        if (completedSources.has(row.source)) continue;
        if (processed && (processed >= deps.batchSize || deps.now() - startedAt >= deps.batchBudgetMs)) {
          // School setup can change affiliations/standing places. Refresh only
          // that authorization/context snapshot, not every appointment's checks.
          const context = await deps.loadContext({ actor, agencyId: claims.agencyId, providerId: claims.providerId, planner });
          return { ok: true, complete: false, hasMore: true, appointments,
            ...progress(), continuationToken: deps.sign({ ...prepared.claims, snapshotHash: contextSnapshot(context),
              completedSources: [...completedSources], createdSoFarCount, reusedSoFarCount }) };
        }
        let appointment;
        try {
          await deps.clientLock(row, async () => {
            const existing = await deps.findExisting(row);
            if(!existing || (!existing.providerScheduleEventId&&!existing.officeEventId)) await deps.checkConflict(row, existing);
            appointment = existing && row.officeLocationId ? await deps.bookOffice({ actor, row, existing, transitionImport:!planner }) : existing;
            if (!appointment) {
              const reservation = row.officeLocationId ? await deps.findOffice({ actor, row, materialize: true }) : null;
              appointment = reservation
                ? await deps.bookOffice({ actor, row, reservation, transitionImport:!planner })
                : await deps.book({ actor, row, transitionImport:!planner, acknowledgeSameDayServices: input.acknowledgeSameDayServices === true });
            }
            appointment = await deps.completeFacets({ actor, row, appointment });
            if (row.schoolId) await deps.linkSchool({ agencyId: row.agencyId, schoolId: row.schoolId, slotId: row.schoolSlotId, appointmentId: appointment.id, actorUserId: actor.id, seriesKey: row.seriesKey,allowImportSetup:true,requireExistingSchoolAffiliation:planner });
            appointments.push({ id: Number(appointment.id), clinicalSessionId: appointment.clinicalSessionId || null, clientId: row.clientId, rowId: row.rowId, startAt: row.startAt, existing: !!existing, officeVisit: row.officeVisit, roomReserved: !!(appointment.officeEventId || appointment.roomId), ...(appointment.schedulingWarnings?.length?{schedulingWarnings:appointment.schedulingWarnings}:{}) });
            completedSources.add(row.source);
            if (existing) reusedSoFarCount++; else createdSoFarCount++;
            processed += 1;
          });
        } catch (error) {
          return { ok: false, complete: false, appointments, failedRowId: row.rowId, error: error.message,
            createdCount:appointments.filter(item=>!item.existing).length,existingCount:appointments.filter(item=>item.existing).length,
            ...progress(),
            savedAppointmentIds: [...new Set([...appointments.map(item => item.id), appointment?.id, ...(error.createdAppointmentIds || [])].filter(Boolean))],
            message: 'Some appointments may already be saved. Preview and retry this same agenda; matching appointments will be reused.' };
        }
      }
      return { ok: true, complete: true, appointments, duplicatePastedAppointments:prepared.summary.duplicatePastedAppointments, ...progress(), createdCount: appointments.filter(item => !item.existing).length, existingCount: appointments.filter(item => item.existing).length,
        officeRoomsBooked: appointments.filter(item => item.officeVisit && item.roomReserved).length,
        officeVisitsWithoutRoom: appointments.filter(item => item.officeVisit && !item.roomReserved).length };
    });
  }
  return { options, preview, commit };
}

export const auricwellAgendaImporter = createAuricwellAgendaImporter();
