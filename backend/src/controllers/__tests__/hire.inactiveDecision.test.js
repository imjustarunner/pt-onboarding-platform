import { beforeEach, expect, it, vi } from 'vitest';
vi.mock('../../services/hiringDecision.service.js',()=>({recordNotHired:vi.fn()}));
import { recordNotHired } from '../../services/hiringDecision.service.js';
import { markCandidateNotHired, archiveCandidate } from '../hiringDecision.controller.js';
let req,res,next;
beforeEach(()=>{
  vi.clearAllMocks(); req={query:{agencyId:'2'},body:{},params:{userId:'50'},user:{id:3,role:'staff',has_hiring_access:true}};
  res={json:vi.fn(),status:vi.fn().mockReturnThis()}; next=vi.fn(); recordNotHired.mockResolvedValue({ok:true,stage:'not_hired'});
});
it('uses hiring authorization without an archive/admin role gate',async()=>{
  await markCandidateNotHired(req,res,next);
  expect(recordNotHired).toHaveBeenCalledWith({actorUserId:3,agencyId:2,candidateUserId:50,companyId:null});
  expect(res.json).toHaveBeenCalledWith({ok:true,stage:'not_hired'});expect(next).not.toHaveBeenCalled();
});
it('routes a legacy archive request to the same inactive decision',()=>expect(archiveCandidate).toBe(markCandidateNotHired));
it('rejects conflicting company scopes before writes',async()=>{
  req.body.agencyId=6;await markCandidateNotHired(req,res,next);
  expect(res.status).toHaveBeenCalledWith(400);expect(recordNotHired).not.toHaveBeenCalled();
});
it('propagates a permission failure without reporting success',async()=>{
  const error=Object.assign(new Error('Hiring access required'),{status:403}); recordNotHired.mockRejectedValue(error);
  await markCandidateNotHired(req,res,next);expect(next).toHaveBeenCalledWith(error);expect(res.json).not.toHaveBeenCalled();
});

it('passes the authenticated standalone company boundary into the decision service',async()=>{
  req.plotlineCompanyId=6;await markCandidateNotHired(req,res,next);
  expect(recordNotHired).toHaveBeenCalledWith(expect.objectContaining({agencyId:2,companyId:6}));
});
