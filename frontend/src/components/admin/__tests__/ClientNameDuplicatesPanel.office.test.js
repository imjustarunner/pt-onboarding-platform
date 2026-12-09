import {mount, flushPromises} from '@vue/test-utils';
import {beforeEach, expect, it, vi} from 'vitest';
vi.mock('../../../services/api', () => ({default: {get: vi.fn(), post: vi.fn()}}));
import api from '../../../services/api';
import Panel from '../ClientNameDuplicatesPanel.vue';

const charts = [
  {id: 1, agency_id: 2, full_name: 'Alex Morgan Sample', date_of_birth: '2014-04-01', status: 'ACTIVE', client_type: 'clinical', updated_at: '2026-12-01'},
  {id: 2, agency_id: 2, full_name: 'Alex Morgan Sample', date_of_birth: '2014-04-01', status: 'ARCHIVED', client_type: 'clinical', updated_at: '2026-12-08'},
  {id: 3, agency_id: 2, full_name: 'Alex M. Sample', date_of_birth: '2014-04-01', status: 'ACTIVE', client_type: 'clinical', updated_at: '2026-12-02'}
];
const button = (w, text) => w.findAll('button').find(b => b.text() === text);
async function confirm(w) {
  await w.findAll('label').find(l => l.text().includes('confirmed they are the same person')).get('input').setValue(true);
}
beforeEach(() => {
  vi.resetAllMocks();
  api.get.mockResolvedValue({data: {groups: [{key: 'office', memberCount: 3, confidence: 'high', members: charts}]}});
  api.post.mockImplementation(async path => ({data: path.endsWith('preview') ? {
    keep: charts[2], others: charts.slice(0, 2), fields: [], retentionReviewToken: 'reviewed-office-records'
  } : {ok: true, result: {keepId: 3, mergedSourceIds: [1, 2]}}}));
});

it('compares and merges three selected office charts without restoring the inactive chart', async () => {
  const w = mount(Panel, {props: {selectedRecords: charts}});
  try {
    await flushPromises();
    expect(api.get).not.toHaveBeenCalled();
    expect(api.post).toHaveBeenCalledExactlyOnceWith('/clients/merge/preview', {
      keepId: 3, sourceIds: [1, 2], fieldChoices: {}
    }, {skipGlobalLoading: true});
    expect(w.text()).not.toContain('Link these clinical charts');
    expect(button(w, 'Merge client records').attributes('disabled')).toBeDefined();
    await confirm(w);
    await button(w, 'Merge client records').trigger('click');
    await flushPromises();
    expect(api.post).toHaveBeenLastCalledWith('/clients/merge', {
      keepId: 3, sourceIds: [1, 2], fieldChoices: {}, retentionReviewToken: 'reviewed-office-records', completedOrganizationIds: [], guardianAccessResolution: null
    }, {skipGlobalLoading: true});
    expect(w.emitted('merged')).toHaveLength(1);
    expect(w.text()).toContain('merged into chart #3');
  } finally { w.unmount(); }
});

it('includes inactive office charts in the duplicate scan and comparison by default', async () => {
  const w = mount(Panel, {props: {agencyId: 2}});
  try {
    await flushPromises();
    expect(api.get).toHaveBeenCalledWith('/clients/name-duplicates', expect.objectContaining({params: expect.objectContaining({includeArchived: true})}));
    expect(w.get('input[aria-label="Compare chart 2"]').element.checked).toBe(true);
    expect(w.get('input[aria-label="Compare chart 2"]').attributes('disabled')).toBeUndefined();
    await button(w, 'Review merge').trigger('click');
    await flushPromises();
    expect(api.post).toHaveBeenCalledWith('/clients/merge/preview', expect.objectContaining({keepId: 3, sourceIds: [1, 2]}), expect.anything());
  } finally { w.unmount(); }
});

it('does not report a successful merge when the server returned a link', async () => {
  api.post.mockImplementation(async path => ({data: path.endsWith('preview') ? {
    keep: charts[2], others: charts.slice(0, 2), fields: []
  } : {ok: true, result: {linked: true}}}));
  const w = mount(Panel, {props: {selectedRecords: charts}});
  try {
    await flushPromises(); await confirm(w);
    await button(w, 'Merge client records').trigger('click'); await flushPromises();
    expect(w.emitted('merged')).toBeUndefined();
    expect(w.get('[role="alert"]').text()).toContain('The combined chart could not be verified');
    expect(button(w, 'Open combined chart')).toBeUndefined();
  } finally { w.unmount(); }
});

it('keeps previously merged source charts out of the comparison', async () => {
  api.get.mockResolvedValue({data: {groups: [{key: 'office', memberCount: 3, confidence: 'high', members: [charts[0], {...charts[1], merged_into_client_id: 1}, charts[2]]}]}});
  const w = mount(Panel, {props: {agencyId: 2}});
  try {
    await flushPromises();
    expect(w.find('input[aria-label="Compare chart 2"]').exists()).toBe(false);
    await button(w, 'Review merge').trigger('click'); await flushPromises();
    expect(api.post).toHaveBeenCalledWith('/clients/merge/preview', expect.objectContaining({sourceIds: [1]}), expect.anything());
  } finally { w.unmount(); }
});
