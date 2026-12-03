import pool from '../config/database.js';
import User from '../models/User.model.js';
import { hireStageLabel, prehireSentAtSql } from './hiringCandidateStage.service.js';
import {isStaffAccount} from '../utils/staffEligibility.js';
import { readAgencyAccess, accessProfileSchemaReady } from './agencyAccessProfiles.service.js';

const fail = (status, message) => Object.assign(new Error(message), { status });
const companyTypes = ['agency', 'clinical', 'life_coach', 'consultant', 'learning', 'program'];
const activeStages = ['applied', 'review', 'interview', 'offered'];
const pendingStatuses = ['PENDING_SETUP','PREHIRE_OPEN','PREHIRE_REVIEW','ONBOARDING'];
const activeCondition = "(stage IN ('applied','review','interview','offered') OR (stage='hired' AND candidate_status IN ('PENDING_SETUP','PREHIRE_OPEN','PREHIRE_REVIEW','ONBOARDING')))";
const attentionCondition = "(overdue_tasks>0 OR candidate_status='PREHIRE_REVIEW' OR last_activity_at<DATE_SUB(UTC_TIMESTAMP(),INTERVAL 7 DAY))";
const stageNames = {applied:'Applied',review:'In review',interview:'Interview',offered:'Offer extended',hired:'Hired',not_hired:'Not hired'};
const ordering = { attention:'overdue_tasks DESC, last_activity_at ASC', newest:'applied_at DESC', oldest:'applied_at ASC', rating:'average_rating DESC, rating_count DESC', name:'last_name ASC, first_name ASC', updated:'last_activity_at DESC' };
const date = raw => raw ? new Date(typeof raw === 'string' && /^\d{4}-\d\d-\d\d \d\d:/.test(raw) ? raw.replace(' ','T')+'Z' : raw) : null;

export async function hiringWorkspaceCompanies(userId, {db=pool, memberships=id=>User.getAgencies(id), readAccess=readAgencyAccess, schemaReady=accessProfileSchemaReady}={}) {
  const [[user]] = await db.execute('SELECT id,role,status,is_active,is_archived,is_assistant_account FROM users WHERE id=? LIMIT 1',[userId]);
  if (!user || !isStaffAccount(user) || !user.is_active || user.is_archived || !['ACTIVE','ACTIVE_EMPLOYEE','COMPLETED',''].includes(String(user.status||'').toUpperCase())) throw fail(403,'Active hiring access is required.');
  let companies;
  if (user.role === 'super_admin') {
    [companies] = await db.execute(`SELECT id,name,slug,organization_type FROM agencies WHERE is_active=1 AND COALESCE(is_archived,0)=0 AND organization_type IN (${companyTypes.map(()=>'?').join(',')}) ORDER BY name`,companyTypes);
    return companies;
  }
  companies = (await memberships(userId)).filter(a=>companyTypes.includes(a.organization_type || 'agency') && a.is_active !== 0 && !a.is_archived);
  if (!await schemaReady(db)) throw fail(503,'Company permission controls are not ready. Please contact platform support.');
  const allowed=[];
  for (const company of companies) {
    const access=await readAccess(userId,company.id,db);
    if(access?.permissions?.has_hiring_access === true) allowed.push({id:Number(company.id),name:company.name,slug:company.slug,logo_url:company.logo_url,logo_path:company.logo_path});
  }
  return allowed;
}

export function workspaceCandidate(row, now=new Date()) {
  const stage=String(row.stage || 'applied').toLowerCase();
  const days=Math.max(0,Math.floor((+now-+(date(row.last_activity_at)||now))/86400000));
  const pending=pendingStatuses.includes(row.candidate_status);
  const closed=stage==='not_hired'||stage==='hired'&&!pending;
  const overdue=Number(row.overdue_tasks || 0);
  const currentPhase = stage === 'not_hired' ? null : hireStageLabel(row.candidate_status, {
    prehireSentAt: row.prehire_sent_at, onboardingCompletedAt: row.onboarding_completed_at
  });
  const phaseAction = {
    PENDING_SETUP: row.prehire_sent_at ? 'Awaiting applicant' : 'Prepare or send the offer',
    PREHIRE_OPEN: 'Review pre-hire progress',
    PREHIRE_REVIEW: 'Review pre-hire submission',
    ONBOARDING: row.onboarding_completed_at ? 'Complete internal onboarding' : 'Review onboarding progress',
    ACTIVE_EMPLOYEE: 'View employee record'
  }[row.candidate_status];
  const next= currentPhase && phaseAction ? phaseAction : overdue ? 'Overdue hiring task' : Number(row.open_tasks)>0 ? (pending?'Complete required setup tasks':'Complete hiring task')
    : stage==='applied' ? 'Review application' : stage==='review' ? 'Record a decision'
    : stage==='interview' ? (row.interview_starts_at && +(date(row.interview_starts_at))>+now ? 'Prepare for interview' : 'Record interview feedback')
    : stage==='offered' ? 'Awaiting offer decision' : stage==='not_hired' ? 'Decision recorded' : row.candidate_status==='ONBOARDING' ? 'Complete onboarding requirements' : row.candidate_status==='PREHIRE_REVIEW' ? 'Review pre-hire submission' : pending ? 'Review pre-hire requirements' : 'Continue employee setup';
  return {...row,stage,stage_label:currentPhase || stageNames[stage] || stage,days_since_activity:days,needs_attention:!closed&&(overdue>0||days>=7||row.candidate_status==='PREHIRE_REVIEW'),
    attention_reason:!closed&&overdue>0?'Overdue task':!closed&&row.candidate_status==='PREHIRE_REVIEW'?'Pre-hire ready for review':!closed&&days>=7?'No recorded activity for 7+ days':null,
    next_action:next,average_rating:row.average_rating==null?null:Number(row.average_rating),rating_count:Number(row.rating_count||0),
    overdue_tasks:overdue,open_tasks:Number(row.open_tasks||0)};
}

