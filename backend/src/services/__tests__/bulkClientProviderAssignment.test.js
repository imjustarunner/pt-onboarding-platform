import {beforeEach,expect,it,vi} from 'vitest';
vi.mock('../../config/database.js',()=>({default:{},onTableWrite:vi.fn()}));
import {bulkProviderInput,previewBulkClientProviderAssignment,applyBulkClientProviderAssignment} from '../bulkClientProviderAssignment.service.js';
let db,connection,deps,clients,services,assignments;
const user={id:50,role:'support'},input={agencyId:4,providerId:9,clientIds:[1,2],serviceKind:'counseling',serviceDay:'keep'};
beforeEach(()=>{
 clients={1:{id:1,agency_id:4,organization_id:8,client_type:'school',organization_type:'school',status:'ACTIVE',client_status_key:'being_seen',provider_id:7,service_day:'Tuesday'},2:{id:2,agency_id:4,organization_id:8,client_type:'school',organization_type:'school',status:'ACTIVE',client_status_key:'current',provider_id:null,service_day:null}};
 services={1:[{id:11,client_id:1,agency_id:4,provider_user_id:7,organization_id:8,label:'Counseling',service_kind:'counseling',is_active:1}],2:[]};
 assignments={1:[{id:12,client_id:1,organization_id:8,provider_user_id:7,service_day:'Tuesday',is_active:1}],2:[]};
 connection={beginTransaction:vi.fn(),commit:vi.fn(),rollback:vi.fn(),release:vi.fn(),execute:vi.fn(async(sql,args)=>{
  if(sql.includes('FROM clients c LEFT JOIN'))return [[clients[args[0]]].filter(Boolean)];
  if(sql.includes('FROM client_service_enrollments')&&sql.startsWith('SELECT'))return [sql.includes('is_active=0')?[]:services[args[0]]||[]];
  if(sql.includes('FROM client_provider_assignments')&&sql.startsWith('SELECT'))return [assignments[args[0]]||[]];
  if(sql.startsWith('SELECT slots_available'))return [[{slots_available:10}]];
  return [[]];
 })};
 db={execute:(...args)=>connection.execute(...args),getConnection:vi.fn(async()=>connection)};
 deps={db,users:{getAgencies:vi.fn(async()=>[{id:4,is_active:1}])},eligible:vi.fn(),offers:vi.fn(),coverage:vi.fn(),save:vi.fn(),slots:vi.fn(async()=>({ok:true})),sync:vi.fn(),lock:vi.fn(async(id,work)=>work())};
});
const preview=()=>previewBulkClientProviderAssignment(user,input,deps);
const apply=items=>applyBulkClientProviderAssignment(user,{...input,confirm:true,items},deps);
it('reviews both assigned and unassigned clients without changing either record',async()=>{
 const result=await preview();expect(result.items.map(item=>item.status)).toEqual(['ready','ready']);
 expect(result.items[0].days).toEqual(['Tuesday']);expect(result.items[1].days).toEqual([null]);expect(connection.beginTransaction).not.toHaveBeenCalled();expect(deps.save).not.toHaveBeenCalled();
});
it('changes each client atomically, retains the previous service episode, and leaves all appointments untouched',async()=>{
 const reviewed=await preview();const result=await apply(reviewed.items);expect(result).toMatchObject({updated:2,failed:0});
 expect(connection.commit).toHaveBeenCalledTimes(2);expect(connection.rollback).not.toHaveBeenCalled();
 expect(deps.slots).toHaveBeenCalledWith(connection,{providerUserId:9,schoolId:8,dayOfWeek:'Tuesday',delta:-1});
 expect(deps.slots).toHaveBeenCalledWith(connection,{providerUserId:7,schoolId:8,dayOfWeek:'Tuesday',delta:1});
 expect(connection.execute.mock.calls.some(([sql])=>/UPDATE appointments|UPDATE clinical_|DELETE FROM/.test(sql))).toBe(false);
 expect(connection.execute.mock.calls.some(([sql])=>sql.includes('INSERT INTO client_service_provider_history'))).toBe(true);
 expect(deps.save).toHaveBeenCalledWith(expect.objectContaining({clientId:1,input:expect.objectContaining({providerUserId:9,serviceKind:'counseling',organizationId:8})}),connection);
});
it('can apply eligible rows from a preview without invalidating their tokens when other clients are blocked',async()=>{
 clients[2].client_status_key='inactive';const reviewed=await preview();expect(reviewed.items[1].status).toBe('blocked');
 const result=await applyBulkClientProviderAssignment(user,{...input,clientIds:[1],confirm:true,items:[reviewed.items[0]]},deps);expect(result.updated).toBe(1);
});
it('keeps successful clients and reports a capacity failure for the other client without partial changes',async()=>{
 clients[2].provider_id=7;clients[2].service_day='Tuesday';
 const reviewed=await preview();deps.slots.mockImplementation(async(db,change)=>{if(change.delta===-1&&connection.beginTransaction.mock.calls.length===2)return {ok:false,reason:'Capacity changed'};return {ok:true};});
 const result=await apply(reviewed.items);expect(result).toMatchObject({updated:1,failed:1});expect(result.items[1].message).toBe('Capacity changed');
 expect(connection.commit).toHaveBeenCalledTimes(1);expect(connection.rollback).toHaveBeenCalledTimes(1);
});
it('rejects stale per-client assignments before writing any provider or slot changes',async()=>{
 const reviewed=await preview();clients[1].provider_id=8;const result=await apply(reviewed.items);
 expect(result.items[0].status).toBe('failed');expect(result.items[0].message).toContain('assignments changed');
 expect(deps.save.mock.calls.every(([context])=>context.clientId!==1)).toBe(true);
});
it('blocks clients whose existing appointments need an explicit transfer',async()=>{
 const execute=connection.execute.getMockImplementation();connection.execute.mockImplementation(async(sql,args)=>sql.includes('FROM appointments a')?[[{id:1,businessType:'mental_health'}]]:execute(sql,args));
 const result=await preview();expect(result.items[0].status).toBe('blocked');expect(result.items[0].message).toContain('upcoming appointments');expect(deps.save).not.toHaveBeenCalled();
});
it.each(['provider','client_guardian','school_staff'])('denies %s before loading any client',async role=>{
 await expect(previewBulkClientProviderAssignment({...user,role},input,deps)).rejects.toHaveProperty('status',403);expect(connection.execute).not.toHaveBeenCalled();
});
it('rejects another agency and requires a reviewed confirmation',async()=>{
 await expect(previewBulkClientProviderAssignment({...user,scopedAgencyId:99},input,deps)).rejects.toHaveProperty('status',403);
 await expect(applyBulkClientProviderAssignment(user,{...input,confirm:false},deps)).rejects.toHaveProperty('status',400);
});
it.each(['is_platform_access_only','is_legacy_access_only'])('does not treat %s as agency care access',async flag=>{
 deps.users.getAgencies.mockResolvedValue([{id:4,[flag]:1}]);
 await expect(preview()).rejects.toHaveProperty('status',403);expect(connection.execute).not.toHaveBeenCalled();
});
it('limits a batch and rejects malformed assignments',()=>{
 expect(()=>bulkProviderInput({...input,clientIds:Array.from({length:201},(_,i)=>i+1)})).toThrow();expect(()=>bulkProviderInput({...input,providerId:0})).toThrow();
});
