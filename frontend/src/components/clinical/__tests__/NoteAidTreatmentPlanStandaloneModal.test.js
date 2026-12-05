import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import Writer from '../NoteAidTreatmentPlanStandaloneModal.vue';
import api from '../../../services/api.js';
import { deriveDraftDocStatus, DOC_STATUS } from '../../../utils/noteAidDocumentationStatus.js';
import { parseNoteSections } from '../../../../../backend/src/services/clinicalNoteSections.service.js';
import { parseTreatmentPlanText } from '../../../../../backend/src/services/treatmentPlanImport.service.js';

vi.mock('../../../services/api.js', () => ({ default: { post: vi.fn(), patch: vi.fn() } }));

const planText = `Diagnosis: F41.9 - Synthetic diagnosis
Diagnostic Justification: Synthetic example for testing.
Presenting Problem: Difficulty coping with stress.
Prescribed Frequency: Weekly sessions.
Goal 1: Improve coping.
Objective 1.1: Increase coping from a current self-reported level of 3 to a target of 7 on a 1–10 scale.
Interventions 1.1: Cognitive Refocusing\nMindfulness Training
Goal 2: Improve communication.
Objective 2.1: Increase communication from a current self-reported level of 4 to a target of 8 on a 1–10 scale.
Discharge Plan: Sustained independent coping.`;
let wrapper;
const click = async (label) => {
  await wrapper.findAll('button').find((b) => b.text() === label).trigger('click');
  await flushPromises();
};

beforeEach(() => {
  vi.resetAllMocks();
  api.post.mockImplementation(async (url, body) => {
    if (url === '/clinical-notes/generate') {
      return { data: { draftId: 42, outputJson: { sections: parseNoteSections(planText), meta: { toolId: 'clinical_psychotherapy_plan' } } } };
    }
    if (url === '/medical-billing/treatment-plans/parse') {
      // Match the real parser's response, including its wrapper and agency requirement.
      if (body.agencyId !== 7) throw new Error('agencyId is required');
      return { data: { parsed: parseTreatmentPlanText(body.text) } };
    }
    if (url === '/clinical-notes/drafts') return { data: { draft: { id: 43 } } };
    if (url === '/medical-billing/treatment-plans') return { data: { plan: { id: 44, client_id: body.clientId } } };
    throw new Error(`Unexpected endpoint: ${url}`);
  });
  api.patch.mockResolvedValue({ data: {} });
  wrapper = mount(Writer, { attachTo: document.body, props: { open: true, agencyId: 7 }, global: { stubs: { teleport: true } } });
});
afterEach(() => { wrapper.unmount(); document.body.innerHTML = ''; });

function expectReview() {
  expect(wrapper.find('.na-tp-error').exists()).toBe(false);
  expect(wrapper.find('.na-tp-review').exists()).toBe(true);
  const goals = wrapper.findAll('.na-tp-goal');
  expect(goals).toHaveLength(2);
  expect(goals[0].find('textarea').element.value).toBe('Improve coping.');
  expect(goals[1].find('textarea').element.value).toBe('Improve communication.');
  expect(goals[0].find('.na-tp-obj textarea').element.value).toContain('current self-reported level of 3');
  expect(goals[0].findAll('input[type="number"]').map((i) => i.element.value)).toEqual(['3', '7']);
}

