import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { createPinia } from 'pinia';
import PublicIntakeSigningView from '../PublicIntakeSigningView.vue';
import CombinedInsurance from '../../components/public-intake/PublicIntakeInsurancePaymentStep.vue';
import SchoolInsurance from '../../components/public-intake/PublicIntakeInsuranceStep.vue';

const { get, post } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('../../services/api', () => ({ default: { get, post, put: vi.fn(), defaults: { baseURL: '/api' } } }));
vi.mock('vue-router', () => ({
  useRoute: () => ({ params: { publicKey: 'insurance-continue' }, query: {}, path: '/intake/insurance-continue' }),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() })
}));
vi.mock('../../components/documents/PDFPreview.vue', () => ({ default: { template: '<div />' } }));

let wrapper;
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  window.scrollTo = vi.fn();
  Element.prototype.scrollIntoView = vi.fn();
  post.mockReset().mockResolvedValue({ data: {} });
});
afterEach(() => wrapper?.unmount());

async function render({ school = false, insuranceInfo = {}, children = [], attach = false } = {}) {
  const scope = school ? 'school' : 'agency';
  const data = {
    link: { id: 1, form_type: 'intake', scope_type: scope, organization_id: 2, agency_id: 1,
      inherits_office_master: school ? 0 : 1, master_channel: 'counseling', intake_fields: [],
      intake_steps: [
        { id: 'insurance', type: 'insurance_info', paymentRequired: false },
        { id: 'communications', type: 'communications' }
      ] },
    organization: { id: 2, name: 'Example Organization', organization_type: scope },
    agency: { id: 1, name: 'Example Agency' }, templates: []
  };
  get.mockReset().mockImplementation(async url => ({ data: url === '/public-intake/insurance-continue' ? data : {} }));
  wrapper = mount(PublicIntakeSigningView, { attachTo: attach ? document.body : undefined, global: {
    plugins: [createPinia()],
    directives: { 'address-autocomplete': {} },
    stubs: { DigitalFormShell: { template: '<main><slot /></main>' }, SignaturePad: true, SecureCardSetup: true }
  } });
  await flushPromises();
  wrapper.vm.intakeForSelf = !children.length;
  wrapper.vm.serviceSubject = children.length ? 'dependent' : 'self';
  if (children.length) { wrapper.vm.clients = children; wrapper.vm.intakeResponses.clients = children.map(() => ({})); }
  wrapper.vm.intakeResponses.submission.insuranceInfo = structuredClone(insuranceInfo);
  wrapper.vm.step = 2;
  wrapper.vm.currentFlowIndex = wrapper.vm.flowSteps.findIndex(step => step.type === 'insurance_info');
  await flushPromises();
}

const insurance = () => wrapper.vm.intakeResponses.submission.insuranceInfo;

it.each([
  { insurerName: 'Commercial', memberId: 'SYNTHETIC-POLICY' },
  { insurerName: 'Health First Colorado', isMedicaid: true }
])('explains a blocked school Continue beside the button and focuses the missing coverage confirmation: %j', async primary => {
  await render({ school: true, attach: true,
    children: [{ firstName: 'Synthetic', lastName: 'Student', dateOfBirth: '2015-01-01' }], insuranceInfo: { primary } });
  wrapper.vm.guardianFirstName = 'Synthetic'; wrapper.vm.guardianLastName = 'Guardian';
  wrapper.vm.lastSignatureData = 'data:image/png;base64,' + 'S'.repeat(100);
  await flushPromises();
  const button = () => wrapper.findAll('button').find(b => b.text() === 'Save & continue');
  expect(button().element.disabled).toBe(false);
  await button().trigger('click'); await flushPromises();
  expect(wrapper.vm.currentFlowStep.type).toBe('insurance_info');
  expect(wrapper.get('#insurance-continue-error').text()).toContain('confirm coverage for every listed client');
  expect(document.activeElement).toBe(wrapper.get('[data-pi-ins-anchor="coverage"]').element);
  const form = wrapper.findComponent(SchoolInsurance);
  await form.get('section.pi-ins-claim-details > label.checkbox-row input').setValue(true);
  await form.get('.pi-ins-auth-apply').trigger('click'); await flushPromises();
  await button().trigger('click'); await flushPromises();
  expect(wrapper.vm.stepError).toBe('');
  expect(wrapper.vm.currentFlowStep.type).toBe('communications');
});

