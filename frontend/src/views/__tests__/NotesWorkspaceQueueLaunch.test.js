import { beforeEach, describe, expect, it, vi } from 'vitest';
import { shallowMount, flushPromises } from '@vue/test-utils';
import { createRouter, createMemoryHistory } from 'vue-router';
import Workspace from '../admin/ClinicalNoteGeneratorView.vue';
import api from '../../services/api';
import { clearAllWorkQueues, loadWorkQueue } from '../../utils/noteAidWorkQueue.js';
import { buildLeftLibraryRows } from '../../utils/noteAidDocumentationStatus.js';

vi.mock('../../services/api', () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));
vi.mock('../../store/auth', () => ({ useAuthStore: () => ({ user: { id: 501, role: 'provider' } }) }));
vi.mock('../../store/agency', () => ({ useAgencyStore: () => ({ currentAgency: { id: 7, name: 'Synthetic tenant' }, userAgencies: [{ id: 7, name: 'Synthetic tenant' }], agencies: [] }) }));
vi.mock('../../utils/noteAidIndirectSession.js', () => ({ ensureHourlySessionForNoteAid: vi.fn(async () => ({ fromIndirectSession: false })) }));
vi.mock('../../utils/privateSpeechRecognition.js', () => ({ privateSpeechRecognition: () => null }));

const queued = { id: 'import_one', clientKey: 'import_one', serverId: 1, clientName: 'Synthetic Client', agencyId: 7, date: '2026-10-14', serviceCode: '90837', status: 'not_started', docStatus: 'not_started' };
let serverItems;
let drafts;
beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  localStorage.clear();
  clearAllWorkQueues(501);
  serverItems = [queued];
  drafts = [];
  api.get.mockImplementation(async (url) => {
    if (url === '/clinical-notes/work-queue') return { data: { items: serverItems.map((i) => ({ ...i })) } };
    if (url === '/clinical-notes/recent') return { data: { drafts, signedSessions: [] } };
    if (url === '/me/notes-to-sign/count') return { data: { isSupervisor: true } };
    if (url === '/me/notes-to-sign') return { data: { isSupervisor: true, notes: [] } };
    if (url === '/medical-billing/notes/77') return { data: { note: { id: 77, agencyId: 7, status: 'SIGNED', noteType: 'PROGRESS_NOTE', sections: { Subjective: 'Synthetic note' } } } };
    return { data: [] };
  });
  api.put.mockImplementation(async (url, body) => {
    if (url === '/clinical-notes/work-queue') {
      serverItems = body.items.map((i) => ({ ...i }));
      return { data: { items: serverItems } };
    }
    return { data: {} };
  });
  api.post.mockImplementation(async (url, body) => {
    if (url === '/clinical-notes/drafts') {
      const draft = { id: 22, agency_id: 7, client_id: body.clientId, clinical_session_id: body.clinicalSessionId, office_event_id: body.officeEventId, date_of_service: body.dateOfService, service_code: body.serviceCode, initials: body.initials, created_at: '2026-10-14T10:00:00Z' };
      drafts = [draft];
      return { data: { draft } };
    }
    return { data: {} };
  });
});

async function workspace(query) {
  const router = createRouter({ history: createMemoryHistory(), routes: [
    { path: '/:organizationSlug/note-aid', component: { template: '<div />' } },
    { path: '/:pathMatch(.*)*', component: { template: '<div />' } }
  ] });
  await router.push({ path: '/clinic/note-aid', query });
  const wrapper = shallowMount(Workspace, { global: { plugins: [router], stubs: { RouterLink: false, ClinicalWorkspaceFrame: { template: '<div><slot /></div>' } } } });
  await flushPromises();
  await flushPromises();
  return { wrapper, router, state: wrapper.vm.$.setupState };
}

