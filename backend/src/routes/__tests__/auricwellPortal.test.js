import {it,expect,vi,beforeEach} from 'vitest';
vi.mock('../../services/safetyPlans/records.js',()=>({portalList:vi.fn(),portalRead:vi.fn()}));
vi.mock('../../services/portalViewAs.service.js',()=>({portalViewAs:{target:vi.fn(),accounts:vi.fn(),activity:vi.fn()}}));
vi.mock('../../services/auditEvent.service.js',()=>({logAuditEvent:vi.fn()}));
vi.mock('../../controllers/guardianPortal.controller.js',()=>({listMyClientIntakeSignedDocuments:vi.fn(),getMyClientIntakeSignedDocumentDownloadUrl:vi.fn()}));
vi.mock('../../services/guardianFileShares.service.js',()=>({listSharedFiles:vi.fn(),sharedFile:vi.fn()}));
vi.mock('../../services/familyLedger/views.js',()=>({listBalances:vi.fn(),listReceipts:vi.fn()}));
vi.mock('../../services/assessmentDeliverable.service.js',()=>({assertClientCanViewOwnShared:vi.fn(),listSharedForClient:vi.fn(),exportDeliverable:vi.fn()}));
vi.mock('../../services/guardianEnrollmentCopies.service.js',()=>({downloadEnrollmentCopy:vi.fn()}));
vi.mock('../../services/guardianServicePortal.service.js',()=>({guardianServiceClient:vi.fn()}));
vi.mock('../../services/guardianAppointments.service.js',()=>({listGuardianAppointments:vi.fn()}));
vi.mock('../../services/guardianClinicalAccess.service.js',()=>({clinicalAccess:vi.fn()}));
vi.mock('../../services/guardianPlanProgress.service.js',()=>({guardianPlanProgress:vi.fn()}));
vi.mock('../../services/guardianCheckins.service.js',()=>({guardianCheckins:vi.fn()}));
vi.mock('../../services/guardianHelpContext.service.js',()=>({guardianHelpContext:vi.fn()}));
vi.mock('../../services/familyDocumentSession.service.js',()=>({listPreviewPendingFamilyDocuments:vi.fn()}));
vi.mock('../../services/guardianNotificationSetup.service.js',()=>({guardianNotificationSetup:vi.fn()}));
vi.mock('../../services/clientPortalContext.service.js',()=>({resolveClientPortalContext:vi.fn()}));
vi.mock('../../models/Client.model.js',()=>({default:{findById:vi.fn()}}));
vi.mock('../../services/familyLedger/tasks.js',()=>({listPaymentTasks:vi.fn()}));
import { listPreviewPendingFamilyDocuments } from '../../services/familyDocumentSession.service.js';
import { guardianServiceClient } from '../../services/guardianServicePortal.service.js';
import { listGuardianAppointments } from '../../services/guardianAppointments.service.js';
import router from '../auricwellPortal.routes.js';
import {portalViewAs} from '../../services/portalViewAs.service.js';
import {logAuditEvent} from '../../services/auditEvent.service.js';
import {listBalances} from '../../services/familyLedger/views.js';
import {sharedFile} from '../../services/guardianFileShares.service.js';
import {assertClientCanViewOwnShared,listSharedForClient,exportDeliverable} from '../../services/assessmentDeliverable.service.js';
const handler=router.stack.find(l=>l.route?.path.endsWith('/read')).route.stack[0].handle;
const req=()=>({user:{id:1,role:'admin'},params:{clientId:'7',userId:'10'},query:{agencyId:'2',resource:'balances'},method:'GET'});
const response=()=>{const res={json:vi.fn(),set:vi.fn(),status:vi.fn(),type:vi.fn(),send:vi.fn()};for(const k of ['set','status','type'])res[k].mockReturnValue(res);return res;};
beforeEach(()=>{vi.clearAllMocks();portalViewAs.target.mockResolvedValue({user:{id:10,role:'client_guardian'}});listBalances.mockResolvedValue([]);listSharedForClient.mockResolvedValue([{id:22,agencyId:2},{id:23,agencyId:3}]);});
it('rejects every write before invoking a portal handler',()=>{for(const method of ['POST','PATCH','DELETE','PUT']){const res=response(),next=vi.fn();router.stack[0].handle({...req(),method},res,next);expect(res.status).toHaveBeenCalledWith(403);expect(next).not.toHaveBeenCalled();}});
it('reads the selected parent balance with normal payer rules and audits the real staff actor',async()=>{const request=req(),res=response();await handler(request,res,vi.fn());expect(listBalances).toHaveBeenCalledWith({agencyId:2,userId:10,clientId:7});expect(request.user.id).toBe(1);expect(logAuditEvent).toHaveBeenCalledWith(request,expect.objectContaining({actionType:'portal_view_as',metadata:expect.objectContaining({targetUserId:10,clientId:7})}));});
it('honors the selected parent’s clinical sharing rules and prevents another practice’s report download',async()=>{const request=req(),res=response(),next=vi.fn();request.query.resource='assessment-download';request.query.id='23';await handler(request,res,next);expect(assertClientCanViewOwnShared).toHaveBeenCalledWith({user:{id:10,role:'client_guardian'},clientId:7});expect(res.status).toHaveBeenCalledWith(404);expect(exportDeliverable).not.toHaveBeenCalled();});
it('attributes document preview downloads to staff, never to the parent',async()=>{sharedFile.mockResolvedValue({body:Buffer.from('test'),type:'application/pdf'});const request=req();request.query={agencyId:'2',resource:'shared-file',id:'9'};await handler(request,response(),vi.fn());expect(sharedFile).toHaveBeenCalledWith(10,7,9,{agencyId:2},{auditActorUserId:1});});
it('rechecks access on every read and does not fetch data when a relationship is revoked',async()=>{portalViewAs.target.mockRejectedValue(Object.assign(Error('revoked'),{status:403}));const next=vi.fn();await handler(req(),response(),next);expect(next).toHaveBeenCalledWith(expect.objectContaining({status:403}));expect(listBalances).not.toHaveBeenCalled();});


