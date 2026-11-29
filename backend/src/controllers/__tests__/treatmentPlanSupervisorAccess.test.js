import {beforeEach,expect,it,vi} from 'vitest';
const m=vi.hoisted(()=>({plan:vi.fn(),assignment:vi.fn(),access:vi.fn()}));
vi.mock('../../config/database.js',()=>({default:{execute:vi.fn()},onTableWrite:vi.fn()}));
vi.mock('../../config/clinicalDatabase.js',()=>({default:{execute:vi.fn()}}));
vi.mock('../../models/clinical/ClinicalTreatmentPlan.model.js',()=>({default:{findById:m.plan}}));
vi.mock('../../models/SupervisorAssignment.model.js',()=>({default:{findBySuperviseeAndType:m.assignment}}));
vi.mock('../../services/narrivaAccess.service.js',()=>({requireNarrivaClient:m.access}));
vi.mock('../../services/treatmentPlanApproval.service.js',()=>({getTreatmentPlanApproval:async()=>({providerApproved:false}),finalizeTreatmentPlanProviderSignature:vi.fn()}));
vi.mock('../../services/narrivaTreatmentPlanReview.service.js',()=>({loadTreatmentPlanReview:vi.fn(),recordTreatmentPlanReview:vi.fn()}));
import {getPlanApproval} from '../treatmentPlanApproval.controller.js';
beforeEach(()=>{vi.clearAllMocks();m.plan.mockResolvedValue({id:10,agency_id:2,client_id:17,created_by_user_id:7,status:'draft'});m.assignment.mockResolvedValue({supervisor_id:8});});
async function read(user={id:8,role:'provider'}){const res={set:vi.fn().mockReturnThis(),json:vi.fn()},next=vi.fn();await getPlanApproval({user,params:{planId:10},query:{agencyId:2,clientId:17}},res,next);return{res,next};}
it('allows the actual clinical supervisor to read approval without assigning the client to them',async()=>{
 const{res,next}=await read();expect(next).not.toHaveBeenCalled();expect(m.assignment).toHaveBeenCalledWith(7,2,'clinical');expect(m.access).toHaveBeenCalledWith({id:8,role:'provider'},2,17,{authorizedNoteReviewer:true});expect(res.json).toHaveBeenCalledWith(expect.objectContaining({canProviderSign:false}));
});
it('does not grant that review exception to an unrelated provider',async()=>{await read({id:9,role:'provider'});expect(m.access).toHaveBeenCalledWith(expect.anything(),2,17,{authorizedNoteReviewer:false});});
it('rejects a different client or agency before authorizing review',async()=>{m.plan.mockResolvedValue({id:10,agency_id:3,client_id:17});const{next}=await read();expect(next).toHaveBeenCalledWith(expect.objectContaining({status:404}));expect(m.access).not.toHaveBeenCalled();});