it('reviews the real generation response without selecting a client, then saves it to the library', async () => {
  await wrapper.find('textarea').setValue('Synthetic presenting problem.');
  await click('AI write plan, then review');
  expectReview();
  const [, parseBody] = api.post.mock.calls.find(([url]) => url.endsWith('/parse'));
  expect(parseBody.agencyId).toBe(7);
  expect(parseBody).not.toHaveProperty('clientId');
  await click('Save to library');
  const [, patch] = api.patch.mock.calls[0];
  const saved = JSON.parse(patch.outputJson).meta.structuredPlan;
  expect(saved.goals).toHaveLength(2);
  expect(saved.diagnosticJustification).toContain('Synthetic example');
  expect(saved.presentingProblem).toBe('Difficulty coping with stress.');
  expect(saved.prescribedFrequency).toBe('Weekly sessions.');
  expect(saved.goals[0].objectives[0].interventions).toEqual(['Cognitive Refocusing', 'Mindfulness Training']);
  expect(JSON.parse(patch.outputJson).sections['Treatment Plan']).toContain('Mindfulness Training');
  expect(saved.dischargePlan).toContain('Sustained independent coping');
  expect(wrapper.emitted('saved')[0][0].id).toBe(43);
  const [, createBody] = api.post.mock.calls.find(([url]) => url === '/clinical-notes/drafts');
  expect(createBody.clientId).toBeNull();
  expect(deriveDraftDocStatus({ ...createBody, ...patch })).toBe(DOC_STATUS.COMPLETED);
  expect(wrapper.find('.na-tp-ok').text()).toBe('Saved to Done without a client attachment.');
  expect(wrapper.findAll('button').find(button => button.text() === 'Saved to library').attributes('disabled')).toBeDefined();
});

it('reviews the real update response with a selected client', async () => {
  await wrapper.setProps({ clients: [{ id: 12, initials: 'TEST' }] });
  await wrapper.find('select').setValue('12');
  await click('Update existing plan');
  const fields = wrapper.findAll('textarea');
  await fields[0].setValue(planText);
  await fields[1].setValue('Update coping goals.');
  await click('Rewrite plan, then review');
  expectReview();
  expect(api.post).toHaveBeenCalledWith('/medical-billing/treatment-plans/parse', expect.objectContaining({ agencyId: 7, clientId: 12 }), expect.any(Object));
});

it('parses a pasted plan without generating AI output or selecting a client', async () => {
  await wrapper.find('textarea').setValue(planText);
  await click('Parse into review');
  expectReview();
  expect(api.post).toHaveBeenCalledTimes(1);
});

it('applies reviewed context and edited interventions to the selected chart with visible success', async () => {
  await wrapper.setProps({ clients: [{ id: 12, initials: 'TEST' }] });
  await wrapper.find('select').setValue('12');
  await wrapper.find('textarea').setValue(planText);
  await click('Parse into review');
  const intervention = wrapper.find('.na-tp-obj').findAll('textarea')[1];
  await intervention.setValue('Cognitive Refocusing\nReviewed intervention');
  await click('Apply to selected client');
  const [, body] = api.post.mock.calls.find(([url]) => url === '/medical-billing/treatment-plans');
  expect(body).toMatchObject({ agencyId: 7, clientId: 12, presentingProblem: 'Difficulty coping with stress.', diagnosticJustification: 'Synthetic example for testing.', prescribedFrequency: 'Weekly sessions.' });
  expect(body.goals[0].objectives[0].interventions).toEqual(['Cognitive Refocusing', 'Reviewed intervention']);
  expect(wrapper.emitted('applied')[0][0]).toEqual({ id: 44, client_id: 12 });
  expect(wrapper.find('[role="status"]').text()).toContain('applied to the selected client chart');
  expect(wrapper.find('.na-tp-modal').exists()).toBe(true);
  expect(wrapper.findAll('button').find(button => button.text() === 'Applied to client').attributes('disabled')).toBeDefined();
});

it('shows the service error and retains the input when generation fails', async () => {
  api.post.mockRejectedValueOnce({ response: { data: { error: { message: 'Please retry generation.' } } } });
  await wrapper.find('textarea').setValue('Synthetic input to retain.');
  await click('AI write plan, then review');
  expect(wrapper.find('.na-tp-error').text()).toBe('Please retry generation.');
  expect(wrapper.find('textarea').element.value).toBe('Synthetic input to retain.');
  expect(wrapper.find('.na-tp-review').exists()).toBe(false);
});

it('rejects an empty generation response before parsing or offering to save', async () => {
  api.post.mockResolvedValueOnce({ data: { outputJson: { sections: {} } } });
  await wrapper.find('textarea').setValue('Synthetic input.');
  await click('AI write plan, then review');
  expect(wrapper.find('.na-tp-error').text()).toBe('No plan returned.');
  expect(api.post).toHaveBeenCalledTimes(1);
  expect(wrapper.find('.na-tp-review').exists()).toBe(false);
});

