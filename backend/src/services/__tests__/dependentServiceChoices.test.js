import {expect,it,vi} from 'vitest';
vi.mock('../../config/database.js',()=>({default:{execute:vi.fn()},onTableWrite:()=>()=>{}}));
import {personalServiceChoices} from '../dependentPortal.service.js';
it('selects the assigned provider within a program instead of the unassigned duplicate that shows no sessions',()=>{
 const services=[{id:1,service_kind:'counseling',organization_id:2,is_active:1,provider_user_id:null},{id:2,service_kind:'counseling',organization_id:2,is_active:1,provider_user_id:9}];
 expect(personalServiceChoices(services).map(row=>row.id)).toEqual([2]);expect(services).toHaveLength(2);
});
it('retains distinct programs and multiple actual providers rather than merging their appointments',()=>{
 const services=[{id:1,service_kind:'tutoring',organization_id:3,is_active:1,provider_user_id:null},{id:2,service_kind:'counseling',organization_id:2,is_active:1,provider_user_id:9},{id:3,service_kind:'counseling',organization_id:2,is_active:1,provider_user_id:10},{id:4,service_kind:'counseling',organization_id:4,is_active:1,provider_user_id:null}];
 expect(personalServiceChoices(services).map(row=>row.id)).toEqual([2,3,1,4]);
});
it('keeps a legitimate unassigned service until a provider has been assigned',()=>expect(personalServiceChoices([{id:1,service_kind:'counseling',is_active:1}])).toEqual([{id:1,service_kind:'counseling',is_active:1}]));
