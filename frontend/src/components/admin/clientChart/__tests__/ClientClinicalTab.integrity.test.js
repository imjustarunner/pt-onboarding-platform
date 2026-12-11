import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import ClientClinicalTab from '../ClientClinicalTab.vue';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('../../../../services/api.js', () => ({ default: api }));
vi.mock('../../../../composables/useClientEncounters.js', () => ({ useClientEncounters: () => ({ sortedEncounters: { value: [] }, loading: { value: false } }) }));
vi.mock('../../../clinical/ClinicalDiagnosisReviewPanel.vue', () => ({ default: { template: '<div />' } }));

const blank = { data: { templateMode: true, sections: [{ title: 'Counseling Goals', fields: [{ key: 'goal1', value: '' }, { key: 'goal2', value: '' }] }] } };
const chart = name => ({ data: { diagnoses: [], currentClinicalContext: { medications: { items: name ? [{ name }] : [] } } } });
const props = { client: { id: 101, agency_id: 10 }, canViewMedicalRecord: true };
const deferred = () => { let resolve, reject; const promise = new Promise((r, j) => { resolve = r; reject = j; }); return { promise, resolve, reject }; };
beforeEach(() => vi.clearAllMocks());

describe('chart summary source integration', () => {
  it('displays the medication saved in the canonical chart endpoint', async () => {
    api.get.mockImplementation(path => Promise.resolve(path.endsWith('/chart') ? chart('SYNTH-MED-A') : blank));
    const wrapper = mount(ClientClinicalTab, { props }); await flushPromises();
    expect(wrapper.text()).toContain('SYNTH-MED-A');
    expect(wrapper.text()).toContain('Medications in chart');
    expect(wrapper.text()).not.toContain('No allergies, medications, or pharmacy on file.');
    const goals = wrapper.findAll('.cc-clinical-status').find(node => node.text().includes('Goals on file'));
    expect(goals.find('strong').text()).toBe('0');
    expect(wrapper.text()).not.toContain('2 responses'); wrapper.unmount();
  });
  it('shows unavailable information as an error rather than a negative medication assertion', async () => {
    api.get.mockImplementation(path => path.endsWith('/chart') ? Promise.reject(new Error('Unavailable')) : Promise.resolve(blank));
    const wrapper = mount(ClientClinicalTab, { props }); await flushPromises();
    expect(wrapper.text()).toContain('Chart medication information could not be loaded');
    expect(wrapper.text()).not.toContain('No allergies, medications, or pharmacy on file.'); wrapper.unmount();
  });
  it('retains the independently authorized current diagnosis when enrollment responses are restricted', async () => {
    api.get.mockImplementation(path => {
      if (path.endsWith('/clinical-responses')) return Promise.reject(new Error('Enrollment restricted'));
      if (path.endsWith('/chart')) return Promise.resolve({data:{diagnoses:[{icd10_code:'F41.8',description:'Synthetic chart diagnosis'}]}});
      return Promise.resolve(blank);
    });
    const wrapper = mount(ClientClinicalTab, { props }); await flushPromises();
    expect(wrapper.get('[aria-label="Current diagnoses"]').text()).toContain('F41.8 Synthetic chart diagnosis');
    wrapper.unmount();
  });
  it('never applies patient A medication results to patient B after navigation', async () => {
    const late = deferred();
    api.get.mockImplementation(path => {
      if (path === '/medical-billing/clients/101/chart') return late.promise;
      return Promise.resolve(path.endsWith('/chart') ? chart('SYNTH-MED-B') : blank);
    });
    const wrapper = mount(ClientClinicalTab, { props });
    await wrapper.setProps({ client: { id: 102, agency_id: 10 } }); await flushPromises();
    late.resolve(chart('SYNTH-MED-A')); await flushPromises();
    expect(wrapper.text()).toContain('SYNTH-MED-B');
    expect(wrapper.text()).not.toContain('SYNTH-MED-A'); wrapper.unmount();
  });
  it('does not add medication visibility to the learning surface without medical-record permission', async () => {
    api.get.mockImplementation(path => Promise.resolve(path.endsWith('/chart') ? chart('SYNTH-RESTRICTED-MED') : blank));
    const wrapper = mount(ClientClinicalTab, { props: { ...props, forceLearningSurface: true, canViewMedicalRecord: false } });
    await flushPromises();
    expect(api.get).toHaveBeenCalledWith('/medical-billing/clients/101/chart', expect.any(Object));
    expect(wrapper.text()).not.toContain('SYNTH-RESTRICTED-MED');
    expect(wrapper.text()).not.toContain('Medications in chart'); wrapper.unmount();
  });
});