export async function loadHiringWorkspace({userId,query={},companyId=null}, dependencies={}) {
  const db=dependencies.db || pool;
  let companies=await (dependencies.companies || hiringWorkspaceCompanies)(userId,dependencies);
  if(companyId){
    if(query.agencyId&&query.agencyId!=='all'&&Number(query.agencyId)!==Number(companyId))throw fail(403,'Choose the current company.');
    companies=companies.filter(a=>Number(a.id)===Number(companyId));
    if(!companies.length)throw fail(403,'Hiring access is not available for this company.');
    query={...query,agencyId:String(companyId)};
  }
  const raw=String(query.agencyId || 'all');
  if(raw!=='all'&&!/^[1-9]\d*$/.test(raw))throw fail(400,'Choose a company or All authorized companies.');
  const selected=raw==='all'?companies:companies.filter(c=>Number(c.id)===Number(raw));
  if(raw!=='all'&&!selected.length)throw fail(403,'Hiring access is not available for this company.');
  const stage=String(query.stage || 'active');
  if(!['active','all','not_hired','hired',...activeStages].includes(stage))throw fail(400,'Choose a valid hiring stage.');
  const limit=30, page=Math.max(1,Math.min(100000,Number.parseInt(query.page,10)||1)), offset=(page-1)*limit;
  if(!selected.length)return {companies,rows:[],total:0,page,pageSize:limit,stageCounts:{},summary:{active:0,needsAttention:0,overdue:0,notHired:0}};
  const ids=selected.map(c=>Number(c.id)), placeholders=ids.map(()=>'?').join(',');
  const base=`FROM users u JOIN user_agencies ua ON ua.user_id=u.id AND COALESCE(ua.is_active,1)=1
    JOIN agencies a ON a.id=ua.agency_id
    JOIN hiring_profiles hp ON hp.candidate_user_id=u.id
    LEFT JOIN hire_journeys hj ON hj.user_id=u.id AND hj.agency_id=a.id
    LEFT JOIN hiring_job_descriptions jd ON jd.id=hp.job_description_id AND jd.agency_id=a.id
    WHERE a.id IN (${placeholders}) AND COALESCE(u.is_archived,0)=0 AND u.status!='ARCHIVED'
      AND u.role NOT IN ('client','client_guardian','guardian','parent','family_member','school_staff','school_admin','kiosk','athlete')
      AND (hp.job_description_id IS NULL OR jd.id IS NOT NULL)`;
  const taskScope=`t.assigned_to_agency_id=a.id
    AND ((t.task_type='hiring' AND CAST(JSON_UNQUOTE(JSON_EXTRACT(t.metadata,'$.candidateUserId')) AS UNSIGNED)=u.id)
      OR (u.status IN ('PENDING_SETUP','PREHIRE_OPEN','PREHIRE_REVIEW','ONBOARDING') AND t.assigned_to_user_id=u.id AND t.task_type IN ('document','training') AND COALESCE(t.is_required,0)=1))`;
  const taskPredicate=`${taskScope} AND t.status NOT IN ('completed','cancelled','deleted')`;
  const activity=`GREATEST(COALESCE(hp.updated_at,hp.created_at),COALESCE((SELECT MAX(n.created_at) FROM hiring_notes n WHERE n.candidate_user_id=u.id),hp.created_at),
    COALESCE((SELECT MAX(r.created_at) FROM hiring_candidate_reviews r WHERE r.candidate_user_id=u.id AND r.agency_id=a.id),hp.created_at),
    COALESCE((SELECT MAX(t.updated_at) FROM tasks t WHERE ${taskScope}),hp.created_at),
    COALESCE((SELECT MAX(i.updated_at) FROM hiring_interviews i WHERE i.candidate_user_id=u.id AND i.agency_id=a.id),hp.created_at),
    COALESCE(hj.prehire_completed_at,hp.created_at),COALESCE(hj.onboarding_started_at,hp.created_at),
    COALESCE(hj.onboarding_completed_at,hp.created_at),COALESCE(${prehireSentAtSql},hp.created_at))`;
  const projection=`SELECT u.id AS candidate_id,u.first_name,u.last_name,u.status AS candidate_status,COALESCE(NULLIF(u.personal_email,''),u.email) AS email,
    a.id AS agency_id,a.name AS agency_name,hp.id AS profile_id,LOWER(COALESCE(hp.stage,'applied')) AS stage,COALESCE(jd.title,hp.applied_role,'No job selected') AS job_title,
    ${prehireSentAtSql} AS prehire_sent_at,hj.onboarding_completed_at,
    hp.job_description_id,hp.created_at AS applied_at,hp.updated_at AS stage_updated_at,hp.interview_starts_at,${activity} AS last_activity_at,
    (SELECT AVG(r.rating) FROM hiring_candidate_reviews r WHERE r.candidate_user_id=u.id AND r.agency_id=a.id) AS average_rating,
    (SELECT COUNT(*) FROM hiring_candidate_reviews r WHERE r.candidate_user_id=u.id AND r.agency_id=a.id) AS rating_count,
    (SELECT COUNT(*) FROM tasks t WHERE ${taskPredicate}) AS open_tasks,
    (SELECT COUNT(*) FROM tasks t WHERE ${taskPredicate} AND t.due_date<UTC_TIMESTAMP()) AS overdue_tasks,
    (SELECT MIN(t.due_date) FROM tasks t WHERE ${taskPredicate}) AS next_due_at ${base}`;
  let filter=' WHERE 1=1';const params=[...ids];
  if(stage==='active')filter+=` AND ${activeCondition}`;
  else if(stage!=='all'){filter+=' AND stage=?';params.push(stage);}
  const search=String(query.q || '').trim().slice(0,200);
  if(search){filter+=" AND (CONCAT(first_name,' ',last_name) LIKE ? OR email LIKE ? OR job_title LIKE ? OR agency_name LIKE ?)";const term=`%${search.replace(/[\\%_]/g,'\\$&')}%`;params.push(term,term,term,term);}
  if(query.jobId){if(!/^[1-9]\d*$/.test(String(query.jobId)))throw fail(400,'Choose a valid job.');filter+=' AND job_description_id=?';params.push(Number(query.jobId));}
  if(query.attention==='overdue')filter+=` AND overdue_tasks>0 AND ${activeCondition}`;
  else if(query.attention==='stale')filter+=` AND last_activity_at<DATE_SUB(UTC_TIMESTAMP(),INTERVAL 7 DAY) AND ${activeCondition}`;
  else if(query.attention==='needs')filter+=` AND ${attentionCondition} AND ${activeCondition}`;
  else if(query.attention)throw fail(400,'Choose a valid follow-up filter.');
  const [counts]=await db.execute(`SELECT stage,COUNT(*) AS count,SUM(${activeCondition}) AS active,SUM(overdue_tasks>0 AND ${activeCondition}) AS overdue,SUM(${attentionCondition} AND ${activeCondition}) AS needs_attention FROM (${projection}) candidates GROUP BY stage`,ids);
  const [[total]]=await db.execute(`SELECT COUNT(*) AS total FROM (${projection}) candidates${filter}`,params);
  const [rows]=await db.execute(`SELECT * FROM (${projection}) candidates${filter} ORDER BY ${Object.hasOwn(ordering, query.sort) ? ordering[query.sort] : ordering.updated},agency_id,candidate_id LIMIT ${limit} OFFSET ${offset}`,params);
  const stageCounts=Object.fromEntries(counts.map(r=>[r.stage,Number(r.count)]));
  return {companies,rows:rows.map(r=>workspaceCandidate(r)),total:Number(total.total),page,pageSize:limit,stageCounts,
    summary:{active:counts.reduce((sum,r)=>sum+Number(r.active||0),0),needsAttention:counts.reduce((sum,r)=>sum+Number(r.needs_attention||0),0),overdue:counts.reduce((sum,r)=>sum+Number(r.overdue||0),0),notHired:stageCounts.not_hired||0}};
}

