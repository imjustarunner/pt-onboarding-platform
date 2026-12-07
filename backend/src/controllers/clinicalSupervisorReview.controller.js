import { maybeEncryptNotePayload } from '../services/clinicalNoteCrypto.service.js';
import { requireStaffPlanActor } from '../utils/planStaffAccess.js';
import { getMedicalBillingFlags } from '../services/medicalBillingFlags.service.js';
import clinicalPool from '../config/clinicalDatabase.js';
import pool from '../config/database.js';
import ClinicalNote from '../models/clinical/ClinicalNote.model.js';
import User from '../models/User.model.js';
import ClinicalEligibilityService from '../services/clinicalEligibility.service.js';
import { resolveNoteDocumentationPolicy, parseObject, policyError } from '../services/supervisedBillingPolicy.service.js';
import { appendReviewRequest, acknowledgeReviewRequest, reviewRequestsForDisplay, lockedNoteMutation, noteAuthorId, reviewSnapshotToken } from '../services/clinicalSupervisorReview.service.js';
import { ensureOriginalRevision, getRevisionSummary, listPendingRevisionWork } from '../services/clinicalNoteVersion.service.js';

async function ensureLockedHistory(db, note) {
  const [[session]] = await db.execute('SELECT * FROM clinical_sessions WHERE id=? AND agency_id=?', [note.clinical_session_id,note.agency_id]);
  await ensureOriginalRevision({db,note,session:session || {}});
  return (await getRevisionSummary({noteId:note.id,agencyId:note.agency_id},db)).effectiveRevision;
}
async function reviewAudit(db, note, revision, request, actorUserId, eventType) {
  await db.execute(`INSERT INTO clinical_note_revision_audit(clinical_note_id,agency_id,revision_id,event_type,actor_user_id,content_hash,event_json)
    VALUES(?,?,?,?,?,?,?)`, [note.id,note.agency_id,request.revisionId || revision.id,eventType,actorUserId,request.revisionContentHash || revision.contentHash,JSON.stringify({requestId:request.id,action:request.action})]);
}

