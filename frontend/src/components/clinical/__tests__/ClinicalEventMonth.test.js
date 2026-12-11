import { mount } from '@vue/test-utils';
import { expect, it } from 'vitest';
import Month from '../ClinicalEventMonth.vue';

it('accepts either selection order and distinguishes missing, historical and future months', async () => {
  const w = mount(Month, { props: {modelValue:'',max:'2026-10',
    'onUpdate:modelValue': value => w.setProps({modelValue:value})} });
  await w.get('[aria-label="Event month"]').setValue('04');
  expect(w.emitted('update:modelValue')).toBeUndefined();
  await w.get('[aria-label="Event year"]').setValue('2026');
  expect(w.props('modelValue')).toBe('2026-04');
  expect(w.get('[role="status"]').text()).toContain('Keep the documented event date');
  await w.get('[aria-label="Event month"]').setValue('05');
  expect(w.find('[role="status"]').exists()).toBe(false);
  await w.get('[aria-label="Event month"]').setValue('11');
  expect(w.get('[role="alert"]').text()).toContain('after the record month');
  await w.setProps({modelValue:'2025-12'});
  expect(w.get('[aria-label="Event month"]').element.value).toBe('12');
  w.unmount();
});
