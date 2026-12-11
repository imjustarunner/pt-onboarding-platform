import { moveNoticeOptions } from '../services/appointmentMoveNotice.js';
import Appointment from '../models/Appointment.model.js';
import { assertAppointmentChangeAccess, updateAppointmentHandler } from './appointment.controller.js';
import { appointmentReschedule } from '../services/appointmentReschedule.service.js';

async function authorized(req) {
  const appointment = await Appointment.findById(Number(req.params.id));
  if (!appointment) throw Object.assign(new Error('Appointment not found'), { status: 404 });
  await assertAppointmentChangeAccess(req, appointment);
  return appointment;
}

export async function rescheduleContext(req, res, next) {
  try { res.set('Cache-Control', 'no-store'); res.json(await appointmentReschedule.context(await authorized(req))); }
  catch (error) { next(error); }
}

export async function rescheduleOptions(req, res, next) {
  try { res.set('Cache-Control', 'no-store'); res.json(await appointmentReschedule.options(await authorized(req), req.body || {}, req.user.id)); }
  catch (error) { next(error); }
}

export async function rescheduleAppointment(req, res, next) {
  try {
    const appointment = await authorized(req);
    const { parseUtcDate } = await import('../utils/officeEventDateTime.util.js');
    if (req.body?.expectedStartAt && (+parseUtcDate(req.body.expectedStartAt) !== +parseUtcDate(appointment.startAt)
      || +parseUtcDate(req.body.expectedEndAt) !== +parseUtcDate(appointment.endAt))) {
      return res.status(409).json({ error: { message: 'This session changed. Refresh the schedule before moving it.' } });
    }
    const noticeChoice = req.body?.noticeChoice;
    let noticeOptions = moveNoticeOptions(noticeChoice);
    const plan = await appointmentReschedule.options(appointment, req.body || {}, req.user.id);
    if (plan.isPast) noticeOptions = moveNoticeOptions({ timing: 'none', channel: 'default' });
    plan.noticeOptions = noticeOptions;
    plan.acknowledgedTimeConflicts = Array.isArray(req.body?.acknowledgedTimeConflicts) ? req.body.acknowledgedTimeConflicts : [];
    const acknowledgedTimeConflicts = Array.isArray(req.body?.acknowledgedTimeConflicts) ? req.body.acknowledgedTimeConflicts : [];
    if (plan.conflicts.some(conflict => !conflict.allowOverlap || !acknowledgedTimeConflicts.includes(conflict.key))) {
      return res.status(409).json({ error: { code: 'REVIEW_MOVE_OVERLAP', message: 'This time overlaps an existing commitment. Review the conflict before moving.', conflicts: plan.conflicts } });
    }
    const scope = req.body?.scope;
    if(scope==='future' && +parseUtcDate(plan.startAt)<=Date.now())return res.status(409).json({error:{message:'Choose Just this session to correct an unsigned visit in the past. Recurring future dates require a future starting time.'}});
    if (!['single', 'future'].includes(scope) || scope === 'future' && !plan.canMoveSeries) {
      return res.status(400).json({ error: { message: 'Choose just this session or this and all future sessions.' } });
    }
    if (plan.requiresOfficeRoom) {
      const room = plan.rooms.find(r => r.id === Number(req.body.roomId));
      if (!room || room.needsRequest) return res.status(409).json({ error: { message: 'Choose a room assigned to the provider for the new time.' } });
      if (room.extensionWindow && req.body.allowRoomExtension !== true) {
        return res.status(409).json({ error: { message: 'Review the additional room hour before moving this appointment.' } });
      }
      if (!appointment.officeEventId) {
        const reservations = (await import('../services/appointmentOfficeReservation.service.js')).default;
        return res.json(await reservations.moveToReservedRoom(req.user, appointment, plan, room));
      }
      req.appointmentAssignedRoomAgencyId = Number(appointment.agencyId);
      req.appointmentRoomExtension = room.extensionWindow || null;
      const { rescheduleOfficeEvent } = await import('./officeSlotActions.controller.js');
      const { utcToZonedMysqlWall } = await import('../utils/officeEventDateTime.util.js');
      const OfficeLocation = (await import('../models/OfficeLocation.model.js')).default;
      const office = await OfficeLocation.findById(room.buildingId);
      const zone = office?.timezone || plan.timeZone;
      req.params = { officeId: String(room.buildingId), eventId: String(appointment.officeEventId) };
      req.body = { startAt: utcToZonedMysqlWall(plan.startAt, zone), endAt: utcToZonedMysqlWall(plan.endAt, zone),
        roomId: room.id, scope, noticeChoice: plan.isPast ? { timing: 'none', channel: 'default' } : noticeChoice, acknowledgedTimeConflicts, moveClientSeries: scope === 'future', reuseOwnReservations: true, requestRoom: false, reason: String(req.body.reason || '') };
      return rescheduleOfficeEvent(req, res, next);
    }
    if (appointment.providerScheduleEventId && !plan.isPast && !appointment.officeEventId) {
      const { updateUserScheduleEvent } = await import('./user.controller.js');
      req.params = { id: String(appointment.providerUserId), eventId: String(appointment.providerScheduleEventId) };
      req.body = { startAt: req.body.startAt, endAt: req.body.endAt, timeZone: plan.timeZone, scope };
      req.appointmentReschedule = { noticeOptions: { ...noticeOptions, acknowledgedTimeConflicts }, acknowledgedTimeConflicts, originalStartAt: appointment.startAt, startAt: plan.startAt, endAt: plan.endAt, timeZone: plan.timeZone };
      return updateUserScheduleEvent(req, res, next);
    }
    req.body = { startAt: req.body.startAt, endAt: req.body.endAt, timeZone: plan.timeZone, acknowledgedTimeConflicts };
    req.appointmentRoomFreeMove = !plan.requiresOfficeRoom;
    req.appointmentDetachOccurrence = scope === 'single';
    req.appointmentMoveNoticeOptions = noticeOptions;
    return updateAppointmentHandler(req, res, next);
  } catch (error) { next(error); }
}
