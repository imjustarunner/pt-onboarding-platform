import { beforeEach, expect, it, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
const m = vi.hoisted(() => ({ fetch: vi.fn(), recover: vi.fn() }));
vi.mock('vue-router', () => ({ useRoute: () => ({ query: { scope: 'school' }, params: { organizationSlug: 'itsco' } }), useRouter: () => ({ replace: async () => {} }) }));
vi.mock('../../../store/auth', () => ({ useAuthStore: () => ({ user: { role: 'support' } }) }));
vi.mock('../../../store/agency', () => ({ useAgencyStore: () => ({ currentAgency: { id: 2 }, agencies: [{ id: 2, name: 'ITSCO' }], userAgencies: [{ id: 2, name: 'ITSCO' }] }) }));
vi.mock('../../../services/unfinishedDigitalFormsApi', () => ({ fetchUnfinishedDigitalFormsSnapshot: m.fetch, checkSavedEnrollmentReadiness: async () => [], acceptSavedEnrollment: vi.fn(), recoverSavedSchoolEnrollment: m.recover }));
import View from '../UnfinishedDigitalFormsView.vue';
beforeEach(() => {
  m.fetch.mockResolvedValue({ totals: { unfinished: 1, needsAttention: 1 }, schools: [], rows: [{ id: 22, displayName: 'Alex Example', email: 'parent@example.test', childNames: ['Avery Example'], scope: 'school', currentStage: 'reminders_stopped', resumeAvailable: true, lastSavedAt: '2026-10-28T14:44:00Z', lastNotifiedAt: '2026-10-28T14:16:00Z', timeline: [{ id: 'email_1', label: 'Support recovery email', status: 'sent', at: '2026-10-28T14:16:00Z' }] }] });
});
it('lets support find the child and see the stopped reminders and recovery notification', async () => {
  const wrapper = mount(View, { global: { stubs: { RouterLink: true } } }); await flushPromises();
  expect(m.fetch).toHaveBeenCalledWith(2, { scope: 'school', schoolOrganizationId: null });
  await wrapper.get('input[type="search"]').setValue('avery');
  expect(wrapper.findAll('tbody .row-click')).toHaveLength(1);
  expect(wrapper.text()).toContain('Automatic reminders stopped');
  await wrapper.get('tbody .row-click').trigger('click');
  const drawer = wrapper.get('[role="dialog"]');
  expect(drawer.text()).toContain('Support recovery email');
  expect(drawer.text()).toContain('Resume link: Available');
  expect(drawer.text()).toContain('Automatic reminders are off');
  wrapper.unmount();
});
it('reports an unavailable service as an error instead of an empty completed list', async () => {
  m.fetch.mockRejectedValue(new Error('Reporting unavailable'));
  const wrapper = mount(View, { global: { stubs: { RouterLink: true } } }); await flushPromises();
  expect(wrapper.get('.error-banner').text()).toBe('Reporting unavailable'); wrapper.unmount();
});

it('shows saved progress and lets staff email the same draft or record follow-up', async () => {
  const data = await m.fetch();
  data.rows[0] = { ...data.rows[0], canEmailResume: true, resumeAvailable: false,
    enrollmentProgress: { status: 'in_progress', pageName: 'Insurance', pageNumber: 7, pageTotal: 11 } };
  m.fetch.mockResolvedValue(data);
  m.recover.mockResolvedValue({ action: 'email_resume', reason: 'system_interruption', deliveryStatus: 'sent', auditId: 20,
    expiresAt: '2099-01-01T12:00:00Z', recordedAt: '2026-12-09T19:00:00Z' });
  const wrapper = mount(View, { global: { stubs: { RouterLink: true } } }); await flushPromises();
  expect(wrapper.get('tbody').text()).toContain('Insurance · Page 7 of 11');
  await wrapper.get('tbody .row-click').trigger('click'); await flushPromises();
  const section = wrapper.get('[aria-label="Enrollment recovery"]');
  const email = section.findAll('button').find(btn => btn.text() === 'Email resume link');
  expect(email.attributes('disabled')).toBeDefined();
  await section.get('select').setValue('system_interruption');
  await section.get('input[type="checkbox"]').setValue(true);
  await email.trigger('click'); await flushPromises();
  expect(m.recover).toHaveBeenCalledWith(2, 22, 'email_resume', 'system_interruption', 'parent@example.test');
  expect(section.text()).toContain('The email service accepted');
  expect(wrapper.get('tbody').text()).toContain('Staff following up');
  wrapper.unmount();
});
