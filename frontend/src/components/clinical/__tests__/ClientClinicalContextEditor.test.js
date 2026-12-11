import { beforeEach, it, expect, vi } from 'vitest';
import { mount, shallowMount, flushPromises } from '@vue/test-utils';
import Editor from '../ClientClinicalContextEditor.vue';
import api from '../../../services/api';

vi.mock('../../../services/api', () => ({ default: { get: vi.fn(), patch: vi.fn() } }));
const context = {
  revision: 4, presentingProblem: 'Current concern',
  diagnoses: [{ icd10_code: 'F41.9', description: 'Synthetic anxiety', justification: 'Documented effects' }]
};
beforeEach(() => {
  vi.resetAllMocks();
  api.get.mockResolvedValue({ data: context });
});
const open = async (props = {}, render = shallowMount) => {
  const wrapper = render(Editor, { props: { agencyId: 2, clientId: 7, ...props } });
  await flushPromises();
  return wrapper;
};

it('edits the presenting problem inline and sends only that field', async () => {
  const wrapper = await open({ presentingProblem: 'Earlier concern' });
  expect(wrapper.get('textarea').element.value).toBe('Current concern');
  api.patch.mockResolvedValue({ data: { ...context, revision: 5, presentingProblem: 'Updated concern' } });
  await wrapper.get('textarea').setValue('Updated concern');
  await wrapper.get('form').trigger('submit');
  await flushPromises();
  expect(api.patch).toHaveBeenCalledWith('/medical-billing/clients/7/clinical-context',
    { agencyId: 2, revision: 4, presentingProblem: 'Updated concern' }, expect.any(Object));
  expect(wrapper.emitted('saved')[0][0].revision).toBe(5);
  wrapper.unmount();
});

it('reports a load failure and preserves an edit on a concurrent-save conflict', async () => {
  api.get.mockRejectedValueOnce(new Error('offline'));
  const wrapper = await open();
  expect(wrapper.get('[role=alert]').text()).toContain('Could not load');
  await wrapper.get('button').trigger('click');
  await flushPromises();
  api.patch.mockRejectedValue({ response: { status: 409, data: { error: { message: 'The clinical context changed.' } } } });
  await wrapper.get('textarea').setValue('Unsaved correction');
  await wrapper.get('form').trigger('submit');
  await flushPromises();
  expect(wrapper.get('textarea').element.value).toBe('Unsaved correction');
  expect(wrapper.text()).toContain('Reload from client file');
  expect(wrapper.emitted('saved')).toBeUndefined();
  wrapper.unmount();
});

it('ignores an old client response after switching records', async () => {
  let finish;
  api.get.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const wrapper = shallowMount(Editor, { props: { agencyId: 2, clientId: 7 } });
  await wrapper.setProps({ clientId: 8 });
  finish({ data: { revision: 4, presentingProblem: 'Old client', diagnoses: [] } });
  await flushPromises();
  expect(wrapper.get('textarea').element.value).toBe('Current concern');
  wrapper.unmount();
});

it('shows an empty medication list automatically and saves dosage and prescriber', async () => {
  const wrapper = await open({ mode: 'medications' }, mount);
  expect(wrapper.text()).toContain('No medications on file.');
  await wrapper.findAll('button').find(button => button.text() === 'Add medication').trigger('click');
  const inputs = wrapper.findAll('input');
  await inputs[0].setValue('Example medication');
  await inputs[1].setValue('10 mg');
  await inputs[4].setValue('Example prescriber');
  const medications = {
    items: [{ name: 'Example medication', dose: '10 mg', frequency: '', route: '', prescriber: 'Example prescriber' }],
    commentsHtml: ''
  };
  api.patch.mockResolvedValue({ data: { ...context, revision: 5, medications } });
  await wrapper.get('form').trigger('submit');
  await flushPromises();
  expect(api.patch).toHaveBeenCalledWith('/medical-billing/clients/7/clinical-context',
    { agencyId: 2, revision: 4, medications }, expect.any(Object));
  await wrapper.findAll('button').find(button => button.text() === 'Remove medication').trigger('click');
  await wrapper.get('form').trigger('submit');
  expect(api.patch).toHaveBeenLastCalledWith('/medical-billing/clients/7/clinical-context',
    { agencyId: 2, revision: 5, medications: { items: [], commentsHtml: '' } }, expect.any(Object));
  wrapper.unmount();
});


it('edits a diagnosis in the note and saves its justification to the client chart',async()=>{
 const wrapper=await open({mode:'diagnoses'},mount);
 const revised=[{icd10_code:'F41.9',description:'Synthetic anxiety',justification:'Updated clinician-reviewed symptoms and impairment.'}];
 api.patch.mockResolvedValue({data:{...context,revision:5,diagnoses:revised}});
 await wrapper.get('[data-diagnosis-code="F41.9"] textarea').setValue(revised[0].justification);
 await wrapper.get('form').trigger('submit.prevent');await flushPromises();
 expect(api.patch).toHaveBeenCalledWith('/medical-billing/clients/7/clinical-context',expect.objectContaining({revision:4,diagnoses:[expect.objectContaining({icd10Code:'F41.9',justification:revised[0].justification,isPrimary:true})]}),expect.anything());
 expect(wrapper.emitted('saved')[0][0].diagnoses).toEqual(revised);
 expect(wrapper.text()).toContain('Saved to the client file.');wrapper.unmount();
});

it('uses the intake draft in an empty chart and preserves a deliberately cleared session field', async () => {
  api.get.mockResolvedValue({data:{...context, presentingProblem:null}});
  const wrapper=await open({presentingProblem:'Synthetic intake concern'});
  expect(wrapper.get('textarea').element.value).toBe('Synthetic intake concern');
  await wrapper.setProps({presentingProblemOverride:''});
  expect(wrapper.get('textarea').element.value).toBe('');
  expect(api.patch).not.toHaveBeenCalled();
  wrapper.unmount();
});
