import {canManageOthersSchedule} from './scheduleSummaryPrivacy.service.js';
import {randomUUID,createHash} from 'node:crypto';
import pool from '../config/database.js';import User from '../models/User.model.js';
import {encryptFamilyBilling,decryptFamilyBilling} from './familyBillingEncryption.service.js';
const parse=v=>typeof v==='string'?JSON.parse(v):v;
const context=id=>`appointment-booking:${id}`;
const describe=row=>({id:row.id,kind:'appointment_booking',status:row.status,phase:row.phase,completed:Number(row.completed_count),total:Number(row.total_count),error:row.error_message||null,result:parse(row.result_json)||null});
const fail=(status,message)=>Object.assign(new Error(message),{status});
export function createAppointmentBookingJobs({db=pool,users=User,encrypt=encryptFamilyBilling,decrypt=decryptFamilyBilling,book=async(req,res,next)=>(await import('../controllers/appointment.controller.js')).createAppointmentHandler(req,res,next)}={}){
 async function existing(user,body){
  if(!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(body.clientRequestId||''))throw fail(400,'A unique booking request ID is required.');
  const [[row]]=await db.execute('SELECT * FROM appointment_booking_jobs WHERE created_by_user_id=? AND request_id=?',[user.id,body.clientRequestId]);
  if(!row)return null;
  const input={...body,backgroundBooking:false};delete input.clientRequestId;
  if(decrypt(row.input_encrypted,context(row.id)).digest!==createHash('sha256').update(JSON.stringify(input)).digest('hex'))throw fail(409,'This booking request changed. Start a new reviewed booking.');
  return {ok:true,kind:'booking_job',job:describe(row)};
 }
 async function queue(user,body,total){
  if(!['admin','super_admin','superadmin','agency_admin','backoffice_admin','staff','support','scheduler','front_desk','provider','provider_plus','intern','intern_plus','supervisor','clinical_practice_assistant','schedule_manager','assistant_admin'].includes(user.role))throw fail(403,'Staff scheduling access is required.');
  if(!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(body.clientRequestId||''))throw fail(400,'A unique booking request ID is required.');
  const input={...body,backgroundBooking:false};delete input.clientRequestId;
  const digest=createHash('sha256').update(JSON.stringify(input)).digest('hex');
  const [[prior]]=await db.execute('SELECT * FROM appointment_booking_jobs WHERE created_by_user_id=? AND request_id=?',[user.id,body.clientRequestId]);
  if(prior){const original=decrypt(prior.input_encrypted,context(prior.id));if(original.digest!==digest)throw fail(409,'This booking request changed. Start a new reviewed booking.');return {ok:true,kind:'booking_job',job:describe(prior)};}
  const id=randomUUID();
  await db.execute(`INSERT INTO appointment_booking_jobs(id,request_id,agency_id,provider_user_id,created_by_user_id,total_count,input_encrypted) VALUES (?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE id=id`,[id,body.clientRequestId,body.agencyId,body.providerUserId||user.id,user.id,total,encrypt({body:input,digest},context(id))]);
  const [[row]]=await db.execute('SELECT * FROM appointment_booking_jobs WHERE created_by_user_id=? AND request_id=?',[user.id,body.clientRequestId]);
  if(decrypt(row.input_encrypted,context(row.id)).digest!==digest)throw fail(409,'This booking request changed. Review the existing job.');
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
 async function processPending(){
  const executor=await db.getConnection();let locked=false;
  try{
   const [[lock]]=await executor.execute("SELECT GET_LOCK('appointment_booking_worker',0) AS acquired");if(Number(lock?.acquired)!==1)return;locked=true;
   // A stopped worker may have committed an appointment just before losing its
   // lease. Preserve receipts and require review, never blindly repeat a booking.
   await executor.execute("UPDATE appointment_booking_jobs SET status='failed',error_message='Booking was interrupted. Review saved sessions before submitting more dates.',lease_token=NULL,lease_until=NULL WHERE status='processing' AND lease_until<UTC_TIMESTAMP()");
   const [[row]]=await executor.execute("SELECT * FROM appointment_booking_jobs WHERE status='queued' ORDER BY created_at LIMIT 1");if(!row)return;
   const token=randomUUID();await executor.execute("UPDATE appointment_booking_jobs SET status='processing',phase='preparing',lease_token=?,lease_until=DATE_ADD(UTC_TIMESTAMP(),INTERVAL 15 MINUTE) WHERE id=? AND status='queued'",[token,row.id]);
   let appointments=[],incompleteAppointmentIds=[];
   try{
    const user=await users.findById(row.created_by_user_id);if(!user||Number(user.is_active)===0||Number(user.is_archived)||user.terminated_at||['ARCHIVED','INACTIVE_EMPLOYEE','TERMINATED'].includes(user.status))throw fail(403,'The requesting staff account is no longer active.');
    const {body}=decrypt(row.input_encrypted,context(row.id));let status=200,reply;
    const response={status(value){status=value;return this;},json(value){reply=value;return this;}};
    const progress=async saved=>{
     const {id,agencyId,providerUserId,startAt,endAt,sourceTimezone,modality,officeEventId,providerScheduleEventId,clinicalSessionId,businessType,serviceCode,recurrenceSeriesId,recurrenceFrequency}=saved;
     appointments.push({id,agencyId,providerUserId,startAt,endAt,sourceTimezone,modality,officeEventId,providerScheduleEventId,clinicalSessionId,businessType,serviceCode,recurrenceSeriesId,recurrenceFrequency});
     const [update]=await executor.execute("UPDATE appointment_booking_jobs SET completed_count=?,phase='scheduling',result_json=?,lease_until=DATE_ADD(UTC_TIMESTAMP(),INTERVAL 15 MINUTE) WHERE id=? AND lease_token=? AND status='processing'",[appointments.length,JSON.stringify({appointments}),row.id,token]);if(!update.affectedRows)throw fail(409,'The booking job changed. Review saved sessions.');
    };
    await book({user,params:{},body,onAppointmentBooked:progress},response,error=>{throw error;});
    if(status>=400||!reply?.appointment?.id){incompleteAppointmentIds=(reply?.createdAppointmentIds||[]).map(Number).filter(id=>id>0&&!appointments.some(a=>Number(a.id)===id));throw fail(status,reply?.error?.message||'Review the remaining dates before booking again.');}
    const result={...reply,appointments:reply.appointments||appointments};delete result.appointment;
    if(body.officeRequest){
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
    await executor.execute("UPDATE appointment_booking_jobs SET status='failed',error_message=?,result_json=?,lease_token=NULL,lease_until=NULL WHERE id=? AND lease_token=?",[(error.status&&error.status<500?error.message:'Booking could not finish. Review saved sessions and remaining dates before submitting again.').slice(0,500),JSON.stringify({appointments,incompleteAppointmentIds}),row.id,token]);
   }
  }finally{try{if(locked)await executor.execute("SELECT RELEASE_LOCK('appointment_booking_worker')");}finally{executor.release();}}
 }
 return {queue,list,existing,processPending};
}
export const appointmentBookingJobs=createAppointmentBookingJobs();
