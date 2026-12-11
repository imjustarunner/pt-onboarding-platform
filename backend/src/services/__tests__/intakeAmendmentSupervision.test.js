import {beforeEach,expect,it,vi} from 'vitest';
import {getIntakeSectionAmendments} from '../intakeSectionAmendment.service.js';
import Intake from '../../models/ClientIntakeNoteDraft.model.js';
import Assignment from '../../models/SupervisorAssignment.model.js';
import db from '../../config/clinicalDatabase.js';
vi.mock('../../models/ClientIntakeNoteDraft.model.js',()=>({default:{findForClient:vi.fn()}}));
vi.mock('../../models/SupervisorAssignment.model.js',()=>({default:{findBySupervisee:vi.fn()}}));
vi.mock('../../config/clinicalDatabase.js',()=>({default:{execute:vi.fn()}}));
vi.mock('../narrivaAccess.service.js',()=>({requireNarrivaClient:vi.fn(async (_user,_agency,_client,options) => {
  if (!await options.canReviewSelectedRecord()) throw Object.assign(new Error('Care assignment required'),{status:403});
})}));
const scope={agencyId:9001,clientId:9201,intakeDraftId:9301}, actor={id:9102};
const assignment={agency_id:9001,supervisee_id:9101,supervisor_id:9102,supervisor_type:'clinical'};
beforeEach(()=>{
 vi.clearAllMocks();
 Intake.findForClient.mockResolvedValue({id:9301,status:'final',provider_user_id:9101});
 Assignment.findBySupervisee.mockResolvedValue([assignment]);
 db.execute.mockResolvedValue([[]]);
});
it('resolves the selected intake and its clinical supervisor within the same practice',async()=>{
 await expect(getIntakeSectionAmendments(actor,scope)).resolves.toHaveProperty('sections');
 expect(Intake.findForClient).toHaveBeenCalledWith({agencyId:9001,clientId:9201,draftId:9301});
 expect(Assignment.findBySupervisee).toHaveBeenCalledWith(9101,9001);
});
it.each([{supervisor_id:9103},{supervisee_id:9109},{agency_id:9010},{supervisor_type:'billing'}])('rejects a relationship that does not cover the selected clinical record (%o)',async override=>{
 Assignment.findBySupervisee.mockResolvedValue([{...assignment,...override}]);
 await expect(getIntakeSectionAmendments(actor,scope)).rejects.toMatchObject({status:403});
 expect(db.execute).not.toHaveBeenCalled();
});
it('does not derive the original provider from the text of an imported intake',async()=>{
 Intake.findForClient.mockResolvedValue({id:9301,status:'final',provider_user_id:null});
 await expect(getIntakeSectionAmendments(actor,scope)).rejects.toMatchObject({status:403});
 expect(Assignment.findBySupervisee).not.toHaveBeenCalled();
});
