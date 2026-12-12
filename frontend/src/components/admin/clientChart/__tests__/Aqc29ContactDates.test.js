import {expect,it,vi} from 'vitest';
import {flushPromises,shallowMount} from '@vue/test-utils';
import ClientClinicalNotesFeed from '../ClientClinicalNotesFeed.vue';
import api from '../../../../services/api';
vi.mock('../../../../services/api',()=>({default:{get:vi.fn()}}));
vi.mock('vue-router',()=>({useRouter:()=>({})}));

it('preserves the record day in the contact group, list, and opened record',async()=>{
  const contactNotes = ['2026-12-09T00:00:00.000Z','2026-12-08'].map((record_date,i)=>({
    id:i+1, category:'contact', record_date, created_at:'2026-12-11T18:30:00Z', message:'Synthetic contact'
  }));
  api.get.mockResolvedValue({data:{contactNotes}});
  const wrapper = shallowMount(ClientClinicalNotesFeed,{props:{agencyId:450,clientId:17}});
  await flushPromises();
  const group = wrapper.get('.ccnf-row--contact-group button');
  expect(group.text()).toContain('Dec 8, 2026 – Dec 9, 2026');
  await group.trigger('click');
  const row = wrapper.get('.ccnf-row--contact button');
  expect(row.text()).toContain('Dec 9, 2026');
  await row.trigger('click');
  expect(wrapper.get('.ccnf-contact-paper dd').text()).toBe('Dec 9, 2026');
  expect(wrapper.get('.ccnf-contact-paper').text()).toContain('Dec 11, 2026');
  wrapper.unmount();
});
