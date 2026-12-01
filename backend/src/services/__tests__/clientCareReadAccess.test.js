import { beforeEach, expect, it, vi } from 'vitest';
const m=vi.hoisted(()=>({assigned:vi.fn(),scope:vi.fn(),supervises:vi.fn()}));
vi.mock('../clientRecordAccess.service.js',()=>({providerHasAssignedClientAccess:m.assigned,userHasClientScopeMembership:m.scope}));
vi.mock('../../utils/supervisorSchoolAccess.js',()=>({supervisorCanAccessClient:m.supervises}));
import {canReadClientCareContext} from '../clientCareReadAccess.service.js';
const client={id:5,agency_id:2};
beforeEach(()=>{vi.clearAllMocks();m.assigned.mockResolvedValue(false);m.scope.mockResolvedValue(true);m.supervises.mockResolvedValue(false);});
it.each(['provider','intern','facilitator'])('allows a %s to read an actively assigned client',async role=>{
 m.assigned.mockResolvedValue(true);expect(await canReadClientCareContext({userId:8,role,client})).toBe(true);expect(m.supervises).not.toHaveBeenCalled();
});
it.each(['provider','intern','supervisor'])('allows scoped supervision without replacing the %s role',async role=>{
 m.supervises.mockResolvedValue(true);expect(await canReadClientCareContext({userId:8,role,client})).toBe(true);
});
it('requires scope and a current supervision assignment, not agency membership alone',async()=>{
 expect(await canReadClientCareContext({userId:8,role:'provider',client})).toBe(false);
 m.scope.mockResolvedValue(false);m.supervises.mockResolvedValue(true);m.supervises.mockClear();
 expect(await canReadClientCareContext({userId:8,role:'provider',client})).toBe(false);expect(m.supervises).not.toHaveBeenCalled();
});
it.each(['guardian','school_staff','client'])('does not expand %s access',async role=>{
 expect(await canReadClientCareContext({userId:8,role,client})).toBe(false);expect(m.assigned).not.toHaveBeenCalled();
});
