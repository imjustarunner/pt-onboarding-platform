import crypto from 'node:crypto';
import { reviewSnapshotToken, effectiveServiceDetails, pendingServiceDetails, reviewRequestsForDisplay } from '../services/clinicalSupervisorReview.service.js';
import pool from '../config/database.js';
import {providerBillingNpi} from '../services/providerBillingNpi.service.js';
import clinicalPool from '../config/clinicalDatabase.js';
import ClinicalEligibilityService from '../services/clinicalEligibility.service.js';
import { hasSchedulingBillingAccess } from '../services/schedulingBillingAccess.service.js';
import { encryptFamilyBilling, decryptFamilyBilling } from '../services/familyBillingEncryption.service.js';
import { loadReviewDocument, noteReviewContent } from '../services/clinicalReviewDocument.service.js';
import { getApprovedClinicalContext, clinicalVersionReference } from '../services/clinicalNoteVersionBilling.service.js';
import { getRevisionSummary } from '../services/clinicalNoteVersion.service.js';
import { hasBlockingSupervisorChanges } from '../services/billingClinicalApproval.service.js';
import { recordClaimEvent } from '../services/claimMdWorkflow.service.js';
import { resolveDocumentationPolicy, resolveNoteDocumentationPolicy, normalizeSupervisionPolicy, normalizePayerPolicy, policyError, parseObject, normalizeNoteType, nonBillableReviewTypes, requiredDocumentReviewTypes, validNpi, isNonBillableDocument, hasCurrentSupervisorCosign, documentReviewRequirement } from '../services/supervisedBillingPolicy.service.js';
import { withSupervisorTimeLock, reviewInterval, assertNoReviewTimeOverlap, assertNoMeetingOverlap } from '../services/supervisionReviewTime.service.js';
import { clinicalReviewContent, sharedNotePredicate } from '../services/supervisionCaseReview.service.js';
import { loadTreatmentPlanReview } from '../services/narrivaTreatmentPlanReview.service.js';
import { getTreatmentPlanApproval, completeTreatmentPlanSupervisorApproval } from '../services/treatmentPlanApproval.service.js';

const mysqlTime=v=>v instanceof Date?v.toISOString().slice(0,19).replace('T',' '):String(v);

