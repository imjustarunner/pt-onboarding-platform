import { beforeEach,expect,it,vi } from 'vitest';
const m=vi.hoisted(()=>({user:vi.fn(),agency:vi.fn(),ready:vi.fn(),read:vi.fn(),memberships:vi.fn(),parents:vi.fn()}));
vi.mock('../../models/User.model.js',()=>({default:{findById:m.user,getAgencies:m.memberships}}));
vi.mock('../../config/database.js',()=>({default:{execute:m.parents}}));
vi.mock('../../models/Agency.model.js',()=>({default:{findById:m.agency}}));
vi.mock('../../services/agencyAccessProfiles.service.js',()=>({accessProfileSchemaReady:m.ready,readAgencyAccess:m.read}));
import { scopeAgencyRequest,rejectGlobalAgencyAccessWrites } from '../agencyAccessProfiles.middleware.js';
let req;
beforeEach(()=>{vi.clearAllMocks();req={user:{id:10,role:'admin'},headers:{'x-agency-id':'2'},body:{},query:{},params:{}};m.user.mockResolvedValue({id:10,role:'admin',is_active:1});m.agency.mockResolvedValue({id:2,organization_type:'agency'});m.ready.mockResolvedValue(true);m.read.mockResolvedValue({role:'provider',permissions:{has_hiring_access:false}});m.memberships.mockResolvedValue([{id:2,is_default:1}]);m.parents.mockResolvedValue([[{agency_id:2}]]);});
it('uses the current company role and explicit local denial instead of a global administrator role',async()=>{await scopeAgencyRequest(req);expect(req.user).toMatchObject({role:'provider',effectiveRole:'provider',platformRole:'admin',scopedAgencyId:2,has_hiring_access:false});});
it('resolves explicit request agency ahead of a different browser header',async()=>{req.query.agencyId=6;await scopeAgencyRequest(req);expect(m.read).toHaveBeenCalledWith(10,6,expect.anything(),expect.objectContaining({onPolicyDenial:expect.any(Function)}));});
it('does not let an unaffiliated account use its old global administrator role',async()=>{m.read.mockResolvedValue(null);await expect(scopeAgencyRequest(req)).rejects.toMatchObject({status:403});});
it('keeps verified superadmin authority platform-wide',async()=>{m.user.mockResolvedValue({id:10,role:'super_admin'});await scopeAgencyRequest(req);expect(req.user.role).toBe('super_admin');expect(m.read).not.toHaveBeenCalled();});
it('does not copy password/security fields into the request principal',async()=>{m.user.mockResolvedValue({id:10,role:'admin',password_hash:'private',reset_token:'secret'});await scopeAgencyRequest(req);expect(req.user).not.toHaveProperty('password_hash');expect(req.user).not.toHaveProperty('reset_token');});
it('propagates database failures instead of falling back to global privileges',async()=>{m.read.mockRejectedValue(new Error('database unavailable'));await expect(scopeAgencyRequest(req)).rejects.toThrow('database unavailable');});
it('uses a real default affiliation rather than global administrator privileges when the header is omitted',async()=>{req.headers={};await scopeAgencyRequest(req);expect(m.read).toHaveBeenCalledWith(10,2,expect.anything(),expect.objectContaining({onPolicyDenial:expect.any(Function)}));expect(req.user.role).toBe('provider');});
it('does not regain company permissions by selecting a club context',async()=>{m.agency.mockResolvedValue({organization_type:'affiliation'});req.user.effectiveRole='club_manager';await scopeAgencyRequest(req);expect(req.user.role).toBe('club_manager');expect(req.user.agencyAccess.permissions.has_hiring_access).toBe(false);});
it('uses the affiliated parent company role in a school context',async()=>{m.agency.mockResolvedValue({organization_type:'school'});req.query.agencyId=123;await scopeAgencyRequest(req);expect(m.read).toHaveBeenCalledWith(10,2,expect.anything(),expect.objectContaining({onPolicyDenial:expect.any(Function)}));expect(req.user.role).toBe('provider');});
it('rejects a legacy profile-wide finance update after migration',async()=>{req.body.hasBillingAccess=true;const res={status:vi.fn().mockReturnThis(),json:vi.fn()},next=vi.fn();await rejectGlobalAgencyAccessWrites(req,res,next);expect(res.status).toHaveBeenCalledWith(400);expect(next).not.toHaveBeenCalled();});

it('lets the platform support switch reach its existing superadmin authorization',async()=>{
 req.body.hasPlatformSupport=true;
 const res={status:vi.fn().mockReturnThis(),json:vi.fn()},next=vi.fn();
 await rejectGlobalAgencyAccessWrites(req,res,next);
 expect(next).toHaveBeenCalledWith();expect(res.status).not.toHaveBeenCalled();
});
it('still rejects a platform-support save that includes a company-wide grant',async()=>{
 req.body={hasPlatformSupport:true,hasBillingAccess:true};
 const res={status:vi.fn().mockReturnThis(),json:vi.fn()},next=vi.fn();
 await rejectGlobalAgencyAccessWrites(req,res,next);
 expect(res.status).toHaveBeenCalledWith(400);expect(next).not.toHaveBeenCalled();
});
