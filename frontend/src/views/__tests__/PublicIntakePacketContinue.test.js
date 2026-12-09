import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia } from 'pinia';
import PublicIntakeSigningView from '../PublicIntakeSigningView.vue';
import PacketSectionConsentFlow from '../../components/public/PacketSectionConsentFlow.vue';
import { setPublicLocale } from '../../i18n.js';

const { get, post, route } = vi.hoisted(() => ({
  get: vi.fn(), post: vi.fn(),
  route: { params: { publicKey: 'synthetic-school-consent' }, query: {}, path: '/intake/synthetic-school-consent' }
}));
vi.mock('../../services/api', () => ({ default: { get, post, put: vi.fn(), defaults: { baseURL: '/api' } } }));
vi.mock('vue-router', () => ({ useRoute: () => route, useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }));
vi.mock('../../components/documents/PDFPreview.vue', () => ({ default: { template: '<div />' } }));

const contexts = Object.fromEntries(['informed_group_consent', 'policy_services', 'hipaa_notice'].map(sectionKey => [sectionKey, {
  sectionKey, locale: 'en', variant: 'parent', packetVersion: 7,
  contentHash: `synthetic-${sectionKey}`, title: sectionKey, html: `<p>Synthetic ${sectionKey} terms.</p>`
}]));
const steps = [
  { id: 'questions', type: 'questions', label: 'Questions', fields: [{ key: 'prior_support', label: 'Previous support', type: 'text', scope: 'client' }] },
  { id: 'roi', type: 'school_roi', label: 'School ROI' },
  { id: 'informed', type: 'packet_informed_group_consent', label: 'Informed Consent and Group Counseling Consent' },
  { id: 'policy', type: 'packet_policy_services', label: 'Policy and Services' },
  { id: 'hipaa', type: 'packet_hipaa_notice', label: 'HIPAA' }
];
let wrapper;
beforeEach(() => {
  localStorage.clear(); sessionStorage.clear(); setPublicLocale('en');
  window.scrollTo = vi.fn(); Element.prototype.scrollIntoView = vi.fn();
  get.mockReset().mockImplementation(async (url, options) => {
    if (url.includes('/packet-section/')) return { data: { ...contexts[url.split('/').at(-1)], locale: options.params.locale, variant: options.params.variant } };
    return { data: url === '/public-intake/synthetic-school-consent' ? {
      link: { id: 1, form_type: 'intake', scope_type: 'school', organization_id: 10, agency_id: 2, intake_steps: steps, intake_fields: [] },
      organization: { id: 10, name: 'Synthetic School', organization_type: 'school' },
      agency: { id: 2, name: 'Synthetic Agency' }, templates: [], packetSectionContexts: structuredClone(contexts)
    } : {} };
  });
  post.mockReset().mockResolvedValue({ data: { ok: true } });
});
afterEach(() => { wrapper?.unmount(); vi.clearAllTimers(); vi.useRealTimers(); setPublicLocale('en'); });

async function renderAtConsent() {
  wrapper = mount(PublicIntakeSigningView, { global: { plugins: [createPinia()], directives: { 'address-autocomplete': {} }, stubs: {
    DigitalFormShell: { template: '<main><slot /></main>' }, SignaturePad: true
  } } });
  await flushPromises();
  wrapper.vm.clients = [{ firstName: 'Synthetic', lastName: 'Student', dateOfBirth: '2015-01-01' }];
  wrapper.vm.guardianFirstName = 'Synthetic'; wrapper.vm.guardianLastName = 'Guardian';
  wrapper.vm.guardianEmail = 'guardian@example.test'; wrapper.vm.intakeForSelf = false;
  await flushPromises();
  wrapper.vm.sessionToken = 'synthetic-session'; wrapper.vm.submissionId = 100;
  wrapper.vm.intakeResponses.submission.completedSchoolChildSteps = wrapper.vm.flowSteps.filter(s => Number.isInteger(s.clientIndex)).map(s => s.id);
  wrapper.vm.lastSignatureData = 'data:image/png;base64,synthetic-roi-signature';
  wrapper.vm.step = 2;
  wrapper.vm.currentFlowIndex = wrapper.vm.flowSteps.findIndex(s => s.type === 'packet_informed_group_consent');
  await flushPromises();
  expect(wrapper.vm.currentFlowStep.type).toBe('packet_informed_group_consent');
}

