import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope, ref } from 'vue';
import { flushPromises } from '@vue/test-utils';
import { useClientClinicalResponses } from '../useClientClinicalResponses.js';
import { buildPsc17Fields } from '../../../../backend/src/data/validatedClinicalScreens.en.js';

const api = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn() }));
vi.mock('../../services/api', () => ({ default: api }));
const scopes = [];
const setup = (client, options = {}) => {
  const scope = effectScope(); scopes.push(scope);
  return scope.run(() => useClientClinicalResponses(client, { isClinicalLikeClientType: ref(true), ...options }));
};
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const response = (value) => ({ data: { sections: [{ title: 'Counseling Goals', fields: [{ key: 'goal', label: 'Goal', value }] }] } });

beforeEach(() => vi.clearAllMocks());
afterEach(() => { for (const scope of scopes.splice(0)) scope.stop(); });

describe('clinical response projection', () => {
  it('counts recorded answers rather than blank profile template slots', async () => {
    api.get.mockResolvedValue({ data: { templateMode: true, sections: [
      { title: 'Counseling Goals', fields: [{ value: '' }, { value: '—' }] },
      { title: 'Clinical Questions', fields: [{ value: '' }] }
    ] } });
    const chart = setup(ref({ id: 101, agency_id: 10 })); await flushPromises();
    expect(chart.clinicalTotalFieldCount.value).toBe(0);
    expect(chart.goalsPreview.value).toEqual([]);
  });
  it('ignores a delayed response after changing the active patient', async () => {
    const a = deferred(); const b = deferred();
    api.get.mockReturnValueOnce(a.promise).mockReturnValueOnce(b.promise);
    const client = ref({ id: 101, agency_id: 10 }); const chart = setup(client);
    client.value = { id: 102, agency_id: 10 };
    await flushPromises(); b.resolve(response('Only patient B')); await flushPromises();
    a.resolve(response('Only patient A')); await flushPromises();
    expect(chart.goalsPreview.value.map(row => row.value)).toEqual(['Only patient B']);
    expect(chart.clinicalError.value).toBe('');
  });
  it('does not show an old patient error in the newly opened chart', async () => {
    const a = deferred(); api.get.mockReturnValueOnce(a.promise).mockResolvedValueOnce(response('Patient B'));
    const client = ref({ id: 101, agency_id: 10 }); const chart = setup(client);
    client.value = { id: 102, agency_id: 10 }; await flushPromises();
    a.reject(new Error('patient A request failed')); await flushPromises();
    expect(chart.clinicalError.value).toBe('');
    expect(chart.goalsPreview.value[0].value).toBe('Patient B');
  });
  it('clears old chart data when the patient is removed', async () => {
    api.get.mockResolvedValue(response('Patient A')); const client = ref({ id: 101, agency_id: 10 });
    const chart = setup(client); await flushPromises(); client.value = {}; await flushPromises();
    expect(chart.clinicalSections.value).toEqual([]);
  });
  it('refetches when organization scope changes for the same external patient ID', async () => {
    api.get.mockResolvedValueOnce(response('Organization A')).mockResolvedValueOnce(response('Organization B'));
    const client = ref({ id: 101, agency_id: 10 }); const chart = setup(client); await flushPromises();
    client.value = { id: 101, agency_id: 20 }; await flushPromises();
    expect(api.get).toHaveBeenCalledTimes(2);
    expect(chart.goalsPreview.value[0].value).toBe('Organization B');
  });
  it('keeps server-authorized assigned-clinician reads independent of edit membership', async () => {
    api.get.mockResolvedValue(response('Assigned patient')); const chart = setup(ref({ id: 101, agency_id: 10 }), { hasAgencyAccess: ref(false) });
    await flushPromises(); expect(chart.goalsPreview.value[0].value).toBe('Assigned patient');
    expect(chart.canEditClinicalResponses.value).toBe(false);
  });
  it('does not place a delayed diagnostic response from another patient in the current chart', async () => {
    const late = deferred();
    api.get.mockImplementation((path, config) => config?.params?.debug ? late.promise : Promise.resolve(response('Clinical data')));
    const client = ref({ id: 101, agency_id: 10 }); const chart = setup(client); await flushPromises();
    const pending = chart.loadClinicalDebug();
    client.value = { id: 102, agency_id: 10 }; await flushPromises();
    late.resolve({ data: { _debug: { patientId: 101, description: 'Only patient A' } } }); await pending;
    expect(chart.clinicalDebug.value).toBe('');
    expect(chart.clinicalDebugLoading.value).toBe(false);
  });
});


const pscFields = (values = Array(17).fill('0')) => buildPsc17Fields().map((field, index) => ({ ...field, value: values[index] ?? '' }));
const setupPsc = async (fields, extra = {}) => {
  api.get.mockResolvedValue({ data: { sections: [{ title: 'PSC-17 Behavioral Assessment', fields, ...extra }] } });
  const chart = setup(ref({ id: 101, agency_id: 10 }));
  await flushPromises();
  return chart;
};
const expectUnscored = (chart, status) => {
  const summary = chart.psc17Summary.value;
  expect(summary).toMatchObject({ total: null, totalElevated: null, anyElevated: null, scoreable: false, statusLabel: status });
  expect(summary.subscales.every(sub => sub.score === null && sub.elevated === null)).toBe(true);
  expect(summary.interpretation).not.toMatch(/within normal|no follow.up clinical evaluation|score: 0\/34/i);
  expect(chart.riskLevelLabel.value).toBe(status);
  return summary;
};

