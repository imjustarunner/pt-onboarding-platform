import pool from '../config/database.js';
import {ageOn} from './guardianClinicalAccess.service.js';
export function personalServiceChoices(services){return services.filter(s=>s.provider_user_id || !services.some(other=>Number(other.is_active)!==0 && other.provider_user_id && other.service_kind===s.service_kind && Number(other.organization_id||0)===Number(s.organization_id||0))).sort((a,b)=>Number(b.is_active)-Number(a.is_active) || Number(!!b.provider_user_id)-Number(!!a.provider_user_id));}
import ClientGuardian from '../models/ClientGuardian.model.js';
import {guardianCareContexts,guardianServiceContext} from './clientServiceEnrollment.service.js';
import {dependentAccess,dependentError as fail} from './dependentPortalPolicy.service.js';
import {listGuardianAppointments} from './guardianAppointments.service.js';
import {guardianPlanProgress} from './guardianPlanProgress.service.js';
import {listSharedFiles} from './guardianFileShares.service.js';

export async function personalProfile(userId){
 const access=await dependentAccess(userId);
 if(!access||access.revoked_at)throw fail(403,'Your personal portal is not available.');
 const profiles=await ClientGuardian.listClientsForGuardian({guardianUserId:userId});
 const profile=profiles.find(p=>Number(p.client_id)===Number(access.client_id)&&p.relationship_type==='self'&&p.permissions_json?.dependentSelfAccess&&!ClientGuardian.isNoView(p.permissions_json));
 if(!profile)throw fail(403,'Your personal portal is not available.');
 return profile;
}
export async function personalContext(userId,input){
 const profile=await personalProfile(userId);
 const agencyId=Number(input.agencyId),serviceId=Number(input.serviceId);
 if(!Number.isSafeInteger(agencyId)||agencyId<1||!Number.isSafeInteger(serviceId)||serviceId<1)throw fail(400,'Choose one of your services.');
 const selected=await guardianServiceContext({userId,clientId:profile.client_id,agencyId,serviceId});
 return {userId,clientId:Number(profile.client_id),agencyId,serviceId,selected};
}
export async function personalOverview(userId){
 const profile=await personalProfile(userId),agencies=await guardianCareContexts(profile,userId);
 const [[independent]]=await pool.execute("SELECT client_id FROM client_portal_independence WHERE client_id=? AND user_id=? AND status='active'",[profile.client_id,userId]);
 return {independent:!!independent,privateMessagingAvailable:ageOn(profile.date_of_birth)>=13 && profile.permissions_json?.canMessage!==false,clientId:profile.client_id,client_status_key:profile.client_status_key,status:profile.status,name:profile.full_name||profile.initials,schoolName:profile.organization_type==='school'?profile.organization_name:null,
  agencies:agencies.map(a=>({id:a.agency_id,name:a.agency_name,slug:a.agency_slug,logo:a.agency_logo_url,portalAccess:a.portal_access,services:personalServiceChoices(a.services).map(s=>({id:s.id,label:s.label,kind:s.service_kind,providerName:s.provider_name,provider_user_id:s.provider_user_id,is_active:s.is_active,service_status:s.service_status,portal_status:s.portal_status,portal_status_label:s.portal_status_label,portal_limited:s.portal_limited,ended_at:s.ended_at,closure_reason:s.closure_reason,client_end_reason:s.client_end_reason}))}))};
}
export async function personalAppointments(userId,input){
 const context=await personalContext(userId,input);
 return (await listGuardianAppointments(context)).map(a=>({id:a.id,startAt:a.startAt,endAt:a.endAt,timeZone:a.timeZone||'America/Denver',providerName:a.providerName,status:a.status,modality:a.modality,joinUrl:a.joinUrl||null,secureCommentsAvailable:a.secureCommentsAvailable===true}));
}
export async function personalPlan(userId,input){
 const context=await personalContext(userId,input);
 try{
  const data=await guardianPlanProgress(context);
  // A personal portal never returns family ratings, signer identities or history.
  return {hasActivePlan:data.hasActivePlan,plan:data.plan?{title:data.plan.title,prescribedFrequency:data.plan.prescribedFrequency}:null,
   goals:(data.goals||[]).map(g=>({id:g.id,goalText:g.goalText,objectives:(g.objectives||[]).map(o=>({id:o.id,objectiveText:o.objectiveText,scaleCurrent:o.scaleCurrent,scaleTarget:o.scaleTarget}))}))};
 }catch(e){if(e.status===403)return {sharingPending:true,hasActivePlan:false,goals:[]};throw e;}
}
export async function personalDocuments(userId,input){
 const context=await personalContext(userId,input);
 try{return {files:await listSharedFiles(userId,context.clientId,context)};}catch(e){if(e.status===403)return {files:[],sharingPending:true};throw e;}
}