describe('Note Workspace queue deep links', () => {
  it.each([{noteId:'77'}, {workQueueId:'import_one'}])('opens a signed note without changing assignments or the queue (%j)', async query => {
    serverItems = [{...queued, status:'signed', docStatus:'signed', clinicalNoteId:77, clientId:2104}];
    const before = structuredClone(serverItems);
    const {wrapper, state} = await workspace({...query, agencyId:'7'});
    try {
      expect(state.signedNoteViewerId).toBe(77);
      await state.loadRecent();
      await flushPromises();
      expect({
        assignmentRequests: api.post.mock.calls.filter(([url])=>url==='/clients/note-aid/claim-unassigned').length,
        queueWrites: api.put.mock.calls.filter(([url])=>url==='/clinical-notes/work-queue').length
      }).toEqual({assignmentRequests:0, queueWrites:0});
      const reads = api.get.mock.calls.filter(([url]) => url === '/clinical-notes/work-queue');
      expect(reads.length).toBeGreaterThan(0);
      expect(reads.every(([, options]) => options.params?.readOnly === 1)).toBe(true);
      expect(serverItems).toEqual(before);
    } finally { wrapper.unmount(); }
  });

  it('opens the selected ToDo, persists Started, and includes it in the In progress library', async () => {
    serverItems = [{ ...queued, clientId: 2104, clinicalSessionId: 214, appointmentId: 132, providerUserId: 501 }];
    const { wrapper, state } = await workspace({ workQueueId: 'import_one', agencyId: '7', launchIntent: 'work_queue' });
    expect(state.activeWorkQueueItemId).toBe('import_one');
    expect(state.sidebarTab).toBe('started');
    expect(state.draftId).toBe(22);
    expect(loadWorkQueue(501)[0]).toMatchObject({ status: 'started', docStatus: 'started', draftId: 22 });
    expect(serverItems[0]).toMatchObject({ status: 'started', draftId: 22 });
    expect(buildLeftLibraryRows({ drafts, workQueueItems: loadWorkQueue(501) })).toEqual(expect.arrayContaining([
      expect.objectContaining({ docStatus: 'started', draftId: 22, workQueueId: 'import_one' })
    ]));
    expect(wrapper.text()).toContain('Note Workspace');
    expect(wrapper.findAll('a').map((a) => [a.text(), a.attributes('href')])).toEqual(expect.arrayContaining([
      ['My Schedule', '/clinic/my-schedule'], ['Tasks', '/clinic/tasks']
    ]));
    wrapper.unmount();
  });

  it('requires choosing an actual session for an imported progress ToDo without creating a new unlinked draft', async () => {
    const { wrapper, state } = await workspace({ workQueueId: 'import_one', agencyId: '7', launchIntent: 'work_queue' });
    expect(state.showActualSessionPicker).toBe(true);
    expect(state.draftId).toBeNull();
    expect(state.activeWorkQueueItemId).toBeNull();
    expect(wrapper.findComponent({ name: 'NoteAidDocumentationQueue' }).props('sessionOnly')).toBe(true);
    expect(api.post.mock.calls.some(([url]) => url === '/clinical-notes/drafts' || url === '/clinical-data/sessions/bootstrap')).toBe(false);
    expect(serverItems[0].status).toBe('not_started');
    wrapper.unmount();
  });

  it('opens Tasks cosign links in focused review with the work queue visible', async () => {
    const { wrapper, router, state } = await workspace({ noteId: '77', agencyId: '7', launchIntent: 'cosign' });
    expect(state.supervisorReviewItem).toMatchObject({ clinicalNoteId: 77, agencyId: 7 });
    expect(state.workQueueCollapsed).toBe(false);
    expect(wrapper.findComponent({ name: 'ClinicalNoteSupervisorReview' }).props()).toMatchObject({ noteId: 77, agencyId: 7 });
    expect(state.signedNoteViewerId).toBeNull();
    expect(api.post.mock.calls.some(([url]) => url === '/clinical-notes/drafts')).toBe(false);
    expect(loadWorkQueue(501)[0].status).toBe('not_started');
    state.startNewNote();
    await flushPromises();
    expect(router.currentRoute.value.query.noteId).toBeUndefined();
    expect(state.signedNoteViewerId).toBeNull();
    expect(state.supervisorReviewItem).toBeNull();
    wrapper.unmount();
  });

  it('reopens a linked draft without creating a duplicate', async () => {
    serverItems = [{ ...queued, draftId: 22, status: 'started', docStatus: 'started' }];
    drafts = [{ id: 22, agency_id: 7, date_of_service: '2026-10-14', service_code: '90837', initials: 'SYNCLI', input_text: 'Saved draft text' }];
    const { wrapper, state } = await workspace({ workQueueId: 'import_one', launchIntent: 'work_queue' });
    expect(state.activeWorkQueueItemId).toBe('import_one');
    expect(state.draftId).toBe(22);
    expect(state.inputText).toBe('Saved draft text');
    expect(api.post.mock.calls.some(([url]) => url === '/clinical-notes/drafts')).toBe(false);
    wrapper.unmount();
  });

  it('does not start a different note when a stale queue link is opened', async () => {
    const { wrapper, state } = await workspace({ workQueueId: 'removed_item', launchIntent: 'work_queue' });
    expect(state.activeWorkQueueItemId).toBeNull();
    expect(state.approvalError).toContain('no longer available');
    expect(api.post.mock.calls.some(([url]) => url === '/clinical-notes/drafts')).toBe(false);
    expect(serverItems[0].status).toBe('not_started');
    wrapper.unmount();
  });
});

