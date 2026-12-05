import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { createRouter, createMemoryHistory } from 'vue-router';
import Learning from '../MyLearningView.vue';
import { useAuthStore } from '../../store/auth';
import { useAgencyStore } from '../../store/agency';
import { setThemePreference } from '../../utils/darkMode';
vi.mock('../../services/api', () => ({ default: { get: vi.fn() } }));
import api from '../../services/api';
const click = async (w, label) => { await w.findAll('button').find(b => b.text() === label || (label === 'On-Demand' && b.find('.learning-tab-count').exists())).trigger('click'); await flushPromises(); };
let calls;
beforeEach(() => {
  calls = [];
  api.get.mockImplementation(async path => {
    calls.push(path);
    if (path.includes('/training-focuses') && path.includes('/users/')) return { data: {
      focuses: [
        { id: 7, agencyId: 2, name: 'Completed onboarding', completionPercent: 100, modules: [] },
        { id: 8, agencyId: 3, name: 'Other agency course', completionPercent: 100, modules: [{ id: 1 }] },
        { id: 9, agencyId: 2, name: 'Assigned learning path', modules: [{ id: 6 }] }
      ],
      lessonTasks: [{ id: 30, reference_id: 10, title: 'Assigned lesson', status: 'pending' }]
    } };
    if (path === '/on-demand-training/training-focuses') return { data: [
      { id: 21, name: 'Supervisor Meeting', modules: [] },
      { id: 22, name: 'Optional learning path', modules: [{ id: 5 }] }
    ] };
    if (path.endsWith('/modules')) return { data: [{ id: 4, title: 'Optional course', description: 'Practice a skill.' }, { id: 11, title: 'Empty optional course', contentCount: 0 }] };
    return { data: [] };
  });
});
async function render(realAssignments = false) {
  const pinia = createPinia(); const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/:organizationSlug/my-learning', component: Learning }, { path: '/:organizationSlug/:page', component: { template: '<div />' } }] });
  useAuthStore(pinia).user = { id: 10, role: 'provider' }; useAgencyStore(pinia).currentAgency = { id: 2, slug: 'itsco', name: 'ITSCO' }; useAgencyStore(pinia).userAgencies = [useAgencyStore(pinia).currentAgency];
  await router.push('/itsco/my-learning'); await router.isReady();
  const w = mount(Learning, { global: { plugins: [pinia, router], stubs: { TrainingFocusTab: realAssignments ? false : { template: '<div>Assigned course list</div>' }, OnboardingChecklistView: { template: '<div>Personal onboarding checklist</div>' }, DocumentLearningCatalog: { props: ['mode'], template: '<div :data-mode="mode">Guide learning</div>' } } } });
  await flushPromises(); return { w, router };
}
describe('Plotline learning workspace', () => {
  it('defaults learning to dark and applies the employee’s explicit light preference', async () => {
    localStorage.clear();
    const { w } = await render();
    try {
      const surface = w.get('main[data-learning-theme]').element;
      expect(surface.style.colorScheme).toBe('dark');
      expect(w.get('.plotline-brand').classes()).toContain('plotline-brand--light');
      setThemePreference(10, 'light');
      await flushPromises();
      expect(surface.style.colorScheme).toBe('light');
      expect(w.get('.plotline-brand').classes()).not.toContain('plotline-brand--light');
    } finally {
      w.unmount();
      localStorage.clear();
    }
  });

  it('handles the real assigned-focus object response and separates overview, on-demand, onboarding and history', async () => {
    const { w, router } = await render();
    expect(w.text()).toContain('Assigned learning path');
    expect(w.text()).toContain('Assigned lesson');
    expect(w.text()).not.toContain('Optional course');
    expect(w.get('.learning-tab-count').text()).toBe('2');
    expect(w.text()).not.toContain('Completed onboarding');
    expect(w.text()).not.toContain('Other agency course');
    expect(w.text()).toContain('Required training');
    expect(w.find('[aria-label="PlotLine by Plot Twist Co"]').exists()).toBe(true);
    await click(w, 'My onboarding package ↗'); expect(router.currentRoute.value.query.learning).toBe('onboarding'); expect(w.text()).toContain('Personal onboarding checklist'); expect(w.text()).not.toContain('Assigned course list'); expect(w.text()).not.toContain('Your learning plan');
    await click(w, 'On-Demand'); expect(w.find('[data-mode="on-demand"]').exists()).toBe(true); expect(w.text()).toContain('Explore the learning library'); expect(w.text()).toContain('Optional course'); expect(w.text()).toContain('Optional learning path'); expect(w.text()).not.toContain('Supervisor Meeting'); expect(w.text()).not.toContain('Empty optional course'); expect(w.text()).not.toContain('Personal onboarding checklist');
    await click(w, 'Completed'); expect(w.find('[data-mode="completed"]').exists()).toBe(true); expect(w.text()).toContain('Completed onboarding'); expect(w.text()).not.toContain('Optional course');
    expect(api.get).toHaveBeenCalledWith('/on-demand-training/modules', { params: { agencyId: 2 }, skipGlobalLoading: true });
    expect(api.get).not.toHaveBeenCalledWith('/tasks', expect.anything());
    w.unmount();
  });
  it('keeps Plotline in a compact training masthead and links out to the document library', async () => {
    const { w } = await render();
    const header = w.find('.training-masthead');
    expect(header.find('h1').text()).toBe('Training center');
    expect(header.text()).toContain('ITSCO');
    expect(header.find('a[href="/itsco/library"]').text()).toBe('Document library');
    expect(header.text()).not.toContain('Library & learning');
    expect(header.text()).not.toContain('Handbooks & guides');
    expect(w.findAll('.onboarding-link')).toHaveLength(1);
    expect(w.find('.home-count strong').text()).toBe('1');
    w.unmount();
  });
  it('uses saved progress without guessing a percentage from in-progress status', async () => {
    const previous = api.get.getMockImplementation();
    api.get.mockImplementation(async path => path === '/progress' ? { data: [{ module_id: 4, status: 'in_progress' }] } : previous(path));
    const { w } = await render();
    expect(w.findAll('.home-filters button').find(b => b.text().startsWith('In progress')).text()).toContain('0');
    expect(w.text()).not.toContain('Optional course');
    await w.get('.on-demand-help button').trigger('click');
    await flushPromises();
    const course = w.findAll('.learning-card').find(c => c.text().includes('Optional course'));
    expect(course.text()).toContain('In progress');
    expect(course.text()).toContain('Continue');
    expect(course.text()).not.toContain('0%');
    expect(course.find('progress').exists()).toBe(false);
    w.unmount();
  });
  it('searches only assigned titles and reuses the loaded assignment details', async () => {
    const { w } = await render(true);
    expect(w.find('.training-focus-tab').exists()).toBe(false);
    const details = w.get('.focus-detail-panel');
    details.element.open = true;
    await details.trigger('toggle');
    expect(w.find('.training-focus-tab').text()).toContain('Assigned learning path');
    await w.find('.home-search input[type="search"]').setValue('Nothing matching this query');
    expect(w.find('.home-empty').text()).toContain('No matching courses');
    expect(w.findAll('.learning-card')).toHaveLength(0);
    await w.find('.home-search input[type="search"]').setValue('learning path');
    expect(w.findAll('.learning-card').map(c => c.text()).join(' ')).toContain('Assigned learning path');
    w.unmount();
  });
  it('renders an empty response without a blank screen', async () => {
    api.get.mockResolvedValue({ data: {} }); const { w } = await render();
    expect(w.text()).toContain('No training assigned to you'); await click(w, 'Completed'); expect(w.text()).toContain('Nothing in this view yet'); w.unmount();
  });
});


it('counts available On-Demand courses without counting required assignments or empty paths', async () => {
  const { w } = await render();
  expect(w.get('.learning-tab-count').text()).toBe('2');
  expect(w.get('.learning-tab-count').attributes('aria-label')).toBe('2 courses');
  expect(w.text()).not.toContain('Supervisor Meeting');
  w.unmount();
});
