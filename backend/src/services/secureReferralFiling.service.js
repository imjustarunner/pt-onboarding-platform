import pool from '../config/database.js';
import Client from '../models/Client.model.js';
import Storage from './storage.service.js';
import Encryption from './documentEncryption.service.js';
import DocumentSigning from './documentSigning.service.js';
import {encryptDemographicsPayload} from './demographicsImport.service.js';
import {encryptGuardianIntake} from './guardianIntakeEncryption.service.js';
import {secureReferralService} from './secureReferral.service.js';
import {referralFail as fail,referralText,referralDigest} from './secureReferralPolicy.js';
import {fullNameMatchKey,validBirthDate,clientInitialsKeys,looksLikeInitialsOnly} from '../utils/clientNameDuplicate.js';

const escape=value=>String(value||'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
export function secureReferralArchiveHtml(value,id){
 const answers={...value.answers};delete answers.roiPdf;
 return `<!doctype html><html><meta charset="utf-8"><title>Secure referral</title><body><h1>AuricWell secure referral</h1><p>${escape(value.agencyName)} · Reference ${escape(id)}</p><dl>${Object.entries(answers).map(([key,item])=>`<dt>${escape(key)}</dt><dd>${escape(item)}</dd>`).join('')}</dl><h2>Permission evidence</h2>${value.signature?`<p>${escape(value.signature.consentText)}</p><p>Electronic signature: ${escape(value.signature.signerName)} · ${escape(value.signature.signerKind)} · ${escape(value.signature.signedAt)}</p><p>Version: ${escape(value.signature.consentVersion)} · Reviewed document hash: ${escape(value.signature.reviewHash)}</p>`:'<p>Existing ROI uploaded by referrer. Validity and signing authority reviewed by intake staff. The original ROI is attached separately.</p>'}<p>A referral is not treatment consent and does not grant the referrer medical-record access.</p></body></html>`;
}
export async function fileSecureReferral(id,input,user,overrides={}){
 const deps={db:pool,service:secureReferralService,clients:Client,storage:Storage,encryption:Encryption,demographics:encryptDemographicsPayload,guardianEncryption:encryptGuardianIntake,
  pdf:html=>DocumentSigning.convertHTMLToPDF(html,{disableFallback:true,networkIsolation:true,documentType:'secure_referral'}),...overrides};
 if(input.reviewed!==true||input.permissionReviewed!==true)throw fail('Confirm the client identity, signing authority and referral permission before filing.');
 const dateOfBirth=validBirthDate(input.verifiedDateOfBirth),fullName=referralText(input,'verifiedFullName',150,true);
 if(!dateOfBirth||dateOfBirth>new Date().toISOString().slice(0,10))throw fail('Enter a verified client birth date.');
 if(!['self','guardian'].includes(input.contactKind))throw fail('Verify whether the contact email belongs to the client or an authorized guardian.');
 const preview=await deps.service.staffRow(id,user),original=await deps.service.decode(preview);
 if(preview.status==='filed')return {ok:true,clientId:preview.client_id,entryId:preview.entry_id,reused:true};
 if(!['permission_review','roi_review'].includes(preview.status))throw fail('The referral must have signed permission or a reviewed existing ROI before intake.',409);
 if(preview.status==='permission_review'&&+new Date(preview.expires_at)<=Date.now())throw fail('The signed referral permission expired before intake. Obtain current permission before filing.',409);
 if(preview.status==='roi_review'&&original.answers.roiScan!=='clean')throw fail('The ROI must pass its private file check before filing.',409);
 const pdf=await deps.pdf(secureReferralArchiveHtml(original,id));
 const attachments=[{bytes:Buffer.from(pdf),filename:`referral-${id}.pdf`,title:original.signature?'Signed referral and permission':'Referral and reviewed ROI',type:'referral'}];
 if(original.answers.roiPdf)attachments.push({bytes:Buffer.from(original.answers.roiPdf,'base64'),filename:`referral-${id}-roi.pdf`,title:'Referral ROI reviewed by intake',type:'roi'});
 const prepared=[];
 for(const attachment of attachments){const encrypted=await deps.encryption.encryptBuffer(attachment.bytes,{aad:JSON.stringify({organizationId:Number(preview.agency_id),uploadType:'referral_packet',filename:attachment.filename})});const storagePath=`referrals/${preview.agency_id}/${attachment.filename}.enc`;const object=(await deps.storage.getGCSBucket()).file(storagePath);prepared.push({...attachment,encrypted,object,storagePath});}
 const db=await deps.db.getConnection();let commitAttempted=false;const uploaded=[];
 try{
  await db.beginTransaction();const row=await deps.service.staffRow(id,user,{lock:true,db});
  if(row.status==='filed'){await db.commit();return {ok:true,clientId:row.client_id,entryId:row.entry_id,reused:true};}
  if(row.status!==preview.status||referralDigest(row.payload_encrypted).toString('hex')!==referralDigest(preview.payload_encrypted).toString('hex'))throw fail('This referral changed. Refresh the review before filing.',409);
  if(row.status==='permission_review'&&+new Date(row.expires_at)<=Date.now())throw fail('The referral permission expired. Obtain current permission before filing.',409);
  await db.execute('SELECT id FROM agencies WHERE id=? FOR UPDATE',[row.agency_id]);
  let entryId=Number(input.entryId)||null;
  if(input.createPrivateReferrer===true){
   if(!['admin','super_admin'].includes(user.role))throw fail('An agency administrator must approve a new referrer directory entry.',403);
   const a=original.answers;
   const [matches]=await db.execute('SELECT id FROM referral_directory_entries WHERE agency_id=? AND LOWER(email)=LOWER(?) AND LOWER(COALESCE(organization_name,\'\'))=LOWER(?) AND is_active=1',[row.agency_id,a.referrerEmail,a.referrerOrganization]);
   if(matches.length)throw fail('A directory entry already matches this referrer. Select and review the existing entry.',409);
   const [created]=await db.execute(`INSERT INTO referral_directory_entries(agency_id,name,organization_name,email,phone,created_by_user_id,approval_status,approved_by_user_id,approved_at,is_public_listing)
    VALUES(?,?,?,?,?,?,'approved',?,UTC_TIMESTAMP(),FALSE)`,[row.agency_id,a.referrerName,a.referrerOrganization,a.referrerEmail,a.referrerPhone||null,user.id,user.id]);entryId=created.insertId;
  }
  const [[entry]]=await db.execute("SELECT id FROM referral_directory_entries WHERE id=? AND agency_id=? AND is_active=1 AND approval_status='approved'",[entryId,row.agency_id]);
  if(!entry)throw fail('Select an approved referrer from this agency’s directory.');
  const demographics=deps.demographics({fullName,dateOfBirth,contactEmail:original.answers.contactEmail,contactName:original.answers.contactName,secureReferralId:id});
  let client;
  if(Number(input.clientId)>0){
   [[client]]=await db.execute('SELECT id,agency_id,organization_id,full_name,date_of_birth,status FROM clients WHERE id=? AND agency_id=? FOR UPDATE',[Number(input.clientId),row.agency_id]);
   if(!client||client.status==='ARCHIVED'||fullNameMatchKey(client.full_name)!==fullNameMatchKey(fullName)||validBirthDate(client.date_of_birth)!==dateOfBirth)throw fail('The selected chart must have the verified legal name and birth date. Review or correct its identity before linking.',409);
  }else{
   if(input.confirmNewClient!==true)throw fail('Choose an existing chart or explicitly confirm a new prospective client.');
   const [matches]=await db.execute("SELECT id,full_name,initials FROM clients WHERE agency_id=? AND date_of_birth=? AND status<>'ARCHIVED' FOR UPDATE",[row.agency_id,dateOfBirth]);
   const initialsKeys=new Set(clientInitialsKeys({full_name:fullName}));
   if(matches.some(match=>fullNameMatchKey(match.full_name)===fullNameMatchKey(fullName)
    ||looksLikeInitialsOnly(match.full_name,match.initials)&&clientInitialsKeys(match).some(key=>initialsKeys.has(key))))throw fail('A matching or initials-only chart already exists. Review its identity and select the existing client before filing.',409);
   const parts=fullName.split(/\s+/),initials=parts[0].slice(0,3)+(parts.length>1?parts.at(-1).slice(0,3):'');
   client=await deps.clients.create({agency_id:row.agency_id,organization_id:row.agency_id,full_name:fullName,initials,date_of_birth:dateOfBirth,status:'PENDING_REVIEW',source:'DIGITAL_FORM',submission_date:new Date().toISOString().slice(0,10),referral_date:String(original.receivedAt).slice(0,10),client_type:['learning','tutoring'].includes(original.answers.service)?'learning':['counseling','evaluation'].includes(original.answers.service)?'clinical':'basic_nonclinical',created_by_user_id:user.id},{executor:db,hydrate:false});
   await db.execute('UPDATE clients SET demographics_phi_enc=?,onboarding_docs_json=? WHERE id=? AND agency_id=?',[JSON.stringify(demographics),JSON.stringify({secureReferral:{id,service:original.answers.service,permissionReviewedBy:user.id,referrerEntryId:entryId}}),client.id,row.agency_id]);
   if(input.contactKind==='self')await db.execute('UPDATE clients SET email=? WHERE id=? AND agency_id=?',[original.answers.contactEmail,client.id,row.agency_id]);
   else{
    const guardian=deps.guardianEncryption(JSON.stringify({fullName:original.signature?.signerName||original.answers.contactName,email:original.answers.contactEmail,relationship:'guardian',sourceReferralId:id}));
    await db.execute(`INSERT INTO client_guardian_intake_profiles(client_id,profile_encrypted,encryption_iv_b64,encryption_auth_tag_b64,encryption_key_id,source)
      VALUES(?,?,?,?,?,'secure_referral')`,[client.id,guardian.ciphertextB64,guardian.ivB64,guardian.authTagB64,guardian.keyId]);
   }
  }
  let referralDocumentId=null;
  for(const attachment of prepared){
   uploaded.push(attachment.object);await attachment.object.save(attachment.encrypted.encryptedBuffer,{contentType:'application/octet-stream',resumable:false});
   const e=attachment.encrypted;
   const [doc]=await db.execute(`INSERT INTO client_phi_documents(client_id,agency_id,school_organization_id,storage_path,original_name,document_title,document_type,mime_type,uploaded_by_user_id,is_encrypted,encryption_key_id,encryption_wrapped_key,encryption_iv,encryption_auth_tag,encryption_alg,scan_status)
    VALUES(?,?,?,?,?,?,?,'application/pdf',?,TRUE,?,?,?,?,?,'clean')`,[client.id,row.agency_id,row.agency_id,attachment.storagePath,attachment.filename,attachment.title,attachment.type,user.id,e.encryptionKeyId,e.encryptionWrappedKeyB64,e.encryptionIvB64,e.encryptionAuthTagB64,e.encryptionAlg]);
   if(attachment.type==='referral')referralDocumentId=doc.insertId;
   await db.execute("INSERT INTO phi_document_audit_logs(document_id,client_id,action,actor_user_id,metadata) VALUES(?,?,'uploaded',?,?)",[doc.insertId,client.id,user.id,JSON.stringify({source:'secure_referral',referralId:id,sha256:referralDigest(attachment.bytes).toString('hex')})]);
  }
  await db.execute(`INSERT INTO client_referral_links(agency_id,client_id,entry_id,direction,referral_date,phi_document_id,created_by_user_id)
   VALUES(?,?,?,'incoming',UTC_DATE(),?,?) ON DUPLICATE KEY UPDATE phi_document_id=COALESCE(phi_document_id,VALUES(phi_document_id))`,[row.agency_id,client.id,entryId,referralDocumentId,user.id]);
  await db.execute("UPDATE secure_referral_requests SET status='filed',client_id=?,entry_id=?,reviewed_by_user_id=? WHERE id=?",[client.id,entryId,user.id,id]);
  await deps.service.event(db,row,'filed',user.id);
  await db.execute("INSERT INTO client_status_history(client_id,changed_by_user_id,field_changed,from_value,to_value,note) VALUES(?,?,'secure_referral',?,?,'Referral permission and identity reviewed; referrer linked; no treatment consent or record access granted')",[client.id,user.id,id,String(client.id)]);
  commitAttempted=true;await db.commit();return {ok:true,clientId:client.id,entryId};
 }catch(error){if(!commitAttempted)for(const object of uploaded)try{await object.delete({ignoreNotFound:true});}catch{}await db.rollback();if(error.safe)throw error;throw Object.assign(fail(commitAttempted?'Filing status is uncertain. Refresh the referral before retrying.':'Referral filing failed. No client change was committed. Refresh and retry.',503),{cause:error});}finally{db.release();}
}