describe('screening sign-and-next queue navigation',()=>{
 const current={id:'screening_12',clientKey:'screening_12',serverId:12,agencyId:7,clinicalSessionId:12,noteKind:'h0002_screening',status:'started',docStatus:'started'};
 const next={...current,id:'screening_13',clientKey:'screening_13',serverId:13,clinicalSessionId:13};
 it('refreshes the queue and opens the next screening, excluding a stale copy of the signed item',async()=>{
  serverItems=[current,next];const {wrapper,state,router}=await workspace({workQueueId:current.id,agencyId:'7'});
  expect(state.activeScreeningReview.clinicalSessionId).toBe(12);expect(state.nextAfterScreening.clinicalSessionId).toBe(13);
  await state.onScreeningReviewSigned({}, {openNext:true});await flushPromises();
  expect(state.activeScreeningReview.clinicalSessionId).toBe(13);expect(state.activeWorkQueueItemId).toBe(next.id);expect(router.currentRoute.value.query.workQueueId).toBeUndefined();wrapper.unmount();
 });
 it('finishes cleanly if the refreshed queue no longer has another item',async()=>{
  serverItems=[current,next];const {wrapper,state}=await workspace({workQueueId:current.id,agencyId:'7'});serverItems=[];
  await state.onScreeningReviewSigned({}, {openNext:true});await flushPromises();expect(state.activeScreeningReview).toBeNull();expect(state.approvalMessage).toContain('No unfinished items');wrapper.unmount();
 });
 it('reports refresh failure without reopening or resigning the completed screening',async()=>{
  serverItems=[current,next];const {wrapper,state}=await workspace({workQueueId:current.id,agencyId:'7'});const original=api.get.getMockImplementation();api.get.mockImplementation((url,...args)=>url==='/clinical-notes/work-queue'?Promise.reject(new Error('offline')):original(url,...args));
  await state.onScreeningReviewSigned({}, {openNext:true});await flushPromises();expect(state.activeScreeningReview).toBeNull();expect(state.approvalError).toContain('screening was signed');expect(api.post.mock.calls.some(([url])=>url.endsWith('/sign'))).toBe(false);wrapper.unmount();
 });
});

it('waits for the library before opening an appointment draft on cold entry', async () => {
  const original = api.get.getMockImplementation();
  let finish;
  api.get.mockImplementation((url, ...args) => url === '/clinical-notes/recent'
    ? new Promise(resolve => { finish = resolve; }) : original(url, ...args));
  const { wrapper, state } = await workspace({ draftId: '327', clinicalSessionId: '261', agencyId: '7' });
  expect(state.draftId).toBeNull();
  finish({ data: { drafts: [{ id: 327, agency_id: 7, service_code: '90791', clinical_session_id: 261, input_text: 'Original assessment draft.', output_json: { meta: { noteType: 'INTAKE', sessionContext: { clinicalSessionId: 261 } } } }] } });
  await flushPromises(); await flushPromises();
  expect(state.draftId).toBe(327);
  expect(state.inputText).toBe('Original assessment draft.');
  expect(state.sessionClinicalSessionId).toBe(261);
  wrapper.unmount();
});

it('opens and reopens the intake-linked plan without writing the queue or changing its service day', async () => {
  const plan = {...queued, id:'intake_plan_88', clientKey:'intake_plan_88', clientId:31,
    sourceIntakeNoteId:88, treatmentPlanId:55, date:'2026-12-09', noteKind:'treatment_plan'};
  serverItems=[plan];
  for (let i=0; i<2; i++) {
    const {wrapper,state}=await workspace({workQueueId:plan.id, agencyId:'7'});
    expect(state.activeWorkQueueItemId).toBe(plan.id);
    expect(state.dateOfService).toBe('2026-12-09');
    expect(state.showPlanImportReview).toBe(true);
    expect(api.put.mock.calls.filter(([url])=>url==='/clinical-notes/work-queue')).toEqual([]);
    wrapper.unmount();
  }
});

it('opens an assigned treatment plan for review from Tasks without a note signature request', async () => {
  const baseGet = api.get.getMockImplementation();
  api.get.mockImplementation((url,opts) => url !== '/me/notes-to-sign' ? baseGet(url,opts) : Promise.resolve({data:{
    notes:[], isSupervisor:true, plans:[{id:'plan_55', treatmentPlanId:55,agencyId:7,providerId:31}]
  }}));
  const {wrapper,state}=await workspace({treatmentPlanId:'55',agencyId:'7',launchIntent:'cosign'});
  expect(state.supervisorReviewItem).toMatchObject({treatmentPlanId:55,providerId:31});
  expect(wrapper.findComponent({name:'SupervisionDocumentationPanel'}).props('initialPlanId')).toBe(55);
  expect(wrapper.findComponent({name:'ClinicalNoteSupervisorReview'}).exists()).toBe(false);
  expect(api.post).not.toHaveBeenCalled();
  wrapper.unmount();
});
