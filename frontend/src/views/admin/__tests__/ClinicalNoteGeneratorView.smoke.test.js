import { webcrypto } from 'node:crypto';
import { describe, it, expect, vi, beforeEach, beforeAll } from 'vitest';
import { mount, shallowMount, flushPromises } from '@vue/test-utils';
import { nextTick } from 'vue';
import api from '../../../services/api';
import { createPinia, setActivePinia } from 'pinia';
import { createRouter, createMemoryHistory } from 'vue-router';
import { clinicalWorkspaceActive } from '../../../composables/useClinicalWorkspace.js';
import { INTAKE_SECTION_TITLES } from '../../../../../backend/src/config/clinicalNotePlanOutput.js';
import { parseNoteSections } from '../../../../../backend/src/services/clinicalNoteSections.service.js';

const agencyFixture = vi.hoisted(() => ({ additionalAgencies: [] }));
const recoveryFixture = vi.hoisted(() => ({ prepare: vi.fn(), save: vi.fn(), list: vi.fn(), unlock: vi.fn(), discard: vi.fn(), acknowledge: vi.fn(), deactivate: vi.fn(), dispose: vi.fn() }));
const actorFixture = vi.hoisted(() => ({ id: 501 }));
vi.mock('../../../utils/clinicalDraftRecovery.js', () => ({ createClinicalDraftRecovery: () => recoveryFixture }));

vi.mock('../../../services/api', () => ({
  default: {
    get: vi.fn(async () => ({ data: {} })),
    post: vi.fn(async () => ({ data: {} })),
    patch: vi.fn(async () => ({ data: {} })),
    put: vi.fn(async (_url, body) => ({ data: { items: body?.items || [] } })),
    delete: vi.fn(async () => ({ data: {} }))
  }
}));

vi.mock('../../../store/agency', () => ({
  useAgencyStore: () => ({
    currentAgency: { id: 7, name: 'ITSCO', organization_type: 'agency', feature_flags: { noteAidEnabled: true, clinicalNoteGeneratorEnabled: true } },
    currentAgencyId: 7,
    selectedAgencyId: 7,
    userAgencies: [{ id: 7, name: 'ITSCO', feature_flags: { noteAidEnabled: true, medicalBillingEnabled: true } }, ...agencyFixture.additionalAgencies],
    agencies: [{ id: 7, name: 'ITSCO' }, ...agencyFixture.additionalAgencies]
  })
}));

vi.mock('../../../store/auth', () => ({
  useAuthStore: () => ({
    user: { get id() { return actorFixture.id; }, role: 'admin', first_name: 'Test', last_name: 'User' },
    isAuthenticated: true
  })
}));

