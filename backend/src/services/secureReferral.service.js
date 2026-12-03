import crypto from 'node:crypto';
import pool from '../config/database.js';
import config from '../config/config.js';
import Encryption from './documentEncryption.service.js';
import {getPublicCareConfig} from './publicCareReferral.service.js';
import {verifyRecaptchaV3} from './captcha.service.js';
import {assertInboundFaxIntakeAccess} from './faxIntakeAccess.service.js';
import {scanSessionMaterial} from './sessionMaterialScan.service.js';
import {sendSecureReferralInvitation} from './secureReferralDelivery.service.js';
import {queueSecureReferralScan} from './secureReferralScanJob.service.js';
import {SECURE_REFERRAL_SITES,REFERRAL_CONSENT_VERSION,referralFail as fail,referralDigest as digest,referralUuid,referralAad,referralText,validateSecureReferral,referralConsentText} from './secureReferralPolicy.js';

export function createSecureReferralService(overrides={}){
 const deps={db:pool,encryption:Encryption,careConfig:getPublicCareConfig,captcha:verifyRecaptchaV3,access:assertInboundFaxIntakeAccess,scan:scanSessionMaterial,queueScan:queueSecureReferralScan,send:sendSecureReferralInvitation,now:()=>new Date(),...overrides};
 const unpack=value=>typeof value==='string'?JSON.parse(value):value;
 async function decode(row){return JSON.parse((await deps.encryption.decryptBuffer({...unpack(row.encryption_metadata),encryptedBuffer:row.payload_encrypted,aad:referralAad(row)})).toString());}
 async function encode(row,value){const {encryptedBuffer,...metadata}=await deps.encryption.encryptBuffer(Buffer.from(JSON.stringify(value)),{aad:referralAad(row)});return [encryptedBuffer,JSON.stringify(metadata)];}
 const event=(db,row,type,userId=null)=>db.execute('INSERT INTO secure_referral_events(referral_id,agency_id,actor_kind,actor_user_id,event_type) VALUES(?,?,?,?,?)',[row.id,row.agency_id,userId?'intake_staff':type==='submitted'?'public_referrer':'public_recipient',userId,type]);
 function origin(req){let url;try{url=new URL(req.get('origin'));}catch{throw fail('Open the form in AuricWell.',403);}if(url.origin==='https://auricwell.com')return;if(config.nodeEnv!=='production'&&['localhost','127.0.0.1'].includes(url.hostname))return;throw fail('Open the form in AuricWell.',403);}
 async function context(slug,req){if(!SECURE_REFERRAL_SITES[slug])throw fail('Referral page not found.',404);const care=await deps.careConfig(slug,req);if(!care.agency)throw fail('The receiving practice is unavailable.',503);return care;}
 async function publicConfig(slug,req){const care=await context(slug,req);let ready=false;try{await deps.db.execute('SELECT id FROM secure_referral_requests LIMIT 0');ready=true;}catch{}
  return {agency:care.agency,services:care.services,captcha:care.captcha,referralAvailable:care.referralAvailable&&ready,site:SECURE_REFERRAL_SITES[slug],consentVersion:REFERRAL_CONSENT_VERSION};}
 async function staffRow(id,user,{lock=false,db=deps.db}={}){
  if(!referralUuid(id))throw fail('Referral not found.',404);
  const [[row]]=await db.execute(`SELECT * FROM secure_referral_requests WHERE id=?${lock?' FOR UPDATE':''}`,[id]);
  if(!row)throw fail('Referral not found.',404);
  if(user.scopedAgencyId&&Number(user.scopedAgencyId)!==Number(row.agency_id))throw fail('Referral not available in this agency.',403);
  await deps.access(user.id,row.agency_id,db);return row;
 }
 async function ticket(db,row){
  if(row.ticket_id)return;
  const [created]=await db.execute(`INSERT INTO support_tickets(school_organization_id,agency_id,created_by_user_id,created_by_source_key,subject,question,status,source_channel,topic,source_website_slug)
   VALUES(?,?,NULL,'public_care_referral','Secure referral — permission review',?,'open','public_web','general',?)`,[row.agency_id,row.agency_id,`Open /admin/secure-referrals/${row.website_slug}/${row.id} to review this private referral.`,row.website_slug]);
  await db.execute('UPDATE secure_referral_requests SET ticket_id=? WHERE id=?',[created.insertId,row.id]);
 }
 async function deliver(row,value){
  if(row.status!=='awaiting_signature')return row.delivery_state;
  const [claimed]=await deps.db.execute("UPDATE secure_referral_requests SET delivery_state='sending' WHERE id=? AND delivery_state IN ('pending','failed') AND status='awaiting_signature'",[row.id]);
  if(!claimed.affectedRows)return row.delivery_state;
  let delivery;try{delivery=await deps.send({row,answers:value.answers,token:value.inviteToken});}catch{delivery={state:'unknown'};}
  const state=['sent','queued','failed'].includes(delivery?.state)?delivery.state:'unknown';
  await deps.db.execute('UPDATE secure_referral_requests SET delivery_state=?,delivery_reference=? WHERE id=?',[state,delivery?.reference||null,row.id]);return state;
 }
 const receipt=(row,deliveryState)=>({ok:true,reference:row.id,status:row.status,deliveryState:deliveryState||row.delivery_state});
 async function submit(slug,input,req){
  origin(req);const answers=validateSecureReferral(input),key=req.get('idempotency-key');
  if(!referralUuid(key))throw fail('Refresh the form before submitting.');
  const care=await context(slug,req);if(!care.referralAvailable)throw fail('Secure referrals are temporarily unavailable. Use the displayed fax number.',503);
  if(answers.service!=='not_sure'&&!care.services.some(row=>row.key===answers.service))throw fail('Choose a service offered by this practice.');
  const proof=await deps.captcha({token:input.captchaToken,expectedAction:'public_care_referral',remoteip:req.ip,userAgent:req.get('user-agent')});
  if(!proof.ok||proof.action!=='public_care_referral'||!Number.isFinite(proof.score)||proof.score<Math.max(.3,Number(config.recaptcha?.minScore)||.3))throw fail('Human verification could not be confirmed. Try again.');
  const agencyId=Number(care.agency.id),keyDigest=digest(key);
  const [prior]=await deps.db.execute('SELECT * FROM secure_referral_requests WHERE agency_id=? AND idempotency_digest=?',[agencyId,keyDigest]);
  if(prior[0]){const saved=await decode(prior[0]);if(saved.submissionHash!==digest(JSON.stringify(answers)).toString('hex'))throw fail('These retry answers changed. Start a new referral.',409);
   // The referrer may confirm submission/delivery, never poll the client’s decision or care status.
   return receipt({...prior[0],status:saved.answers.consentPath==='existing_roi'?'roi_review':'awaiting_signature'},await deliver(prior[0],saved));}
  const token=crypto.randomBytes(32).toString('hex'),row={id:crypto.randomUUID(),agency_id:agencyId,website_slug:slug,status:answers.consentPath==='existing_roi'?'roi_review':'awaiting_signature'};
  const expires=new Date(+deps.now()+14*86400000),value={answers,agencyName:care.agency.name,submissionHash:digest(JSON.stringify(answers)).toString('hex'),receivedAt:deps.now().toISOString(),inviteToken:row.status==='awaiting_signature'?token:null,consentVersion:REFERRAL_CONSENT_VERSION};
  const encoded=await encode(row,value),db=await deps.db.getConnection();
  try{await db.beginTransaction();await db.execute(`INSERT INTO secure_referral_requests(id,agency_id,website_slug,status,payload_encrypted,encryption_metadata,idempotency_digest,token_digest,expires_at,delivery_state)
    VALUES(?,?,?,?,?,?,?,?,?,?)`,[row.id,agencyId,slug,row.status,...encoded,keyDigest,row.status==='awaiting_signature'?digest(token):null,expires,row.status==='awaiting_signature'?'pending':'not_required']);
   await event(db,row,'submitted');if(row.status==='roi_review')await ticket(db,row);await db.commit();
  }catch(error){await db.rollback();if(error.code==='ER_DUP_ENTRY')throw fail('This submission is being saved. Retry with the same answers.',409);throw error;}finally{db.release();}
  return receipt(row,row.status==='awaiting_signature'?await deliver(row,value):'not_required');
 }
 async function tokenRow(token,db=deps.db,lock=false){
  if(!/^[a-f0-9]{64}$/.test(String(token||'')))throw fail('This private link is unavailable or expired.',410);
  const [[row]]=await db.execute(`SELECT * FROM secure_referral_requests WHERE token_digest=?${lock?' FOR UPDATE':''}`,[digest(token)]);
  if(!row||row.status!=='awaiting_signature'||+new Date(row.expires_at)<=+deps.now())throw fail('This private link is unavailable or expired.',410);
  return row;
 }
 function signingDocument(row,value){const expiresOn=new Date(row.expires_at).toISOString().slice(0,10);return {reference:row.id,agencyName:value.agencyName,personName:value.answers.personName,contactName:value.answers.contactName,referrerName:value.answers.referrerName,referrerOrganization:value.answers.referrerOrganization,service:value.answers.service,expiresOn,consentVersion:REFERRAL_CONSENT_VERSION,
  consentText:referralConsentText({agencyName:value.agencyName,...value.answers,expiresOn})};}
 async function review(token,req){origin(req);const row=await tokenRow(token),value=await decode(row),document=signingDocument(row,value);await event(deps.db,row,'opened');return {...document,reviewHash:digest(JSON.stringify(document)).toString('hex')};}
 async function respond(input,req){
  origin(req);const db=await deps.db.getConnection();
  try{await db.beginTransaction();const row=await tokenRow(input.token,db,true),value=await decode(row),document=signingDocument(row,value);
   if(input.reviewHash!==digest(JSON.stringify(document)).toString('hex')||input.consentVersion!==REFERRAL_CONSENT_VERSION)throw fail('Review the current request before signing.',409);
   if(!['accept','decline'].includes(input.decision))throw fail('Choose whether to sign or decline.');
   if(input.decision==='accept'){
    const signerName=referralText(input,'signerName',150,true),dateOfBirth=referralText(input,'dateOfBirth',10,true);
    const date=new Date(dateOfBirth+'T00:00:00Z');if(!/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth)||!Number.isFinite(+date)||date.toISOString().slice(0,10)!==dateOfBirth||dateOfBirth>deps.now().toISOString().slice(0,10))throw fail('Enter the client’s correct birth date.');
    if(!['self','guardian'].includes(input.signerKind)||input.authorityConfirmed!==true||input.electronicSignatureAccepted!==true)throw fail('Confirm your signing authority and agreement to sign electronically.');
    value.signature={signerName,signerKind:input.signerKind,dateOfBirth,consentText:document.consentText,consentVersion:REFERRAL_CONSENT_VERSION,reviewHash:input.reviewHash,signedAt:deps.now().toISOString(),ipHash:digest(String(req.ip||'')).toString('hex'),userAgentHash:digest(String(req.get('user-agent')||'')).toString('hex')};
    value.answers.dateOfBirth=dateOfBirth;value.answers.briefRequest=referralText(input,'briefRequest',1000);
    value.signature.authorityConfirmed=true;value.signature.electronicSignatureAccepted=true;
    value.signature.signedPayloadHash=digest(JSON.stringify({document,signature:value.signature,briefRequest:value.answers.briefRequest})).toString('hex');
   }
   delete value.inviteToken;const encoded=await encode(row,value),status=input.decision==='accept'?'permission_review':'declined';
   await db.execute('UPDATE secure_referral_requests SET status=?,token_digest=NULL,payload_encrypted=?,encryption_metadata=? WHERE id=?',[status,...encoded,row.id]);
   await event(db,row,input.decision==='accept'?'signed':'declined');if(status==='permission_review')await ticket(db,row);await db.commit();return {ok:true,status};
  }catch(error){await db.rollback();throw error;}finally{db.release();}
 }
 async function list(slug,user){const care=await context(slug);if(user.scopedAgencyId&&Number(user.scopedAgencyId)!==Number(care.agency.id))throw fail('Agency scope mismatch.',403);await deps.access(user.id,care.agency.id);
  const [items]=await deps.db.execute('SELECT id,status,delivery_state,created_at,client_id FROM secure_referral_requests WHERE agency_id=? AND website_slug=? ORDER BY created_at DESC LIMIT 100',[care.agency.id,slug]);return {agencyId:care.agency.id,agencyName:care.agency.name,items};}
 async function read(id,user){const row=await staffRow(id,user),value=await decode(row);await event(deps.db,row,'staff_viewed',user.id);const {roiPdf,...answers}=value.answers;return {reference:id,agencyId:row.agency_id,agencyName:value.agencyName,status:row.status,deliveryState:row.delivery_state,deliveryReference:row.delivery_reference,answers,signature:value.signature||null,receivedAt:value.receivedAt,entryId:row.entry_id,clientId:row.client_id};}
 async function lookup(id,input,user){const row=await staffRow(id,user),value=await decode(row),search=referralText(input,'search',100)||value.answers.personName,referrerSearch=referralText(input,'referrerSearch',100)||value.answers.referrerOrganization;
  const [clients]=await deps.db.execute("SELECT id,full_name,date_of_birth,status FROM clients WHERE agency_id=? AND status<>'ARCHIVED' AND full_name LIKE ? ORDER BY full_name,id LIMIT 30",[row.agency_id,`%${search}%`]);
  const [referrers]=await deps.db.execute("SELECT id,name,organization_name,email FROM referral_directory_entries WHERE agency_id=? AND is_active=1 AND approval_status='approved' AND (name LIKE ? OR organization_name LIKE ?) ORDER BY name,id LIMIT 50",[row.agency_id,`%${referrerSearch}%`,`%${referrerSearch}%`]);return {clients,referrers};}
 async function scanRoi(id,user){const row=await staffRow(id,user);if(row.status!=='roi_review')throw fail('This referral is not waiting for ROI review.',409);const value=await decode(row);if(!value.answers.roiPdf)throw fail('No ROI is attached.',404);
  if(value.answers.roiScan==='clean'||value.answers.roiScan==='infected')return {status:value.answers.roiScan};
  const lease=Number(String(value.answers.roiScanMarker||'').split(':')[1]);if(lease&&+deps.now()-lease<10*60000)return {status:'pending'};
  const result=await deps.scan(Buffer.from(value.answers.roiPdf,'base64'));value.answers.roiScan=['clean','infected'].includes(result?.status)?result.status:'pending';
  if(value.answers.roiScan==='pending')value.answers.roiScanMarker=`secure_roi_scan:${+deps.now()}:${crypto.randomUUID()}`;
  const encoded=await encode(row,value);const [saved]=await deps.db.execute("UPDATE secure_referral_requests SET payload_encrypted=?,encryption_metadata=? WHERE id=? AND status='roi_review' AND payload_encrypted=?",[...encoded,id,row.payload_encrypted]);
  if(!saved.affectedRows)return {status:'pending'};
  await event(deps.db,row,value.answers.roiScan==='pending'?'roi_scan_requested':'roi_scanned',user.id);
  if(value.answers.roiScan==='pending')await deps.queueScan({id,marker:value.answers.roiScanMarker});
  return {status:value.answers.roiScan};}
 async function roi(id,user){const row=await staffRow(id,user),value=await decode(row);if(value.answers.roiScan!=='clean')throw fail('The ROI must pass its private file check before opening.',409);await event(deps.db,row,'roi_opened',user.id);return Buffer.from(value.answers.roiPdf,'base64');}
 async function resend(id,user){const row=await staffRow(id,user);if(row.status!=='awaiting_signature'||+new Date(row.expires_at)<=+deps.now())throw fail('This request is no longer available for sending.',409);if(!['pending','failed'].includes(row.delivery_state))throw fail('Delivery is sent, queued or uncertain. Check the communication receipt before sending another request.',409);return {deliveryState:await deliver(row,await decode(row))};}
 return {publicConfig,submit,review,respond,list,read,lookup,scanRoi,roi,resend,staffRow,decode,encode,event};
}
export const secureReferralService=createSecureReferralService();