it('shows pending school insurance work and returns to an actionable coverage check after the upload finishes', async () => {
  await render({ school: true,
    children: [{ firstName: 'Synthetic', lastName: 'Student', dateOfBirth: '2015-01-01' }],
    insuranceInfo: { primary: { insurerName: 'Commercial', memberId: 'SYNTHETIC-POLICY' }, clientCoverages: [{ clientIndex: 0, confirmed: true }] }
  });
  wrapper.vm.submissionId = 123;
  wrapper.vm.lastSignatureData = 'data:image/png;base64,' + 'S'.repeat(100);
  await flushPromises();
  let finishUpload;
  post.mockImplementation(url => url.endsWith('/insurance-card-photos')
    ? new Promise(resolve => { finishUpload = resolve; }) : Promise.resolve({ data: { ok: true } }));
  const form = wrapper.findComponent(SchoolInsurance);
  const input = form.find('input[type="file"]');
  Object.defineProperty(input.element, 'files', { configurable: true,
    value: [new File(['synthetic-card'], 'synthetic.pdf', { type: 'application/pdf' })] });
  await input.trigger('change'); await flushPromises();
  const button = wrapper.findAll('button').find(b => b.text() === 'Save & continue');
  await button.trigger('click'); await flushPromises();
  expect(button.attributes('aria-busy')).toBe('true');
  expect(button.element.disabled).toBe(true);
  expect(button.text()).toContain('Saving');
  finishUpload({ data: { urls: { primary_front_url: 'gs://synthetic/private-card.enc' } } });
  await flushPromises();
  expect(button.element.disabled).toBe(false);
  expect(wrapper.get('#insurance-continue-error').text()).toContain('confirm coverage');
  expect(insurance().authorizationAgreed).toBe(false);
  await form.get('section.pi-ins-claim-details > label.checkbox-row input').setValue(true);
  await form.get('.pi-ins-auth-apply').trigger('click'); await flushPromises();
  await button.trigger('click'); await flushPromises();
  expect(wrapper.vm.currentFlowStep.type).toBe('communications');
  expect(post.mock.calls.filter(([url]) => url.endsWith('/insurance-card-photos'))).toHaveLength(1);
});
async function clickChoice(component, text) {
  await component.findAll('button').find(button => button.text().startsWith(text)).trigger('click');
  await flushPromises();
}
async function confirmCoverageIfShown() {
  const policy = wrapper.findComponent(SchoolInsurance);
  if (policy.exists()) for (const field of policy.findAll('section.pi-ins-claim-details > label.checkbox-row input')) {
    if (!field.element.checked) await field.setValue(true);
  }
  const form=wrapper.findComponent(CombinedInsurance);
  if(!form.exists())return;
  const button=form.findAll('button').find(b=>b.text()==='Confirm primary and any secondary coverage');
  if(button){await button.trigger('click');await flushPromises();}
}
async function authorize() {
  await confirmCoverageIfShown();
  const form = wrapper.findComponent(CombinedInsurance);
  const noCard = form.findAll('button').find(button => button.text().includes('Not Paying Now'));
  if (noCard) await noCard.trigger('click');
  await form.get('.pi-ip-auth-check input').setValue(true);
  await form.get('.pi-ip-sign input').setValue('QA Adult');
}
async function continueInsurance() {
  await confirmCoverageIfShown();
  await wrapper.vm.handleCurrentFlowContinue();
  await flushPromises();
  expect(wrapper.vm.stepError).toBe('');
  expect(wrapper.vm.currentFlowStep.type).toBe('communications');
}

it('shows the missing authorization error in Spanish on the real office Continue path', async () => {
  await render({ insuranceInfo: { payerChoice: 'self_pay', isSelfPay: true } });
  wrapper.vm.inPageLocale = 'es';
  await flushPromises();
  await wrapper.vm.handleCurrentFlowContinue();
  await flushPromises();
  expect(wrapper.vm.stepError).toBe('Complete la autorización para continuar.');
  expect(wrapper.vm.currentFlowStep.type).toBe('insurance_info');
});

