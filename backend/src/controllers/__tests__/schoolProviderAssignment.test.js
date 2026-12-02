import {it,expect,vi,beforeEach} from 'vitest';
const h=vi.hoisted(()=>({execute:vi.fn(),beginTransaction:vi.fn(),commit:vi.fn(),rollback:vi.fn(),release:vi.fn(),access:vi.fn(),adjust:vi.fn(),coverage:vi.fn(),scope:vi.fn(),reactivate:vi.fn(),audit:vi.fn()}));
vi.mock('../../services/clientReactivation.service.js',()=>({reactivateClientForActivity:h.reactivate}));
vi.mock('../../services/clientAssignmentScope.service.js',()=>({assertAssignableProvider:h.scope}));
vi.mock('../../services/clientCoverageAdmission.service.js',()=>({assertNewProviderCoverageAdmission:h.coverage}));
vi.mock('../../config/database.js',()=>({default:{execute:vi.fn(async()=>[[]]),getConnection:vi.fn(async()=>h)},onTableWrite:vi.fn()}));
vi.mock('../../services/clientRecordAccess.service.js',()=>({resolveClientRecordAccess:h.access}));
vi.mock('../../services/providerSlots.service.js',async importOriginal=>({...await importOriginal(),adjustProviderSlots:h.adjust}));
vi.mock('../../services/clientProviderAssignmentSync.service.js',()=>({afterScopedProviderAssignmentChanged:vi.fn(async()=>{})}));
vi.mock('../../models/Agency.model.js',()=>({default:{findById:vi.fn(async()=>null)}}));
vi.mock('../../models/Notification.model.js',()=>({default:{create:vi.fn(async()=>null)}}));
vi.mock('../../services/notificationDispatcher.service.js',()=>({default:{dispatchForNotification:vi.fn(async()=>{})}}));
vi.mock('../../services/clientOnboardingTask.service.js',()=>({createClientOnboardingTaskForProvider:vi.fn(async()=>{})}));
vi.mock('../../services/smartDisclosure.service.js',()=>({syncDisclosureRequiredForProviderAssign:vi.fn(async()=>{})}));
vi.mock('../../services/auditEvent.service.js',()=>({logAuditEvent:h.audit}));
import Agency from '../../models/Agency.model.js';
import {upsertClientProviderAssignment,removeClientAffiliation} from '../client.controller.js';
let rows,req,res,next;
beforeEach(()=>{
 vi.clearAllMocks();rows=[{id:2588,is_active:0,is_primary:0,service_day:'Tuesday'}];
 h.coverage.mockResolvedValue({ready:true});h.scope.mockResolvedValue(undefined);
 h.reactivate.mockResolvedValue({reactivated:false});
 req={params:{id:'2152'},body:{organization_id:237,provider_user_id:494,service_day:'Tuesday',is_primary:true},user:{id:501,role:'super_admin'}};
 res={status:vi.fn().mockReturnThis(),json:vi.fn()};next=vi.fn();
 h.access.mockResolvedValue({ok:true,client:{id:2152,agency_id:2,client_status_key:'being_seen'}});h.adjust.mockResolvedValue({ok:true});
 h.execute.mockImplementation(async sql=>{
  if(sql.includes('client_organization_assignments'))return [[{is_active:1}]];
  if(sql.includes('FROM user_agencies'))return [[{id:1}]];
  if(sql.includes('SELECT id, is_active'))return [rows];
  if(sql.includes('COUNT(*)'))return [[{cnt:rows.filter(r=>r.is_active&&r.service_day!=='Tuesday').length}]];
  return [{affectedRows:1}];
 });
});
it('rejects a new school assignment before consuming a slot or altering its previous provider',async()=>{
 h.coverage.mockRejectedValueOnce(Object.assign(Error('Insurance verification required'),{status:409,code:'INSURANCE_VERIFICATION_REQUIRED'}));
 await upsertClientProviderAssignment(req,res,next);expect(next).toHaveBeenCalledWith(expect.objectContaining({code:'INSURANCE_VERIFICATION_REQUIRED'}));
 expect(h.adjust).not.toHaveBeenCalled();expect(h.commit).not.toHaveBeenCalled();expect(h.rollback).toHaveBeenCalledOnce();
 expect(h.execute.mock.calls.some(([sql])=>/\b(INSERT|UPDATE)\b/.test(sql)&&!sql.includes('FOR UPDATE'))).toBe(false);
});
it('rejects an unrelated provider before changing assignments even for an administrator',async()=>{
 h.scope.mockRejectedValueOnce(Object.assign(Error('Choose an active provider from one of this client’s agencies.'),{status:400}));
 await upsertClientProviderAssignment(req,res,next);
 expect(next).toHaveBeenCalledWith(expect.objectContaining({status:400}));
 expect(h.adjust).not.toHaveBeenCalled();expect(h.coverage).not.toHaveBeenCalled();
 expect(h.commit).not.toHaveBeenCalled();expect(h.rollback).toHaveBeenCalledOnce();
});
it('reactivates the historical row without a duplicate insert and consumes one slot',async()=>{
 await upsertClientProviderAssignment(req,res,next);expect(next).not.toHaveBeenCalled();expect(res.status).toHaveBeenCalledWith(201);
 expect(h.adjust).toHaveBeenCalledTimes(1);expect(h.adjust).toHaveBeenCalledWith(h,expect.objectContaining({dayOfWeek:'Tuesday',delta:-1}));
 expect(h.execute.mock.calls.some(([s])=>s.includes('INSERT INTO client_provider_assignments'))).toBe(false);
 expect(h.execute.mock.calls.some(([s,a])=>s.includes('SET service_day')&&a.at(-1)===2588)).toBe(true);
 expect(h.commit).toHaveBeenCalledOnce();
});
it('does not consume another slot on an active assignment retry',async()=>{
 rows[0].is_active=1;await upsertClientProviderAssignment(req,res,next);expect(next).not.toHaveBeenCalled();expect(h.adjust).not.toHaveBeenCalled();
});
it('reactivates an inactive client only after validating the new assignment, in the same transaction',async()=>{
 h.access.mockResolvedValue({ok:true,client:{id:2152,agency_id:2,client_status_key:'inactive'}});
 h.reactivate.mockResolvedValue({reactivated:true,statusKey:'current'});
 await upsertClientProviderAssignment(req,res,next);expect(next).not.toHaveBeenCalled();
 expect(h.reactivate).toHaveBeenCalledWith(expect.objectContaining({clientId:2152,agencyId:2,trigger:'provider_assignment',actorUserId:501}),{executor:h});
 expect(h.coverage.mock.invocationCallOrder[0]).toBeLessThan(h.reactivate.mock.invocationCallOrder[0]);
 expect(h.adjust).toHaveBeenCalledWith(h,expect.objectContaining({delta:-1}));expect(h.commit).toHaveBeenCalledOnce();
});
it('moves back to an inactive historical day and preserves the previous primary assignment',async()=>{
 req.body.is_primary=false;rows.push({id:2999,is_active:1,is_primary:1,service_day:'Monday'});
 await upsertClientProviderAssignment(req,res,next);expect(next).not.toHaveBeenCalled();
 expect(h.adjust.mock.calls.map(([,args])=>[args.dayOfWeek,args.delta])).toEqual([['Monday',1],['Tuesday',-1]]);
 expect(h.execute.mock.calls.some(([s,a])=>s.includes('SET is_active = FALSE')&&a.at(-1)===2999)).toBe(true);
 expect(h.execute.mock.calls.some(([s,a])=>s.includes('SET service_day')&&s.includes('is_primary = TRUE')&&a.at(-1)===2588)).toBe(true);
});
it('does not reserve capacity for a waitlisted client',async()=>{
 h.access.mockResolvedValue({ok:true,client:{id:2152,agency_id:2,client_status_key:'waitlist'}});
 rows.push({id:2999,is_active:1,service_day:'Monday'});await upsertClientProviderAssignment(req,res,next);expect(next).not.toHaveBeenCalled();expect(h.adjust).not.toHaveBeenCalled();
});
it('rolls back if Tuesday is full and rejects unauthorized client access before writes',async()=>{
 h.adjust.mockResolvedValue({ok:false,reason:'No available slots'});await upsertClientProviderAssignment(req,res,next);
 expect(h.rollback).toHaveBeenCalled();expect(h.commit).not.toHaveBeenCalled();expect(res.status).toHaveBeenCalledWith(400);
 expect(h.execute.mock.calls.some(([s])=>s.startsWith('UPDATE client_provider_assignments'))).toBe(false);
 h.access.mockResolvedValue({ok:false,status:403,message:'Access denied'});h.beginTransaction.mockClear();
 await upsertClientProviderAssignment(req,res,next);expect(res.status).toHaveBeenLastCalledWith(403);expect(h.beginTransaction).not.toHaveBeenCalled();
});