it('previews the recipient’s appointments using the selected client and practice, omitting meeting links', async () => {
  guardianServiceClient.mockResolvedValue({permissions_json:{}});
  listGuardianAppointments.mockResolvedValue([{id:30,status:'scheduled',joinUrl:'private',hubUrl:'private'}]);
  const request=req(),res=response();
  request.query.resource='appointments';
  await handler(request,res,vi.fn());
  expect(listGuardianAppointments).toHaveBeenCalledWith({userId:10,clientId:7,agencyId:2,readOnly:true});
  expect(res.json.mock.calls[0][0].appointments[0]).toMatchObject({id:30,status:'scheduled'});
  expect(res.json.mock.calls[0][0].appointments[0]).not.toHaveProperty('joinUrl');
  expect(res.json.mock.calls[0][0].appointments[0]).not.toHaveProperty('hubUrl');
});

it.each([{billingOnly:true},{canViewAppointments:false},{coGuardianInviteRestricted:true}])('blocks appointment reads outside the recipient’s permission', async permissions => {
  guardianServiceClient.mockResolvedValue({permissions_json:permissions});
  const request=req(),res=response();
  request.query.resource='appointments';
  res.sendStatus=vi.fn();
  await handler(request,res,vi.fn());
  expect(res.sendStatus).toHaveBeenCalledWith(403);
  expect(listGuardianAppointments).not.toHaveBeenCalled();
});

it('uses a read-only document listing tied to the selected recipient, client, and agency', async () => {
  guardianServiceClient.mockResolvedValue({permissions_json:{}});
  listPreviewPendingFamilyDocuments.mockResolvedValue([{items:[{id:55,clientId:7,label:'Disclosure Statement'}]}]);
  const request=req(),res=response();
  request.query.resource='pending-documents';
  await handler(request,res,vi.fn());
  expect(listPreviewPendingFamilyDocuments).toHaveBeenCalledWith({userId:10,clientId:7,agencyId:2});
  expect(res.json).toHaveBeenCalledWith({sessions:[{items:[{id:55,clientId:7,label:'Disclosure Statement'}]}]});
});
