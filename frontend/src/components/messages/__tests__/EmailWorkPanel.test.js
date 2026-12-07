import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import Panel from '../EmailWorkPanel.vue';
import api from '../../../services/api';
vi.mock('../../../services/api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));
let wrapper;
const snapshot = (overrides = {}) => ({ work: { conversationId: 10, ownerUserId: null, status: 'needs_reply',
  allowedStatuses:['needs_reply','waiting_on_them','follow_up','resolved'],
  activityId: '40', revision: 'revision40', canClaim: true, canAssign: true, canResolve: true, canReview: true,
  review: { reviewedAt: null, isCurrent: false }, ...overrides }, assignees: [{id:5,name:'Fixture Reviewer'}] });
const render = props => mount(Panel, { props: { conversation: {id:10,agency_id:2,channel:'email'},activityId:'40',viewerId:5,...props } });
const button = label => wrapper.findAll('button').find(b=>b.text()===label);
beforeEach(() => { vi.resetAllMocks(); api.get.mockResolvedValue({data:snapshot()}); api.post.mockResolvedValue({data:snapshot()}); });
afterEach(() => wrapper?.unmount());
describe('one email work panel', () => {
  it('loads metadata without writing a read, claim, response status, or review', async () => {
    wrapper=render(); await flushPromises(); expect(api.get).toHaveBeenCalledTimes(1); expect(api.post).not.toHaveBeenCalled();
    expect(wrapper.text()).toContain('Not reviewed by you'); expect(wrapper.text()).toContain('Unassigned');
  });
  it('claims the existing email identity with optimistic concurrency', async () => {
    wrapper=render(); await flushPromises(); await button('Assign to me').trigger('click'); await flushPromises();
    expect(api.post).toHaveBeenCalledWith('/communications/conversations/10/work', {action:'claim',expectedRevision:'revision40'},expect.any(Object));
    expect(api.post.mock.calls.some(([url])=>url.includes('create-ticket'))).toBe(false);
  });
  it('reviews only the displayed activity without changing work or personal read state', async () => {
    api.post.mockResolvedValue({data:snapshot({review:{reviewedAt:'2026-12-06',isCurrent:true}})});
    wrapper=render(); await flushPromises(); await button('Mark reviewed by me').trigger('click'); await flushPromises();
    expect(api.post).toHaveBeenCalledWith('/communications/conversations/10/work/review', {expectedRevision:'revision40',expectedActivityId:'40'},expect.any(Object));
    expect(wrapper.text()).toContain('Reviewed by you'); expect(wrapper.text()).toContain('Needs response');
  });
  it('cannot review or resolve a newer activity snapshot than the body displayed', async () => {
    api.get.mockResolvedValue({data:snapshot({activityId:'41',revision:'revision41'})});
    wrapper=render(); await flushPromises();
    expect(button('Mark reviewed by me').attributes('disabled')).toBeDefined();
    expect(wrapper.get('[aria-label="Email response status"]').attributes('disabled')).toBeDefined();
    await button('Mark reviewed by me').trigger('click'); expect(api.post).not.toHaveBeenCalled();
  });
  it('submits response status separately from reading and assignment', async () => {
    wrapper=render(); await flushPromises(); await wrapper.get('[aria-label="Email response status"]').setValue('resolved'); await flushPromises();
    expect(api.post).toHaveBeenCalledWith('/communications/conversations/10/work', {action:'status',status:'resolved',expectedRevision:'revision40',expectedActivityId:'40'},expect.any(Object));
  });
  it('requires explicit refresh after a race and does not retry a work mutation', async () => {
    api.post.mockRejectedValue({response:{status:409}}); wrapper=render(); await flushPromises();
    await button('Mark reviewed by me').trigger('click'); await flushPromises();
    expect(wrapper.get('[role="alert"]').text()).toContain('This email changed'); expect(api.post).toHaveBeenCalledTimes(1);
    expect(wrapper.text()).toContain('Not reviewed by you');
  });
  it('discards a late work snapshot after switching conversation or account', async () => {
    let finish; api.get.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
    wrapper=render(); await wrapper.setProps({conversation:{id:11,agency_id:3,channel:'email'},viewerId:6}); await flushPromises();
    finish({data:snapshot({ownerName:'Old account name',ownerUserId:9})}); await flushPromises();
    expect(wrapper.text()).not.toContain('Old account name');
  });
  it('never displays review or work mutation controls without their server permissions', async () => {
    api.get.mockResolvedValue({data:snapshot({canReview:false,canClaim:false,canAssign:false,canResolve:false})});
    wrapper=render(); await flushPromises(); expect(button('Mark reviewed by me')).toBeUndefined(); expect(wrapper.find('select').exists()).toBe(false);
  });
  it('only offers canonical statuses supported by the existing ticket desk', async () => {
    api.get.mockResolvedValue({data:snapshot({ticketId:20,allowedStatuses:['needs_reply','waiting_on_them','resolved']})});
    wrapper=render(); await flushPromises();
    expect(wrapper.get('[aria-label="Email response status"]').findAll('option').map(item=>item.attributes('value')))
      .toEqual(['needs_reply','waiting_on_them','resolved']);
  });
  it('keeps the native follow-up state when allowed by the source work model', async () => {
    api.get.mockResolvedValue({data:snapshot({allowedStatuses:['needs_reply','waiting_on_them','follow_up','resolved']})});
    wrapper=render(); await flushPromises();
    expect(wrapper.get('[aria-label="Email response status"]').find('option[value="follow_up"]').exists()).toBe(true);
  });
  it('updates assignment on the existing record and reflects the confirmed owner', async () => {
    api.post.mockResolvedValue({data:snapshot({ownerUserId:5,canClaim:false})});
    wrapper=render(); await flushPromises(); await wrapper.get('[aria-label="Email assignment"]').setValue('5');
    await button('Save assignment').trigger('click'); await flushPromises();
    expect(api.post).toHaveBeenCalledWith('/communications/conversations/10/work',
      {action:'assign',ownerUserId:5,expectedRevision:'revision40'},expect.any(Object));
    expect(wrapper.text()).toContain('Assigned to you'); expect(button('Assign to me')).toBeUndefined();
  });
  it('a completed work request from the old viewer cannot mutate or notify the new viewer', async () => {
    let finish; api.post.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
    wrapper=render(); await flushPromises(); await button('Assign to me').trigger('click');
    await wrapper.setProps({viewerId:6}); await flushPromises();
    finish({data:snapshot({ownerUserId:8,ownerName:'Previous viewer owner'})}); await flushPromises();
    expect(wrapper.text()).not.toContain('Previous viewer owner'); expect(wrapper.emitted('updated')).toBeUndefined();
    expect(button('Assign to me').attributes('disabled')).toBeUndefined();
  });
  it('changing the displayed body invalidates an earlier pending metadata response', async () => {
    let finish; api.get.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
    wrapper=render(); api.get.mockResolvedValueOnce({data:snapshot({activityId:'41',revision:'revision41'})});
    await wrapper.setProps({activityId:'41'}); await flushPromises();
    finish({data:snapshot({ownerUserId:8,ownerName:'Older body owner'})}); await flushPromises();
    expect(wrapper.text()).not.toContain('Older body owner');
    await button('Mark reviewed by me').trigger('click'); await flushPromises();
    expect(api.post).toHaveBeenCalledWith('/communications/conversations/10/work/review',
      {expectedRevision:'revision41',expectedActivityId:'41'},expect.any(Object));
  });
  it('clears permissions when the current resource refresh is denied', async () => {
    wrapper=render(); await flushPromises(); api.get.mockRejectedValueOnce({response:{status:403}});
    await wrapper.setProps({activityId:'41'}); await flushPromises();
    expect(wrapper.find('select').exists()).toBe(false); expect(button('Mark reviewed by me')).toBeUndefined();
    expect(wrapper.get('[role="alert"]').text()).toContain('unavailable');
  });
});
