import crypto from 'node:crypto';
import pool from '../config/database.js';
import config from '../config/config.js';
import Agency from '../models/Agency.model.js';
import DocumentEncryptionService from './documentEncryption.service.js';
import {getPublicCareEnrollmentCatalog} from './adaptiveIntake.service.js';
import {verifyRecaptchaV3} from './captcha.service.js';
import {faxReferralRoutes} from './faxReferralPolicy.js';
import {assertInboundFaxIntakeAccess} from './faxIntake.service.js';

export const CARE_SITE_SLUGS=Object.freeze(['itsco','nlu','tisi','rise','mh4kidz','kimi']);
export const REFERRAL_ATTESTATION_VERSION='2026-11-28';
export const REFERRAL_ATTESTATIONS=Object.freeze({
 authority:'I have the authority and any permission required to share this information for a service referral. I understand that additional authorizations may be required before records can be shared.',
 review:'I have included only information needed for this referral. I understand that this request will be reviewed and does not confirm an appointment, establish treatment consent or grant access to a client record.'
});
export const REFERRAL_CAPTCHA_ACTION='public_care_referral';
const fail=(message,status=400)=>Object.assign(new Error(message),{status,safe:true});
const isUuid=value=>typeof value==='string' && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(value);
const aad=(id,agencyId,slug)=>JSON.stringify({purpose:'public_care_referral',id,agencyId:Number(agencyId),website:slug});
const keyDigest=value=>crypto.createHash('sha256').update(value).digest();
const allowedServices=new Set(['counseling','tutoring','learning','coaching','consulting','evaluation']);

export function validatePublicReferral(input={}) {
 const text=(key,max,required=false)=>{
  const raw=input[key];
  if(raw!=null && typeof raw!=='string')throw fail('Check the referral fields and try again.');
  const value=String(raw||'').trim();
  if(value.length>max || (required&&!value))throw fail('Complete the required fields and keep the information within the displayed limits.');
  return value;
 };
 if(input.attestationVersion!==REFERRAL_ATTESTATION_VERSION)throw fail('The referral attestations changed. Refresh the page and review them before sending.',409);
 const payload={referrerName:text('referrerName',150,true),referrerRole:text('referrerRole',40,true),referrerOrganization:text('referrerOrganization',160),referrerEmail:text('referrerEmail',254),referrerPhone:text('referrerPhone',40),personName:text('personName',150,true),dateOfBirth:text('dateOfBirth',10),contactName:text('contactName',150),contactEmail:text('contactEmail',254),contactPhone:text('contactPhone',40),service:text('service',40,true),contactPermission:text('contactPermission',40,true),briefRequest:text('briefRequest',1000)};
 if(!['self','parent_guardian','care_professional','school_professional','other_authorized'].includes(payload.referrerRole))throw fail('Choose your relationship to the person referred.');
 if(!payload.referrerEmail&&!payload.referrerPhone)throw fail('Provide your email or callback number.');
 for(const value of [payload.referrerEmail,payload.contactEmail])if(value&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value))throw fail('Check the email address.');
 for(const value of [payload.referrerPhone,payload.contactPhone])if(value&&value.replace(/\D/g,'').length<7)throw fail('Check the callback number.');
 if(payload.dateOfBirth){const date=new Date(payload.dateOfBirth+'T12:00:00Z');if(!/^\d{4}-\d{2}-\d{2}$/.test(payload.dateOfBirth)||!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==payload.dateOfBirth||payload.dateOfBirth>new Date().toISOString().slice(0,10))throw fail('Check the date of birth.');}
 if(!allowedServices.has(payload.service)&&payload.service!=='not_sure')throw fail('Choose a listed service or Not sure.');
 if(!['may_contact','representative_contact','contact_referrer_first'].includes(payload.contactPermission))throw fail('Tell us who may be contacted about this referral.');
 if(input.authorityAttested!==true||input.reviewAttested!==true)throw fail('Review and confirm both referral attestations.');
 return {...payload,authorityAttested:true,reviewAttested:true,attestationVersion:REFERRAL_ATTESTATION_VERSION};
}

