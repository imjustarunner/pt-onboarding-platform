import {beforeEach,it,expect,vi} from 'vitest';
vi.mock('../../config/database.js',()=>({default:{execute:vi.fn()}}));
vi.mock('../../config/clinicalDatabase.js',()=>({default:{execute:vi.fn()}}));
vi.mock('../../models/User.model.js',()=>({default:{getAgencies:vi.fn(async()=>[{id:2}])}}));
vi.mock('../../models/Client.model.js',()=>({default:{findById:vi.fn(async()=>({id:4,agency_id:2}))}}));
vi.mock('../../utils/noteAidClientAgency.js',()=>({listClientAgencyMembershipIds:vi.fn(async()=>[2]),coerceNoteAidAgencyForClient:vi.fn(),canRemapDraftAgency:vi.fn()}));
vi.mock('../../services/staffCareEligibility.service.js',()=>({requireStaffCareEligibility:vi.fn(),readStaffCareEligibility:vi.fn()}));
vi.mock('../../services/noteAidTermination.service.js',()=>({loadTerminationHistory:vi.fn(async()=>({outcomes:[{objectiveId:8}],chartContext:{},counts:{plans:1}})),terminationOutcomeStats:vi.fn()}));
import pool from '../../config/database.js';
import {loadTerminationHistory} from '../../services/noteAidTermination.service.js';
import {listClientAgencyMembershipIds} from '../../utils/noteAidClientAgency.js';
import {getTerminationTreatmentHistory} from '../clinicalNoteGenerator.controller.js';
const req=()=>({user:{id:7,role:'provider'},query:{agencyId:2,clientId:4,throughDate:'2026-12-01'}});
const res=()=>({set:vi.fn().mockReturnThis(),status:vi.fn().mockReturnThis(),json:vi.fn()});
beforeEach(()=>{vi.clearAllMocks();listClientAgencyMembershipIds.mockResolvedValue([2]);pool.execute.mockResolvedValue([[]]);});
it('allows the outgoing provider to review outcomes through their pending termination assignment',async()=>{
 pool.execute.mockImplementation(async sql=>sql.includes('client_termination_workflows')?[[{id:9}]]:[[]]);
 const response=res(),next=vi.fn();await getTerminationTreatmentHistory(req(),response,next);
 expect(next).not.toHaveBeenCalled();expect(loadTerminationHistory).toHaveBeenCalledWith({agencyId:2,clientId:4,throughDate:'2026-12-01'});
 expect(response.set).toHaveBeenCalledWith('Cache-Control','no-store');expect(response.json).toHaveBeenCalledWith(expect.objectContaining({outcomes:[{objectiveId:8}]}));
 const transition=pool.execute.mock.calls.find(([sql])=>sql.includes('client_termination_workflows'));expect(transition[1]).toEqual([4,2,7,4,2,7]);
});
it('denies an unassigned provider without a termination task',async()=>{
 const next=vi.fn();await getTerminationTreatmentHistory(req(),res(),next);
 expect(next).toHaveBeenCalledWith(expect.objectContaining({status:403}));expect(loadTerminationHistory).not.toHaveBeenCalled();
});
it('denies a client outside the selected agency before reading history',async()=>{
 listClientAgencyMembershipIds.mockResolvedValue([9]);const next=vi.fn();await getTerminationTreatmentHistory(req(),res(),next);
 expect(next).toHaveBeenCalledWith(expect.objectContaining({status:403}));expect(loadTerminationHistory).not.toHaveBeenCalled();
});
