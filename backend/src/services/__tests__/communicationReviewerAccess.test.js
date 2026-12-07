import {beforeEach,expect,it,vi} from 'vitest';
const m=vi.hoisted(()=>({resolve:vi.fn()}));
vi.mock('../communicationResourcePrincipal.service.js',()=>({resolveCommunicationResourcePrincipal:m.resolve}));
import {resolveCommunicationReviewer} from '../communicationReviewerAccess.service.js';
beforeEach(()=>{vi.resetAllMocks();m.resolve.mockResolvedValue({principal:{id:5,role:'support',scopedAgencyId:2},access:{role:'support'}});});
it('resolves the current resource tenant even when the selected tenant is a provider workspace',async()=>{
 const user={id:5,role:'provider',scopedAgencyId:1};
 expect((await resolveCommunicationReviewer(user,2)).principal.role).toBe('support');
 expect(m.resolve).toHaveBeenCalledWith(user,2,{});
});
it('does not turn selected-tenant support into another tenant reviewer',async()=>{
 m.resolve.mockResolvedValue({principal:{id:5,role:'provider',scopedAgencyId:2}});
 await expect(resolveCommunicationReviewer({id:5,role:'support',scopedAgencyId:1},2)).rejects.toMatchObject({status:403});
});
it('preserves the current access and demo/Quick View ceiling',async()=>{
 const options={restrictBroadMailboxRole:true};m.resolve.mockResolvedValue({principal:{id:5,role:'provider',scopedAgencyId:2}});
 await expect(resolveCommunicationReviewer({id:5,role:'super_admin'},2,options)).rejects.toMatchObject({status:403});
 expect(m.resolve).toHaveBeenCalledWith({id:5,role:'super_admin'},2,options);
});
it('propagates revocation and authorization storage failure without fallback',async()=>{
 m.resolve.mockRejectedValueOnce(Object.assign(Error('revoked'),{status:404}));
 await expect(resolveCommunicationReviewer({id:5,role:'admin'},2)).rejects.toMatchObject({status:404});
 m.resolve.mockRejectedValueOnce(Error('unavailable'));
 await expect(resolveCommunicationReviewer({id:5,role:'admin'},2)).rejects.toThrow('unavailable');
});
it.each(['client','client_guardian','school_staff','staff','provider'])('does not grant unknown-review authority to %s',async role=>{
 m.resolve.mockResolvedValue({principal:{id:5,role,scopedAgencyId:2}});
 await expect(resolveCommunicationReviewer({id:5,role:'support'},2)).rejects.toMatchObject({status:403});
});