describe('office insurance Continue and Back', () => {
  it('uploads all four selected card files and retains their references through Continue', async () => {
    await render({ insuranceInfo: { payerChoice: 'insurance', primary: { insurerName: 'Commercial', memberId: 'QA-P1' }, secondary: { insurerName: 'Secondary', memberId: 'QA-S1' }, hasSecondary: true } });
    wrapper.vm.submissionId = 123;
    await authorize();
    const slots = ['primary_front', 'primary_back', 'secondary_front', 'secondary_back'];
    const urls = Object.fromEntries(slots.map(slot => [slot + '_url', `gs://test/intake-insurance/123/${slot}.enc`]));
    post.mockImplementation(async (url, form) => {
      const slot = url.endsWith('/insurance-card-photos') ? [...form.keys()][0] : null;
      return { data: slot ? { urls: { [slot + '_url']: urls[slot + '_url'] } } : {} };
    });
    const fields = wrapper.findComponent(SchoolInsurance).findAll('input[type="file"]');
    for (let i = 0; i < slots.length; i++) {
      Object.defineProperty(fields[i].element, 'files', { configurable: true, value: [new File(['synthetic'], slots[i] + '.png', { type: 'image/png' })] });
      await fields[i].trigger('change');
    }
    await flushPromises();
    await authorize();
    await continueInsurance();
    const uploads = post.mock.calls.filter(([url]) => url.endsWith('/insurance-card-photos'));
    expect(uploads).toHaveLength(4);
    expect(uploads.flatMap(([,form]) => [...form.keys()])).toEqual(slots);
    expect(insurance()).toMatchObject(urls);
    wrapper.vm.goBackPublicPage();
    await flushPromises();
    expect(wrapper.findComponent(SchoolInsurance).vm.getPhotoFiles().primary_front).toBeNull();
    expect(wrapper.findComponent(SchoolInsurance).text()).toContain('Insurance card uploads saved securely.');
    expect(insurance()).toMatchObject(urls);
  });
  it('requires a fresh agreement after changing between commercial coverage and Self-Pay', async () => {
    const primary = { insurerName: 'Commercial', memberId: 'QA-PRIMARY', groupNumber: 'QA-GROUP', subscriberName: 'QA Adult' };
    const secondary = { insurerName: 'Other Commercial', memberId: 'QA-SECONDARY' };
    await render({ insuranceInfo: { primary, secondary, hasSecondary: true, payerChoice: 'insurance', isSelfPay: false } });
    await authorize();
    await clickChoice(wrapper.findComponent(CombinedInsurance), 'Self-Pay');
    expect(insurance()).toMatchObject({isSelfPay:true,authorizationAgreed:false,authorizationSignature:'',primary:{insurerName:'Self-Pay'},secondary:null});
    expect(JSON.stringify(insurance())).not.toContain('QA-PRIMARY');
    await wrapper.vm.handleCurrentFlowContinue();await flushPromises();
    expect(wrapper.vm.currentFlowStep.type).toBe('insurance_info');
    await authorize();await continueInsurance();
    expect(insurance()).toMatchObject({isSelfPay:true,authorizationAgreed:true,authorizationSignature:'QA Adult'});
    wrapper.vm.goBackPublicPage();await flushPromises();
    const form=wrapper.findComponent(CombinedInsurance);
    expect(form.get('.pi-ip-sign input').element.value).toBe('QA Adult');
    await clickChoice(form,'Use Insurance');
    expect(insurance()).toMatchObject({isSelfPay:false,payerChoice:'insurance',primary:{insurerName:''},authorizationAgreed:false,authorizationSignature:''});
    expect(form.findComponent(SchoolInsurance).exists()).toBe(true);
    await wrapper.vm.handleCurrentFlowContinue();await flushPromises();
    expect(wrapper.vm.currentFlowStep.type).toBe('insurance_info');
  });

  it.each(['primary', 'secondary'])('keeps %s Medicaid coverage editable without offering Self-Pay or payment', async tier => {
    const primary = { insurerName: tier === 'primary' ? 'Medicaid' : 'Commercial', memberId: 'QA-PRIMARY', isMedicaid: tier === 'primary' };
    const secondary = { insurerName: tier === 'secondary' ? 'Medicaid' : 'Other Commercial', memberId: 'QA-SECONDARY', isMedicaid: tier === 'secondary' };
    await render({ insuranceInfo: { primary, secondary, hasSecondary: true, payerChoice: 'insurance', isSelfPay: false } });
    const form = wrapper.findComponent(CombinedInsurance);
    expect(form.text()).not.toContain('How would you like to pay?');
    expect(form.findAll('button').some(button => button.text().startsWith('Self-Pay'))).toBe(false);
    expect(form.findComponent(SchoolInsurance).exists()).toBe(true);
    await authorize();
    await continueInsurance();
    expect(insurance()).toMatchObject({ primary, secondary, payerChoice: 'insurance', authorizationSignature: 'QA Adult' });
    expect(wrapper.vm.shouldSkipPaymentCollectionStep()).toBe(true);
    wrapper.vm.goBackPublicPage();
    await flushPromises();
    expect(wrapper.findComponent(SchoolInsurance).exists()).toBe(true);
    expect(insurance()).toMatchObject({ primary, secondary, authorizationSignature: 'QA Adult' });
    await continueInsurance();
  });

  it('allows empty-policy Self-Pay and lets Back choose insurance without treating Self-Pay as a carrier', async () => {
    await render();
    await clickChoice(wrapper.findComponent(CombinedInsurance), 'Self-Pay');
    await authorize();
    await continueInsurance();
    expect(insurance()).toMatchObject({ isSelfPay: true, authorizationAgreed: true, authorizationSignature: 'QA Adult' });
    wrapper.vm.goBackPublicPage();
    await flushPromises();
    await clickChoice(wrapper.findComponent(CombinedInsurance), 'Use Insurance');
    expect(insurance().isSelfPay).toBe(false);
    expect(wrapper.findComponent(CombinedInsurance).findComponent(SchoolInsurance).exists()).toBe(true);
    await wrapper.vm.handleCurrentFlowContinue();
    await flushPromises();
    expect(wrapper.vm.currentFlowStep.type).toBe('insurance_info');
    await confirmCoverageIfShown();
    expect(wrapper.findComponent(CombinedInsurance).text()).toContain('Enter the insurer for your primary and any secondary coverage before confirming.');
    expect(wrapper.vm.currentFlowStep.type).toBe('insurance_info');
  });
});

