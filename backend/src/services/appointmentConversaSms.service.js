import Agency from '../models/Agency.model.js';
import Appointment from '../models/Appointment.model.js';
import Client from '../models/Client.model.js';
import ClientGuardian from '../models/ClientGuardian.model.js';
import staffTools from './appointmentStaffTools.service.js';
import { appointmentFamilyRecipients } from './appointmentFamilyRecipients.service.js';
import { clientAgencyMembership } from './clientServiceEnrollment.service.js';
import { sendClinicalSms } from './clinicalSmsSend.service.js';
import { normalizeSmsPhone } from '../utils/smsThreadIdentity.js';

const fail = (status, message) => Object.assign(new Error(message), { status });

export async function appointmentConversaText({ user, agencyId, appointmentId, clientId, selection = null }, {
  authorize = staffTools.authorize, participants = Appointment.listParticipants.bind(Appointment),
  membership = clientAgencyMembership, agency = Agency.findById.bind(Agency),
  clientRecord = Client.findById.bind(Client), guardians = ClientGuardian.listForClient.bind(ClientGuardian),
  family = appointmentFamilyRecipients, preview = sendClinicalSms
} = {}) {
  const appointment = await authorize(user, appointmentId);
  if (Number(appointment.agencyId) !== Number(agencyId)
      || !(await participants(appointment.id)).some(row => Number(row.clientId) === Number(clientId))
      || !await membership(clientId, agencyId)) {
    throw fail(403, 'Choose a client on this appointment in its own agency.');
  }
  const chart = await clientRecord(clientId);
  if (!chart) throw fail(404, 'Client not found.');
  const displayName = chart.full_name || chart.initials || 'Client';
  const unavailable = reason => {
    if (selection) throw fail(409, reason);
    return { displayName, recipients: [], method: { id: 'sms', available: false, reason } };
  };
  const tenant = await agency(agencyId);
  const flags = typeof tenant?.feature_flags === 'string' ? JSON.parse(tenant.feature_flags) : tenant?.feature_flags;
  if (flags?.smsNumbersEnabled !== true) return unavailable('Texting is turned off in this agency’s SMS settings.');

  const links = await guardians(clientId);
  const { recipients } = await family(clientId, agencyId, { guardians: async () => links });
  const candidates = recipients.map(person => {
    const link = links.find(row => Number(row.guardian_user_id) === person.userId);
    return { id: person.userId, phone: person.phone,
      name: [link?.first_name, link?.last_name].filter(Boolean).join(' ') || (person.role === 'client' ? displayName : 'Guardian') };
  });
  const chartPhone = normalizeSmsPhone(chart.contact_phone);
  if (chartPhone && !links.some(row => normalizeSmsPhone(row.phone) === chartPhone)) {
    candidates.push({ id: 0, phone: chartPhone, name: displayName });
  }

  const options = [];
  let reason = 'Save a verified phone for the client or an authorized guardian.';
  for (const candidate of candidates) {
    if (selection && Number(selection.recipientId) !== candidate.id) continue;
    if (!candidate.phone) continue;
    try {
      const result = await preview({ userId: user.id, clientId, guardianUserId: candidate.id || null,
        appointmentAgencyId: agencyId, body: 'Text eligibility check', preview: true,
        expectedTextDestination: { to: candidate.phone, recipientId: candidate.id } });
      options.push({ ...candidate, phone: result.to, from: result.from, numberId: result.numberId });
    } catch (error) {
      if (![400, 403, 404, 409, 422, 503].includes(error.status)) throw error;
      reason = error.message;
    }
  }
  if (selection) {
    const target = options[0];
    if (!target) throw fail(409, reason);
    if (target.phone !== selection.phone || target.from !== selection.from || Number(target.numberId) !== Number(selection.numberId)) {
      throw fail(409, 'The texting number changed. Reload the appointment and review the recipient.');
    }
    return target;
  }
  return options.length ? { displayName, recipients: options, method: { id: 'sms', available: true } } : unavailable(reason);
}
