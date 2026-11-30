import staffTools from '../services/appointmentStaffTools.service.js';
import pool from '../config/database.js';
import {appointmentVirtualRooms} from '../services/appointmentVirtualRoom.service.js';
import {prepareStaffAppointmentMeet,savedStaffAppointmentMeet} from '../services/staffAppointmentMeet.service.js';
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
  return {available:!!scope,recurring:!!scope?.recurring,ready:!!url,type:room?.type||'google_meet',revision:room?.revision||0,canReveal,canReplace:canReveal,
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