it('keeps the standalone school Self-Pay path free of a hidden authorization requirement', async () => {
  await render({ school: true });
  expect(wrapper.findComponent(CombinedInsurance).exists()).toBe(false);
  await clickChoice(wrapper.findComponent(SchoolInsurance), 'I am self-pay');
  await continueInsurance();
  expect(insurance()).toMatchObject({ isSelfPay: true, primary: { insurerName: 'Self-Pay', memberId: '' },
    authorizationSourceMethod: 'self_pay', authorizationSignature: '', authorizationSignatureData: '' });
  expect(insurance().authorizationAgreed).toBeUndefined();
});

it('keeps enrollment on the insurance step when a selected card fails to upload', async () => {
  await render({ insuranceInfo: { payerChoice: 'insurance', primary: { insurerName: 'Commercial', memberId: 'QA-P1' } } });
  wrapper.vm.submissionId = 123; await authorize();
  post.mockImplementation(async url => { if (url.endsWith('/insurance-card-photos')) throw new Error('Storage unavailable'); return { data: {} }; });
  const field = wrapper.findComponent(SchoolInsurance).find('input[type="file"]');
  Object.defineProperty(field.element, 'files', { configurable: true, value: [new File(['synthetic'], 'card.png', { type: 'image/png' })] });
  await field.trigger('change'); await flushPromises();
  await wrapper.vm.handleCurrentFlowContinue(); await flushPromises();
  expect(wrapper.vm.currentFlowStep.type).toBe('insurance_info');
  expect(wrapper.vm.stepError).toContain('not saved');
});