async function careContext(slug,req) {
 if(!CARE_SITE_SLUGS.includes(slug))throw fail('This organization does not have a public care entry page.',404);
 const intake=await getPublicCareEnrollmentCatalog(slug);
 if(!intake?.agency?.id)return {slug,agency:null,intake:null,services:[]};
 const agency=await Agency.findById(intake.agency.id);
 if(!agency||Number(agency.is_active)!==1||Number(agency.is_archived)===1||!['agency','clinical','life_coach','consultant','tutoring','learning'].includes(String(agency.organization_type||'agency').toLowerCase()))return {slug,agency:null,intake:null,services:[]};
 const [published]=await pool.execute('SELECT service_type, display_name, intro_blurb FROM agency_public_service_types WHERE agency_id=? AND is_enabled=1 ORDER BY sort_order, service_type',[agency.id]);
 const services=new Map();
 for(const item of intake.intakeServices||[])if(allowedServices.has(item.serviceType))services.set(item.serviceType,{key:item.serviceType,label:String(item.displayName||item.serviceType),description:String(item.introBlurb||''),enrollPath:`/join/${encodeURIComponent(agency.slug||slug)}/${item.serviceType}`});
 for(const item of published||[])if(allowedServices.has(item.service_type)&&!services.has(item.service_type))services.set(item.service_type,{key:item.service_type,label:String(item.display_name||item.service_type),description:String(item.intro_blurb||''),enrollPath:null});
 return {slug,agency,intake,services:[...services.values()]};
}
const captchaSettings=()=>({siteKey:String(config.recaptcha?.siteKey||process.env.RECAPTCHA_SITE_KEY||'').trim(),enterprise:!!config.recaptcha?.enterpriseApiKey,configured:!!(config.recaptcha?.secretKey||config.recaptcha?.enterpriseApiKey||process.env.RECAPTCHA_SECRET_KEY)});
async function schemaReady(){try{await pool.execute('SELECT id FROM public_care_referrals LIMIT 0');return true;}catch{return false;}}
function referralFax(slug,agency){if(!agency)return null;const line=[...faxReferralRoutes()].find(([,owner])=>owner===slug);return line?{number:line[0],hipaaProtected:true}:null;}
export async function getPublicCareConfig(slug,req) {
 const context=await careContext(slug,req),captcha=captchaSettings();
 return {agency:context.agency?{id:Number(context.agency.id),name:context.intake.agency.name,slug:context.agency.slug||slug}:null,services:context.services,referralAvailable:!!(context.agency&&context.services.length&&DocumentEncryptionService.isConfigured()&&captcha.siteKey&&captcha.configured&&await schemaReady()),fax:referralFax(slug,context.agency),captcha:{siteKey:captcha.siteKey||null,enterprise:captcha.enterprise,action:REFERRAL_CAPTCHA_ACTION},attestations:REFERRAL_ATTESTATIONS,attestationVersion:REFERRAL_ATTESTATION_VERSION};
}

