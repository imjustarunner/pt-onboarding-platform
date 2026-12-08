import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import DiagnosisReview from '../DiagnosisReview.vue';
import api from '../../../services/api';

vi.mock('../../../services/api', () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));
vi.mock('../../../store/agency', () => ({ useAgencyStore: () => ({}) }));
vi.mock('vue-router', () => ({ onBeforeRouteLeave: vi.fn() }));

const row = (text) => ({
  id: 'entry-1',
  code: 'R69',
  description: 'Fixture',
  justification: text,
  copiedFrom: null,
  confirmed: false,
});
const make = (clientId) => ({
  key: '1:' + clientId + ':intake_confirmed:1',
  clientId,
  sourceId: 1,
  kind: 'intake_confirmed',
  type: 'Historical intake',
  status: 'open',
  revision: 0,
  sourceHash: 'original',
  draftVersion: 1,
  entries: [row('Initial')],
  canonical: [row('Initial')],
  sources: [row('Initial')],
  draft: {
    before: [row('Initial')],
    sources: [row('Initial')],
    after: [row('Initial')],
    revision: 0,
    sourceHash: 'original',
  },
  capabilities: { saveDraft: true, flagFollowup: true },
});
let wrapper, first, second, rejectNextRestart, loseNextReply;
const copy = (v) => JSON.parse(JSON.stringify(v));
const changed = () => Object.assign(new Error('Version conflict'), { response: { status: 409 } });
const button = (label) => wrapper.findAll('button').find((b) => b.text() === label);
async function press(label) {
  await button(label).trigger('click');
  await flushPromises();
}
async function setup() {
  wrapper = mount(DiagnosisReview, { props: { agencyId: 1 } });
  await flushPromises();
}
async function edit(text) {
  await wrapper.get('.detailtable textarea').setValue(text);
}
async function autoSave() {
  await vi.advanceTimersByTimeAsync(400);
  await flushPromises();
}
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  first = make(101);
  second = make(102);
  rejectNextRestart = false;
  loseNextReply = false;
  api.put.mockResolvedValue({ data: {} });
  api.get.mockImplementation(async (url) => ({
    data: copy(
      url.endsWith('/diagnosis-review')
        ? { items: [first, second], chartCount: 2 }
        : url.includes(encodeURIComponent(first.key))
          ? first
          : second,
    ),
  }));
  api.post.mockImplementation(async (url, input) => {
    const rec = url.includes(encodeURIComponent(first.key)) ? first : second;
    if (input.action === 'restart' && rejectNextRestart) {
      rejectNextRestart = false;
      rec.draftVersion++;
      rec.draft.after = [row('Newer elsewhere')];
    }
    if (
      input.draftVersion !== rec.draftVersion ||
      input.sourceHash !== rec.sourceHash ||
      input.revision !== rec.revision
    )
      throw changed();
    if (input.action === 'draft' || input.action === 'restart') {
      rec.draftVersion++;
      rec.draft = {
        before: rec.entries,
        sources: rec.sources,
        after: copy(input.action === 'restart' ? rec.entries : input.entries),
        sourceHash: rec.sourceHash,
        revision: rec.revision,
      };
      if (loseNextReply) {
        loseNextReply = false;
        throw new Error('Response interrupted');
      }
    }
    return { data: { draftVersion: rec.draftVersion } };
  });
});
afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});
it('restarts from the version actually compared, even when only another tab saved a draft', async () => {
  await setup();
  first.draftVersion++;
  first.draft.after = [row('Saved in another tab')];
  await edit('Only in this tab');
  await autoSave();
  expect(wrapper.get('.detailtable textarea').element.value).toBe('Only in this tab');
  await press('Start again from the committed list');
  expect(wrapper.find('.sheet .notice[role=alert]').exists()).toBe(false);
  expect(first.draft.after[0].justification).toBe('Initial');
  expect(wrapper.get('.detailtable textarea').element.value).toBe('Initial');
});
it('shows the intervening saved draft before accepting another restart', async () => {
  await setup();
  first.draftVersion++;
  first.draft.after = [row('First outside change')];
  await edit('Local');
  await autoSave();
  rejectNextRestart = true;
  await press('Start again from the committed list');
  expect(wrapper.get('.sheet .notice[role=alert]').text()).toContain('Newer elsewhere');
  expect(first.draft.after[0].justification).toBe('Newer elsewhere');
  expect(wrapper.get('.detailtable textarea').element.value).toBe('Local');
  await press('Start again from the committed list');
  expect(wrapper.find('.sheet .notice[role=alert]').exists()).toBe(false);
});
it('can skip with unsaved local edits, return, and explicitly keep them when the committed list is unchanged', async () => {
  await setup();
  first.draftVersion++;
  first.draft.after = [row('Other draft')];
  await edit('My wording');
  await press('Skip');
  expect(wrapper.get('.sheet h2').text()).toContain('102');
  await wrapper.get('.queuebutton').trigger('click');
  await flushPromises();
  expect(wrapper.get('.detailtable textarea').element.value).toBe('My wording');
  expect(first.draft.after[0].justification).toBe('Other draft');
  expect(wrapper.text()).toContain('Other draft');
  await press('Keep this tab’s edits as my draft');
  expect(first.draft.after[0].justification).toBe('My wording');
  expect(first.revision).toBe(0);
  expect(wrapper.find('.sheet .notice[role=alert]').exists()).toBe(false);
});
it('requires a fresh review after a clinical revision and never reapplies old wording automatically', async () => {
  await setup();
  first.revision++;
  first.sourceHash = 'updated';
  first.entries = [row('Changed source')];
  await edit('Local');
  await autoSave();
  expect(wrapper.get('.sheet .notice[role=alert]').text()).toContain('Changed source');
  expect(button('Keep this tab’s edits as my draft')).toBeUndefined();
  expect(button('Save & Next').element.disabled).toBe(true);
  await press('Start again from the committed list');
  expect(wrapper.get('.detailtable textarea').element.value).toBe('Changed source');
});
it('recognizes an already-persisted identical draft after its response was lost', async () => {
  await setup();
  loseNextReply = true;
  await edit('Persisted wording');
  await autoSave();
  expect(first.draft.after[0].justification).toBe('Persisted wording');
  await press('Skip');
  expect(wrapper.get('.sheet h2').text()).toContain('102');
  await wrapper.get('.queuebutton').trigger('click');
  await flushPromises();
  expect(wrapper.find('.sheet .notice[role=alert]').exists()).toBe(false);
  expect(wrapper.get('.detailtable textarea').element.value).toBe('Persisted wording');
});

