import User from '../models/User.model.js';
import Appointment from '../models/Appointment.model.js';
import ClientGuardian from '../models/ClientGuardian.model.js';
import { resolveClientRecordAccess } from './clientRecordAccess.service.js';
import { canAccessHubClient } from './hubPeopleAccess.service.js';
import { getAppointmentChangeWorkflow } from './appointmentChangeWorkflow.service.js';

export async function canceledSessionLinks(appointment, viewer) {
  const participants = await Appointment.listParticipants(appointment.id);
  const result = await Promise.all([...new Set(participants.map(p => p.clientId).filter(Boolean))].map(async id => {
    const access = await resolveClientRecordAccess({ userId: viewer.id, role: viewer.role, clientId: id });
    if (!access.ok) return null;
    const guardians = await canAccessHubClient({ userId:viewer.id, clientId:id, agencyId:appointment.agencyId })
      ? (await ClientGuardian.listForClient(id)).filter(g => g.relationship_type !== 'self' && !g.permissions_json?.relationshipRevoked)
        .map(g => ({ id:Number(g.guardian_user_id), name:[g.first_name,g.last_name].filter(Boolean).join(' ') || 'Guardian account' }))
      : [];
    return { id:Number(id), name:access.client.full_name || access.client.initials || 'Client chart', guardians };
  }));
  const clients = result.filter(Boolean);
  const workflow = clients.length ? await getAppointmentChangeWorkflow(appointment.id) : null;
  return { agencyId:appointment.agencyId, clients:clients.map(client => ({ ...client,
    noteId:workflow?.result?.sessionNotes?.find(note => Number(note.clientId) === client.id)?.id || null
  })) };
}


// Call after ordinary appointment authorization. Never return the full signed
// financial/clinical payload merely to explain a retained calendar cancellation.
export async function canceledSessionSummary(appointment, { user = id=>User.findById(id) } = {}) {
  if (!appointment || !/^(canceled|cancelled|late_canceled)(_|$)/.test(String(appointment.status))) return null;
  const actor = appointment.canceledByUserId ? await user(appointment.canceledByUserId) : null;
  const provider = appointment.providerUserId ? await user(appointment.providerUserId) : null;
  const name = u=>[u?.preferred_name || u?.first_name,u?.last_name].filter(Boolean).join(' ');
  const facts = appointment.cancellationRecommendationJson?.facts || {};
  const source = facts.cancelForward === true || facts.suppressionReason === 'Future schedule canceled without notification.'
    ? 'cancel_forward' : facts.absenceSource || 'individual_session';
  return { actorUserId:appointment.canceledByUserId,actorName:name(actor) || null,providerName:name(provider) || null,
    canceledAt:appointment.canceledAt,reason:facts.clientFacingReason || appointment.cancellationReason || null,
    source,urgent:facts.urgent === true,feeCents:appointment.cancellationFeeCents,
    nonBillable:true,serviceRendered:false };
}
