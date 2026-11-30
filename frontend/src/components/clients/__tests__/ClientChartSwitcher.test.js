import { expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
vi.mock('../../../utils/uploadsUrl',()=>({toUploadsUrl:value=>value}));
import Switcher from '../ClientChartSwitcher.vue';
it('shows one person with stable branded choices and switches only the selected chart',async()=>{
 const charts=[{id:1,agencyId:2,agencyName:'ITSCO',agencySlug:'itsco'},{id:2,agencyId:6,agencyName:'Next Level Up',agencySlug:'nlu'}];
 const wrapper=mount(Switcher,{props:{charts,currentId:1}});
 expect(wrapper.text()).toContain('One client');expect(wrapper.findAll('button')).toHaveLength(2);
 expect(wrapper.findAll('button')[0].attributes('aria-pressed')).toBe('true');
 await wrapper.findAll('button')[1].trigger('click');expect(wrapper.emitted('select')).toEqual([[charts[1]]]);
 await wrapper.setProps({currentId:2});expect(wrapper.findAll('button')[1].attributes('aria-pressed')).toBe('true');
 expect(wrapper.findAll('img').length).toBeGreaterThan(0);wrapper.unmount();
});