it('loads the saved draft only after confirming the replacement and performs no write', async () => {
  await setup();
  first.draftVersion++;
  first.draft.after = [row('Saved elsewhere')];
  await edit('Local wording');
  await autoSave();
  const writes = api.post.mock.calls.length;
  window.confirm.mockReturnValueOnce(false);
  await press('Load my saved draft');
  expect(wrapper.get('.detailtable textarea').element.value).toBe('Local wording');
  await press('Load my saved draft');
  expect(wrapper.get('.detailtable textarea').element.value).toBe('Saved elsewhere');
  expect(wrapper.find('.sheet .notice[role=alert]').exists()).toBe(false);
  expect(api.post).toHaveBeenCalledTimes(writes);
});
it('compares the new committed list when save is rejected after a successful autosave', async () => {
  await setup();
  await edit('Edited before the commit');
  await autoSave();
  first.revision++;
  first.sourceHash = 'changed';
  first.entries = [row('Updated by another reviewer')];
  await press('Save & Next');
  await press('Save for follow-up');
  expect(wrapper.get('.sheet .notice[role=alert]').text()).toContain('Updated by another reviewer');
  expect(wrapper.get('.detailtable textarea').element.value).toBe('Edited before the commit');
  expect(button('Keep this tab’s edits as my draft')).toBeUndefined();
});
