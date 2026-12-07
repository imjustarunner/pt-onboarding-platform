import {beforeEach,it,expect,vi} from 'vitest';
vi.mock('../../config/database.js',()=>({default:{}}));
vi.mock('../clinicalEligibility.service.js',()=>({default:{ensureAgencyAccess:vi.fn()}}));
vi.mock('../../models/TaskAuditLog.model.js',()=>({default:{logAction:vi.fn()}}));
vi.mock('../clientPrimaryCoverage.service.js',()=>({clientPrimaryCoverage:vi.fn()}));
vi.mock('../h0002ScreeningWorkflow.service.js',()=>({prepareH0002ScreeningTask:vi.fn(),screeningReviewContext:vi.fn(),loadScreeningSource:vi.fn(),screeningDate:()=> '2026-12-06'}));
vi.mock('../h0002ScreeningDisposition.service.js',()=>({closeUnperformedScreening:vi.fn()}));
import {createH0002TaskAccess} from '../h0002TaskAccess.service.js';
let task,deps,connection,service;
const user={id:8,role:'provider'};
beforeEach(()=>{
 task={id:100,source_ref_type:'school_intake_review',assigned_to_user_id:8,assigned_to_agency_id:2,status:'pending',metadata:{clientId:3,insuranceCategory:'medicaid',submittedAt:'2026-12-01',h0002Code:'SYN'}};
 connection={execute:vi.fn(async sql=>sql.includes('GET_LOCK')?[[{acquired:1}]]:[{affectedRows:1}]),beginTransaction:vi.fn(),commit:vi.fn(),rollback:vi.fn(),release:vi.fn()};
 deps={db:{execute:vi.fn(async()=>[[task]]),getConnection:vi.fn(async()=>connection)},agencyAccess:vi.fn(async()=>{}),coverage:vi.fn(async()=>({medicaid:true,program:'medicaid'})),prepare:vi.fn(async()=>({prepared:true,sessionId:400,noteId:500})),review:vi.fn(async()=>({})),source:vi.fn(async()=>({client:{id:3},sourceHash:'v1',psc:{complete:true}})),close:vi.fn(async()=>({ok:true})),audit:vi.fn(async()=>{})};
 service=createH0002TaskAccess(deps);
});
it('retries preparation explicitly as the assigned clinician and never signs',async()=>{
 deps.prepare.mockResolvedValueOnce({prepared:false,reason:'workflow_disabled'});
 await expect(service.open({taskId:100,user})).rejects.toThrow('not enabled');
 expect(await service.open({taskId:100,user})).toMatchObject({sessionId:400,agencyId:2});
 expect(deps.prepare).toHaveBeenCalledWith(100,{actorUserId:8});
 expect(deps.audit).toHaveBeenCalledWith(expect.objectContaining({actorUserId:8,metadata:expect.objectContaining({action:'h0002_review_opened'})}));
});
it('rejects another clinician before preparing or loading source answers',async()=>{
 await expect(service.open({taskId:100,user:{id:9,role:'provider'}})).rejects.toMatchObject({status:403});
 expect(deps.prepare).not.toHaveBeenCalled();expect(deps.source).not.toHaveBeenCalled();
});
it.each(['workflow_disabled','provider_not_configured','coverage_not_medicaid'])('explains preparation failure %s',async reason=>{
 deps.prepare.mockResolvedValue({prepared:false,reason});await expect(service.open({taskId:100,user})).rejects.toMatchObject({status:409});expect(deps.audit).not.toHaveBeenCalled();
});
it('surfaces Medicaid tasks in My Work even when preparation setup needs repair',async()=>{
 const flags={h0002ScreeningWorkflow:{enabled:true,providerUserId:8,submittedFrom:'2026-10-14'}};
 const other={...task,id:101,metadata:{...task.metadata,clientId:4}};
 deps.db.execute.mockResolvedValue([[{...task,feature_flags:flags},{...other,feature_flags:flags},{...task,id:102,feature_flags:flags,metadata:{...task.metadata,insuranceCategory:'unknown'}},{...task,id:103,feature_flags:{}}]]);
 deps.coverage.mockImplementation(async({clientId})=>({medicaid:clientId===3}));
 expect(await service.pending(user)).toEqual([expect.objectContaining({id:'h0002_task_100',taskId:100,noteKind:'h0002_screening',serviceCode:'H0002'}),expect.objectContaining({id:'h0002_task_103'})]);
 expect(deps.prepare).not.toHaveBeenCalled();
 expect(deps.db.execute.mock.calls[0][0]).toContain('q.id IS NULL');
});
it('closes an unprepared non-Medicaid task without creating a clinical note',async()=>{
 deps.coverage.mockResolvedValue({medicaid:false,program:'commercial'});
 expect(await service.closeTask({taskId:100,user,reason:'medicaid_not_confirmed'})).toMatchObject({ok:true,disposition:'medicaid_not_confirmed'});
 expect(connection.commit).toHaveBeenCalledOnce();expect(connection.execute.mock.calls.find(([sql])=>sql.startsWith('UPDATE tasks'))[1][0]).toContain('"actorUserId":8');
 expect(deps.prepare).not.toHaveBeenCalled();expect(deps.review).not.toHaveBeenCalled();
});
it('does not close a complete eligible Medicaid screening with an inapplicable reason',async()=>{
 await expect(service.closeTask({taskId:100,user,reason:'medicaid_not_confirmed'})).rejects.toMatchObject({status:409});
 expect(connection.execute.mock.calls.some(([sql])=>sql.startsWith('UPDATE'))).toBe(false);
 expect(connection.release).toHaveBeenCalledOnce();
});
it('routes an already prepared task through the atomic clinical disposition checks',async()=>{
 task.metadata.clinicalSessionId=400;
 await service.closeTask({taskId:100,user,reason:'incomplete_source'});
 expect(deps.close).toHaveBeenCalledWith({sessionId:400,user,reason:'incomplete_source',sourceHash:'v1'});
 expect(connection.commit).not.toHaveBeenCalled();
});