it('saves both siblings’ TRICARE details when the parent defers a failed optional card upload', async () => {
  await render({
    school: true,
    children: [{ firstName: 'One', lastName: 'QA' }, { firstName: 'Two', lastName: 'QA' }],
    insuranceInfo: { primary: { insurerName: 'TRICARE', memberId: 'QA-MEMBER' } }
  });
  wrapper.vm.sessionToken = 'synthetic-session';
  wrapper.vm.submissionId = 123;
  await flushPromises();
  const school = wrapper.findComponent(SchoolInsurance);
  post.mockImplementation(async url => {
    if (url.endsWith('/insurance-card-photos')) throw new Error('Storage unavailable');
    return { data: { ok: true, submissionId: 123 } };
  });
  const photo = school.get('input[type="file"]');
  Object.defineProperty(photo.element, 'files', {
    configurable: true, value: [new File([new Uint8Array(4 * 1024 * 1024)], 'card.png', { type: 'image/png' })]
  });
  await photo.trigger('change');
  await vi.waitFor(() => expect(school.find('img.pi-ins-photo-img').exists()).toBe(true));
  await wrapper.vm.saveServerProgress({ required: true });
  const progressRequest = post.mock.calls.filter(([url]) => url.endsWith('/progress')).at(-1)[1];
  expect(JSON.stringify(progressRequest).length).toBeLessThan(20 * 1024);
  expect(progressRequest.intakeData.clients).toHaveLength(2);
  expect(progressRequest.intakeData.responses.submission.insuranceInfo.primary).toMatchObject({ insurerName: 'TRICARE', memberId: 'QA-MEMBER' });
  expect(school.text()).toContain('Storage unavailable');

  await school.get('.pi-ins-no-card input').setValue(true);
  expect(school.text()).not.toContain('Storage unavailable');
  await confirmCoverageIfShown();
  wrapper.vm.lastSignatureData = 'data:image/png;base64,' + 'S'.repeat(100);
  await flushPromises();
  await school.get('.pi-ins-auth-apply').trigger('click');
  await continueInsurance();
  expect(insurance()).toMatchObject({ noPrimaryCardAvailable: true, authorizationAgreed: true });
});

it('completes school insurance after an email edit clears AOB and the signer explicitly applies a fresh signature', async () => {
  await render({school:true,insuranceInfo:{primary:{insurerName:'Medicaid',memberId:'QA-ONE',isMedicaid:true},clientCoverages:[{clientIndex:0,confirmed:true}]}});
  wrapper.vm.guardianEmail='testing+old@itsco.health';await flushPromises();
  wrapper.vm.lastSignatureData='data:image/png;base64,'+'A'.repeat(100);await flushPromises();
  const school=()=>wrapper.findComponent(SchoolInsurance);
  await school().find('.pi-ins-auth-apply').trigger('click');await flushPromises();
  expect(insurance().authorizationAgreed).toBe(true);
  wrapper.vm.guardianEmail='testing+reviewed@itsco.health';await flushPromises();
  expect(insurance()).toMatchObject({authorizationAgreed:false,authorizationSignature:'',authorizationSignatureData:''});
  wrapper.vm.lastSignatureData='data:image/png;base64,'+'B'.repeat(100);await flushPromises();
  await school().find('.pi-ins-auth-apply').trigger('click');await flushPromises();
  expect(insurance().authorizationAgreed).toBe(true);
  await continueInsurance();
  expect(insurance()).toMatchObject({authorizationAgreed:true,authorizationSignatureData:wrapper.vm.lastSignatureData});
});

it('does not re-upload or OCR abandoned commercial card files while continuing school Self-Pay', async () => {
  await render({school:true,insuranceInfo:{isSelfPay:true,payerChoice:'self_pay',primary:{insurerName:'Commercial',memberId:'STALE'},primary_front_url:'/old-commercial',photos:{primary_front_preview:'data:image/png;base64,'+'A'.repeat(100)}}});
  wrapper.vm.submissionId=123;
  await continueInsurance();
  expect(post.mock.calls.some(([url])=>url.endsWith('/insurance-card-photos'))).toBe(false);
  expect(insurance().primary.insurerName).toBe('Self-Pay');
  expect(insurance().primary_front_url).toBeNull();expect(JSON.stringify(insurance())).not.toContain('STALE');
});

