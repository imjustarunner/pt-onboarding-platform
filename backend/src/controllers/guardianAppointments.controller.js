import Appointment from '../models/Appointment.model.js';
import { applyAppointmentReply } from '../services/appointmentReply.service.js';
import { logAuditEvent } from '../services/auditEvent.service.js';
import { parseUtcDate } from '../utils/officeEventDateTime.util.js';
import { sessionRsvpState } from '../services/sessionReminderPolicy.js';
import { resolveAppointmentServiceSetting } from '../services/appointmentServiceSetting.service.js';
import { guardianReminderPreferences, listGuardianAppointments, requestGuardianAppointmentChange, appointmentRequests, requireAppointmentRequestProvider, declineGuardianAppointmentRequest } from '../services/guardianAppointments.service.js';
import { schoolAttendanceSummary } from '../services/schoolSessionAttendance.service.js';
import { familyMedicaidAttendance } from '../services/medicaidAttendance.service.js';
import { authorizedAppointmentClient, cancelGuardianAppointments } from '../services/guardianAppointments.service.js';
import { guardianServiceCancellations } from '../services/guardianServiceCancellation.service.js';
import { guardianServiceExitFeedback } from '../services/guardianServiceExitFeedback.service.js';
const cancellationInput = req => ({...req.body,userId:req.user.id,clientId:Number(req.params.clientId),appointmentId:Number(req.params.appointmentId),
  agencyId:req.query.agencyId||req.body?.agencyId,serviceId:req.query.serviceId||req.body?.serviceId});
export const cancel = async (req,res,next) => { try {
  if (req.guardianPreviewMode) return res.status(403).json({ error: { message: 'Preview cannot cancel appointments' } });
  if(req.body?.requestVersion===2)return res.status(202).json({cancellation:await guardianServiceCancellations.submit(cancellationInput(req))});
  res.json(await cancelGuardianAppointments({ userId: req.user.id, clientId: Number(req.params.clientId), agencyId:req.query.agencyId||req.body?.agencyId,serviceId:req.query.serviceId||req.body?.serviceId, appointmentId: Number(req.params.appointmentId), scope: req.body?.scope, reason: req.body?.reason, confirmed: req.body?.confirmed, acknowledgedFees: req.body?.acknowledgedFees }));
} catch (e) { next(e); } };
export const list = async (req, res, next) => {
  try {
    if (req.guardianPreviewMode) return res.json({ appointments: [] });
    const clientId = Number(req.params.clientId);
    const context = { agencyId:req.query.agencyId, serviceId:req.query.serviceId };
    const appointments = await listGuardianAppointments({ userId:req.user.id, clientId, ...context });
    const client = await authorizedAppointmentClient(req.user.id, clientId, context);
    const ledger = await familyMedicaidAttendance({ agencyId:client.agency_id, clientId }).catch(() => null);
    const visibleIds = new Set(appointments.map(appointment => Number(appointment.id)));
    const visits = ledger?.visits.filter(visit => visibleIds.has(Number(visit.appointmentId))) || [];
    const attendance = ledger && (visits.length || !client.service && !client.authorizedServices?.length) ? {
      year:ledger.year, visits, count:visits.filter(visit => !visit.waived).length
    } : null;
    const schoolAttendance=appointments.some(a=>a.serviceSetting?.isSchool)?await schoolAttendanceSummary({agencyId:client.agency_id,clientId}):null;
    res.set('Cache-Control','private, no-store').json({ appointments, attendance, schoolAttendance });
  } catch (error) { next(error); }
};
export const todayResponses = async (req, res, next) => {
  try {
    if (req.guardianPreviewMode) return res.sendStatus(403);
    const appointments = await listGuardianAppointments({ userId:req.user.id, clientId:Number(req.params.clientId),
      agencyId:req.query.agencyId, serviceId:req.query.serviceId, responseToday:true });
    res.set('Cache-Control','private, no-store').json({ appointments });
  } catch (error) { next(error); }
};