export async function documentationScope(req, { write = false, supervisorOnly = false, reviewerOnly = false, noteScope = false } = {}) {
  const agencyId = Number(req.body?.agencyId || req.query?.agencyId), providerUserId = Number(req.params.providerId);
  if (!Number.isSafeInteger(agencyId) || agencyId < 1 || !Number.isSafeInteger(providerUserId) || providerUserId < 1) throw policyError(400, 'Agency and provider are required');
  await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId });
  const [[member]] = await pool.execute('SELECT user_id FROM user_agencies WHERE agency_id = ? AND user_id = ?', [agencyId, providerUserId]);
  if (!member) throw policyError(404, 'Provider is not in this agency');
  let policy = await resolveDocumentationPolicy(agencyId, providerUserId);
  let noteId = noteScope ? Number(req.body?.noteId || ((req.params.type || req.body?.documentType) === 'note' ? req.params.documentId || req.body?.documentId : 0)) : 0;
  if (noteScope && !noteId && req.params.activityId) {
    const [[activity]] = await pool.execute('SELECT note_id FROM cosign_review_activity WHERE id=? AND agency_id=? AND provider_user_id=? AND supervisor_user_id=?', [Number(req.params.activityId), agencyId, providerUserId, req.user.id]);
    noteId = Number(activity?.note_id || 0);
  }
  if (noteId) {
    const [[note]] = await clinicalPool.execute('SELECT * FROM clinical_notes WHERE id=? AND agency_id=? AND COALESCE(covering_rendered_by_user_id,provider_signed_by_user_id,created_by_user_id)=? AND is_deleted=0', [noteId, agencyId, providerUserId]);
    if (!note) throw policyError(404, 'Note not found for this provider.');
    policy = await resolveNoteDocumentationPolicy(note);
  }
  const assigned = Number(req.user.id) === policy.supervisorUserId;
  const reviewer = assigned || (policy.reviewSupervisorIds || []).includes(Number(req.user.id));
  const admin = ['admin','super_admin'].includes(req.user.role);
  if (supervisorOnly ? !assigned : reviewerOnly ? !reviewer : write ? !(assigned || admin) : !(reviewer || admin || Number(req.user.id) === providerUserId)) throw policyError(403, 'Assigned supervisor or agency administrator access required');
  return { agencyId, providerUserId, policy, canManage: assigned || admin, canAttest: assigned, canReview: reviewer };
}
export async function getSupervisionDocumentationPolicy(req, res, next) {
  try { const s = await documentationScope(req); res.json({ policy: s.policy, canManage: s.canManage, canAttest: s.canAttest, canReview: s.canReview, noteTypes: await nonBillableReviewTypes(s.agencyId) }); } catch(e) { next(e); }
}
export async function saveSupervisionDocumentationPolicy(req, res, next) {
  try {
    const s = await documentationScope(req, { write: true });
    if (!s.policy.supervisorUserId) throw policyError(409, 'Assign a clinical or billing supervisor first');
    const reason = String(req.body.reason || '').trim();
    if (!reason || reason.length > 1000) throw policyError(400, 'A policy change reason is required');
    const policy = normalizeSupervisionPolicy(req.body.policy || {}, await nonBillableReviewTypes(s.agencyId));
    // Serialize policy changes against user membership so stale settings cannot overwrite a newer version.
    const db = await pool.getConnection();
    try {
      await db.beginTransaction();
      await db.execute('SELECT user_id FROM user_agencies WHERE agency_id = ? AND user_id = ? FOR UPDATE', [s.agencyId, s.providerUserId]);
      const [[last]] = await db.execute('SELECT id FROM clinical_supervision_policies WHERE agency_id = ? AND provider_user_id = ? ORDER BY id DESC LIMIT 1 FOR UPDATE', [s.agencyId,s.providerUserId]);
      if (Number(req.body.version || 0) !== Number(last?.id || 0)) throw policyError(409, 'Supervision policy changed. Reload before saving.');
      await db.execute('INSERT INTO clinical_supervision_policies (agency_id, provider_user_id, supervisor_user_id, policy_json, changed_by_user_id, reason) VALUES (?, ?, ?, ?, ?, ?)', [s.agencyId,s.providerUserId,s.policy.supervisorUserId,JSON.stringify(policy),req.user.id,reason]);
      await db.commit();
    } catch(e) { await db.rollback(); throw e; } finally { db.release(); }
    res.json({ ok: true });
  } catch(e) { next(e); }
}
async function billingScope(req) {
  const agencyId = Number(req.body?.agencyId || req.query?.agencyId);
  if (!Number.isSafeInteger(agencyId) || agencyId < 1) throw policyError(400,'Agency is required');
  if (!await hasSchedulingBillingAccess(req.user,agencyId)) throw policyError(403,'Billing access required');
  return agencyId;
}
export async function listSupervisedPayerPolicies(req,res,next) {
  try {
    const agencyId = await billingScope(req);
    const [rows] = await pool.execute(`SELECT p.* FROM billing_payer_policy_versions p
      WHERE agency_id = ? AND NOT EXISTS (SELECT 1 FROM billing_payer_policy_versions newer WHERE newer.agency_id = p.agency_id AND newer.payer_id = p.payer_id AND newer.plan_type = p.plan_type AND newer.id > p.id)
      ORDER BY payer_id, plan_type`,[agencyId]);
    res.json({ items: rows.map(r => ({ ...parseObject(r.policy_json), version:r.id, updatedAt:r.created_at })) });
  } catch(e) { next(e); }
}
export async function supervisedProviderReadiness(req,res,next) {
  try {
    const agencyId=await billingScope(req);
    const [rows]=await pool.execute(`SELECT DISTINCT u.id,u.first_name,u.last_name FROM users u JOIN user_agencies ua ON ua.user_id=u.id
      WHERE ua.agency_id=? AND ua.is_active=1 AND (u.role IN ('provider','provider_plus','supervisor') OR EXISTS (
        SELECT 1 FROM user_info_values v JOIN user_info_field_definitions d ON d.id=v.field_definition_id
        WHERE v.user_id=u.id AND (d.agency_id=ua.agency_id OR d.agency_id IS NULL)
          AND d.field_key IN ('provider_identity_npi_number','npi_number','provider_npi_number','provider_npi','npi')
          AND NULLIF(TRIM(v.value),'') IS NOT NULL)) ORDER BY u.last_name,u.first_name`,[agencyId]);
    res.json({providers:await Promise.all(rows.map(async u=>{const npi=await providerBillingNpi({agencyId,userId:u.id});
      return {id:u.id,name:[u.first_name,u.last_name].filter(Boolean).join(' '),npi,npiValid:validNpi(npi)};}))});
  }catch(e){next(e);}
}
export async function saveSupervisedPayerPolicy(req,res,next) {
  let db;
  try {
    const agencyId = await billingScope(req), policy = normalizePayerPolicy(req.body.policy || {}), reason=String(req.body.reason || '').trim();
    if (!reason || reason.length > 1000) throw policyError(400,'A policy change reason is required');
    db = await pool.getConnection(); await db.beginTransaction();
    await db.execute('SELECT id FROM agencies WHERE id = ? FOR UPDATE',[agencyId]);
    const [[last]] = await db.execute('SELECT id FROM billing_payer_policy_versions WHERE agency_id = ? AND payer_id = ? AND plan_type = ? ORDER BY id DESC LIMIT 1 FOR UPDATE',[agencyId,policy.payerId,policy.planType]);
    if (Number(req.body.version || 0) !== Number(last?.id || 0)) throw policyError(409,'Payer policy changed. Reload before saving.');
    await db.execute('INSERT INTO billing_payer_policy_versions (agency_id,payer_id,plan_type,policy_json,changed_by_user_id,reason) VALUES (?,?,?,?,?,?)',[agencyId,policy.payerId,policy.planType,JSON.stringify(policy),req.user.id,reason]);
    await db.commit();res.json({ok:true});
  } catch(e) { if(db) await db.rollback();next(e); } finally {db?.release();}
}
export async function listDocumentationReviewTime(req,res,next) {
  try { const s=await documentationScope(req); const [items]=await pool.execute('SELECT * FROM supervision_review_time WHERE agency_id = ? AND supervisee_user_id = ? AND supervisor_user_id = ? ORDER BY start_at DESC LIMIT 200',[s.agencyId,s.providerUserId,req.user.id]); res.json({items}); } catch(e) {next(e);}
}
export async function saveDocumentationReviewTime(req,res,next) {
  try {
    const s=await documentationScope(req,{reviewerOnly:true}), interval=reviewInterval(req.body), requestId=String(req.body.requestId || '');
    if (!/^[a-zA-Z0-9-]{8,64}$/.test(requestId) || !['documentation_review','rendering_provider_oversight'].includes(req.body.activityType)) throw policyError(400,'Activity and request ID are required');
    if(req.body.activityType==='rendering_provider_oversight' && !s.canAttest) throw policyError(403,'Rendering provider oversight must be recorded by the responsible oversight supervisor');
    const refs=req.body.documents || [];
    if (!Array.isArray(refs) || refs.length>100 || refs.some(r=>!['note','treatment_plan'].includes(r.type) || !Number.isSafeInteger(r.id) || r.id<1)) throw policyError(400,'Invalid document references');
    for (const ref of refs) await loadReviewDocument(s,ref.type,ref.id);
    const item = await withSupervisorTimeLock([req.user.id],async db=>{
      const [[existing]]=await db.execute('SELECT * FROM supervision_review_time WHERE supervisor_user_id = ? AND request_id = ?',[req.user.id,requestId]);
      if(existing) {
        if (Number(existing.agency_id)!==s.agencyId || Number(existing.supervisee_user_id)!==s.providerUserId || mysqlTime(existing.start_at)!==interval.startAt || mysqlTime(existing.end_at)!==interval.endAt || existing.activity_type!==req.body.activityType || existing.timezone!==req.body.timezone || (req.body.attested===true && existing.status==='planned') || JSON.stringify(parseObject(existing.document_refs_json))!==JSON.stringify(refs)) throw policyError(409,'Request ID already used');
        return existing;
      }
      await assertNoReviewTimeOverlap(db,[req.user.id],interval.startAt,interval.endAt);
      await assertNoMeetingOverlap(db,req.user.id,interval.startAt,interval.endAt);
      const [result]=await db.execute(`INSERT INTO supervision_review_time (agency_id,supervisor_user_id,supervisee_user_id,start_at,end_at,timezone,status,activity_type,document_refs_json,attested_at,request_id)
        VALUES (?,?,?,?,?,?,?,?,?,IF(? = 1, UTC_TIMESTAMP(), NULL),?)`,[s.agencyId,req.user.id,s.providerUserId,interval.startAt,interval.endAt,req.body.timezone,req.body.attested===true?'attested':'planned',req.body.activityType,JSON.stringify(refs),req.body.attested===true?1:0,requestId]);
      return {id:result.insertId};
    }); res.status(201).json({item});
  } catch(e) {next(e);}
}
export async function changeDocumentationReviewTime(req,res,next) {
  try {
    const s=await documentationScope(req,{reviewerOnly:true}), id=Number(req.params.timeId);
    await withSupervisorTimeLock([req.user.id],async db=>{
      const [[item]]=await db.execute('SELECT * FROM supervision_review_time WHERE id = ? AND agency_id = ? AND supervisee_user_id = ? AND supervisor_user_id = ?',[id,s.agencyId,s.providerUserId,req.user.id]);
      if(!item) throw policyError(404,'Review time not found');
      if(req.body.action==='void') {
        const reason=String(req.body.reason || '').trim();if(!reason || reason.length>1000)throw policyError(400,'A void reason is required');
        await db.execute("UPDATE supervision_review_time SET status = 'void', voided_at = UTC_TIMESTAMP(), void_reason = ? WHERE id = ? AND status <> 'void'",[reason,id]);
      } else if(req.body.action==='attest' && req.body.attested===true && item.status==='planned') {
        if(item.activity_type==='rendering_provider_oversight' && !s.canAttest) throw policyError(403,'Only the responsible oversight supervisor can attest this RPO entry');
        const end = item.end_at instanceof Date ? item.end_at : new Date(`${String(item.end_at).replace(' ','T')}Z`);
        if(end>new Date())throw policyError(400,'Cannot attest future work');
        await assertNoReviewTimeOverlap(db,[req.user.id],item.start_at,item.end_at,id);
        await assertNoMeetingOverlap(db,req.user.id,item.start_at,item.end_at);
        await db.execute("UPDATE supervision_review_time SET status = 'attested', attested_at = UTC_TIMESTAMP() WHERE id = ? AND status = 'planned'",[id]);
      } else throw policyError(409,'This entry cannot be attested. Correct it by voiding and recording a replacement.');
    });res.json({ok:true});
  } catch(e){next(e);}
}
export async function getSuperviseeReviewDocument(req,res,next) {
  try {
    const s=await documentationScope(req,{noteScope:true});
    if(!['note','treatment_plan'].includes(req.params.type))throw policyError(400,'Invalid document type');
    const d=await loadReviewDocument(s,req.params.type,Number(req.params.documentId));
    const planApproval = d.plan ? await getTreatmentPlanApproval(d.plan) : null;
    const canReviewPlan = !!planApproval?.providerApproved && Number(planApproval.supervisorUserId) === Number(req.user.id)
      && Number(d.plan.created_by_user_id) === Number(s.providerUserId);
    const documentationReview = planApproval?.providerApproved ? await loadTreatmentPlanReview(d.plan, d.hash) : null;
    let reviewSnapshot = null, snapshotToken = null, versions = null;
    if (req.params.type === 'note') {
      const [[liveSession]] = d.row.clinical_session_id ? await clinicalPool.execute('SELECT * FROM clinical_sessions WHERE id=? AND agency_id=?',[d.row.clinical_session_id,s.agencyId]) : [[{}]];
      const approved = await getApprovedClinicalContext({ note: d.row, session: liveSession });
      d.row = approved.note;
      const session = approved.session;
      versions = await getRevisionSummary({ noteId: d.row.id, agencyId: s.agencyId });
      if (d.row.clinical_version_id) {
        d.content = noteReviewContent(d.row.note_payload, d.row.clinical_version_addenda || []);
        d.row.legacy_review_content_hash = crypto.createHash('sha256').update(noteReviewContent(d.row.note_payload, d.row.clinical_version_signed_addenda || d.row.clinical_version_addenda || [])).digest('hex');
        d.hash = d.row.clinical_version_content_hash;
      }
      const metadata = parseObject(d.row.metadata_json);
      snapshotToken = reviewSnapshotToken(d.row,session || {});
      reviewSnapshot = {serviceTimeZone:session?.source_timezone || 'America/Denver',effectiveServiceDetails:effectiveServiceDetails(d.row,session || {}),pendingServiceDetails:pendingServiceDetails(metadata),serviceDetailAmendments:metadata.serviceDetailAmendments || [],reviewRequests:reviewRequestsForDisplay(metadata),dateOfService:metadata.dateOfService || null,serviceCode:metadata.serviceCode || session?.service_code || null,providerSignedAt:d.row.provider_signed_at,isBillable:!isNonBillableDocument(d.row),clinicalVersion:clinicalVersionReference(d.row)};
    }
    const cosignCurrent=hasCurrentSupervisorCosign(d.row,s.policy.supervisorUserId,d.hash);
    const legacyCosignAllowed = !versions?.pendingRevisionId && Number(d.row.clinical_version_number || 1) === 1;
    await pool.execute(`INSERT INTO supervision_case_review_events (agency_id,provider_user_id,reviewer_user_id,client_id,event_type,content_hash) VALUES (?,?,?,?,'view',?)`,[s.agencyId,s.providerUserId,req.user.id,d.row.client_id,d.hash]);
    res.json({planApproval,canReviewPlan,documentationReview,reviewSnapshotToken:snapshotToken,reviewSnapshot,versions,clinicalVersion:clinicalVersionReference(d.row),canCosign:s.canAttest&&legacyCosignAllowed,canTrackCosignTime:req.params.type==='note'&&s.canAttest&&legacyCosignAllowed&&Number(req.user.id)!==s.providerUserId&&Number(d.row.provider_signed_by_user_id)!==Number(req.user.id)&&!!d.row.provider_signed_at&&!cosignCurrent,content:clinicalReviewContent(d.content),contentHash:d.hash,cosignedAt:cosignCurrent?d.row.supervisor_cosigned_at:null,amendmentSignoffRequired:!!versions?.pendingRevisionId||(!cosignCurrent && Number(d.row.addendum_count || 0)>0)});
  }catch(e){next(e);}
}
export async function listSuperviseeDocumentReviews(req,res,next) {
  try {
    const s=await documentationScope(req), page=Number(req.query.page || 1), clientId=Number(req.query.clientId || 0);
    if(!Number.isSafeInteger(page)||page<1||page>10000||!Number.isSafeInteger(clientId)||clientId<0)throw policyError(400,'Invalid document page or client');
    const values=[s.agencyId,s.providerUserId,...(clientId?[clientId]:[])], offset=(page-1)*100;
    const [notes]=await clinicalPool.execute(`SELECT n.*, (SELECT COUNT(*) FROM clinical_note_addenda a WHERE a.clinical_note_id=n.id AND a.agency_id=n.agency_id) AS addendum_count FROM clinical_notes n WHERE n.agency_id = ? AND n.created_by_user_id = ? AND n.is_deleted = 0 AND n.provider_signed_at IS NOT NULL AND ${sharedNotePredicate('n')} ${clientId?'AND n.client_id=?':''} ORDER BY n.updated_at DESC, n.id DESC LIMIT 100 OFFSET ${offset}`,values);
    const approvedNotes = await Promise.all(notes.map(async note => (await getApprovedClinicalContext({ note })).note));
    const [planCandidates]=await clinicalPool.execute(`SELECT p.id,p.client_id,p.created_by_user_id,p.title,p.status,p.created_at FROM clinical_treatment_plans p WHERE p.agency_id = ? AND (p.created_by_user_id = ? OR EXISTS (SELECT 1 FROM clinical_notes n WHERE n.agency_id=p.agency_id AND n.client_id=p.client_id AND n.created_by_user_id=? AND n.is_deleted=0 AND n.provider_signed_at IS NOT NULL AND ${sharedNotePredicate('n')})) AND p.status IN ('draft','active','final') ${clientId?'AND p.client_id=?':''} ORDER BY p.id DESC LIMIT 100 OFFSET ${offset}`,[s.agencyId,s.providerUserId,s.providerUserId,...(clientId?[clientId]:[])]);
    const draftPlanIds = planCandidates.filter(plan => plan.status === 'draft' && Number(plan.created_by_user_id) === s.providerUserId)
      .map(plan => plan.id);
    const [providerSignoffs] = draftPlanIds.length ? await pool.execute(
      `SELECT DISTINCT treatment_plan_id FROM clinical_treatment_plan_provider_signoffs
        WHERE agency_id=? AND provider_user_id=? AND treatment_plan_id IN (${draftPlanIds.map(() => '?').join(',')})`,
      [s.agencyId, s.providerUserId, ...draftPlanIds]
    ) : [[]];
    const signedPlanIds = new Set(providerSignoffs.map(row => Number(row.treatment_plan_id)));
    const plans = planCandidates.filter(plan => plan.status !== 'draft' || signedPlanIds.has(Number(plan.id)));
    const reviewFilters=[], reviewIds=[];
    for(const [type,rows] of [['note',approvedNotes],['treatment_plan',plans]]) if(rows.length) {
      reviewFilters.push(`(r.document_type=? AND r.document_id IN (${rows.map(()=>'?').join(',')}))`);
      reviewIds.push(type,...rows.map(r=>r.id));
    }
    const [reviews]=reviewFilters.length ? await pool.execute(`SELECT r.id,r.document_type,r.document_id,r.outcome,r.created_at,r.content_hash,r.feedback_encrypted FROM clinical_document_reviews r
      WHERE r.agency_id=? AND r.provider_user_id=? AND (${reviewFilters.join(' OR ')})
      AND NOT EXISTS (SELECT 1 FROM clinical_document_reviews newer WHERE newer.agency_id=r.agency_id AND newer.provider_user_id=r.provider_user_id AND newer.document_type=r.document_type AND newer.document_id=r.document_id AND newer.id>r.id)`,[s.agencyId,s.providerUserId,...reviewIds]) : [[]];
    const documents=[...approvedNotes.map(n=>({id:n.id,nonBillable:isNonBillableDocument(n),clientId:n.client_id,authorUserId:n.created_by_user_id,createdAt:n.created_at,type:'note',noteType:normalizeNoteType(n.note_type || parseObject(n.metadata_json).noteType),title:n.title,clinicalVersion:clinicalVersionReference(n),signedAt:n.provider_signed_at,cosignedAt:null,amendmentSignoffRequired:n.clinical_version_id ? !!n.clinical_version_pending_id : Number(n.addendum_count || 0)>0,cosignDueAt:n.provider_signed_at ? new Date(new Date(n.provider_signed_at).getTime()+Number(parseObject(n.metadata_json).supervisionPolicyAtSignature?.cosignDueDays || s.policy.cosignDueDays)*86400000).toISOString():null})),...plans.map(p=>({id:p.id,nonBillable:true,clientId:p.client_id,authorUserId:p.created_by_user_id,createdAt:p.created_at,type:'treatment_plan',noteType:'TREATMENT_PLAN',title:p.title,awaitingPlanReview:p.status==='draft'}))];
    const cache=new Map();
    for(const d of documents) {
      const key=`${d.clientId}:${String(d.createdAt).slice(0,10)}`;
      if(!cache.has(key))cache.set(key,await requiredDocumentReviewTypes(s.agencyId,d.clientId,d.createdAt));
      Object.assign(d,documentReviewRequirement({note_type:d.noteType,addendum_count:d.amendmentSignoffRequired?1:0,metadata_json:{nonBillable:d.nonBillable}},s.policy,cache.get(key)));
      d.latestReview=reviews.find(r=>r.document_type===d.type&&Number(r.document_id)===Number(d.id))||null;
      const row=d.type==='note'?approvedNotes.find(n=>Number(n.id)===Number(d.id)):null;
      if (row) d.changesNeeded = hasBlockingSupervisorChanges(parseObject(row.metadata_json).reviewRequests);
      if(d.latestReview || row?.supervisor_cosigned_at) {
        const current=await loadReviewDocument(s,d.type,d.id);
        if(row && hasCurrentSupervisorCosign(current.row,(await resolveNoteDocumentationPolicy(current.row)).supervisorUserId,current.hash)){ d.cosignedAt=current.row.supervisor_cosigned_at; d.amendmentSignoffRequired=false; }
        if(d.latestReview)d.latestReview={id:d.latestReview.id,outcome:d.latestReview.outcome,created_at:d.latestReview.created_at,stale:d.latestReview.content_hash!==current.hash,
          feedback:decryptFamilyBilling(d.latestReview.feedback_encrypted,`document-review:${s.agencyId}:${d.type}:${d.id}`)?.feedback || ''};
      }
    }
    res.json({documents,page,hasMore:notes.length===100||planCandidates.length===100});
  }catch(e){next(e);}
}
export async function recordSuperviseeDocumentReview(req,res,next) {
  try {
    const s=await documentationScope(req,{reviewerOnly:true,noteScope:true}), type=req.body.documentType,id=Number(req.body.documentId);
    if(!['note','treatment_plan'].includes(type)||!['approved','changes_requested'].includes(req.body.outcome)||req.body.attested!==true)throw policyError(400,'Document, outcome and review attestation are required');
    const {hash,row,plan}=await loadReviewDocument(s,type,id), feedback=String(req.body.feedback || '').trim();
    const clinicalVersion = type === 'note' ? clinicalVersionReference(row) : null;
    if(req.body.contentHash!==hash)throw policyError(409,'Document changed or was not opened. Read the latest version before attesting.');
    let reviewedPlan = null;
    if (type === 'treatment_plan') {
      const approval = await getTreatmentPlanApproval(plan);
      if (Number(plan.created_by_user_id) !== Number(s.providerUserId) || Number(approval.supervisorUserId) !== Number(req.user.id)) {
        throw policyError(403, 'Review this plan under its own author and assigned clinical supervisor.');
      }
      if (!approval.providerApproved) throw policyError(409, 'The provider must review and sign this plan version before supervisor review.');
      if (req.body.outcome === 'approved') reviewedPlan = plan;
    }
    if(feedback.length>4000 || (req.body.outcome==='changes_requested'&&!feedback))throw policyError(400,'Describe the requested changes (up to 4000 characters)');
    await pool.execute('INSERT INTO clinical_document_reviews (agency_id,provider_user_id,supervisor_user_id,document_type,document_id,content_hash,outcome,feedback_encrypted) VALUES (?,?,?,?,?,?,?,?)',[s.agencyId,s.providerUserId,req.user.id,type,id,hash,req.body.outcome,encryptFamilyBilling({feedback,clinicalVersion},`document-review:${s.agencyId}:${type}:${id}`)]);
    let planSharing = null;
    if (reviewedPlan) {
      const approvedPlan = await completeTreatmentPlanSupervisorApproval(reviewedPlan,{actorUserId:req.user.id});
      const { shareGuardianPlanRevision } = await import('../services/guardianPlanProgress.service.js');
      try { planSharing = await shareGuardianPlanRevision({ plan: approvedPlan, actorUserId: req.user.id, notify:false }); }
      catch { planSharing = { shared: 0, followUpRequired: true }; }
    }
    if(type==='note' && req.body.outcome==='changes_requested') {
      const [claims]=await clinicalPool.execute("SELECT id,claimmd_connection_id FROM clinical_claims WHERE agency_id = ? AND clinical_note_id = ? AND is_deleted = 0 AND claim_lifecycle NOT IN ('draft','ready','rejected')",[s.agencyId,id]);
      for(const claim of claims)await recordClaimEvent({agencyId:s.agencyId,claimId:claim.id,connectionId:claim.claimmd_connection_id||`agency:${s.agencyId}`,eventKey:`documentation-changes:${id}:${hash}:${Date.now()}`,eventType:'documentation_followup',actorUserId:req.user.id,payload:{message:'Supervisor requested a documentation amendment after submission. Review whether a corrected claim or payer follow-up is required.',documentId:id}});
    }
    res.json({ok:true,clinicalVersion,planSharing});
  }catch(e){next(e);}
}