describe('PSC-17 clinical summary evidence', () => {
  it.each([{ name: 'empty', fields: [] }, { name: 'blank 17', fields: pscFields([]) }])('does not report a normal zero for a $name instrument', async ({ fields }) => {
    const chart = await setupPsc(fields);
    expect(expectUnscored(chart, 'Not completed')).toMatchObject({ scored: 0, unscored: 17, complete: false });
  });

  it.each([1, 13, 14, 16])('withholds interpretation with only %i valid answers, without zero-filling missing answers', async count => {
    const chart = await setupPsc(pscFields(Array(count).fill('0')));
    const summary = expectUnscored(chart, 'Incomplete');
    expect(summary).toMatchObject({ scored: count, unscored: 17 - count, complete: false, invalid: count < 14 });
    expect(summary.completenessLabel).toBe(`${count} of 17 valid answers`);
  });

  it('distinguishes a genuinely completed all-Never instrument from missing data', async () => {
    const chart = await setupPsc(pscFields());
    expect(chart.psc17Summary.value).toMatchObject({ total: 0, scored: 17, unscored: 0, complete: true, scoreable: true,
      mappingValid: true, totalElevated: false, anyElevated: false, statusLabel: 'Below screening cutoff' });
    expect(chart.psc17Summary.value.interpretation).toContain('does not rule out clinical concerns');
    expect(chart.psc17ItemsOrdered(chart.pscSection.value).every(item => item.score === 0 && item.scoreLabel === 'Never (0)')).toBe(true);
  });

  it('uses original legacy option meanings instead of treating raw ordinal 1 as Sometimes', async () => {
    const fields = pscFields(Array(17).fill('1')).map(field => ({ ...field,
      options: [{ value: '1', label: 'Never' }, { value: '2', label: 'Sometimes' }, { value: '3', label: 'Often' }] }));
    const chart = await setupPsc(fields);
    expect(chart.psc17Summary.value).toMatchObject({ total: 0, scoreable: true, scored: 17 });
    expect(chart.psc17ItemsOrdered(chart.pscSection.value)[0].scoreLabel).toBe('Never (0)');
  });

  it('requires source meanings before scoring bare numeric values', async () => {
    const fields = pscFields(Array(17).fill('1')).map(({ options, ...field }) => field);
    const chart = await setupPsc(fields);
    expect(expectUnscored(chart, 'Needs review').scored).toBe(0);
  });

  it('does not accept a numeric option label that contradicts its stored value', async () => {
    const fields = pscFields(); fields[0].options = [{ value: '0', label: '2' }, { value: '1', label: '1' }, { value: '2', label: '0' }];
    expectUnscored(await setupPsc(fields), 'Needs review');
  });

  it('can interpret exact semantic responses without assuming a numeric encoding', async () => {
    const fields = pscFields(Array(17).fill('Never')).map(({ options, ...field }) => field);
    const chart = await setupPsc(fields);
    expect(chart.psc17Summary.value).toMatchObject({ total: 0, scoreable: true });
  });

  it.each(['-1', 'never again', '0 or 2', 'Never (2)', false, true, [0], { value: 0 }])('withholds a total for malformed answer %j', async invalid => {
    const fields = pscFields(); fields[0].value = invalid;
    const chart = await setupPsc(fields);
    expect(expectUnscored(chart, 'Needs review')).toMatchObject({ scored: 16, complete: false });
  });

  it('does not count a repeated normalized item as two answered questions', async () => {
    const fields = pscFields(); fields[16] = { ...fields[0], key: 'PSC01' };
    const chart = await setupPsc(fields);
    expect(expectUnscored(chart, 'Needs review')).toMatchObject({ scored: 15, complete: false, reviewIssues: { duplicateItems: [1] } });
  });

  it('does not turn an unrelated PSC item into the missing seventeenth item', async () => {
    const fields = pscFields(); fields[16].key = 'psc_18';
    const chart = await setupPsc(fields);
    expect(expectUnscored(chart, 'Needs review')).toMatchObject({ scored: 16, reviewIssues: { unknownKeys: ['psc_18'] } });
  });

  it('preserves school-packet item meanings and recognizes elevated subscale risk below the total cutoff', async () => {
    const values = [2, 2, 2, 1, 0, 0, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0];
    const chart = await setupPsc(pscFields(values));
    const summary = chart.psc17Summary.value;
    expect(summary).toMatchObject({ total: 11, totalElevated: false, anyElevated: true, statusLabel: 'Elevated' });
    expect(Object.fromEntries(summary.subscales.map(sub => [sub.id, sub.score]))).toEqual({ attention: 7, internalizing: 1, externalizing: 3 });
    expect(chart.riskLevelLabel.value).toBe('Elevated');
    expect(chart.psc17ItemsOrdered(chart.pscSection.value).map(item => item.key)).toEqual(buildPsc17Fields().map(field => field.key));
  });

  it('uses question meanings if a historical form numbered the same items differently', async () => {
    const fields = pscFields([2, 2, 2, 1, 0, 0, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0])
      .reverse().map((field, index) => ({ ...field, key: `psc_${index + 1}` }));
    const chart = await setupPsc(fields);
    expect(Object.fromEntries(chart.psc17Summary.value.subscales.map(sub => [sub.id, sub.score])))
      .toEqual({ attention: 7, internalizing: 1, externalizing: 3 });
  });

  it('does not guess subscale membership from a generic item number', async () => {
    const fields = pscFields().map(field => ({ ...field, label: field.key }));
    const chart = await setupPsc(fields);
    expect(expectUnscored(chart, 'Needs review')).toMatchObject({ scored: 17, mappingValid: false });
  });

  it('shows enrollment source ambiguity even when there are no safely linked answers', async () => {
    const chart = await setupPsc([], { sourceReviewRequired: true, sourceNotice: 'Review the original enrollment and client association.' });
    expect(expectUnscored(chart, 'Needs review').interpretation).toContain('original enrollment and client association');
  });
});
