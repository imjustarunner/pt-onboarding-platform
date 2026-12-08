import {resolveClientRecordAccess} from '../services/clientRecordAccess.service.js';
import {clientAgencyMembership} from '../services/clientServiceEnrollment.service.js';

export async function requireOverviewAccess(user, clientId, agencyId, { allowBilling = false, batchContext = null } = {}) {
  if (!Number.isSafeInteger(clientId) || clientId<1 || !Number.isSafeInteger(agencyId) || agencyId<1) {
    throw Object.assign(new Error('Choose a client and agency.'),{status:400});
  }
  const roleAllowed = ['admin','super_admin','support','staff','provider','provider_plus','intern','intern_plus','clinical_practice_assistant','supervisor'].includes(user.role)
    || (allowBilling && user.role === 'billing');
  if (!roleAllowed || (user.scopedAgencyId && Number(user.scopedAgencyId)!==agencyId)) {
    throw Object.assign(new Error('Chart access required.'),{status:403});
  }
  const access=await resolveClientRecordAccess({userId:user.id,role:user.role,clientId,includeSensitive:false,batchContext});
  if (!access.ok) throw Object.assign(new Error(access.message),{status:access.status});
  if (batchContext?.agencyMemberClientIds) {
    if (!batchContext.agencyMemberClientIds.has(clientId)) throw Object.assign(new Error('Chart not found in this agency.'),{status:404});
    return;
  }
  if (!await clientAgencyMembership(clientId,agencyId)) throw Object.assign(new Error('Chart not found in this agency.'),{status:404});
}
import {clientSessionSnapshots} from '../services/clientSessionSnapshot.service.js';
import Task from '../models/Task.model.js';
import {clientUnreadFamilyCounts,clientUnreadCorrespondenceCounts} from '../services/clientUnreadFamilyMessages.service.js';

export async function caseloadSessionDates(req,res,next) {
  try {
    const agencyId=Number(req.body?.agencyId);
    const clientIds=Array.isArray(req.body?.clientIds)?[...new Set(req.body.clientIds)]:[];
    const detail = req.body?.detail || 'all';
    if (!['all','dates','messages'].includes(detail) || !Number.isSafeInteger(agencyId) || agencyId<1 || !Array.isArray(req.body?.clientIds) ||
        clientIds.length>200 || clientIds.some(id=>!Number.isSafeInteger(id)||id<1)) {
      return res.status(400).json({error:{message:'Choose an agency and up to 200 clients.'}});
    }
    const batchContext = clientIds.length > 1 ? { agencyId, clientIds } : null;
    // Keep every chart's existing authorization, with bounded parallel work.
    // A large roster must not serialize hundreds of database round trips.
    const permitted = new Set();
    let offset = 0;
    await Promise.all(Array.from({length:Math.min(6,clientIds.length)},async()=>{
      while(offset<clientIds.length){
        const id=clientIds[offset++];
        try { await requireOverviewAccess(req.user,id,agencyId,{batchContext}); permitted.add(id); }
        catch(error) { if (![403,404].includes(error.status)) throw error; }
      }
    }));
    const allowed=clientIds.filter(id=>permitted.has(id));
    const items=detail==='messages' ? allowed.map(clientId=>({clientId}))
      : await clientSessionSnapshots(agencyId,allowed,undefined,undefined,
        ['provider','provider_plus','intern','intern_plus','clinical_practice_assistant'].includes(req.user.role)?Number(req.user.id):null);
    for(const item of items)item.agencyId=agencyId;
    if(detail!=='dates')await Promise.all([
    (async()=>{try {const counts=await clientUnreadFamilyCounts({agencyId,clientIds:allowed,userId:req.user.id});
      for(const item of items){item.unreadFamilyMessages=counts.get(item.clientId)||0;item.messagesUnavailable=false;}
    } catch {for(const item of items){item.unreadFamilyMessages=null;item.messagesUnavailable=true;}}})(),
    (async()=>{try {const result=await clientUnreadCorrespondenceCounts({agencyId,clientIds:allowed,userId:req.user.id});
      for(const item of items){item.unreadCorrespondence=result.counts.get(item.clientId)||0;item.correspondenceUnavailable=result.partial;}
    } catch {for(const item of items){item.unreadCorrespondence=null;item.correspondenceUnavailable=true;}}})()
    ]);
    res.set('Cache-Control','private, no-store').json({items});
  } catch(error) { next(error); }
}

export async function clientQuickViewTasks(req,res,next) {
  try {
    const clientId=Number(req.params.id),agencyId=Number(req.query.agencyId);
    await requireOverviewAccess(req.user,clientId,agencyId);
    const rows=await Task.findByUser(req.user.id,{});
    const tasks=rows.filter(task=>{
      let metadata=task.metadata;
      if (typeof metadata==='string') { try { metadata=JSON.parse(metadata); } catch {return false;} }
      return Number(metadata?.clientId)===clientId && Number(metadata?.agencyId || task.assigned_to_agency_id)===agencyId
        && !['completed','overridden','cancelled','canceled'].includes(task.status);
    }).slice(0,20).map(task=>({id:task.id,title:task.title,dueDate:task.due_date,status:task.status}));
    res.set('Cache-Control','private, no-store').json({tasks});
  } catch(error) { next(error); }
}
