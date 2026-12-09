import {mount, flushPromises} from '@vue/test-utils';
import {expect, it, vi} from 'vitest';
vi.mock('../../../services/api', () => ({default: {get: vi.fn(), post: vi.fn()}}));
import api from '../../../services/api';
import Drawer from '../IdentityReviewDrawer.vue';

it('uses the same reviewed chart merge for client duplicate drawers and forwards results and chart navigation', async () => {
  api.get.mockResolvedValue({data: {groups: []}});
  const w = mount(Drawer, {props: {persona: 'clients', mode: 'duplicates', agencyId: 2}, global: {
    stubs: {ClientNameDuplicatesPanel: {name: 'ClientNameDuplicatesPanel', props: ['directoryAgency'], template: '<div><button @click="$emit(\'merged\')">Complete reviewed merge</button><button @click="$emit(\'open-client\', {id: 12})">Open chart</button></div>'}}
  }});
  try {
    await flushPromises();
    expect(api.get).not.toHaveBeenCalled();
    expect(w.findComponent({name: 'ClientNameDuplicatesPanel'}).props('directoryAgency')).toBe('2');
    await w.findAll('button').find(b => b.text() === 'Complete reviewed merge').trigger('click');
    await w.findAll('button').find(b => b.text() === 'Open chart').trigger('click');
    expect(w.emitted('changed')).toHaveLength(1);
    expect(w.emitted('open-client')).toEqual([[{id: 12}]]);
    expect(w.text()).not.toContain('Smart merge');
  } finally { w.unmount(); }
});
