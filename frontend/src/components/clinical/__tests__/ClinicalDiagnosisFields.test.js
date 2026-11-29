import { expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import Fields from '../ClinicalDiagnosisFields.vue';

it('records an optional onset month without inventing a day or overwriting justification', async () => {
  const diagnosis={code:'F32.1',justification:'Documented symptoms and functional impairment.'};
  const wrapper=mount(Fields,{props:{modelValue:[diagnosis],dateOfService:'2026-11-28'}});
  const month=wrapper.get('input[type=month]');
  expect(month.attributes('max')).toBe('2026-11');
  await month.setValue('2025-03');
  expect(wrapper.emitted('update:modelValue')[0][0]).toEqual([{...diagnosis,onsetMonth:'2025-03'}]);
  wrapper.unmount();
});
