import { createHash, randomUUID } from 'node:crypto';
import pool from '../config/database.js';
import Agency from '../models/Agency.model.js';
import { authorize } from './hiringSetupLibrary.service.js';
import { isStaffAccount } from '../utils/staffEligibility.js';
import { hireStageLabel } from './hiringCandidateStage.service.js';
import { resolveHiringInviteRouting } from './hiringInviteDelivery.service.js';
import { sendNotificationEmail } from './unifiedEmail/unifiedEmailSender.service.js';
import { PREHIRE_PORTAL_ACCESS_TRIGGER,ONBOARDING_INVITE_TEMPLATE } from './hiringInviteMailPolicy.js';
import { recordNotHired } from './hiringDecision.service.js';
import plotlineCompanyPolicy from './plotlineCompanyPolicy.service.js';
import { qaAuditMetadataJson } from '../utils/qaAutomationAttribution.js';
import { FOLLOWUP_ACTIONS,FOLLOWUP_TONES,FOLLOWUP_GOALS,followupActions,normalizeFollowupSelection,followupFraming,followupContent,followupEmail,validateFollowupMessage } from './peopleFollowupContent.service.js';

const fail=(status,message)=>Object.assign(new Error(message),{status});
const parse=value=>typeof value==='string'?JSON.parse(value):value;
// MySQL JSON canonicalizes object key order. Hash reviewed content by value,
// so a saved draft and its read-back representation have the same receipt.
const hash=value=>createHash('sha256').update(JSON.stringify(value,(_key,item)=>item && typeof item==='object' && !Array.isArray(item)
  ? Object.fromEntries(Object.keys(item).sort().map(key=>[key,item[key]])):item)).digest('hex');
const utc=value=>new Date(value).toISOString().slice(0,23).replace('T',' ');
const iso=value=>value ? new Date(typeof value==='string' && /^\d{4}-\d\d-\d\d /.test(value)?value.replace(' ','T')+'Z':value).toISOString() : null;
const closing=action=>FOLLOWUP_ACTIONS[action]?.closing;
export async function loadFollowupStage(user,agencyId,db) {
  // A read-only projection: opening communications must never invoke portal
  // preparation/backfill helpers, decrypt submissions or fetch signing links.
  const phase=['ONBOARDING','ACTIVE_EMPLOYEE','ACTIVE','COMPLETED'].includes(user.status)?'onboarding':'pre_hire';
  const [contractResult,supervisorResult,progressResult]=await Promise.all([
    db.execute(`SELECT g.token_values_json,t.status FROM contract_generations g JOIN tasks t ON t.id=g.task_id
      WHERE g.candidate_user_id=? AND g.agency_id=? AND t.status NOT IN ('archived','overridden','deleted','cancelled')
      AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(t.metadata,'$.source')),'')<>'provider_update' ORDER BY g.id DESC LIMIT 1`,[user.id,agencyId]),
    db.execute(`SELECT supervisor.first_name,supervisor.last_name FROM supervisor_assignments sa JOIN users supervisor ON supervisor.id=sa.supervisor_id
      JOIN user_agencies ua ON ua.user_id=supervisor.id AND ua.agency_id=sa.agency_id AND COALESCE(ua.is_active,1)=1
      WHERE sa.supervisee_id=? AND sa.agency_id=? AND sa.supervisor_type='clinical' ORDER BY sa.is_primary DESC,sa.id DESC LIMIT 1`,[user.id,agencyId]),
    db.execute(`SELECT COUNT(*) AS required_total,COALESCE(SUM(status='completed'),0) AS required_completed FROM tasks
      WHERE assigned_to_user_id=? AND assigned_to_agency_id=? AND is_required=1 AND task_type IN ('document','training','intake_form')
      AND (document_action_type IS NULL OR document_action_type<>'countersignature') AND status NOT IN ('archived','overridden','deleted','cancelled')
      AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(metadata,'$.portalPhase')),?)=?`,[user.id,agencyId,phase,phase])
  ]);
  const contract=contractResult[0][0],tokens=parse(contract?.token_values_json || '{}'),supervisor=supervisorResult[0][0],progress=progressResult[0][0];
  return {label:hireStageLabel(user.status,{onboardingCompletedAt:user.onboarding_completed_at}),internalReview:user.status==='ONBOARDING' && !!user.onboarding_completed_at,
    progress:{requiredTotal:Number(progress?.required_total || 0),requiredCompleted:Number(progress?.required_completed || 0)},
    offer:{startDate:tokens.START_DATE || user.provider_start_date || null,expiresOn:tokens.EXPIRATION_DATE || tokens.CONTRACT_EXPIRATION || null,
      supervisor:[supervisor?.first_name,supervisor?.last_name].filter(Boolean).join(' ') || tokens.SUPERVISOR_NAME || null,agreementStatus:contract?.status || null}};
}
export function followupSuggestions(facts,now=new Date()) {
  const available=followupActions(facts,facts.employment);
  const anchor=facts.lastResponseAt || facts.lastOutreachAt;
  const days=anchor ? Math.max(0,Math.floor((+now-+new Date(anchor))/86400000)):null;
  const timing=days===null?'No prior outreach or reply is recorded in this panel.':`${days} days since the ${facts.lastResponseAt?'last recorded reply':'most recent recorded outreach'}.`;
  const close=available.find(action=>['withdraw','separation','decline'].includes(action));
  return [
    {goal:'retain',action:available.includes('update')?'update':'checkin',explanation:`${timing} If you want to keep working together, invite a reply and specify any support or flexibility you are authorizing.`},
    {goal:'clarify',action:available.includes('response')?'response':available[0],explanation:`${timing} Request a clear response and choose a deadline when appropriate. Review any reported barriers.`},
    {goal:'close',action:close || available[0],explanation:close?`${facts.internalReview?'This person has submitted their requirements. The outstanding review belongs to our team.':timing} Review the agreement and communication history before ${close==='separation'?'preparing an employee separation review':'recording a closing decision'}.`:'The person has submitted their requirements. Review the outstanding internal work before choosing a closing decision.'}
  ].filter(item=>item.action);
}

