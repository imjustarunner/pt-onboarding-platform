import { reactive, nextTick } from 'vue';
import { mount, flushPromises } from '@vue/test-utils';
import { expect, it, vi } from 'vitest';
import Review from '../OfficeReviewView.vue';
import api from '../../services/api';
const route = reactive({ query: {officeId:'450',roomId:'21'}, params:{organizationSlug:'synthetic'} });
vi.mock('vue-router', () => ({useRoute:()=>route}));
vi.mock('../../services/api', () => ({default:{get:vi.fn()}}));

it('offers retry after a stalled review and reloads bookings for a changed building', async () => {
  api.get.mockImplementationOnce(() => new Promise(()=>{}))
    .mockResolvedValueOnce({data:{assignments:[]}})
    .mockResolvedValueOnce({data:{assignments:[{standingAssignmentId:99, officeName:'Cedar Grove DEMO',roomNumber:'101',weekday:1,hour:9}]}});
  vi.useFakeTimers();
  const wrapper = mount(Review, {global:{stubs:{RouterLink:true}}});
  try {
    await nextTick();
    expect(wrapper.text()).toContain('Loading…');
    expect(api.get.mock.calls[0][1].params).toEqual({officeId:'450',roomId:'21'});
    await vi.advanceTimersByTimeAsync(15001);
    vi.useRealTimers();
    expect(wrapper.get('[role="alert"]').exists()).toBe(true);
    await wrapper.get('button').trigger('click');
    await flushPromises();
    expect(wrapper.text()).toContain('No bookings to review');
    route.query.officeId='451';
    delete route.query.roomId;
    await nextTick(); await flushPromises();
    expect(wrapper.text()).toContain('Cedar Grove DEMO');
    expect(api.get.mock.calls.at(-1)[1].params.officeId).toBe('451');
  } finally { vi.useRealTimers(); wrapper.unmount(); }
});