export async function loadHiringTimeline({userId,candidateUserId,agencyId},dependencies={}) {
  const db=dependencies.db || pool;
  const companies=await (dependencies.companies || hiringWorkspaceCompanies)(userId,dependencies);
  if(!companies.some(a=>Number(a.id)===Number(agencyId)))throw fail(403,'Hiring access is not available for this company.');
  if(!Number.isSafeInteger(Number(candidateUserId))||Number(candidateUserId)<1)throw fail(400,'Choose a valid applicant.');
  const [[candidate]]=await db.execute(`SELECT hp.id,hp.created_at,hp.updated_at,hp.stage FROM hiring_profiles hp
    JOIN users u ON u.id=hp.candidate_user_id JOIN user_agencies ua ON ua.user_id=u.id AND ua.agency_id=? AND COALESCE(ua.is_active,1)=1
    LEFT JOIN hiring_job_descriptions j ON j.id=hp.job_description_id AND j.agency_id=ua.agency_id
    WHERE u.id=? AND (hp.job_description_id IS NULL OR j.id IS NOT NULL)
      AND u.role NOT IN ('client','client_guardian','guardian','parent','family_member','school_staff','school_admin','kiosk','athlete') LIMIT 1`,[agencyId,candidateUserId]);
  if(!candidate)throw fail(404,'Applicant not found in this company.');
  const events=[{id:'application',at:candidate.created_at,title:'Application record created',target:{tab:'overview'}},
    {id:'current-stage',at:candidate.updated_at,title:`Current stage: ${stageNames[candidate.stage]||candidate.stage}`,detail:'Current saved state; this is not a reconstructed history of every prior stage.'}];
  const [reviews]=await db.execute(`SELECT r.id,r.created_at,r.rating,r.body,CONCAT(u.first_name,' ',u.last_name) AS actor FROM hiring_candidate_reviews r LEFT JOIN users u ON u.id=r.author_user_id WHERE r.agency_id=? AND r.candidate_user_id=? ORDER BY r.id DESC LIMIT 100`,[agencyId,candidateUserId]);
  events.push(...reviews.map(r=>({id:`review-${r.id}`,at:r.created_at,title:`Team review · ${r.rating} / 5`,target:{tab:'reviews'},actor:r.actor,detail:r.body})));
  const [tasks]=await db.execute(`SELECT t.id,t.created_at,t.updated_at,t.title,t.status,t.due_date,CONCAT(u.first_name,' ',u.last_name) AS actor FROM tasks t LEFT JOIN users u ON u.id=t.assigned_to_user_id WHERE t.assigned_to_agency_id=? AND t.task_type='hiring' AND CAST(JSON_UNQUOTE(JSON_EXTRACT(t.metadata,'$.candidateUserId')) AS UNSIGNED)=? ORDER BY t.id DESC LIMIT 100`,[agencyId,candidateUserId]);
  events.push(...tasks.map(t=>({id:`task-${t.id}`,at:t.updated_at||t.created_at,title:`Task: ${t.title}`,target:{tab:'tasks'},actor:t.actor,detail:`${t.status}${t.due_date?` · due ${date(t.due_date).toISOString()}`:''}`})));
  const [requests]=await db.execute('SELECT id,reference_name,sent_at,completed_at,status FROM hiring_reference_requests WHERE hiring_profile_id=? AND agency_id=? ORDER BY id DESC LIMIT 100',[candidate.id,agencyId]);
  for(const r of requests){if(r.sent_at)events.push({id:`reference-sent-${r.id}`,at:r.sent_at,title:`Reference requested: ${r.reference_name}`,target:{tab:'references',referenceRequestId:r.id},detail:`Recorded request status: ${r.status}`});if(r.completed_at)events.push({id:`reference-completed-${r.id}`,at:r.completed_at,title:`Reference completed: ${r.reference_name}`,target:{tab:'references',referenceRequestId:r.id}});}
  // Reference/stage activity carries an explicit agency. Avoid unscoped notes
  // from a different company on an account with multiple applications.
  const [activity]=await db.execute(`SELECT l.id,l.created_at,l.action_type,l.metadata,CONCAT(u.first_name,' ',u.last_name) AS actor FROM user_activity_log l LEFT JOIN users u ON u.id=l.user_id WHERE l.agency_id=? AND CAST(JSON_UNQUOTE(JSON_EXTRACT(l.metadata,'$.candidateUserId')) AS UNSIGNED)=? AND l.action_type IN ('hiring_reference_event','hiring_stage_changed') ORDER BY l.id DESC LIMIT 100`,[agencyId,candidateUserId]);
  events.push(...activity.map(a=>{let m=a.metadata||{};try{if(typeof m==='string')m=JSON.parse(m);}catch{m={};}return{id:`activity-${a.id}`,at:a.created_at,title:a.action_type==='hiring_stage_changed'?`Stage changed: ${m.from||'not recorded'} to ${m.to}`:String(m.kind||'Reference activity').replaceAll('_',' '),actor:a.actor,detail:m.outcome||null};}));
  events.sort((a,b)=>+(date(b.at)||0)-+(date(a.at)||0));
  return {events,coverage:'Recorded sources only; review, task and activity sources are capped at the most recent 100 rows each.'};
}
