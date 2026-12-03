import {beforeEach,expect,it,vi} from 'vitest';
const m=vi.hoisted(()=>({clinical:vi.fn(),find:vi.fn(),chart:vi.fn(),access:vi.fn(),create:vi.fn(),care:vi.fn(),agency:vi.fn(),sign:vi.fn()}));
vi.mock('../../config/database.js',()=>({default:{execute:vi.fn(async()=>[[]])},onTableWrite:vi.fn()}));
vi.mock('../../config/clinicalDatabase.js',()=>({default:{execute:m.clinical}}));
vi.mock('../../models/clinical/ClinicalTreatmentPlan.model.js',()=>({default:{findById:m.find,create:m.create,voidPacketBootstrapDrafts:vi.fn()}}));
vi.mock('../../services/clinicalEligibility.service.js',()=>({default:{ensureAgencyAccess:vi.fn()}}));
vi.mock('../../services/treatmentPlanApproval.service.js',async original=>({...await original(),getTreatmentPlanApproval:async()=>({providerApproved:false}),finalizeTreatmentPlanProviderSignature:m.sign}));
vi.mock('../../services/clientChartRecordRead.service.js',()=>({readChartRecord:m.chart}));
vi.mock('../../services/safetyPlans/access.js',()=>({clientAccess:m.access}));
vi.mock('../../services/noteAidChartAudit.service.js',()=>({logNoteAidChartEvent:vi.fn()}));
vi.mock('../../services/ehrHistoricalImportLock.service.js',()=>({withHistoricalImportLock:async(_agency,_client,_kind,callback)=>callback()}));
vi.mock('../../services/staffCareEligibility.service.js',()=>({readStaffCareEligibility:m.care,requireStaffCareEligibility:vi.fn()}));
vi.mock('../../models/Agency.model.js',()=>({default:{findById:m.agency}}));
vi.mock('../../services/treatmentPlanIntakeStatus.service.js', async original => ({
 ...await original(), readPlanIntakeStatus: vi.fn(async () => 'none')
}));
import {getTreatmentPlanById,saveTreatmentPlanToChart} from '../medicalBilling.controller.js';
const parent={id:10,agency_id:2,client_id:17,created_by_user_id:7,status:'active',prescribed_frequency:'Weekly'};
beforeEach(()=>{vi.clearAllMocks();m.access.mockResolvedValue({id:17,agency_id:2});m.clinical.mockResolvedValue([[{id:11}]]);m.chart.mockResolvedValue({revision:3,value:{prescribedFrequency:'Monthly',goals:[]}});m.find.mockImplementation(async id=>Number(id)===10?{...parent}:{...parent,id:11,status:'draft',source_tool_id:'note_aid_revision:10',prescribed_frequency:'Biweekly'});});
async function read(userId=7){const res={status:vi.fn().mockReturnThis(),json:vi.fn()},next=vi.fn();await getTreatmentPlanById({user:{id:userId,role:'provider'},params:{planId:10},query:{agencyId:2,clientId:17}},res,next);return{res,next};}
it('resumes the author-owned revision and its encrypted working copy without modifying the approved plan',async()=>{
 const{res,next}=await read();expect(next).not.toHaveBeenCalled();expect(res.json.mock.calls[0][0].plan).toMatchObject({id:10,prescribed_frequency:'Weekly',workingRevision:{id:11,chartDraft:{revision:3,value:{prescribedFrequency:'Monthly'}}}});
 expect(m.clinical.mock.calls[0][1]).toEqual([2,17,7,'note_aid_revision:10']);expect(m.clinical.mock.calls.some(([sql])=>/UPDATE|INSERT/.test(sql))).toBe(false);
});
it('does not expose another author’s unsent working revision',async()=>{const{res}=await read(8);expect(res.json.mock.calls[0][0].plan.workingRevision).toBeUndefined();expect(m.chart).not.toHaveBeenCalled();});
it('requires current chart access even when the requester originally authored the plan',async()=>{m.access.mockRejectedValue(Object.assign(new Error('No active care assignment'),{status:403}));const{res,next}=await read();expect(next).not.toHaveBeenCalled();expect(res.json.mock.calls[0][0].plan.workingRevision).toBeUndefined();expect(m.chart).not.toHaveBeenCalled();expect(m.clinical).not.toHaveBeenCalled();});
async function save(extra={}){const res={status:vi.fn().mockReturnThis(),json:vi.fn()},next=vi.fn();await saveTreatmentPlanToChart({user:{id:7,role:'provider'},body:{agencyId:2,clientId:17,status:'draft',finalize:false,revisionOfPlanId:10,planAuthoring:true,prescribedFrequency:'Monthly',diagnoses:[{icd10Code:'F41.1',justification:'Documented assessment evidence'}],goals:[],...extra}},res,next);return{res,next};}
it('links a saved revision to its approved parent for subsequent resume',async()=>{m.create.mockResolvedValue({...parent,id:11,status:'draft',goals:[]});const{res,next}=await save();expect(next).not.toHaveBeenCalled();expect(res.status).toHaveBeenCalledWith(201);expect(m.create).toHaveBeenCalledWith(expect.objectContaining({sourceToolId:'note_aid_revision:10',status:'draft',prescribedFrequency:'Monthly',createdByUserId:7}));});
it('refuses linking a revision to another author’s approved plan',async()=>{m.find.mockResolvedValue({...parent,created_by_user_id:9});const{res,next}=await save();expect(next).not.toHaveBeenCalled();expect(res.status).toHaveBeenCalledWith(403);expect(m.create).not.toHaveBeenCalled();});