it('moves an unknown-day assignment to a weekday without refunding a nonexistent slot',async()=>{
 rows=[{id:2588,is_active:1,is_primary:1,service_day:null}];await upsertClientProviderAssignment(req,res,next);
 expect(next).not.toHaveBeenCalled();expect(h.adjust).toHaveBeenCalledTimes(1);
 expect(h.execute.mock.calls.some(([s,a])=>s.includes('SET service_day')&&a[0]==='Tuesday'&&a.at(-1)===2588)).toBe(true);
});

it('removes only the selected school and promotes its explicit replacement in the same transaction',async()=>{
 req.get=()=> '2';
 req.params.organizationId='237';
 req.query={importAgencyId:'2',replacementSchoolId:'238'};
 Agency.findById.mockResolvedValueOnce({organization_type:'school'});
 h.execute.mockImplementation(async(sql)=>{
  if(sql.includes('FROM clients c WHERE'))return [[{agency_id:2,organization_id:237,status_key:'current'}]];
  if(sql.includes('FROM organization_affiliations'))return [[{id:1}]];
  if(sql.includes('SELECT is_primary, is_active FROM client_organization_assignments'))return [[{is_primary:1,is_active:1}]];
  if(sql.includes('SELECT a.id FROM client_organization_assignments'))return [[{id:238}]];
  if(sql.includes('SELECT a.provider_user_id'))return [[{provider_user_id:88,service_day:'Monday'}]];
  if(sql.includes('SELECT id, provider_user_id, service_day'))return [[{id:20,provider_user_id:99,service_day:'Tuesday'}]];
  return [{affectedRows:1}];
 });
 await removeClientAffiliation(req,res,next);
 expect(next).not.toHaveBeenCalled();
 expect(res.json).toHaveBeenCalledWith({ok:true,organizationId:238});
 expect(h.adjust).toHaveBeenCalledWith(h,{providerUserId:99,schoolId:237,dayOfWeek:'Tuesday',delta:1});
 expect(h.execute).toHaveBeenCalledWith(expect.stringContaining('UPDATE clients SET organization_id'),[238,88,'Monday',false,501,2152,2]);
 expect(h.execute).toHaveBeenCalledWith(expect.stringContaining("delivery_status='obsolete'"),[2152,237]);
 expect(h.execute).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO client_status_history'),[2152,501,'237','238',expect.any(String)]);
 expect(h.commit).toHaveBeenCalledOnce();
 expect(h.audit).toHaveBeenCalledWith(req,expect.objectContaining({actionType:'client_import_school_affiliation_removed',agencyId:2,targetId:2152}));
});

