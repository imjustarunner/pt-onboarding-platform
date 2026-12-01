import {beforeEach,expect,it,vi} from 'vitest';
const m=vi.hoisted(()=>({execute:vi.fn(),assignments:vi.fn()}));
vi.mock('../../config/database.js',()=>({default:{execute:m.execute},onTableWrite:vi.fn()}));
vi.mock('../../models/SupervisorAssignment.model.js',()=>({default:{findBySupervisor:m.assignments}}));
import {supervisorCanAccessClient} from '../supervisorSchoolAccess.js';
const client={id:5,agency_id:2,organization_id:null};
beforeEach(()=>{vi.clearAllMocks();m.assignments.mockResolvedValue([{supervisee_id:9}]);m.execute.mockResolvedValue([[]]);});
it('accepts an active office assignment whose school organization is null',async()=>{
 m.execute.mockImplementation(async(sql,params)=>{
  if(sql.includes('FROM client_provider_assignments cpa')){
   expect(sql).toContain('cpa.organization_id IS NULL AND c.agency_id = ?');expect(params).toEqual([5,2,2,9]);return [[{id:1}]];
  }return [[]];
 });expect(await supervisorCanAccessClient({supervisorUserId:8,client})).toBe(true);
});
it('recognizes active agency counseling assignments with current provider membership',async()=>{
 m.execute.mockImplementation(async(sql,params)=>{
  if(sql.includes('assigned_service')){
   expect(sql).toContain("COALESCE(assigned_service.service_status,'active')='active'");expect(sql).toContain('assigned_membership.is_active');expect(params).toEqual([5,9,2,'counseling']);return [[{id:5}]];
  }return [[]];
 });expect(await supervisorCanAccessClient({supervisorUserId:8,client})).toBe(true);
});
it('does not grant access without a supervisee assignment or scoped client relationship',async()=>{
 expect(await supervisorCanAccessClient({supervisorUserId:8,client})).toBe(false);
 m.assignments.mockResolvedValue([]);m.execute.mockClear();expect(await supervisorCanAccessClient({supervisorUserId:8,client})).toBe(false);expect(m.execute).not.toHaveBeenCalled();
});
