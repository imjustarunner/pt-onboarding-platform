import {flushPromises, shallowMount} from '@vue/test-utils';
import {expect,it,vi} from 'vitest';
import UserPayrollTab from '../UserPayrollTab.vue';
import api from '../../../services/api';
import {formatDateRange} from '../../../utils/payStubBreakdown';
vi.mock('../../../services/api',()=>({default:{get:vi.fn()}}));
vi.mock('../../../store/auth',()=>({useAuthStore:()=>({user:{role:'support'}})}));
it('opens each payroll breakdown directly below its own period and preserves calendar dates',async()=>{
  const rows=[
    {id:21,label:'2026-11-07 to 2026-11-20',period_start:'2026-11-07T00:00:00.000Z',period_end:'2026-11-20T00:00:00.000Z',status:'posted',total_amount:90,breakdown:{'90834':{amount:90}}},
    {id:20,label:'Supplemental payroll',period_start:'2026-10-24',period_end:'2026-11-06',status:'posted',total_amount:40,breakdown:{}}
  ];
  api.get.mockImplementation(async url=>({data:url.endsWith('/periods')?rows:[]}));
  const w=shallowMount(UserPayrollTab,{props:{userId:7,userAgencies:[{id:2,name:'Synthetic'}]}});
  await flushPromises();
  const buttons=w.findAll('.period-toggle');
  expect(buttons).toHaveLength(2);
  expect(buttons[0].text()).toContain('Nov 7, 2026 → Nov 20, 2026');
  expect(w.text()).not.toContain('00:00');
  expect(w.text()).toContain('Supplemental payroll');
  await buttons[0].trigger('click');
  const first=buttons[0].element.closest('tr');
  expect(first.nextElementSibling.id).toBe(buttons[0].attributes('aria-controls'));
  expect(first.nextElementSibling.textContent).toContain('90834');
  await buttons[1].trigger('click');
  expect(w.findAll('.pay-period-detail')).toHaveLength(1);
  expect(buttons[1].element.closest('tr').nextElementSibling.textContent).toContain('Supplemental payroll');
  await buttons[1].trigger('click');
  expect(w.find('.pay-period-detail').exists()).toBe(false);
  expect(formatDateRange(null,'bad')).toBe('? → ?');
  w.unmount();
});
