import { afterEach, describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import AgendaSearchSelect from '../AuricWellAgendaSearchSelect.vue';
const choices = [{ id: 41, label: 'Avery Hart · #41' }, { id: 42, label: 'Jamie Quinn · #42', searchText: 'Cedar School' }];
let wrapper;
afterEach(() => { wrapper?.unmount(); document.body.innerHTML = ''; });
function setup(props = {}) { wrapper = mount(AgendaSearchSelect, { attachTo: document.body, props: { label: 'Client choice', options: choices, ...props } }); return wrapper.get('input'); }
describe('searchable agenda choice', () => {
  it('filters locally and chooses explicitly by keyboard with accessible active option', async () => {
    const input = setup();
    await input.trigger('focus'); await input.setValue('cedar');
    expect(document.querySelectorAll('[role=option]')).toHaveLength(1);
    expect(wrapper.emitted('update:modelValue')).toBeUndefined();
    await input.trigger('keydown', { key: 'ArrowDown' });
    expect(input.attributes('aria-activedescendant')).toBeTruthy();
    expect(document.getElementById(input.attributes('aria-activedescendant')).textContent).toContain('Jamie');
    await input.trigger('keydown', { key: 'Enter' });
    expect(wrapper.emitted('update:modelValue')).toEqual([[42]]);
    expect(input.attributes('aria-expanded')).toBe('false');
  });
  it('teleports out of overflow containers, supports mouse selection and closes on outside click', async () => {
    const input = setup(); await input.trigger('focus');
    expect(document.body.querySelector('[role=listbox]')).toBeTruthy();
    expect(wrapper.find('[role=listbox]').exists()).toBe(false);
    document.querySelector('[role=option]').click(); await wrapper.vm.$nextTick();
    expect(wrapper.emitted('change')).toEqual([[41]]);
    await input.trigger('focus'); document.body.dispatchEvent(new Event('pointerdown', { bubbles: true })); await wrapper.vm.$nextTick();
    expect(input.attributes('aria-expanded')).toBe('false');
  });
  it('does not change the saved choice when typing then escaping or tabbing, and allows explicit clearing', async () => {
    const input = setup({ modelValue: 41 });
    expect(input.element.value).toContain('Avery');
    await input.trigger('focus'); await input.setValue('Quinn'); await input.trigger('keydown', { key: 'Escape' });
    expect(input.element.value).toContain('Avery');
    expect(wrapper.emitted('update:modelValue')).toBeUndefined();
    await input.trigger('focus'); await input.trigger('keydown', { key: 'Tab' });
    expect(input.attributes('aria-expanded')).toBe('false');
    await wrapper.get('[aria-label="Clear Client choice"]').trigger('click');
    expect(wrapper.emitted('update:modelValue')).toEqual([[null]]);
  });
  it('limits rendered options, describes no results, and closes while disabled', async () => {
    const input = setup({ options: Array.from({ length: 150 }, (_, i) => ({ id: i + 1, label: `QA location ${i}` })) });
    await input.trigger('focus');
    expect(document.querySelectorAll('[role=option]')).toHaveLength(100);
    expect(document.body.textContent).toContain('Showing 100 of 150');
    await input.setValue('no-match');
    expect(document.body.textContent).toContain('No matching choices');
    await wrapper.setProps({ disabled: true });
    expect(input.element.disabled).toBe(true);
    expect(document.querySelector('[role=listbox]')).toBeNull();
  });
});