it('retains each newly typed school Medicaid ID on the first Continue/Back and saved-progress restore',async()=>{
 await render({school:true,children:[{firstName:'One',lastName:'QA',dateOfBirth:'2015-01-01'},{firstName:'Two',lastName:'QA',dateOfBirth:'2017-02-02'}],insuranceInfo:{primary:{insurerName:'Medicaid',isMedicaid:true}}});
 const fields=wrapper.findComponent(SchoolInsurance).findAll('.pi-ins-multi-client input');
 expect(fields).toHaveLength(2);
 await fields[0].setValue('QA-ONE');await fields[1].setValue('QA-TWO');
 await confirmCoverageIfShown();
 wrapper.vm.lastSignatureData='data:image/png;base64,'+'S'.repeat(100);await flushPromises();
 await wrapper.findComponent(SchoolInsurance).get('.pi-ins-auth-apply').trigger('click');
 await continueInsurance();
 expect(insurance().medicaidByClient.map(row=>row.memberId)).toEqual(['QA-ONE','QA-TWO']);
 wrapper.vm.goBackPublicPage();await flushPromises();
 expect(wrapper.findComponent(SchoolInsurance).findAll('.pi-ins-multi-client input').map(field=>field.element.value)).toEqual(['QA-ONE','QA-TWO']);
 const snapshot=wrapper.vm.buildDraftSnapshot();
 wrapper.vm.applyDraftSnapshot(snapshot);await flushPromises();
 expect(wrapper.findComponent(SchoolInsurance).findAll('.pi-ins-multi-client input').map(field=>field.element.value)).toEqual(['QA-ONE','QA-TWO']);
});

it('does not upload an already-saved identity image again through insurance-card photos', async () => {
  await render({ insuranceInfo: { payerChoice: 'insurance', primary: { insurerName: 'Commercial', memberId: 'QA-P1' } } });
  wrapper.vm.submissionId = 123;
  await flushPromises();
  post.mockImplementation(async url => ({ data: url.endsWith('/identity-verify') ? { verified: true, imageUrl: 'gs://test/intake-identity/123/id.enc' } : {} }));
  const field = wrapper.findComponent(SchoolInsurance).findAll('input[type="file"]').at(-1);
  Object.defineProperty(field.element, 'files', { configurable: true, value: [new File(['synthetic-id'], 'id.png', { type: 'image/png' })] });
  await field.trigger('change');
  await vi.waitFor(() => expect(post.mock.calls.some(([url]) => url.endsWith('/identity-verify'))).toBe(true));
  await flushPromises();
  await authorize();
  await continueInsurance();
  expect(post.mock.calls.filter(([url]) => url.endsWith('/insurance-card-photos'))).toHaveLength(0);
  expect(insurance().identity).toMatchObject({ verified: true, imageUrl: 'gs://test/intake-identity/123/id.enc' });
});

it('retains a pending ID as an encrypted private reference without marking it verified', async () => {
  await render({ insuranceInfo: { payerChoice: 'insurance', primary: { insurerName: 'Commercial', memberId: 'QA-P1' } } });
  wrapper.vm.submissionId = 123;
  await flushPromises();
  post.mockImplementation(async url => {
    if (url.endsWith('/identity-verify')) throw new Error('Synthetic verification transport unavailable');
    return { data: url.endsWith('/insurance-card-photos') ? { urls: { identity_id_url: 'gs://test/intake-identity/123/pending.enc' } } : {} };
  });
  const field = wrapper.findComponent(SchoolInsurance).findAll('input[type="file"]').at(-1);
  Object.defineProperty(field.element, 'files', { configurable: true, value: [new File(['synthetic-id'], 'pending.png', { type: 'image/png' })] });
  await field.trigger('change');
  await vi.waitFor(() => expect(post.mock.calls.some(([url]) => url.endsWith('/identity-verify'))).toBe(true));
  await flushPromises();
  await authorize();
  await continueInsurance();
  const uploads = post.mock.calls.filter(([url]) => url.endsWith('/insurance-card-photos'));
  expect(uploads).toHaveLength(1);
  expect([...uploads[0][1].keys()]).toEqual(['identity_id']);
  expect(insurance().identity).toMatchObject({ verified: null, imageUrl: 'gs://test/intake-identity/123/pending.enc' });
});
