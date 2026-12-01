import Appointment from '../models/Appointment.model.js';
import OfficeBookingRequest from '../models/OfficeBookingRequest.model.js';
import { resolveAppointmentServiceSetting } from './appointmentServiceSetting.service.js';
import { roomBlockForSession } from '../utils/officeSessionWindow.js';

// Calendar, bulk and portal bookings use the same available-room approval as
// the office scheduler. Attach the room to the saved appointment, never create
// a second clinical session just because it came from a different booking UI.
export function createSessionOfficeBooking({ appointments = Appointment, requests = OfficeBookingRequest,
  setting = resolveAppointmentServiceSetting } = {}) {
  return async function reserve(appointmentId, initiatedByUserId = null) {
    const appointment = await appointments.findById(appointmentId);
    if (!appointment || appointment.officeEventId || appointment.roomId) return { linked: false, reason: 'already_linked_or_missing' };
    const venue = await setting(appointment);
    if (venue.isSchool || venue.placeOfService !== '11' || !venue.physicalOfficeLocationId) return { linked: false, reason: 'not_a_physical_office_visit' };
    const participants = await appointments.listParticipants(appointmentId);
    const clientId = Number(participants.find(person => Number(person.clientId || person.client_id))?.clientId
      || participants.find(person => Number(person.client_id))?.client_id);
    if (!clientId) throw Object.assign(new Error('Select a client before reserving a session room.'), { status: 409 });
    const timeZone = appointment.sourceTimezone || 'America/Denver';
    const window = roomBlockForSession(appointment.startAt, appointment.endAt, timeZone);
    const request = await requests.create({ requestType: 'PROVIDER_REQUEST', officeLocationId: venue.physicalOfficeLocationId,
      requestedProviderId: appointment.providerUserId, clientId, ...window, recurrence: 'ONCE', openToAlternativeRoom: true,
      serviceLocationId: venue.serviceLocationId, serviceCode: appointment.serviceCode, addonServiceCodes: appointment.addonServiceCodes,
      appointmentTypeCode: 'SESSION', modality: 'IN_PERSON', roomType: appointment.businessType === 'tutoring' ? 'tutoring' : 'counseling',
      sessionContext: { agencyId: appointment.agencyId, appointmentId, timestampsUtc: true, deferScheduleNotice: true,
        tenantServiceId: appointment.tenantServiceId || null, packageEntitlementId: appointment.packageEntitlementId || null,
        initiatedByUserId: Number(initiatedByUserId) || null } });
    if (!request.autoApproved) throw Object.assign(new Error(`The session is saved but its room booking needs review. Open this appointment before trying again. ${request.approvalConflict || ''}`),
      { status: 409, code: 'BOOKING_INCOMPLETE', appointmentId, createdAppointmentIds: [appointmentId], officeBookingRequestId: request.id });
    return { linked: true, requestId: request.id, appointment: await appointments.findById(appointmentId) };
  };
}
export const reserveRoomForSavedSession = createSessionOfficeBooking();