it('does not leave the removed school provider on the chart when its primary school is different',async()=>{
 req.get=()=> '2';
 req.params.organizationId='237';
 req.query={importAgencyId:'2'};
 Agency.findById.mockResolvedValueOnce({organization_type:'school'});
 h.execute.mockImplementation(async(sql)=>{
  if(sql.includes('FROM clients c WHERE'))return [[{agency_id:2,organization_id:238,provider_id:99,status_key:'waitlist'}]];
  if(sql.includes('FROM organization_affiliations'))return [[{id:1}]];
  if(sql.includes('SELECT is_primary, is_active FROM client_organization_assignments'))return [[{is_primary:0,is_active:1}]];
  if(sql.includes('SELECT a.provider_user_id'))return [[]];
  if(sql.includes('SELECT id, provider_user_id, service_day'))return [[{id:20,provider_user_id:99,service_day:'Tuesday'}]];
  return [{affectedRows:1}];
 });
 await removeClientAffiliation(req,res,next);
 expect(next).not.toHaveBeenCalled();
 expect(h.adjust).not.toHaveBeenCalled();
 expect(h.execute).toHaveBeenCalledWith(expect.stringContaining('UPDATE clients SET organization_id'),[238,null,null,false,501,2152,2]);
 expect(res.json).toHaveBeenCalledWith({ok:true,organizationId:238});
});
