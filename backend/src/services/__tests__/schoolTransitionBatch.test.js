import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../../config/database.js', () => ({ default: { execute: vi.fn() }, onTableWrite: vi.fn() }));
vi.mock('../schoolAppointmentTransition.service.js', () => ({ schoolTransitionAccess: vi.fn(),readSchoolTransition:vi.fn(),saveSchoolTransition:vi.fn(),schoolTransitionDate: value=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(value||''))throw Error('invalid date');return value;} }));
vi.mock('../clientSessionBookingRollout.service.js', () => ({clientSessionBookingAccess:vi.fn()}));
import User from '../../models/User.model.js';
import database from '../../config/database.js';
import { createSchoolTransitionBatch } from '../schoolTransitionBatch.service.js';
const actor={id:9,role:'admin'},input={agencyId:2,providerIds:[10,11],effectiveDate:'2026-11-30'};
let deps,service;
beforeEach(()=>{
 deps={targets:vi.fn(async()=>({providers:[{id:10,first_name:'QA',last_name:'Provider'},{id:11,first_name:'QA',last_name:'Tutor'}],schools:[{provider_user_id:10,school_organization_id:451,name:'QA School'}]})),access:vi.fn(async()=>({agencyId:2,schoolId:451,providerId:10,timeZone:'America/Denver'})),read:vi.fn(async()=>null),save:vi.fn(async()=>({effectiveDate:'2026-11-30',revision:1})),booking:vi.fn(async()=>({enabled:true}))};
 service=createSchoolTransitionBatch(deps);
});
describe('reviewed school cutover batch',()=>{
 it('reviews only the selected providers and skips those without schools, then applies with actual signed-in attribution',async()=>{
  const preview=await service.preview({actor,input});expect(preview).toMatchObject({ready:1,blocked:0});
  expect(preview.rows[1]).toMatchObject({providerId:11,status:'no_school'});expect(deps.save).not.toHaveBeenCalled();
  const result=await service.apply({actor,input:{...input,fingerprint:preview.fingerprint,reviewed:true}});
  expect(result).toMatchObject({saved:1,blocked:0});expect(deps.save).toHaveBeenCalledExactlyOnceWith({context:expect.objectContaining({schoolId:451,providerId:10}),actorUserId:9,input:{effectiveDate:'2026-11-30',revision:0,reviewed:true}});
 });
 it('preserves earlier active dates and blocks another practice',async()=>{
  deps.read.mockResolvedValue({effectiveDate:'2026-11-23',revision:2});
  const ready=await service.preview({actor,input});expect(ready.rows[0].status).toBe('already_active');
  await service.apply({actor,input:{...input,fingerprint:ready.fingerprint,reviewed:true}});expect(deps.save).not.toHaveBeenCalled();
  deps.access.mockResolvedValue({agencyId:6});expect((await service.preview({actor,input})).rows[0].status).toBe('blocked');
 });
 it('rejects changed provider or school evidence and missing review before writing',async()=>{
  const plan=await service.preview({actor,input});
  await expect(service.apply({actor,input:{...input,fingerprint:plan.fingerprint}})).rejects.toMatchObject({status:400});
  deps.read.mockResolvedValue({effectiveDate:'2026-12-07',revision:4});
  await expect(service.apply({actor,input:{...input,fingerprint:plan.fingerprint,reviewed:true}})).rejects.toMatchObject({status:409});expect(deps.save).not.toHaveBeenCalled();
 });
 it('reports a failed school individually without marking it saved or changing other dates',async()=>{
  const plan=await service.preview({actor,input});deps.save.mockRejectedValue(Object.assign(Error('Source revision changed'),{status:409}));
  const result=await service.apply({actor,input:{...input,fingerprint:plan.fingerprint,reviewed:true}});expect(result).toMatchObject({saved:0,blocked:1});expect(result.rows[0].message).toContain('revision changed');
 });
 it('requires a bounded provider list and delegates authorization before reading schools',async()=>{
  await expect(service.preview({actor,input:{...input,providerIds:[]}})).rejects.toMatchObject({status:400});
  await expect(service.preview({actor,input:{...input,providerIds:'all'}})).rejects.toMatchObject({status:400});
  deps.targets.mockRejectedValue(Object.assign(Error('Wrong practice'),{status:403}));await expect(service.preview({actor,input})).rejects.toMatchObject({status:403});expect(deps.access).not.toHaveBeenCalled();
 });
 it('denies a school staff account or unrelated administrator before any target reads or date writes',async()=>{
  database.execute.mockClear();const runtime=createSchoolTransitionBatch({access:deps.access,read:deps.read,save:deps.save,booking:deps.booking});
  await expect(runtime.preview({actor:{id:12,role:'school_staff'},input})).rejects.toMatchObject({status:403});
  const agencies=vi.spyOn(User,'getAgencies').mockResolvedValue([{id:6}]);
  await expect(runtime.preview({actor,input})).rejects.toMatchObject({status:403});
  expect(database.execute).not.toHaveBeenCalled();expect(deps.save).not.toHaveBeenCalled();agencies.mockRestore();
 });

});
