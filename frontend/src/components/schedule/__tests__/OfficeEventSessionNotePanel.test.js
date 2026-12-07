import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { shallowMount, flushPromises } from '@vue/test-utils';
import Panel from '../OfficeEventSessionNotePanel.vue';
const mocks = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), push: vi.fn() }));
vi.mock('../../../store/auth',()=>({useAuthStore:()=>({user:{id:9,role:'provider'}})}));
vi.mock('../../../services/api', () => ({ default: mocks }));
vi.mock('vue-router', () => ({ useRouter: () => ({ push: mocks.push }), useRoute: () => ({ params: { organizationSlug: 'itsco' } }) }));
vi.mock('../../clinicalWorkspace/ClinicalWorkspaceFrame.vue', () => ({ default: { template: '<div><slot /></div>' } }));
vi.mock('../../clinical/NoteAidObjectiveRatings.vue', () => ({ default: { name: 'NoteAidObjectiveRatings', props: ['sessionRatings'], template: '<div />' } }));
const wrappers = [];
async function open(props = {}) {
  const wrapper = shallowMount(Panel, { props: { providerUserId:9, agencyId: 2, clientId: 17, clinicalSessionId: 101, officeEventId: 201, dateOfService: '2026-10-21', serviceCode: '90837', practiceCategory: 'mental_health', ...props }, global: { renderStubDefaultSlot: true } });
  wrappers.push(wrapper); await flushPromises(); return wrapper;
}
beforeEach(() => {
  vi.useFakeTimers(); vi.clearAllMocks();
  mocks.get.mockResolvedValue({ data: { drafts: [], ratings: [] } });
  mocks.post.mockImplementation(async path => path === '/clinical-notes/drafts' ? { data: { draft: { id: 55 } } } : { data: {} });
  mocks.patch.mockResolvedValue({ data: {} }); mocks.push.mockResolvedValue(undefined);
});
afterEach(async () => { wrappers.splice(0).forEach(w => w.unmount()); await flushPromises(); vi.useRealTimers(); });
describe('scheduled quick notes and Note Workspace handoff', () => {
  it('keeps another provider’s note or draft read-only without fetching the reviewer’s drafts or autosaving',async()=>{
    const w=await open({providerUserId:99});await vi.advanceTimersByTimeAsync(1000);
    expect(w.find('textarea').exists()).toBe(false);expect(w.findComponent({name:'ClinicalSessionNoteReview'}).exists()).toBe(true);
    await w.vm.savePendingDraft();w.vm.openSessionRecorder();await flushPromises();
    expect(mocks.get).not.toHaveBeenCalled();expect(mocks.post).not.toHaveBeenCalled();expect(mocks.patch).not.toHaveBeenCalled();expect(mocks.push).not.toHaveBeenCalled();
  });
  it('opens the provider’s existing generated note for review without presenting a blank authoring field',async()=>{
    const w=await open({existingNoteId:22});expect(w.find('textarea').exists()).toBe(false);expect(w.findComponent({name:'ClinicalSessionNoteReview'}).exists()).toBe(true);
  });
  it('keeps a past signed visit read-only even when its note is outside the chart list’s recent-note limit',async()=>{
    const w=await open({reviewOnly:true,existingNoteId:0});expect(w.find('textarea').exists()).toBe(false);expect(w.findComponent({name:'ClinicalSessionNoteReview'}).exists()).toBe(true);expect(mocks.get).not.toHaveBeenCalled();
  });
  it('allows early documentation and recorder preparation without confirming attendance on open',async()=>{
    const w=await open({scheduledStartMs:Date.now()+3600000});
    expect(w.find('textarea').exists()).toBe(true);expect(w.find('.oesn-save-draft').exists()).toBe(true);
    expect(mocks.post).not.toHaveBeenCalled();w.vm.openSessionRecorder();await flushPromises();
    expect(w.find('textarea').exists()).toBe(false);
    expect(w.findComponent({name:'ClinicalSessionRecordingPanel'}).exists()).toBe(true);
  });
  it('opens an intake from its exact appointment without creating an empty draft', async () => {
    const w=await open({serviceCode:'90791'});
    await w.find('.oesn-open-aid').trigger('click');await flushPromises();
    expect(mocks.post).not.toHaveBeenCalled();
    expect(mocks.push).toHaveBeenCalledWith(expect.objectContaining({query:expect.objectContaining({clinicalSessionId:'101',officeEventId:'201',launchIntent:'intake',noteType:'INTAKE',serviceCode:'90791'})}));
    expect(mocks.push.mock.calls[0][0].query).not.toHaveProperty('draftId');
  });
  it('does not create a draft or confirm attendance just by opening', async () => {
    const w = await open(); await vi.advanceTimersByTimeAsync(1000);
    expect(mocks.post).not.toHaveBeenCalled(); expect(w.text()).toContain('Opening this panel alone does not confirm attendance');
  });
  it('autosaves authored source text with exact session context and opens that draft in the tenant workspace', async () => {
    const w = await open(); await w.find('textarea').setValue('Client practiced coping skills and described progress.'); await vi.advanceTimersByTimeAsync(700);
    expect(mocks.post).toHaveBeenCalledWith('/clinical-notes/drafts', expect.objectContaining({ agencyId: 2, clientId: 17, clinicalSessionId: 101, officeEventId: 201, inputText: 'Client practiced coping skills and described progress.', attendanceIntent: 'authored_session_draft', outputJson: { meta: { quickNote: true, objectiveRatings: [], includeInteractiveComplexity: false } } }), expect.anything());
    await w.find('.oesn-open-aid').trigger('click'); await flushPromises();
    expect(mocks.push).toHaveBeenCalledWith({ path: '/itsco/note-aid', query: expect.objectContaining({ draftId: '55', agencyId: '2', clientId: '17', clinicalSessionId: '101', officeEventId: '201', launchIntent: 'progress_note' }) });
    expect(mocks.post.mock.calls.filter(c => c[0] === '/clinical-notes/drafts')).toHaveLength(1);
  });
  it('does not reuse a different appointment on the same day or another client draft', async () => {
    mocks.get.mockResolvedValue({ data: { drafts: [
      { id: 91, client_id: 17, clinical_session_id: 99, office_event_id: 199, date_of_service: '2026-10-21', input_text: 'wrong session' },
      { id: 92, client_id: 88, clinical_session_id: 101, office_event_id: 201, input_text: 'wrong client' }
    ] } });
    const w = await open(); expect(w.find('textarea').element.value).toBe('');
    await w.find('.oesn-open-aid').trigger('click'); await flushPromises();
    expect(mocks.post).not.toHaveBeenCalled();
    expect(mocks.push.mock.calls[0][0].query).not.toHaveProperty('draftId');
    expect(mocks.push.mock.calls[0][0].query).toMatchObject({ clinicalSessionId: '101', officeEventId: '201', clientId: '17' });
  });
  it('loads an existing draft without re-saving or confirming attendance', async () => {
    mocks.get.mockResolvedValue({ data: { drafts: [{ id: 91, client_id: 17, clinical_session_id: 101, input_text: 'Existing source text' }] } });
    const w = await open(); expect(w.find('.oesn-redacted').exists()).toBe(true); await vi.advanceTimersByTimeAsync(1000);
    expect(mocks.post.mock.calls.filter(c => c[0] === '/clinical-notes/drafts')).toHaveLength(0); expect(mocks.patch).not.toHaveBeenCalled();
    await w.find('.oesn-open-aid').trigger('click'); await flushPromises();
    expect(mocks.push).toHaveBeenCalledWith(expect.objectContaining({ query: expect.objectContaining({ draftId: '91' }) }));
  });
  it('flushes pending input to the old session before switching without mixing clients', async () => {
    const w = await open(); await w.find('textarea').setValue('Session one draft'); await w.setProps({ clinicalSessionId: 102, officeEventId: 202, clientId: 18 }); await flushPromises();
    expect(mocks.post).toHaveBeenCalledWith('/clinical-notes/drafts', expect.objectContaining({ clinicalSessionId: 101, clientId: 17, inputText: 'Session one draft' }), expect.anything());
    expect(w.find('textarea').element.value).toBe(''); await w.find('textarea').setValue('Session two draft'); await vi.advanceTimersByTimeAsync(700);
    expect(mocks.post).toHaveBeenCalledWith('/clinical-notes/drafts', expect.objectContaining({ clinicalSessionId: 102, clientId: 18, inputText: 'Session two draft' }), expect.anything());
  });
  it('keeps the draft visible and does not navigate when saving fails', async () => {
    const w = await open(); mocks.post.mockRejectedValue(new Error('Offline')); await w.find('textarea').setValue('Keep this unsaved note');
    await w.find('.oesn-open-aid').trigger('click'); await flushPromises();
    expect(mocks.push).not.toHaveBeenCalled(); expect(w.find('textarea').element.value).toBe('Keep this unsaved note'); expect(w.find('.oesn-error').exists()).toBe(true);
  });
  it('sends the loaded revision and preserves local edits without blindly retrying a conflict',async()=>{
    mocks.get.mockResolvedValue({data:{drafts:[{id:91,draftRevision:'version-one',client_id:17,clinical_session_id:101,input_text:'Saved source'}]}});
    mocks.patch.mockRejectedValue({response:{status:409,data:{error:{code:'CLINICAL_DRAFT_CONFLICT',message:'Another window changed this draft. Preserve your text.'}}}});
    const w=await open();await w.setProps({inputText:'Local unsaved edits'});await vi.advanceTimersByTimeAsync(700);
    expect(mocks.patch).toHaveBeenCalledWith('/clinical-notes/drafts/91',expect.objectContaining({expectedRevision:'version-one',inputText:'Local unsaved edits'}),expect.anything());
    expect(w.text()).toContain('Another window changed this draft');
    await w.setProps({inputText:'More local unsaved edits'});await vi.advanceTimersByTimeAsync(1400);
    expect(mocks.patch).toHaveBeenCalledTimes(1);expect(w.vm.inputText).toBe('More local unsaved edits');
    await w.find('.oesn-open-aid').trigger('click');await flushPromises();expect(mocks.push).not.toHaveBeenCalled();
  });
  it('does not treat an existing reused draft as a saved copy of the local create request',async()=>{
    mocks.post.mockImplementation(async path=>path==='/clinical-notes/drafts'?{data:{draftCreated:false,draft:{id:91,draftRevision:'existing-version',input_text:'Earlier saved source'}}}:{data:{}});
    const w=await open();await w.find('textarea').setValue('New unsaved local source');await vi.advanceTimersByTimeAsync(700);
    expect(w.text()).toContain('A saved draft already exists');expect(w.find('textarea').element.value).toBe('New unsaved local source');
    await w.find('textarea').setValue('Further local source');await vi.advanceTimersByTimeAsync(1400);
    expect(mocks.patch).not.toHaveBeenCalled();expect(mocks.post.mock.calls.filter(([path])=>path==='/clinical-notes/drafts')).toHaveLength(1);
  });
  it('serializes a pending autosave and navigation so only one draft is created', async () => {
    let resolve; mocks.post.mockImplementation(path => path === '/clinical-notes/drafts' ? new Promise(r => { resolve = r; }) : Promise.resolve({ data: {} }));
    const w = await open(); await w.find('textarea').setValue('Concurrent save source'); await vi.advanceTimersByTimeAsync(700); await w.find('.oesn-open-aid').trigger('click');
    resolve({ data: { draft: { id: 76 } } }); await flushPromises();
    expect(mocks.post.mock.calls.filter(c => c[0] === '/clinical-notes/drafts')).toHaveLength(1);
    expect(mocks.push).toHaveBeenCalledWith(expect.objectContaining({ query: expect.objectContaining({ draftId: '76' }) }));
  });
  it('preserves generated note sections while editing the source used for generation', async () => {
    const output = { sections: { Assessment: 'Reviewed assessment' }, meta: { toolId: 'clinical_psychotherapy_note' } };
    mocks.get.mockResolvedValue({ data: { drafts: [{ id: 91, client_id: 17, clinical_session_id: 101, input_text: 'Existing source text', output_json: JSON.stringify(output) }] } });
    const w = await open();
    // The adjacent clinical tab shares this model even while the note panel is redacted.
    await w.setProps({ inputText: 'Updated session source' });
    await vi.advanceTimersByTimeAsync(700);
    expect(mocks.patch).toHaveBeenCalledWith('/clinical-notes/drafts/91', expect.objectContaining({ inputText: 'Updated session source', appointmentNoteDetails: { objectiveRatings: [], includeInteractiveComplexity: false }, attendanceIntent: 'authored_session_draft' }), expect.anything());
  });
  it('saves and restores rating-only work without generating or marking attendance', async () => {
    const plan = { goals: [{ id: 1, objectives: [{ id: 5, objective_text: 'Practice a grounding skill' }] }] };
    const w = await open({ latestPlan: plan });
    const ratings = [{ objectiveId: 5, scaleValue: 6, disposition: 'rated', raterKind: 'clinician' }];
    w.getComponent({ name: 'NoteAidObjectiveRatings' }).vm.$emit('update:ratings', ratings);
    await flushPromises();
    await w.vm.savePendingDraft();
    const saved = mocks.post.mock.calls.find(([path]) => path === '/clinical-notes/drafts')[1];
    expect(saved).not.toHaveProperty('attendanceIntent');
    expect(saved.outputJson.meta.objectiveRatings).toEqual(ratings);
    expect(mocks.post.mock.calls.some(([path]) => path.endsWith('/generate'))).toBe(false);
    mocks.get.mockResolvedValue({ data: { drafts: [{ id: 55, client_id: 17, clinical_session_id: 101, output_json: saved.outputJson }] } });
    const reopened = await open({ latestPlan: plan });
    expect(reopened.getComponent({ name: 'NoteAidObjectiveRatings' }).props('sessionRatings')).toEqual(ratings);
  });
  it('allows the schedule to await the pending save and keeps it open on failure', async () => {
    const w = await open(); await w.find('textarea').setValue('Do not discard on close');
    mocks.post.mockRejectedValue(new Error('Offline'));
    await expect(w.vm.savePendingDraft()).rejects.toThrow('Offline');
    expect(w.find('textarea').element.value).toBe('Do not discard on close');
  });
  it('does not overwrite new-session input with a late old-session response', async () => {
    let resolveOld;
    mocks.get.mockImplementation((path, options) => path === '/clinical-notes/recent' && options.params.encounterClientId === 17
      ? new Promise(resolve => { resolveOld = resolve; }) : Promise.resolve({ data: { drafts: [], ratings: [] } }));
    const w = await open(); await w.setProps({ clinicalSessionId: 102, officeEventId: 202, clientId: 18 }); await flushPromises();
    await w.find('textarea').setValue('Second client note');
    resolveOld({ data: { drafts: [{ id: 91, client_id: 17, clinical_session_id: 101, input_text: 'First client source' }] } }); await flushPromises();
    expect(w.find('textarea').element.value).toBe('Second client note');
  });

  it.each([
    [{ needsReview: true, message: 'Confirm attendance after the scheduled session has ended.' }, 'Confirm attendance after the scheduled session has ended.'],
    [{ collection: { needsReview: true, reason: 'late_attendance' } }, 'held for billing review instead of charging on a different day']
  ])('shows a saved draft separately from attendance or collection needing review', async (attendance, message) => {
    const w = await open();
    mocks.post.mockResolvedValue({ data: { draft: { id: 55 }, attendance } });
    await w.find('textarea').setValue('Saved clinical session details');
    await vi.advanceTimersByTimeAsync(700);
    expect(w.text()).toContain('Draft saved.');
    expect(w.text()).toContain(message);
    expect(w.find('textarea').element.value).toBe('Saved clinical session details');
  });

});