describe('ClinicalNoteGeneratorView smoke', () => {
  let View;
  // Compile this large SFC once before timing individual behavioral assertions.
  beforeAll(async () => { View = (await import('../ClinicalNoteGeneratorView.vue')).default; }, 30000);
  beforeEach(() => {
    agencyFixture.additionalAgencies = [];
    actorFixture.id = 501;
    recoveryFixture.prepare.mockReset().mockResolvedValue({ enabled: true });
    recoveryFixture.save.mockReset().mockImplementation(async (_scope, snapshot) => ({ id: `recovery-${recoveryFixture.save.mock.calls.length}`, createdAt: '2026-12-07T16:00:00Z' }));
    recoveryFixture.list.mockReset().mockResolvedValue([]);
    recoveryFixture.unlock.mockReset().mockRejectedValue(new Error('No recovery selected'));
    recoveryFixture.discard.mockReset().mockResolvedValue(true);
    recoveryFixture.acknowledge.mockReset().mockResolvedValue(true);
    recoveryFixture.deactivate.mockReset(); recoveryFixture.dispose.mockReset();
    vi.stubGlobal('crypto', webcrypto);
    setActivePinia(createPinia());
    vi.mocked(api.post).mockReset().mockImplementation(async (url,body)=>({data:url==='/clinical-notes/scrub-input'?{fields:body.fields,changed:false}:{}}));
    vi.mocked(api.patch).mockReset().mockImplementation(async (url, body) => ({ data: /\/clinical-notes\/drafts\/\d+$/.test(url) ? { draft: { id: Number(url.split('/').at(-1)), draftRevision: 'synthetic-ack-revision', input_text: body.inputText, output_json: body.outputJson } } : {} }));
    vi.mocked(api.get).mockReset().mockImplementation(async url => ({ data: url.endsWith('/termination-workflow') ? { workflows: [] } : {} }));
  });

  async function workspace(aid = 'psychotherapy', { realFrame = false, realWriterChooser = false, preserveSelection = false, query = {}, demoPresentation = null, organizationSlug = '' } = {}) {
    const prefix = organizationSlug ? '/:organizationSlug' : '';
    const router = createRouter({ history: createMemoryHistory(), routes: [
      { path: `${prefix}/note-aid`, component: View },
      { path: `${prefix}/my-schedule`, component: { template: '<div />' } },
      { path: `${prefix}/admin/clients/:clientId`, component: { template: '<div />' } },
      { path: `${prefix}/therapy-notes-generator`, component: { template: '<div />' } }
    ] });
    await router.push({ path: `${organizationSlug ? `/${organizationSlug}` : ''}/note-aid`, query });
    const wrapper = shallowMount(View, { props: { demoPresentation }, global: { plugins: [router, createPinia()], stubs: { Teleport:false, ClinicalWorkspaceFrame: realFrame ? false : { template: '<section><slot /></section>' }, NarrivaModeChooser: realWriterChooser ? false : true, RouterLink: false } } });
    await flushPromises();
    const state = wrapper.vm.$.setupState;
    state.derivedTier = 'intern_plus';
    if (!preserveSelection) {
      state.selectedAidId = aid;
      state.selectedServiceCode = aid === 'psychotherapy' ? '90834' : '';
    }
    await nextTick();
    return { wrapper, state, router };
  }

  function mockWriterAccess({ enabled = true, individualSchedulingEnabled = true } = {}) {
    vi.mocked(api.get).mockImplementation(async (url) => ({
      data: url === '/clinical-notes/context' ? {
        therapyNotesQuickCopyEnabled: enabled, individualSchedulingEnabled
      } : {}
    }));
  }

  it.each([['nlu', true], ['', false]])('opens the writer from the toolbar for %s with scheduling enabled=%s', async (organizationSlug, individualSchedulingEnabled) => {
    mockWriterAccess({ individualSchedulingEnabled });
    const { wrapper, router } = await workspace('', { organizationSlug });
    try {
      const path = `${organizationSlug ? `/${organizationSlug}` : ''}/therapy-notes-generator`;
      const link = wrapper.get(`.na-topbar-actions a[href="${path}"]`);
      expect(link.text()).toBe('Therapy Notes AI Writer');
      const schedulePath = `${organizationSlug ? `/${organizationSlug}` : ''}/my-schedule`;
      expect(wrapper.get(`.na-topbar-actions a[href="${schedulePath}"]`).text()).toBe('My Schedule');
      expect(wrapper.findComponent({ name: 'NoteAidStartPage' }).exists()).toBe(true);
      expect(wrapper.findComponent({ name: 'TherapyNotesQuickGenerator' }).exists()).toBe(false);
      await link.trigger('click');
      await flushPromises();
      expect(router.currentRoute.value.path).toBe(path);
    } finally { wrapper.unmount(); }
  });

  it('honors disabled writer access in the toolbar', async () => {
    mockWriterAccess({ enabled: false });
    const { wrapper } = await workspace('');
    try { expect(wrapper.find('.na-topbar-actions a[href="/therapy-notes-generator"]').exists()).toBe(false); }
    finally { wrapper.unmount(); }
  });

  it('keeps the writer button out of the demonstration workspace', async () => {
    mockWriterAccess();
    const { wrapper } = await workspace('', { demoPresentation: { heading: 'Example workspace' } });
    try { expect(wrapper.find('.na-topbar-actions a[href="/therapy-notes-generator"]').exists()).toBe(false); }
    finally { wrapper.unmount(); }
  });

  it('opens the initial plan from My Work with the signed intake date, diagnoses and plan goals', async () => {
    const {wrapper,state}=await workspace('');
    const task = {id:'intake_plan_7_22',serverId:120,agencyId:7,clientId:22,clientName:'Synthetic Client',
      sourceIntakeNoteId:171,noteKind:'treatment_plan',date:'2026-09-12',status:'not_started'};
    state.workQueueItems=[task];
    vi.mocked(api.get).mockImplementation(async url => ({data: url==='/medical-billing/notes/171' ? {note:{
      clientId:22,agencyId:7,providerSignedAt:'2026-11-25',dateOfService:'2026-09-12',
      outputJson:{sections:{'Presenting Problem':'Synthetic concern','Goal 1':'Build a study routine','Objective 1.1':'Use a checklist weekly'}},
      structuredChart:{ diagnoses:[{icd10_code:'Z55.3',description:'Synthetic school concern',is_primary:1,justification:'Documented impacts'}] }
    }} : {}}));
    try {
      await state.activateWorkQueueItem(task);
      await flushPromises();
      expect(state.showPlanImportReview).toBe(true);
      const editor = wrapper.findComponent({ name: 'NoteAidTreatmentPlanImportReview' });
      expect(editor.props('fullPage')).toBe(true);
      expect(wrapper.get('.na-shell--treatment-plan main').element.contains(editor.element)).toBe(true);
      expect(wrapper.findComponent({ name: 'NoteAidClientSetupDrawer' }).exists()).toBe(false);
      expect(wrapper.findComponent({ name: 'NoteAidTreatmentPlanStandaloneModal' }).exists()).toBe(false);
      expect(editor.props('signedIntakeHref')).toBe('/note-aid?agencyId=7&noteId=171');
      expect(wrapper.findAll('button').filter(button => button.isVisible()).some(button => button.text() === 'Continue treatment plan')).toBe(false);
      expect(state.planDraftInitialPlan).toMatchObject({effectiveDate:'2026-09-12',presentingProblem:'Synthetic concern',
        diagnoses:[{icd10Code:'Z55.3',justification:'Documented impacts'}],goals:[{goalText:'Build a study routine'}]});
      expect(vi.mocked(api.post).mock.calls.some(([url])=>url==='/clinical-notes/drafts')).toBe(false);
    } finally {wrapper.unmount();}
  });

  it('opens a saved intake plan draft even when its source intake cannot be fetched', async () => {
    const { wrapper, state } = await workspace('');
    const task = { id: 'intake_plan_7_22', agencyId: 7, clientId: 22, clientName: 'Synthetic Client',
      sourceIntakeNoteId: 171, treatmentPlanId: 42, noteKind: 'treatment_plan', date: '2026-11-24', status: 'started' };
    state.workQueueItems = [task];
    vi.mocked(api.get).mockImplementation(async url => {
      if (url === '/medical-billing/notes/171') throw new Error('Unavailable intake');
      return { data: {} };
    });
    try {
      await state.activateWorkQueueItem(task);
      await flushPromises();
      const editor = wrapper.getComponent({ name: 'NoteAidTreatmentPlanImportReview' });
      expect(editor.props()).toMatchObject({ fullPage: true, planId: 42, mode: 'draft' });
      expect(wrapper.findComponent({ name: 'NoteAidTreatmentPlanStandaloneModal' }).exists()).toBe(false);
      expect(vi.mocked(api.get).mock.calls.some(([url]) => url === '/medical-billing/notes/171')).toBe(false);
    } finally { wrapper.unmount(); }
  });

  it('keeps consent and initial intake documentation editable after Narriva creates the draft', async () => {
    const { wrapper, state } = await workspace('90791_intake_plan');
    try {
      state.selectedServiceCode = '90791';
      state.noteWriterMode = 'narriva';
      state.sessionClinicalSessionId = 192;
      state.initials = 'SYN';
      await flushPromises();
      state.outputObj = { sections: { 'Objective Content': 'Clinician gathered the history.' }, meta: { generationReceipt: 'test' } };
      await nextTick();

      expect(wrapper.findAllComponents({ name: 'NarrivaSessionConfirmations' }).some(control => control.props('consentOnly'))).toBe(true);
      expect(wrapper.text()).toContain('I reviewed the disclosure agreement');
      expect(state.chartRecordSections['Consent for services']).toBeUndefined();
      state.narrivaConsentConfirmed = true;
      state.intakeDocumentationReviewed = true;
      await nextTick();
      expect(state.chartRecordSections['Consent for services']).toContain('consented to');
      expect(state.chartRecordSections['Objective Content']).toContain('reviewed the disclosure agreement');
      state.intakeDocumentationReviewed = false;
      expect(state.chartRecordSections['Objective Content']).not.toContain('reviewed the disclosure agreement');
    } finally { wrapper.unmount(); }
  });

  it('keeps the required risk assessment open when an edit makes the review stale', async () => {
    const { wrapper, state } = await workspace();
    try {
      await flushPromises();
      state.narrivaReview = { phase: 'pre_generation', status: 'failed', riskAssessmentRequired: true };
      await nextTick();
      expect(state.narrivaRiskRequired).toBe(true);
      state.chartRiskAssessment = { ...state.chartRiskAssessment, riskLevel: 'moderate' };
      await nextTick();
      expect(state.narrivaReview.status).toBe('stale');
      expect(state.narrivaRiskRequired).toBe(true);
      state.narrivaReview = { phase: 'output', status: 'bypassed', riskAssessmentRequired: false,
        checks: [{ id: 'risk_safety', status: 'bypassed', findings: [{ bypassed: true }] }] };
      await nextTick();
      expect(state.narrivaRiskRequired).toBe(false);
    } finally { wrapper.unmount(); }
  });

  it('opens the signed intake link in the read-only note viewer', async () => {
    vi.mocked(api.get).mockImplementation(async url => ({
      data: url === '/medical-billing/notes/171' ? { note: {
        id: 171, agencyId: 7, clientId: 22, serviceCode: '90791',
        providerSignedAt: '2026-11-25', dateOfService: '2026-11-24',
        outputJson: { sections: { 'Presenting Problem': 'Synthetic concern' } }
      } } : {}
    }));
    const { wrapper, state } = await workspace('', { preserveSelection: true, query: { agencyId: '7', noteId: '171' } });
    try {
      expect(api.get).toHaveBeenCalledWith('/medical-billing/notes/171', expect.objectContaining({ params: { agencyId: 7 } }));
      expect(state.viewingChartNote).toMatchObject({ id: 171 });
      expect(state.chartNoteReadOnly).toBe(true);
      expect(wrapper.text()).not.toContain('Use scheduled time');
    } finally { wrapper.unmount(); }
  });

  it('restores the booked start, end and duration on an unsigned note', async () => {
    const { wrapper, state } = await workspace('90791_intake_plan');
    try {
      state.selectedServiceCode = '90791';
      state.draftId = 296;
      state.sessionClinicalSessionId = 192;
      state.sessionSourceTimezone = 'America/Denver';
      state.sessionScheduledStart = '2026-11-24T21:30:00.000Z';
      state.sessionScheduledEnd = '2026-11-24T22:30:00.000Z';
      state.sessionStartTimeLocal = '14:40';
      state.sessionEndTimeLocal = '15:35';
      state.sessionDurationMinutes = 55;
      await nextTick();
      const restore = wrapper.findAll('button').find(button => button.text() === 'Use scheduled time');
      await restore.trigger('click');
      expect(state.sessionStartTimeLocal).toBe('14:30');
      expect(state.sessionEndTimeLocal).toBe('15:30');
      expect(state.sessionDurationMinutes).toBe(60);
      expect(wrapper.text()).not.toContain('Use scheduled time');
    } finally { wrapper.unmount(); }
  });

  it('uses the corrected duration in an unsigned encounter and offers the extended code for review', async () => {
    const { wrapper, state } = await workspace();
    try {
      state.selectedServiceCode = '90837';
      state.sessionClinicalSessionId = 192;
      state.sessionScheduledStart = '2026-11-24T16:00:00Z';
      state.sessionScheduledEnd = '2026-11-24T17:00:00Z';
      state.sessionDurationMinutes = 60;
      state.inheritActualSessionSource({
        clinicalSessionId: 192, sourceTimezone: 'America/Denver',
        actualTreatmentTime: { startAt: '2026-11-24T16:00:00Z', endAt: '2026-11-24T17:28:00Z', durationMinutes: 88, recordedAt: '2026-11-24T17:30:00Z' }
      });
      await nextTick();
      expect(state.sessionDurationMinutes).toBe(88);
      expect(state.sessionEndTimeLocal).toBe('10:28');
      expect(state.durationCodeMismatch?.proposedLabel).toBe('90834 × 2');
      expect(state.sessionScheduledEnd).toBe('2026-11-24T17:00:00Z');
    } finally { wrapper.unmount(); }
  });


  it('saves shortened treatment time and applies the selected code with one action in the manual writer',async()=>{
    const {wrapper,state}=await workspace();
    try{
      state.inputText='Synthetic manual session narrative.';state.sessionClinicalSessionId=82;await flushPromises();
      state.sessionAppointmentId=91;state.sessionSourceTimezone='America/Denver';state.dateOfService='2026-12-01';
      state.selectedServiceCode='90834';state.sessionStartTimeLocal='10:20';state.sessionDurationMinutes=45;await nextTick();state.sessionEndTimeLocal='11:05';await nextTick();
      state.narrivaServiceSnapshot={id:82,serviceCode:'90837',durationMinutes:60,scheduledStartAt:'2026-12-01T17:20:00Z',scheduledEndAt:'2026-12-01T18:20:00Z'};
      state.narrivaServiceReason='The actual session was shorter due to school testing.';
      vi.mocked(api.patch).mockClear().mockResolvedValue({data:{durationMinutes:45,actualTreatmentTime:{startAt:'2026-12-01T17:20:00Z',endAt:'2026-12-01T18:05:00Z',durationMinutes:45,recordedAt:'2026-12-02T14:00:00Z'}}});
      vi.mocked(api.post).mockClear().mockImplementation(async url=>({data:url.endsWith('/service')?{serviceCode:'90834',session:{id:82,serviceCode:'90834',durationMinutes:45}}:{draft:{id:65, draftRevision: 'synthetic-ack-revision'}}}));
      await state.selectEncounterService('90834', 45);
      expect(api.patch).toHaveBeenCalledWith('/narriva/sessions/82/actual-time',expect.objectContaining({appointmentId:91,startAt:'2026-12-01T17:20:00.000Z',endAt:'2026-12-01T18:05:00.000Z'}),{skipGlobalLoading:true});
      expect(api.post).toHaveBeenCalledWith('/narriva/sessions/82/service',expect.objectContaining({expectedOldServiceCode:'90837',serviceCode:'90834',durationMinutes:45}),{skipGlobalLoading:true});
      expect(state.narrivaServicePending).toBe(false);
    }finally{wrapper.unmount();}
  });

  it('offers removal in the appointment picker for an unlinked not-started task', async () => {
    const {wrapper,state}=await workspace('');
    const item={id:'unlinked_task_23',serverId:23,status:'not_started',agencyId:7,clientId:22,clientName:'Synthetic Client'};
    state.workQueueItems=[item];
    const confirm=vi.spyOn(window,'confirm').mockReturnValue(true);
    vi.mocked(api.delete).mockClear();
    try {
      await state.activateWorkQueueItem(item);
      await nextTick();
      expect(wrapper.text()).toContain('This task has no appointment or claim.');
      await state.onWorkQueueDeleteDraft(item);
      expect(api.delete).toHaveBeenCalledWith('/clinical-notes/work-queue/23',expect.anything());
      expect(api.delete).not.toHaveBeenCalledWith('/clinical-notes/work-queue',expect.anything());
      expect(state.workQueueItems).toEqual([]);
    } finally {confirm.mockRestore();wrapper.unmount();}
  });

  it('keeps a requested plan open when unrelated route query normalization occurs during loading', async () => {
    const {wrapper,state,router}=await workspace();
    const query={noteAid:'psychotherapy_plan',planId:'54',clientId:'22',agencyId:'7',launchIntent:'treatment_plan'};
    await router.replace({path:'/note-aid',query});
    state.selectedClientId=22;
    state.latestTreatmentPlan=null;
    vi.mocked(api.get).mockImplementation(async url=>{
      if(url==='/medical-billing/treatment-plans/54') {
        await router.replace({path:'/note-aid',query:{...query,tab:'clinical'}});
        return {data:{plan:{id:54,status:'active',agency_id:7,client_id:22,goals:[]}}};
      }
      return {data:{}};
    });
    try {
      await state.openRoutedTreatmentPlan();
      await flushPromises();
      expect(state.showPlanImportReview).toBe(true);
      expect(state.planDraftEditorId).toBe(54);
      expect(state.planDraftEditorMode).toBe('update');
    } finally {wrapper.unmount();}
  });


  it('fetches a saved working revision even when the active plan is cached',async()=>{
    const {wrapper,state,router}=await workspace();
    const plan={id:54,status:'active',client_id:22,agency_id:7,frequency:'Weekly',goals:[]};
    state.latestTreatmentPlan=plan;
    await router.replace({path:'/note-aid',query:{noteAid:'psychotherapy_plan',planId:'54',clientId:'22',agencyId:'7',revision:'1'}});await flushPromises();
    vi.mocked(api.get).mockImplementation(async url=>({data:url==='/medical-billing/treatment-plans/54'?{plan:{...plan,workingRevision:{id:55,status:'draft',frequency:'Monthly',goals:[]}}}:url==='/clients/22'?{id:22,agency_id:7}:{}}));
    state.showPlanImportReview=false;vi.mocked(api.get).mockClear();
    await state.openRoutedTreatmentPlan();await flushPromises();
    expect(api.get).toHaveBeenCalledWith('/medical-billing/treatment-plans/54',expect.anything());
    expect(state.planDraftInitialPlan.workingRevision.frequency).toBe('Monthly');expect(state.showPlanImportReview).toBe(true);wrapper.unmount();
  });
  it('keeps the generated note’s plan frequency and allows a clinician to add risk after generation', async () => {
    const { wrapper, state } = await workspace();
    state.selectedClientId = 22;
    state.selectedClient = { id: 22, agency_id: 7 };
    await flushPromises();
    state.noteWriterMode = 'narriva';
    state.sessionClinicalSessionId = 90;
    state.sessionAppointmentId = 190;
    state.draftId = 501;
    state.showActualSessionPicker = false;
    state.latestTreatmentPlan = { id: 45, prescribed_frequency: 'Monthly' };
    expect(state.notePrescribedFrequency).toBe('Monthly');
    state.outputObj = {
      sections: { Subjective: 'Saved session', Objective: 'Saved observation', Plan: 'Follow up' },
      meta: { generationReceipt: 'saved', model: 'synthetic-test', generatedPlanReference: { id: 44, prescribedFrequency: 'Weekly' } }
    };
    await nextTick();
    expect(state.notePrescribedFrequency).toBe('Weekly');
    expect(wrapper.find('.na-revision-field').exists()).toBe(false);
    const link = wrapper.get('.na-plan-fields__freq a');
    expect(link.attributes('target')).toBe('_blank');
    expect(link.attributes('href')).toContain('planId=45');
    const risk = wrapper.findAll('button').find(button => button.text() === 'Add risk assessment');
    await risk.trigger('click');
    expect(state.narrivaRiskIncluded).toBe(true);
    expect(wrapper.findComponent({ name: 'NoteAidStructuredChartPanel' }).props('includeRisk')).toBe(true);
    wrapper.unmount();
  });
  it('requires explicit confirmation to clear the generated output while retaining the narrative', async () => {
    const { wrapper, state } = await workspace();
    state.selectedClientId = 22;
    state.selectedClient = { id: 22, agency_id: 7 };
    await flushPromises();
    state.sessionClinicalSessionId = 90;
    state.sessionAppointmentId = 190;
    state.draftId = 501;
    state.noteWriterMode = 'narriva';
    state.inputText = 'Synthetic narrative stays available.';
    state.outputObj = { sections: { Subjective: 'Generated text' }, meta: {
      generationReceipt: 'saved', model: 'synthetic-test', generatedPlanReference: { id: 44, prescribedFrequency: 'Weekly' }
    } };
    state.requestedNotePlanId = 44;
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    vi.mocked(api.patch).mockClear();
    try {
      await state.clearGeneratedNoteForPlan();
      expect(api.patch).not.toHaveBeenCalled();
      expect(state.notePrescribedFrequency).toBe('Weekly');
      confirm.mockReturnValue(true);
      await state.clearGeneratedNoteForPlan();
      expect(api.patch).toHaveBeenCalledWith('/clinical-notes/drafts/501', expect.objectContaining({
        inputText: 'Synthetic narrative stays available.',
        outputJson: expect.objectContaining({ sections: {}, meta: expect.objectContaining({ selectedTreatmentPlanId: null }) })
      }), expect.any(Object));
      expect(state.outputObj).toBeNull();
      expect(state.generatedPlanReference).toBeNull();
      expect(state.inputText).toBe('Synthetic narrative stays available.');
    } finally {
      confirm.mockRestore();
      wrapper.unmount();
    }
  });

  it('reopens the saved plan version after a draft save instead of following the old launch ID', async () => {
    const {wrapper,state,router}=await workspace();
    await router.replace({path:'/note-aid',query:{noteAid:'psychotherapy_plan',planId:'54',clientId:'22',agencyId:'7'}});
    await flushPromises();
    await state.onPlanImportSaved({id:60,status:'draft'});
    await flushPromises();
    expect(router.currentRoute.value.query).toMatchObject({planId:'60',clientId:'22',agencyId:'7'});
    expect(state.approvalMessage).toContain('draft #60 saved');
    expect(vi.mocked(api.post).mock.calls.some(([path])=>path==='/medical-billing/treatment-plans')).toBe(false);
    wrapper.unmount();
  });

  it('opens session assessment evidence without needing an AI finding and preserves its saved typed selection', async () => {
    const { wrapper, state } = await workspace();
    state.selectedClientId = 22;
    state.selectedClient = { id: 22, agency_id: 7 };
    state.sessionClinicalSessionId = 318; state.sessionAppointmentId = 1318;
    await nextTick();
    expect(state.narrivaReview).toBeNull();
    expect(wrapper.find('narriva-assessment-evidence-stub').exists()).toBe(false);
    await wrapper.get('[data-testid="open-assessment-evidence"]').trigger('click');
    const evidence = wrapper.findComponent({ name: 'NarrivaAssessmentEvidence' });
    expect(evidence.exists()).toBe(true);
    expect(evidence.props()).toMatchObject({ clientId: 22, clinicalSessionId: 318 });
    evidence.vm.$emit('update:modelValue', [{ kind: 'session_material', id: 3 }]);
    await nextTick();
    expect(state.narrivaContext().assessmentEvidence).toEqual([{ kind: 'session_material', id: 3 }]);
    state.signedNoteViewerId = 98;
    await nextTick();
    expect(wrapper.find('[data-testid="open-assessment-evidence"]').exists()).toBe(false);
    expect(wrapper.findComponent({ name: 'NarrivaAssessmentEvidence' }).exists()).toBe(false);
    wrapper.unmount();
  });

  it('defaults to Manual, keeps source text across mode changes, and saves the chosen default per workspace', async () => {
    const { wrapper, state } = await workspace();
    expect(state.noteWriterMode).toBe('manual');
    expect(state.skipAiAid).toBe(true);
    state.inputText = 'Synthetic session narrative without identifying details.';
    state.noteWriterMode = 'narriva';
    await flushPromises();
    expect(state.inputText).toContain('Synthetic session narrative');
    expect(state.skipAiAid).toBe(false);
    await state.saveNarrivaDefault('narriva');
    expect(api.patch).toHaveBeenCalledWith('/narriva/preferences', {agencyId:7,defaultMode:'narriva'}, {skipGlobalLoading:true});
    expect(state.narrivaDefaultMode).toBe('narriva');
    expect(wrapper.find('.na-speak-stage').exists()).toBe(false);
    wrapper.unmount();
  });
  it('inherits the assigned encounter site and derives delivery without another routine selection, preserving saved edits',async()=>{
    const {wrapper,state}=await workspace();
    state.sessionLocationChoices=[{value:'Assigned office (POS 11)',name:'Assigned office',label:'Assigned office (POS 11)',serviceLocationId:8,billingOfficeLocationId:2,placeOfService:'11'}];
    state.inheritScheduledLocation({serviceLocationId:8,billingOfficeLocationId:2,placeOfService:'11',modality:'in_person'});
    expect(state.sessionLocationLabel).toBe('Assigned office (POS 11)');expect(state.narrivaContext().modality).toBe('in_person');
    state.sessionLocationModel={locationSelection:'__telehealth_video__',locationLabel:'Telehealth',placeOfService:'10',modality:'video',serviceLocationId:9,billingOfficeLocationId:2};
    state.inheritScheduledLocation({serviceLocationId:8,billingOfficeLocationId:2,placeOfService:'11',modality:'in_person'});
    expect(state.sessionLocationModel).toMatchObject({placeOfService:'10',modality:'video'});
    state.outputObj={sections:{Narrative:'Saved clinical evidence.'},meta:{sessionContext:{locationLabel:'Saved home visit',placeOfService:'12',serviceLocationId:12},narrivaContext:{modality:'in_person'}}};state.sessionLocationLabel='Saved home visit';state.sessionLocationChoices=[];
    expect(state.sessionLocationMetadata()).toMatchObject({placeOfService:'12',serviceLocationId:12});wrapper.unmount();
  });

  it('previews proposed replacements and applies them together only after the clinician accepts', async () => {
    const {wrapper,state}=await workspace();
    state.selectedClientId=72;state.selectedClient={id:72,agency_id:7,full_name:'Synthetic Identifyingname'};
    await flushPromises();
    state.inputText='Synthetic Identifyingname practiced grounding.';
    state.sessionPresentingProblemOverride='Synthetic Identifyingname reports worry.';
    state.generateError='Previous privacy error';
    api.post.mockImplementation(async (url,body)=>({data:{fields:Object.fromEntries(Object.entries(body.fields).map(([key,value])=>[key,value.replaceAll('Synthetic Identifyingname','Client')])),changed:true}}));
    try{
      expect(await state.scrubCurrentNoteText()).toBe(false);
      expect(state.inputText).toBe('Synthetic Identifyingname practiced grounding.');
      expect(state.privacyProposal.changes).toHaveLength(2);
      expect(state.applyPrivacyProposal()).toBe(true);
      expect(state.inputText).toBe('Client practiced grounding.');
      expect(state.chartPresentingProblem).toBe('Client reports worry.');
      expect(state.generateError).toBe('');
      expect(state.privacyNotice).toContain('replaced');
      expect(api.post.mock.calls.some(([url])=>url==='/medical-billing/clients/72/clinical-context')).toBe(false);
    }finally{wrapper.unmount();}
  });

  it('loads dialogue from the completed recording on request and guards concurrent narrative edits', async () => {
    const { wrapper, state } = await workspace('psychotherapy', { query:{ recordingId:'100' } });
    try {
      state.selectedClientId=72; state.sessionClinicalSessionId=20; state.noteWriterMode='narriva';
      await flushPromises();
      state.inputText='Recorder summary.'; await nextTick();
      let release;
      const transcript='Provider: What other explanation fits?\nClient: It could have been a coincidence.';
      api.get.mockImplementation(async (_url, options) => options?.params?.source === 'transcript'
        ? await new Promise(resolve => { release=()=>resolve({data:{source:'transcript',recordingId:100,narrative:transcript}}); })
        : {data:{}});
      const reading=state.useFullRecordingTranscript();
      await vi.waitFor(()=>expect(release).toBeTypeOf('function'));
      state.inputText='New clinician detail.'; release(); await reading;
      expect(state.inputText).toBe('New clinician detail.');
      expect(state.narrivaRecordingError).toContain('changed');
      const retry=state.useFullRecordingTranscript(); release(); await retry;
      expect(state.inputText).toBe(transcript);
      expect(api.get.mock.calls.some(([url,opts])=>url==='/session-recordings/session/100/narrative' && opts?.params?.source==='transcript')).toBe(true);
    } finally { wrapper.unmount(); }
  });

  it('adds a tentative technique only on clinician choice and preserves existing intervention edits', async () => {
    const {wrapper,state}=await workspace();
    state.outputObj={sections:{Interventions:'Grounding'},meta:{progressEvidence:{version:1,entries:[],suggestions:[{label:'Guided discovery',citations:[{source:'Session Narrative',line:2,quote:'What else could explain it?'}]}]}}};
    const suggestion=state.outputObj.meta.progressEvidence.suggestions[0];
    state.sectionOverrides.Interventions='Grounding, reflection';
    expect(state.sectionOverrides.Interventions).not.toContain('Guided discovery');
    state.addInferredTechnique(suggestion);
    expect(state.sectionOverrides.Interventions).toBe('Grounding, reflection, Guided discovery');
    state.addInferredTechnique(suggestion);
    expect(state.canAddInferredTechnique(suggestion)).toBe(false);
    expect(state.sectionOverrides.Interventions).toBe('Grounding, reflection, Guided discovery');wrapper.unmount();
  });

  it('preserves text edited while privacy inspection is running', async () => {
    const {wrapper,state}=await workspace();state.selectedClientId=72;await flushPromises();
    state.inputText='Original account of care.';let finish;
    api.post.mockImplementation(async()=>await new Promise(resolve=>{finish=resolve;}));
    try{
      const scrubbing=state.scrubCurrentNoteText();await vi.waitFor(()=>expect(finish).toBeTypeOf('function'));
      state.inputText='New clinician text.';finish({data:{fields:{narrative:'Client'},changed:true}});
      expect(await scrubbing).toBe(false);expect(state.inputText).toBe('New clinician text.');
      expect(state.generateError).toContain('changed during privacy');
    }finally{wrapper.unmount();}
  });

  it('saves a selected underlying clinical service without changing Pro Bono funding',async()=>{
    const {wrapper,state}=await workspace();state.sessionClinicalSessionId=90;state.sessionAppointmentId=190;state.eligibleServiceCodes=['90834','PRO-BONO SERVICE','99051'];state.otherServiceCode='PRO-BONO SERVICE';state.selectedServiceCode='__other__';state.inputText='An actual intervention and response were documented.';state.outputObj={sections:{Narrative:'Documented clinical session.'},meta:{}};state.narrivaUnderlyingServiceCode='90834';await nextTick();expect(state.narrivaUnderlyingOptions.map(item=>item.code)).toEqual(['90834']);vi.mocked(api.post).mockImplementation(async()=>({data:{draft:{id:66, draftRevision: 'synthetic-ack-revision'}}}));await state.autosave();const saved=vi.mocked(api.post).mock.calls.find(([url])=>url==='/clinical-notes/drafts');expect(saved).toBeTruthy();expect(saved[1]).toMatchObject({serviceCode:'PRO-BONO SERVICE',outputJson:{meta:{underlyingServiceCode:'90834',narrivaContext:{underlyingServiceCode:'90834'}}}});state.onNarrivaFindingAction({checkId:'service_code',finding:{action:'clinical_service'}});await nextTick();expect(state.configExpanded).toBe(true);expect(state.noteWizardStep).toBe(1);expect(state.actualServiceCode).toBe('PRO-BONO SERVICE');expect(state.narrivaUnderlyingServiceCode).toBe('90834');expect(vi.mocked(api.post).mock.calls.some(([url])=>url.endsWith('/service'))).toBe(false);wrapper.unmount();
  });

  it('saves and reloads an H0004 structured-only draft without inventing narrative or switching to psychotherapy',async()=>{
    const {wrapper,state}=await workspace('h0004_note');
    state.sessionClinicalSessionId=90;state.sessionAppointmentId=190;state.selectedClientId=202;state.selectedClient={id:202,agency_id:7,client_type:'clinical'};state.eligibleServiceCodes=['H0004'];state.selectedServiceCode='H0004';state.sessionDurationMinutes=60;state.inputText='';state.outputObj=null;
    vi.mocked(api.get).mockImplementation(async url=>({data:url==='/clients/202'?{id:202,agency_id:7,client_type:'clinical'}:{}}));
    await flushPromises();vi.mocked(api.post).mockClear();await state.autosave();expect(vi.mocked(api.post).mock.calls.some(([url])=>url==='/clinical-notes/drafts')).toBe(false);
    state.chartMedications.commentsHtml='Synthetic QA structured-only persistence check.';
    vi.mocked(api.post).mockImplementation(async()=>({data:{draft:{id:66, draftRevision: 'synthetic-ack-revision',updated_at:'2026-11-12T10:00:00Z'}}}));
    await state.saveDraftNow();const call=vi.mocked(api.post).mock.calls.find(([url])=>url==='/clinical-notes/drafts');expect(call).toBeTruthy();
    const payload=JSON.parse(JSON.stringify(call[1]));expect(payload.serviceCode).toBe('H0004');expect(payload.outputJson.meta.billingPrimaryUnits).toBe(4);expect(payload.outputJson.meta.structuredChart.medications.commentsHtml).toContain('structured-only');expect(payload.attendanceIntent).toBeUndefined();
    await state.loadDraftIntoWorkspace({id:66,client_id:202,agency_id:7,service_code:'H0004',output_json:payload.outputJson,input_text:''});await flushPromises();
    expect(state.actualServiceCode).toBe('H0004');expect(state.billingPrimaryUnits).toBe(4);expect(state.skipMentalStatusExam).toBe(true);expect(state.chartMedications.commentsHtml).toBe('Synthetic QA structured-only persistence check.');expect(state.inputText).toBe('');wrapper.unmount();
  });

  it('requires explicit confirmation before changing the linked encounter service',async()=>{
    const {wrapper,state}=await workspace();state.inputText='Synthetic crisis documentation.';state.sessionClinicalSessionId=82;await nextTick();state.narrivaServiceSnapshot={id:82,serviceCode:'90834'};state.otherServiceCode='H2011';state.selectedServiceCode='__other__';await nextTick();expect(state.narrivaServicePending).toBe(true);vi.mocked(api.post).mockClear();await state.saveDraftNow();expect(api.post).not.toHaveBeenCalled();state.narrivaServiceReason='The unscheduled crisis required immediate intervention.';vi.mocked(api.post).mockImplementation(async url=>({data:url.endsWith('/service')?{session:{id:82,serviceCode:'H2011'},serviceCode:'H2011'}:{draft:{id:66, draftRevision: 'synthetic-ack-revision'}}}));await state.confirmNarrivaService();expect(api.post).toHaveBeenCalledWith('/narriva/sessions/82/service',expect.objectContaining({agencyId:7,serviceCode:'H2011',expectedOldServiceCode:'90834',confirmed:true,justification:'The unscheduled crisis required immediate intervention.'}),{skipGlobalLoading:true});expect(state.narrivaServicePending).toBe(false);wrapper.unmount();
  });

  it('rehydrates a pending encounter confirmation without automatically submitting it',async()=>{
    const {wrapper,state}=await workspace();const pending={expectedOldServiceCode:'90834',serviceCode:'H2011',justification:'Original crisis documentation confirmation.'};vi.mocked(api.get).mockImplementation(async url=>({data:url.endsWith('/narriva/sessions/82/service')?{session:{id:82,serviceCode:'H2011',pendingServiceChange:true},serviceCode:'H2011',pendingServiceChange:true,pendingConfirmation:pending}:{}}));state.sessionClinicalSessionId=82;await flushPromises();expect(state.narrivaPendingConfirmation).toEqual(pending);expect(state.narrivaServiceReason).toBe(pending.justification);expect(state.narrivaServicePending).toBe(true);expect(vi.mocked(api.post).mock.calls.some(([url])=>url.endsWith('/service'))).toBe(false);vi.mocked(api.post).mockImplementation(async url=>({data:url.endsWith('/service')?{session:{id:82,serviceCode:'H2011'},serviceCode:'H2011'}:{draft:{id:61, draftRevision: 'synthetic-ack-revision'}}}));await state.confirmNarrivaService();expect(api.post).toHaveBeenCalledWith('/narriva/sessions/82/service',expect.objectContaining({expectedOldServiceCode:'90834',serviceCode:'H2011',justification:pending.justification,confirmed:true}),{skipGlobalLoading:true});wrapper.unmount();
  });

  it('keeps the legacy guidance aid on the explicit service without asking AI to choose a billed code',async()=>{
    const {wrapper,state}=await workspace('code_decider');state.sessionClinicalSessionId=90;state.sessionAppointmentId=190;state.noteWriterMode='narriva';await nextTick();state.selectedServiceCode='90837';state.initials='SYN';state.dateOfService='2026-11-06';state.inputText='Synthetic intervention and response.';await nextTick();expect(state.generateBlockedReason).toBe('');expect(state.generateDisabled).toBe(false);vi.mocked(api.post).mockImplementation(async (url,body)=>({data:url==='/clinical-notes/scrub-input'?{fields:body.fields,changed:false}:url==='/clinical-notes/generate'?{outputJson:{sections:{Narrative:'Synthetic generated note.'}}}:{}}));state.narrivaReview={id:404,phase:'pre_generation',status:'passed',draftApprovalToken:'review-404'};state.narrivaDraftApproval={token:'review-404',sections:['Narrative']};await state.generateNote();const request=vi.mocked(api.post).mock.calls.find(([url])=>url==='/clinical-notes/generate');expect(request).toBeTruthy();expect(request[1].get('preflightReviewId')).toBe('404');expect(request[1].get('autoSelectCode')).toBe('false');expect(request[1].get('serviceCode')).toBe('90837');expect(request[1].get('toolId')).toBeNull();wrapper.unmount();
  });

  it('generates Pro Bono documentation from the explicitly chosen clinical service while retaining its funding code',async()=>{
    const {wrapper,state}=await workspace('code_decider');state.sessionClinicalSessionId=90;state.sessionAppointmentId=190;state.noteWriterMode='narriva';await nextTick();state.otherServiceCode='PRO-BONO SERVICE';state.selectedServiceCode='__other__';state.narrivaUnderlyingServiceCode='90837';state.initials='SYN';state.dateOfService='2026-11-06';state.inputText='Synthetic intervention and response.';await nextTick();vi.mocked(api.post).mockImplementation(async (url,body)=>({data:url==='/clinical-notes/scrub-input'?{fields:body.fields,changed:false}:url==='/clinical-notes/generate'?{outputJson:{sections:{Narrative:'Synthetic generated note.'}}}:{}}));state.narrivaReview={id:405,phase:'pre_generation',status:'passed',draftApprovalToken:'review-405'};state.narrivaDraftApproval={token:'review-405',sections:['Narrative']};await state.generateNote();const request=vi.mocked(api.post).mock.calls.find(([url])=>url==='/clinical-notes/generate');expect(request).toBeTruthy();expect(request[1].get('preflightReviewId')).toBe('405');expect(request[1].get('serviceCode')).toBe('PRO-BONO SERVICE');expect(request[1].get('underlyingServiceCode')).toBe('90837');expect(request[1].get('autoSelectCode')).toBe('false');wrapper.unmount();
  });

  it('persists inline clinical context for the note, rechecks it, and restores it without changing the plan', async () => {
    const { wrapper, state } = await workspace('psychotherapy');
    const plan = { id: 10, agency_id: 7, client_id: 202, status: 'active', effective_date: '2026-10-20', presenting_problem: 'The plan concern remains unchanged.', goals: [] };
    const existingDiagnosis = { id: 14, icd10_code: 'F43.9', description: 'Existing diagnosis', justification: 'Existing provider justification.', is_primary: 1 };
    vi.mocked(api.get).mockImplementation(async url => ({ data: url === '/clients/202' ? { id: 202, agency_id: 7, client_type: 'clinical' } : url.endsWith('/chart') ? { latestPlan: plan, plans: [plan], diagnoses: [existingDiagnosis] } : {} }));
    state.selectedClientId = 202; state.selectedClient = { id: 202, agency_id: 7, client_type: 'clinical' };
    state.sessionClinicalSessionId = 90; state.sessionAppointmentId = 190; state.dateOfService = '2026-11-06';
    await flushPromises();
    state.latestTreatmentPlan = plan; state.chartDiagnoses = [existingDiagnosis]; state.inputText = 'The clinician documented the actual intervention and response.';
    await state.applyNarrivaInlineUpdate({ presentingProblem: 'Recent worry interferes with sleep and school participation.' });
    await state.applyNarrivaInlineUpdate({ diagnosis: { icd10_code: 'F41.1', description: 'Generalized anxiety disorder', justification: 'Provider confirmed duration, symptoms and functional impact.' } });
    vi.mocked(api.post).mockImplementation(async (url,body) => ({ data: url === '/clinical-notes/scrub-input'?{fields:body.fields,changed:false}:url === '/narriva/reviews' ? { review: { id: 72, phase: 'pre_generation', status: 'passed' } } : { draft: { id: 66, draftRevision: 'synthetic-ack-revision', updated_at: '2026-11-06T12:00:00Z' } } }));
    await state.saveDraftNow();
    const saved = vi.mocked(api.post).mock.calls.find(([url]) => url === '/clinical-notes/drafts')[1];
    expect(saved.outputJson.meta.narrivaContext).toMatchObject({ presentingProblem: 'Recent worry interferes with sleep and school participation.', presentingProblemOverride: 'Recent worry interferes with sleep and school participation.' });
    expect(saved.outputJson.meta.structuredChart.diagnoses.map(row => row.icd10_code)).toEqual(['F43.9', 'F41.1']);
    expect(saved.outputJson.meta.structuredChart.diagnosticJustification).toContain('Provider confirmed duration');
    expect(state.latestTreatmentPlan.presenting_problem).toBe('The plan concern remains unchanged.');
    await state.runNarrivaChecks({ phase: 'pre_generation' });
    expect(vi.mocked(api.post).mock.calls.find(([url]) => url === '/narriva/reviews')[1]).toMatchObject({ draftId: 66, phase: 'pre_generation' });
    await state.loadDraftIntoWorkspace({ id: 66, client_id: 202, agency_id: 7, clinical_session_id: 90, service_code: '90834', input_text: saved.inputText, output_json: saved.outputJson });
    await flushPromises();
    expect(state.chartPresentingProblem).toBe('Recent worry interferes with sleep and school participation.');
    expect(state.chartDiagnoses.map(row => row.icd10_code)).toEqual(['F43.9', 'F41.1']);
    state.resetClientClinicalContext(); expect(state.sessionPresentingProblemOverride).toBeNull();
    wrapper.unmount();
  });

  it('limits inline diagnosis authorship to the existing service and credential policy', async () => {
    const { wrapper, state } = await workspace('h0031_additional');
    state.derivedTier = 'bachelors';
    state.chartDiagnoses = [{ id: 14, icd10_code: 'F43.9', justification: 'An authorized existing diagnosis remains on file.' }];
    await nextTick();
    await state.applyNarrivaInlineUpdate({ diagnosis: { icd10_code: 'F41.1', description: 'Generalized anxiety disorder', justification: 'This attempted new F diagnosis must not be authored here.' } });
    expect(state.chartDiagnoses.map(row => row.icd10_code)).toEqual(['F43.9']);
    await state.applyNarrivaInlineUpdate({ diagnosis: { icd10_code: 'Z63.9', description: 'Problem related to primary support group', justification: 'Provider documented the support concern and its impact.' } });
    expect(state.chartDiagnoses.map(row => row.icd10_code)).toEqual(['F43.9', 'Z63.9']);
    state.selectedAidId = 'h0004_note'; await nextTick();
    await state.applyNarrivaInlineUpdate({ diagnosis: { icd10_code: 'Z60.9', description: 'Social environment concern', justification: 'A chart-only service must not author a new diagnosis.' } });
    expect(state.chartDiagnoses.map(row => row.icd10_code)).toEqual(['F43.9', 'Z63.9']);
    wrapper.unmount();
  });

  it.each(['narrative', 'participants', 'consent'])('preserves current %s edits when an older generation finishes', async (changedField) => {
    const { wrapper, state } = await workspace('code_decider');
    state.sessionClinicalSessionId = 90; state.sessionAppointmentId = 190; state.noteWriterMode = 'narriva';
    await nextTick();
    state.selectedServiceCode = '90837'; state.initials = 'SYN'; state.dateOfService = '2026-11-06';
    state.inputText = 'Original synthetic account of the intervention and response.';
    state.narrivaConsentConfirmed = true;
    state.outputObj = { sections: { Narrative: 'Previously reviewed synthetic note.' }, meta: { manualSections: true } };
    await nextTick();
    state.narrivaReview = { id: 408, phase: 'pre_generation', status: 'passed', draftApprovalToken: 'review-408' };
    state.narrivaDraftApproval = { token: 'review-408', sections: ['Narrative'] };
    let finish;
    vi.mocked(api.post).mockImplementation(async (url,body) => url === '/clinical-notes/scrub-input'?{data:{fields:body.fields,changed:false}}:url === '/clinical-notes/generate'
      ? await new Promise(resolve => { finish = resolve; }) : { data: {} });
    const generating = state.generateNote();
    await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
    if (changedField === 'narrative') state.inputText = 'New clinician content entered while the writer was running.';
    if (changedField === 'participants') { state.sessionParticipants = 'Client and Others'; state.sessionParticipantsDetail = 'Mother'; }
    if (changedField === 'consent') state.narrivaConsentConfirmed = false;
    await nextTick();
    finish({ data: { outputJson: { sections: { Narrative: 'Stale output from the original content.' } }, draftId: 61 } });
    await generating; await flushPromises();
    expect(state.outputObj.sections.Narrative).toBe('Previously reviewed synthetic note.');
    expect(state.generateError).toContain('changed while generating');
    expect(state.narrivaReview).toBeNull();
    expect(vi.mocked(api.post).mock.calls.some(([url]) => url === '/narriva/reviews')).toBe(false);
    if (changedField === 'narrative') expect(state.inputText).toContain('New clinician content');
    if (changedField === 'participants') expect(state.sessionParticipantsDetail).toBe('Mother');
    if (changedField === 'consent') expect(state.narrivaConsentConfirmed).toBe(false);
    wrapper.unmount();
  });

  it('cannot reintroduce morning, unverified or Pro Bono99051 through a toggle or schedule-seeded merge',async()=>{
    const {wrapper,state}=await workspace();state.sessionSourceTimezone='America/Denver';state.sessionScheduledStart='2026-11-09T14:30:00Z';state.scheduleSeededAddonCodes=['90785','99051'];state.includeAfterHours99051=true;await nextTick();state.applyBillingRulesForCurrentSession();expect(state.includeAfterHours99051).toBe(false);expect(state.billingAddons).toContainEqual({code:'90785',units:1});expect(state.billingAddons.some(item=>item.code==='99051')).toBe(false);expect(state.noteAidAddonMenuOptions.some(item=>item.code==='99051')).toBe(false);state.toggleManualAddonCode('99051');expect(state.includeAfterHours99051).toBe(false);
    state.sessionScheduledStart='2026-11-07T19:00:00Z';state.sessionSourceTimezone='';state.includeAfterHours99051=true;await nextTick();state.applyBillingRulesForCurrentSession();expect(state.billingAddons.some(item=>item.code==='99051')).toBe(false);
    state.sessionSourceTimezone='America/New_York';state.sessionScheduledStart='2026-11-09T22:00:00Z';await nextTick();state.applyBillingRulesForCurrentSession();expect(state.includeAfterHours99051).toBe(true);expect(state.billingAddons).toContainEqual({code:'99051',units:1});expect(state.showAfterHours99051Option).toBe(true);
    state.otherServiceCode='PRO-BONO SERVICE';state.selectedServiceCode='__other__';await nextTick();state.applyBillingRulesForCurrentSession();expect(state.includeAfterHours99051).toBe(false);expect(state.billingAddons.some(item=>item.code==='99051')).toBe(false);expect(state.showAfterHours99051Option).toBe(false);wrapper.unmount();
  });

  it('opens the dashboard notes landing page with the same AuricWell frame as a clinical client record', async () => {
    const { wrapper, state } = await workspace('', { realFrame: true });
    try {
      expect(state.selectedClient).toBeFalsy();
      expect(state.selectedAidId).toBe('');
      expect(wrapper.find('[data-workspace="auricwell"]').exists()).toBe(true);
      expect(wrapper.find('.clinical-workspace__product').text()).toContain('AuricWell');
      expect(wrapper.find('.clinical-workspace__tenant').text()).toBe('ITSCO');
      expect(wrapper.find('.clinical-workspace__back').text()).toContain('Back to app');
      expect(clinicalWorkspaceActive.value).toBe(true);

      // Changing to a tutoring note keeps the editor available and restores tenant chrome.
      state.selectedAidId = 'tpt_note';
      await nextTick();
      expect(state.canUseTool).toBe(true);
      expect(wrapper.find('[data-workspace="auricwell"]').exists()).toBe(false);
      expect(clinicalWorkspaceActive.value).toBe(false);
      state.selectedAidId = '';
      await nextTick();
      expect(clinicalWorkspaceActive.value).toBe(true);
    } finally {
      wrapper.unmount();
    }
    expect(clinicalWorkspaceActive.value).toBe(false);
  });

  it('keeps learning clients and tutoring aids tenant branded without disabling documentation', async () => {
    const { wrapper, state } = await workspace();
    state.selectedClient = { id: 71, client_type: 'learning' };
    await nextTick();
    expect(state.canUseTool).toBe(true);
    expect(state.clinicalWorkspaceBranding).toBe(false);
    state.selectedClient = { id: 72, client_type: 'clinical' };
    await nextTick();
    expect(state.clinicalWorkspaceBranding).toBe(true);
    state.selectedAidId = 'tpt_note';
    await nextTick();
    expect(state.clinicalWorkspaceBranding).toBe(false);
    expect(state.canUseTool).toBe(true);
    wrapper.unmount();
  });

  it('loads provider-scoped billing locations and preserves their IDs in the draft context', async () => {
    const { wrapper, state } = await workspace();
    state.sessionLocationLabel = 'Office';
    vi.mocked(api.get).mockResolvedValue({ data: { choices: [{ value: 'service:25', label: 'Assigned office (POS 11) — 100 Test St', aliases: ['Office'], serviceLocationId: 25, billingOfficeLocationId: 6, placeOfService: '11', address: '100 Test St' }] } });
    await state.loadSessionLocationChoices(7);
    expect(api.get).toHaveBeenLastCalledWith('/medical-billing/service-locations', { params: { agencyId: 7, forNoteAid: 1 }, skipGlobalLoading: true });
    expect(state.sessionLocationLabel).toBe('Assigned office (POS 11) — 100 Test St');
    expect(state.sessionLocationMetadata()).toMatchObject({ serviceLocationId: 25, billingOfficeLocationId: 6, placeOfService: '11', serviceAddress: '100 Test St' });
    wrapper.unmount();
  });

  it('ignores stale location responses after switching tenants', async () => {
    const { wrapper, state } = await workspace();
    let resolveOld;
    vi.mocked(api.get).mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve; }))
      .mockResolvedValueOnce({ data: { choices: [{ label: 'New tenant office', serviceLocationId: 42 }] } });
    const old = state.loadSessionLocationChoices(7);
    await state.loadSessionLocationChoices(8);
    resolveOld({ data: { choices: [{ label: 'Old tenant office' }] } });
    await old;
    expect(state.sessionLocationChoices.map(c => c.label)).toEqual(['New tenant office']);
    wrapper.unmount();
  });

  it('waits for a linked appointment before choosing a default duration', async () => {
    const {wrapper,state}=await workspace('psychotherapy');
    try {
      state.sessionClinicalSessionId=276;state.sessionDurationMinutes=null;
      state.sessionScheduledStart='';state.sessionScheduledEnd='';
      state.applySessionTimingDefaults();expect(state.sessionDurationMinutes).toBeNull();
      state.sessionScheduledStart='2026-11-10T18:30:00Z';state.sessionScheduledEnd='2026-11-10T19:00:00Z';state.sessionSourceTimezone='America/Denver';
      state.applySessionTimingDefaults();expect(state.sessionDurationMinutes).toBe(30);expect(state.sessionEndTimeLocal).toBe('12:00');
    } finally {wrapper.unmount();}
  });

  it('loads exact appointment timing in its saved timezone and preserves documented times', async () => {
    const { wrapper, state } = await workspace('90791_intake_plan');
    try {
      state.selectedServiceCode = '90791';
      state.sessionDurationMinutes = 60;
      state.draftId = 296;
      state.sessionClinicalSessionId = 192;
      state.sessionStartTimeLocal = '';
      state.sessionEndTimeLocal = '';
      state.onDraftAppointmentContext({ draftId: 296, clinicalSessionId: 192, appointmentId: 114,
        startAt: '2026-11-01 17:00:00', endAt: '2026-11-01 18:00:00', sourceTimezone: 'America/Denver', locationLabel: 'Telehealth' });
      expect(state.sessionAppointmentId).toBe(114);
      expect(state.sessionSourceTimezone).toBe('America/Denver');
      expect(state.sessionStartTimeLocal).toBe('10:00');
      expect(state.sessionEndTimeLocal).toBe('11:00');
      state.sessionStartTimeLocal = '10:05';
      state.onDraftAppointmentContext({ draftId: 296, clinicalSessionId: 192, appointmentId: 114,
        startAt: '2026-11-01T17:00:00Z', endAt: '2026-11-01T18:00:00Z', sourceTimezone: 'America/Denver' });
      expect(state.sessionStartTimeLocal).toBe('10:05');
      state.onDraftAppointmentContext({ draftId: 999, clinicalSessionId: 999, appointmentId: 777, sourceTimezone: 'America/New_York' });
      expect(state.sessionAppointmentId).toBe(114);
      expect(state.sessionSourceTimezone).toBe('America/Denver');
    } finally { wrapper.unmount(); }
  });

  it('opens booked work with its exact session and appointment without bootstrapping another encounter', async () => {
    const {wrapper,state}=await workspace('90791_intake_plan');
    try {
      const item={id:'booked_session_214',agencyId:7,clientId:2104,clientName:'Example client',clinicalSessionId:214,appointmentId:132,
        officeEventId:40,serviceCode:'90791',noteKind:'intake',date:'2026-09-05',timeLabel:'2:30 PM',sourceTimezone:'America/Denver',
        scheduledStart:'2026-09-05T20:30:00Z',scheduledEnd:'2026-09-05T21:30:00Z',durationMinutes:60,status:'not_started'};
      state.workQueueItems=[item];
      await state.activateWorkQueueItem(item);await flushPromises();
      expect(state.sessionClinicalSessionId).toBe(214);
      expect(state.sessionAppointmentId).toBe(132);
      expect(state.sessionSourceTimezone).toBe('America/Denver');
      expect(state.sessionStartTimeLocal).toBe('14:30');
      expect(api.post.mock.calls.some(([url])=>url==='/clinical-data/sessions/bootstrap')).toBe(false);
    } finally {wrapper.unmount();}
  });

  it('opens the actual-session chooser from the landing action without a library New note action', async () => {
    const { wrapper, state } = await workspace('');
    try {
      const library = wrapper.findComponent({ name: 'ClinicalNoteLibrarySidebar' });
      expect(library.props('allowCreate')).toBe(false);
      await state.beginCreateNote();
      await nextTick();
      expect(wrapper.findComponent({ name: 'NoteAidDocumentationQueue' }).props('sessionOnly')).toBe(true);
      expect(wrapper.findComponent({ name: 'NoteAidLibraryPanel' }).exists()).toBe(false);
      state.cancelActualSessionPicker();
      await nextTick();
      library.vm.$emit('new');
      await nextTick();
      expect(state.showActualSessionPicker).toBe(false);
      expect(wrapper.findComponent({ name: 'NoteAidDocumentationQueue' }).exists()).toBe(false);
    } finally { wrapper.unmount(); }
  });

  it('opens a real H0004 session with a collapsed writer choice and three available methods', async () => {
    const { wrapper, state } = await workspace('', { realWriterChooser: true });
    try {
      await state.beginCreateNote();
      await state.onDocumentationQueueSelect({ clinicalSessionId: 214, officeEventId: 40, agencyId: 7, clientId: 2104,
        clientName: 'Synthetic client', providerUserId: 501, serviceCode: 'H0004', dateOfService: '2026-11-15', noteStatus: 'none' });
      await flushPromises();
      expect(state.sessionClinicalSessionId).toBe(214);
      expect(state.sessionOfficeEventId).toBe(40);
      expect(state.selectedAidId).toBe('h0004_note');
      expect(state.needsActualProgressSession).toBe(false);
      expect(wrapper.findComponent({ name: 'NarrivaModeChooser' }).exists()).toBe(true);
      expect(wrapper.find('.narriva-modes__options').exists()).toBe(false);
      await wrapper.get('.narriva-modes__summary button').trigger('click');
      const writers = wrapper.find('.narriva-modes__options');
      expect(writers.findAll('button')).toHaveLength(3);
      expect(writers.text()).toContain('Manual writer');
      expect(writers.text()).toContain('Narriva');
      expect(writers.text()).toContain('Smart Notes');
      expect(writers.findAll('button').every(button => button.attributes('disabled') === undefined)).toBe(true);
      expect(wrapper.findComponent({ name: 'TherapyNotesQuickGenerator' }).exists()).toBe(false);
      expect(wrapper.find('.na-start-generator').exists()).toBe(false);
      expect(api.post.mock.calls.some(([url]) => url === '/clinical-data/sessions/bootstrap')).toBe(false);
      expect(api.post).toHaveBeenCalledWith('/clinical-notes/drafts', expect.objectContaining({ clinicalSessionId: 214, officeEventId: 40, serviceCode: 'H0004' }), expect.any(Object));
    } finally { wrapper.unmount(); }
  });

  it('loads the signed assessment-first plan and its ratings into the same office session without an intake', async () => {
    const { wrapper, state, router } = await workspace('');
    let plan;
    vi.mocked(api.get).mockImplementation(async url => ({ data: url === '/medical-billing/clients/2104/chart'
      ? { plans: plan ? [plan] : [], latestPlan: plan || null, intakeNotes: [], treatmentPlanIntakeStatus: 'none' } : {} }));
    try {
      await state.onDocumentationQueueSelect({
        clinicalSessionId: 214, officeEventId: 40, agencyId: 7, clientId: 2104, providerUserId: 501,
        clientName: 'Synthetic client', serviceCode: '90834', dateOfService: '2026-11-30', noteStatus: 'none'
      });
      await flushPromises();
      expect(wrapper.text()).not.toContain('Review imported intake and treatment plan');
      const create = wrapper.findAll('button').find(button => button.text() === 'Create treatment plan');
      expect(create?.isVisible()).toBe(true);
      await create.trigger('click');
      await flushPromises();
      const editor = wrapper.getComponent({ name: 'NoteAidTreatmentPlanImportReview' });
      expect(editor.props()).toMatchObject({ guidedImportReview: false, intakeStatus: 'none', clientId: 2104 });
      plan = { id: 45, agency_id: 7, client_id: 2104, created_by_user_id: 501, status: 'active', providerApproved: true,
        effective_date: '2026-11-29', source_tool_id: 'note_aid_assessment_first',
        goals: [{ id: 12, goal_text: 'Assess the reported concern', objectives: [
          { id: 13, objective_text: 'Record the client’s baseline rating', scale_start: 2, scale_target: 5 }
        ] }] };
      editor.vm.$emit('saved', plan, { finalized: true, approval: { providerApproved: true, ready: true, supervisorRequired: false } });
      await flushPromises();
      expect(router.currentRoute.value.path).toBe('/note-aid');
      expect(state.sessionClinicalSessionId).toBe(214);
      expect(state.activeTreatmentGoals).toEqual(expect.arrayContaining([expect.objectContaining({
        id: 12, objectives: expect.arrayContaining([expect.objectContaining({ id: 13 })])
      })]));
      expect(state.showObjectiveRatings).toBe(true);
    } finally { wrapper.unmount(); }
  });

  it.each(['in_person','video'])('offers the imported-plan review for %s even without an unfinished intake',async modality=>{
    const {wrapper,state,router}=await workspace('');
    const plan={id:45,agency_id:7,client_id:2104,status:'draft',source_tool_id:'client_records_import:sample',goals:[]};
    api.get.mockImplementation(async url=>({data:url==='/medical-billing/clients/2104/chart'?{plans:[plan],latestPlan:plan,intakeNotes:[]}:url==='/medical-billing/treatment-plans/45'?{plan}:{}}));
    try{
      await state.onDocumentationQueueSelect({clinicalSessionId:214,officeEventId:40,agencyId:7,clientId:2104,providerUserId:501,clientName:'Synthetic Client',serviceCode:'90834',dateOfService:'2026-11-30',noteStatus:'none',modality});
      await flushPromises();
      const review=wrapper.findAll('button').find(button=>button.text()==='Review imported treatment plan');
      expect(review?.isVisible()).toBe(true);await review.trigger('click');await flushPromises();
      expect(router.currentRoute.value.path).toBe('/note-aid');expect(router.currentRoute.value.query).toMatchObject({planId:'45',launchIntent:'update_treatment_plan'});
      expect(Number(JSON.parse(router.currentRoute.value.query.resumeSession).clinicalSessionId)).toBe(214);
    }finally{wrapper.unmount();}
  });

  it('uses a pending signed plan and keeps the objectives on chart reload',async()=>{
    const {wrapper,state}=await workspace('');
    const plan={id:45,agency_id:7,client_id:2104,created_by_user_id:501,status:'draft',providerApproved:true,
      effective_date:'2026-12-03',title:'Signed plan',goals:[{id:90,goal_text:'Coping skills',objectives:[{id:901,objective_text:'Practice a skill'}]}]};
    api.get.mockImplementation(async url=>({data:url==='/medical-billing/clients/2104/chart'
      ?{plans:[plan],documentationPlans:[plan],latestPlan:plan,treatmentPlanRenewalPolicy:{requireApprovedPlanForNotes:false}}
      :{}}));
    try {
      await state.onDocumentationQueueSelect({clinicalSessionId:214,officeEventId:40,agencyId:7,clientId:2104,
        providerUserId:501,clientName:'Synthetic Client',serviceCode:'90834',dateOfService:'2026-12-02',noteStatus:'none'});
      await flushPromises();
      const use=wrapper.findAll('label').find(label=>label.text().includes('Use Signed plan for this note'));
      expect(use.exists()).toBe(true);
      expect(state.progressPlanBlocksWriting).toBe(true);
      await use.get('input').setValue(true);await flushPromises();
      expect(state.progressPlanBlocksWriting).toBe(false);
      expect(state.showObjectiveRatings).toBe(true);
      expect(state.requestedNotePlanId).toBe(45);
      expect(state.activeTreatmentGoals[0].objectives[0].id).toBe(901);
      await state.loadClientTreatmentPlan(2104);await flushPromises();
      expect(state.usingPendingTreatmentPlan).toBe(true);
      expect(state.activeTreatmentGoals[0].objectives[0].id).toBe(901);
      expect(wrapper.text()).toContain('Awaiting supervisor approval');
    }finally{wrapper.unmount();}
  });

  it('shows the current chart diagnosis set in a newly opened progress note before generation', async () => {
    const { wrapper, state } = await workspace('');
    const diagnoses = [
      { icd10_code: 'F41.1', is_primary: 1, justification: 'Synthetic primary evidence.' },
      { icd10_code: 'Z63.4', is_primary: 0, justification: 'Synthetic family context.' }
    ];
    api.get.mockImplementation(async url => ({ data: url === '/medical-billing/clients/2104/chart' ? { diagnoses } : {} }));
    try {
      await state.onDocumentationQueueSelect({ clinicalSessionId: 214, officeEventId: 40, agencyId: 7, clientId: 2104,
        providerUserId: 501, clientName: 'Synthetic Client', serviceCode: '90834', dateOfService: '2026-12-02', noteStatus: 'none' });
      await flushPromises();
      const disclosure = wrapper.get('.na-progress-diagnoses');
      expect(disclosure.get('summary').text()).toContain('F41.1');
      expect(disclosure.findAll('dd').map(row => row.text())).toEqual(diagnoses.map(row => row.justification));
      state.signedNoteViewerId = 109;
      await flushPromises();
      expect(wrapper.find('.na-progress-diagnoses').exists()).toBe(false);
    } finally { wrapper.unmount(); }
  });

  it('stores a progress note adjustment event month in the signed chart fields',async()=>{
    const {wrapper,state}=await workspace();
    try {
      state.selectedClientId=72;await flushPromises();
      state.dateOfService='2026-12-02';
      state.chartDiagnoses=[{icd10_code:'F43.22',is_primary:1,justification:'Documented impairment'}];
      expect(state.missingDiagnosisEventMonth).toBe(true);
      state.updateNoteDiagnosisFields([{...state.chartDiagnoses[0],stressorEventMonth:'2026-10'}]);
      expect(state.missingDiagnosisEventMonth).toBe(false);
      expect(state.draftStructuredChart().diagnoses[0].stressorEventMonth).toBe('2026-10');
      state.sessionClinicalSessionId=92;
      expect(state.missingDiagnosisEventMonth).toBe(true);
    }finally{wrapper.unmount();}
  });

  it('retries a transient permissions read while preserving explicit access failures',async()=>{
    const {wrapper,state}=await workspace('');
    try{
      api.get.mockReset().mockRejectedValueOnce({response:{status:503}}).mockResolvedValueOnce({data:{credential:'LPC'}});
      await state.readWriterContext(7);expect(api.get).toHaveBeenCalledTimes(2);
      api.get.mockReset().mockRejectedValue({response:{status:403}});
      await expect(state.readWriterContext(7)).rejects.toMatchObject({response:{status:403}});expect(api.get).toHaveBeenCalledTimes(1);
    }finally{wrapper.unmount();}
  });

  it('opens the Bring Up to Date intake first and returns to the same encounter after plan signature', async () => {
    const { wrapper, state, router } = await workspace('');
    let plan = { id: 45, agency_id: 7, client_id: 2104, status: 'draft', source_tool_id: 'client_records_import:sample', goals: [] };
    vi.mocked(api.get).mockImplementation(async url => ({ data: url === '/medical-billing/clients/2104/chart'
      ? { plans: [plan], latestPlan: plan, intakeNotes: [{ status: 'draft', available_for_care: true, records_import: true }] }
      : url === '/medical-billing/treatment-plans/45' ? { plan } : {} }));
    try {
      await state.onDocumentationQueueSelect({
        clinicalSessionId: 214, officeEventId: 40, agencyId: 7, clientId: 2104, providerUserId: 501,
        clientName: 'Synthetic Client', serviceCode: '90834', dateOfService: '2026-11-30', noteStatus: 'none'
      });
      await flushPromises();
      expect(router.currentRoute.value.path).toBe('/note-aid');
      const review = wrapper.findAll('button').find(button => button.text() === 'Review imported intake and treatment plan');
      expect(review?.isVisible()).toBe(true);
      await review.trigger('click');
      await flushPromises();
      expect(router.currentRoute.value.path).toBe('/admin/clients/2104');
      expect(router.currentRoute.value.query).toMatchObject({ tab: 'intake-note', planReview: 'intake', reviewPlanId: '45' });
      const resumeSession = router.currentRoute.value.query.resumeSession;
      expect(JSON.parse(resumeSession)).toMatchObject({ clinicalSessionId: '214', officeEventId: '40', clientId: '2104', agencyId: '7' });
      expect(wrapper.findComponent({ name: 'NoteAidTreatmentPlanImportReview' }).exists()).toBe(false);

      await router.push({ path: '/note-aid', query: { clientId: '2104', agencyId: '7', planId: '45', launchIntent: 'update_treatment_plan', resumeSession } });
      await flushPromises();
      const editor = wrapper.getComponent({ name: 'NoteAidTreatmentPlanImportReview' });
      expect(editor.props()).toMatchObject({ guidedImportReview: true, guidedPlanUpdate: true, planId: 45, clientId: 2104 });
      plan = { ...plan, status: 'active', providerApproved: true };
      editor.vm.$emit('saved', plan, { finalized: true, approval: { providerApproved: true, ready: true, supervisorRequired: false } });
      await flushPromises();
      expect(router.currentRoute.value.query).toMatchObject({ clinicalSessionId: '214', officeEventId: '40', launchIntent: 'progress_note' });
      expect(wrapper.findComponent({ name: 'NoteAidTreatmentPlanImportReview' }).exists()).toBe(false);
    } finally { wrapper.unmount(); }
  });

  it('resolves a profile session URL with appointment backing into the actual editor and saved source timezone', async () => {
    const row = { clinicalSessionId: 214, appointmentId: 132, agencyId: 7, clientId: 2104, clientName: 'Synthetic client', providerUserId: 501,
      serviceCode: 'H0004', dateOfService: '2026-11-16', noteStatus: 'none', sourceTimezone: 'Asia/Tokyo',
      scheduledStartAt: '2026-11-15 23:30:00', scheduledEndAt: '2026-11-16 00:30:00' };
    vi.mocked(api.get).mockImplementation(async url => ({ data: url === '/clinical-data/documentation-queue' ? { items: [row] }
      : url === '/clinical-notes/context' ? { derivedTier: 'intern_plus', eligibleServiceCodes: ['H0004'] } : {} }));
    const { wrapper, state } = await workspace('', { preserveSelection: true, realWriterChooser: true,
      query: { agencyId: '7', clientId: '2104', clinicalSessionId: '214', appointmentId: '132', serviceCode: 'H0004', launchIntent: 'progress_note' } });
    try {
      await flushPromises();
      expect(state.selectedAidId).toBe('h0004_note');
      expect(api.get).toHaveBeenCalledWith('/clinical-data/documentation-queue', expect.objectContaining({ params: expect.objectContaining({ clinicalSessionId: 214, clientId: 2104, actualSessionsOnly: 1, providerUserId: 501 }) }));
      expect(state.sessionClinicalSessionId).toBe(214);
      expect(state.sessionAppointmentId).toBe(132);
      expect(state.sessionOfficeEventId).toBeNull();
      expect(state.hasActualSessionContext).toBe(true);
      expect(state.sessionSourceTimezone).toBe('Asia/Tokyo');
      expect(state.dateOfService).toBe('2026-11-16');
      expect(state.sessionStartTimeLocal).toBe('08:30');
      expect(state.sessionEndTimeLocal).toBe('09:30');
      expect(wrapper.find('.narriva-modes__options').exists()).toBe(false);
      await wrapper.get('.narriva-modes__summary button').trigger('click');
      expect(wrapper.find('.narriva-modes__options').findAll('button')).toHaveLength(3);
      expect(wrapper.findComponent({ name: 'NoteAidStartPage' }).exists()).toBe(false);
    } finally { wrapper.unmount(); }
  });

  it('replaces the previous URL session before creating a draft for a newly selected actual session', async () => {
    const { wrapper, state, router } = await workspace('h0004_note', { query: { agencyId: '7', clientId: '100', clinicalSessionId: '100', officeEventId: '1000', serviceCode: '90837' } });
    try {
      await state.beginCreateNote();
      expect(router.currentRoute.value.query.clinicalSessionId).toBeUndefined();
      expect(router.currentRoute.value.query.clientId).toBeUndefined();
      vi.mocked(api.post).mockClear();
      await state.onDocumentationQueueSelect({ clinicalSessionId: 214, appointmentId: 132, agencyId: 7, clientId: 2104,
        providerUserId: 501, clientName: 'New synthetic client', serviceCode: 'H0004', dateOfService: '2026-11-15', noteStatus: 'none', sourceTimezone: 'America/Denver' });
      await flushPromises();
      expect(state.bookingContext).toMatchObject({ clinicalSessionId: 214, appointmentId: 132, officeEventId: null, clientId: 2104, serviceCode: 'H0004' });
      expect(api.post).toHaveBeenCalledWith('/clinical-notes/drafts', expect.objectContaining({ clinicalSessionId: 214, officeEventId: null, clientId: 2104, serviceCode: 'H0004' }), expect.any(Object));
      expect(api.post.mock.calls.some(([url, body]) => url === '/clinical-notes/drafts' && Number(body.clinicalSessionId) === 100)).toBe(false);
    } finally { wrapper.unmount(); }
  });

  it('keeps legacy synthetic progress text visible but blocks manual save, generation, and signing until its actual appointment is linked', async () => {
    const { wrapper, state } = await workspace();
    try {
      await state.loadDraftIntoWorkspace({ id: 43, agency_id: 7, client_id: 22, clinical_session_id: 10, service_code: '90834', input_text: 'Original preserved clinical facts.',
        output_json: { sections: { Subjective: 'Original clinician-authored section.' }, meta: { manualSections: true, toolId: 'clinical_psychotherapy_note' } } });
      await flushPromises();
      expect(state.needsActualProgressSession).toBe(true);
      expect(state.canConfirmAndSign).toBe(false);
      expect(wrapper.findComponent({ name: 'DraftAppointmentRepair' }).exists()).toBe(true);
      expect(wrapper.find('.na-session-picker').exists()).toBe(false);
      expect(wrapper.text()).toContain('This saved draft has no verified session');
      expect(state.inputText).toBe('Original preserved clinical facts.');
      vi.mocked(api.patch).mockClear(); vi.mocked(api.post).mockClear();
      state.inputText = 'Unsaved reviewed clinical correction.';
      state.sectionOverrides.Subjective = 'Reviewed clinician-authored section.';
      await state.autosave(); await state.saveDraftNow(); await state.generateNote(); await state.approveNoteOutput();
      expect(api.patch).not.toHaveBeenCalled();
      expect(api.post).not.toHaveBeenCalled();
      await expect(state.prepareDraftAppointmentRepair()).resolves.toBeUndefined();
      expect(api.patch).not.toHaveBeenCalled();
      await state.onDraftAppointmentRepaired({ id: 43, agency_id: 7, client_id: 22, clinical_session_id: 214, office_event_id: 40, service_code: '90834' });
      state.onDraftAppointmentContext({ draftId: 43, clinicalSessionId: 214, appointmentId: 132, officeEventId: 40, sourceTimezone: 'America/Denver' });
      await nextTick();
      expect(state.needsActualProgressSession).toBe(false);
      expect(state.inputText).toBe('Unsaved reviewed clinical correction.');
      await state.autosave();
      expect(api.patch).toHaveBeenCalledWith('/clinical-notes/drafts/43', expect.objectContaining({ inputText: 'Unsaved reviewed clinical correction.', outputJson: expect.objectContaining({ sections: expect.objectContaining({ Subjective: 'Reviewed clinician-authored section.' }) }) }), expect.any(Object));
    } finally { wrapper.unmount(); }
  });

  it('does not treat a numeric session ID as real backing and adopts the owned session’s verified appointment source', async () => {
    const { wrapper, state } = await workspace();
    try {
      state.sessionClinicalSessionId = 214;
      await nextTick();
      expect(state.hasActualSessionContext).toBe(false);
      expect(state.needsActualProgressSession).toBe(true);
      vi.mocked(api.get).mockImplementation(async url => ({ data: url === '/narriva/sessions/214/service'
        ? { session: { id: 214, serviceCode: '90834', appointmentId: 132, officeEventId: null, billingEncounterId: null, sourceTimezone: 'America/Denver' } } : {} }));
      await state.loadNarrivaEncounterService();
      expect(state.sessionAppointmentId).toBe(132);
      expect(state.hasActualSessionContext).toBe(true);
      expect(state.needsActualProgressSession).toBe(false);
    } finally { wrapper.unmount(); }
  });

  it('edits projected time with a dropdown and synchronizes only that goal’s objective deadlines', async () => {
    const { wrapper, state } = await workspace('90791_intake_plan');
    state.initials = 'TEST';
    state.outputObj = { sections: {
      'Goal 1': 'Improve coping.', 'Objective 1.1': 'Within 3 months, practice coping 4 days weekly.',
      'Objective 1.2': 'Within 3 months, improve emotional regulation.', 'Projected Time 1': '4 months',
      'Goal 2': 'Improve communication.', 'Objective 2.1': 'Within 6 months, practice communication.', 'Projected Time 2': '6 months'
    }, meta: { toolId: 'clinical_90791_intake_plan' } };
    await nextTick();
    state.toggleSectionEdit('Projected Time 1');
    await nextTick();
    const select = wrapper.find('select[aria-label="Projected Time 1 completion timeframe"]');
    expect(select.exists()).toBe(true);
    expect(select.findAll('option').map((o) => o.text())).toContain('2 months');
    expect(select.findAll('option').map((o) => o.text())).toContain('8 months');
    await select.setValue('8');
    expect(state.sectionOverrides['Projected Time 1']).toBe('8 months');
    expect(state.sectionOverrides['Objective 1.1']).toBe('Within 8 months, practice coping 4 days weekly.');
    expect(state.sectionOverrides['Objective 1.2']).toContain('Within 8 months');
    expect(state.sectionOverrides['Objective 2.1']).toBeUndefined();
    expect(Object.fromEntries(state.mergedSectionEntries)['Projected Time 1']).toBe('8 months');
    wrapper.unmount();
  });

  it('offers blank clinical assessments before generation without inventing normal findings', async () => {
    const { wrapper, state } = await workspace('90791_intake_plan');
    try {
      state.selectedClientId = 202;
      state.selectedClient = { id: 202, agency_id: 7 };
      state.noteWriterMode = 'narriva';
      await flushPromises();
      expect(state.outputObj).toBeNull();
      expect(state.showStructuredChartPanel).toBe(true);
      expect(wrapper.find('note-aid-structured-chart-panel-stub').exists()).toBe(true);
      expect(Object.values(state.chartMentalStatus.domains).every(domain => !domain.option)).toBe(true);
      expect(state.chartRiskAssessment.patientDeniesAll).not.toBe(true);
    } finally { wrapper.unmount(); }
  });

  it('integrates regenerated intake fields, applies diagnoses, and restores reviewed assessments from a draft', async () => {
    const { wrapper, state } = await workspace('90791_intake_plan');
    state.selectedClientId = 202;
    state.selectedClient = { id: 202, agency_id: 7 };
    await flushPromises();
    state.draftId = 42;
    state.chartDiagnoses = [{ id: 10, icd10_code: 'F41.1', is_primary: 1, justification: 'Old formulation.' }];
    state.latestTreatmentPlan = { id: 4, primary_diagnosis_id: 10, diagnostic_justification: 'Old formulation.', goals: [{ goal_text: 'Historical focus', objectives: [{ objective_text: 'Historical objective', interventions: ['Historical intervention'] }] }] };
    state.outputObj = { sections: {
      Diagnosis: 'F42.9 Updated synthetic diagnosis\nZ63.4 Synthetic context',
      'Diagnostic Justification': 'Updated formulation.',
      'Mental Status Examination': 'General Appearance: Appropriate\nMood: Euthymic\nOrientation: X3: Person, Place, and Time',
      'Risk Assessment': 'Patient denies all areas of risk. No contrary clinical indications present.',
      'Goal 1': 'Improve coping.', 'Objective 1.1': 'The current baseline is a 4, with a target of 8.',
      'Interventions 1.1': 'Mindfulness Training\nCognitive Refocusing',
      'Projected Time 1': '6 months', 'Discharge Plan': 'Sustained independent coping.'
    }, meta: { toolId: 'clinical_90791_intake_plan' } };
    await nextTick();
    expect(state.structuredChartDiagnoses.map((d) => d.icd10_code)).toEqual(['F42.9', 'Z63.4']);
    expect(state.chartDiagnosticJustification).toBe('Updated formulation.');
    expect(state.primaryChartDiagnosis.icd10_code).toBe('F42.9');
    expect(state.chartMentalStatus.domains.Appearance.option).toBe('Appropriate');
    expect(state.chartRiskAssessment.patientDeniesAll).toBe(true);
    expect(state.intakeDiagnosesPending).toBe(true);
    state.dateOfService = '2026-08-20';
    await state.saveTreatmentPlanToChart();
    expect(state.showPlanImportReview).toBe(true);
    expect(state.planImportReviewMode).toBe('generated');
    expect(state.planDraftInitialPlan.goals[0].objectives[0]).toMatchObject({ scaleCurrent: 4, scaleTarget: 8, interventions: ['Mindfulness Training', 'Cognitive Refocusing'] });
    expect(JSON.stringify(state.planDraftInitialPlan)).not.toContain('Historical');
    expect(state.planDraftInitialPlan.diagnoses[0].icd10Code).toBe('F42.9');
    expect(state.scoreChartPlan({ id: 12, status: 'active', source_tool_id: 'note_aid_intake_generated' })).toBeGreaterThan(state.scoreChartPlan({ id: 11, status: 'active', source_tool_id: 'note_aid_plan_import' }));
    expect(vi.mocked(api.post).mock.calls.some(([url]) => url === '/medical-billing/diagnoses')).toBe(false);
    vi.mocked(api.post).mockImplementation(async (url, body) => ({ data: url === '/medical-billing/diagnoses' ? { id: body.icd10Code === 'F42.9' ? 11 : 12 } : {} }));
    await expect(state.applyIntakeDiagnosesToChart()).rejects.toThrow('Every diagnosis');
    state.intakeDiagnosisRecommendations[1].justification = 'Documented contextual support.';
    await state.applyIntakeDiagnosesToChart();
    expect(state.primaryChartDiagnosis.id).toBe(11);
    expect(state.intakeDiagnosesPending).toBe(false);
    const savedDx = vi.mocked(api.post).mock.calls.filter(([url]) => url === '/medical-billing/diagnoses');
    expect(savedDx[1][1].justification).toBe('Documented contextual support.');
    expect(savedDx[0][1]).toMatchObject({ clientId: 202, agencyId: 7, icd10Code: 'F42.9', isPrimary: true, justification: 'Updated formulation.' });
    state.chartMentalStatus.domains.Mood = { status: 'selected', option: 'Anxious', detail: '' };
    const persisted = JSON.parse(JSON.stringify({ ...state.outputObj, meta: { ...state.outputObj.meta, structuredChart: state.draftStructuredChart() } }));
    const signed = JSON.parse(state.buildApprovedPayloadText());
    expect(signed.sections['Mental Status Examination']).toContain('Mood: Anxious');
    vi.mocked(api.get).mockImplementation(async (url) => ({ data: url === '/clients/202' ? { id: 202, agency_id: 7 } : {} }));
    await state.loadDraftIntoWorkspace({ id: 42, client_id: 202, agency_id: 7, service_code: '90791', output_json: persisted });
    expect(state.chartMentalStatus.domains.Mood.option).toBe('Anxious');
    expect(state.chartRiskAssessment.patientDeniesAll).toBe(true);
    expect(state.primaryChartDiagnosis.id).toBe(11);
    await state.loadDraftIntoWorkspace({ id: 43, client_id: 202, agency_id: 7, service_code: '90791', output_json: null });
    expect(state.chartMentalStatus.domains.Mood.option).toBe('');
    expect(state.intakeDiagnosisRecommendations).toEqual([]);
    expect(state.showPlanImportReview).toBe(false);
    expect(state.planDraftInitialPlan).toBeNull();
    wrapper.unmount();
  });



  it('ignores a slow previous draft load when another client draft is selected', async () => {
    const { wrapper, state } = await workspace();
    let release;
    vi.mocked(api.get).mockImplementation(async (url) => {
      if (url === '/clients/101') return new Promise((resolve) => { release = resolve; });
      if (url === '/clients/202') return { data: { id: 202, agency_id: 7, initials: 'NEW', full_name: 'New synthetic client' } };
      return { data: {} };
    });
    const oldLoad = state.loadDraftIntoWorkspace({ id: 1, client_id: 101, agency_id: 7, service_code: '90834', input_text: 'Old client content.', output_json: null });
    await nextTick();
    const newLoad = state.loadDraftIntoWorkspace({ id: 2, client_id: 202, agency_id: 7, service_code: '90834', input_text: 'New client content.', output_json: null });
    await newLoad;
    release({ data: { id: 101, agency_id: 7, full_name: 'Old synthetic client' } });
    await oldLoad;
    expect(state.draftId).toBe(2);
    expect(state.selectedClientId).toBe(202);
    expect(state.inputText).toBe('New client content.');
    expect(state.selectedClient.full_name).toBe('New synthetic client');
    wrapper.unmount();
  });

  it.each(['tpt_note', 'h2014_individual', 'psychotherapy'])('requires an actual session before starting a new %s progress note', async (aid) => {
    const { wrapper, state } = await workspace(aid);
    state.noteWriterMode = 'narriva';
    await nextTick();
    state.initials = 'TEST';
    state.dateOfService = '2026-09-14';
    state.inputText = 'Practiced emotional regulation and positive self-talk during learning activities.';
    await nextTick();
    expect(state.isProgressAid).toBe(true);
    expect(state.effectiveClientId).toBeNull();
    expect(state.planOnFile).toBe(false);
    expect(state.canContinueToWriteStep).toBe(false);
    expect(state.generateDisabled).toBe(true);
    expect(state.generateBlockedReason).toContain('Choose an actual session');
    expect(wrapper.findComponent({ name: 'NoteAidDocumentationQueue' }).props('sessionOnly')).toBe(true);
    expect(wrapper.find('.na-client-attach-step').exists()).toBe(false);
    vi.mocked(api.post).mockClear();
    await state.generateNote();
    await state.autosave();
    expect(vi.mocked(api.post).mock.calls.some(([url]) => url === '/clinical-notes/generate' || url === '/clinical-notes/drafts' || url === '/clinical-data/sessions/bootstrap')).toBe(false);
    wrapper.unmount();
  });

  it('keeps unlinked saved drafts outside compliance and requires checks again when linked', async () => {
    const { wrapper, state } = await workspace('psychotherapy');
    state.draftId = 42;
    state.outputObj = { sections: { Subjective: 'Synthetic note.' } };
    await state.runNarrivaChecks();
    expect(vi.mocked(api.post).mock.calls.some(([url]) => url === '/narriva/reviews')).toBe(false);
    state.selectedClientId = 101;
    state.progressEntryMode = 'unlinked';
    await nextTick();
    expect(state.narrivaComplianceRequired).toBe(true);
    state.selectedClientId = null;
    state.sessionClinicalSessionId = 202;
    await nextTick();
    expect(state.narrivaComplianceRequired).toBe(true);
    wrapper.unmount();
  });

  it('generates a full unlinked 90791 intake and plan with editable sections and no copy actions', async () => {
    const { wrapper, state } = await workspace('90791_intake_plan');
    state.noteWriterMode = 'narriva';
    await nextTick();
    try {
      state.initials = 'TEST';
      state.dateOfService = '2026-10-27';
      state.inputText = 'Synthetic intake history and clinician findings.';
      await nextTick();
      expect(state.effectiveClientId).toBeNull();
      expect(state.planOnFile).toBe(false);
      expect(state.canContinueToWriteStep).toBe(true);
      expect(state.generateDisabled).toBe(false);
      const text = INTAKE_SECTION_TITLES.map((title) => `${title}: Recorded ${title}.`).join('\n')
        + '\nGoal 1: Improve daily functioning.\nObjective 1.1: Practice coping skills.\nInterventions 1.1: Active Listening\nProjected Time 1: 3 months\nDischarge Plan: Sustained independent coping.';
      const sections = parseNoteSections(text, { intake: true });
      vi.mocked(api.post).mockImplementation(async (url) => ({ data: url === '/clinical-notes/generate'
        ? { draftId: 42, outputJson: { sections, meta: { toolId: 'clinical_90791_intake_plan' } } } : {} }));

      await state.generateNote();
      await nextTick();
      expect(state.generateError).toBe('');
      const request = vi.mocked(api.post).mock.calls.find(([url]) => url === '/clinical-notes/generate');
      expect(request[1].get('clientId')).toBeNull();
      expect(request[1].get('toolId')).toBe('clinical_90791_intake_plan');
      expect(request[1].get('serviceCode')).toBe('90791');
      expect(state.canApproveToClinicalRecord).toBeFalsy();
      for (const title of Object.keys(sections)) {
        expect(state.displayPanels.some((panel) => panel.id === title), title).toBe(true);
      }

      const cards = wrapper.findAll('.na-soap-card');
      expect(cards).toHaveLength(Object.keys(sections).length);
      expect(cards.flatMap(card=>card.findAll('button')).some(button=>button.text()==='Copy')).toBe(false);
      const diagnosisCard = cards.find((card) => card.find('.na-soap-title').text() === 'Diagnosis');
      await diagnosisCard.findAll('button').find((button) => button.text() === 'Edit').trigger('click');
      await diagnosisCard.find('textarea').setValue('Clinician-reviewed diagnosis.');
      await diagnosisCard.findAll('button').find((button) => button.text() === 'Done').trigger('click');
      expect(diagnosisCard.find('pre').text()).toBe('Clinician-reviewed diagnosis.');
      expect(vi.mocked(api.post).mock.calls.some(([url]) => url.startsWith('/medical-billing/'))).toBe(false);
    } finally {
      wrapper.unmount();
      vi.unstubAllGlobals();
    }
  });

  it('still blocks linked progress notes with a missing or expired treatment plan', async () => {
    const { wrapper, state } = await workspace('tpt_note');
    state.sessionClinicalSessionId = 90; state.sessionAppointmentId = 190;
    state.noteWriterMode = 'narriva';
    await nextTick();
    state.selectedClientId = 202;
    state.selectedClient = { id: 202, agency_id: 7 };
    state.inputText = 'Synthetic session notes.';
    await flushPromises();
    expect(state.generateDisabled).toBe(true);
    expect(state.canContinueToWriteStep).toBe(false);
    expect(state.generateBlockedReason).toContain('No active completed treatment plan');
    await state.generateNote();
    expect(vi.mocked(api.post).mock.calls.some(([url]) => url === '/clinical-notes/generate')).toBe(false);
    state.latestTreatmentPlan = { id: 81, agency_id: 7, client_id: 202, status: 'active', effective_date: '2020-01-01', goals: [{ goal_text: 'Coping', objectives: [{ objective_text: 'Practice coping' }] }] };
    expect(state.generateDisabled).toBe(true);
    state.documentationPlanKeys = new Set(['7:202:81']);
    state.chartTreatmentPlans = [state.latestTreatmentPlan];
    expect(state.encounterPlanEligibility.code).toBe('treatment_plan_expired');
    wrapper.unmount();
  });

  it.each([['h0004_note','H0004'], ['tpt_note','H2014'], ['psychotherapy','90834'], ['family','90847']])('opens %s after acknowledging an unapproved plan', async (aid, code) => {
    const { wrapper, state } = await workspace(aid);
    state.selectedServiceCode = code;
    vi.mocked(api.get).mockImplementation(async url => ({ data: url === '/medical-billing/clients/202/chart'
      ? { plans: [], treatmentPlanRenewalPolicy: { requireApprovedPlanForNotes:false, renewAfterDays:90 } }
      : {} }));
    state.sessionClinicalSessionId = 90;
    state.sessionAppointmentId = 190;
    state.selectedClientId = 202;
    state.selectedClient = { id:202, agency_id:7 };
    await flushPromises();
    expect(state.progressPlanBlocksWriting).toBe(true);
    const ack = wrapper.get('.na-plan-acknowledgment input');
    await ack.setValue(true);
    expect(state.progressPlanBlocksWriting).toBe(false);
    expect(state.encounterPlanEligibility.eligible).toBe(false);
    expect(state.actualServiceCode).toBe(code);
    expect(wrapper.text()).toContain('Continue writing the note without plan goals.');
    expect(state.pendingTransitionPlan).toBeNull();
    vi.mocked(api.post).mockClear();
    state.inputText = 'Synthetic session evidence for the acknowledged plan exception.';
    await state.autosave();
    const saved = vi.mocked(api.post).mock.calls.find(([url]) => url === '/clinical-notes/drafts');
    expect(saved).toBeTruthy();
    expect(saved[1].outputJson.meta.acknowledgePlanException).toBe(true);
    state.dateOfService = '2026-12-01';
    await nextTick();
    expect(state.acknowledgePlanException).toBe(false);
    wrapper.unmount();
  });

  it('uses the seven-day treatment-plan exception without backdating or selecting a pending revision', async () => {
    const { wrapper, state } = await workspace('psychotherapy');
    state.selectedClientId = 202;
    state.dateOfService = '2026-11-16';
    await flushPromises();
    const approved = { id: 10, agency_id: 7, client_id: 202, status: 'active', effective_date: '2026-11-17', goals: [{ id: 1, goal_text: 'A goal', objectives: [{ id: 2, objective_text: 'An objective' }] }] };
    state.documentationPlanKeys = new Set(['7:202:10', '7:202:11', '7:202:12']);
    state.chartTreatmentPlans = [{ ...approved, id: 12, status: 'draft', effective_date: '2026-11-19' }, { ...approved, id: 11, status: 'draft', effective_date: '2026-11-18' }, approved];
    state.planDraftEditorId = 11;
    state.latestTreatmentPlan = approved;
    await nextTick();
    expect(state.progressPlanIsCurrent).toBe(true);
    expect(state.encounterPlanEligibility).toMatchObject({ planId: 10, planDate: '2026-11-17', dateOfService: '2026-11-16', latePlan: true });
    expect(state.planAwaitingReview.id).toBe(10);
    state.planDraftEditorId = 999;
    expect(state.planAwaitingReview.id).toBe(10);
    expect(state.latestTreatmentPlan.id).toBe(10);
    state.dateOfService = '2026-11-09';
    await nextTick();
    expect(state.progressPlanIsCurrent).toBe(false);
    wrapper.unmount();
  });

  it('retains shared plan history while automatic eligibility obeys the provider default', async () => {
    const { wrapper, state } = await workspace('psychotherapy');
    state.selectedClientId = 202; state.dateOfService = '2026-11-16'; await flushPromises();
    const own = { id: 10, agency_id: 7, client_id: 202, created_by_user_id: 501, status: 'active', effective_date: '2026-11-14', goals: [] };
    const other = { ...own, id: 11, created_by_user_id: 502, effective_date: '2026-11-15' };
    state.documentationPlanKeys = new Set(['7:202:10']); state.chartTreatmentPlans = [own, other]; await nextTick();
    expect(state.encounterPlanEligibility.planId).toBe(10); expect(state.notePlanHistory.map(plan=>plan.id)).toEqual([11, 10]);
    state.documentationPlanKeys = new Set(); await nextTick(); expect(state.encounterPlanEligibility.eligible).toBe(false);
    wrapper.unmount();
  });

  it('exposes a single approved plan as a fallback before writing and uses it for this visit', async () => {
    const { wrapper, state } = await workspace('psychotherapy');
    try {
      state.sessionClinicalSessionId = 90;
      state.sessionAppointmentId = 190;
      state.selectedClientId = 202;
      state.selectedClient = { id: 202, agency_id: 7 };
      state.dateOfService = '2026-11-16';
      await flushPromises();
      state.documentationPlanKeys = new Set();
      state.chartTreatmentPlans = [{
        id: 11, agency_id: 7, client_id: 202, created_by_user_id: 502, title: 'Shared approved plan',
        status: 'active', effective_date: '2026-11-15',
        goals: [{ id: 30, goal_text: 'Build coping skills', objectives: [{ id: 31, objective_text: 'Practice coping' }] }]
      }, { id: 12, agency_id: 7, client_id: 202, status: 'draft', effective_date: '2026-11-15' }];
      await nextTick();
      const panel = wrapper.get('[aria-label="Treatment plan for this session"]');
      expect(panel.text()).toContain('Choose an approved plan');
      expect(wrapper.get('.na-wizard-step2').element.style.display).toBe('none');
      expect(panel.findAll('option').map(option => option.element.value)).toEqual(['', '11']);
      await panel.get('select').setValue('11');
      await flushPromises();
      expect(state.requestedNotePlanId).toBe(11);
      expect(state.encounterPlanEligibility).toMatchObject({ eligible: true, planId: 11 });
      expect(state.progressPlanBlocksWriting).toBe(false);
      expect(wrapper.get('.na-wizard-step2').element.style.display).not.toBe('none');
    } finally { wrapper.unmount(); }
  });

  it('feeds MSE history from authorized signed findings and excludes later sessions', async () => {
    const { wrapper, state } = await workspace('psychotherapy');
    state.dateOfService = '2026-11-16';
    await flushPromises();
    state.chartMseHistory = [{ noteId: 10, sourceDate: '2026-11-15', mse: { domains: { appearance: { status: 'selected', option: 'Neat' } } } }, { noteId: 11, sourceDate: '2026-11-18', mse: { domains: { appearance: { status: 'selected', option: 'Neat' } } } }];
    await nextTick();
    expect(state.authorizedMseHistory.map(row => row.noteId)).toEqual([10]);
    wrapper.unmount();
  });

  it('opens required renewal without changing the current progress note or session code', async () => {
    const { wrapper, state } = await workspace();
    state.selectedClientId = 202;
    state.selectedClient = { id: 202, agency_id: 7 };
    state.draftId = 42;
    state.inputText = 'Unsaved progress note content.';
    state.latestTreatmentPlan = { id: 81, agency_id: 7, client_id: 202, status: 'active', effective_date: '2020-01-01', goals: [{ id: 1, goal_text: 'A goal', objectives: [{ id: 2, objective_text: 'An objective' }] }] };
    state.chartTreatmentPlans = [state.latestTreatmentPlan];
    await state.openEncounterTreatmentPlan();
    expect(state.showPlanImportReview).toBe(true);
    expect(state.planDraftEditorId).toBe(81);
    expect(state.planUpdaterRenewalReason).toContain('Required renewal');
    expect(state.inputText).toBe('Unsaved progress note content.');
    expect(state.selectedServiceCode).toBe('90834');
    expect(state.draftId).toBe(42);
    expect(state.progressPlanIsCurrent).toBe(false);
    wrapper.unmount();
  });

  it('offers objective interventions to manual progress writers', async () => {
    const { wrapper, state } = await workspace();
    state.latestTreatmentPlan = { goals: [{ goal_text: 'Goal', objectives: [{ objective_text: 'Objective', interventions: ['Communication rehearsal'] }] }] };
    expect(state.csProposedInterventions).toContain('Communication rehearsal');
    state.sectionOverrides.Interventions = 'Write this section…';
    state.toggleManualIntervention('Communication rehearsal', true);
    expect(state.sectionOverrides.Interventions).toBe('Communication rehearsal');
    state.toggleManualIntervention('Communication rehearsal', false);
    expect(state.sectionOverrides.Interventions).toBe('');
    wrapper.unmount();
  });

  it('shows every 90791 manual intake section immediately and keeps cleared fields editable', async () => {
    const { wrapper, state } = await workspace('90791_intake_plan');
    state.selectedServiceCode = '90791';
    state.initials = 'SYN';
    state.noteWriterMode = 'manual';
    await flushPromises();
    state.outputObj = null;
    for (const title of Object.keys(state.sectionEditing)) delete state.sectionEditing[title];
    for (const title of Object.keys(state.sectionOverrides)) delete state.sectionOverrides[title];
    await nextTick();
    expect(state.showGeneratedNotePanel).toBe(true);
    expect(state.canConfirmAndSign).toBe(false);
    for (const title of INTAKE_SECTION_TITLES) {
      expect(wrapper.get(`textarea[aria-label="${title}"]`).element.value).toBe('');
    }
    const history = wrapper.get('textarea[aria-label="History of Present Illness"]');
    await history.setValue('Synthetic clinician-authored history.');
    await history.setValue('');
    expect(wrapper.get('textarea[aria-label="History of Present Illness"]').element.value).toBe('');
    expect(wrapper.get('textarea[aria-label="Plan"]').exists()).toBe(true);
    await wrapper.get('textarea[aria-label="Family History"]').setValue('Synthetic new manual history.');
    vi.mocked(api.post).mockClear();
    vi.mocked(api.post).mockResolvedValueOnce({ data: { draft: { id: 881, draftRevision: 'synthetic-ack-revision' } } });
    await state.autosave();
    expect(api.post).toHaveBeenCalledWith('/clinical-notes/drafts', expect.objectContaining({
      outputJson: expect.objectContaining({
        sections: expect.objectContaining({ 'Family History': 'Synthetic new manual history.' }),
        meta: expect.objectContaining({ writerMode: 'manual', manualSections: true })
      })
    }), expect.any(Object));
    wrapper.unmount();
  });

  it('restores missing manual intake sections and saves inline edits through the draft API', async () => {
    const { wrapper, state } = await workspace('90791_intake_plan');
    await state.loadDraftIntoWorkspace({
      id: 880, agency_id: 7, client_id: null, initials: 'SYN', service_code: '90791', note_kind: 'intake',
      tool_id: 'clinical_90791_intake_plan', date_of_service: '2026-12-04',
      output_json: { sections: { Identification: 'Synthetic saved identification.', 'Medical History': '' },
        meta: { toolId: 'clinical_90791_intake_plan', writerMode: 'manual', manualSections: true } }
    });
    await flushPromises();
    expect(state.noteWriterMode).toBe('manual');
    expect(wrapper.get('textarea[aria-label="Identification"]').element.value).toBe('Synthetic saved identification.');
    expect(wrapper.get('textarea[aria-label="Medical History"]').element.value).toBe('');
    await wrapper.get('textarea[aria-label="Family History"]').setValue('Synthetic family history.');
    await wrapper.get('textarea[aria-label="Plan"]').setValue('Synthetic follow-up plan.');
    vi.mocked(api.patch).mockClear();
    await state.autosave();
    const saved = vi.mocked(api.patch).mock.calls.find(([url]) => url === '/clinical-notes/drafts/880');
    expect(saved?.[1].outputJson).toMatchObject({
      sections: { Identification: 'Synthetic saved identification.', 'Family History': 'Synthetic family history.', Plan: 'Synthetic follow-up plan.' },
      meta: { writerMode: 'manual', manualSections: true }
    });
    expect(state.chartRecordSections['Family History']).toBe('Synthetic family history.');
    expect(state.chartRecordSections['Medical History']).toBeUndefined();
    expect(state.chartRecordSections.Plan).toBe('Synthetic follow-up plan.');
    wrapper.unmount();
  });

  it('removes untouched manual intake sections when manual mode is deselected', async () => {
    const { wrapper, state } = await workspace('90791_intake_plan');
    state.noteAidAllowManualWrite = true;
    state.skipAiAid = true;
    await flushPromises();
    expect(state.displayPanels.some((panel) => panel.id === 'Risk Assessment')).toBe(true);
    expect(state.sectionEditing['Presenting Problem']).toBe(true);
    state.sectionOverrides.Identification = '   ';
    state.skipAiAid = false;
    await flushPromises();
    expect(state.outputObj).toBeNull();
    expect(state.displayPanels).toEqual([]);
    wrapper.unmount();
  });

  it('preserves typed manual sections and removes only blank ones', async () => {
    const { wrapper, state } = await workspace('90791_intake_plan');
    state.noteAidAllowManualWrite = true;
    state.skipAiAid = true;
    await flushPromises();
    state.sectionOverrides['Presenting Problem'] = 'Clinician entered the current presenting concern.';
    state.sectionOverrides['Medical History'] = '';
    state.skipAiAid = false;
    await flushPromises();
    expect(state.outputObj.sections).toEqual({ 'Presenting Problem': 'Clinician entered the current presenting concern.' });
    state.skipAiAid = true;
    await flushPromises();
    expect(state.sectionOverrides['Presenting Problem']).toBe('Clinician entered the current presenting concern.');
    wrapper.unmount();
  });

  it('preserves generated content and unsaved edits through a manual mode round trip', async () => {
    const { wrapper, state } = await workspace();
    state.noteWriterMode = 'narriva';
    await nextTick();
    state.outputObj = { sections: { Subjective: 'Generated subjective.', Objective: 'Generated objective.' }, meta: {} };
    await nextTick();
    state.sectionOverrides.Objective = 'Edited observation.';
    state.noteAidAllowManualWrite = true;
    state.skipAiAid = true;
    await flushPromises();
    state.skipAiAid = false;
    await flushPromises();
    expect(state.outputObj.sections).toEqual({ Subjective: 'Generated subjective.', Objective: 'Edited observation.' });
    wrapper.unmount();
  });

  it('adds late interactive complexity to Objective without replacing edited sections', async () => {
    const { wrapper, state } = await workspace();
    state.outputObj = { sections: { Subjective: 'Original subjective.', Objective: 'Original objective.', Interventions: 'Reflection', Plan: 'Original plan.' }, meta: {} };
    await nextTick();
    state.sectionOverrides.Subjective = 'Clinician edited subjective.';
    state.sectionOverrides.Objective = 'Clinician edited objective.';
    state.includeInteractiveComplexity = true;
    state.onInteractiveComplexityChange();
    expect(state.interactiveComplexityPromptOpen).toBe(true);
    expect(state.canConfirmAndSign).toBe(false);
    state.interactiveComplexityReason = 'Communication required repeated redirection.';
    vi.mocked(api.post).mockResolvedValue({ data: { sentence: 'Repeated redirection supported therapeutic communication.' } });
    await state.addInteractiveComplexitySentence();
    expect(state.sectionOverrides.Objective).toBe('Clinician edited objective. Repeated redirection supported therapeutic communication.');
    expect(state.sectionOverrides.Subjective).toBe('Clinician edited subjective.');
    expect(state.outputObj.sections.Plan).toBe('Original plan.');
    expect(state.interactiveComplexityPromptOpen).toBe(false);
    expect(state.attestAiContentReviewed).toBe(false);
    wrapper.unmount();
  });

  it('leaves justification pending after an AI error and allows cancelling the add-on', async () => {
    const { wrapper, state } = await workspace();
    state.outputObj = { sections: { Objective: 'Existing text.' }, meta: {} };
    await nextTick();
    state.includeInteractiveComplexity = true;
    state.onInteractiveComplexityChange();
    state.interactiveComplexityReason = 'Communication complication.';
    vi.mocked(api.post).mockRejectedValue(new Error('AI unavailable'));
    await state.addInteractiveComplexitySentence();
    expect(state.interactiveComplexityPromptOpen).toBe(true);
    expect(state.interactiveComplexityError).toContain('AI unavailable');
    expect(state.outputObj.sections.Objective).toBe('Existing text.');
    state.cancelInteractiveComplexity();
    expect(state.includeInteractiveComplexity).toBe(false);
    expect(state.billingAddons.some((addon) => addon.code === '90785')).toBe(false);
    wrapper.unmount();
  });

  it('keeps booked CPT and authored duration across draft reloads', async () => {
    const { wrapper, state } = await workspace();
    try {
      expect(state.resolveNoteTypeSelection('90834')).toBe('90834');
      await state.loadDraftIntoWorkspace({ id: 294, agency_id: 7, clinical_session_id: 294, office_event_id: 1294, service_code: '90834', input_text: 'Taylor source is retained.' }, {
        preferredServiceCode: '90834', preferredScheduledStart: '2026-11-02T15:15:00Z', preferredScheduledEnd: '2026-11-02T16:00:00Z'
      });
      expect(state.actualServiceCode).toBe('90834');
      expect(state.sessionDurationMinutes).toBe(45);
      await state.loadDraftIntoWorkspace({ id: 295, agency_id: 7, clinical_session_id: 295, office_event_id: 1295, service_code: '90834', input_text: 'Second authored source.', output_json: {
        sections: { Subjective: 'Authored narrative stays intact.' }, meta: { toolId: 'clinical_psychotherapy_note', sessionContext: {
          serviceCode: '90834', durationMinutes: 52, startTimeLocal: '12:00', endTimeLocal: '12:52'
        } }
      } }, { preferredServiceCode: '90837', preferredScheduledStart: '2026-11-05T19:00:00Z', preferredScheduledEnd: '2026-11-05T20:00:00Z' });
      await nextTick();
      expect(state.actualServiceCode).toBe('90834');
      expect(state.sessionDurationMinutes).toBe(52);
      expect(state.sessionEndTimeLocal).toBe('12:52');
      expect(state.inputText).toBe('Second authored source.');
      expect(state.outputObj.sections.Subjective).toBe('Authored narrative stays intact.');
      api.patch.mockClear();
      await state.autosave();
      expect(api.patch).not.toHaveBeenCalled();
      state.inputText = 'Second authored source with an additional reviewed observation.';
      await state.autosave();
      const saved = api.patch.mock.calls.find(([url]) => url === '/clinical-notes/drafts/295')[1];
      expect(saved).toMatchObject({ serviceCode: '90834', outputJson: { meta: { sessionContext: { serviceCode: '90834', durationMinutes: 52, startTimeLocal: '12:00', endTimeLocal: '12:52' } } } });
    } finally { wrapper.unmount(); }
  });

  it('keeps the public demo library visible and never autosaves fictional edits', async () => {
    const { wrapper, state } = await workspace('');
    try {
      await wrapper.setProps({ demoPresentation: { heading: 'Choose a fictional note', keepSidebarsOpen: true } });
      state.libraryCollapsed = false;
      state.workQueueCollapsed = false;
      state.draftId = 990131;
      state.inputText = 'Fictional edit must stay in the demo screen.';
      await nextTick();
      state.collapseSidebarsForNote();
      expect(state.libraryCollapsed).toBe(false);
      expect(state.workQueueCollapsed).toBe(false);
      api.post.mockClear(); api.patch.mockClear();
      await state.autosave();
      expect(api.post).not.toHaveBeenCalled();
      expect(api.patch).not.toHaveBeenCalled();
      expect(state.inputText).toContain('Fictional edit');
    } finally { wrapper.unmount(); }
  });

  it('loads fictional My Work before recent-note reconciliation without sending queue writes', async () => {
    const queue = [{ id: 'demo_work', clientId: 990121, draftId: 990131, status: 'started', docStatus: 'started' }];
    vi.mocked(api.get).mockImplementation(async path => ({ data: path === '/clinical-notes/work-queue'
      ? { items: queue } : path === '/clinical-notes/recent' ? { drafts: [{ id: 990131, client_id: 990121, status: 'draft', input_text: 'Fictional existing draft.' }], signedSessions: [] } : {} }));
    api.put.mockClear();
    const { wrapper, state } = await workspace('', { demoPresentation: { heading: 'Choose a fictional note', keepSidebarsOpen: true } });
    try {
      await flushPromises();
      expect(state.workQueueItems).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'demo_work', draftId: 990131, status: 'started' })]));
      expect(api.put).not.toHaveBeenCalled();
    } finally { wrapper.unmount(); }
  });

  it('lists and opens saved intake drafts without an appointment queue row', async () => {
    const draft = { id: 481, agency_id: 7, service_code: '90791', date_of_service: '2026-11-24',
      input_text: 'Fictional intake narrative saved from the appointment.' };
    vi.mocked(api.get).mockImplementation(async path => ({ data: path === '/clinical-notes/recent'
      ? { drafts: [draft], signedSessions: [] } : {} }));
    const { wrapper, state } = await workspace('', { demoPresentation: { keepSidebarsOpen: true } });
    try {
      const queue = wrapper.getComponent({ name: 'NoteAidWorkQueuePanel' });
      const item = queue.props('items').find(row => row.draftId === draft.id);
      expect(item).toMatchObject({ draftOnly: true, docStatus: 'started' });
      expect(wrapper.getComponent({ name: 'ClinicalNoteLibrarySidebar' }).props('drafts')).toContainEqual(draft);
      queue.vm.$emit('select', item);
      await flushPromises();
      expect(Number(state.draftId)).toBe(draft.id);
      expect(state.inputText).toBe(draft.input_text);
    } finally { wrapper.unmount(); }
  });

  it('does not turn cleared psychotherapy timing into a zero-minute code warning', async () => {
    const { wrapper, state } = await workspace();
    try {
      state.selectedServiceCode = '90837';
      state.sessionDurationMinutes = 60;
      await nextTick();
      state.sessionDurationMinutes = null;
      await nextTick();
      expect(state.durationCodeMismatch).toBeNull();
      expect(wrapper.find('[role="alertdialog"]').exists()).toBe(false);
      state.sessionDurationMinutes = 60;
      await nextTick();
      state.sessionDurationMinutes = '';
      await nextTick();
      expect(state.durationCodeMismatch).toBeNull();
    } finally { wrapper.unmount(); }
  });

  it('clears a previous psychotherapy duration decision when switching to the H0004 writer', async () => {
    const { wrapper, state } = await workspace();
    try {
      state.selectedServiceCode = '90837';
      state.sessionDurationMinutes = 60;
      await nextTick();
      state.sessionDurationMinutes = 45;
      await nextTick();
      expect(state.durationCodeMismatch).toMatchObject({ currentCode: '90837', minutes: 45 });
      state.onLibrarySelect({ aid: { id: 'h0004_note', serviceCode: 'H0004' }, categoryId: 'universal' });
      await flushPromises();
      expect(state.actualServiceCode).toBe('H0004');
      expect(state.durationCodeMismatch).toBeNull();
      expect(wrapper.find('[role="alertdialog"]').exists()).toBe(false);
      await state.startNewNote();
      state.onLibrarySelect({ aid: { id: 'h0004_note', serviceCode: 'H0004' }, categoryId: 'universal' });
      await flushPromises();
      expect(state.actualServiceCode).toBe('H0004');
      expect(state.durationCodeMismatch).toBeNull();
    } finally { wrapper.unmount(); }
  });

  it('opens termination as a document with no encounter bar, session alerts, or tool switching',async()=>{
    const {wrapper,state}=await workspace('termination',{realWriterChooser:true});
    try {
      state.selectedClientId=22;state.terminationReason='transfer';state.terminationRecommendation='Continue with the receiving provider.';await nextTick();
      expect(state.isTerminationAid).toBe(true);expect(state.actualServiceCode).toBe('');
      expect(wrapper.findComponent({name:'NoteAidQuickSessionBar'}).exists()).toBe(false);
      expect(wrapper.findComponent({name:'ClinicalAppointmentAlertGate'}).exists()).toBe(false);
      expect(wrapper.findComponent({name:'ClinicalNoteNavigator'}).exists()).toBe(false);
      expect(wrapper.find('.na-change-aid').exists()).toBe(false);
      expect(wrapper.findComponent({name:'NarrivaModeChooser'}).props('hideSmart')).toBe(true);
      state.contextError='This client is not available in the selected practice.';await nextTick();expect(wrapper.find('[aria-label="Service and billing setup"]').exists()).toBe(false);
      state.applyTerminationQuickNote('before_services');await nextTick();
      expect(state.outputObj.sections['Treatment Goals and Outcome']).toContain('treatment was not initiated');
      expect(state.outputObj.meta.terminationNarrativeKind).toBe('before_services');
      state.terminationReason='client_choice';await nextTick();expect(state.displayPanels.find(panel=>panel.id==='Reason for Termination').text).toContain('Client elected');
      expect(wrapper.findComponent({name:'TerminationTreatmentHistory'}).exists()).toBe(true);
    }finally{wrapper.unmount();}
  });

  it('submits requested revisions to a generated termination note even when a saved encounter receipt exists',async()=>{
    const {wrapper,state}=await workspace('termination');
    try {
      state.selectedClientId=22;await flushPromises();
      state.noteWriterMode='narriva';state.sessionClinicalSessionId=44;state.terminationReason='transfer';state.terminationRecommendation='Continue care with the receiving provider.';
      state.inputText='Care ended for transfer.';state.outputObj={sections:{'Reason for Termination':'Transfer of care'},meta:{toolId:'clinical_termination',generationReceipt:{id:'saved-receipt'}}};
      state.revisionInstruction='Clarify the recommendation for ongoing care.';await nextTick();
      expect(state.finalizedNarriva).toBe(true);api.post.mockClear();
      api.post.mockImplementation(async (url,body)=>({data:url==='/clinical-notes/scrub-input'?{fields:body.fields,changed:false}:{outputJson:{sections:{'Reason for Termination':'Transfer of care','Recommendations':'Continue with receiving provider.'},meta:{toolId:'clinical_termination'}}}}));
      await state.generateNote();
      const request=api.post.mock.calls.find(([url])=>url==='/clinical-notes/generate');
      expect(request).toBeTruthy();expect(request[1].get('revisionInstruction')).toContain('ongoing care');expect(request[1].get('serviceCode')).toBeNull();
    }finally{wrapper.unmount();}
  });

  it('seeds a new treatment plan with presenting problem and diagnoses from the approved intake context',async()=>{
    const {wrapper,state}=await workspace('termination');
    try {
      state.selectedQueueAgencyId=7;state.selectedClientId=22;
      api.get.mockImplementation(async url=>({data:url.includes('/chart')?{latestPlan:null,diagnoses:[{icd10_code:'F41.1',description:'Anxiety',justification:'Documented impairment',is_active:1}],intakeContext:{presentingProblem:'Worry disrupts school functioning.',diagnosticJustification:'Documented impairment'}}:{}}));
      await flushPromises();
      expect(state.chartAgencyCandidates()).toContain(7);
      await state.loadClientTreatmentPlan(22);
      expect(state.chartIntakeContext?.presentingProblem).toBe('Worry disrupts school functioning.');
      await state.openTreatmentPlanUpdater();
      expect(state.planDraftInitialPlan.presentingProblem).toBe('Worry disrupts school functioning.');
      expect(state.planDraftInitialPlan.diagnoses).toHaveLength(1);
    }finally{wrapper.unmount();}
  });

  it('offers a visible single action at a CPT band change and preserves the entered timing', async () => {
    const { wrapper, state } = await workspace();
    try {
      await state.loadDraftIntoWorkspace({ id: 295, agency_id: 7, clinical_session_id: 295, office_event_id: 1295, service_code: '90837', input_text: 'Preserve source.', output_json: { meta: { sessionContext: { serviceCode: '90837', durationMinutes: 60, startTimeLocal: '12:00', endTimeLocal: '13:00' } } } });
      state.sessionDurationMinutes = 55;
      await nextTick();
      expect(state.durationCodeMismatch).toBeNull();
      expect(state.actualServiceCode).toBe('90837');
      state.sessionDurationMinutes = 52;
      await nextTick();
      expect(wrapper.get('.na-duration-mismatch button').text()).toBe('Use 90834 for 52 minutes');
      expect(wrapper.find('[role="alertdialog"]').exists()).toBe(false);
      expect(state.actualServiceCode).toBe('90837');
      api.patch.mockClear();
      await state.autosave();
      expect(api.patch).not.toHaveBeenCalled();
      await wrapper.get('.na-duration-mismatch button').trigger('click');
      await flushPromises();
      expect(state.actualServiceCode).toBe('90834');
      expect(state.sessionDurationMinutes).toBe(52);
      expect(state.sessionEndTimeLocal).toBe('12:52');
      await state.autosave();
      expect(api.patch).toHaveBeenCalledWith('/clinical-notes/drafts/295', expect.objectContaining({ serviceCode: '90834', inputText: 'Preserve source.', outputJson: expect.objectContaining({ meta: expect.objectContaining({ sessionContext: expect.objectContaining({ durationMinutes: 52, serviceCode: '90834' }) }) }) }), expect.anything());
    } finally { wrapper.unmount(); }
  });

  it('requires explicit reconciliation of a retained 90837/45-minute draft without inventing a prior valid duration', async () => {
    const {wrapper,state}=await workspace();
    try {
      await state.loadDraftIntoWorkspace({id:294,agency_id:7,service_code:'90837',clinical_session_id:170,office_event_id:1170,input_text:'Keep this retained source.'},{preferredServiceCode:'90834',preferredScheduledStart:'2026-11-02T15:15:00Z',preferredScheduledEnd:'2026-11-02T16:00:00Z'});
      await nextTick();
      expect(state.actualServiceCode).toBe('90837');expect(state.sessionDurationMinutes).toBe(45);
      expect(state.durationCodeMismatch).toMatchObject({proposedCode:'90834'});expect(state.generateDisabled).toBe(true);
      api.patch.mockClear();await state.autosave();expect(api.patch).not.toHaveBeenCalled();
      expect(wrapper.find('[role="alertdialog"]').exists()).toBe(false);
      expect(state.sessionDurationMinutes).toBe(45);expect(state.actualServiceCode).toBe('90837');expect(state.generateDisabled).toBe(true);
      expect(wrapper.get('.na-duration-mismatch').text()).toContain('Use 90834 for 45 minutes');
      await state.approveNoteOutput();expect(state.approvalError).toContain('Review the duration');
      // Reopen and explicitly accept the matching code. Authored text and session link survive.
      await state.loadDraftIntoWorkspace({id:294,agency_id:7,service_code:'90837',clinical_session_id:170,office_event_id:1170,input_text:'Keep this retained source.'},{preferredScheduledStart:'2026-11-02T15:15:00Z',preferredScheduledEnd:'2026-11-02T16:00:00Z'});
      await state.applyDurationServiceCode();await nextTick();await state.autosave();
      expect(api.patch).toHaveBeenCalledWith('/clinical-notes/drafts/294',expect.objectContaining({serviceCode:'90834',inputText:'Keep this retained source.',outputJson:expect.objectContaining({meta:expect.objectContaining({sessionContext:expect.objectContaining({durationMinutes:45,serviceCode:'90834'})})})}),expect.anything());
      expect(state.sessionClinicalSessionId).toBe(170);
      expect(api.patch.mock.calls.at(-1)[1]).not.toHaveProperty('clinicalSessionId');
    } finally {wrapper.unmount();}
  });

  it('restores extended encounter units and deferred termination choices from a draft', async () => {
    const { wrapper, state } = await workspace();
    await state.loadDraftIntoWorkspace({
      id: 55, agency_id: 7, service_code: '90834', initials: 'TC', date_of_service: '2026-09-14',
      output_json: { sections: { Subjective: 'Client report.', Objective: 'Observed response.' }, meta: {
        toolId: 'clinical_psychotherapy_note', billingPrimaryUnits: 2,
        sessionContext: { durationMinutes: 80 }, treatmentRecommendation: 'terminate',
        terminationNextStep: 'later', terminationTodoKey: 'termination_for_draft_55'
      } }
    });
    await nextTick();
    expect(state.actualServiceCode).toBe('90834');
    expect(state.billingPrimaryUnits).toBe(2);
    expect(state.sessionDurationMinutes).toBeGreaterThanOrEqual(75);
    expect(state.noteTreatmentRecommendation).toBe('terminate');
    expect(state.terminationNextStep).toBe('later');
    expect(state.terminationTodoKey).toBe('termination_for_draft_55');
    wrapper.unmount();
  });

  it('uses the termination structure and provider recommendation, without frequency requirements', async () => {
    const { wrapper, state } = await workspace('termination');
    state.seedManualEmptySections();
    await nextTick();
    expect(state.canConfirmAndSign).toBe(false);
    expect(Object.keys(state.outputObj.sections)).toEqual(['Reason for Termination', 'Treatment Modality and Interventions', 'Treatment Goals and Outcome', 'Recommendations']);
    state.terminationReason = 'goals_achieved';
    state.onTerminationReasonChange();
    expect(state.terminationRecommendation).toBe('');
    expect(state.canConfirmAndSign).toBe(false);
    state.terminationRecommendation = 'Return for assessment if the presenting problem returns; continue the agreed home practice.';
    state.sectionOverrides['Treatment Modality and Interventions'] = 'CBT was applied throughout treatment.';
    state.sectionOverrides['Treatment Goals and Outcome'] = 'The documented goals and objectives were achieved.';
    state.planFrequencyBaseline = 'Weekly';
    state.notePrescribedFrequency = '';
    expect(state.showProgressPlanFields).toBe(false);
    expect(state.canConfirmAndSign).toBe(true);
    const approved = JSON.parse(state.buildApprovedPayloadText());
    expect(approved.sections['Reason for Termination']).toBe('Treatment goals achieved');
    expect(approved.sections.Recommendations).toBe(state.terminationRecommendation);
    delete state.sectionOverrides.Recommendations;
    state.outputObj.sections.Recommendations = 'Generated care recommendations integrate the documented treatment course and provider guidance.';
    await nextTick();
    expect(JSON.parse(state.buildApprovedPayloadText()).sections.Recommendations).toBe(state.outputObj.sections.Recommendations);
    state.terminationReason = 'transfer';
    state.onTerminationReasonChange();
    expect(state.terminationRecommendation).toBe(approved.sections.Recommendations);
    state.terminationRecommendation = '';
    expect(state.canConfirmAndSign).toBe(false);
    wrapper.unmount();
  });
  it('lets termination rate objectives even when the previous session used the structured note pathway',async()=>{
    const {wrapper,state}=await workspace('termination');
    state.selectedClientId=22;
    state.selectedClient={id:22,agency_id:7,client_type:'clinical'};
    await flushPromises();
    state.seedManualEmptySections();
    state.notePathway='csNoteBuild';
    state.latestTreatmentPlan={id:30,status:'active',goals:[{id:31,goal_text:'Use coping skills',objectives:[{id:32,objective_text:'Practice a coping strategy',scale_start:3,scale_target:8}]}]};
    await nextTick();
    expect(state.showObjectiveRatings).toBe(true);
    expect(wrapper.findComponent({name:'NoteAidObjectiveRatings'}).exists()).toBe(true);
    wrapper.unmount();
  });
  it.each(["Client attended via video, accompanied by Client's parent.",'Parent attended the session.'])('requires correcting explicit parent attendance before signing a client-only note: %s',async narrative=>{
    const{wrapper,state}=await workspace();
    state.outputObj={sections:{Subjective:narrative,Objective:'Provider supported skill practice.'},meta:{}};
    state.sessionParticipants='Client Only';state.participantsPresenceDismissed=true;await nextTick();
    expect(state.sessionParticipantsFlag).toBe(true);expect(state.canConfirmAndSign).toBe(false);
    state.sectionOverrides.Subjective='Client discussed a disagreement with a parent who did not attend.';await nextTick();
    expect(state.sessionParticipantsFlag).toBe(false);wrapper.unmount();
  });

  it('marks only edited saved progress content as attendance, not a loaded draft or an unchanged autosave', async () => {
    const { wrapper, state } = await workspace();
    try {
      await state.loadDraftIntoWorkspace({ id: 42, agency_id: 7, clinical_session_id: 9, office_event_id: 109, service_code: '90834', input_text: 'Saved source', output_json: { meta: { toolId: 'clinical_psychotherapy_note' } } });
      vi.mocked(api.patch).mockClear();
      await state.autosave();
      expect(api.patch).not.toHaveBeenCalled();
      state.inputText = 'Added clinical observations after this session.';
      await state.autosave();
      expect(vi.mocked(api.patch).mock.calls.at(-1)?.[1]).toMatchObject({ inputText: 'Added clinical observations after this session.', attendanceIntent: 'authored_session_draft' });
      expect(vi.mocked(api.patch).mock.calls.at(-1)?.[1]).not.toHaveProperty('clinicalSessionId');
      expect(vi.mocked(api.patch).mock.calls.at(-1)?.[1]).not.toHaveProperty('officeEventId');
      const saves = api.patch.mock.calls.length;
      await state.autosave();
      expect(api.patch).toHaveBeenCalledTimes(saves);
    } finally { wrapper.unmount(); }
  });

  it('reopens an exact saved draft outside the recent list with its clinical fields and review', async () => {
    const draft = {
      id: 42, agency_id: 7, client_id: 22, clinical_session_id: 9, office_event_id: 109,
      service_code: '90791', date_of_service: '2026-11-19', input_text: 'Saved caregiver history.',
      output_json: { meta: {
        toolId: 'clinical_90791_intake_plan', writerMode: 'narriva',
        sessionContext: { serviceCode: '90791', startTimeLocal: '08:00', endTimeLocal: '09:00', durationMinutes: 60 },
        narrivaContext: { consentConfirmed: true, riskAssessmentIncluded: true, riskAssessmentCompleted: true },
        structuredChart: {
          clientId: 22,
          diagnoses: [{ icd10_code: 'F99', justification: 'Synthetic assessment rationale', is_primary: 1 }],
          mentalStatusExam: { source: 'clinician' },
          riskAssessment: { patientDeniesAll: true }
        }
      } }
    };
    vi.mocked(api.get).mockImplementation(async (url, options) => {
      if (url === '/clinical-notes/recent' && String(options?.params?.draftId) === '42') return { data: { drafts: [draft] } };
      if (url === '/narriva/drafts/42/status') return { data: { review: { id: 51, phase: 'pre_generation', status: 'passed' } } };
      return { data: {} };
    });
    const { wrapper, state } = await workspace('90791_intake_plan', {
      preserveSelection: true, query: { draftId: '42', noteId: '99', agencyId: '7', clientId: '22', serviceCode: '90837', dateOfService: '2026-11-18' }
    });
    try {
      expect(api.get).not.toHaveBeenCalledWith('/medical-billing/notes/99', expect.anything());
      expect(state.inputText).toBe(draft.input_text);
      expect(state.dateOfService).toBe('2026-11-19');
      expect(state.actualServiceCode).toBe('90791');
      expect(state.chartDiagnoses).toEqual(expect.arrayContaining([expect.objectContaining({ icd10_code: 'F99' })]));
      expect(state.chartRiskAssessment.patientDeniesAll).toBe(true);
      expect(state.chartMentalStatus.source).toBe('clinician');
      expect(state.sessionStartTimeLocal).toBe('08:00');
      expect(state.sessionEndTimeLocal).toBe('09:00');
      expect(state.narrivaReview?.id).toBe(51);
    } finally { wrapper.unmount(); }
  });

  it('replaces the previous session context when switching between drafts in the library', async () => {
    const { wrapper, state } = await workspace();
    try {
      await state.loadDraftIntoWorkspace({ id: 42, agency_id: 7, clinical_session_id: 9, office_event_id: 90, service_code: '90834', input_text: 'First session' });
      await flushPromises();
      await state.loadDraftIntoWorkspace({ id: 43, agency_id: 7, clinical_session_id: 10, office_event_id: 100, service_code: '90834', input_text: 'Second session' });
      await flushPromises();
      state.inputText = 'Edited second session';
      await state.autosave();
      expect(vi.mocked(api.patch).mock.calls.at(-1)).toEqual(['/clinical-notes/drafts/43', expect.objectContaining({ inputText: 'Edited second session' }), expect.anything()]);
      expect(state.bookingContext).toMatchObject({ clinicalSessionId: 10, officeEventId: 100 });
      expect(vi.mocked(api.patch).mock.calls.at(-1)[1]).not.toHaveProperty('clinicalSessionId');
      expect(vi.mocked(api.patch).mock.calls.at(-1)[1]).not.toHaveProperty('officeEventId');
      await state.loadDraftIntoWorkspace({ id: 44, agency_id: 7, service_code: '90834', input_text: 'Unlinked note' });
      await flushPromises();
      expect(state.bookingContext.clinicalSessionId).toBeNull();
      expect(state.bookingContext.officeEventId).toBeNull();
    } finally { wrapper.unmount(); }
  });

  it('saves authored text before appointment repair without sending relationship changes, and blocks repair on failed saving', async () => {
    const { wrapper, state } = await workspace();
    try {
      await state.loadDraftIntoWorkspace({ id: 43, agency_id: 7, clinical_session_id: 10, office_event_id: 110, service_code: '90834', input_text: 'Preserved source' });
      api.patch.mockReset().mockResolvedValue({ data: { draft: { id: 43, draftRevision: 'saved-repair-source' } } });
      await expect(state.prepareDraftAppointmentRepair()).resolves.toBeUndefined();
      expect(api.patch).not.toHaveBeenCalled();
      state.inputText = 'Reviewed correction awaiting appointment link.';
      await state.prepareDraftAppointmentRepair();
      expect(api.patch.mock.calls[0][1]).toMatchObject({ inputText: 'Reviewed correction awaiting appointment link.' });
      expect(api.patch.mock.calls[0][1]).not.toHaveProperty('clinicalSessionId');
      expect(api.patch.mock.calls[0][1]).not.toHaveProperty('officeEventId');
      state.inputText = 'Keep this unsaved correction.';
      api.patch.mockRejectedValueOnce({ response: { status: 503, data: { error: { message: 'Storage unavailable' } } } });
      await expect(state.prepareDraftAppointmentRepair()).rejects.toThrow('Storage unavailable');
      expect(state.inputText).toBe('Keep this unsaved correction.');
      expect(state.sessionClinicalSessionId).toBe(10);
    } finally { api.patch.mockReset().mockResolvedValue({ data: {} }); wrapper.unmount(); }
  });

  it('does not mark a termination narrative as session attendance', async () => {
    const { wrapper, state } = await workspace('termination');
    try {
      state.inputText = 'Termination summary for completed care.';
      vi.mocked(api.post).mockClear();
      await state.autosave();
      const save = vi.mocked(api.post).mock.calls.find(([url]) => url === '/clinical-notes/drafts');
      expect(save?.[1].toolId).toBe('clinical_termination');
      expect(save?.[1].attendanceIntent).toBeUndefined();
    } finally { wrapper.unmount(); }
  });

  it('creates a deferred termination to-do immediately', async () => {
    const { wrapper, state } = await workspace();
    state.selectedClientId = 22;
    state.selectedClient = { id: 22, agency_id: 7, full_name: 'Test Client' };
    await flushPromises();
    state.terminationNextStep = 'later';
    vi.mocked(api.post).mockImplementation(async (url, body) => ({ data: url === '/clinical-notes/work-queue' ? { items: body.items } : {} }));
    await state.onTerminationNextStepChange();
    const call = vi.mocked(api.post).mock.calls.find(([url]) => url === '/clinical-notes/work-queue');
    expect(call).toBeTruthy();
    expect(call[1].items[0]).toMatchObject({ clientId: 22, agencyId: 7, noteKind: 'termination', status: 'not_started' });
    expect(state.workQueueItems.some((item) => item.noteKind === 'termination')).toBe(true);
    expect(state.terminationTodoKey).toBeTruthy();
    wrapper.unmount();
  });

  it('completes termination review without requesting a signature or claim', async () => {
    const { wrapper, state } = await workspace('termination');
    state.selectedClientId = 22;
    state.selectedClient = { id: 22, agency_id: 7 };
    await flushPromises();
    state.sessionClinicalSessionId = 9;
    state.terminationReason = 'goals_achieved';
    state.terminationRecommendation = 'Return if the presenting problem recurs.';
    state.outputObj = {
      sections: { 'Reason for Termination': 'Treatment goals achieved', 'Treatment Modality and Interventions': 'CBT and skills practice.', 'Treatment Goals and Outcome': 'Goal 1 achieved, as documented by objective ratings.', Recommendations: 'Return if needed.' },
      meta: { toolId: 'clinical_termination', manualSections: true }
    };
    await nextTick();
    state.attestAccurateAndComplete = true;
    state.attestMedicallyNecessary = true;
    vi.mocked(api.post).mockImplementation(async (url) => ({ data: url.endsWith('/notes') ? { note: { id: 77, content_review_status: 'passed' } } : { ok: true } }));
    await state.approveNoteOutput({ afterSign: 'close' });
    const create = vi.mocked(api.post).mock.calls.find(([url]) => url === '/clinical-data/sessions/9/notes');
    expect(create?.[1]).toMatchObject({ noteType: 'TERMINATION', serviceCode: null, metadata: { termination: { reason: 'goals_achieved' }, prescribedFrequency: null } });
    const review = vi.mocked(api.post).mock.calls.find(([url]) => url === '/medical-billing/notes/77/review');
    expect(review?.[1]).toMatchObject({ contentReviewConfirmed: true });
    expect(review?.[1].contentHash).toMatch(/^[a-f0-9]{64}$/);
    expect(vi.mocked(api.post).mock.calls.some(([url]) => url.endsWith('/sign'))).toBe(false);
    expect(vi.mocked(api.post).mock.calls.some(([url]) => url === '/medical-billing/claims')).toBe(false);
    wrapper.unmount();
  });

  it('uses the booked site and directs a missing location to the encounter picker before signing', async () => {
    const { wrapper, state } = await workspace('h0004_note');
    try {
      state.selectedServiceCode = 'H0004';
      state.sessionLocationLabel = '';
      expect(state.noteSigningIssues).toContainEqual(expect.objectContaining({code:'location', field:'location'}));
      state.inheritScheduledLocation({locationLabel:'Booked synthetic school',placeOfService:'03'});
      expect(state.sessionLocationLabel).toBe('Booked synthetic school');
      expect(state.noteSigningIssues.some(issue => issue.code === 'location')).toBe(false);
      state.sessionLocationChoices = [{value:'Renamed school',name:'Renamed school',serviceLocationId:8,placeOfService:'03'}];
      state.inheritScheduledLocation({locationLabel:'Name recorded at booking',serviceLocationId:8,placeOfService:'03'});
      expect(state.sessionLocationLabel).toBe('Name recorded at booking');
      state.sessionLocationModel = {locationLabel:'',placeOfService:''};
      state.inheritScheduledLocation({locationLabel:'Booked synthetic school',placeOfService:'03'});
      expect(state.noteSigningIssues.some(issue => issue.code === 'location')).toBe(true);
      expect(state.sessionLocationModel.locationCleared).toBe(true);
      expect(vi.mocked(api.post).mock.calls.some(([url]) => url.endsWith('/sign'))).toBe(false);
    } finally {wrapper.unmount();}
  });

  it('hides progress frequency on termination and opens the returned termination to-do after signing', async () => {
    const { wrapper, state } = await workspace('h0004_note');
    vi.mocked(api.get).mockImplementation(async url => {
      if (url.endsWith('/termination-workflow')) return { data: { workflows: [] } };
      if (url !== '/medical-billing/clients/22/chart') return { data: {} };
      const plan = { id:91, agency_id:7, client_id:22, status:'active', effective_date:'2026-10-20', goals:[] };
      return { data: { latestPlan:plan, plans:[plan], documentationPlans:[plan] } };
    });
    state.selectedClientId = 22;
    state.selectedClient = { id: 22, agency_id: 7 };
    await flushPromises();
    state.sessionLocationLabel = 'Booked synthetic office';
      state.sessionClinicalSessionId = 9; state.sessionAppointmentId = 109;
    state.dateOfService = '2026-11-03';
    state.chartTreatmentPlans = [{ id: 91, agency_id: 7, client_id: 22, status: 'active', effective_date: '2026-10-20', goals: [] }];
    state.latestTreatmentPlan = state.chartTreatmentPlans[0];
    state.documentationPlanKeys = new Set(['7:22:91']);
    state.outputObj = { sections: { Subjective: 'Client report.', Objective: 'Session observations.', Interventions: 'Skills practice', Plan: 'Terminate treatment.' }, meta: { manualSections: true } };
    await flushPromises();
    state.noteTreatmentRecommendation = 'terminate';
    state.planFrequencyBaseline = 'Weekly';
    state.notePrescribedFrequency = '';
    expect(state.canConfirmAndSign).toBe(false);
    state.terminationNextStep = 'after_progress';
    state.narrivaConsentConfirmed = true;
    expect(state.canConfirmAndSign).toBe(true);
    state.attestAccurateAndComplete = true;
    state.attestMedicallyNecessary = true;
    await nextTick();
    expect(wrapper.find('.na-plan-fields__freq').exists()).toBe(false);
    const todo = { id: 'termination_after_note_77', clientId: 22, agencyId: 7, noteKind: 'termination', status: 'not_started' };
    vi.mocked(api.post).mockImplementation(async (url) => ({ data: url.endsWith('/notes') ? { note: { id: 77, signingToken: 'DEMO QA saved snapshot token' } } : url.endsWith('/sign') ? { signedAt: '2026-11-03T17:12:34Z', terminationTodo: todo } : {} }));
    await state.approveNoteOutput({ afterSign: 'close' });
    expect(state.approvalError).toBe('');
    expect(state.selectedAidId).toBe('termination');
    expect(state.activeWorkQueueItemId).toBe(todo.id);
    expect(state.approvalMessage).toContain('Progress note signed');
    wrapper.unmount();
  });

  it.each([['h0031_intake',true],['90791_intake_plan',true],['h2011_note',true],['h0004_note',true],['treatment_summary',false],['termination',false]])('starts the correct review for the scheduled %s writer',async(aid,expected)=>{
    const {wrapper,state}=await workspace(aid);
    try {
      state.selectedClientId=22;state.selectedClient={id:22,agency_id:7};
      await flushPromises();
      state.sessionClinicalSessionId=9;state.sessionAppointmentId=109;state.noteWriterMode='narriva';
      await nextTick();
      expect(state.narrivaPreGenerationRequired).toBe(expected);
    } finally {wrapper.unmount();}
  });

  it('retries the desktop signature on the reviewed encounter without generating or checking another chart copy',async()=>{
    const {wrapper,state}=await workspace('h0004_note');
    try {
      vi.mocked(api.get).mockImplementation(async url => {
        if (url !== '/medical-billing/clients/22/chart') return { data: {} };
        const plan = { id:91, agency_id:7, client_id:22, status:'active', effective_date:'2026-10-20', goals:[] };
        return { data: { latestPlan:plan, plans:[plan], documentationPlans:[plan] } };
      });
      state.selectedClientId=22;state.selectedClient={id:22,agency_id:7};
      await flushPromises();
      state.sessionLocationLabel = 'Booked synthetic office';
      state.sessionClinicalSessionId=9; state.sessionAppointmentId=109;state.draftId=42;
      state.dateOfService='2026-11-03';state.noteWriterMode='narriva';
      state.chartTreatmentPlans=[{id:91,agency_id:7,client_id:22,status:'active',effective_date:'2026-10-20',goals:[]}];
      state.latestTreatmentPlan=state.chartTreatmentPlans[0];
      state.documentationPlanKeys=new Set(['7:22:91']);
      state.inputText='Synthetic source entered before signing.';
      state.outputObj={sections:{Narrative:'Synthetic encounter.'},meta:{generationReceipt:'test'}};
      state.narrivaConsentConfirmed=true;
      await flushPromises();
      state.attestAccurateAndComplete=true;state.attestMedicallyNecessary=true;state.attestAiContentReviewed=true;
      state.narrivaReview={id:30,phase:'output',status:'passed'};
      let attempts=0;
      let signed=false;
      let retiredDraftWrites=0;
      vi.mocked(api.patch).mockImplementation(async url=>{
        if(signed && url==='/clinical-notes/drafts/42')retiredDraftWrites++;
        return {data:{}};
      });
      vi.mocked(api.post).mockImplementation(async url=>{
        if(url.endsWith('/notes'))return {data:{note:{id:77,signingToken:'synthetic'}}};
        if(url.endsWith('/reviews'))return {data:{review:{id:31,phase:'output',status:'passed'}}};
        if(url.endsWith('/sign')){
          if(++attempts===1)throw Error('Temporary signature failure.');
          signed=true;
          return {data:{signedAt:'2026-11-03T17:12:34Z'}};
        }
        return {data:{}};
      });
      await state.approveNoteOutput({afterSign:'close'});
      expect(state.approvalError).toContain('Temporary signature failure');
      await state.approveNoteOutput({afterSign:'close'});
      expect(state.approvalError).toBe('');
      expect(attempts).toBe(2);
      expect(state.approvalMessage).toBe('Note signed and saved to the chart.');
      expect(state.draftId).toBeNull();
      await flushPromises();
      expect(retiredDraftWrites).toBe(0);
      expect(vi.mocked(api.post).mock.calls.filter(([url])=>url.endsWith('/sessions/9/notes'))).toHaveLength(1);
      expect(vi.mocked(api.post).mock.calls.filter(([url])=>url.endsWith('/reviews'))).toHaveLength(0);
    } finally {vi.mocked(api.patch).mockReset().mockResolvedValue({data:{}});wrapper.unmount();}
  });

  it('uses the saved snapshot token and server signature time for a treatment summary', async () => {
    const { wrapper, state } = await workspace('treatment_summary');
    try {
      state.selectedClientId = 22; state.selectedClient = { id: 22, agency_id: 7 };
      await flushPromises(); state.sessionClinicalSessionId = 9;
      state.outputObj = { sections: { Summary: 'DEMO QA clinical summary for a synthetic client.' }, meta: { manualSections: true } };
      state.attestAccurateAndComplete = true; state.attestMedicallyNecessary = true; await nextTick();
      vi.mocked(api.post).mockImplementation(async url => ({ data: url.endsWith('/notes') ? { note: { id: 77, signingToken: 'DEMO QA saved snapshot token' } } : url.endsWith('/sign') ? { signedAt: '2026-11-03T17:12:34Z' } : {} }));
      await state.approveNoteOutput({ afterSign: 'close' });
      expect(state.approvalError).toBe('');
      expect(api.post).toHaveBeenCalledWith('/medical-billing/notes/77/sign', expect.objectContaining({ signingToken: 'DEMO QA saved snapshot token' }), { skipGlobalLoading: true });
      expect(state.treatmentSummaryProviderSignedAt).toBe('2026-11-03T17:12:34Z');
    } finally { wrapper.unmount(); }
  });

  it('opens supervisor review without replacing the author draft and restores it on close', async () => {
    const { wrapper, state } = await workspace();
    try {
      state.draftId = 88;
      state.inputText = 'Synthetic unsaved author draft';
      state.sessionDurationMinutes = 45;
      state.activateCosignQueueItem({ id: 'cosign_71', clinicalNoteId: 71, agencyId: 7 });
      await nextTick();
      expect(state.workQueueCollapsed).toBe(false);
      expect(state.draftId).toBe(88);
      expect(state.inputText).toBe('Synthetic unsaved author draft');
      expect(state.sessionDurationMinutes).toBe(45);
      expect(wrapper.find('.na-shell--supervisor-review').exists()).toBe(true);
      state.closeSupervisorReview();
      await nextTick();
      expect(state.inputText).toBe('Synthetic unsaved author draft');
      expect(state.draftId).toBe(88);
      expect(wrapper.find('.na-shell--supervisor-review').exists()).toBe(false);
    } finally { wrapper.unmount(); }
  });

  it('advances to the next remaining note in the displayed cosign order', async () => {
    const { wrapper, state } = await workspace();
    try {
      const first = { id: 'cosign_1', clinicalNoteId: 71, agencyId: 7 };
      const second = { id: 'cosign_2', clinicalNoteId: 72, agencyId: 7 };
      const third = { id: 'cosign_3', clinicalNoteId: 73, agencyId: 7 };
      state.cosignQueueItems = [first, second, third];
      state.cosignVisibleOrder = [first.id, third.id, second.id];
      state.activateCosignQueueItem(first);
      vi.mocked(api.get).mockImplementation(async url => ({ data: url === '/me/notes-to-sign' ? {
        isSupervisor: true,
        notes: [{ id: 2, clinical_note_id: 72, agency_id: 7 }, { id: 3, clinical_note_id: 73, agency_id: 7 }]
      } : {} }));
      await state.onSupervisorReviewCompleted({ noteId: 71, agencyId: 7 });
      expect(state.supervisorReviewItem.clinicalNoteId).toBe(73);
      expect(state.workQueueCollapsed).toBe(false);
    } finally { wrapper.unmount(); }
  });

  it('does not reopen a cosign review after the user leaves during queue refresh', async () => {
    const { wrapper, state } = await workspace();
    try {
      const first = { id: 'cosign_1', clinicalNoteId: 71, agencyId: 7 };
      const second = { id: 'cosign_2', clinicalNoteId: 72, agencyId: 7 };
      state.cosignQueueItems = [first, second];
      state.activateCosignQueueItem(first);
      let resolveQueue;
      vi.mocked(api.get).mockImplementation(url => url === '/me/notes-to-sign'
        ? new Promise(resolve => { resolveQueue = resolve; }) : Promise.resolve({ data: {} }));
      const completed = state.onSupervisorReviewCompleted({ noteId: 71, agencyId: 7 });
      state.closeSupervisorReview();
      resolveQueue({ data: { isSupervisor: true, notes: [{ id: 2, clinical_note_id: 72, agency_id: 7 }] } });
      await completed;
      expect(state.supervisorReviewItem).toBeNull();
    } finally { wrapper.unmount(); }
  });

  it('a returned note cannot close a newer selected note or accept a different tenant result', async () => {
    const { wrapper, state } = await workspace();
    try {
      const first = { id: 'cosign_1', clinicalNoteId: 71, agencyId: 7 };
      const second = { id: 'cosign_2', clinicalNoteId: 72, agencyId: 7 };
      state.cosignQueueItems = [first, second];
      state.activateCosignQueueItem(first);
      let resolveQueue;
      vi.mocked(api.get).mockImplementation(url => url === '/me/notes-to-sign'
        ? new Promise(resolve => { resolveQueue = resolve; }) : Promise.resolve({ data: { items: [] } }));
      const returned = state.onSupervisorReviewReturned({ noteId: 71, agencyId: 7, action: 'changes_needed' });
      state.activateCosignQueueItem(second);
      resolveQueue({ data: { isSupervisor: true, notes: [{ id: 2, clinical_note_id: 72, agency_id: 7 }] } });
      await returned;
      expect(state.supervisorReviewItem.clinicalNoteId).toBe(72);
      vi.mocked(api.get).mockClear();
      await state.onSupervisorReviewCompleted({ noteId: 72, agencyId: 8 });
      await state.onSupervisorReviewReturned({ noteId: 71, agencyId: 7, action: 'changes_needed' });
      expect(api.get).not.toHaveBeenCalled();
      expect(state.supervisorReviewItem.clinicalNoteId).toBe(72);
    } finally { wrapper.unmount(); }
  });

  it('a delayed returned-note load cannot overwrite a newly selected author draft', async () => {
    const { wrapper, state } = await workspace();
    try {
      let resolveNote;
      vi.mocked(api.get).mockImplementation(url => url === '/medical-billing/notes/71'
        ? new Promise(resolve => { resolveNote = resolve; }) : Promise.resolve({ data: {} }));
      const loading = state.activateNoteReviewItem({ clinicalNoteId: 71, agencyId: 7 });
      await vi.waitFor(() => expect(resolveNote).toBeTypeOf('function'));
      state.clearSignedNoteViewer();
      state.draftId = 88;
      state.inputText = 'New author draft must survive';
      resolveNote({ data: { note: { id: 71, agencyId: 7, serviceCode: '90834', outputJson: { sections: { Subjective: 'Older returned note' } } } } });
      await loading;
      expect(state.signedNoteViewerId).toBeNull();
      expect(state.draftId).toBe(88);
      expect(state.inputText).toBe('New author draft must survive');
      expect(state.viewingChartNote).toBeNull();
    } finally { wrapper.unmount(); }
  });

  it('only the latest returned-note selection can populate the author workspace', async () => {
    const { wrapper, state } = await workspace();
    try {
      let resolveFirst;
      vi.mocked(api.get).mockImplementation(url => url === '/medical-billing/notes/71'
        ? new Promise(resolve => { resolveFirst = resolve; })
        : Promise.resolve({ data: url === '/medical-billing/notes/72' ? { note: { id: 72, agencyId: 7, serviceCode: '90834', outputJson: { sections: { Subjective: 'Latest selected note' } } } } : {} }));
      const first = state.activateNoteReviewItem({ clinicalNoteId: 71, agencyId: 7 });
      await state.activateNoteReviewItem({ clinicalNoteId: 72, agencyId: 7 });
      resolveFirst({ data: { note: { id: 71, agencyId: 7, outputJson: { sections: { Subjective: 'Stale note response' } } } } });
      await first;
      expect(state.signedNoteViewerId).toBe(72);
      expect(state.viewingChartNote.id).toBe(72);
      expect(state.outputObj.sections.Subjective).toBe('Latest selected note');
    } finally { wrapper.unmount(); }
  });

  it('mounts without throwing', async () => {
    const ClinicalNoteGeneratorView = (await import('../ClinicalNoteGeneratorView.vue')).default;
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/note-aid', component: ClinicalNoteGeneratorView }]
    });
    await router.push('/note-aid');
    await router.isReady();

    let captured = null;
    const wrapper = mount(ClinicalNoteGeneratorView, {
      global: {
        plugins: [router, createPinia()],
        stubs: {
          Teleport: true,
          RouterLink: true,
          ClinicalArtifactRetentionPanel: true,
          NoteAidLibraryPanel: true,
          ClinicalNoteLibrarySidebar: true,
          ClinicalNoteDetailFetcher: true,
          NoteAidTreatmentSummaryPanel: true,
          NoteAidStartPage: true,
          NoteAidQuickSessionBar: true,
          NoteAidClientPicker: true,
          NoteAidObjectiveRatings: true,
          NoteAidClientContextPanel: true,
          NoteAidCsNoteBuildPanel: true,
          NoteAidCreateClientModal: true,
          NoteAidDocumentationQueue: true,
          NoteAidTreatmentPlanImportReview: true,
          NoteAidIntakeDraftEditor: true,
          NoteAidWorkQueuePanel: true,
          NoteAidTodoListImportModal: true,
          NoteAidDiagnosisWriterModal: true,
          NoteAidTreatmentPlanStandaloneModal: true,
          NoteAidSessionContextStrip: true,
          NoteAidStructuredChartPanel: true
        },
        config: {
          errorHandler(err) {
            captured = err;
          }
        }
      }
    });
    await flushPromises();
    if (captured) {
      console.error('captured', captured);
      throw captured;
    }
    expect(wrapper.exists()).toBe(true);
    expect(wrapper.text()).toMatch(/Note Workspace|Not available|AI Note/i);
  });

  it('keeps the co-sign queue loading until the initial rows and capability arrive together', async () => {
    let finish;
    vi.mocked(api.get).mockImplementation(async url => url === '/me/notes-to-sign'
      ? await new Promise(resolve => { finish = resolve; }) : { data: {} });
    const { wrapper, state } = await workspace();
    try {
      expect(state.cosignQueueLoading).toBe(true);
      expect(api.get.mock.calls.some(([url]) => url === '/me/notes-to-sign/count')).toBe(false);
      finish({ data: { isSupervisor: true, notes: [] } });
      await flushPromises();expect(state.cosignQueueLoading).toBe(false);expect(state.canSuperviseCosign).toBe(true);
    } finally { wrapper.unmount(); }
  });
  it('does not replace the refreshed library with an older response that arrives late', async () => {
    const { wrapper, state } = await workspace();
    try {
      const finish = [];
      vi.mocked(api.get).mockImplementation(async url => url === '/clinical-notes/recent'
        ? await new Promise(resolve => finish.push(resolve)) : { data: {} });
      const first = state.loadRecent();const second = state.loadRecent();
      expect(finish).toHaveLength(2);
      finish[1]({data:{drafts:[{id:92}],signedSessions:[]}});await second;
      finish[0]({data:{drafts:[{id:91}],signedSessions:[]}});await first;
      expect(state.recentDrafts.map(row=>row.id)).toEqual([92]);expect(state.recentLoading).toBe(false);
    } finally { wrapper.unmount(); }
  });

  async function signingWorkspace(aid='h0004_note') {
    const result=await workspace(aid);
    const {state}=result;
    state.selectedClientId=22;state.selectedClient={id:22,agency_id:7,client_type:'clinical'};
    await flushPromises();
    state.sessionClinicalSessionId=9;state.sessionAppointmentId=109;
    state.initials='SYN';state.noteWriterMode='manual';
    state.outputObj={sections:{Subjective:'Synthetic session content.',Objective:'Synthetic findings.',Interventions:'Reviewed coping strategies.',Plan:'Continue care.'},meta:{manualSections:true}};
    state.chartMentalStatus={allNormal:true};state.narrivaConsentConfirmed=true;
    await nextTick();
    return result;
  }
  it.each(['h0004_note','psychotherapy','90791_intake_plan','h0031_intake'])('lists unsaved chart changes with a destination in the %s writer',async aid=>{
    const {wrapper,state}=await signingWorkspace(aid);
    try {
      state.presentingProblemDirty=true;state.diagnosisChartDirty=true;state.medicationChartDirty=true;
      await nextTick();
      const issues=state.noteSigningIssues;
      expect(issues).toEqual(expect.arrayContaining([
        expect.objectContaining({code:'problem_unsaved',section:'Presenting problem'}),
        expect.objectContaining({code:'diagnoses_unsaved',section:'Diagnoses'}),
        expect.objectContaining({code:'medications_unsaved',section:'Medications'})
      ]));
      expect(wrapper.get('[data-testid="signing-issues"]').text()).toContain('Save or cancel the diagnosis changes');
      expect(wrapper.text()).not.toContain('Complete the required note fields before signing.');
      state.presentingProblemDirty=false;state.diagnosisChartDirty=false;state.medicationChartDirty=false;
      expect(state.noteSigningIssues.some(i=>i.code.endsWith('_unsaved'))).toBe(false);
    } finally {wrapper.unmount();}
  });
  it('identifies an unchecked diagnosis confirmation for an unlicensed master’s H0004 note',async()=>{
    const {wrapper,state}=await signingWorkspace();
    try {
      state.derivedTier='intern_plus';state.assessmentContext={requiresDiagnosisConfirmation:true};state.diagnosesConfirmed=false;
      await nextTick();
      const issue=state.noteSigningIssues.find(i=>i.code==='diagnoses_confirmation');
      expect(issue.message).toContain('Confirm that you reviewed');
      await state.goToSigningIssue(issue);
      expect(wrapper.get('[data-note-field="diagnosesConfirmation"]').attributes('data-signing-attention')).toBe('true');
      await wrapper.get('[data-note-field="diagnosesConfirmation"]').setValue(true);
      expect(state.noteSigningIssues.some(i=>i.code==='diagnoses_confirmation')).toBe(false);
      expect(wrapper.findComponent({name:'ClientClinicalContextEditor'}).exists()).toBe(true);
      expect(state.canSelectProgressDiagnosis({code:'F41.1'})).toBe(true);
    } finally {wrapper.unmount();}
  });
  it('names the exact missing MSE domains while keeping H0004 exempt',async()=>{
    const {wrapper,state}=await signingWorkspace('psychotherapy');
    try {
      state.chartMentalStatus={domains:{Appearance:{option:'Appropriate'}}};
      const issue=state.noteSigningIssues.find(i=>i.code==='mse');
      expect(issue.message).toContain('Behavior');expect(issue.message).not.toContain('Appearance');
      expect(issue.mseDomain).toBe('Behavior');
      state.selectedAidId='h0004_note';state.selectedServiceCode='H0004';
      await nextTick();
      expect(state.noteSigningIssues.some(i=>i.code==='mse')).toBe(false);
    } finally {wrapper.unmount();}
  });
  it('checks codes before signing and points a P49 error to the exact diagnosis entry',async()=>{
    const {wrapper,state}=await signingWorkspace();
    try {
      state.chartDiagnoses=[{icd10_code:'R45.82',justification:'Synthetic impairment.',is_primary:1},{icd10_code:'P49',justification:'Synthetic imported entry.'}];
      await nextTick();
      const issue={code:'diagnosis_code_invalid',message:'P49 is not a billable ICD-10-CM code. Replace or remove this entry.',section:'Diagnoses',field:'code',icd10Code:'P49',diagnosisIndex:1};
      vi.mocked(api.post).mockResolvedValueOnce({data:{ready:false,issues:[issue]}});
      await state.checkSigningDiagnoses();await nextTick();
      expect(state.canConfirmAndSign).toBe(false);expect(wrapper.get('[data-testid="signing-issues"]').text()).toContain('P49');
      expect(api.post).toHaveBeenCalledWith('/medical-billing/diagnoses/check-note',expect.objectContaining({clientId:22,serviceCode:'H0004',diagnoses:expect.arrayContaining([expect.objectContaining({icd10_code:'P49'})])}),expect.anything());
      const row=document.createElement('article');row.dataset.diagnosisCode='P49';row.innerHTML='<button>Remove</button>';
      wrapper.get('[data-note-section="Diagnoses"]').element.appendChild(row);
      await state.goToSigningIssue(issue);
      expect(row.getAttribute('data-signing-attention')).toBe('true');
      state.chartDiagnoses=[state.chartDiagnoses[0]];await nextTick();
      vi.mocked(api.post).mockResolvedValueOnce({data:{ready:true,issues:[]}});
      await state.checkSigningDiagnoses();
      expect(state.diagnosisSigningIssues).toEqual([]);
    } finally {wrapper.unmount();}
  });
  it('ignores an old client’s diagnosis check after the chart changes',async()=>{
    const {wrapper,state}=await signingWorkspace();
    try {
      let finish;
      vi.mocked(api.post).mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
      const pending=state.checkSigningDiagnoses();
      state.chartDiagnoses=[{icd10_code:'F41.1',justification:'New reviewed context.'}];await nextTick();
      finish({data:{ready:false,issues:[{message:'Old diagnosis error',section:'Diagnoses'}]}});await pending;
      expect(state.diagnosisSigningIssues).toEqual([]);
    } finally {wrapper.unmount();}
  });
  it('offers a retry when diagnosis validation is unavailable',async()=>{
    const {wrapper,state}=await signingWorkspace();
    try {
      vi.mocked(api.post).mockRejectedValueOnce(Error('Temporary connection failure'));
      await state.checkSigningDiagnoses();await nextTick();
      const issue=state.noteSigningIssues.find(i=>i.code==='diagnosis_check');
      expect(issue.message).toContain('your draft is preserved');
      expect(wrapper.get('[data-testid="signing-issues"]').text()).toContain('Retry diagnosis check');
      vi.mocked(api.post).mockResolvedValueOnce({data:{ready:true,issues:[]}});
      await state.goToSigningIssue(issue);
      expect(state.diagnosisCheckError).toBe('');
    } finally {wrapper.unmount();}
  });

  it('prepares a stranded Medicaid screening from My Work without opening a therapy appointment',async()=>{
    const {wrapper,state}=await workspace('');
    try {
      vi.mocked(api.post).mockResolvedValueOnce({data:{sessionId:400,noteId:500,agencyId:7}});
      const item={id:'h0002_task_100',taskId:100,clientId:22,agencyId:7,noteKind:'h0002_screening',serviceCode:'H0002',status:'not_started'};
      await state.activateWorkQueueItem(item);
      expect(state.activeScreeningReview).toMatchObject({clinicalSessionId:400,clinicalNoteId:500,agencyId:7});
      expect(state.showActualSessionPicker).toBe(false);
      expect(api.post).toHaveBeenCalledWith('/medical-billing/screening-tasks/100/open',{},expect.anything());
    } finally {wrapper.unmount();}
  });
  it('explains a failed H0002 launch and leaves the item available for retry',async()=>{
    const {wrapper,state}=await workspace('');
    try {
      vi.mocked(api.post).mockRejectedValueOnce({response:{data:{error:{message:'Confirm Medicaid coverage in Insurance.'}}}});
      await state.activateWorkQueueItem({id:'h0002_task_100',taskId:100,agencyId:7,noteKind:'h0002_screening'});
      expect(state.activeScreeningReview).toBeNull();expect(state.screeningLaunchError).toContain('Medicaid coverage');
      expect(state.showActualSessionPicker).toBe(false);
    } finally {wrapper.unmount();}
  });
  it('removes a closed screening’s deep link without claiming it was signed',async()=>{
    const {wrapper,state,router}=await workspace('',{query:{workQueueId:'h0002_task_100',clinicalSessionId:'400',launchIntent:'h0002_review'}});
    try {
      await state.onScreeningReviewSaved({disposition:'incomplete_source'});
      expect(router.currentRoute.value.query.clinicalSessionId).toBeUndefined();
      expect(router.currentRoute.value.query.workQueueId).toBeUndefined();
      expect(state.approvalMessage).toContain('without a screening signature');
      expect(state.activeScreeningReview).toBeNull();
    } finally {wrapper.unmount();}
  });

  it('closes an unprepared screening from My Work after a source-matching disposition',async()=>{
    const {wrapper,state}=await workspace('');
    try {
      state.unpreparedScreeningTask={id:'h0002_task_100',taskId:100};state.screeningCloseReason='incomplete_source';
      vi.mocked(api.post).mockResolvedValueOnce({data:{ok:true,disposition:'incomplete_source'}});
      await state.closeUnpreparedScreening();
      expect(api.post).toHaveBeenCalledWith('/medical-billing/screening-tasks/100/close',{reason:'incomplete_source'},expect.anything());
      expect(state.unpreparedScreeningTask).toBeNull();expect(state.approvalMessage).toContain('without a screening signature');
    } finally {wrapper.unmount();}
  });

  function syntheticDraft(id = 511, revision = 'revision-511-v1') {
    return { id, draftRevision: revision, agency_id: 7, client_id: null, clinical_session_id: 942,
      service_code: '90837', date_of_service: '2026-11-06', initials: 'SYN', input_text: 'Saved synthetic narrative.',
      updated_at: '2026-11-06T10:00:00Z', output_json: { sections: {}, meta: { writerMode: 'narriva', aidId: 'code_decider' } } };
  }

  async function revisionWorkspace(query = {}) {
    const result = await workspace('code_decider', { query });
    const { state } = result;
    state.beginWorkspaceHydration();
    state.sessionClinicalSessionId = 942;
    state.sessionAppointmentId = 1942;
    state.noteWriterMode = 'narriva';
    state.draftId = 511;
    state.draftRevision = 'revision-511-v1';
    state.selectedServiceCode = '90837';
    state.initials = 'SYN';
    state.dateOfService = '2026-11-06';
    state.inputText = 'Previously saved synthetic narrative.';
    await flushPromises();
    state.endWorkspaceHydration();
    state.inputText = 'Current synthetic narrative about an intervention and response.';
    await nextTick();
    state.cancelPendingAutosave();
    api.patch.mockClear();
    return result;
  }

  it('starts a recommendation blank, restores only an explicit stored choice, and clears it for a new note', async () => {
    const { wrapper, state } = await workspace();
    try {
      expect(state.noteTreatmentRecommendation).toBe('');
      await state.loadDraftIntoWorkspace(syntheticDraft());
      expect(state.noteTreatmentRecommendation).toBe('');
      const chosen = syntheticDraft();
      chosen.output_json.meta.treatmentRecommendation = 'continue';
      await state.loadDraftIntoWorkspace(chosen);
      expect(state.noteTreatmentRecommendation).toBe('continue');
      await state.startNewNote();
      expect(state.noteTreatmentRecommendation).toBe('');
    } finally { wrapper.unmount(); }
  });

  it('repairs old route identifiers when a different saved draft is opened', async () => {
    const { wrapper, state, router } = await workspace('', { query: {
      draftId: '501', clinicalSessionId: '934', officeEventId: '83', clientId: '22',
      appointmentId: '901', billingEncounterId: '902', quickSign: '1'
    } });
    try {
      state.activeWorkQueueItemId = 'old-queue-item';
      await state.onLibrarySidebarSelect({ source: 'draft', raw: { ...syntheticDraft(), client_id: 23 },
        clientId: 23, workQueueId: 'next-queue-item', docStatus: 'started' });
      await flushPromises();
      expect(router.currentRoute.value.query).toMatchObject({ draftId: '511', clinicalSessionId: '942', clientId: '23', agencyId: '7', workQueueId: 'next-queue-item' });
      expect(router.currentRoute.value.query.officeEventId).toBeUndefined();
      expect(router.currentRoute.value.query.appointmentId).toBeUndefined();
      expect(router.currentRoute.value.query.quickSign).toBeUndefined();
      expect(state.draftRevision).toBe('revision-511-v1');
      expect(state.workspaceClinicalSessionId).toBe(942);
    } finally { wrapper.unmount(); }
  });

  it('generates against the open draft and its just-saved revision even while the URL has an older session', async () => {
    const { wrapper, state } = await revisionWorkspace({ draftId: '501', clinicalSessionId: '934' });
    let revision = 1;
    vi.mocked(api.patch).mockImplementation(async () => ({ data: { draft: syntheticDraft(511, `revision-511-v${++revision}`) } }));
    vi.mocked(api.post).mockImplementation(async (url, body) => ({ data: url === '/clinical-notes/scrub-input'
      ? { fields: body.fields, changed: false } : url === '/clinical-notes/generate'
        ? { draftId: 511, draftRevision: 'revision-511-generated', outputJson: { sections: { Narrative: 'Generated synthetic note.' }, meta: { generationReceipt: 'synthetic' } } }
        : {} }));
    try {
      state.narrivaReview = { id: 404, phase: 'pre_generation', status: 'passed', draftApprovalToken: 'review-404' };
      state.narrivaDraftApproval = { token: 'review-404', sections: ['Narrative'] };
      await state.generateNote();
      const request = vi.mocked(api.post).mock.calls.find(([url]) => url === '/clinical-notes/generate');
      expect(request).toBeTruthy();
      expect(request[1].get('draftId')).toBe('511');
      expect(request[1].get('clinicalSessionId')).toBe('942');
      expect(request[1].get('expectedRevision')).toBe('revision-511-v2');
      expect(request[1].get('inputText')).toBe('Current synthetic narrative about an intervention and response.');
      expect(vi.mocked(api.patch).mock.calls.at(-1)[1].expectedRevision).toBe('revision-511-generated');
      expect(wrapper.get('[data-testid="generated-source-narrative"] textarea').element.value)
        .toBe('Current synthetic narrative about an intervention and response.');
      expect(wrapper.get('[data-testid="generated-source-narrative"] textarea').attributes('readonly')).toBeDefined();
    } finally { wrapper.unmount(); }
  });

  it.each(['success', 'conflict'])('ignores a delayed save %s after another draft is loaded', async result => {
    const { wrapper, state } = await revisionWorkspace();
    let finish, reject;
    vi.mocked(api.patch).mockImplementationOnce(() => new Promise((resolve, fail) => { finish = resolve; reject = fail; }));
    try {
      const saving = state.autosave();
      await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
      const nextDraft = { ...syntheticDraft(612, 'revision-612-v1'), clinical_session_id: 1042, input_text: 'The next encounter has its own narrative.' };
      await state.loadDraftIntoWorkspace(nextDraft);
      if (result === 'success') finish({ data: { draft: syntheticDraft(511, 'revision-511-v2') } });
      else reject({ response: { status: 409, data: { error: { code: 'CLINICAL_DRAFT_CONFLICT', message: 'Prior draft conflict.' } } } });
      await saving;
      expect(state.draftId).toBe(612);
      expect(state.draftRevision).toBe('revision-612-v1');
      expect(state.inputText).toBe('The next encounter has its own narrative.');
      expect(state.draftSaveConflict).toBe('');
      expect(state.approvalError).not.toContain('Prior draft');
    } finally { wrapper.unmount(); }
  });

  it('preserves a conflicting draft and stops save and generation retries until the saved version is reviewed', async () => {
    const { wrapper, state } = await revisionWorkspace();
    const originalText = state.inputText;
    vi.mocked(api.patch).mockRejectedValueOnce({ response: { status: 409, data: { error: { code: 'CLINICAL_DRAFT_CONFLICT' } } } });
    try {
      await state.autosave();
      expect(state.inputText).toBe(originalText);
      expect(state.draftRevision).toBe('revision-511-v1');
      expect(state.draftSaveConflict).toContain('automatic saving is paused');
      await state.autosave();
      await state.generateNote();
      expect(api.patch).toHaveBeenCalledTimes(1);
      expect(api.post.mock.calls.some(([url]) => url === '/clinical-notes/generate')).toBe(false);
      expect(state.noteSigningIssues.some(issue => issue.code === 'draft_conflict')).toBe(true);
      await state.loadDraftIntoWorkspace(syntheticDraft(511, 'revision-511-reviewed'));
      expect(state.draftSaveConflict).toBe('');
      expect(state.draftRevision).toBe('revision-511-reviewed');
    } finally { wrapper.unmount(); }
  });

  it('pauses archived-draft retries and retains the open note during a second-tab recovery', async () => {
    const { wrapper, state } = await revisionWorkspace();
    const original = state.inputText;
    const ratings = [{objectiveId:35,raterKind:'clinician',rating:2}];
    state.sessionObjectiveRatings = ratings;
    api.patch.mockRejectedValueOnce({ response:{status:409,data:{error:{code:'CLINICAL_DRAFT_NOT_EDITABLE'}}} });
    try {
      await state.autosave();
      await state.autosave();
      await state.generateNote();
      expect(api.patch).toHaveBeenCalledTimes(1);
      expect(state.inputText).toBe(original);
      expect(state.sessionObjectiveRatings).toEqual(ratings);
      expect(state.hasUnsavedWorkspaceDraft()).toBe(true);
      const alert=wrapper.get('[data-testid="draft-save-conflict"]');
      expect(alert.text()).toContain('another tab');
      expect(alert.find('button').exists()).toBe(false);
      expect(state.noteSigningIssues.some(issue=>issue.code==='draft_conflict')).toBe(true);
      expect(api.post.mock.calls.some(([url])=>url.endsWith('/archive'))).toBe(false);
    } finally { wrapper.unmount(); }
  });
  it('shows saved archived text read-only and resumes the same draft only after a confirmed reopen', async () => {
    const {wrapper,state}=await revisionWorkspace();
    const archived={...syntheticDraft(), archived_at:'2026-11-07T10:00:00Z'};
    try {
      await state.loadDraftIntoWorkspace(archived);
      const preview=wrapper.get('[data-testid="archived-draft"]');
      expect(preview.text()).toContain(archived.input_text);
      expect(wrapper.find('textarea[aria-label="Session Narrative"]').exists()).toBe(false);
      await state.autosave();
      expect(api.patch).not.toHaveBeenCalled();
      api.post.mockImplementation(async (url,body)=>{
        if(url.endsWith('/archive')) {
          expect(body).toMatchObject({archived:false,expectedRevision:archived.draftRevision});
          expect(body).not.toHaveProperty('inputText');
          return {data:{draft:syntheticDraft(511,'revision-reopened')}};
        }
        return {data:{}};
      });
      await preview.get('button').trigger('click');
      await flushPromises();
      expect(state.draftId).toBe(511);
      expect(state.draftRevision).toBe('revision-reopened');
      expect(state.inputText).toBe(archived.input_text);
      expect(wrapper.find('[data-testid="archived-draft"]').exists()).toBe(false);
    } finally {wrapper.unmount();}
  });
  it('keeps an archived note read-only when the encounter already has a chart note', async () => {
    const {wrapper,state} = await revisionWorkspace();
    const saved={...syntheticDraft(), archived_at:'2026-11-07T10:00:00Z'};
    try {
      await state.loadDraftIntoWorkspace(saved);
      api.post.mockRejectedValueOnce({response:{status:409,data:{error:{code:'CLINICAL_DRAFT_NOT_EDITABLE',message:'This appointment already has a chart note.'}}}});
      await wrapper.get('[data-testid="archived-draft"] button').trigger('click');
      await flushPromises();
      expect(wrapper.get('[data-testid="archived-draft"]').text()).toContain('already has a chart note');
      expect(state.inputText).toBe(saved.input_text);
      expect(state.draftRevision).toBe(saved.draftRevision);
      await state.autosave();
      expect(api.patch).not.toHaveBeenCalled();
    } finally {wrapper.unmount();}
  });
  it('reads the current snapshot without submitting another reopen if a second tab already reopened the draft',async()=>{
    const {wrapper,state}=await revisionWorkspace();
    const saved={...syntheticDraft(),archived_at:'2026-11-07T10:00:00Z'};
    try {
      await state.loadDraftIntoWorkspace(saved);
      const latest=syntheticDraft(511,'reopened-elsewhere');
      api.get.mockImplementation(async url=>({data:url==='/clinical-notes/recent'?{drafts:[latest]}:{}}));
      api.post.mockRejectedValueOnce({response:{status:409,data:{error:{code:'CLINICAL_DRAFT_CONFLICT'}}}});
      await wrapper.get('[data-testid="archived-draft"] button').trigger('click');
      await flushPromises();
      expect(state.draftRevision).toBe(latest.draftRevision);
      expect(wrapper.find('[data-testid="archived-draft"]').exists()).toBe(false);
      expect(api.post.mock.calls.filter(([path])=>path.endsWith('/archive'))).toHaveLength(1);
    } finally {wrapper.unmount();}
  });
  it('preserves local content when draft creation finds an existing authored record with the same narrative', async () => {
    const { wrapper, state } = await revisionWorkspace();
    state.draftId = null;
    state.outputObj = { sections: { Narrative: 'Local reviewed wording.' }, meta: { manualSections: true } };
    const originalText = state.inputText;
    vi.mocked(api.post).mockResolvedValueOnce({ data: { draftCreated: false, draft: {
      ...syntheticDraft(), input_text: originalText, output_json: { sections: { Narrative: 'Different saved wording.' } }
    } } });
    try {
      await state.autosave();
      expect(state.inputText).toBe(originalText);
      expect(state.outputObj.sections.Narrative).toBe('Local reviewed wording.');
      expect(state.draftRevision).toBeNull();
      expect(state.draftSaveConflict).toContain('newer saved version');
      await state.autosave();
      expect(api.patch).not.toHaveBeenCalled();
    } finally { wrapper.unmount(); }
  });

  it('reloads a conflicting draft only after the clinician confirms discarding the local copy', async () => {
    const { wrapper, state } = await revisionWorkspace();
    const originalText = state.inputText;
    api.patch.mockRejectedValueOnce({ response: { status: 409, data: { error: { code: 'CLINICAL_DRAFT_CONFLICT' } } } });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    try {
      await state.autosave();
      await nextTick();
      await wrapper.get('[data-testid="draft-save-conflict"] button').trigger('click');
      expect(state.inputText).toBe(originalText);
      const fresh = syntheticDraft(511, 'revision-511-reviewed');
      api.get.mockImplementation(async url => ({ data: url === '/clinical-notes/recent' ? { drafts: [fresh] } : {} }));
      confirm.mockReturnValue(true);
      await wrapper.get('[data-testid="draft-save-conflict"] button').trigger('click');
      await flushPromises();
      expect(state.inputText).toBe('Saved synthetic narrative.');
      expect(state.draftRevision).toBe('revision-511-reviewed');
      expect(state.draftSaveConflict).toBe('');
    } finally { confirm.mockRestore(); wrapper.unmount(); }
  });

  it('ignores a late generation conflict after the clinician opens a different draft', async () => {
    const { wrapper, state } = await revisionWorkspace();
    api.patch.mockResolvedValue({ data: { draft: syntheticDraft(511, 'revision-511-v2') } });
    let reject;
    api.post.mockImplementation(async (url, body) => url === '/clinical-notes/generate'
      ? await new Promise((_resolve, fail) => { reject = fail; })
      : { data: url === '/clinical-notes/scrub-input' ? { fields: body.fields, changed: false } : {} });
    try {
      state.narrivaReview = { id: 404, phase: 'pre_generation', status: 'passed', draftApprovalToken: 'review-404' };
      state.narrivaDraftApproval = { token: 'review-404', sections: ['Narrative'] };
      const generating = state.generateNote();
      await vi.waitFor(() => expect(reject).toBeTypeOf('function'));
      await state.loadDraftIntoWorkspace({ ...syntheticDraft(612, 'revision-612-v1'), clinical_session_id: 1042, input_text: 'Next draft narrative.' });
      reject({ response: { status: 409, data: { error: { code: 'CLINICAL_DRAFT_CONFLICT', message: 'Older draft conflict.' } } } });
      await generating;
      expect(state.inputText).toBe('Next draft narrative.');
      expect(state.draftRevision).toBe('revision-612-v1');
      expect(state.generateError).not.toContain('Older draft');
      expect(state.draftSaveConflict).toBe('');
    } finally { wrapper.unmount(); }
  });

  it('uses the revision returned by a confirmed service change for the next save', async () => {
    const { wrapper, state } = await revisionWorkspace();
    state.sessionStartTimeLocal = '10:00'; state.sessionEndTimeLocal = '11:00'; state.sessionDurationMinutes = 60;
    state.sessionSourceTimezone = 'America/Denver';
    state.narrivaServiceSnapshot = { id: 942, serviceCode: '90834', sourceTimezone: 'America/Denver',
      actualTreatmentTime: { startAt: '2026-11-06T17:00:00.000Z', endAt: '2026-11-06T18:00:00.000Z', recordedAt: '2026-11-06T19:00:00Z' } };
    state.narrivaServiceReason = 'Clinician confirmed the actual service.';
    await nextTick();
    api.post.mockImplementation(async () => ({ data: { serviceCode: '90837', session: { id: 942, serviceCode: '90837' }, draftId: 511, draftRevision: 'revision-after-service' } }));
    api.patch.mockResolvedValue({ data: { draft: syntheticDraft(511, 'revision-after-save') } });
    try {
      await state.confirmNarrivaService();
      expect(api.post).toHaveBeenCalledWith('/narriva/sessions/942/service', expect.objectContaining({
        draftId: 511, expectedDraftRevision: 'revision-511-v1', serviceCode: '90837'
      }), expect.any(Object));
      expect(api.patch).toHaveBeenCalledWith('/clinical-notes/drafts/511', expect.objectContaining({
        expectedRevision: 'revision-after-service', inputText: 'Current synthetic narrative about an intervention and response.'
      }), expect.any(Object));
      expect(state.draftRevision).toBe('revision-after-save');
      expect(state.draftSaveConflict).toBe('');
    } finally { wrapper.unmount(); }
  });


  it('navigation protection flushes the latest narrative and section before opening another library draft', async () => {
    const { wrapper, state } = await revisionWorkspace();
    let finish;
    api.patch.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    try {
      state.outputObj = { sections: { Subjective: 'Previous clinician section' }, meta: {} };
      await nextTick();
      state.sectionOverrides.Subjective = 'Latest clinician section';
      state.scheduleAutosave(600);
      const opening = state.onLibrarySidebarSelect({ source: 'draft', raw: syntheticDraft(612, 'revision-612-v1') });
      await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
      expect(state.draftId).toBe(511);
      expect(state.inputText).toBe('Current synthetic narrative about an intervention and response.');
      const body = api.patch.mock.calls[0][1];
      expect(body.inputText).toContain('Current synthetic narrative');
      expect(body.outputJson.sections.Subjective).toBe('Latest clinician section');
      expect(body.expectedRevision).toBe('revision-511-v1');
      finish({ data: { draft: syntheticDraft(511, 'revision-511-v2') } });
      await opening;
      expect(state.draftId).toBe(612);
      expect(state.draftRevision).toBe('revision-612-v1');
      expect(api.patch).toHaveBeenCalledTimes(1);
    } finally { wrapper.unmount(); }
  });

  it('navigation protection retains the current note when an in-flight save and retry fail', async () => {
    const { wrapper, state } = await revisionWorkspace();
    let reject;
    api.patch.mockRejectedValue(new Error('Synthetic offline failure'));
    api.patch.mockImplementationOnce(() => new Promise((_resolve, fail) => { reject = fail; }));
    try {
      const saving = state.autosave();
      await vi.waitFor(() => expect(reject).toBeTypeOf('function'));
      const opening = state.onLibrarySidebarSelect({ source: 'draft', raw: syntheticDraft(612, 'revision-612-v1') });
      await flushPromises();
      expect(state.draftId).toBe(511);
      reject(new Error('Synthetic offline failure'));
      await saving; await opening; await nextTick();
      expect(state.draftId).toBe(511);
      expect(state.inputText).toContain('Current synthetic narrative');
      expect(wrapper.get('[data-testid="workspace-navigation-status"]').text()).toContain('Keep editing');
      expect(wrapper.get('[data-testid="workspace-navigation-status"]').text()).toContain('Try saving again');
      await wrapper.get('[data-testid="workspace-navigation-status"] button').trigger('click');
      expect(state.draftId).toBe(511);
      expect(state.inputText).toContain('Current synthetic narrative');
      expect(state.pendingWorkspaceNavigation).toBeNull();
    } finally { wrapper.unmount(); }
  });

  it('navigation protection saves text entered during a pending save before opening the next queue item', async () => {
    const { wrapper, state } = await revisionWorkspace();
    const finishes = [];
    api.patch.mockImplementation(() => new Promise(resolve => finishes.push(resolve)));
    try {
      const saving = state.autosave();
      await vi.waitFor(() => expect(finishes).toHaveLength(1));
      const opening = state.activateWorkQueueItem({ id: 'draft-only-612', draftOnly: true, rawDraft: syntheticDraft(612, 'revision-612-v1') });
      state.inputText += ' Added while saving.';
      await nextTick();
      finishes[0]({ data: { draft: syntheticDraft(511, 'revision-511-v2') } });
      await saving;
      await vi.waitFor(() => expect(finishes).toHaveLength(2));
      expect(state.draftId).toBe(511);
      expect(api.patch.mock.calls[1][1]).toMatchObject({ expectedRevision: 'revision-511-v2', inputText: expect.stringContaining('Added while saving.') });
      finishes[1]({ data: { draft: syntheticDraft(511, 'revision-511-v3') } });
      await opening;
      expect(state.draftId).toBe(612);
      expect(api.patch).toHaveBeenCalledTimes(2);
    } finally { wrapper.unmount(); }
  });

  it('navigation protection acknowledges only serialized Smart Notes fields and saves nested edits made during the request', async () => {
    const { wrapper, state } = await revisionWorkspace();
    const bodies = [];
    const finishes = [];
    api.patch.mockImplementation((_url, body) => {
      // Axios serializes at dispatch. Do not let this assertion observe a later
      // mutation of the same object reference captured by a mock call.
      bodies.push(JSON.parse(JSON.stringify(body)));
      return new Promise(resolve => finishes.push(resolve));
    });
    try {
      state.noteWriterMode = 'smart_notes';
      state.csNoteBuildState.sessionFocus = 'First synthetic guided answer.';
      await nextTick(); state.cancelPendingAutosave();
      const saving = state.autosave();
      await vi.waitFor(() => expect(finishes).toHaveLength(1));
      expect(bodies[0].outputJson.meta.smartNotes.sessionFocus).toBe('First synthetic guided answer.');
      const opening = state.onLibrarySidebarSelect({ source: 'draft', raw: syntheticDraft(612, 'revision-612-v1') });
      state.csNoteBuildState.sessionFocus = 'Later nested guided answer while saving.';
      await nextTick();
      finishes[0]({ data: { draft: syntheticDraft(511, 'revision-511-v2') } });
      await saving;
      await vi.waitFor(() => expect(finishes).toHaveLength(2));
      expect(state.draftId).toBe(511);
      expect(bodies[0].outputJson.meta.smartNotes.sessionFocus).toBe('First synthetic guided answer.');
      expect(bodies[1].outputJson.meta.smartNotes.sessionFocus).toBe('Later nested guided answer while saving.');
      expect(bodies[1].expectedRevision).toBe('revision-511-v2');
      finishes[1]({ data: { draft: syntheticDraft(511, 'revision-511-v3') } });
      await opening;
      expect(state.draftId).toBe(612);
    } finally { wrapper.unmount(); }
  });

  it('navigation protection preserves conflicts until an explicit discard instead of refreshing a token', async () => {
    const { wrapper, state } = await revisionWorkspace();
    api.patch.mockRejectedValue({ response: { status: 409, data: { error: { code: 'CLINICAL_DRAFT_CONFLICT' } } } });
    try {
      const target = { source: 'draft', raw: syntheticDraft(612, 'revision-612-v1') };
      await state.onLibrarySidebarSelect(target); await nextTick();
      expect(state.draftId).toBe(511);
      expect(state.draftRevision).toBe('revision-511-v1');
      expect(state.inputText).toContain('Current synthetic narrative');
      expect(api.patch).toHaveBeenCalledTimes(1);
      api.get.mockClear();
      const buttons = wrapper.get('[data-testid="workspace-navigation-status"]').findAll('button');
      await buttons.find(button => button.text().startsWith('Discard unsaved')).trigger('click');
      await flushPromises();
      expect(state.draftId).toBe(612);
      expect(state.draftRevision).toBe('revision-612-v1');
      expect(api.patch).toHaveBeenCalledTimes(1);
      expect(api.get.mock.calls.some(([url]) => url.includes('/drafts/511') || url === '/clinical-notes/recent')).toBe(false);
    } finally { wrapper.unmount(); }
  });

  it('navigation protection keeps Close and Back in the current draft after a failed save', async () => {
    const { wrapper, state, router } = await revisionWorkspace({ draftId: '511', clinicalSessionId: '942' });
    api.patch.mockRejectedValue(new Error('Synthetic offline failure'));
    try {
      const before = router.currentRoute.value.fullPath;
      expect(await state.closeNoteWorkspace()).toBe(false);
      expect(state.draftId).toBe(511);
      expect(state.inputText).toContain('Current synthetic narrative');
      await state.backFromClinicalWorkspace();
      expect(router.currentRoute.value.fullPath).toBe(before);
      expect(state.draftId).toBe(511);
      expect(state.inputText).toContain('Current synthetic narrative');
    } finally { wrapper.unmount(); }
  });

  it('navigation protection blocks leaving the route on failure and retries the chosen route after a confirmed save', async () => {
    const { wrapper, state, router } = await revisionWorkspace();
    api.patch.mockRejectedValue(new Error('Synthetic offline failure'));
    try {
      await router.push('/my-schedule'); await nextTick();
      expect(router.currentRoute.value.path).toBe('/note-aid');
      expect(state.inputText).toContain('Current synthetic narrative');
      api.patch.mockResolvedValue({ data: { draft: syntheticDraft(511, 'revision-511-v2') } });
      const buttons = wrapper.get('[data-testid="workspace-navigation-status"]').findAll('button');
      await buttons.find(button => button.text() === 'Try saving again').trigger('click');
      await flushPromises();
      expect(router.currentRoute.value.path).toBe('/my-schedule');
      expect(api.patch.mock.calls.at(-1)[1].expectedRevision).toBe('revision-511-v1');
    } finally { wrapper.unmount(); }
  });

  it('navigation protection blocks a same-component route change before its query can replace the current note', async () => {
    const { wrapper, state, router } = await revisionWorkspace({ draftId: '511', clinicalSessionId: '942' });
    api.patch.mockRejectedValue(new Error('Synthetic offline failure'));
    try {
      await router.push({ path: '/note-aid', query: { draftId: '612', clinicalSessionId: '1042' } });
      expect(router.currentRoute.value.query.draftId).toBe('511');
      expect(state.draftId).toBe(511);
      expect(state.inputText).toContain('Current synthetic narrative');
    } finally { wrapper.unmount(); }
  });

  it('navigation protection applies one explicit discard to the requested same-route queue selection', async () => {
    const { wrapper, state, router } = await revisionWorkspace({ draftId: '511', clinicalSessionId: '942' });
    const next = { id: 'draft-only-612', draftOnly: true, rawDraft: syntheticDraft(612, 'revision-612-v1') };
    state.workQueueItems = [next];
    api.patch.mockRejectedValue(new Error('Synthetic offline failure'));
    try {
      await router.push({ path: '/note-aid', query: { workQueueId: next.id } });
      await nextTick();
      expect(state.draftId).toBe(511);
      const buttons = wrapper.get('[data-testid="workspace-navigation-status"]').findAll('button');
      await buttons.find(button => button.text().startsWith('Discard unsaved')).trigger('click');
      await flushPromises();
      expect(state.draftId).toBe(612);
      expect(state.pendingWorkspaceNavigation).toBeNull();
      expect(api.patch).toHaveBeenCalledTimes(1);
    } finally { wrapper.unmount(); }
  });

  it.each(['new typing', 'new selection'])('navigation protection ignores a delayed route draft lookup after %s', async change => {
    const { wrapper, state, router } = await revisionWorkspace({ draftId: '511', clinicalSessionId: '942' });
    let finishLookup;
    api.patch.mockResolvedValue({ data: { draft: syntheticDraft(511, 'revision-511-v2') } });
    api.get.mockImplementation(async (url, options) => url === '/clinical-notes/recent' && String(options?.params?.draftId) === '612'
      ? await new Promise(resolve => { finishLookup = resolve; }) : { data: {} });
    try {
      await router.push({ path: '/note-aid', query: { draftId: '612' } });
      await vi.waitFor(() => expect(finishLookup).toBeTypeOf('function'));
      if (change === 'new typing') {
        state.inputText = 'New local text while another draft is being found.';
        await nextTick(); state.cancelPendingAutosave();
        api.patch.mockRejectedValue(new Error('Synthetic offline failure'));
      } else {
        state.recentDrafts = [{ ...syntheticDraft(733, 'revision-733-v1'), input_text: 'Newer chosen draft.' }];
        await router.push({ path: '/note-aid', query: { draftId: '733' } });
        await flushPromises();
        expect(state.draftId).toBe(733);
      }
      finishLookup({ data: { drafts: [syntheticDraft(612, 'revision-612-v1')] } });
      await flushPromises();
      if (change === 'new typing') {
        expect(state.draftId).toBe(511);
        expect(state.inputText).toBe('New local text while another draft is being found.');
        expect(state.pendingWorkspaceNavigation).not.toBeNull();
      } else {
        expect(state.draftId).toBe(733);
        expect(state.inputText).toBe('Newer chosen draft.');
        expect(router.currentRoute.value.query.draftId).toBe('733');
      }
    } finally { wrapper.unmount(); }
  });

  it.each(['hydration', 'signing'])('navigation protection makes source controls inert during %s and restores editing afterward', async phase => {
    const { wrapper, state } = await revisionWorkspace();
    try {
      if (phase === 'hydration') state.beginWorkspaceHydration();
      else state.approvingNote = true;
      await nextTick();
      const editor = wrapper.get('[data-note-workspace]');
      const narrative = wrapper.get('textarea[aria-label="Session Narrative"]');
      expect(editor.attributes('inert')).toBeDefined();
      expect(editor.attributes('aria-busy')).toBe('true');
      expect(narrative.element.closest('[data-note-workspace][inert]')).toBe(editor.element);
      expect(wrapper.get('[data-testid="workspace-editing-paused"]').element.closest('[inert]')).toBeNull();
      if (phase === 'hydration') state.endWorkspaceHydration();
      else state.approvingNote = false;
      await nextTick();
      expect(editor.attributes('inert')).toBeUndefined();
      expect(editor.attributes('aria-busy')).toBe('false');
      expect(wrapper.find('[data-testid="workspace-editing-paused"]').exists()).toBe(false);
    } finally { wrapper.unmount(); }
  });

  it('navigation protection does not mistake a draft save for separately unsaved chart edits', async () => {
    const { wrapper, state } = await revisionWorkspace();
    try {
      state.medicationChartDirty = true;
      await state.onLibrarySidebarSelect({ source: 'draft', raw: syntheticDraft(612, 'revision-612-v1') }); await nextTick();
      expect(state.draftId).toBe(511);
      expect(api.patch).not.toHaveBeenCalled();
      expect(state.workspaceNavigationMessage).toContain('Draft autosave does not save those chart changes');
      expect(state.pendingWorkspaceNavigation).toBeNull();
      expect(wrapper.find('[data-testid="workspace-navigation-status"] button').exists()).toBe(false);
    } finally { wrapper.unmount(); }
  });

  it('navigation protection warns before closing a dirty tab and removes the warning after unmount', async () => {
    const { wrapper, state } = await revisionWorkspace();
    const dirty = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(dirty); expect(dirty.defaultPrevented).toBe(true);
    api.patch.mockResolvedValue({ data: { draft: syntheticDraft(511, 'revision-511-v2') } });
    await state.autosave();
    const saved = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(saved); expect(saved.defaultPrevented).toBe(false);
    state.inputText += ' Still local.';
    await nextTick(); wrapper.unmount();
    const removed = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(removed); expect(removed.defaultPrevented).toBe(false);
  });

  it('navigation protection blocks new-note creation during generation and preserves unsaved text on failed saving', async () => {
    const { wrapper, state } = await revisionWorkspace();
    api.patch.mockRejectedValue(new Error('Synthetic offline failure'));
    try {
      state.generating = true;
      expect(await state.startNewNote()).toBe(false);
      expect(api.patch).not.toHaveBeenCalled();
      expect(state.inputText).toContain('Current synthetic narrative');
      state.generating = false;
      expect(await state.startNewNote()).toBe(false);
      expect(state.draftId).toBe(511);
      expect(state.inputText).toContain('Current synthetic narrative');
    } finally { wrapper.unmount(); }
  });

  it.each(['library', 'queue'])('navigation protection keeps local changes when the already open draft is selected again from the %s', async source => {
    const { wrapper, state } = await revisionWorkspace();
    try {
      const raw = syntheticDraft(511, 'older-sidebar-revision');
      if (source === 'library') await state.onLibrarySidebarSelect({ source: 'draft', raw });
      else await state.activateWorkQueueItem({ id: 'draft-only-511', draftOnly: true, rawDraft: raw });
      expect(state.inputText).toContain('Current synthetic narrative');
      expect(state.draftRevision).toBe('revision-511-v1');
      expect(api.patch).not.toHaveBeenCalled();
    } finally { wrapper.unmount(); }
  });

  it('navigation protection retains new guided answers after failed saving until the clinician explicitly discards them', async () => {
    const { wrapper, state } = await workspace();
    try {
      state.sessionClinicalSessionId = 942;
      state.sessionAppointmentId = 1942;
      state.noteWriterMode = 'smart_notes';
      state.outputObj = null;
      state.inputText = '';
      await nextTick();
      state.csNoteBuildState = { ...state.csNoteBuildState, sessionFocus: 'Unfinished synthetic guided answer.' };
      await nextTick();
      state.cancelPendingAutosave();
      api.post.mockClear(); api.patch.mockClear();
      const target = { source: 'draft', raw: syntheticDraft(612, 'revision-612-v1') };
      await state.onLibrarySidebarSelect(target); await nextTick();
      expect(state.draftId).toBeNull();
      expect(state.csNoteBuildState.sessionFocus).toBe('Unfinished synthetic guided answer.');
      expect(wrapper.get('[data-testid="workspace-navigation-status"]').text()).toContain('server did not confirm this draft save');
      expect(api.post.mock.calls.some(([url]) => url === '/clinical-notes/drafts')).toBe(true);
      expect(api.patch).not.toHaveBeenCalled();
      const dirty = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(dirty); expect(dirty.defaultPrevented).toBe(true);
      const buttons = wrapper.get('[data-testid="workspace-navigation-status"]').findAll('button');
      await buttons.find(button => button.text().startsWith('Discard unsaved')).trigger('click');
      await flushPromises();
      expect(state.draftId).toBe(612);
      expect(state.csNoteBuildState.sessionFocus).toBe('');
    } finally { wrapper.unmount(); }
  });

  it('navigation protection does not carry a completed signature bypass into the next editable draft', async () => {
    const { wrapper, state, router } = await workspace('h0004_note');
    const nextDraft = { ...syntheticDraft(612, 'revision-612-v1'), client_id: 22, service_code: 'H0004',
      output_json: { sections: {}, meta: { writerMode: 'narriva', aidId: 'h0004_note' } } };
    const plan = { id: 91, agency_id: 7, client_id: 22, status: 'active', effective_date: '2026-10-20', goals: [] };
    api.get.mockImplementation(async url => ({ data: url === '/medical-billing/clients/22/chart'
      ? { latestPlan: plan, plans: [plan], documentationPlans: [plan] }
      : url === '/clinical-notes/recent' ? { drafts: [nextDraft] }
      : url === '/clients/22' ? { id: 22, agency_id: 7 } : {} }));
    let signing;
    let frames;
    const pendingFrames = [];
    try {
      state.selectedClientId = 22; state.selectedClient = { id: 22, agency_id: 7 };
      await flushPromises();
      state.sessionLocationLabel = 'Booked synthetic office';
      state.sessionClinicalSessionId = 9; state.sessionAppointmentId = 109; state.draftId = 42;
      state.dateOfService = '2026-11-03'; state.noteWriterMode = 'narriva';
      state.chartTreatmentPlans = [plan]; state.latestTreatmentPlan = plan;
      state.documentationPlanKeys = new Set(['7:22:91']);
      state.inputText = 'Synthetic source entered before signing.';
      state.outputObj = { sections: { Narrative: 'Synthetic encounter.' }, meta: { generationReceipt: 'test' } };
      state.narrivaConsentConfirmed = true;
      state.recentDrafts = [nextDraft];
      await flushPromises();
      state.attestAccurateAndComplete = true; state.attestMedicallyNecessary = true; state.attestAiContentReviewed = true;
      state.narrivaReview = { id: 30, phase: 'output', status: 'passed' };
      expect(state.nextInProgressRow.raw.id).toBe(612);
      api.post.mockImplementation(async url => ({ data: url.endsWith('/notes') ? { note: { id: 77, signingToken: 'synthetic' } }
        : url.endsWith('/sign') ? { signedAt: '2026-11-03T17:12:34Z' } : {} }));
      // Hold the final scroll so the prior sign flow is still pending after the
      // next draft has hydrated and can accept clinician input.
      frames = vi.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => {
        pendingFrames.push(callback); return pendingFrames.length;
      });
      signing = state.approveNoteOutput({ afterSign: 'progress' });
      await vi.waitFor(() => {
        expect(state.draftId).toBe(612);
        expect(state.isWorkspaceHydrating()).toBe(false);
        expect(pendingFrames.length).toBeGreaterThan(0);
      });
      expect(state.approvingNote).toBe(true);
      state.inputText = 'New local text in the next synthetic draft.';
      await nextTick();
      const dirty = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(dirty); expect(dirty.defaultPrevented).toBe(true);
      await router.push('/my-schedule');
      expect(router.currentRoute.value.path).toBe('/note-aid');
      expect(state.inputText).toBe('New local text in the next synthetic draft.');
    } finally {
      frames?.mockRestore();
      for (const callback of pendingFrames) callback(performance.now());
      if (signing) await signing;
      wrapper.unmount();
    }
  });

  async function intakeSourceWorkspace({ chart, draft = null, enrollment = {}, activeAgencyId = 7 }) {
    if (activeAgencyId !== 7) agencyFixture.additionalAgencies = [{ id: activeAgencyId, name: 'Synthetic second agency' }];
    const result = await workspace();
    const { state } = result;
    api.get.mockImplementation(async (url, options) => ({ data:
      url === '/medical-billing/clients/22/chart' ? (typeof chart === 'function' ? chart(options.params.agencyId) : chart)
        : url === '/clients/22/records-copy-blocks' ? enrollment
        : url === '/clients/22/intake-note' ? { draft }
        : url === '/clients/22' ? { id: 22, agency_id: 7 } : {} }));
    state.sessionClinicalSessionId = 942; state.sessionAppointmentId = 1942;
    state.noteWriterMode = 'narriva';
    state.clientAgencyMembershipIds = activeAgencyId === 7 ? [7] : [7, activeAgencyId];
    state.noteAidAgencyChoiceId = activeAgencyId;
    state.selectedClient = { id: 22, agency_id: 7, client_type: 'clinical' };
    state.selectedClientId = 22;
    await flushPromises();
    await Promise.all([state.loadClientTreatmentPlan(22), state.loadClientIntakeSummary(22)]);
    await nextTick();
    state.cancelPendingAutosave();
    return result;
  }

  it('clinical source isolation keeps enrollment narrative out of completed intake status and plan source text', async () => {
    const enrollment = 'ENROLLMENT-ONLY: Synthetic paperwork submitted when joining the practice, longer than forty characters.';
    const { wrapper, state } = await intakeSourceWorkspace({
      chart: { treatmentPlanIntakeStatus: 'none', intakeNotes: [] },
      enrollment: { clinicalDeidentified: enrollment, intakeNarrative: 'Synthetic enrollment summary.' }
    });
    try {
      expect(state.intakeOnFile).toBe(false);
      expect(state.clinicalIntakeStatus).toBe('none');
      expect(state.intakeSummary).toBe('');
      expect(state.enrollmentSummary).toContain(enrollment);
      expect(wrapper.getComponent({ name: 'NoteAidClientContextPanel' }).props()).toMatchObject({
        intakeOnFile: false, clinicalIntakeStatus: 'none', intakeSummary: '', enrollmentSummary: expect.stringContaining(enrollment)
      });
      await state.useIntakeToInformPlan();
      expect(state.pastedPlanText).not.toContain('ENROLLMENT-ONLY');
      expect(state.pastedPlanText).not.toContain('Synthetic enrollment summary');
    } finally { wrapper.unmount(); }
  });

  it('clinical source isolation preserves imported clinical intake availability and labels its preview as imported', async () => {
    const clinicalText = 'IMPORTED-CLINICAL: Synthetic prior H0031 clinical assessment.';
    const { wrapper, state } = await intakeSourceWorkspace({
      chart: { treatmentPlanIntakeStatus: 'imported_available', intakeNotes: [
        { id: 717, service_code: 'H0031', status: 'draft', records_import: true, available_for_care: true }
      ] },
      draft: { id: 717, draftRevision: 'synthetic-ack-revision', serviceCode: 'H0031', status: 'draft', recordsImport: true,
        sections: [{ label: 'Assessment', body: clinicalText }] },
      enrollment: { intakeNarrative: 'ENROLLMENT-ONLY: Separate synthetic paperwork summary.' }
    });
    try {
      expect(state.intakeOnFile).toBe(true);
      expect(state.clinicalIntakeStatus).toBe('imported_available');
      expect(state.intakePreviewLabel).toBe('Imported clinical intake');
      expect(state.intakeSummary).toContain(clinicalText);
      expect(state.intakeSummary).not.toContain('ENROLLMENT-ONLY');
      expect(wrapper.getComponent({ name: 'NoteAidClientContextPanel' }).props()).toMatchObject({
        clinicalIntakeStatus: 'imported_available', intakePreviewLabel: 'Imported clinical intake'
      });
      await state.useIntakeToInformPlan();
      expect(state.pastedPlanText).toContain(clinicalText);
      expect(state.pastedPlanText).not.toContain('ENROLLMENT-ONLY');
    } finally { wrapper.unmount(); }
  });

  it.each(['none', 'draft'])('clinical source isolation respects authoritative %s despite stale final rows and another agency intake', async status => {
    const foreign = { id: 999, service_code: 'H0031', status: 'final' };
    const { wrapper, state } = await intakeSourceWorkspace({ activeAgencyId: 8,
      chart: agencyId => Number(agencyId) === 8
        ? { treatmentPlanIntakeStatus: status, intakeNotes: [{ id: 718, service_code: 'H0031', status: 'final' }], intakeContext: { presentingProblem: 'Active agency context.' } }
        : { treatmentPlanIntakeStatus: 'signed', intakeNotes: [foreign], intakeContext: { presentingProblem: 'FOREIGN-AGENCY context.' } },
      draft: { id: 999, draftRevision: 'synthetic-ack-revision', serviceCode: 'H0031', status: 'final', sections: [{ label: 'Assessment', body: 'FOREIGN-AGENCY clinical intake.' }] }
    });
    try {
      expect(state.chartAgencyIdForSave).toBe(8);
      state.intakeImportedOnce = true; state.intakeDraftFinalized = true;
      state.chartNotesMeta = [{ title: 'Intake completed', service_code: 'H0031' }];
      expect(state.clinicalIntakeStatus).toBe(status);
      expect(state.intakeOnFile).toBe(false);
      expect(state.intakeSummary).toBe('');
      expect(state.chartIntakeContext.presentingProblem).toBe('Active agency context.');
      await state.useIntakeToInformPlan();
      expect(state.pastedPlanText).not.toContain('FOREIGN-AGENCY');
    } finally { wrapper.unmount(); }
  });

  it.each(['client', 'agency'])('clinical source isolation clears old previews and ignores late responses after a %s change', async scope => {
    if (scope === 'agency') agencyFixture.additionalAgencies = [{ id: 8, name: 'Synthetic second agency' }];
    const { wrapper, state } = await workspace();
    const oldResponses = [];
    let holdOld = true;
    const chart = (id, marker) => ({ treatmentPlanIntakeStatus: 'signed',
      intakeNotes: [{ id, service_code: 'H0031', status: 'final' }],
      intakeContext: { presentingProblem: marker } });
    api.get.mockImplementation(async (url, options) => {
      const clientId = Number(url.match(/\/clients\/(\d+)/)?.[1] || 0);
      const agencyId = Number(url.endsWith('/chart') ? options.params.agencyId : state.chartAgencyIdForSave);
      const old = clientId === 22 && agencyId === 7;
      const id = old ? 722 : 723;
      const marker = old ? 'OLD-SCOPE' : 'CURRENT-SCOPE';
      const data = url.endsWith('/chart') ? chart(id, marker)
        : url.endsWith('/records-copy-blocks') ? { intakeNarrative: `${marker} synthetic enrollment paperwork.` }
        : url.endsWith('/intake-note') ? { draft: { id, serviceCode: 'H0031', status: 'final',
          sections: [{ label: 'Assessment', body: `${marker} synthetic clinical intake.` }] } }
        : url === `/clients/${clientId}` ? { id: clientId, agency_id: 7 } : {};
      if (holdOld && old && (url.endsWith('/chart') || url.endsWith('/records-copy-blocks'))) {
        return await new Promise(resolve => oldResponses.push(() => resolve({ data })));
      }
      return { data };
    });
    try {
      state.clientAgencyMembershipIds = scope === 'agency' ? [7, 8] : [7];
      state.noteAidAgencyChoiceId = 7;
      state.selectedClient = { id: 22, agency_id: 7 }; state.selectedClientId = 22;
      await vi.waitFor(() => expect(oldResponses.length).toBeGreaterThan(0));
      // Model a previously shown old preview while the old refresh is pending.
      state.enrollmentSummary = 'OLD-SCOPE previously shown enrollment.';
      state.clinicalIntakeDraftSource = { clientId: 22, agencyId: 7, draft: { id: 722, draftRevision: 'synthetic-ack-revision', serviceCode: 'H0031', status: 'final', sections: [{ body: 'OLD-SCOPE previous clinical intake.' }] } };
      state.chartIntakeSource = { clientId: 22, agencyId: 7, status: 'signed', intakeNotes: [{ id: 722, service_code: 'H0031', status: 'final' }] };
      if (scope === 'client') {
        state.selectedClient = { id: 23, agency_id: 7 }; state.selectedClientId = 23;
      } else {
        state.noteAidAgencyChoiceId = 8;
      }
      expect(state.enrollmentSummary).toBe('');
      expect(state.intakeSummary).toBe('');
      holdOld = false;
      await flushPromises();
      const currentClient = scope === 'client' ? 23 : 22;
      await Promise.all([state.loadClientTreatmentPlan(currentClient), state.loadClientIntakeSummary(currentClient)]);
      await nextTick();
      expect(state.chartAgencyIdForSave).toBe(scope === 'agency' ? 8 : 7);
      expect(state.enrollmentSummary).toContain('CURRENT-SCOPE');
      expect(state.intakeSummary).toContain('CURRENT-SCOPE');
      for (const finish of oldResponses.splice(0)) finish();
      await flushPromises();
      expect(state.clinicalIntakeStatus).toBe('signed');
      expect(state.enrollmentSummary).toContain('CURRENT-SCOPE');
      expect(state.intakeSummary).toContain('CURRENT-SCOPE');
      expect(state.chartIntakeContext.presentingProblem).toBe('CURRENT-SCOPE');
      expect(state.enrollmentSummary + state.intakeSummary).not.toContain('OLD-SCOPE');
    } finally {
      for (const finish of oldResponses) finish();
      wrapper.unmount();
    }
  });


  it.each([{}, { draft: { id: 511 } }, { draft: { id: 999, draftRevision: 'wrong-note' } }])('Package03 never reports a malformed save receipt as saved: %j', async response => {
    const { wrapper, state } = await revisionWorkspace();
    const before = state.inputText;
    api.patch.mockResolvedValueOnce({ data: response });
    try {
      expect(await state.autosave()).not.toBe(true);
      expect(state.inputText).toBe(before);
      expect(state.draftRevision).toBe('revision-511-v1');
      expect(state.draftSaveFailure).toContain('server did not confirm');
      expect(state.workspaceDraftDirty).toBe(true);
      expect(state.draftSaveStatus).toContain('not saved');
    } finally { wrapper.unmount(); }
  });

  it('Package03 ignores a save acknowledgment after the signed-in actor changes', async () => {
    const { wrapper, state } = await revisionWorkspace(); let finish;
    api.patch.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    try {
      const saving = state.autosave();
      await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
      actorFixture.id = 502;
      finish({ data: { draft: syntheticDraft(511, 'old-actor-result') } });
      await saving;
      expect(state.draftRevision).toBe('revision-511-v1');
      expect(state.inputText).toContain('Current synthetic narrative');
      expect(state.autosaveState).not.toBe('Saved to server');
    } finally { actorFixture.id = 501; wrapper.unmount(); }
  });

  it('Package03 distinguishes an acknowledged older save from newer unsaved typing', async () => {
    const { wrapper, state } = await revisionWorkspace(); let finish;
    api.patch.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    try {
      const saving = state.autosave();
      await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
      state.inputText += ' New text while the request is in flight.';
      await nextTick();
      finish({ data: { draft: syntheticDraft(511, 'ack-v2') } });
      await saving;
      expect(state.workspaceDraftDirty).toBe(true);
      expect(state.draftSaveStatus).toBe('Changes waiting to save');
      expect(state.inputText).toContain('New text while');
      state.cancelPendingAutosave();
    } finally { wrapper.unmount(); }
  });

  it('Package03 saves a deliberate narrative clear with the current revision', async () => {
    const { wrapper, state } = await revisionWorkspace();
    try {
      state.inputText = '';
      await nextTick(); state.cancelPendingAutosave();
      await state.autosave();
      const sent = api.patch.mock.calls.find(([url]) => url === '/clinical-notes/drafts/511')[1];
      expect(sent.inputText).toBe('');
      expect(sent.expectedRevision).toBe('revision-511-v1');
      expect(sent.attendanceIntent).toBeUndefined();
      expect(state.workspaceDraftDirty).toBe(false);
    } finally { wrapper.unmount(); }
  });

  it('Package03 saves unfinished Smart Notes answers even before a narrative exists', async () => {
    const { wrapper, state } = await workspace();
    try {
      state.sessionClinicalSessionId = 942; state.sessionAppointmentId = 1942;
      state.noteWriterMode = 'smart_notes'; state.outputObj = null; state.inputText = '';
      await nextTick();
      state.csNoteBuildState = { ...state.csNoteBuildState, sessionFocus: 'An unfinished synthetic guided answer.' };
      await nextTick(); state.cancelPendingAutosave();
      api.post.mockImplementation(async (url, body) => ({ data: url === '/clinical-notes/drafts'
        ? { draftCreated: true, draft: { id: 700, draftRevision: 'guided-revision', input_text: '', output_json: body.outputJson } } : {} }));
      expect(await state.autosave()).toBe(true);
      const sent = api.post.mock.calls.find(([url]) => url === '/clinical-notes/drafts')[1];
      expect(sent.outputJson.meta.smartNotes.sessionFocus).toBe('An unfinished synthetic guided answer.');
      expect(sent.attendanceIntent).toBeUndefined();
      expect(state.draftId).toBe(700);
      expect(state.draftRevision).toBe('guided-revision');
    } finally { wrapper.unmount(); }
  });

  it('Package03 copies only reviewed historical text and waits for an explicit restore save', async () => {
    const { wrapper, state } = await revisionWorkspace();
    try {
      state.outputObj = { sections: { Narrative: 'Current authored section.' }, meta: { writerMode: 'narriva', generationReceipt: 'current-generation', narrivaPreflight: { reviewId: 88, sourceHash: 'old-review' }, clinicalSessionId: 942 } };
      state.chartMentalStatus = { Appearance: 'Current chart value' };
      state.sessionStartTimeLocal = '10:00'; state.sessionEndTimeLocal = '11:00';
      await nextTick(); state.endWorkspaceHydration(); state.cancelPendingAutosave();
      state.narrivaDraftApproval = { token: 'current-review' };
      state.narrivaReview = { id: 88, status: 'passed', quickSignEligible: true };
      const expectedRevision = state.draftRevision;
      const beforeScope = state.draftContinuityScopeKey;
      const restored = await state.applySavedDraftText({ historyId: '101', scopeKey: beforeScope,
        comparisonFingerprint: JSON.stringify(state.workspaceAuthoredText),
        text: { inputText: 'Earlier source narrative.', sections: { Narrative: 'Earlier authored section.' },
          meta: { clinicalSessionId: 666, generationReceipt: 'historic-secret', structuredChart: { mentalStatusExam: { Appearance: 'Wrong' } } },
          dateOfService: '1999-01-01' } });
      expect(restored).toBe(true);
      expect(state.inputText).toBe('Earlier source narrative.');
      expect(state.outputObj.sections.Narrative).toBe('Earlier authored section.');
      expect(state.outputObj.meta.generationReceipt).toBeUndefined();
      expect(state.outputObj.meta.narrivaPreflight).toBeUndefined();
      expect(state.chartMentalStatus).toEqual({ Appearance: 'Current chart value' });
      expect(state.sessionClinicalSessionId).toBe(942);
      expect(state.dateOfService).toBe('2026-11-06');
      expect(state.draftRevision).toBe(expectedRevision);
      expect(state.narrivaDraftApproval).toBeNull(); expect(state.narrivaReview).toBeNull();
      api.patch.mockClear();
      expect(await state.autosave()).toBe(false);
      expect(api.patch).not.toHaveBeenCalled();
      expect(state.pendingTextRestore.historyId).toBe('101');
      await state.autosave({ confirmRestoredText: true });
      expect(api.patch).toHaveBeenCalledWith('/clinical-notes/drafts/511', {
        agencyId: 7, expectedRevision, restoredFromHistoryId: '101',
        restoredText: { inputText: 'Earlier source narrative.', sections: { Narrative: 'Earlier authored section.' } }
      }, expect.anything());
      expect(state.pendingTextRestore).toBeNull();
    } finally { wrapper.unmount(); }
  });

  it('Package03 rejects stale comparisons, dirty-history restoration, and signed-note restoration', async () => {
    const { wrapper, state } = await revisionWorkspace();
    try {
      const choice = { historyId: '101', scopeKey: state.draftContinuityScopeKey,
        comparisonFingerprint: JSON.stringify(state.workspaceAuthoredText), text: { inputText: 'Earlier text', sections: {} } };
      const before = state.inputText;
      expect(await state.applySavedDraftText(choice)).toBe(false);
      expect(state.inputText).toBe(before);
      await state.autosave(); state.cancelPendingAutosave();
      const stale = { ...choice, comparisonFingerprint: JSON.stringify(state.workspaceAuthoredText) };
      state.inputText += ' A later edit'; await nextTick();
      expect(await state.applySavedDraftText(stale)).toBe(false);
      // Actual signed state is derived from the signed-note viewer, not a writable flag.
      state.signedNoteViewerId = 901;
      expect(await state.applySavedDraftText({ ...stale, comparisonFingerprint: JSON.stringify(state.workspaceAuthoredText) })).toBe(false);
    } finally { wrapper.unmount(); }
  });

  it('Package03 unlocks recovery for the active scope and offers comparison without applying it', async () => {
    const { wrapper, state } = await revisionWorkspace();
    const record = { id: 'prior-copy', createdAt: '2026-12-07T16:00:00Z' };
    recoveryFixture.unlock.mockResolvedValue({ snapshot: { inputText: 'Recovered source text.', sections: { Narrative: 'Recovered section.' } }, baseRevision: 'older-base' });
    try {
      const before = state.inputText;
      await state.reviewRecoveryCopy(record);
      expect(recoveryFixture.unlock).toHaveBeenCalledWith(expect.objectContaining({ userId: 501, agencyId: 7, draftId: 511, clinicalSessionId: 942 }), record);
      expect(state.inputText).toBe(before);
      expect(state.recoveryPreview.serverChanged).toBe(true);
      expect(await state.applyRecoveryCopy({ comparisonFingerprint: 'stale-comparison' })).toBe(false);
      expect(await state.applyRecoveryCopy({ comparisonFingerprint: JSON.stringify(state.workspaceAuthoredText) })).toBe(true);
      expect(state.inputText).toBe('Recovered source text.');
      expect(state.draftRevision).toBe('revision-511-v1');
      expect(state.pendingTextRestore).not.toBeNull();
      expect(await state.autosave()).toBe(false);
    } finally { wrapper.unmount(); }
  });

  it('Package03 does not disclose recovery returned after changing drafts', async () => {
    const { wrapper, state } = await revisionWorkspace(); let finish;
    recoveryFixture.unlock.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    try {
      const unlocking = state.reviewRecoveryCopy({ id: 'old-copy' });
      await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
      await state.loadDraftIntoWorkspace({ ...syntheticDraft(612, 'next'), clinical_session_id: 1042 });
      finish({ snapshot: { inputText: 'Old recovery must stay private.', sections: {} }, baseRevision: 'old' });
      await unlocking;
      expect(state.recoveryPreview).toBeNull();
      expect(state.inputText).not.toContain('Old recovery');
      expect(recoveryFixture.deactivate).toHaveBeenCalled();
    } finally { wrapper.unmount(); }
  });

  it('Package03 reports recovery storage failure without claiming a device save', async () => {
    const { wrapper, state } = await revisionWorkspace();
    recoveryFixture.save.mockRejectedValue(new Error('Device recovery storage is full. Existing copies were kept.'));
    try {
      state.inputText += ' A new recovery candidate.'; await nextTick();
      await state.captureWorkspaceRecovery(); await flushPromises();
      expect(state.recoveryError).toContain('storage is full');
      expect(state.recoveryStatus).not.toContain('Text recovery saved');
      expect(state.inputText).toContain('new recovery candidate');
    } finally { wrapper.unmount(); }
  });

  it('Package03 clears only the recovery copy corresponding to an acknowledged save', async () => {
    const { wrapper, state } = await revisionWorkspace(); let finish;
    try {
      await flushPromises();
      recoveryFixture.save.mockResolvedValue({ id: 'copy-before-request', createdAt: '2026-12-07T16:00:00Z' });
      state.inputText += ' Snapshot one.'; await nextTick(); await state.captureWorkspaceRecovery();
      api.patch.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
      recoveryFixture.acknowledge.mockClear();
      const saving = state.autosave(); await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
      recoveryFixture.save.mockResolvedValue({ id: 'copy-after-request', createdAt: '2026-12-07T16:01:00Z' });
      state.inputText += ' Snapshot two.'; await nextTick(); await state.captureWorkspaceRecovery();
      finish({ data: { draft: syntheticDraft(511, 'ack-old-content') } });
      await saving; state.cancelPendingAutosave(); await flushPromises();
      expect(recoveryFixture.acknowledge.mock.calls.some(([, id]) => id === 'copy-before-request')).toBe(true);
      expect(recoveryFixture.acknowledge.mock.calls.some(([, id]) => id === 'copy-after-request')).toBe(false);
      expect(state.inputText).toContain('Snapshot two.');
      expect(state.workspaceDraftDirty).toBe(true);
    } finally { wrapper.unmount(); }
  });

  it('Package03 requires connectivity for recovery unlock and preserves the CAS token on reconnect', async () => {
    const { wrapper, state } = await revisionWorkspace();
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    try {
      window.dispatchEvent(new Event('offline'));
      await state.reviewRecoveryCopy({ id: 'offline-copy' });
      expect(recoveryFixture.unlock).not.toHaveBeenCalled();
      expect(state.recoveryError).toContain('Connect to the internet');
      expect(state.draftSaveStatus).toContain('Offline');
      online.mockReturnValue(true); window.dispatchEvent(new Event('online'));
      await nextTick(); state.cancelPendingAutosave();
      await state.autosave();
      expect(api.patch.mock.calls.at(-1)[1].expectedRevision).toBe('revision-511-v1');
    } finally { online.mockRestore(); wrapper.unmount(); }
  });


  it('Package03 preserves an unreadable encrypted source instead of treating it as a deliberate clear', async () => {
    const { wrapper, state } = await revisionWorkspace();
    try {
      await state.loadDraftIntoWorkspace({ ...syntheticDraft(), input_text: '{"_enc":true,"ciphertext":"unreadable-synthetic"}' });
      state.initials = 'Changed'; await nextTick(); state.cancelPendingAutosave(); api.patch.mockClear();
      expect(await state.autosave()).toBe(false);
      expect(api.patch).not.toHaveBeenCalled();
      expect(state.draftSaveStatus).toContain('saved text could not be opened');
      expect(state.draftSaveFailure).toContain('preserve it');
    } finally { wrapper.unmount(); }
  });

  it.each([['matching', 'same-fingerprint', true], ['changed', 'different-fingerprint', false]])('Package03 retires a recovered source only when the accepted text matches: %s', async (_label, acceptedFingerprint, shouldClear) => {
    const { wrapper, state } = await revisionWorkspace();
    const source = { id: 'old-recovered-source', createdAt: '2026-12-07T16:00:00Z' };
    recoveryFixture.unlock.mockResolvedValue({ snapshot: { inputText: 'Recovered source.', sections: {} }, baseRevision: 'older', snapshotFingerprint: 'same-fingerprint' });
    recoveryFixture.save.mockResolvedValue({ id: 'accepted-copy', createdAt: '2026-12-07T16:01:00Z', snapshotFingerprint: acceptedFingerprint });
    try {
      await state.reviewRecoveryCopy(source);
      await state.applyRecoveryCopy({ comparisonFingerprint: JSON.stringify(state.workspaceAuthoredText) });
      recoveryFixture.acknowledge.mockClear();
      await state.autosave({ confirmRestoredText: true });
      state.cancelPendingAutosave(); await flushPromises();
      expect(recoveryFixture.acknowledge.mock.calls.some(([, id]) => id === source.id)).toBe(shouldClear);
      expect(recoveryFixture.acknowledge.mock.calls.some(([, id]) => id === 'accepted-copy')).toBe(true);
    } finally { wrapper.unmount(); }
  });


  it('Package03 uses the canonical-note-guarded device restore contract and retains its copy after signing blocks the save', async () => {
    const { wrapper, state } = await revisionWorkspace();
    recoveryFixture.unlock.mockResolvedValue({ snapshot: { inputText: 'Recovered authored source.', sections: { Narrative: 'Recovered section.' } }, baseRevision: 'older', snapshotFingerprint: 'recovered' });
    try {
      await state.reviewRecoveryCopy({ id: 'guarded-recovery' });
      await state.applyRecoveryCopy({ comparisonFingerprint: JSON.stringify(state.workspaceAuthoredText) });
      recoveryFixture.acknowledge.mockClear();
      api.patch.mockRejectedValueOnce({ response: { status: 409, data: { error: { code: 'CLINICAL_DRAFT_NOT_EDITABLE', message: 'This note has been signed. Use the amendment workflow.' } } } });
      await state.autosave({ confirmRestoredText: true });
      const sent = api.patch.mock.calls.at(-1)[1];
      expect(sent).toEqual({ agencyId: 7, expectedRevision: 'revision-511-v1', restoreSource: 'device',
        restoredText: { inputText: 'Recovered authored source.', sections: { Narrative: 'Recovered section.' } } });
      expect(sent).not.toHaveProperty('outputJson'); expect(sent).not.toHaveProperty('restoredFromHistoryId');
      expect(state.inputText).toBe('Recovered authored source.');
      expect(state.pendingTextRestore).not.toBeNull();
      expect(recoveryFixture.acknowledge).not.toHaveBeenCalled();
      expect(state.draftSaveFailure).toContain('signed');
    } finally { wrapper.unmount(); }
  });

  it('Package03 guards first-draft recovery creation and keeps current encounter context', async () => {
    const { wrapper, state } = await workspace();
    try {
      state.sessionClinicalSessionId = 942; state.sessionAppointmentId = 1942;
      state.inputText = 'Current local source.'; await nextTick(); state.cancelPendingAutosave();
      recoveryFixture.unlock.mockResolvedValue({ snapshot: { inputText: 'Recovered initial source.', sections: {} }, baseRevision: null, snapshotFingerprint: 'initial-copy' });
      await state.reviewRecoveryCopy({ id: 'initial-recovery' });
      await state.applyRecoveryCopy({ comparisonFingerprint: JSON.stringify(state.workspaceAuthoredText) });
      api.post.mockImplementation(async (url, body) => ({ data: url === '/clinical-notes/drafts'
        ? { draftCreated: true, draft: { id: 701, draftRevision: 'new-device-revision', input_text: body.inputText, output_json: body.outputJson } } : {} }));
      expect(await state.autosave({ confirmRestoredText: true })).toBe(true);
      const sent = api.post.mock.calls.find(([url]) => url === '/clinical-notes/drafts')[1];
      expect(sent.restoreSource).toBe('device');
      expect(sent.clinicalSessionId).toBe(942);
      expect(sent.inputText).toBe('Recovered initial source.');
      expect(sent.restoredText).toMatchObject({ inputText: 'Recovered initial source.', sections: expect.any(Object) });
      expect(sent).not.toHaveProperty('restoredFromHistoryId');
    } finally { wrapper.unmount(); }
  });

  it('displays Unsigned note labels and hides amendment actions when opening an unsigned note via noteId', async () => {
    api.get.mockImplementation(async url => ({
      data: url === '/medical-billing/notes/3'
        ? {
            note: {
              id: 3,
              agencyId: 7,
              clientId: 22,
              serviceCode: '90837',
              noteType: 'PROGRESS_NOTE',
              providerSignedAt: null,
              supervisorCosignedAt: null,
              needsSupervisorCosign: false,
              outputJson: { sections: { Subjective: 'Unsigned note text' }, meta: {} }
            }
          }
        : {}
    }));
    const { wrapper, state } = await workspace('', { preserveSelection: true, query: { agencyId: '7', noteId: '3' } });
    try {
      expect(state.signedNoteViewerId).toBe(3);
      expect(state.viewingChartNote.providerSignedAt).toBeNull();
      const text = wrapper.text();
      expect(text).toContain('Unsigned note');
      expect(text).toContain('Unsigned');
      expect(text).not.toContain('Signed note');
      expect(text).not.toContain('Signed · read only');
      expect(text).not.toContain('Amend or add entry');
    } finally { wrapper.unmount(); }
  });

});
