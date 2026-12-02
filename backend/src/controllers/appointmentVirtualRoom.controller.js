import staffTools from '../services/appointmentStaffTools.service.js';
import pool from '../config/database.js';
import {appointmentVirtualRooms} from '../services/appointmentVirtualRoom.service.js';
import {prepareStaffAppointmentMeet,regenerateStaffAppointmentMeet,savedStaffAppointmentMeet} from '../services/staffAppointmentMeet.service.js';
import {buildDeliveryPlan} from '../services/sessionNotification.service.js';
import {authorizedAppointmentClient} from '../services/guardianAppointments.service.js';
import {guardianContextAllowsAppointment} from '../services/clientServiceEnrollment.service.js';
import {appointmentJoinEmail} from '../services/appointmentJoinEmail.service.js';
import manualReminders from '../services/manualSessionReminder.service.js';
const fail=(status,message)=>Object.assign(new Error(message),{status});
async function roomOperationsAccess(user,id){
  const appointment=await staffTools.authorizeEdit(user,id);
  const roles=['admin','super_admin','superadmin','agency_admin','backoffice_admin','staff','support','scheduler','front_desk','supervisor','clinical_practice_assistant'];
  if(Number(user.id)!==Number(appointment.providerUserId)&&!roles.includes(user.role))throw fail(403,'Provider or care-scheduling access is required for meeting-link actions.');
  return appointment;
}
async function recipients(appointment) {
  const plan=await buildDeliveryPlan(appointment.id,{manual:true});
  const result=[],seen=new Set();
  for(const delivery of plan.deliveries || []){
    const uid=Number(delivery.recipientGuardianUserId),cid=Number(delivery.recipientClientId || plan.clientId);
    if(!uid||!cid||!['email','sms'].includes(delivery.channel)||delivery.recipientRole==='provider'||delivery.recipientAffiliationId)continue;
    const key=`${uid}:${cid}:${delivery.channel}`;if(seen.has(key))continue;seen.add(key);
    try {
      const client=await authorizedAppointmentClient(uid,cid,{agencyId:appointment.agencyId});
      let p=client.permissions_json || {};if(typeof p==='string')p=JSON.parse(p);
      if(!p||Array.isArray(p)||p.billingOnly||p.noView||p.noViewOtherGuardian||p.coGuardianInviteRestricted||p.canViewAppointments===false||client.portal_access?.limited||!guardianContextAllowsAppointment(client,appointment))continue;
      const [[user]]=await pool.execute('SELECT first_name,last_name FROM users WHERE id=? AND is_active=1',[uid]);
      if(user)result.push({userId:uid,clientId:cid,channel:delivery.channel,name:[user.first_name,user.last_name].filter(Boolean).join(' ')||'Client / guardian'});
    }catch(error){if(![403,404,410].includes(error.status))throw error;}
  }
  return result;
}
async function details(appointment,user,{reveal=false}={}) {
  const canReveal=Number(user.id)===Number(appointment.providerUserId);
  if(reveal&&!canReveal)throw fail(403,'Only the assigned provider can reveal this room link. Use Notifications to send it to an authorized recipient.');
  const scope=await appointmentVirtualRooms.scope(appointment);
  const room=scope?await appointmentVirtualRooms.read(appointment):null;
  const url=room?.url || await savedStaffAppointmentMeet(appointment);
  return {available:!!scope,recurring:!!scope?.recurring,ready:!!url,type:room?.type||'google_meet',revision:room?.revision||0,canReveal,canReplace:canReveal,canUseDoxy:canReveal && !scope?.group,
    ...(reveal?{url}:{}),scopeLabel:scope?.recurring?'This client’s recurring series':'This appointment'};
}
export const getVirtualRoom=async(req,res,next)=>{try{res.set?.('Cache-Control','no-store');const a=await staffTools.authorize(req.user,Number(req.params.id));res.json(await details(a,req.user,{reveal:req.query.reveal==='1'}));}catch(e){next(e);}};
export const prepareVirtualRoom=async(req,res,next)=>{try{const a=await roomOperationsAccess(req.user,Number(req.params.id));await prepareStaffAppointmentMeet(a,null,{allowGuests:true});res.json(await details(a,req.user));}catch(e){next(e);}};
export const replaceVirtualRoom=async(req,res,next)=>{try{
  const a=await roomOperationsAccess(req.user,Number(req.params.id));
  if(Number(req.user.id)!==Number(a.providerUserId))throw fail(403,'Only the assigned provider can replace their room link.');
  if(!Number.isInteger(req.body.revision)||req.body.confirmFuture!==true)throw fail(400,'Review and confirm the room change for future sessions.');
  await appointmentVirtualRooms.replace(a,req.body.url,req.user.id,req.body.revision);res.json(await details(a,req.user));
}catch(e){next(e);}};
export const regenerateVirtualRoom = async (req, res, next) => {
  try {
    const appointment = await roomOperationsAccess(req.user, Number(req.params.id));
    if (Number(req.user.id) !== Number(appointment.providerUserId)) throw fail(403,'Only the assigned provider can generate a new room link.');
    if (!Number.isSafeInteger(req.body.revision) || req.body.revision < 0 || req.body.confirmFuture !== true) {
      throw fail(400,'Review and confirm the room change for future sessions.');
    }
    const result = await regenerateStaffAppointmentMeet(appointment, req.user.id, {expectedRevision:req.body.revision});
    res.set('Cache-Control','no-store').json({ ...await details(appointment,req.user), ...result });
  } catch (error) { next(error); }
};