function assertOrigin(req,slug) {
 const origin=String(req?.get?.('origin')||'');
 const siteHosts={itsco:'itsco.health',nlu:'nextleveluplcc.com',tisi:'theinnerstrengthinstitute.com',rise:'risereviveco.com',mh4kidz:'mh4kidz.org',kimi:'kimicain.com'};
 const domains=[siteHosts[slug],'plottwisthq.com'];
 let url;try{url=new URL(origin);}catch{throw fail('Open the referral form on the organization website and try again.',403);}
 const host=url.hostname.replace(/^www\./,'').replace(/^app\./,'');
 if(url.protocol==='https:'&&domains.includes(host))return;
 if(config.nodeEnv!=='production'&&['localhost','127.0.0.1'].includes(url.hostname))return;
 throw fail('Open the referral form on the organization website and try again.',403);
}
async function decrypt(row){const meta=typeof row.encryption_metadata==='string'?JSON.parse(row.encryption_metadata):row.encryption_metadata;const value=await DocumentEncryptionService.decryptBuffer({...meta,encryptedBuffer:row.payload_encrypted,aad:aad(row.id,row.agency_id,row.website_slug)});return JSON.parse(value.toString());}
const receipt=row=>({ok:true,reference:row.id,status:'received'});
async function existingReceipt(db,agencyId,slug,digest,payload){
 const [rows]=await db.execute('SELECT id,agency_id,website_slug,payload_encrypted,encryption_metadata FROM public_care_referrals WHERE agency_id=? AND website_slug=? AND idempotency_digest=?',[agencyId,slug,digest]);
 if(!rows[0])return null;
 const original=await decrypt(rows[0]);
 if(JSON.stringify(original.answers)!==JSON.stringify(payload))throw fail('This retry belongs to different answers. Start a new referral request before sending changed information.',409);
 return receipt(rows[0]);
}
export async function submitPublicCareReferral(slug,input,req) {
 assertOrigin(req,slug);
 if(input?.websiteTrap)throw fail('Unable to accept this referral request.');
 const payload=validatePublicReferral(input),key=String(req?.get?.('idempotency-key')||'');
 if(!isUuid(key))throw fail('Refresh the form before submitting this referral.');
 const context=await careContext(slug,req),captcha=captchaSettings();
 if(!context.agency||!context.services.length||!DocumentEncryptionService.isConfigured()||!captcha.siteKey||!captcha.configured)throw fail('Online referral submission is temporarily unavailable. Use the contact options on this page.',503);
 if(payload.service!=='not_sure'&&!context.services.some(item=>item.key===payload.service))throw fail('This service is not listed for this organization. Choose Not sure or refresh the page.');
 const verification=await verifyRecaptchaV3({token:input.captchaToken,expectedAction:REFERRAL_CAPTCHA_ACTION,remoteip:req?.ip,userAgent:req?.get?.('user-agent')});
 const scoreSetting=Number(config.recaptcha?.minScore??0.3);
 const minScore=Number.isFinite(scoreSetting)&&scoreSetting>=0&&scoreSetting<=1?scoreSetting:0.5;
 if(!verification.ok||verification.action!==REFERRAL_CAPTCHA_ACTION||!Number.isFinite(verification.score)||verification.score<minScore)throw fail('Human verification could not be confirmed. Please try again.',400);
 const digest=keyDigest(key),agencyId=Number(context.agency.id);
 const original=await existingReceipt(pool,agencyId,slug,digest,payload);if(original)return original;
 const id=crypto.randomUUID();
 const encrypted=await DocumentEncryptionService.encryptBuffer(Buffer.from(JSON.stringify({answers:payload,attestationVersion:REFERRAL_ATTESTATION_VERSION,attestations:REFERRAL_ATTESTATIONS,receivedAt:new Date().toISOString(),submitterKind:'public_visitor'})),{aad:aad(id,agencyId,slug)});
 const {encryptedBuffer,...metadata}=encrypted;
 const db=await pool.getConnection();
 try{
  await db.beginTransaction();
  await db.execute('INSERT INTO public_care_referrals (id,agency_id,website_slug,idempotency_digest,payload_encrypted,encryption_metadata) VALUES (?,?,?,?,?,?)',[id,agencyId,slug,digest,encryptedBuffer,JSON.stringify(metadata)]);
  // Ticket metadata contains no patient or referrer details; those stay in the
  // KMS-encrypted referral and require the existing agency intake authorization.
  const [ticket]=await db.execute(`INSERT INTO support_tickets (school_organization_id,agency_id,created_by_user_id,created_by_source_key,subject,question,status,source_channel,topic,source_website_slug) VALUES (?,?,NULL,'public_care_referral','Website referral — intake review','A website referral is ready for private intake review.','open','public_web','general',?)`,[agencyId,agencyId,slug]);
  await db.execute('UPDATE public_care_referrals SET ticket_id=? WHERE id=? AND agency_id=?',[ticket.insertId,id,agencyId]);
  await db.execute('UPDATE support_tickets SET question=? WHERE id=? AND agency_id=?',[`A website referral is ready for private intake review. Open /admin/website-referrals/${slug}/${id}`,ticket.insertId,agencyId]);
  await db.commit();return receipt({id});
 }catch(error){await db.rollback();if(error.code==='ER_DUP_ENTRY'){const duplicate=await existingReceipt(pool,agencyId,slug,digest,payload);if(duplicate)return duplicate;}throw error;}
 finally{db.release();}
}
export async function readPublicCareReferral(slug,id,userId) {
 if(!isUuid(id))throw fail('Referral not found.',404);
 const context=await careContext(slug);
 if(!context.agency)throw fail('Referral not found.',404);
 await assertInboundFaxIntakeAccess(userId,context.agency.id);
 const [rows]=await pool.execute('SELECT * FROM public_care_referrals WHERE id=? AND agency_id=? AND website_slug=?',[id,context.agency.id,slug]);
 if(!rows[0])throw fail('Referral not found.',404);
 const value=await decrypt(rows[0]);
 await pool.execute('INSERT INTO public_care_referral_access (referral_id,agency_id,user_id) VALUES (?,?,?)',[id,context.agency.id,userId]);
 return {reference:id,agencyName:context.intake.agency.name,ticketId:rows[0].ticket_id,...value};
}
