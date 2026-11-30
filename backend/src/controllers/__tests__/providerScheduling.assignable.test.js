import {beforeEach,expect,it,vi} from 'vitest';
const execute=vi.hoisted(()=>vi.fn().mockResolvedValue([[]]));
vi.mock('../../config/database.js',()=>({default:{execute}}));
vi.mock('../../services/schoolPortalDaySync.service.js',()=>({syncSchoolPortalDayProvider:vi.fn()}));vi.mock('../../services/d11Compliance.service.js',()=>({enqueueD11ComplianceEnsure:vi.fn()}));
import {listProvidersForScheduling} from '../providerScheduling.controller.js';
import {PROVIDER_ROLE_SQL} from '../../services/clientAssignmentScope.service.js';
beforeEach(()=>vi.clearAllMocks());
it('offers only roles accepted by assignment validation in the selected agency',async()=>{
 const res={json:vi.fn()},next=vi.fn();await listProvidersForScheduling({query:{agencyId:'2',activeProvidersOnly:'true',clientAssignmentsOnly:'true'}},res,next);
 expect(next).not.toHaveBeenCalled();const[sql,args]=execute.mock.calls[0];expect(sql).toContain(PROVIDER_ROLE_SQL);expect(sql).toContain('COALESCE(ua.is_active, 1) = 1');expect(sql).not.toContain("'employee'");expect(args).toEqual([2]);
});

it('includes an active agency tutor in the transition selector even with a different global role',async()=>{
 const res={json:vi.fn()},next=vi.fn();
 await listProvidersForScheduling({query:{agencyId:'6',includeTutoring:'true'}},res,next);
 expect(next).not.toHaveBeenCalled();const [sql,args]=execute.mock.calls[0];
 expect(sql).toContain("LOWER(COALESCE(NULLIF(TRIM(ua.agency_role),''),u.role,'')) IN ('provider'");
 expect(sql).toContain("'tutor'");
 expect(sql).toContain('COALESCE(ua.is_active, 1) = 1');expect(args).toEqual([6]);
});
it('does not expand clinical assignment roles just because tutors are requested',async()=>{
 const res={json:vi.fn()},next=vi.fn();
 await listProvidersForScheduling({query:{agencyId:'6',includeTutoring:'true',clientAssignmentsOnly:'true'}},res,next);
 expect(next).not.toHaveBeenCalled();expect(execute.mock.calls[0][0]).not.toContain("TRIM(ua.agency_role)");
});
it('retains agency tutor eligibility in the legacy-column fallback',async()=>{
 execute.mockRejectedValueOnce(new Error('Unknown column provider_accepting_new_clients'));
 const res={json:vi.fn()},next=vi.fn();
 await listProvidersForScheduling({query:{agencyId:'6',includeTutoring:'1'}},res,next);
 expect(next).not.toHaveBeenCalled();expect(execute.mock.calls).toHaveLength(2);
 expect(execute.mock.calls[1][0]).toContain("TRIM(ua.agency_role)");expect(execute.mock.calls[1][1]).toEqual([6]);
});
