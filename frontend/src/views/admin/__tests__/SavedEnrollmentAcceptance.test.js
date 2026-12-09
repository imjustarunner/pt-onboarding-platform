import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
const m = vi.hoisted(() => ({ fetch: vi.fn(), check: vi.fn(), accept: vi.fn(), user: { role: 'support' } }));
vi.mock('vue-router', () => ({ useRoute: () => ({ query: { scope: 'school' }, params: { organizationSlug: 'itsco' } }), useRouter: () => ({ replace: async () => {} }) }));
vi.mock('../../../store/auth', () => ({ useAuthStore: () => ({ user: m.user }) }));
vi.mock('../../../store/agency', () => ({ useAgencyStore: () => ({ currentAgency: { id: 2 }, agencies: [{ id: 2, name: 'ITSCO' }], userAgencies: [{ id: 2, name: 'ITSCO' }] }) }));
vi.mock('../../../services/unfinishedDigitalFormsApi', () => ({ fetchUnfinishedDigitalFormsSnapshot: m.fetch, checkSavedEnrollmentReadiness: m.check, acceptSavedEnrollment: m.accept }));
import View from '../UnfinishedDigitalFormsView.vue';
let wrapper, ready;
const button = text => wrapper.findAll('button').find(b => b.text().includes(text));
async function render() { wrapper = mount(View, { global: { stubs: { RouterLink: true } } }); await flushPromises(); }
async function open() { await wrapper.get('tbody .row-click').trigger('click'); await flushPromises(); }
beforeEach(() => {
  vi.clearAllMocks(); m.user.role = 'support';
  m.fetch.mockResolvedValue({ schools: [], totals: { unfinished: 1 }, rows: [{ id: 42, displayName: 'Synthetic Parent', email: 'parent@example.test', childNames: ['Synthetic Child', 'Synthetic Sibling'], scope: 'school', schoolName: 'QA School', currentStage: 'in_reminder_sequence' }] });
  ready = { submissionId: 42, ready: true, status: 'ready', revision: 'reviewed-revision', parentName: 'Synthetic Parent', email: 'parent@example.test', childNames: ['Synthetic Child', 'Synthetic Sibling'], problems: [], automaticEmailAllowed: true, lastSavedStep: 'school_enrollment_review', explanation: 'Uses the saved family signatures.' };
  m.check.mockImplementation(async () => [structuredClone(ready)]);
  m.accept.mockResolvedValue({ accepted: true, review: { ...ready, ready: false, status: 'submitted', packetStatus: 'processing', confirmation: { status: 'queued', sent: false } } });
});
afterEach(() => { wrapper?.unmount(); vi.useRealTimers(); });
it('requires review, submits the exact reviewed revision once, and reports queued mail truthfully', async () => {
  await render(); await open();
  expect(wrapper.get('[aria-label="Submission review"]').text()).toContain('Synthetic Child, Synthetic Sibling');
  expect(button('Accept enrollment & send confirmation').attributes('disabled')).toBeDefined();
  await wrapper.get('.review-check input').setValue(true);
  await button('Accept enrollment & send confirmation').trigger('click'); await flushPromises();
  expect(m.accept).toHaveBeenCalledExactlyOnceWith(2, 42, 'reviewed-revision');
  expect(wrapper.text()).toContain('Enrollment submitted. Completion packet is processing.');
  expect(wrapper.text()).toContain('Confirmation is awaiting email processing.');
  expect(wrapper.text()).not.toContain('Confirmation delivered');
  expect(button('Accept enrollment & send confirmation')).toBeUndefined();
});
it('lists blockers and never offers acceptance for an unsigned form', async () => {
  ready = { ...ready, ready: false, status: 'needs_family_action', problems: ['The parent must sign the insurance authorization.'] };
  await render(); await open();
  expect(wrapper.text()).toContain('The parent must sign the insurance authorization.');
  expect(button('Accept enrollment')).toBeUndefined(); expect(m.accept).not.toHaveBeenCalled();
});
it('shows already submitted forms and the actual transport acceptance without offering a resend', async () => {
  ready = { ...ready, ready: false, status: 'submitted', packetStatus: 'ready', confirmation: { sent: true, status: 'sent' } };
  await render(); await open();
  expect(wrapper.text()).toContain('Confirmation accepted by the email service. Inbox delivery is not yet verified.');
  expect(button('Accept enrollment')).toBeUndefined(); expect(m.accept).not.toHaveBeenCalled();
});
it('discloses automatic email opt-out and labels acceptance without promising email', async () => {
  ready.automaticEmailAllowed = false; await render(); await open();
  expect(wrapper.text()).toContain('will not send a confirmation email');
  expect(button('Accept enrollment').text()).toBe('Accept enrollment');
});
it('filters the report to forms that passed readiness checking', async () => {
  await render();
  await wrapper.get('[aria-label="Saved enrollment acceptance"] select').setValue('ready');
  expect(wrapper.findAll('tbody .row-click')).toHaveLength(0);
  await button('Check submission readiness').trigger('click'); await flushPromises();
  expect(m.check).toHaveBeenCalledWith(2, [42]); expect(wrapper.findAll('tbody .row-click')).toHaveLength(1);
});
it('requires a status refresh after an uncertain request before another acceptance can be attempted', async () => {
  m.accept.mockRejectedValueOnce(new Error('Request interrupted. Refresh status.'));
  await render(); await open(); await wrapper.get('.review-check input').setValue(true);
  await button('Accept enrollment & send confirmation').trigger('click'); await flushPromises();
  expect(wrapper.get('[aria-label="Submission review"] [role="alert"]').text()).toContain('Request interrupted');
  await wrapper.get('.review-check input').setValue(true);
  expect(button('Accept enrollment & send confirmation').attributes('disabled')).toBeDefined();
  await button('Refresh submission status').trigger('click'); await flushPromises();
  await wrapper.get('.review-check input').setValue(true);
  expect(button('Accept enrollment & send confirmation').attributes('disabled')).toBeUndefined();
});
it('does not show staff acceptance controls to a report-only role', async () => {
  m.user.role = 'provider_plus'; await render(); await open();
  expect(wrapper.find('[aria-label="Saved enrollment acceptance"]').exists()).toBe(false);
  expect(wrapper.find('[aria-label="Submission review"]').exists()).toBe(false); expect(m.check).not.toHaveBeenCalled();
});

it('lets staff finalize with insurance pending and points the family to the portal', async () => {
  ready.insuranceFollowUp = true;
  ready.communicationsFollowUp = true;
  await render(); await open();
  expect(wrapper.get('.scb-brand img').attributes('alt')).toBe('SchoolCareBridge');
  expect(wrapper.text()).toContain('Insurance & payment methods');
  const finalize = button('Finalize enrollment · insurance in portal');
  expect(finalize.attributes('disabled')).toBeDefined();
  await wrapper.get('.review-check input').setValue(true);
  await finalize.trigger('click'); await flushPromises();
  expect(m.accept).toHaveBeenCalledExactlyOnceWith(2, 42, 'reviewed-revision');
});