export const reconcileUpcomingGoogleRooms = async (req, res, next) => {
  try {
    const agencyId = Number(req.body.agencyId), userId = Number(req.user.id);
    const providerId = Number(req.body.providerId || userId);
    const cursor = Number(req.body.afterId || 0);
    if (![agencyId,providerId].every(id => Number.isSafeInteger(id) && id > 0) || !Number.isSafeInteger(cursor) || cursor < 0
        || req.body.confirmFuture !== true) throw fail(400,'Confirm upcoming Google Meet repairs for the selected provider and practice.');
    if (providerId !== userId && !['admin','super_admin','agency_admin','backoffice_admin','scheduler'].includes(req.user.role)) {
      throw fail(403,'Only the assigned provider or a scheduling administrator can repair upcoming meeting links.');
    }
    const { default: User } = await import('../models/User.model.js');
    if (req.user.role !== 'super_admin' && !(await User.getAgencies(userId)).some(agency => Number(agency.id) === agencyId)) {
      throw fail(403,'Practice access is required.');
    }
    const batchSize = 15;
    const [rows] = await pool.execute(`SELECT a.id FROM appointments a
      LEFT JOIN provider_schedule_events se ON se.id=a.provider_schedule_event_id
        AND se.agency_id=a.agency_id AND se.provider_id=a.provider_user_id
      WHERE a.agency_id=? AND a.provider_user_id=? AND a.id>? AND a.start_at>UTC_TIMESTAMP()
        AND a.status IN ('scheduled','confirmed','client_confirmed')
        AND a.modality IN ('VIRTUAL','TELEHEALTH','VIDEO','ONLINE') AND COALESCE(a.audio_only,0)=0
        AND (a.video_room_mode='google_meet' OR (a.video_room_mode IS NULL AND se.google_meet_link LIKE 'https://meet.google.com/%'))
      ORDER BY a.id LIMIT ?`, [agencyId,providerId,cursor,batchSize + 1]);
    const batch = rows.slice(0,batchSize);
    const results = [];
    // Limit simultaneous calls to the organizer's external account.
    for (let index = 0; index < batch.length; index += 3) {
      results.push(...await Promise.all(batch.slice(index,index+3).map(async ({id}) => {
        try {
          const appointment = await roomOperationsAccess(req.user, id);
          if (Number(appointment.agencyId) !== agencyId || Number(appointment.providerUserId) !== providerId) throw fail(409,'Appointment changed.');
          return { id, ...await regenerateStaffAppointmentMeet(appointment, userId, {onlyUnverified:true}) };
        } catch (error) {
          return { id, needsReview:true, message:error.status && error.status < 500 ? error.message : 'Google Meet did not confirm a new room.' };
        }
      })));
    }
    res.set('Cache-Control','no-store').json({results,nextAfterId:rows.length > batchSize ? Number(batch.at(-1).id) : null});
  } catch (error) { next(error); }
};

export const virtualLinkRecipients=async(req,res,next)=>{try{res.set?.('Cache-Control','no-store');const a=await roomOperationsAccess(req.user,Number(req.params.id));res.json({recipients:await recipients(a)});}catch(e){next(e);}};
export const sendVirtualLink=async(req,res,next)=>{try{
  const a=await roomOperationsAccess(req.user,Number(req.params.id));
  const recipient=(await recipients(a)).find(r=>r.userId===Number(req.body.userId)&&r.clientId===Number(req.body.clientId)&&r.channel===req.body.channel);
  if(!recipient)throw fail(409,'This recipient or channel is unavailable. Refresh the permitted recipients.');
  const join=await appointmentJoinEmail({appointment:a,clientId:recipient.clientId,recipientUserId:recipient.userId,includeDialIn:false});
  if(!join)throw fail(409,'The current room or guardian access could not be verified. Prepare the room before sending.');
  const result=await manualReminders.queue(a,id=>buildDeliveryPlan(id,{manual:true}),req.user.id,{channels:[recipient.channel],virtualLink:recipient});
  res.status(202).json(result);
}catch(e){next(e);}};