it.each([
 ['itsco','intern_plus','h0004_plan','psychotherapy_plan'],
 ['itsco','bachelors','psychotherapy_plan','h0004_plan'],
 ['nlu','intern_plus','h0004_plan','h0004_plan'],
 ['nlu','intern_plus','tpt_plan','tpt_plan']
])('saves %s %s plan choice without replacing revision provenance',async(slug,tier,requested,expected)=>{
 m.care.mockResolvedValue({credentialTier:tier});m.agency.mockResolvedValue({slug});
 m.create.mockResolvedValue({...parent,id:11,status:'draft',goals:[]});
 const {next,res}=await save({planAidId:requested});
 expect(next).not.toHaveBeenCalled();expect(res.status).toHaveBeenCalledWith(201);
 expect(m.create).toHaveBeenCalledWith(expect.objectContaining({sourceToolId:'note_aid_revision:10',planAidId:expected}));
});

it('saves and signs an assessment-first plan without an intake or encounter diagnosis', async () => {
 const draft = {...parent, id: 11, status: 'draft', goals: []};
 m.create.mockResolvedValue(draft);
 m.sign.mockResolvedValue({ plan: {...draft, status:'active'}, approval: { ready: true, providerApproved: true } });
 const reason = 'Assess the client’s reported difficulty sleeping before confirming a diagnosis.';
 const { res, next } = await save({
  status: 'active', finalize: true, signPlan: true, revisionOfPlanId: null, assessmentFirst: true,
  effectiveDate: '2026-12-03', diagnoses: [], diagnosisDeferralReason: reason,
  presentingProblem: 'The client reports difficulty sleeping.', dischargePlan: 'Review findings at the next care review.',
  goals: [{ goalText: 'Review the client’s assessment needs', objectives: [
   { objectiveText: 'Complete and review the assessment.', projectedCompletion: '2027-01-03', skipScale: true, scaleExemption: 'Document completion and review findings.' }
  ] }]
 });
 expect(next).not.toHaveBeenCalled();
 expect(res.status).toHaveBeenCalledWith(201);
 expect(m.create).toHaveBeenCalledWith(expect.objectContaining({
  sourceToolId: 'note_aid_assessment_first', diagnoses: [], primaryDiagnosisId: null,
  clinicalSessionId: null, diagnosticJustification: reason
 }));
 expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ providerApproval: { ready: true, providerApproved: true } }));
});

it('reserves assessment-first for chart plans without a billing encounter', async () => {
 const { res, next } = await save({ assessmentFirst: true, clinicalSessionId: 23, revisionOfPlanId: null });
 expect(next).not.toHaveBeenCalled();
 expect(res.status).toHaveBeenCalledWith(400);
 expect(m.create).not.toHaveBeenCalled();
});
