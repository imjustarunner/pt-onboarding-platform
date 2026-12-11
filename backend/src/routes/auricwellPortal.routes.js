import {Router} from 'express';
import {portalList,portalRead} from '../services/safetyPlans/records.js';
import {portalViewAs} from '../services/portalViewAs.service.js';
import {logAuditEvent} from '../services/auditEvent.service.js';
import {listMyClientIntakeSignedDocuments,getMyClientIntakeSignedDocumentDownloadUrl} from '../controllers/guardianPortal.controller.js';
import {listSharedFiles,sharedFile} from '../services/guardianFileShares.service.js';
import {listBalances,listReceipts} from '../services/familyLedger/views.js';
import {assertClientCanViewOwnShared,listSharedForClient,exportDeliverable} from '../services/assessmentDeliverable.service.js';
import { guardianServiceClient } from '../services/guardianServicePortal.service.js';
import { listGuardianAppointments } from '../services/guardianAppointments.service.js';
import { guardianCheckins } from '../services/guardianCheckins.service.js';
import { clinicalAccess } from '../services/guardianClinicalAccess.service.js';
import { guardianPlanProgress } from '../services/guardianPlanProgress.service.js';
import { guardianHelpContext } from '../services/guardianHelpContext.service.js';
import { listPreviewPendingFamilyDocuments } from '../services/familyDocumentSession.service.js';
import { guardianNotificationSetup } from '../services/guardianNotificationSetup.service.js';
import { resolveClientPortalContext } from '../services/clientPortalContext.service.js';
import { listPaymentTasks } from '../services/familyLedger/tasks.js';
import Client from '../models/Client.model.js';
import {downloadEnrollmentCopy} from '../services/guardianEnrollmentCopies.service.js';
const router=Router();
const run=fn=>(req,res,next)=>Promise.resolve().then(()=>fn(req,res,next)).catch(next);
const context=req=>({actor:req.previewActor||req.user,agencyId:req.auricwellPreview?.agencyId||Number(req.query.agencyId),clientId:Number(req.params.clientId),userId:Number(req.params.userId)});
router.use((req,res,next)=>{res.set({'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer'});if(req.method!=='GET')return res.status(403).json({error:{message:'Portal View as is read-only.'}});next();});
router.get('/clients/:clientId/accounts',run(async(req,res)=>res.json(await portalViewAs.accounts(context(req)))));
router.get('/clients/:clientId/accounts/:userId/activity',run(async(req,res)=>res.json(await portalViewAs.activity(context(req)))));
router.get('/clients/:clientId/accounts/:userId/read',run(async(req,res,next)=>{
  const c=context(req),{user,account}=await portalViewAs.target(c),resource=String(req.query.resource||'');
  // This is a fixed read adapter, never a proxy URL or impersonation credential.
  await logAuditEvent(req,{actionType:'portal_view_as',agencyId:c.agencyId,metadata:{clientId:c.clientId,targetUserId:user.id,resource}});
  const care={agencyId:c.agencyId};
  const targetReq={...req,user,previewActor:c.actor,params:{clientId:String(c.clientId),documentId:String(req.query.id||'')},query:care};
  if (['profile','appointments','plan','contact','checkins','text-status','pending-documents'].includes(resource)) {
    const input = {userId:user.id, clientId:c.clientId, agencyId:c.agencyId};
    const profile = await guardianServiceClient(input);
    const permissions = typeof profile.permissions_json === 'string' ? JSON.parse(profile.permissions_json) : profile.permissions_json || {};
    const limited = profile.portal_access?.limited === true;
    const documents = !permissions.billingOnly && permissions.canViewDocs !== false;
    const careAllowed = !permissions.billingOnly && !limited && !permissions.coGuardianInviteRestricted;
    if (resource === 'profile') {
      const client = await Client.findById(c.clientId);
      const branding = await resolveClientPortalContext(client,{agencyId:c.agencyId});
      const planVisible = careAllowed && permissions.canViewProgress !== false
        && (!permissions.learningOnly || permissions.canViewProgress === true)
        && (branding.learning || account.relationshipType === 'self'
          || (await clinicalAccess(input)).scopes.includes('treatment_plan'));
      return res.json({
        name: profile.full_name || profile.initials, clientType: profile.client_type,
        accountType: account.relationshipType, language: profile.portal_language, limited, documents,
        billingOnly: permissions.billingOnly === true, careAllowed,
        appointments: careAllowed && permissions.canViewAppointments !== false,
        plan: planVisible,
        services: (profile.authorizedServices || profile.services || []).map(service => ({ id:service.id, label:service.label, providerName:service.provider_name })),
        branding: { clinical:branding.clinical, learning:branding.learning, name:branding.portal.name, slug:branding.portal.slug,
          logo:branding.portal.logo_url, primaryColor:branding.portal.color_palette?.primary }
      });
    }
    if (resource === 'contact') return res.json(await guardianHelpContext(input));
    if (resource === 'pending-documents') {
      if (!documents) return res.sendStatus(403);
      return res.json({ sessions: await listPreviewPendingFamilyDocuments(input) });
    }
    if (!careAllowed) return res.sendStatus(403);
    if (resource === 'appointments') {
      if (permissions.canViewAppointments === false) return res.sendStatus(403);
      const appointments = await listGuardianAppointments({...input, readOnly:true});
      return res.json({appointments:appointments.map(({id,startAt,endAt,timeZone,providerName,status,displayStatus,modality,audioOnly,serviceSetting,serviceLabel,businessType,clientName,tutoringSummary,attendanceDetails,canceledBy,cancellationReason}) =>
        ({id,startAt,endAt,timeZone,providerName,status,displayStatus,modality,audioOnly,serviceLabel,businessType,clientName,tutoringSummary,attendanceDetails,canceledBy,cancellationReason,
          ...(serviceSetting ? {serviceSetting:{isSchool:serviceSetting.isSchool,locationLabel:serviceSetting.locationLabel}} : {})}))});
    }
    if (resource === 'checkins') return res.json(await guardianCheckins(input));
    if (resource === 'plan') return res.json(await guardianPlanProgress(input));
    const setup = await guardianNotificationSetup(input);
    return res.json({programStatuses:setup.programStatuses, smsStatus:setup.smsStatus, phoneLastFour:setup.phoneLastFour});
  }
  if(resource==='forms')return res.json(await portalList(user,c.clientId,{agencyId:c.agencyId}));
  if(resource==='form')return res.json(await portalRead(user,Number(req.query.id),{agencyId:c.agencyId,clientId:c.clientId,auditActor:c.actor}));
  if(resource==='intake-documents')return listMyClientIntakeSignedDocuments(targetReq,res,next);
  if(resource==='intake-download')return getMyClientIntakeSignedDocumentDownloadUrl(targetReq,res,next);
  if(resource==='enrollment-copy'){
    const file=await downloadEnrollmentCopy({userId:user.id,clientId:c.clientId,agencyId:c.agencyId,submissionId:Number(req.query.id)});
    return res.type('application/pdf').send(file.body);
  }
  if(resource==='shared-files')return res.json({files:await listSharedFiles(user.id,c.clientId,care)});
  if(resource==='shared-file'){
    const file=await sharedFile(user.id,c.clientId,Number(req.query.id),care,{auditActorUserId:c.actor.id});
    return res.type(file.type).send(file.body);
  }
  if(resource==='assessments'||resource==='assessment-download'){
    await assertClientCanViewOwnShared({user,clientId:c.clientId});
    const docs=(await listSharedForClient({clientId:c.clientId})).filter(d=>Number(d.agencyId)===Number(c.agencyId));
    if(resource==='assessments')return res.json({deliverables:docs});
    const doc=docs.find(d=>Number(d.id)===Number(req.query.id));
    if(!doc) return res.status(404).json({error:{message:'Shared assessment unavailable.'}});
    const file=await exportDeliverable({id:doc.id,format:'pdf'});
    return res.type(file.mimeType).send(file.buffer);
  }
  if (resource === 'payment-tasks') {
    const tasks = await listPaymentTasks({agencyId:c.agencyId,userId:user.id,clientId:c.clientId});
    return res.json({ tasks:tasks.map(({id,title,status,clientIds}) => ({id,title,status,clientIds})) });
  }
  if(resource==='card-receipts'){
    const {listCardTasks}=await import('../services/insuranceCards/service.js');
    const tasks=await listCardTasks({agencyId:c.agencyId,userId:user.id,clientId:c.clientId});
    return res.json({tasks:tasks.map(({profileId,clients,slots,state,receivedAt,coverageVerified,replacementReason})=>({profileId,clients,slots,state,receivedAt,coverageVerified,replacementReason}))});
  }
  if(resource==='balances')return res.json({balances:await listBalances({agencyId:c.agencyId,userId:user.id,clientId:c.clientId})});
  if(resource==='receipts')return res.json({receipts:await listReceipts({agencyId:c.agencyId,userId:user.id,clientId:c.clientId})});
  return res.status(404).json({error:{message:'This action is not available in read-only portal preview.'}});
}));
export default router;
