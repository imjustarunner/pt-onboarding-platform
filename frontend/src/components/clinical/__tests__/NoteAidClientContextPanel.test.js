import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import Panel from '../NoteAidClientContextPanel.vue';

const button = (wrapper, text) => wrapper.findAll('button').find(node => node.text().startsWith(text));
const enrollmentText = 'Enrollment responses (de-identified)\nGuardian reports a concern during enrollment.';
const clinicalText = 'Assessment\nClinical assessment recorded during the H0031 session.';

describe('enrollment and clinical intake provenance', () => {
  it('keeps the compact live disclosure read-only and avoids duplicate diagnosis or plan controls', () => {
    const wrapper = mount(Panel, { props: { clientId: 51, sourcesOnly: true, clinicalIntakeStatus: 'signed', intakeSummary: clinicalText } });
    expect(wrapper.get('summary').text()).toContain('Enrollment and clinical intake');
    expect(wrapper.get('summary').text()).toContain('Finalized on file');
    expect(wrapper.find('.na-dx-details').exists()).toBe(false);
    expect(button(wrapper, 'Treatment Goals')).toBeUndefined();
    expect(button(wrapper, 'Use clinical intake')).toBeUndefined();
    expect(button(wrapper, 'Clinical intake')).toBeTruthy();
    expect(button(wrapper, 'Enrollment')).toBeTruthy();
    wrapper.unmount();
  });
  it('keeps enrollment paperwork separate from an absent clinical intake', async () => {
    const wrapper = mount(Panel, { props: { clientId: 51, clinicalIntakeStatus: 'none', enrollmentSummary: enrollmentText } });
    expect(wrapper.get('[data-testid="clinical-intake-status"]').text()).toBe('None on file');
    expect(wrapper.text()).toContain('No clinical intake record on file.');
    expect(wrapper.text()).not.toContain(enrollmentText);
    expect(button(wrapper, 'Clinical intake').text()).not.toContain('✓');
    expect(button(wrapper, 'Use clinical intake')).toBeUndefined();
    await button(wrapper, 'Enrollment').trigger('click');
    expect(wrapper.get('[data-testid="enrollment-summary"]').text()).toBe(enrollmentText);
    expect(button(wrapper, 'Use clinical intake')).toBeUndefined();
    expect(wrapper.emitted('use-intake')).toBeUndefined();
    wrapper.unmount();
  });

  it('uses the clinical preview only after a deliberate action in its own tab', async () => {
    const wrapper = mount(Panel, { props: { clientId: 51, clinicalIntakeStatus: 'signed', intakeSummary: clinicalText,
      intakePreviewLabel: 'Finalized clinical intake', enrollmentSummary: enrollmentText } });
    expect(wrapper.text()).toContain('Finalized on file');
    expect(wrapper.text()).toContain(clinicalText);
    expect(wrapper.text()).not.toContain(enrollmentText);
    expect(wrapper.emitted('use-intake')).toBeUndefined();
    await button(wrapper, 'Use clinical intake').trigger('click');
    expect(wrapper.emitted('use-intake')).toHaveLength(1);
    await button(wrapper, 'Enrollment').trigger('click');
    expect(wrapper.text()).toContain(enrollmentText);
    expect(wrapper.text()).not.toContain(clinicalText);
    wrapper.unmount();
  });

  it('labels an available imported clinical record without calling it finalized', () => {
    const wrapper = mount(Panel, { props: { clientId: 51, clinicalIntakeStatus: 'imported_available',
      intakeSummary: clinicalText, intakePreviewLabel: 'Imported clinical intake' } });
    expect(wrapper.text()).toContain('Imported record on file');
    expect(button(wrapper, 'Clinical intake').text()).toContain('✓');
    expect(wrapper.text()).not.toContain('Finalized');
    expect(button(wrapper, 'Use clinical intake')).toBeTruthy();
    wrapper.unmount();
  });

  it('distinguishes a current draft preview from an older finalized record on file', () => {
    const wrapper = mount(Panel, { props: { clientId: 51, clinicalIntakeStatus: 'signed',
      intakeSummary: clinicalText, intakePreviewLabel: 'Clinical intake draft' } });
    expect(wrapper.text()).toContain('Finalized on file');
    expect(wrapper.text()).toContain('Clinical intake draft');
    wrapper.unmount();
  });

  it('does not treat a clinical draft as a completed intake', () => {
    const wrapper = mount(Panel, { props: { clientId: 51, clinicalIntakeStatus: 'draft',
      intakeSummary: clinicalText, intakePreviewLabel: 'Clinical intake draft' } });
    expect(wrapper.text()).toContain('Draft only');
    expect(button(wrapper, 'Clinical intake').text()).not.toContain('✓');
    expect(wrapper.text()).not.toContain('Finalized on file');
    expect(button(wrapper, 'Use clinical intake')).toBeTruthy();
    wrapper.unmount();
  });

  it('keeps a failed clinical read unknown and leaves the chart action available', () => {
    const wrapper = mount(Panel, { props: { clientId: 51, clinicalIntakeStatus: 'unavailable',
      intakeError: 'The clinical intake preview could not be loaded.', intakeSummary: clinicalText } });
    expect(wrapper.text()).toContain('Status unavailable');
    expect(wrapper.text()).toContain('could not be loaded');
    expect(wrapper.text()).not.toContain('No clinical intake record on file');
    expect(wrapper.text()).not.toContain(clinicalText);
    expect(button(wrapper, 'Use clinical intake')).toBeUndefined();
    expect(button(wrapper, 'Open chart clinical intake')).toBeTruthy();
    wrapper.unmount();
  });

  it('does not expose stale preview text when the authoritative status is none', () => {
    const wrapper = mount(Panel, { props: { clientId: 51, clinicalIntakeStatus: 'none', intakeSummary: clinicalText, intakeOnFile: true } });
    expect(wrapper.text()).not.toContain(clinicalText);
    expect(button(wrapper, 'Clinical intake').text()).not.toContain('✓');
    expect(button(wrapper, 'Use clinical intake')).toBeUndefined();
    wrapper.unmount();
  });

  it('renders enrollment text as text and reports its load error independently', async () => {
    const wrapper = mount(Panel, { props: { clientId: 51, clinicalIntakeStatus: 'signed', intakeSummary: clinicalText,
      enrollmentSummary: '<img src=x onerror=alert(1)>Enrollment response' } });
    await button(wrapper, 'Enrollment').trigger('click');
    expect(wrapper.get('[data-testid="enrollment-summary"]').text()).toContain('<img');
    expect(wrapper.find('img').exists()).toBe(false);
    await wrapper.setProps({ enrollmentError: 'Enrollment information could not be loaded.' });
    expect(wrapper.text()).toContain('Enrollment information could not be loaded.');
    expect(wrapper.find('[data-testid="enrollment-summary"]').exists()).toBe(false);
    await button(wrapper, 'Clinical intake').trigger('click');
    expect(wrapper.text()).toContain(clinicalText);
    wrapper.unmount();
  });
});
