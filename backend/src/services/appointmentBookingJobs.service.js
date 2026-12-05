import {canManageOthersSchedule} from './scheduleSummaryPrivacy.service.js';
import {randomUUID,createHash} from 'node:crypto';
import pool from '../config/database.js';import User from '../models/User.model.js';
import {encryptFamilyBilling,decryptFamilyBilling} from './familyBillingEncryption.service.js';
const parse=v=>typeof v==='string'?JSON.parse(v):v;
const context=id=>`appointment-booking:${id}`;
const describe=row=>({id:row.id,kind:'appointment_booking',status:row.phase==='review_required'?'needs_review':row.status,phase:row.phase,completed:Number(row.completed_count),total:Number(row.total_count),error:row.error_message||null,result:parse(row.result_json)||null});
const fail=(status,message)=>Object.assign(new Error(message),{status});
export function createAppointmentBookingJobs({db=pool,users=User,encrypt=encryptFamilyBilling,decrypt=decryptFamilyBilling,book=async(req,res,next)=>(await import('../controllers/appointment.controller.js')).createAppointmentHandler(req,res,next),
 officeBook=async(req,res,next)=>(await import('../controllers/officeSchedule.controller.js')).createOfficeBookingRequest(req,res,next),
 readAppointment=async id=>(await import('./appointment.service.js')).getAppointmentBundle(id),
 officeAppointments=async(requestId,agencyId,providerId,appointmentIds=[])=>{
  const ids=[...new Set(appointmentIds.map(Number).filter(id=>Number.isSafeInteger(id)&&id>0))];
  const [rows]=await db.execute(`SELECT a.id FROM appointments a JOIN office_events e ON e.id=a.office_event_id
    WHERE a.agency_id=? AND a.provider_user_id=? AND (JSON_EXTRACT(e.session_context_json,'$.preciseOfficeRequestId')=? ${ids.length?`OR a.id IN (${ids.map(()=>'?').join(',')})`:''})`,[agencyId,providerId,requestId,...ids]);
  return Promise.all(rows.map(row=>readAppointment(row.id)));
 }}={}){
 async function existing(user,body,{operation='appointment'}={}){
  if(!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(body.clientRequestId||''))throw fail(400,'A unique booking request ID is required.');
  const [[row]]=await db.execute('SELECT * FROM appointment_booking_jobs WHERE created_by_user_id=? AND request_id=?',[user.id,body.clientRequestId]);
  if(!row)return null;
  const input={...body,backgroundBooking:false};if(operation==='office_request')input.asyncOwnedSession=false;delete input.clientRequestId;
  if((decrypt(row.input_encrypted,context(row.id)).operation||'appointment')!==operation || decrypt(row.input_encrypted,context(row.id)).digest!==createHash('sha256').update(JSON.stringify(input)).digest('hex'))throw fail(409,'This booking request changed. Start a new reviewed booking.');
  return {ok:true,kind:'booking_job',job:describe(row)};
 }
 async function queue(user,body,total,{operation='appointment'}={}){
  if(!['admin','super_admin','superadmin','agency_admin','backoffice_admin','staff','support','scheduler','front_desk','provider','provider_plus','intern','intern_plus','supervisor','clinical_practice_assistant','schedule_manager','assistant_admin','facilitator','clinician','tutor'].includes(user.role))throw fail(403,'Staff scheduling access is required.');
  if(!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(body.clientRequestId||''))throw fail(400,'A unique booking request ID is required.');
  const input={...body,backgroundBooking:false};if(operation==='office_request')input.asyncOwnedSession=false;delete input.clientRequestId;
  const digest=createHash('sha256').update(JSON.stringify(input)).digest('hex');
  const [[prior]]=await db.execute('SELECT * FROM appointment_booking_jobs WHERE created_by_user_id=? AND request_id=?',[user.id,body.clientRequestId]);
  if(prior){const original=decrypt(prior.input_encrypted,context(prior.id));if((original.operation||'appointment')!==operation||original.digest!==digest)throw fail(409,'This booking request changed. Start a new reviewed booking.');return {ok:true,kind:'booking_job',job:describe(prior)};}
  const id=randomUUID();
  await db.execute(`INSERT INTO appointment_booking_jobs(id,request_id,agency_id,provider_user_id,created_by_user_id,total_count,input_encrypted) VALUES (?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE id=id`,[id,body.clientRequestId,body.agencyId,body.providerUserId||user.id,user.id,total,encrypt({body:input,digest,operation},context(id))]);
  const [[row]]=await db.execute('SELECT * FROM appointment_booking_jobs WHERE created_by_user_id=? AND request_id=?',[user.id,body.clientRequestId]);
  if((decrypt(row.input_encrypted,context(row.id)).operation||'appointment')!==operation||decrypt(row.input_encrypted,context(row.id)).digest!==digest)throw fail(409,'This booking request changed. Review the existing job.');
  return {ok:true,kind:'booking_job',job:describe(row)};
 }
 async function list(user,id=null){
  const agencies=(await users.getAgencies(user.id)).map(a=>Number(a.id));if(!agencies.length)return id?null:[];
  const [rows]=await db.execute(`SELECT * FROM appointment_booking_jobs WHERE created_by_user_id=? AND agency_id IN (${agencies.map(()=>'?').join(',')}) ${id?'AND id=?':"AND (status IN ('queued','processing') OR (status='failed' AND updated_at>=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 7 DAY)))"} ORDER BY created_at DESC LIMIT 50`,[user.id,...agencies,...(id?[id]:[])]);
  const allowed=[],manages=canManageOthersSchedule(user.role);
  const supervisor=!manages&&rows.some(row=>Number(row.provider_user_id)!==Number(user.id))&&users.isSupervisor?.(await users.findById(user.id));
  for(const row of rows){
    if(Number(row.provider_user_id)===Number(user.id)||manages||(supervisor&&await users.supervisorHasAccess?.(user.id,row.provider_user_id,row.agency_id)))allowed.push(row);
  }
  return id?(allowed[0]?describe(allowed[0]):null):allowed.map(describe);
 }
 async function review(user,id,{token,choice}={}) {
  if(!await list(user,id))throw fail(404,'Booking progress not found.');
  const [[row]]=await db.execute('SELECT * FROM appointment_booking_jobs WHERE created_by_user_id=? AND id=?',[user.id,id]);
  const result=parse(row?.result_json), pending=result?.review;
  if(!row||row.status!=='queued'||row.phase!=='review_required'||!pending||pending.token!==token||Number(row.completed_count)||result.appointments?.length)throw fail(409,'This booking review changed. Refresh progress before continuing.');
  const original=decrypt(row.input_encrypted,context(id)), body={...original.body};
  if(choice!=='cancel') {
   if(pending.code==='REVIEW_BOOKING_CONFLICTS'&&((choice==='available'&&pending.canBookAvailable)||(choice==='overlap'&&pending.canOverlap))){body.bookingConflictChoice=choice;body.bookingConflictReview=pending.sourceReview;}
   else if(pending.code==='SAME_DAY_SERVICE_WARNING'&&choice==='acknowledge')body.acknowledgeSameDayServices=true;
   else if(pending.code==='REVIEW_GROUP_SUPERVISION_OVERLAP'&&choice==='acknowledge')body.confirmedGroupSupervisionOverlap=pending.sourceReview;
   else throw fail(400,'Choose one of the available booking review actions.');
  }
  const [updated]=await db.execute(`UPDATE appointment_booking_jobs SET status=?,phase='preparing',input_encrypted=?,result_json=NULL,error_message=?,updated_at=CURRENT_TIMESTAMP
    WHERE id=? AND created_by_user_id=? AND status='queued' AND phase='review_required' AND completed_count=0
      AND JSON_UNQUOTE(JSON_EXTRACT(result_json,'$.review.token'))=?`,
   [choice==='cancel'?'failed':'queued',encrypt({...original,body},context(id)),choice==='cancel'?'Booking canceled before any sessions were saved.':null,id,user.id,token]);
  if(!updated.affectedRows)throw fail(409,'This booking review changed. Refresh progress before continuing.');
  return {job:await list(user,id)};
 }
 async function processPending(){
  const executor=await db.getConnection();let locked=false;
  try{
   const [[lock]]=await executor.execute("SELECT GET_LOCK('appointment_booking_worker',0) AS acquired");if(Number(lock?.acquired)!==1)return;locked=true;
   // A stopped worker may have committed an appointment just before losing its
   // lease. Preserve receipts and require review, never blindly repeat a booking.
   await executor.execute("UPDATE appointment_booking_jobs SET status='failed',error_message='Booking was interrupted. Review saved sessions before submitting more dates.',lease_token=NULL,lease_until=NULL WHERE status='processing' AND lease_until<UTC_TIMESTAMP()");
   const [[row]]=await executor.execute("SELECT * FROM appointment_booking_jobs WHERE status='queued' AND phase<>'review_required' ORDER BY created_at LIMIT 1");if(!row)return;
   const token=randomUUID();await executor.execute("UPDATE appointment_booking_jobs SET status='processing',phase='preparing',lease_token=?,lease_until=DATE_ADD(UTC_TIMESTAMP(),INTERVAL 15 MINUTE) WHERE id=? AND status='queued'",[token,row.id]);
   let appointments=[],incompleteAppointmentIds=[],officeBookingRequestId=null;
   try{
    const user=await users.findById(row.created_by_user_id);if(!user||Number(user.is_active)===0||Number(user.is_archived)||user.terminated_at||['ARCHIVED','INACTIVE_EMPLOYEE','TERMINATED'].includes(user.status))throw fail(403,'The requesting staff account is no longer active.');
    const {body,operation}=decrypt(row.input_encrypted,context(row.id));let status=200,reply;
    const response={status(value){status=value;return this;},json(value){reply=value;return this;}};
    const progress=async saved=>{
     const {id,agencyId,providerUserId,startAt,endAt,sourceTimezone,modality,officeEventId,providerScheduleEventId,clinicalSessionId,businessType,serviceCode,recurrenceSeriesId,recurrenceFrequency}=saved;
     appointments.push({id,agencyId,providerUserId,startAt,endAt,sourceTimezone,modality,officeEventId,providerScheduleEventId,clinicalSessionId,businessType,serviceCode,recurrenceSeriesId,recurrenceFrequency});
     const [update]=await executor.execute("UPDATE appointment_booking_jobs SET completed_count=?,phase='scheduling',result_json=?,lease_until=DATE_ADD(UTC_TIMESTAMP(),INTERVAL 15 MINUTE) WHERE id=? AND lease_token=? AND status='processing'",[appointments.length,JSON.stringify({appointments}),row.id,token]);if(!update.affectedRows)throw fail(409,'The booking job changed. Review saved sessions.');
    };
    await (operation==='office_request'?officeBook:book)({user,params:{},body,onAppointmentBooked:progress},response,error=>{throw error;});
    if(operation==='office_request'){
     officeBookingRequestId=reply?.request?.id||reply?.officeBookingRequestId||null;
     // Read canonical receipts even when office approval saved only part of a series.
     const saved=await officeAppointments(officeBookingRequestId,row.agency_id,row.provider_user_id,reply?.appointmentIds||reply?.appointments?.map(a=>a.id)||(reply?.appointment?.id?[reply.appointment.id]:[]));
     for(const appointment of saved)if(!appointments.some(a=>a.id===appointment.id))await progress(appointment);
     if(status<400&&(officeBookingRequestId||appointments.length))reply={appointment:appointments[0],appointments,officeBookingRequestId,
       officeRequestPending:reply?.pendingApproval===true,officeRequestSaved:true};
    }
    const reviewCode=reply?.error?.code;
    if(status===409&&!appointments.length&&!reply?.createdAppointmentIds?.length&&['REVIEW_BOOKING_CONFLICTS','SAME_DAY_SERVICE_WARNING','REVIEW_GROUP_SUPERVISION_OVERLAP'].includes(reviewCode)){
     // Only pre-save reviews may resume. A partial booking is never repeated.
     const review={code:reviewCode,token:randomUUID(),sourceReview:reply.error.review||null,message:reply.error.message,
       canBookAvailable:reply.error.canBookAvailable===true,canOverlap:reply.error.canOverlap===true,
       conflicts:reply.error.conflicts||[],dates:reply.error.dates||[],
       warnings:(reply.warnings||[]).map(w=>({date:w.date,serviceCode:w.serviceCode}))};
     await executor.execute("UPDATE appointment_booking_jobs SET status='queued',phase='review_required',result_json=?,lease_token=NULL,lease_until=NULL WHERE id=? AND lease_token=?",[JSON.stringify({appointments:[],review}),row.id,token]);
     return;
    }
    if(status>=400||(!reply?.appointment?.id && !(operation==='office_request'&&reply?.officeBookingRequestId))){incompleteAppointmentIds=(reply?.createdAppointmentIds||[]).map(Number).filter(id=>id>0&&!appointments.some(a=>Number(a.id)===id));throw fail(status,reply?.error?.message||'Review the remaining dates before booking again.');}
    const result={...reply,appointments:reply.appointments||appointments};delete result.appointment;
    if(operation!=='office_request'&&body.officeRequest){
      try{
        const {createOfficeBookingRequest}=await import('../controllers/officeSchedule.controller.js');let officeStatus=200,officeReply;
        const officeResponse={status(value){officeStatus=value;return this;},json(value){officeReply=value;return this;}};
        await createOfficeBookingRequest({user,params:{},body:{...body.officeRequest,agencyId:row.agency_id,requestedProviderId:row.provider_user_id,
          appointmentId:reply.recurrenceSeriesId?undefined:reply.appointment.id,appointmentSeriesId:reply.recurrenceSeriesId||undefined}},officeResponse,e=>{throw e;});
        if(officeStatus>=400)throw Error();result.officeRequestSaved=true;
      }catch{result.officeRequestError='Your sessions are saved. The office request needs review before you submit another room request.';}
    }
    await executor.execute("UPDATE appointment_booking_jobs SET status='completed',phase='complete',completed_count=?,total_count=?,result_json=?,lease_token=NULL,lease_until=NULL WHERE id=? AND lease_token=?",[appointments.length,appointments.length,JSON.stringify(result),row.id,token]);
   }catch(error){
    await executor.execute("UPDATE appointment_booking_jobs SET status='failed',error_message=?,result_json=?,lease_token=NULL,lease_until=NULL WHERE id=? AND lease_token=?",[(error.status&&error.status<500?error.message:'Booking could not finish. Review saved sessions and remaining dates before submitting again.').slice(0,500),JSON.stringify({appointments,incompleteAppointmentIds,...(officeBookingRequestId?{officeBookingRequestId}:{})}),row.id,token]);
   }
  }finally{try{if(locked)await executor.execute("SELECT RELEASE_LOCK('appointment_booking_worker')");}finally{executor.release();}}
 }
 return {queue,list,existing,review,processPending};
}
export const appointmentBookingJobs=createAppointmentBookingJobs();