it('does not present an empty parsed result as a completed plan', async () => {
  await wrapper.find('textarea').setValue('No goals or objectives provided.');
  await click('Parse into review');
  expect(wrapper.find('.na-tp-error').text()).toContain('No treatment goals were found');
  expect(wrapper.find('.na-tp-review').exists()).toBe(false);
});

it('creates a proposed starter plan without intake and saves an unsigned client draft without invented findings',async()=>{
 await wrapper.setProps({clients:[{id:22,full_name:'Synthetic Client'}]});
 await click('Create starter plan without intake');
 expect(api.post).not.toHaveBeenCalled();expect(wrapper.text()).toContain('Proposed starter plan');
 const numbers=wrapper.findAll('input[type=number]');expect(numbers.every(input=>input.element.value==='')).toBe(true);
 await wrapper.find('select').setValue('22');await click('Save starter draft to client');
 expect(api.post).toHaveBeenCalledWith('/medical-billing/treatment-plans',expect.objectContaining({clientId:22,status:'draft',finalize:false,diagnoses:[],diagnosticJustification:null,presentingProblem:null}),expect.anything());
 const payload=api.post.mock.calls.find(([url])=>url==='/medical-billing/treatment-plans')[1];
 expect(payload.goals[0].objectives[0].objectiveText).toContain('invite the client');
});

it('requires entered client priorities and explicit review before applying an initial plan without intake',async()=>{
 await wrapper.setProps({clients:[{id:22,full_name:'Synthetic Client'}]});await click('Create starter plan without intake');
 const review=wrapper.get('input[type=checkbox]');expect(review.attributes('disabled')).toBeDefined();
 const goals=wrapper.findAll('textarea').find(el=>el.element.parentElement.textContent.includes('Client’s own goals and priorities'));
 await goals.setValue('Sleep more consistently');await flushPromises();expect(wrapper.get('input[type=checkbox]').attributes('disabled')).toBeUndefined();await wrapper.get('input[type=checkbox]').setValue(true);await wrapper.find('select').setValue('22');
 expect(wrapper.vm.starterClientGoals).toBe('Sleep more consistently');expect(wrapper.vm.starterReviewed).toBe(true);
 expect(wrapper.findAll('button').map(b=>b.text())).toContain('Apply to selected client');await click('Apply to selected client');
 const payload=api.post.mock.calls.find(([url])=>url==='/medical-billing/treatment-plans')[1];
 expect(payload).toMatchObject({status:'active',finalize:true,sourceToolId:'note_aid_starter_plan',starterPlanReviewed:true,clientIdentifiedGoals:'Sleep more consistently',diagnoses:[]});
 expect(payload.goals[0].goalText).toContain('Sleep more consistently');
});

it('writes a blank plan manually and can reset a populated plan with confirmation', async () => {
  await click('Write plan manually');
  expect(api.post).not.toHaveBeenCalled();
  let goal = wrapper.get('.na-tp-goal');
  expect(goal.findAll('textarea').map(field => field.element.value)).toEqual(['', '', '']);
  await goal.findAll('textarea')[0].setValue('Clinician-authored goal.');
  await goal.findAll('textarea')[1].setValue('Clinician-authored objective.');
  await click('Add objective to goal 1');
  expect(wrapper.findAll('.na-tp-obj')).toHaveLength(2);
  await click('Add goal');
  expect(wrapper.findAll('.na-tp-goal')).toHaveLength(2);
  await click('Save to library');
  const saved = JSON.parse(api.patch.mock.calls[0][1].outputJson).meta.structuredPlan;
  expect(saved).toMatchObject({ manualOnly: true, goals: [{ goalText: 'Clinician-authored goal.' }, { goalText: '' }] });
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  try {
    await click('Wipe and write myself');
    expect(wrapper.findAll('.na-tp-goal')).toHaveLength(2);
    confirm.mockReturnValue(true);
    await click('Wipe and write myself');
    expect(wrapper.findAll('.na-tp-goal')).toHaveLength(1);
    expect(wrapper.get('.na-tp-goal textarea').element.value).toBe('');
    expect(wrapper.findAll('[aria-invalid="true"]').length).toBeGreaterThan(0);
  } finally { confirm.mockRestore(); }
});