export function peopleFollowup(dependencies={}) {
  const db=dependencies.db || pool,now=dependencies.now || (()=>new Date());
  async function allowed(input) {
    for (const key of ['actorUserId','agencyId','userId']) if (!Number.isSafeInteger(Number(input[key])) || Number(input[key])<1) throw fail(400,'Choose a person and company.');
    await (dependencies.authorize || authorize)(input,{});
  }
  async function context(input,conn=db) {
    await allowed(input);
    if (dependencies.context) return dependencies.context(input,conn);
    const [[user]]=await conn.execute(`SELECT u.id,u.first_name,u.last_name,u.personal_email,u.email,u.status,u.role,u.is_active,u.is_archived,u.is_assistant_account,
      u.provider_start_date,hp.id AS hiring_profile_id,hp.stage,hp.job_description_id,
      jd.id AS company_job_id,jd.title AS job_title,j.onboarding_completed_at,j.agency_id AS journey_agency_id,p.agency_id AS packet_agency_id,
      (SELECT COUNT(*) FROM hiring_interviews i WHERE i.candidate_user_id=u.id AND i.agency_id=ua.agency_id AND i.status='completed') AS completed_interview_count
      FROM users u JOIN user_agencies ua ON ua.user_id=u.id AND ua.agency_id=? AND COALESCE(ua.is_active,1)=1
      LEFT JOIN hiring_profiles hp ON hp.candidate_user_id=u.id
      LEFT JOIN hiring_job_descriptions jd ON jd.id=hp.job_description_id AND jd.agency_id=ua.agency_id
      LEFT JOIN hire_journeys j ON j.user_id=u.id LEFT JOIN hire_portal_packets p ON p.user_id=u.id
      WHERE u.id=? LIMIT 1`,[input.agencyId,input.userId]);
    if (!user || !isStaffAccount(user) || (user.job_description_id && !user.company_job_id)
      || [user.journey_agency_id,user.packet_agency_id].some(id=>id!=null && Number(id)!==Number(input.agencyId))
      || (!user.hiring_profile_id && !user.journey_agency_id && !['ACTIVE','ACTIVE_EMPLOYEE','COMPLETED'].includes(user.status))) throw fail(404,'Person not found in this company’s People Operations records.');
    const [agency,stage,caseResult,eventResult,taskResult,timeResult,mailResult,portalResult]=await Promise.all([
      (dependencies.agency || Agency.findById.bind(Agency))(input.agencyId),
      (dependencies.stage || loadFollowupStage)(user,input.agencyId,conn),
      conn.execute('SELECT * FROM hiring_followup_cases WHERE agency_id=? AND candidate_user_id=?',[input.agencyId,input.userId]),
      conn.execute(`SELECT e.id,e.actor_user_id,e.event_type,e.detail_json,e.created_at,CONCAT(author.first_name,' ',author.last_name) AS actor_name
        FROM hiring_followup_events e LEFT JOIN users author ON author.id=e.actor_user_id WHERE e.agency_id=? AND e.candidate_user_id=? ORDER BY e.id DESC LIMIT 100`,[input.agencyId,input.userId]),
      conn.execute(`SELECT id,title,status FROM tasks WHERE assigned_to_user_id=? AND assigned_to_agency_id=? AND is_required=1
        AND task_type IN ('document','training','intake_form') AND status NOT IN ('completed','cancelled','archived','deleted','overridden')
        AND (document_action_type IS NULL OR document_action_type<>'countersignature') ORDER BY id LIMIT 40`,[input.userId,input.agencyId]),
      conn.execute(`SELECT COALESCE(SUM(t.seconds),0) AS seconds FROM hire_onboarding_time t JOIN hire_journeys j ON j.user_id=t.user_id WHERE t.user_id=? AND j.agency_id=?`,[input.userId,input.agencyId]),
      conn.execute(`SELECT id,subject,delivery_status,sent_at FROM user_communications WHERE user_id=? AND agency_id=? AND channel='email'
        AND template_type IN ('${PREHIRE_PORTAL_ACCESS_TRIGGER}','${ONBOARDING_INVITE_TEMPLATE}','hiring_portal_update','people_followup')
        AND JSON_EXTRACT(metadata,'$.testInboxRedirect') IS NULL ORDER BY id DESC LIMIT 30`,[input.userId,input.agencyId]),
      // A candidate-authored portal message is a reply. Only its timestamp is
      // projected, within this company's retained packet period; never its text.
      conn.execute(`SELECT MAX(n.created_at) AS replied_at FROM hiring_notes n JOIN hire_portal_packets p
        ON p.user_id=n.candidate_user_id AND p.agency_id=? WHERE n.candidate_user_id=? AND n.author_user_id=? AND n.created_at>=p.created_at`,[input.agencyId,input.userId,input.userId])
    ]);
    const caseRow=caseResult[0][0] || {},events=eventResult[0].map(row=>({...row,detail:parse(row.detail_json),createdAt:iso(row.created_at)}));
    const employmentBegun=['ACTIVE','ACTIVE_EMPLOYEE','COMPLETED'].includes(user.status) || Number(timeResult[0][0]?.seconds)>0;
    const agreementSigned=stage.offer?.agreementStatus==='completed';
    const employment=employmentBegun?'started':caseRow.employment_state && caseRow.employment_state!=='unknown'?caseRow.employment_state:agreementSigned?'unknown':'not_started';
    const sent=mailResult[0].filter(row=>['sent','delivered'].includes(row.delivery_status)&&row.sent_at);
    const logged=events.find(event=>event.event_type==='contact' && event.detail.outcome==='attempt');
    const lastOutreachAt=[...sent.map(row=>iso(row.sent_at)),...(logged?[logged.detail.occurredAt]:[])].filter(Boolean).sort().at(-1) || null;
    const to=String(user.personal_email || user.email || '').trim();
    const routing=await (dependencies.routing || resolveHiringInviteRouting)(input.agencyId,agency);
    const responseAt=[...events.filter(event=>event.event_type==='contact' && event.detail.outcome==='response').map(event=>event.detail.occurredAt),iso(caseRow.last_response_at),iso(portalResult[0][0]?.replied_at)].filter(Boolean).sort().at(-1) || null;
    const newPortalReply=portalResult[0][0]?.replied_at && (!caseRow.updated_at || iso(portalResult[0][0].replied_at)>iso(caseRow.updated_at));
    const facts={userId:Number(user.id),organization:agency.name,firstName:user.first_name,jobTitle:user.job_title || null,
      stageLabel:stage.label || (employmentBegun?'Active employee':({applied:'Application received',review:'Application in review',interview:'Interview stage',offered:'Offer extended',not_hired:'Not selected'}[user.stage])) || 'People Operations review',
      rawStatus:user.status,hiringStage:user.stage,agreementSigned,employmentBegun,employment,
      internalReview:!!stage.internalReview || user.status==='PREHIRE_REVIEW',offerExists:!!stage.offer?.agreementStatus || user.stage==='offered' || ['PENDING_SETUP','PREHIRE_OPEN','PREHIRE_REVIEW','ONBOARDING'].includes(user.status),
      interviewed:Number(user.completed_interview_count)>0,closed:!!user.is_archived || !Number(user.is_active)
        || !['PROSPECTIVE','PENDING_SETUP','PREHIRE_OPEN','PREHIRE_REVIEW','ONBOARDING','ACTIVE','ACTIVE_EMPLOYEE','COMPLETED'].includes(user.status)
        || user.stage==='not_hired' || ['not_selected','offer_withdrawn'].includes(caseRow.status),
      startDate:stage.offer?.startDate || null,offerExpiresOn:stage.offer?.expiresOn || null,supervisor:stage.offer?.supervisor || null,
      progress:stage.progress || null,outstanding:taskResult[0].map(task=>task.title),lastOutreachAt,lastResponseAt:responseAt,
      caseStatus:newPortalReply?'response_received':caseRow.status || 'open',responseDueAt:iso(caseRow.response_due_at),revision:Number(caseRow.revision || 0),
      requirementIds:taskResult[0].map(task=>Number(task.id))};
    return {facts,agency,to,routing,events,mail:mailResult[0],caseRow};
  }
  const factsHash=ctx=>hash({facts:ctx.facts,to:ctx.to,routing:ctx.routing,brand:[ctx.agency.name,ctx.agency.logo_path,ctx.agency.logo_url,ctx.agency.color_palette,ctx.agency.careers_page_json]});
  function sendBlocker(ctx) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ctx.to)) return 'Add a valid personal email address.';
    if (!ctx.routing?.senderIdentityId || !ctx.routing.peopleOperationsEmail) return 'Configure this company’s People Operations sender before sending.';
    const address=ctx.to.toLowerCase();
    if ([ctx.routing.peopleOperationsEmail,ctx.routing.foundersEmail,`monitor@${ctx.routing.peopleOperationsEmail.split('@')[1]}`].some(item=>item && item.toLowerCase()===address)) return 'Review the recipient address before sending.';
    return null;
  }
  const reviewHash=row=>hash([row.id,row.facts_hash,row.subject,row.body,parse(row.selection_json)]);
  function publicDraft(row,ctx) {
    return {id:row.id,selection:parse(row.selection_json),subject:row.subject,body:row.body,generator:row.generator,
      status:row.delivery_status,communicationId:row.communication_id || null,actionAppliedAt:row.action_applied_at || null,
      reviewHash:reviewHash(row),stale:row.facts_hash!==factsHash(ctx),html:followupEmail(ctx.agency,row.subject,row.body)};
  }
  async function load(input) {
    const ctx=await context(input);
    const [drafts]=await db.execute(`SELECT d.*,c.delivery_status AS mail_status FROM hiring_followup_drafts d LEFT JOIN user_communications c ON c.id=d.communication_id AND c.agency_id=d.agency_id AND c.user_id=d.candidate_user_id
      WHERE d.agency_id=? AND d.candidate_user_id=? ORDER BY d.created_at DESC LIMIT 15`,[input.agencyId,input.userId]);
    return {facts:ctx.facts,events:ctx.events,communications:ctx.mail,recipient:ctx.to,replyTo:ctx.routing?.peopleOperationsEmail || null,
      blockedReason:sendBlocker(ctx),tones:FOLLOWUP_TONES,goals:FOLLOWUP_GOALS,
      actions:followupActions(ctx.facts,ctx.facts.employment).map(id=>({id,...FOLLOWUP_ACTIONS[id]})),
      actionsByEmployment:Object.fromEntries(['unknown','not_started','started'].map(value=>[value,followupActions(ctx.facts,value).map(id=>({id,...FOLLOWUP_ACTIONS[id]}))])),
      suggestions:followupSuggestions(ctx.facts,now()),
      savedDrafts:drafts.map(row=>({...publicDraft(row,ctx),mailStatus:row.mail_status || null})),coverage:'Recorded company outreach and portal reply dates. External calls and email replies must be logged here. A quiet record alone does not establish that someone failed to respond.'};
  }
  async function event(conn,input,type,detail) {
    await conn.execute('INSERT INTO hiring_followup_events (agency_id,candidate_user_id,actor_user_id,event_type,detail_json) VALUES (?,?,?,?,?)',
      [input.agencyId,input.userId,input.actorUserId,type,JSON.stringify(detail)]);
    await conn.execute('INSERT INTO user_activity_log (action_type,user_id,agency_id,metadata) VALUES (?,?,?,?)',
      ['people_followup',input.actorUserId,input.agencyId,qaAuditMetadataJson({candidateUserId:input.userId,type,...detail},input.actorUserId)]);
  }
  async function generate(input) {
    const ctx=await context(input);
    await (dependencies.writable || plotlineCompanyPolicy.assertWritable.bind(plotlineCompanyPolicy))(input.agencyId);
    const selection=normalizeFollowupSelection(input,ctx.facts,now());
    const framing=await followupFraming(selection,dependencies.generate ? {generate:dependencies.generate}:{});
    const content=followupContent(ctx.facts,selection,framing);
    const row={id:randomUUID(),facts_hash:factsHash(ctx),selection_json:selection,subject:content.subject,body:content.text,
      required_parts_json:content.required,generator:content.generator,delivery_status:'draft'};
    const conn=await db.getConnection();
    try {
      await conn.beginTransaction();
      await conn.execute(`INSERT INTO hiring_followup_drafts (id,agency_id,candidate_user_id,created_by_user_id,selection_json,facts_hash,subject,body,required_parts_json,generator)
        VALUES (?,?,?,?,?,?,?,?,?,?)`,[row.id,input.agencyId,input.userId,input.actorUserId,JSON.stringify(selection),row.facts_hash,row.subject,row.body,JSON.stringify(content.required),row.generator]);
      await event(conn,input,'draft_created',{draftId:row.id,action:selection.action,tone:selection.tone,generator:row.generator});
      await conn.commit();
    } catch(error) {await conn.rollback();throw error;} finally {conn.release();}
    return publicDraft(row,ctx);
  }
  async function locked(input,fn) {
    await allowed(input);
    await (dependencies.writable || plotlineCompanyPolicy.assertWritable.bind(plotlineCompanyPolicy))(input.agencyId);
    const conn=await db.getConnection(),key=`people-followup:${input.agencyId}:${input.userId}`;
    let acquired=false;
    try {
      const [[row]]=await conn.execute('SELECT GET_LOCK(?,0) AS acquired',[key]);acquired=Number(row?.acquired)===1;
      if (!acquired) throw fail(409,'Another update is in progress. Refresh this person’s follow-up record.');
      return await fn(conn);
    } finally {try {if(acquired) await conn.execute('SELECT RELEASE_LOCK(?)',[key]);} finally {conn.release();}}
  }
  async function draftRow(conn,input) {
    if (!/^[a-f0-9-]{36}$/i.test(input.draftId || '')) throw fail(400,'Choose a saved draft.');
    const [[row]]=await conn.execute('SELECT * FROM hiring_followup_drafts WHERE id=? AND agency_id=? AND candidate_user_id=?',[input.draftId,input.agencyId,input.userId]);
    if (!row) throw fail(404,'Draft not found in this person’s company record.');
    return row;
  }
  async function revise(input) {
    return locked(input,async conn=>{
      const ctx=await context(input,conn),row=await draftRow(conn,input);
      if(row.delivery_status!=='draft')throw fail(409,'This action is already recorded. Open its receipt.');
      if(row.facts_hash!==factsHash(ctx))throw fail(409,'The person’s record changed. Refresh and generate a new draft.');
      validateFollowupMessage({subject:input.subject,body:input.body,required:parse(row.required_parts_json)});
      const selection={...parse(row.selection_json),reason:String(input.reason || '').trim()};
      if(selection.reason.length>2000)throw fail(400,'Keep the internal decision reason under 2,000 characters.');
      await conn.execute('UPDATE hiring_followup_drafts SET subject=?,body=?,selection_json=?,updated_at=UTC_TIMESTAMP(3) WHERE id=?',[input.subject.trim(),input.body.trim(),JSON.stringify(selection),row.id]);
      return publicDraft({...row,subject:input.subject.trim(),body:input.body.trim(),selection_json:selection},ctx);
    });
  }
  async function reviewTask(conn,input,selection) {
    const due=selection.deadline ? utc(selection.deadline) : utc(now());
    const title=selection.action==='separation'?'Review employment separation':'Review follow-up response deadline';
    const [task]=await conn.execute(`INSERT INTO tasks (task_type,title,description,assigned_to_user_id,assigned_to_agency_id,assigned_by_user_id,status,is_private,due_date,metadata)
      VALUES ('custom',?,?,?,?,?,'pending',1,?,?)`,[title,
      `Review this person’s reply and delivery history. No automatic employment decision. ${selection.action==='separation'?'Review the agreement, recorded work and onboarding time, effective date, applicable notices, final pay, access and any client coverage.':''}`,
      input.actorUserId,input.agencyId,input.actorUserId,due,JSON.stringify({source:'people_followup',candidateUserId:input.userId,action:selection.action})]);
    return task.insertId;
  }
  async function confirm(input) {
    return locked(input,async conn=>{
      const row=await draftRow(conn,input);
      if(row.delivery_status!=='draft')return {id:row.id,status:row.delivery_status,communicationId:row.communication_id || null,replay:true};
      const ctx=await context(input,conn),selection=parse(row.selection_json);
      if (row.facts_hash!==factsHash(ctx) || reviewHash(row)!==input.reviewHash) throw fail(409,'The record or message changed. Review a fresh draft.');
      normalizeFollowupSelection(selection,ctx.facts,now());
      validateFollowupMessage({subject:row.subject,body:row.body,required:parse(row.required_parts_json)});
      if(input.confirmed!==true)throw fail(400,'Review the recipient, message and proposed outcome before confirming.');
      if(closing(selection.action) && (!selection.reason || input.reviewedDecision!==true)) throw fail(400,'Record the internal decision reason and confirm the agreement, work status, contact history and reported barriers were reviewed.');
      if(selection.offer && input.offerApproved!==true)throw fail(400,'Confirm you are authorized to offer the stated terms before sending.');
      if (selection.action!=='separation' && sendBlocker(ctx)) throw fail(409,sendBlocker(ctx));
      const [[pending]]=await conn.execute(`SELECT d.id FROM hiring_followup_drafts d LEFT JOIN user_communications c
        ON c.id=d.communication_id AND c.agency_id=d.agency_id AND c.user_id=d.candidate_user_id
        WHERE d.agency_id=? AND d.candidate_user_id=? AND d.delivery_status IN ('sending','pending','review')
        AND COALESCE(c.delivery_status,'') NOT IN ('sent','delivered','skipped','cancelled') LIMIT 1`,[input.agencyId,input.userId]);
      if(pending)throw fail(409,'A previous message needs delivery review. Check its receipt before sending another.');
      let taskId=null;
      await conn.beginTransaction();
      try {
        // Serialize with account lifecycle updates, then verify the source
        // projection again inside the transaction before applying a decision.
        await conn.execute('SELECT id FROM users WHERE id=? FOR UPDATE',[input.userId]);
        const fresh=await context(input,conn);
        if(row.facts_hash!==factsHash(fresh))throw fail(409,'The person’s record changed while preparing this action. Review a new draft.');
        if(['decline','withdraw'].includes(selection.action))await (dependencies.decision || recordNotHired)({actorUserId:input.actorUserId,agencyId:input.agencyId,candidateUserId:input.userId,companyId:input.companyId},{connection:conn});
        if (ctx.caseRow?.review_task_id) await conn.execute("UPDATE tasks SET status='completed',completed_at=COALESCE(completed_at,UTC_TIMESTAMP()) WHERE id=? AND assigned_to_agency_id=? AND JSON_UNQUOTE(JSON_EXTRACT(metadata,'$.source'))='people_followup' AND status='pending'",[ctx.caseRow.review_task_id,input.agencyId]);
        if (selection.deadline || selection.action==='separation')taskId=await reviewTask(conn,input,selection);
        await conn.execute(`INSERT INTO hiring_followup_cases (agency_id,candidate_user_id,status,employment_state,response_due_at,review_task_id,revision,updated_at) VALUES (?,?,?,?,?,?,1,UTC_TIMESTAMP(3))
          ON DUPLICATE KEY UPDATE status=VALUES(status),employment_state=VALUES(employment_state),response_due_at=VALUES(response_due_at),review_task_id=VALUES(review_task_id),revision=revision+1,updated_at=UTC_TIMESTAMP(3)`,
        [input.agencyId,input.userId,FOLLOWUP_ACTIONS[selection.action].status,selection.employment,selection.deadline?utc(selection.deadline):null,taskId]);
        await conn.execute('UPDATE hiring_followup_drafts SET delivery_status=?,action_applied_at=UTC_TIMESTAMP(3),updated_at=UTC_TIMESTAMP(3) WHERE id=?',[selection.action==='separation'?'review_only':'sending',row.id]);
        await event(conn,input,'action_confirmed',{draftId:row.id,action:selection.action,tone:selection.tone,reason:selection.reason,employment:selection.employment,deadline:selection.deadline,reviewTaskId:taskId});
        await conn.commit();
      }catch(error){await conn.rollback();throw error;}
      if(selection.action==='separation')return {id:row.id,status:'review_only',reviewTaskId:taskId,emailSent:false};
      let status='review',communicationId=null,redirected=false;
      try {
        const result=await (dependencies.send || sendNotificationEmail)({agencyId:input.agencyId,userId:input.userId,
          generatedByUserId:input.actorUserId,source:'manual',to:ctx.to,subject:row.subject,text:row.body,
          html:followupEmail(ctx.agency,row.subject,row.body),useProvidedSubject:true,senderIdentityId:ctx.routing.senderIdentityId,
          replyToOverride:ctx.routing.peopleOperationsEmail,templateType:'people_followup',triggerKey:PREHIRE_PORTAL_ACCESS_TRIGGER});
        communicationId=result?.communicationId || null;redirected=!!result?.redirected;
        status=result?.pendingApproval || result?.queued?'pending':result?.skipped || result?.blocked || result?.failed?'failed':result?.id?'sent':'review';
      }catch(error){communicationId=error?.communicationId || null;}
      await conn.execute('UPDATE hiring_followup_drafts SET delivery_status=?,communication_id=?,updated_at=UTC_TIMESTAMP(3) WHERE id=?',[status,communicationId,row.id]);
      await event(conn,input,'delivery_recorded',{draftId:row.id,status,communicationId,redirected});
      return {id:row.id,status,communicationId,reviewTaskId:taskId,redirected};
    });
  }
  async function logContact(input) {
    return locked(input,async conn=>{
      const ctx=await context(input,conn);
      const note=String(input.note || '').trim(),method=String(input.method),outcome=String(input.outcome);
      if(!['phone','email','portal','other'].includes(method) || !['attempt','response','note'].includes(outcome) || !note || note.length>2000)throw fail(400,'Choose a contact method and outcome and enter a note under 2,000 characters.');
      const occurredAt=new Date(input.occurredAt || now());
      if(!Number.isFinite(+occurredAt) || +occurredAt>+now()+300000 || +occurredAt<+now()-366*86400000)throw fail(400,'Choose when this contact occurred, within the past year.');
      await conn.beginTransaction();
      try {
        await event(conn,input,'contact',{method,outcome,note,occurredAt:occurredAt.toISOString()});
        await conn.execute(`INSERT INTO hiring_followup_cases (agency_id,candidate_user_id,status,last_response_at,revision,updated_at) VALUES (?,?,?,?,1,UTC_TIMESTAMP(3))
          ON DUPLICATE KEY UPDATE status=IF(VALUES(last_response_at) IS NOT NULL,'response_received',status),last_response_at=COALESCE(GREATEST(COALESCE(last_response_at,VALUES(last_response_at)),VALUES(last_response_at)),last_response_at),revision=revision+1,updated_at=UTC_TIMESTAMP(3)`,
        [input.agencyId,input.userId,outcome==='response'?'response_received':ctx.facts.caseStatus,outcome==='response'?utc(occurredAt):null]);
        if(outcome==='response' && ctx.caseRow?.review_task_id)await conn.execute("UPDATE tasks SET status='completed',completed_at=UTC_TIMESTAMP() WHERE id=? AND assigned_to_agency_id=? AND JSON_UNQUOTE(JSON_EXTRACT(metadata,'$.source'))='people_followup' AND status='pending'",[ctx.caseRow.review_task_id,input.agencyId]);
        await conn.commit();
      }catch(error){await conn.rollback();throw error;}
      return {ok:true,responsePaused:outcome==='response'};
    });
  }
  return {load,generate,revise,confirm,logContact};
}
