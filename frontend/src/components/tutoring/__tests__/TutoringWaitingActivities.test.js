import {mount,flushPromises} from '@vue/test-utils';
import {it,expect,vi} from 'vitest';
import Waiting from '../TutoringWaitingActivities.vue';

it('lets the student draw in six colors and only requests music after opting in', async () => {
 const request = vi.fn().mockResolvedValue({tracks:[]});
 const wrapper = mount(Waiting,{props:{request}});
 expect(wrapper.text()).toContain('separate from your lesson and attendance');
 expect(wrapper.get('svg').attributes('preserveAspectRatio')).toBe('none');
 expect(wrapper.findAll('.swatch')).toHaveLength(6);
 await wrapper.get('[aria-label="Blue ink"]').trigger('click');
 expect(wrapper.get('[aria-label="Blue ink"]').attributes('aria-pressed')).toBe('true');
 expect(request).not.toHaveBeenCalled();
 await wrapper.get('header button').trigger('click');
 await flushPromises();
 expect(request).toHaveBeenCalledWith('/focus-music/catalog');
 expect(wrapper.text()).toContain('music library is empty');
 wrapper.unmount();
});