describe('learning concern form ownership', () => {
  const learningProps = { ...props, forceLearningSurface: true };
  beforeEach(() => {
    api.post.mockReset();
    api.get.mockImplementation(path => Promise.resolve(path.endsWith('/chart') ? chart('') : blank));
  });
  const open = async () => { const wrapper = mount(ClientClinicalTab, { props: learningProps }); await flushPromises(); return wrapper; };
  const type = (wrapper, text) => wrapper.get('#cc-concern-desc').setValue(text);
  const submit = wrapper => wrapper.get('.cc-concern-form').trigger('submit');

  it.each([
    ['patient', { id: 102, agency_id: 10 }],
    ['organization', { id: 101, agency_id: 20 }]
  ])('clears the prior concern form when the %s changes', async (_label, client) => {
    const wrapper = await open(); await type(wrapper, 'Only patient A');
    await wrapper.get('.cc-concern-check input').setValue(true);
    await wrapper.setProps({ client }); await flushPromises();
    expect(wrapper.get('#cc-concern-desc').element.value).toBe('');
    expect(wrapper.get('.cc-concern-check input').element.checked).toBe(false);
    await submit(wrapper); expect(api.post).not.toHaveBeenCalled(); wrapper.unmount();
  });

  it('does not clear a new patient form or its busy state when the previous save succeeds', async () => {
    const a = deferred(), b = deferred(); api.post.mockReturnValueOnce(a.promise).mockReturnValueOnce(b.promise);
    const wrapper = await open(); await type(wrapper, 'Only patient A'); await submit(wrapper);
    await wrapper.setProps({ client: { id: 102, agency_id: 10 } }); await flushPromises();
    await type(wrapper, 'Only patient B'); await submit(wrapper);
    const chartReadCount = api.get.mock.calls.length;
    a.resolve({ data: {} }); await flushPromises();
    expect(wrapper.get('#cc-concern-desc').element.value).toBe('Only patient B');
    expect(wrapper.get('.cc-concern-form button').text()).toBe('Saving…');
    expect(api.get).toHaveBeenCalledTimes(chartReadCount);
    expect(api.post.mock.calls[0][1]).toMatchObject({ clientId: 101, agencyId: 10, description: 'Only patient A' });
    expect(api.post.mock.calls[1][1]).toMatchObject({ clientId: 102, agencyId: 10, description: 'Only patient B' });
    b.resolve({ data: {} }); await flushPromises();
    expect(wrapper.get('#cc-concern-desc').element.value).toBe(''); wrapper.unmount();
  });

  it('does not display an old save error after an A to B to A round trip', async () => {
    const late = deferred(); api.post.mockReturnValue(late.promise);
    const wrapper = await open(); await type(wrapper, 'First visit A'); await submit(wrapper);
    await wrapper.setProps({ client: { id: 102, agency_id: 10 } }); await flushPromises();
    await wrapper.setProps({ client: { id: 101, agency_id: 10 } }); await flushPromises();
    await type(wrapper, 'New visit A');
    late.reject({ response: { data: { error: { message: 'OLD_A_SAVE_FAILURE' } } } }); await flushPromises();
    expect(wrapper.get('#cc-concern-desc').element.value).toBe('New visit A');
    expect(wrapper.text()).not.toContain('OLD_A_SAVE_FAILURE'); wrapper.unmount();
  });

  it('preserves new typing made while the current concern save is pending', async () => {
    const late = deferred(); api.post.mockReturnValue(late.promise);
    const wrapper = await open(); await type(wrapper, 'Submitted concern'); await submit(wrapper);
    await type(wrapper, 'Next unsaved concern'); late.resolve({ data: {} }); await flushPromises();
    expect(wrapper.get('#cc-concern-desc').element.value).toBe('Next unsaved concern');
    expect(api.post.mock.calls[0][1].description).toBe('Submitted concern'); wrapper.unmount();
  });

  it('ignores repeated submit events while the same form is saving', async () => {
    const late = deferred(); api.post.mockReturnValue(late.promise);
    const wrapper = await open(); await type(wrapper, 'Single concern'); await submit(wrapper); await submit(wrapper);
    expect(api.post).toHaveBeenCalledTimes(1); late.resolve({ data: {} }); await flushPromises(); wrapper.unmount();
  });

  it('does not start a chart refresh after the originating component unmounts', async () => {
    const late = deferred(); api.post.mockReturnValue(late.promise);
    const wrapper = await open(); await type(wrapper, 'Only patient A'); await submit(wrapper);
    const reads = api.get.mock.calls.length; wrapper.unmount(); late.resolve({ data: {} }); await flushPromises();
    expect(api.get).toHaveBeenCalledTimes(reads);
  });
});

