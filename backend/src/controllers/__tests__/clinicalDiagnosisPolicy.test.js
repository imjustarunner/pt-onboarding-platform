import {beforeEach,it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({agency:vi.fn(),client:vi.fn(),query:vi.fn(),evaluate:vi.fn()}));
vi.mock('../../config/database.js',()=>({default:{execute:m.query}}));
vi.mock('../../config/clinicalDatabase.js',()=>({default:{execute:vi.fn()}}));
vi.mock('../../services/clientRecordAccess.service.js',()=>({resolveClientRecordAccess:m.client}));
vi.mock('../../services/clinicalEligibility.service.js',()=>({default:{ensureAgencyAccess:m.agency}}));
vi.mock('../../services/clinicalDiagnosisPolicy.service.js',()=>({evaluateClientDiagnosisPolicy:m.evaluate,loadClientDiagnosesWithReviews:vi.fn(),listClientDiagnosisAlerts:vi.fn(),saveDiagnosisReview:vi.fn(),readSupervisorDiagnosisPermission:vi.fn(),canManageSupervisorDiagnosisPermission:vi.fn(),saveSupervisorDiagnosisPermission:vi.fn()}));
import {checkNoteDiagnoses} from '../clinicalDiagnosisPolicy.controller.js';
const request=()=>({user:{id:71,role:'provider'},query:{},params:{},body:{agencyId:2,clientId:3,providerUserId:99,serviceCode:'H0004',dateOfService:'2026-12-06',diagnoses:[{code:'R45.82',justification:'Synthetic symptoms and impairment.'}]}});
const response=()=>{const res={set:vi.fn(),json:vi.fn()};res.set.mockReturnValue(res);return res;};
beforeEach(()=>{vi.resetAllMocks();m.agency.mockResolvedValue({});m.client.mockResolvedValue({ok:true});m.query.mockResolvedValue([[{id:3}]]);m.evaluate.mockResolvedValue({ready:true,issues:[]});});
it('checks only the authenticated provider’s diagnoses and returns no-store results without writing',async()=>{
 const res=response(),next=vi.fn();await checkNoteDiagnoses(request(),res,next);
 expect(next).not.toHaveBeenCalled();expect(m.evaluate).toHaveBeenCalledWith(expect.objectContaining({agencyId:2,clientId:3,providerUserId:71,serviceCode:'H0004',dateOfService:'2026-12-06',progressSignature:true}));
 expect(res.set).toHaveBeenCalledWith('Cache-Control','no-store');expect(res.json).toHaveBeenCalledWith({ready:true,issues:[]});
 expect(m.query.mock.calls.every(([sql])=>sql.startsWith('SELECT'))).toBe(true);
});
it.each(['agency','client'])('denies %s access before evaluating diagnoses',async denied=>{
 if(denied==='agency')m.agency.mockRejectedValue(Object.assign(new Error('Denied'),{status:403}));else m.client.mockResolvedValue({ok:false});
 const next=vi.fn();await checkNoteDiagnoses(request(),response(),next);
 expect(next).toHaveBeenCalledWith(expect.objectContaining({status:403}));expect(m.evaluate).not.toHaveBeenCalled();
});
it('rejects an oversized diagnosis list before evaluation',async()=>{
 const req=request();req.body.diagnoses=Array.from({length:101},()=>({code:'R45.82'}));const next=vi.fn();
 await checkNoteDiagnoses(req,response(),next);expect(next).toHaveBeenCalledWith(expect.objectContaining({status:400}));expect(m.evaluate).not.toHaveBeenCalled();
});
