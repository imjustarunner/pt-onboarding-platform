import { expect, it, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import FamilyContactReferrals from '../FamilyContactReferrals.vue';
import api from '../../../services/api';
vi.mock('../../../services/api',()=>({default:{get:vi.fn(),post:vi.fn()}}));

it('keeps the approved terms in the portal and allows the invited account to revoke them',async()=>{
  const item={id:'referral-1',status:'pending',sourceName:'Source Care',destinationName:'Receiving Care',
    service:'Tutoring',clientName:'Synthetic Client',reason:'Reading support',terms:'Permission to contact about tutoring.',reviewHash:'hash'};
  api.get.mockResolvedValueOnce({data:{items:[item]}})
    .mockResolvedValueOnce({data:{items:[{...item,status:'accepted',acceptedAt:'2026-12-04T18:00:00Z',packetPath:'/intake/referral-enroll-test'}]}})
    .mockResolvedValueOnce({data:{items:[{...item,status:'revoked',revokedAt:'2026-12-05T00:00:00Z'}]}});
  api.post.mockResolvedValue({data:{ok:true}});
  const wrapper=mount(FamilyContactReferrals,{global:{stubs:{RouterLink:{props:['to'],template:'<a :href="to"><slot/></a>'}}}});
  await flushPromises();
  const button=label=>wrapper.findAll('button').find(el=>el.text()===label);
  expect(button('Accept referral').element.disabled).toBe(true);
  await wrapper.get('input[type="checkbox"]').setValue(true);
  await button('Accept referral').trigger('click');
  await flushPromises();
  expect(api.post).toHaveBeenCalledWith('/contact-referrals/mine/referral-1/decision',{
    decision:'accept',reviewHash:'hash',authorityConfirmed:true
  },expect.anything());
  expect(wrapper.get('a').attributes('href')).toBe('/intake/referral-enroll-test');
  await button('Revoke referral permission').trigger('click');
  await flushPromises();
  expect(wrapper.text()).toContain('Permission revoked');
  expect(wrapper.text()).toContain(item.terms);
  expect(wrapper.find('a').exists()).toBe(false);
  wrapper.unmount();
});