async function noteScope(req, supervisor = false) {
  const note = await ClinicalNote.findById(Number(req.params.noteId));
  if (!note || note.is_deleted) throw policyError(404,'Note not found.');
  const requested = Number(req.body?.agencyId || req.query?.agencyId || req.medicalBillingAgencyId);
  if (requested !== Number(note.agency_id)) throw policyError(404,'Note not found in this agency.');
  await ClinicalEligibilityService.ensureAgencyAccess({requireClinicalService:true,reqUser:req.user,agencyId:note.agency_id});
  if (supervisor) {
    const policy = await resolveNoteDocumentationPolicy(note);
    if (Number(policy.supervisorUserId) !== Number(req.user.id) || [noteAuthorId(note),Number(note.provider_signed_by_user_id)].includes(Number(req.user.id))) throw policyError(403,'Only the assigned responsible supervisor can review this note.');
  }
  return note;
}
export async function postSupervisorReview(req,res,next) {
  try {
    const note = await noteScope(req,true);
    const documentationOnly = req.body.documentationOnly === true;
    const result = await lockedNoteMutation({noteId:note.id,agencyId:note.agency_id,contentHash:req.body.contentHash || '',snapshotToken:req.body.reviewSnapshotToken,mutate:async({db,note:locked,meta,current})=>{
      const revision = await ensureLockedHistory(db,locked);
      const r = appendReviewRequest(meta,{action:req.body.action,message:req.body.message,correction:req.body.correction,allowDocumentationAddendum:documentationOnly,actorUserId:req.user.id,contentHash:current.hash});
      r.revisionId=revision.id; r.revisionContentHash=revision.contentHash;
      await reviewAudit(db,locked,revision,r,req.user.id,'review_requested');
      const effective = current.row || locked;
      const reviewSnapshot = { ...effective, metadata_json: { ...parseObject(effective.metadata_json), reviewRequests: meta.reviewRequests } };
      return { request: r, reviewSnapshotToken: reviewSnapshotToken(reviewSnapshot, current.session || {}) };
    }});
    res.status(201).json({ok:true,claimOnHold:result.request.action === 'changes_needed' && !documentationOnly,
      reviewRequest:reviewRequestsForDisplay({reviewRequests:[result.request]})[0], reviewSnapshotToken:result.reviewSnapshotToken});
  } catch(e) { next(e); }
}
export async function acknowledgeNoteReview(req,res,next) {
  try {
    const note = await noteScope(req);
    const request = await lockedNoteMutation({noteId:note.id,agencyId:note.agency_id,mutate:async({db,meta,note:current})=>{
      const revision = await ensureLockedHistory(db,current);
      if ((meta.reviewRequests || []).some(r=>r.id===req.params.requestId && r.source==='clinical_revision')) throw policyError(409,'Open the exact amended version and acknowledge it from Amendments and versions.');
      const result=acknowledgeReviewRequest(meta,req.params.requestId,req.user.id,noteAuthorId(current));
      await reviewAudit(db,current,revision,result,req.user.id,'review_acknowledged');
      return result;
    }});
    res.json({ok:true,reviewRequest:reviewRequestsForDisplay({reviewRequests:[request]})[0]});
  } catch(e) { next(e); }
}
export async function listMyNoteReviewWork(req,res,next) {
  try {
    requireStaffPlanActor(req.user);
    const requestedAgencyId = req.query.agencyId == null ? null : Number(req.query.agencyId);
    if (requestedAgencyId !== null && (!Number.isSafeInteger(requestedAgencyId) || requestedAgencyId < 1)) throw policyError(400,'Provide a valid agencyId.');
    const [candidates] = await clinicalPool.execute(`SELECT n.id,n.agency_id,n.client_id,n.title,n.metadata_json,h.pending_revision_id FROM clinical_notes n
      LEFT JOIN clinical_note_revision_heads h ON h.clinical_note_id=n.id AND h.agency_id=n.agency_id
      WHERE (CASE WHEN n.covering_rendered_by_user_id IS NOT NULL THEN n.created_by_user_id ELSE COALESCE(n.provider_signed_by_user_id,n.created_by_user_id) END)=? AND n.is_deleted=0
        AND JSON_LENGTH(JSON_EXTRACT(n.metadata_json,'$.reviewRequests'))>0 ${requestedAgencyId ? 'AND n.agency_id=?' : ''}
      ORDER BY n.updated_at DESC LIMIT 1000`,[req.user.id,...(requestedAgencyId ? [requestedAgencyId] : [])]);
    const permitted = new Set();
    const memberships=await User.getAgencies(req.user.id);
    const activeAgencyIds=(memberships || []).filter(a=>a.is_active!==0 && !a.is_archived && (!requestedAgencyId || Number(a.id)===requestedAgencyId) && (!req.auricwellPreview || Number(a.id)===Number(req.auricwellPreview.agencyId))).map(a=>Number(a.id));
    for (const agencyId of new Set(activeAgencyIds)) {
      try {
        await ClinicalEligibilityService.ensureAgencyAccess({requireClinicalService:true,reqUser:req.user,agencyId});
        const [[agency]] = await pool.execute('SELECT feature_flags FROM agencies WHERE id=? AND is_active=1 AND COALESCE(is_archived,0)=0',[agencyId]);
        if (agency && getMedicalBillingFlags(agency).clinicalChartEnabled) permitted.add(agencyId);
      } catch(e) { if (![403,404].includes(e.status)) throw e; }
    }
    const notes = candidates.filter(n=>permitted.has(Number(n.agency_id)));
    const authorWork=(await listPendingRevisionWork({agencyIds:[...permitted],actorUserId:req.user.id})).filter(item=>item.nextAction==='author_sign');
    const ids = [...new Set([...notes.map(n=>n.client_id),...authorWork.map(item=>item.clientId)].filter(Boolean))];
    const [clients] = ids.length ? await pool.execute(`SELECT id,agency_id,full_name,initials FROM clients WHERE id IN (${ids.map(()=>'?').join(',')})`,ids) : [[]];
    const items = notes.flatMap(note=>{
      const agencyId=Number(note.agency_id), meta=parseObject(note.metadata_json), client=clients.find(c=>Number(c.id)===Number(note.client_id));
      return reviewRequestsForDisplay(meta).filter(r=>!r.resolvedAt&&!r.acknowledgedAt&&!r.dismissedAt
        && !(r.correctionSubmittedRevisionId && meta.supervisorQueue?.status === 'awaiting_supervisor'
          && Number(r.correctionSubmittedRevisionId) === Number(note.pending_revision_id))).map(r=>({id:`review_${note.id}_${r.id}`,requestId:r.id,clinicalNoteId:note.id,agencyId,clientId:note.client_id,clientName:client?.full_name || client?.initials || meta.clientName || '',title:note.title,date:meta.dateOfService || null,serviceCode:meta.serviceCode || null,status:r.action,action:r.action,resolutionMode:r.resolutionMode,message:r.message,createdByUserId:r.createdByUserId,createdAt:r.createdAt,acknowledgedAt:r.acknowledgedAt,source:r.source,revisionId:r.revisionId || null,revisionContentHash:r.revisionContentHash || r.contentHash || null}));
    });
    for (const item of authorWork) {
      const client=clients.find(c=>Number(c.id)===item.clientId && Number(c.agency_id)===item.agencyId);
      items.push({id:`revision_${item.clinicalNoteId}_${item.revisionId}`,requestId:null,clinicalNoteId:item.clinicalNoteId,agencyId:item.agencyId,clientId:item.clientId,clientName:client?.full_name || client?.initials || '',title:item.title,date:item.dateOfService,serviceCode:item.serviceCode,status:'changes_needed',action:'changes_needed',
        message:`Review and sign clinical version ${item.revisionNumber}. Reason: ${item.reason}`,createdByUserId:item.proposedByUserId,createdAt:item.createdAt,acknowledgedAt:null,source:'clinical_revision_proposal',revisionId:item.revisionId,revisionContentHash:item.contentHash,revisionAction:'author_sign'});
    }
    const reviewerIds=[...new Set(items.map(item=>Number(item.createdByUserId)).filter(id=>Number.isSafeInteger(id)&&id>0))];
    if(reviewerIds.length){
      const [reviewers]=await pool.execute(`SELECT id,first_name,last_name FROM users WHERE id IN (${reviewerIds.map(()=>'?').join(',')})`,reviewerIds);
      for(const item of items){const reviewer=reviewers.find(row=>Number(row.id)===Number(item.createdByUserId));if(reviewer)item.createdByName=[reviewer.first_name,reviewer.last_name].filter(Boolean).join(' ');}
    }
    res.json({items,hasMore:candidates.length===1000});
  } catch(e) { next(e); }
}
export async function correctNoteServiceDetails(req,res,next) {
  try {
    await noteScope(req,true);
    throw policyError(409,'Open Amendments and versions to correct the encounter, then sign and submit the exact amended version. The original signed note and its approvals are preserved.');
  } catch(e) { next(e); }
}

