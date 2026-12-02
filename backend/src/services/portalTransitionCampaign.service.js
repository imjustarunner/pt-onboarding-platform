import pool from '../config/database.js';
import UserCommunication from '../models/UserCommunication.model.js';
import {transitionCandidates,transitionStore} from './portalTransitionCampaignStore.js';
import {TRANSITION_ACTOR,TRANSITION_TEMPLATE,dispatchTransitionWindow,transitionEnabled,transitionHash,transitionPractice,transitionWindow,transitionEmail} from './portalTransitionCampaignPolicy.js';
import {canRunServerBackgroundTick} from './serverBackgroundJobsPolicy.js';
import {clientTextPrograms} from './clientTextConsent.service.js';
import {routineParentEmailGate} from './routineParentEmailPause.service.js';
import {emailRequiresAdminApproval,getEmailSendingMode,isEmailNotificationsEnabled} from './emailSettings.service.js';
import {assertRecipientAllowsEmail} from './emailComplianceFooter.service.js';

const fail = reason => Object.assign(new Error('Transition delivery is held.'),{code:reason});
export async function transitionSupportSender(agencyId,slug,db=pool) {
  const practice=transitionPractice(slug);
  if (!practice) throw fail('practice_not_authorized');
  const [rows]=await db.execute(`SELECT e.id,e.from_email,(LOWER(e.identity_key)='support') AS canonical
    FROM email_sender_identities e JOIN agencies a ON a.id=e.agency_id
    WHERE e.agency_id=? AND LOWER(e.from_email)=? AND e.is_active=1 AND a.is_active=1 AND COALESCE(a.is_archived,0)=0
      AND EXISTS (SELECT 1 FROM communication_inboxes i WHERE i.sender_identity_id=e.id AND i.agency_id=e.agency_id
        AND i.kind='shared' AND i.is_active=1 AND i.owner_user_id IS NULL AND LOWER(i.from_email)=LOWER(e.from_email))
    ORDER BY canonical DESC LIMIT 2`,[agencyId,practice.from]);
  if (!rows.length || (rows.length>1 && (!Number(rows[0].canonical) || Number(rows[1].canonical)))) throw fail('support_sender_unavailable');
  return rows[0];
}

export async function transitionDeliveryPreflight(item,db=pool) {
  const rows=await transitionCandidates(db,item.guardian_user_id);
  const recipient=rows.find(r=>Number(r.client_id)===Number(item.client_id) && Number(r.agency_id)===Number(item.agency_id)
    && transitionHash(r.email)===item.recipient_hash);
  if (!recipient) return {ready:false,ineligible:true,reason:'recipient_no_longer_eligible'};
  const [[membership]]=await db.execute('SELECT is_active FROM user_agencies WHERE user_id=? AND agency_id=?', [item.guardian_user_id,item.agency_id]);
  if (membership && !Number(membership.is_active)) return {ready:false,reason:'agency_access_disabled'};
  if (await getEmailSendingMode()==='manual_only' || !await isEmailNotificationsEnabled({agencyId:item.agency_id,source:'auto'})) return {ready:false,reason:'email_sending_disabled'};
  if (await emailRequiresAdminApproval({agencyId:item.agency_id,templateType:TRANSITION_TEMPLATE})) return {ready:false,reason:'requires_approval'};
  const gate=await routineParentEmailGate({agencyId:item.agency_id,clientId:item.client_id,to:recipient.email,source:'auto',templateType:TRANSITION_TEMPLATE},db);
  if (!gate.allowed) return {ready:false,reason:gate.reason};
  const emailChoice=await assertRecipientAllowsEmail({to:recipient.email,agencyId:item.agency_id});
  if (!emailChoice.allowed) return {ready:false,reason:emailChoice.reason || 'email_opted_out'};
  const sender=await transitionSupportSender(item.agency_id,recipient.agency_slug,db);
  const programs=await clientTextPrograms(item.agency_id);
  if (!programs.reminders || !programs.care || programs.reminders.scope!==programs.care.scope) return {ready:false,reason:'combined_text_program_not_ready'};
  const {clientEmailContext}=await import('./clientPortalEmail.service.js');
  const context=await clientEmailContext({agencyId:item.agency_id,clientId:item.client_id});
  if (!context.clinical) return {ready:false,reason:'clinical_portal_required'};
  return {ready:true,recipient,sender,programs,context};
}

