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

it('lets an intake clinician remove a selected diagnosis including the final selection', async () => {
  const a={code:'F41.8',justification:'Synthetic documented findings.'}, b={code:'Z60.0'};
  const w=mount(Fields,{props:{modelValue:[a,b],allowRemoval:true}});
  await w.get('button[aria-label="Remove F41.8"]').trigger('click');
  expect(w.emitted('update:modelValue')[0][0]).toEqual([b]);
  await w.setProps({modelValue:[b]});
  await w.get('button[aria-label="Remove Z60.0"]').trigger('click');
  expect(w.emitted('update:modelValue')[1][0]).toEqual([]);
  await w.setProps({disabled:true});
  expect(w.find('button[aria-label^=Remove]').exists()).toBe(false);
  w.unmount();
});
