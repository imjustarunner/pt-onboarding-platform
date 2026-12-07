import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import ClinicalDraftHistory from '../ClinicalDraftHistory.vue';
import api from '../../../services/api';

vi.mock('../../../services/api', () => ({ default: { get: vi.fn() } }));
const text = { inputText: 'Current narrative.', sections: { Narrative: 'Current section.' } };
const entry = { id: '101', capturedAt: '2026-12-07T16:00:00Z', eventType: 'save', captureRevision: 'history-revision' };
const earlier = { inputText: 'Earlier narrative.', sections: { Narrative: 'Earlier section.' } };
function mounted() { return mount(ClinicalDraftHistory, { props: { draftId: 51, agencyId: 7, scopeKey: 'actor501-agency7-client22-draft51', currentText: text } }); }

describe('Saved draft history', () => {
  beforeEach(() => { api.get.mockReset().mockImplementation(async url => ({ data: url.endsWith('/history')
    ? { enabled: true, items: [entry], nextCursor: null, currentRevision: 'current-revision' }
    : { enabled: true, entry, text: earlier, context: { serviceCode: '90834', dateOfService: '2026-12-01' }, currentRevision: 'current-revision' } })); });

  it('loads bounded metadata only on demand and emits text with the current comparison identity', async () => {
    const wrapper = mounted();
    try {
      expect(api.get).not.toHaveBeenCalled();
      await wrapper.get('button').trigger('click'); await flushPromises();
      expect(api.get).toHaveBeenCalledWith('/clinical-notes/drafts/51/history', expect.objectContaining({ params: { agencyId: 7, limit: 20 } }));
      expect(wrapper.text()).not.toContain(earlier.inputText);
      await wrapper.get('ol button').trigger('click'); await flushPromises();
      expect(wrapper.text()).toContain(earlier.inputText);
      await wrapper.get('input').setValue(true);
      await wrapper.findAll('button').find(button => button.text() === 'Use this text').trigger('click');
      expect(wrapper.emitted('restore')).toEqual([[{ historyId: '101', text: earlier, scopeKey: 'actor501-agency7-client22-draft51', comparisonFingerprint: JSON.stringify(text) }]]);
      expect(wrapper.emitted('restore')[0][0]).not.toHaveProperty('currentRevision');
      expect(wrapper.emitted('restore')[0][0]).not.toHaveProperty('context');
    } finally { wrapper.unmount(); }
  });

  it('ignores a history detail returned after switching clients or actors', async () => {
    const wrapper = mounted(); let finish;
    try {
      await wrapper.get('button').trigger('click'); await flushPromises();
      api.get.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
      await wrapper.get('ol button').trigger('click');
      await wrapper.setProps({ scopeKey: 'different-actor-client', draftId: 72 });
      finish({ data: { enabled: true, entry, text: earlier } }); await flushPromises();
      expect(wrapper.text()).not.toContain(earlier.inputText);
      expect(wrapper.find('input').exists()).toBe(false);
      expect(wrapper.emitted('restore')).toBeUndefined();
    } finally { wrapper.unmount(); }
  });

  it('ignores a late list after closing the history disclosure', async () => {
    let finish; api.get.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const wrapper = mounted();
    try {
      await wrapper.get('button').trigger('click');
      await wrapper.get('button').trigger('click');
      finish({ data: { enabled: true, items: [entry] } }); await flushPromises();
      expect(wrapper.find('ol').exists()).toBe(false);
    } finally { wrapper.unmount(); }
  });

  it('distinguishes history disabled from a failed or malformed read', async () => {
    api.get.mockResolvedValueOnce({ data: { enabled: false, items: [] } });
    const wrapper = mounted();
    try {
      await wrapper.get('button').trigger('click'); await flushPromises();
      expect(wrapper.text()).toContain('not enabled');
      expect(wrapper.text()).not.toContain('No saved versions are available');
      await wrapper.get('button').trigger('click');
      api.get.mockResolvedValueOnce({ data: {} });
      await wrapper.get('button').trigger('click'); await flushPromises();
      expect(wrapper.get('[role="alert"]').text()).toContain('could not be verified');
    } finally { wrapper.unmount(); }
  });

  it('rejects an unrelated history id and non-text section data', async () => {
    const wrapper = mounted();
    try {
      await wrapper.get('button').trigger('click'); await flushPromises();
      api.get.mockResolvedValueOnce({ data: { entry: { ...entry, id: '999' }, text: earlier } });
      await wrapper.get('ol button').trigger('click'); await flushPromises();
      expect(wrapper.text()).not.toContain(earlier.inputText);
      expect(wrapper.get('[role="alert"]').text()).toContain('could not be verified');
      api.get.mockResolvedValueOnce({ data: { entry, text: { inputText: '', sections: { Narrative: { private: 'Bad nested data' } } } } });
      await wrapper.get('ol button').trigger('click'); await flushPromises();
      expect(wrapper.find('input').exists()).toBe(false);
    } finally { wrapper.unmount(); }
  });

  it('paginates with the returned cursor and keeps restoration blocked for unsaved edits', async () => {
    api.get.mockResolvedValueOnce({ data: { enabled: true, items: [entry], nextCursor: '100' } });
    const wrapper = mounted();
    try {
      await wrapper.get('button').trigger('click'); await flushPromises();
      api.get.mockResolvedValueOnce({ data: { enabled: true, items: [{ ...entry, id: '90' }], nextCursor: null } });
      await wrapper.findAll('button').find(button => button.text() === 'Load earlier versions').trigger('click'); await flushPromises();
      expect(api.get.mock.calls.at(-1)[1].params.cursor).toBe('100');
      expect(wrapper.findAll('ol li')).toHaveLength(2);
      await wrapper.setProps({ restoreBlockedReason: 'Save current edits first.' });
      await wrapper.get('ol button').trigger('click'); await flushPromises();
      expect(wrapper.get('input').attributes('disabled')).toBeDefined();
    } finally { wrapper.unmount(); }
  });
});
