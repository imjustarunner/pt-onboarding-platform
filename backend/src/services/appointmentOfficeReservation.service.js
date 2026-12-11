import pool from '../config/database.js';
import Appointment from '../models/Appointment.model.js';
import OfficeEvent from '../models/OfficeEvent.model.js';
import AgencyServiceLocation from '../models/AgencyServiceLocation.model.js';
import { readAppointmentMoveRooms } from './appointmentMoveRooms.service.js';
import { withClientSchedulingLock } from './clientSchedulingGuard.service.js';
import { parseUtcDate, toMysqlUtcDateTime } from '../utils/officeEventDateTime.util.js';
import { readAppointmentRecord } from './appointmentRecord.service.js';
import staffTools from './appointmentStaffTools.service.js';
import { utcMysqlToIso } from '../utils/zonedWallTime.util.js';
import { updateAppointment } from './appointment.service.js';
import { createAutomaticOfficeReservations } from './automaticOfficeReservation.service.js';

const fail = message => Object.assign(new Error(message), { status: 409 });
export function createAppointmentOfficeReservations({ db = pool, access = staffTools.authorizeEdit, appointments = Appointment, update = updateAppointment,
  readRecord = readAppointmentRecord, serviceLocations = AgencyServiceLocation, officeLinks = createAutomaticOfficeReservations({db}),
  moveRooms = readAppointmentMoveRooms
} = {}) {
  const reservations = appointment => officeLinks.available(appointment.id);
  async function series(appointment) {
    if (!appointment.providerScheduleEventId) return null;
    const [[event]] = await db.execute('SELECT recurrence_series_id FROM provider_schedule_events WHERE id=? AND agency_id=?', [appointment.providerScheduleEventId, appointment.agencyId]);
    return event?.recurrence_series_id || null;
  }
  async function get(user, id) {
    const appointment = await access(user, id, true, true);
    if (!['scheduled','confirmed','client_confirmed'].includes(appointment.status)) return { options: [], seriesAvailable: false };
    return { options: await reservations(appointment), seriesAvailable: !!await series(appointment), linkedRoomId: appointment.roomId || null };
  }
  async function link(user, id, input) {
    const appointment = await access(user, id, true, true);
    if (!['scheduled','confirmed','client_confirmed'].includes(appointment.status)) throw fail('Only upcoming sessions can be linked to an office reservation.');
    if (!['occurrence','series'].includes(input.scope || 'occurrence')) throw fail('Choose this appointment or this and future appointments in the series.');
    const automatic = input.matchReservedOffice === true;
    const selected = automatic ? null : (await reservations(appointment)).find(row => row.id === Number(input.officeEventId));
    if (!automatic && !selected) throw fail('That reserved office is no longer available for this session. Refresh office reservations.');
    const targetIds = [Number(id)];
    if (input.scope === 'series') {
      const seriesId = await series(appointment);
      if (!seriesId) throw fail('This session is not part of a saved recurring series.');
      const [rows] = await db.execute(`SELECT a.id FROM appointments a JOIN provider_schedule_events e ON e.id=a.provider_schedule_event_id
        WHERE e.recurrence_series_id=? AND a.agency_id=? AND a.provider_user_id=? AND a.start_at>=?
        AND a.status IN ('scheduled','confirmed','client_confirmed') ORDER BY a.start_at,a.id LIMIT 501`,
      [seriesId, appointment.agencyId, appointment.providerUserId, appointment.startAt]);
      if (rows.length > 500) throw fail('Link a smaller series of up to 500 saved occurrences.');
      targetIds.splice(0, targetIds.length, ...rows.map(row => Number(row.id)));
    }
    const clientIds = async apptId => (await appointments.listParticipants(apptId)).map(p => Number(p.clientId)).filter(Boolean).sort((a,b)=>a-b).join(',');
    const expectedClients = await clientIds(id);
    const targets = [];
    for (const targetId of targetIds) {
      const target = await access(user, targetId, true, true);
      if (await clientIds(targetId) !== expectedClients) throw fail('The series includes different clients. Link those appointments individually.');
      if (target.officeEventId) throw fail('This session already has an office session record. Edit its room through the existing office booking.');
      let available = await officeLinks.available(target.id, { actorUserId: user.id, generate: true });
      if (selected) available = available.filter(row => row.roomId === selected.roomId && row.officeLocationId === selected.officeLocationId);
      const room = available.length === 1 ? available[0] : null;
      if (!room) throw fail(available.length ? 'More than one reserved room covers this session. Choose the office to link.' : 'No matching reserved office covers every saved occurrence. Check the provider, organization, building and reserved hours, or choose this appointment only.');
      targets.push({ targetId, room });
    }
    const linkedAppointmentIds = [];
    try {
      for (const { targetId, room } of targets) {
        // The shared linker locks and rechecks every covering parent reservation,
        // including adjacent hours. It updates room fields on the same appointment.
        await access(user, targetId, true, true);
        const linked = await officeLinks.assign(targetId, user.id, { agencyId: appointment.agencyId, providerId: appointment.providerUserId, roomId: room.roomId, officeLocationId: room.officeLocationId });
        if (!linked.linked && !(linked.reason === 'already_linked' && linked.roomId === room.roomId)) throw fail('An office reservation changed while linking. Refresh the reservations and retry.');
        linkedAppointmentIds.push(targetId);
      }
      return { ok: true, linkedAppointmentIds, roomId: targets[0]?.room.roomId || null };
    } catch (error) { error.linkedAppointmentIds = linkedAppointmentIds; throw error; }
  }
  async function moveToReservedRoom(user, appointment, plan, room) {
    const { id } = appointment;
    const participants = await appointments.listParticipants(id);
    return withClientSchedulingLock(participants.map(person => person.clientId || person.client_id),
      () => moveReservedOccurrence(user, appointment, plan, room));
  }

  async function moveReservedOccurrence(user, appointment, plan, room) {
    const { agencyId, id, providerUserId } = appointment;
    const connection = await db.getConnection();
    const lockName = OfficeEvent.lockNameForSlot({ roomId: room.id });
    let locked = false;
    try {
      const [[lock]] = await connection.execute('SELECT GET_LOCK(?,8) AS acquired', [lockName]);
      locked = Number(lock?.acquired) === 1;
      if (!locked) throw fail('This room is being updated. Retry the move shortly.');
      const record = await readRecord(agencyId, id, connection);
      const current = record.data;
      if (current.officeEventId || Number(current.providerUserId) !== Number(providerUserId)
        || +parseUtcDate(current.startAt) !== +parseUtcDate(appointment.startAt)
        || +parseUtcDate(current.endAt) !== +parseUtcDate(appointment.endAt)) {
        throw fail('This session changed. Refresh the schedule before moving it.');
      }

      const verifyRoom = async () => {
        const eligible = await moveRooms(current, { startAt: plan.startAt, endAt: plan.endAt,
          officeId: room.buildingId, roomId: room.id, ...(room.extensionWindow && { allowExtension: true }), executor: connection });
        const candidate = eligible.find(item => item.id === Number(room.id));
        const extension = candidate?.extensionWindow;
        if (!candidate || (extension && (extension.startAt !== room.extensionWindow?.startAt
            || extension.endAt !== room.extensionWindow?.endAt))) {
          throw fail('Your destination reservation changed or is occupied. Check the available rooms again.');
        }
        return extension;
      };
      await verifyRoom();
      const commitOfficeMove = async writeAppointment => {
        await connection.beginTransaction();
        try {
          const extension = await verifyRoom();
          if (extension) {
            await connection.execute(`INSERT INTO office_events
              (office_location_id,room_id,start_at,end_at,status,slot_state,assigned_provider_id,booked_provider_id,
                source,created_by_user_id,google_sync_status,session_context_json,notes)
              VALUES (?,?,?,?,'BOOKED','ASSIGNED_BOOKED',?,?,'PROVIDER_REQUEST',?,'PENDING',JSON_OBJECT('agencyId',?),
                'Additional office hour reserved for an appointment move')`,
            [room.buildingId, room.id, toMysqlUtcDateTime(extension.startAt), toMysqlUtcDateTime(extension.endAt),
              providerUserId, providerUserId, user.id, agencyId]);
          }
          if (!await writeAppointment(connection)) throw fail('This session changed. Refresh the schedule before moving it.');
          await connection.commit();
        } catch (error) {
          await connection.rollback();
          throw error;
        }
      };
      const start = parseUtcDate(plan.startAt), end = parseUtcDate(plan.endAt);
      const officeLocations = (await serviceLocations.listByAgency(agencyId)).filter(location => String(location.place_of_service) === '11');
      const location = officeLocations.find(location => [location.physical_office_location_id, location.billing_office_location_id].map(Number).includes(Number(room.buildingId)))
        || officeLocations.find(location => !location.billing_office_location_id);
      // Keep the school-origin appointment's calendar and clinical identity. The
      // reserved building and room associate it with the office in the calendar.
      const updated = await update(id, {
        startAt: start.toISOString(), endAt: end.toISOString(), timeZone: plan.timeZone, acknowledgedTimeConflicts:plan.acknowledgedTimeConflicts,
        roomId: room.id, officeLocationId: room.buildingId, serviceLocationId: location ? Number(location.id) : null
      }, { actorUserId: user.id, noticeOptions: plan.noticeOptions, expectedScheduleFingerprint: record.fingerprint, detachCalendarOccurrence: plan.hasSeries,
        ...(room.extensionWindow && { commitOfficeMove }) });
      return { ok: true, appointment: updated };
    } finally {
      try { if (locked) await connection.execute('SELECT RELEASE_LOCK(?)', [lockName]); }
      finally { connection.release(); }
    }
  }

  return { get, link, moveToReservedRoom };
}
export default createAppointmentOfficeReservations();
