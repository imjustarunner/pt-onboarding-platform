import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import DraftTextComparison from '../DraftTextComparison.vue';

const current = { inputText: 'Current synthetic narrative.', sections: { Narrative: 'Current section.' } };
const earlier = { inputText: 'Earlier synthetic narrative.', sections: { Narrative: 'Earlier section.' } };

describe('Draft text comparison', () => {
  it('shows both versions and requires a deliberate reviewed choice', async () => {
    const wrapper = mount(DraftTextComparison, { props: { currentText: current, selectedText: earlier } });
    try {
      expect(wrapper.text()).toContain(current.inputText);
      expect(wrapper.text()).toContain(earlier.inputText);
      const choose = wrapper.findAll('button')[0];
      expect(choose.attributes('disabled')).toBeDefined();
      await wrapper.get('input').setValue(true);
      await choose.trigger('click');
      expect(wrapper.emitted('choose')).toEqual([[{ comparisonFingerprint: JSON.stringify(current) }]]);
    } finally { wrapper.unmount(); }
  });

  it('clears the reviewed choice when current or selected text changes', async () => {
    const wrapper = mount(DraftTextComparison, { props: { currentText: current, selectedText: earlier } });
    try {
      await wrapper.get('input').setValue(true);
      await wrapper.setProps({ currentText: { ...current, inputText: 'New typing while comparing.' } });
      expect(wrapper.get('input').element.checked).toBe(false);
      expect(wrapper.findAll('button')[0].attributes('disabled')).toBeDefined();
      await wrapper.get('input').setValue(true);
      await wrapper.setProps({ selectedText: { ...earlier, inputText: 'A different version.' } });
      expect(wrapper.get('input').element.checked).toBe(false);
    } finally { wrapper.unmount(); }
  });

  it('shows unfinished guided text and escapes text instead of interpreting markup', () => {
    const wrapper = mount(DraftTextComparison, { props: {
      currentText: current,
      selectedText: { ...earlier, inputText: '<img src=x onerror="alert(1)">', smartNotes: {
        sessionFocus: 'Practice naming feelings.', interventionsSelected: ['Role play'], mse: { mood: 'Anxious' }
      } }
    } });
    try {
      expect(wrapper.find('img').exists()).toBe(false);
      expect(wrapper.text()).toContain('<img src=x');
      expect(wrapper.text()).toContain('Practice naming feelings.');
      expect(wrapper.text()).toContain('Role play');
      expect(wrapper.text()).toContain('Mood: Anxious');
    } finally { wrapper.unmount(); }
  });

  it('keeps restore unavailable when current work needs saving', async () => {
    const wrapper = mount(DraftTextComparison, { props: { currentText: current, selectedText: earlier, blockedReason: 'Save your current changes first.' } });
    try {
      expect(wrapper.get('input').attributes('disabled')).toBeDefined();
      expect(wrapper.text()).toContain('Save your current changes first.');
      await wrapper.findAll('button')[1].trigger('click');
      expect(wrapper.emitted('cancel')).toHaveLength(1);
      expect(wrapper.emitted('choose')).toBeUndefined();
    } finally { wrapper.unmount(); }
  });
});