export async function prepareTransitionDelivery(item) {
  const preflight=await transitionDeliveryPreflight(item);
  if (!preflight.ready) return preflight;
  const {recipient,sender,programs,context}=preflight;
  const [{preparePortalInvitationAccess},{clientPortalInviteUrl},
    {familyEnrollmentContext,portalUrlWithLocale},{buildTransitionCampaignEmail},{createTransitionTextLink}]=await Promise.all([
    import('./portalInvitationAccess.service.js'),import('./clientPortalContext.service.js'),
    import('./familyPortalLocale.service.js'),import('./portalTransitionCampaignContent.js'),import('./portalTransitionTexts.service.js')]);
  const locale=(await familyEnrollmentContext(item.guardian_user_id,item.agency_id)).locale;
  // Activate the already-authorized relationship through the invitation
  // workflow. An explicitly disabled agency membership is never restored.
  const connection=await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[membership]]=await connection.execute('SELECT is_active FROM user_agencies WHERE user_id=? AND agency_id=? FOR UPDATE',[item.guardian_user_id,item.agency_id]);
    if (membership && !Number(membership.is_active)) throw fail('agency_access_disabled');
    await connection.execute('INSERT IGNORE INTO user_agencies (user_id,agency_id,is_active) VALUES (?,?,1)',[item.guardian_user_id,item.agency_id]);
    const [enabled]=await connection.execute(`UPDATE clients SET guardian_portal_enabled=1,updated_by_user_id=NULL
      WHERE id=? AND agency_id=? AND status='ACTIVE' AND COALESCE(guardian_portal_enabled,0)=0`,[item.client_id,item.agency_id]);
    if (!membership || enabled.affectedRows) await connection.execute(`INSERT INTO user_activity_log (action_type,user_id,agency_id,metadata)
      VALUES ('portal_transition_access_prepared',NULL,?,?)`,[item.agency_id,JSON.stringify({actor:{kind:'automation',source:TRANSITION_ACTOR},
      approvalReference:item.approval_reference,queueId:item.id,guardianUserId:item.guardian_user_id,clientId:item.client_id})]);
    await connection.commit();
  } catch(error) {await connection.rollback();throw error;} finally {connection.release();}
  // The normal invitation workflow creates the recipient's setup link at send
  // time. Tokens are never put in the queue, audits, operational output or logs.
  const [[credentials]]=await pool.execute(`SELECT (NULLIF(password_hash,'') IS NOT NULL AND NULLIF(temporary_password_hash,'') IS NULL) AS established
    FROM users WHERE id=?`,[item.guardian_user_id]);
  if (!credentials || Number(credentials.established)) return {ready:false,ineligible:true,reason:'password_already_set'};
  const {tokenResult}=await preparePortalInvitationAccess({id:item.guardian_user_id});
  const setupUrl=portalUrlWithLocale(clientPortalInviteUrl({portal:context.portal,token:tokenResult.token,existingAccount:false}),locale);
  const textsUrl=await createTransitionTextLink(item,recipient);
  const brand={...context.brand,fromEmail:sender.from_email,replyTo:sender.from_email};
  const message=buildTransitionCampaignEmail({firstName:recipient.first_name,brand,slug:recipient.agency_slug,setupUrl,textsUrl,
    reminderNumber:programs.reminders.phone_number,locale});
  // Reserved receipts cannot enter the generic approval queue. The campaign is
  // the only dispatcher; skipped is replaced by sent only after provider receipt.
  const comm=await UserCommunication.create({userId:item.guardian_user_id,clientId:item.client_id,agencyId:item.agency_id,
    templateType:TRANSITION_TEMPLATE,channel:'email',recipientAddress:recipient.email,subject:message.subject,body:message.html,deliveryStatus:'skipped',
    generatedByUserId:null,
    metadata:{source:'auto',actor:{kind:'automation',source:TRANSITION_ACTOR},approvalReference:item.approval_reference,
      campaignQueueId:item.id,window:item.last_window,senderIdentityId:sender.id,fromEmail:sender.from_email,replyTo:sender.from_email}});
  await pool.execute(`UPDATE portal_transition_campaign_queue SET communication_id=? WHERE id=? AND state='sending' AND last_window=?`,
    [comm.id,item.id,item.last_window]);
  return {...preflight,message,brand,communicationId:comm.id};
}