export function parseTodayResponseTargets(query = {}) {
  const rawTargets = String(query.targets || '').trim();
  const pairs = [];
  const seen = new Set();

  if (rawTargets) {
    for (const token of rawTargets.split(',')) {
      const [cidStr, aidStr] = token.trim().split(':');
      const clientId = Number(cidStr);
      const agencyId = Number(aidStr);
      if (!Number.isInteger(clientId) || clientId <= 0 || !Number.isInteger(agencyId) || agencyId <= 0) continue;
      const key = `${clientId}:${agencyId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      pairs.push({ key, clientId, agencyId });
      if (pairs.length >= 25) break;
    }
  } else if (query.clientIds) {
    const agencyId = Number(query.agencyId);
    for (const cidStr of String(query.clientIds).split(',')) {
      const clientId = Number(cidStr.trim());
      if (!Number.isInteger(clientId) || clientId <= 0 || !Number.isInteger(agencyId) || agencyId <= 0) continue;
      const key = `${clientId}:${agencyId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      pairs.push({ key, clientId, agencyId });
      if (pairs.length >= 25) break;
    }
  }
  return pairs;
}

export async function runTodayResponsesBatch({
  userId,
  query,
  guardianPreviewMode = false,
  listAppointments = listGuardianAppointments
} = {}) {
  if (guardianPreviewMode) {
    return { status: 403, body: null };
  }
  const pairs = parseTodayResponseTargets(query);
  const settled = await Promise.allSettled(
    pairs.map(async ({ key, clientId, agencyId }) => {
      const appointments = await listAppointments({
        userId,
        clientId,
        agencyId,
        responseToday: true
      });
      return [key, Array.isArray(appointments) ? appointments : []];
    })
  );
  const byClient = {};
  for (const result of settled) {
    if (result.status === 'fulfilled') {
      const [key, list] = result.value;
      byClient[key] = list;
    }
  }
  return { status: 200, body: { byClient } };
}

/**
 * Additive batched today-responses endpoint for multi-child family dashboards.
 * Enforces the exact same per-client/per-agency authorization as todayResponses()
 * via listGuardianAppointments() and isolates per-child authorization denials.
 */
export const todayResponsesBatch = async (req, res, next) => {
  try {
    const result = await runTodayResponsesBatch({
      userId: req.user.id,
      query: req.query,
      guardianPreviewMode: Boolean(req.guardianPreviewMode)
    });
    if (result.status === 403) return res.sendStatus(403);
    res.set('Cache-Control', 'private, no-store').json(result.body);
  } catch (error) { next(error); }
};

export const confirmAppointment = async (req, res, next) => {
  try {
    if (req.guardianPreviewMode) return res.sendStatus(403);
    const appointment = await Appointment.findById(Number(req.params.appointmentId));
    const clientId = Number(req.params.clientId);
    const { requireGuardianCancellation } = await import('../services/guardianAppointments.service.js');
    if (!appointment) return res.sendStatus(404);
    await requireGuardianCancellation({ userId:req.user.id, clientId, appointment });
    if (+parseUtcDate(appointment.startAt) <= Date.now() || (await resolveAppointmentServiceSetting(appointment)).isSchool) {
      return res.status(409).json({ error: { message: 'This appointment is no longer available for confirmation. Contact your care team.' } });
    }
    if (sessionRsvpState(appointment) === 'confirmed') return res.json({ confirmed: true });
    if (!['scheduled','confirmed'].includes(appointment.status)) return res.sendStatus(409);
    const result = await applyAppointmentReply({ appointmentId:appointment.id, agencyId:appointment.agencyId,
      clientId, guardianUserId:req.user.id, channel:'other', rawBody:'Y' });
    if (result.status === 'already_resolved') return res.sendStatus(409);
    await logAuditEvent(req, { actionType:'guardian_appointment_confirmed', agencyId:appointment.agencyId,
      targetType:'appointment', targetId:appointment.id, metadata:{clientId} });
    res.json({ confirmed:true });
  } catch (error) { next(error); }
};

export const requestChange = async (req, res, next) => {
  try {
    if (req.guardianPreviewMode) return res.status(403).json({error:{message:'Preview cannot request changes'}});
    const clientId = Number(req.params.clientId), appointmentId = Number(req.params.appointmentId);
    const agencyId = req.query.agencyId || req.body?.agencyId, type = req.body?.type;
    const result = await requestGuardianAppointmentChange({userId:req.user.id,clientId,agencyId,
      serviceId:req.query.serviceId || req.body?.serviceId,appointmentId,type,reason:req.body?.reason});
    await logAuditEvent(req,{actionType:'guardian_appointment_change_requested',agencyId,targetType:'appointment',
      targetId:appointmentId,metadata:{clientId,type}});
    res.status(201).json(result);
  } catch (error) { next(error); }
};
export const providerList = async(req,res,next)=>{try{await requireAppointmentRequestProvider(Number(req.params.id),req.user.id);res.json({requests:await appointmentRequests(Number(req.params.id))});}catch(e){next(e);} };
export const providerDecline = async(req,res,next)=>{try{res.json(await declineGuardianAppointmentRequest({appointmentId:Number(req.params.id),requestId:Number(req.params.requestId),userId:req.user.id,reason:req.body?.reason}));}catch(e){next(e);} };

export const getPreferences = async (req, res, next) => {
  try { if (req.guardianPreviewMode) return res.status(403).json({ error: { message: 'Preview does not expose communication preferences' } });
    res.json(await guardianReminderPreferences({ userId: req.user.id, clientId: Number(req.params.clientId),agencyId:req.query.agencyId })); } catch (e) { next(e); }
};
export const savePreferences = async (req, res, next) => {
  try { if (req.guardianPreviewMode) return res.status(403).json({ error: { message: 'Preview cannot change preferences' } });
    res.json(await guardianReminderPreferences({ userId: req.user.id, clientId: Number(req.params.clientId),agencyId:req.body?.agencyId || req.query.agencyId,input: req.body })); } catch (e) { next(e); }
};

export const cancelPreview = async (req, res, next) => { try {
  if (req.guardianPreviewMode) return res.status(403).json({ error: { message: 'Preview cannot access appointment changes' } });
  if(req.body?.requestVersion===2)return res.json(await guardianServiceCancellations.preview(cancellationInput(req)));
  res.json(await cancelGuardianAppointments({ userId: req.user.id, clientId: Number(req.params.clientId),
    agencyId: req.query.agencyId || req.body?.agencyId, serviceId: req.query.serviceId || req.body?.serviceId,
    appointmentId: Number(req.params.appointmentId), scope: req.body?.scope, reason: req.body?.reason, previewOnly: true }));
} catch (e) { next(e); } };
export const cancellationProgress=async(req,res,next)=>{try{
  if(req.guardianPreviewMode)return res.status(403).json({error:{message:'Preview cannot access cancellation progress'}});
  res.json({cancellation:await guardianServiceCancellations.status({userId:req.user.id,clientId:Number(req.params.clientId),operationId:req.params.operationId})});
}catch(error){next(error);}};
const feedbackInput=req=>({...req.body,userId:req.user.id,clientId:Number(req.params.clientId),operationId:req.params.operationId});
export const getExitFeedback=async(req,res,next)=>{try{
  if(req.guardianPreviewMode)return res.status(403).json({error:{message:'Preview cannot access service feedback'}});
  res.set('Cache-Control','private, no-store').json(await guardianServiceExitFeedback.read(feedbackInput(req)));
}catch(error){next(error);}};
export const saveExitFeedback=async(req,res,next)=>{try{
  if(req.guardianPreviewMode)return res.status(403).json({error:{message:'Preview cannot submit service feedback'}});
  res.json(await guardianServiceExitFeedback.submit(feedbackInput(req)));
}catch(error){next(error);}};
