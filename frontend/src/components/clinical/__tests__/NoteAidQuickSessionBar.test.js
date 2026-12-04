import {it,expect} from 'vitest';
import {shallowMount} from '@vue/test-utils';
import Bar from '../NoteAidQuickSessionBar.vue';
it('uses AM/PM in the initial read-only encounter summary',()=>{
 const w=shallowMount(Bar,{props:{editable:false,startTime:'16:00',endTime:'17:00'}});
 expect(w.text()).toContain('4:00 PM');expect(w.text()).toContain('5:00 PM');expect(w.text()).not.toContain('16:00');w.unmount();
});

it('searches the full eligible catalog and displays codes separately from their descriptions', async () => {
  const wrapper = shallowMount(Bar, { props: {
    serviceCode: '90834',
    serviceCodeChoices: ['90834'],
    allServiceCodeChoices: ['90834', '90846', 'H2011'],
    describeServiceCode: code => ({ '90846': 'Family psychotherapy without client', H2011: 'Crisis intervention' })[code] || ''
  } });
  await wrapper.get('input[type=search]').setValue('90846 family');
  const searchResults = wrapper.findAll('.na-service-options li button');
  expect(searchResults).toHaveLength(1);
  expect(searchResults[0].get('strong').text()).toBe('90846');
  expect(searchResults[0].get('span').text()).toContain('Family psychotherapy');
  await searchResults[0].trigger('click');
  expect(wrapper.emitted('update:serviceCode')).toEqual([['90846']]);
  wrapper.unmount();
});
