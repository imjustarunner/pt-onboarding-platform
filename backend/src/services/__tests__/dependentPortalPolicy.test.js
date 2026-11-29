import {beforeEach,describe,it,expect,vi} from 'vitest';
const execute=vi.hoisted(()=>vi.fn());vi.mock('../../config/database.js',()=>({default:{execute}}));
import {dependentRouteAllowed,dependentClinicalScopes,enforceDependentPortalScope} from '../dependentPortalPolicy.service.js';
describe('single-client personal portal boundaries',()=>{
 beforeEach(()=>execute.mockReset());
 it.each(['/api/guardian-portal/overview','/api/guardian-portal/account','/api/guardian-portal/messages','/api/guardian-portal/clients/8/details','/api/family-billing/balances','/api/chat/threads','/api/dependent-portal/manage/8','/api/tutoring-learning-os/clients/99/office-entry'])('blocks family or other-client endpoint %s',path=>expect(dependentRouteAllowed('GET',path,8)).toBe(false));
 it.each(['/api/dependent-portal/me','/api/dependent-portal/messages/11','/api/auth/me','/api/auth/logout','/api/tutoring-learning-os/clients/8/office-entry'])('allows own portal infrastructure %s',path=>expect(dependentRouteAllowed('GET',path,8)).toBe(true));
 it('does not inherit the unrestricted self clinical grant',async()=>{execute.mockResolvedValueOnce([[{user_id:3,client_id:8}]]).mockResolvedValueOnce([[]]);expect(await dependentClinicalScopes(3,8,2)).toEqual(['session_frequency','clinical_messages']);});
 it('applies only reviewed sharing for the current agency',async()=>{execute.mockResolvedValueOnce([[{user_id:3,client_id:8}]]).mockResolvedValueOnce([[{scopes_json:['treatment_plan','billing','approve_goals']}]]);expect(await dependentClinicalScopes(3,8,2)).toEqual(['session_frequency','clinical_messages','treatment_plan']);expect(execute.mock.calls[1][1]).toEqual([3,2]);});
 it.each([{client_id:9},{client_id:8,revoked_at:new Date()}])('denies revoked or wrong-client grants',async row=>{execute.mockResolvedValue([[row]]);expect(await dependentClinicalScopes(3,8,2)).toEqual([]);});
 it('rechecks revocation on an already signed-in session',async()=>{execute.mockResolvedValue([[{client_id:8,revoked_at:new Date()}]]);const res={status:vi.fn().mockReturnThis(),json:vi.fn()},next=vi.fn();await enforceDependentPortalScope({user:{id:3,role:'client_guardian'},originalUrl:'/api/dependent-portal/me',method:'GET'},res,next);expect(res.status).toHaveBeenCalledWith(403);expect(next).not.toHaveBeenCalled();});
 it('leaves ordinary guardians unchanged',async()=>{execute.mockResolvedValue([[]]);const next=vi.fn();await enforceDependentPortalScope({user:{id:3,role:'client_guardian'}},{},next);expect(next).toHaveBeenCalledOnce();});
 it('allows own-password maintenance without permitting changes to another user',()=>{expect(dependentRouteAllowed('POST','/api/users/change-password',8)).toBe(true);expect(dependentRouteAllowed('POST','/api/users/99/change-password',8)).toBe(false);});
 it('resolves display icons without permitting asset mutations',()=>{expect(dependentRouteAllowed('GET','/api/icons/57',8)).toBe(true);expect(dependentRouteAllowed('PUT','/api/icons/57',8)).toBe(false);expect(dependentRouteAllowed('POST','/api/icons/upload',8)).toBe(false);});
 it.each(['past-providers','reenrollment','service-access','session-history','session-history/download','intake-documents','enrollment-copies/42/download','services/3/return-request'])('retains own ended-service access without opening another client: %s',suffix=>{
  expect(dependentRouteAllowed('GET',`/api/guardian-portal/clients/8/${suffix}`,8)).toBe(true);
  expect(dependentRouteAllowed('GET',`/api/guardian-portal/clients/9/${suffix}`,8)).toBe(false);
 });
 it('allows a consideration request but never appointment booking under personal infrastructure',()=>{
  expect(dependentRouteAllowed('POST','/api/guardian-portal/clients/8/services/3/return-request',8)).toBe(true);
  expect(dependentRouteAllowed('POST','/api/guardian-portal/clients/9/services/3/return-request',8)).toBe(false);
  expect(dependentRouteAllowed('POST','/api/guardian-portal/clients/8/appointments',8)).toBe(false);
 });
 it('limits logistical support requests to the personal client and respects invitation revocation first',async()=>{
  for(const [clientId,revoked,allowed] of [[8,false,true],[9,false,false],[8,true,false]]){
   execute.mockResolvedValue([[{client_id:8,revoked_at:revoked?new Date():null}]]);const res={status:vi.fn().mockReturnThis(),json:vi.fn()},next=vi.fn();
   await enforceDependentPortalScope({user:{id:3,role:'client_guardian'},method:'POST',originalUrl:'/api/guardian-portal/support-tickets',body:{clientId}},res,next);
   expect(next.mock.calls.length).toBe(allowed?1:0);if(!allowed)expect(res.status).toHaveBeenCalledWith(403);
  }
 });
});

it.each([['GET','notification-setup'],['GET','reminder-preferences'],['PUT','reminder-preferences'],['POST','notification-setup/sms-consent'],['POST','notification-setup/sms-category']])('allows %s only for the own-client preference endpoint %s',(method,suffix)=>{expect(dependentRouteAllowed(method,`/api/guardian-portal/clients/8/${suffix}`,8)).toBe(true);expect(dependentRouteAllowed(method,`/api/guardian-portal/clients/9/${suffix}`,8)).toBe(false);});
it.each([{method:'GET',url:'/api/guardian-portal/help-context',query:{clientId:9}},{method:'POST',url:'/api/guardian-portal/clients/8/notification-setup/sms-consent',body:{clientIds:[8,9]}}])('rejects another client in contact/setup payloads',async value=>{execute.mockResolvedValue([[{client_id:8}]]);const res={status:vi.fn().mockReturnThis(),json:vi.fn()},next=vi.fn();await enforceDependentPortalScope({user:{id:3,role:'client_guardian'},originalUrl:value.url,...value},res,next);expect(res.status).toHaveBeenCalledWith(403);expect(next).not.toHaveBeenCalled();});
it('allows own-client contact context before the first portal login',async()=>{execute.mockResolvedValue([[{client_id:8}]]);const next=vi.fn();await enforceDependentPortalScope({user:{id:3,role:'client_guardian'},originalUrl:'/api/guardian-portal/help-context',method:'GET',query:{clientId:8,agencyId:2}},{},next);expect(next).toHaveBeenCalledOnce();});