describe('consented recording in the actual session',()=>{
 const recorder=w=>w.findComponent({name:'ClinicalSessionRecordingPanel'});
 const narrative={narrative:'Recorded interventions, response and plan.',recordingId:501,clinicalSessionId:101,officeEventId:201};
 it('replaces browser dictation with the actual session consent recorder',async()=>{const w=await open();expect(w.find('.oesn-speak-btn').exists()).toBe(false);await w.find('.oesn-record-session').trigger('click');expect(recorder(w).props()).toMatchObject({agencyId:2,clientId:17,clinicalSessionId:101,officeEventId:201});expect(w.text()).not.toContain('Record dictation');});
 it('inserts only the recording narrative explicitly selected by the clinician',async()=>{const w=await open();await w.find('.oesn-record-session').trigger('click');expect(w.find('textarea').exists()).toBe(false);recorder(w).vm.$emit('narrative-ready',narrative);await flushPromises();expect(w.find('textarea').element.value).toBe(narrative.narrative);await vi.advanceTimersByTimeAsync(700);expect(mocks.post).toHaveBeenCalledWith('/clinical-notes/drafts',expect.objectContaining({inputText:narrative.narrative,outputJson:{meta:{quickNote:true,sessionRecordingId:501,objectiveRatings:[],includeInteractiveComplexity:false}}}),expect.anything());});
 it('offers append or replace without overwriting existing authored text',async()=>{const w=await open();await w.find('textarea').setValue('Original clinician text.');await w.find('.oesn-record-session').trigger('click');recorder(w).vm.$emit('narrative-ready',narrative);await flushPromises();expect(w.find('textarea').element.value).toBe('Original clinician text.');expect(w.find('.oesn-narrative-choice').exists()).toBe(true);await w.find('.oesn-narrative-choice button').trigger('click');expect(w.find('textarea').element.value).toBe('Original clinician text.\n\n'+narrative.narrative);});
 it('requires renewed replacement confirmation if the clinician edited text after the choice opened',async()=>{const w=await open();await w.find('textarea').setValue('First text');await w.find('.oesn-record-session').trigger('click');recorder(w).vm.$emit('narrative-ready',narrative);await flushPromises();await w.find('textarea').setValue('Newer edits that must survive');const replace=w.findAll('.oesn-narrative-choice button')[1];await replace.trigger('click');expect(w.find('textarea').element.value).toBe('Newer edits that must survive');expect(w.text()).toContain('text changed');await replace.trigger('click');expect(w.find('textarea').element.value).toBe(narrative.narrative);});
 it('does not insert a late narrative from another appointment',async()=>{const w=await open();await w.find('.oesn-record-session').trigger('click');recorder(w).vm.$emit('narrative-ready',{...narrative,officeEventId:999});await flushPromises();expect(w.find('textarea').exists()).toBe(false);expect(w.text()).toContain('recorded session changed');});
 it('does not silently truncate a narrative that exceeds the writer input limit',async()=>{const w=await open();await w.find('.oesn-record-session').trigger('click');recorder(w).vm.$emit('narrative-ready',{...narrative,narrative:'A'.repeat(12001)});await flushPromises();expect(w.find('textarea').exists()).toBe(false);expect(w.text()).toContain('full encrypted recording narrative remains saved');});
});

it('saves the quick narrative explicitly without navigating or signing',async()=>{
 const w=await open();await w.find('textarea').setValue('Synthetic draft to save now.');
 await w.get('.oesn-save-draft').trigger('click');await flushPromises();
 expect(mocks.post).toHaveBeenCalledWith('/clinical-notes/drafts',expect.objectContaining({inputText:'Synthetic draft to save now.',clinicalSessionId:101}),expect.anything());expect(mocks.push).not.toHaveBeenCalled();
 expect(mocks.post.mock.calls.some(([path])=>path.includes('/sign'))).toBe(false);
});