// Called by the transport, including immediately before dispatch. A queued
// generic retry, another sender, or a retired instance cannot send this template.
export async function assertTransitionTransport({queueId,identity,to,userId,clientId,generatedByUserId,source,communicationId,cc,bcc,replyTo},
  {db=pool,env=process.env,now=()=>new Date(),canRun=canRunServerBackgroundTick,preflight=transitionDeliveryPreflight}={}) {
  if (!transitionEnabled(env) || !await canRun() || !Number(queueId) || generatedByUserId || source!=='auto' || cc || bcc) throw fail('campaign_dispatch_not_authorized');
  const [[item]]=await db.execute('SELECT * FROM portal_transition_campaign_queue WHERE id=?',[queueId]);
  if (!item || item.state!=='sending' || item.last_window!==transitionWindow(now()) || !Number(communicationId)
    || Number(item.communication_id)!==Number(communicationId) || Number(item.agency_id)!==Number(identity.agency_id)
    || Number(item.guardian_user_id)!==Number(userId) || Number(item.client_id)!==Number(clientId)
    || item.recipient_hash!==transitionHash(to)) throw fail('campaign_dispatch_changed');
  const current=await preflight(item,db);
  if (!current.ready || Number(current.sender.id)!==Number(identity.id) || transitionEmail(replyTo)!==transitionEmail(current.sender.from_email)) throw fail('campaign_dispatch_held');
  return item;
}

async function deliverTransition(item,prepared) {
  const {sendEmailFromIdentity}=await import('./unifiedEmail/unifiedEmailSender.service.js');
  return sendEmailFromIdentity({...prepared.message,senderIdentityId:prepared.sender.id,to:prepared.recipient.email,
    userId:item.guardian_user_id,clientId:item.client_id,generatedByUserId:null,source:'auto',templateType:TRANSITION_TEMPLATE,
    replyToOverride:prepared.sender.from_email,fromDisplayNameOverride:`${prepared.brand.name} · AuricWell`,portalEmailBrand:prepared.brand,
    existingCommunicationId:prepared.communicationId,preloggedReceipt:true,portalTransitionDeliveryId:item.id});
}

export async function processPortalTransitionCampaign({db=pool,env=process.env,canRun=canRunServerBackgroundTick,now=()=>new Date()}={}) {
  if (!transitionEnabled(env) || !await canRun()) return {status:'disabled'};
  const connection=await db.getConnection();
  let locked=false;
  try {
    const [[lock]]=await connection.execute("SELECT GET_LOCK('auricwell:portal-transition-campaign',0) AS acquired");
    if (Number(lock?.acquired)!==1) return {status:'busy'};
    locked=true;
    // Owning the lock proves there is no other campaign dispatcher. Recover
    // interrupted sends only from a persisted provider receipt, never by retry.
    await connection.execute(`UPDATE portal_transition_campaign_queue q LEFT JOIN user_communications c ON c.id=q.communication_id
      SET q.state=IF(c.external_message_id IS NOT NULL AND c.sent_at IS NOT NULL,'sent','unknown'),
        q.reason=IF(c.external_message_id IS NOT NULL AND c.sent_at IS NOT NULL,NULL,'interrupted_delivery'),
        q.external_message_id=COALESCE(c.external_message_id,q.external_message_id),q.sent_at=COALESCE(c.sent_at,q.sent_at)
      WHERE q.state='sending'`);
    const store=transitionStore(connection,env.PORTAL_TRANSITION_CAMPAIGN_APPROVAL_REFERENCE);
    const eligible=await store.discover();
    const result=await dispatchTransitionWindow({store,prepare:prepareTransitionDelivery,deliver:deliverTransition,now,
      canRun:async()=>transitionEnabled(env)&&await canRun()});
    return {...result,eligible};
  } finally {
    try {if (locked) await connection.execute("SELECT RELEASE_LOCK('auricwell:portal-transition-campaign')");}
    finally {connection.release();}
  }
}
