import { afterEach, expect, it, vi } from 'vitest';
import { flushPromises, shallowMount } from '@vue/test-utils';
const mocks=vi.hoisted(()=>({get:vi.fn(async()=>({data:{}})),put:vi.fn(async()=>({data:{}}))}));
vi.mock('../../../services/api',()=>({default:mocks}));
vi.mock('../../../store/auth',()=>({useAuthStore:()=>({user:{id:1,role:'super_admin'}})}));
vi.mock('vue-router',()=>({useRoute:()=>({query:{}}),useRouter:()=>({push:vi.fn()})}));
import UserOverviewTab from '../UserOverviewTab.vue';
let wrapper;
afterEach(()=>wrapper?.unmount());
it('saves the changed platform-support toggle without resubmitting company payroll or billing grants',async()=>{
 wrapper=shallowMount(UserOverviewTab,{props:{
  userId:5,user:{id:5,role:'provider'},canEditUser:true,
  preloadedOverview:{accountInfo:{firstName:'Example',role:'provider',hasPlatformSupport:false,hasPayrollAccess:true,hasBillingAccess:true}}
 }});
 await flushPromises();
 const card=wrapper.findAll('.ov-card').find(card=>card.text().includes('Access & Permissions'));
 await card.get('.ov-btn-edit').trigger('click');
 const row=card.findAll('.ov-perm-row').find(row=>row.text().includes('Platform support'));
 await row.get('input').setValue(true);
 await card.get('.ov-btn-save').trigger('click');
 await flushPromises();
 expect(mocks.put).toHaveBeenCalledExactlyOnceWith('/users/5',{hasPlatformSupport:true});
});