export async function addNoteReviewToSupervisionAgenda(req,res,next) {
  let db;
  try {
    const note=await noteScope(req);
    const request=(parseObject(note.metadata_json).reviewRequests || []).find(item=>item.id===req.params.requestId && ['review_acknowledge','feedback'].includes(item.action) && item.source==='supervisor');
    if (!request || !/^[a-f0-9-]{36}$/i.test(request.id) || Number(req.user.id)!==noteAuthorId(note)) {
      throw policyError(404,'Supervision comment not found for this note.');
    }
    db=await pool.getConnection();
    await db.beginTransaction();
    const [[meeting]]=await db.execute(`SELECT id,DATE_FORMAT(start_at,'%Y-%m-%dT%H:%i:%sZ') AS start_utc
      FROM supervision_sessions WHERE agency_id=? AND supervisor_user_id=?
      AND supervisee_user_id=? AND LOWER(COALESCE(session_type,'individual'))='individual'
      AND COALESCE(UPPER(status),'')<>'CANCELLED' AND start_at>UTC_TIMESTAMP()
      ORDER BY start_at,id LIMIT 1 FOR UPDATE`,[note.agency_id,request.createdByUserId,req.user.id]);
    if (!meeting) throw policyError(409,'No upcoming individual supervision meeting was found with this supervisor.');
    await db.execute(`INSERT INTO meeting_agendas(agency_id,meeting_type,meeting_id,created_by_user_id)
      VALUES(?,'supervision_session',?,?) ON DUPLICATE KEY UPDATE id=id`,[note.agency_id,meeting.id,req.user.id]);
    const [[agenda]]=await db.execute(`SELECT id FROM meeting_agendas WHERE agency_id=? AND meeting_type='supervision_session' AND meeting_id=?`,[note.agency_id,meeting.id]);
    const link='/note-aid?'+new URLSearchParams({agencyId:note.agency_id,noteId:note.id,reviewRequest:request.id});
    await db.execute(`INSERT INTO meeting_agenda_items(meeting_agenda_id,title,notes,created_by_user_id,generated_key)
      VALUES(?,?,?,?,?) ON DUPLICATE KEY UPDATE id=id`,
    [agenda.id,maybeEncryptNotePayload('Clinical note discussion'),maybeEncryptNotePayload(link),req.user.id,`note_review:${request.id}`]);
    await db.commit();
    res.status(201).json({meetingId:meeting.id,meetingStartsAt:meeting.start_utc});
  } catch(e) { if(db)await db.rollback(); next(e); }
  finally { db?.release(); }
}