it('advances from the signed school informed consent to Policy and Services using the displayed buttons', async () => {
  await renderAtConsent();
  const section = wrapper.getComponent(PacketSectionConsentFlow);
  await section.get('input[type=checkbox]').setValue(true);
  await section.findAll('button').find(b => b.text() === 'Continue to signature').trigger('click');
  await section.get('.saved-sig-thumb').trigger('click');
  expect(section.text()).toContain('Signature saved');
  await section.findAll('button').find(b => b.text() === 'Continue').trigger('click');
  await flushPromises();
  expect(wrapper.vm.currentFlowStep.type, JSON.stringify({ error: wrapper.vm.error, stepError: wrapper.vm.stepError, saveError: wrapper.vm.progressSaveError })).toBe('packet_policy_services');
  expect(post.mock.calls.some(([url]) => url.endsWith('/progress'))).toBe(true);
});

async function applySavedSignature() {
  const section = wrapper.getComponent(PacketSectionConsentFlow);
  await section.get('input[type=checkbox]').setValue(true);
  await section.findAll('button').find(b => b.text() === 'Continue to signature').trigger('click');
  await section.get('.saved-sig-thumb').trigger('click');
  return section;
}

it('shows a pending agreement save and prevents duplicate Continue clicks until it advances', async () => {
  await renderAtConsent();
  let release;
  post.mockImplementation(url => url.endsWith('/progress') ? new Promise(resolve => { release = resolve; }) : Promise.resolve({ data: {} }));
  const section = await applySavedSignature();
  await section.findAll('button').find(b => b.text() === 'Continue').trigger('click');
  await flushPromises();
  const saving = section.get('button[aria-busy="true"]');
  expect(saving.text()).toBe('Saving agreement…');
  expect(saving.element.disabled).toBe(true);
  expect(wrapper.vm.currentFlowStep.type).toBe('packet_informed_group_consent');
  release({ data: { ok: true } }); await flushPromises();
  expect(wrapper.vm.currentFlowStep.type).toBe('packet_policy_services');
});

it('shows an error and preserves the signature when local save preparation fails, then permits retry', async () => {
  await renderAtConsent();
  const section = await applySavedSignature();
  const original = globalThis.structuredClone;
  const clone = vi.spyOn(globalThis, 'structuredClone').mockImplementation(value => {
    if (value?.intakeData?.responses?.submission?.packetSections) throw new Error('synthetic local preparation failure');
    return original(value);
  });
  await section.findAll('button').find(b => b.text() === 'Continue').trigger('click');
  await flushPromises();
  expect(wrapper.vm.currentFlowStep.type).toBe('packet_informed_group_consent');
  expect(wrapper.findAll('[role="alert"]').some(alert => alert.text().includes('Your latest changes could not be saved'))).toBe(true);
  expect(section.find('.applied-sig').exists()).toBe(true);
  clone.mockRestore();
  await section.findAll('button').find(b => b.text() === 'Continue').trigger('click');
  await flushPromises();
  expect(wrapper.vm.currentFlowStep.type).toBe('packet_policy_services');
});

it('refreshes pending confirmation status after the packet download is already ready', async () => {
  await renderAtConsent();
  wrapper.vm.downloadUrl = '/synthetic-packet.pdf';
  wrapper.vm.emailDeliveryStatus = { attempted: true, sent: false, status: 'queued' };
  wrapper.vm.step = 3; await flushPromises();
  const initial = get.mock.calls.length;
  get.mockResolvedValue({ data: { downloadUrl: '/synthetic-packet.pdf', emailDelivery: { attempted: true, sent: true, status: 'sent' } } });
  vi.useFakeTimers();
  const pending = wrapper.vm.pollForDownloadUrl(1);
  await vi.advanceTimersByTimeAsync(1000); await pending;
  expect(get.mock.calls.slice(initial).some(([url]) => url.endsWith('/status/100'))).toBe(true);
  expect(wrapper.vm.emailDeliveryStatus).toMatchObject({ sent: true, status: 'sent' });
});