describe('PSC-17 chart presentation', () => {
  const labels = [
    'Fidgety, unable to sit still', 'Acts as if driven by a motor', 'Daydreams too much', 'Distracted easily',
    'Feels sad, unhappy', 'Feels hopeless', 'Has trouble concentrating', 'Fights with others',
    'Is down on him or herself', 'Worries a lot', 'Seems to be having less fun', 'Does not listen to rules',
    "Does not understand other people's feelings", 'Teases others', 'Blames others for his or her troubles',
    'Takes things that do not belong to him or her', 'Refuses to share'
  ];
  const options = [{ value: '0', label: 'Never' }, { value: '1', label: 'Sometimes' }, { value: '2', label: 'Often' }];
  const fields = values => labels.map((label, index) => ({ key: `psc_${String(index + 1).padStart(2, '0')}`, label, value: values[index] ?? '', options }));
  const open = async section => {
    api.get.mockImplementation(path => Promise.resolve(path.endsWith('/chart') ? chart('') : { data: { sections: [section] } }));
    const wrapper = mount(ClientClinicalTab, { props }); await flushPromises(); return wrapper;
  };

  it.each([
    [[], 'Not completed', '0 of 17 valid answers'],
    [Array(14).fill('0'), 'Incomplete', '14 of 17 valid answers']
  ])('does not display a completed negative result for unfinished answers %j', async (values, status, completeness) => {
    const wrapper = await open({ title: 'PSC-17 Behavioral Assessment', fields: fields(values) });
    expect(wrapper.get('.psc-flag').text()).toBe(status);
    expect(wrapper.get('.psc-total-value').text()).toBe('—');
    expect(wrapper.text()).toContain(completeness);
    expect(wrapper.text()).not.toContain('Within normal range');
    expect(wrapper.text()).not.toContain('No follow-up clinical evaluation is indicated');
    expect(wrapper.findAll('.psc-flag--normal, .psc-subscale.is-normal')).toHaveLength(0); wrapper.unmount();
  });

  it('distinguishes a complete zero result from an unanswered screening', async () => {
    const wrapper = await open({ title: 'PSC-17 Behavioral Assessment', fields: fields(Array(17).fill('0')) });
    expect(wrapper.get('.psc-total-value').text()).toMatch(/^0\s*\/\s*34$/);
    expect(wrapper.get('.psc-flag').text()).toBe('Below screening cutoff');
    expect(wrapper.text()).toContain('17 of 17 valid answers');
    expect(wrapper.text()).not.toContain('No follow-up clinical evaluation is indicated'); wrapper.unmount();
  });

  it('uses the enrollment option meaning when Never is stored as legacy value 1', async () => {
    const legacy = fields(Array(17).fill('1')).map(field => ({ ...field, options: [
      { value: '1', label: 'Never' }, { value: '2', label: 'Sometimes' }, { value: '3', label: 'Often' }
    ] }));
    const wrapper = await open({ title: 'PSC-17 Behavioral Assessment', fields: legacy });
    expect(wrapper.get('.psc-total-value').text()).toMatch(/^0\s*\/\s*34$/);
    expect(wrapper.get('.psc-flag').text()).toBe('Below screening cutoff'); wrapper.unmount();
  });

  it('shows an elevated subscale even when the overall score is below its cutoff', async () => {
    const answers = Array(17).fill('0'); for (const index of [0, 1, 2, 3, 6]) answers[index] = '2';
    const wrapper = await open({ title: 'PSC-17 Behavioral Assessment', fields: fields(answers) });
    expect(wrapper.get('.psc-total-value').text()).toMatch(/^10\s*\/\s*34$/);
    expect(wrapper.get('.psc-flag').text()).toBe('Elevated');
    expect(wrapper.get('.psc-flag').classes()).toContain('psc-flag--elevated'); wrapper.unmount();
  });

  it('withholds interpretation when the enrollment source needs client matching review', async () => {
    const wrapper = await open({ title: 'PSC-17 Behavioral Assessment', fields: fields(Array(17).fill('0')),
      sourceReviewRequired: true, sourceNotice: 'These enrollment responses could not be matched to this client.' });
    expect(wrapper.get('.psc-flag').text()).toBe('Needs review');
    expect(wrapper.get('.psc-total-value').text()).toBe('—');
    expect(wrapper.text()).toContain('These enrollment responses could not be matched to this client.'); wrapper.unmount();
  });
});