it('checks pending confirmation when returning to a tab with a ready packet', async () => {
  await renderAtConsent();
  wrapper.vm.downloadUrl = '/synthetic-packet.pdf';
  wrapper.vm.emailDeliveryStatus = { attempted: true, sent: false, status: 'queued' };
  wrapper.vm.step = 3; await flushPromises();
  get.mockResolvedValue({ data: { downloadUrl: '/synthetic-packet.pdf', emailDelivery: { attempted: true, sent: true, status: 'sent' } } });
  vi.useFakeTimers();
  wrapper.vm.resumeDownloadPollWhenVisible();
  await vi.advanceTimersByTimeAsync(1000); await flushPromises();
  expect(wrapper.vm.emailDeliveryStatus).toMatchObject({ sent: true });
});

it('starts confirmation checks after a successful enrollment returns a ready packet and pending email', async () => {
  await renderAtConsent();
  wrapper.vm.embeddedSmartSchoolRoi = { signatureData: 'synthetic-roi-signature' };
  wrapper.vm.embeddedPacketSections = Object.fromEntries(Object.entries(contexts).map(([key, context]) => [key, {
    ...context, signatureData: 'synthetic-signature', acknowledged: true, snapshotHtml: context.html
  }]));
  wrapper.vm.currentFlowIndex = wrapper.vm.flowSteps.length - 1;
  post.mockImplementation(async url => ({ data: url.endsWith('/finalize') ? {
    submissionId: 100, downloadUrl: '/synthetic-packet.pdf', emailDelivery: { attempted: true, sent: false, status: 'queued' }
  } : { ok: true } }));
  get.mockResolvedValue({ data: { downloadUrl: '/synthetic-packet.pdf', emailDelivery: { attempted: true, sent: true, status: 'sent' } } });
  vi.useFakeTimers();
  await wrapper.vm.finalizePacket(); await flushPromises();
  expect(wrapper.vm.step, JSON.stringify({ error: wrapper.vm.error, stepError: wrapper.vm.stepError })).toBe(3);
  expect(wrapper.vm.emailDeliveryStatus).toMatchObject({ sent: false });
  await vi.advanceTimersByTimeAsync(1000); await flushPromises();
  expect(wrapper.vm.emailDeliveryStatus).toMatchObject({ sent: true, status: 'sent' });
  expect(post.mock.calls.filter(([url]) => url.endsWith('/finalize'))).toHaveLength(1);
});

it('cancels confirmation polling when the family leaves the completion page', async () => {
  await renderAtConsent();
  wrapper.vm.downloadUrl = '/synthetic-packet.pdf';
  wrapper.vm.emailDeliveryStatus = { attempted: true, sent: false, status: 'queued' };
  wrapper.vm.step = 3; await flushPromises();
  const reads = get.mock.calls.length;
  vi.useFakeTimers();
  const pending = wrapper.vm.pollForDownloadUrl(1);
  wrapper.unmount(); wrapper = null;
  await vi.advanceTimersByTimeAsync(1000); await pending;
  expect(get.mock.calls).toHaveLength(reads);
});

it.each([
  { attempted: true, sent: true, status: 'sent' },
  { attempted: true, sent: false, status: 'bounced' },
  { attempted: true, sent: false, reason: 'enrollment_automatic_email_off' }
])('does not poll or resend a terminal confirmation outcome: %j', async delivery => {
  await renderAtConsent();
  wrapper.vm.downloadUrl = '/synthetic-packet.pdf';
  wrapper.vm.emailDeliveryStatus = delivery;
  wrapper.vm.step = 3; await flushPromises();
  const reads = get.mock.calls.length;
  const writes = post.mock.calls.length;
  await wrapper.vm.pollForDownloadUrl(1);
  expect(get.mock.calls).toHaveLength(reads);
  expect(post.mock.calls).toHaveLength(writes);
});
