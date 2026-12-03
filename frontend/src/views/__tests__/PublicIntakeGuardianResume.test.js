import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { createPinia } from 'pinia';
import PublicIntakeSigningView from '../PublicIntakeSigningView.vue';
const { get, post, route } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), route: { params: { publicKey: 'resume-test' }, query: { session: 'saved-session-for-second-parent' }, path: '/intake/resume-test' } }));
vi.mock('../../services/api', () => ({ default: { get, post, put: vi.fn(), defaults: { baseURL: '/api' } } }));
vi.mock('vue-router', () => ({ useRoute: () => route, useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }));
vi.mock('../../components/documents/PDFPreview.vue', () => ({ default: { template: '<div />' } }));
let wrapper, progress;
const capture = { signatureData: 'data:image/png;base64,c2F2ZWQ=', signerName: 'Second Guardian' };
beforeEach(() => {
 localStorage.clear(); window.scrollTo = vi.fn(); Element.prototype.scrollIntoView = vi.fn();
 route.query = { session: 'saved-session-for-second-parent' };
 progress = { submissionId: 121, coGuardianInvite: { dependents: [{ id: 201, firstName: 'Child', lastName: 'Example', dateOfBirth: '2015-01-01', insuranceOnFile: true }], paymentCollectionAvailable: false }, intakeData: { progressSnapshot: {
  version: 1, sessionToken: route.query.session, submissionId: 121, step: 2, currentFlowIndex: 0,
  guardian: { firstName: 'Second', lastName: 'Guardian', email: 'second@example.test' },
  clients: [{ firstName: 'Child', lastName: 'Example', dateOfBirth: '2015-01-01' }],
  intakeResponses: { guardian: {}, submission: {}, clients: [{ ownAnswer: 'second parent answer' }] },
  embeddedSmartDisclosure: capture, embeddedPacketSections: { policy_services: capture, hipaa_notice: capture, informed_group_consent: capture }
 } } };
 get.mockReset().mockImplementation(async url => ({ data: url.endsWith('/progress') ? progress : url === '/public-intake/resume-test' ? {
  link: { id: 1, form_type: 'intake', scope_type: 'agency', organization_id: 2, agency_id: 2, intake_steps: [{ id: 'disclosure', type: 'smart_disclosure', label: 'Disclosure' }], intake_fields: [] },
  organization: { id: 2, name: 'Example Agency', organization_type: 'agency' }, agency: { id: 2, name: 'Example Agency' }, templates: []
 } : url.includes('/co-guardian/') ? { invite: { dependents: [{ firstName: 'Child' }], contact: { email: 'second@example.test' } } } : {} }));
 post.mockReset().mockResolvedValue({ data: {} });
});
afterEach(() => { wrapper?.unmount(); vi.useRealTimers(); });
async function render() { wrapper = mount(PublicIntakeSigningView, { global: { plugins: [createPinia()], stubs: { SmartDisclosureSigningFlow: true, SmartSchoolRoiSigningFlow: true } } }); await flushPromises(); }
it.each(['en', 'es'])('requires new signatures for every sibling after an email correction (%s)', async locale => {
 delete progress.coGuardianInvite;
 const snapshot = progress.intakeData.progressSnapshot;
 snapshot.embeddedSmartSchoolRoi = {...capture,staffDecisions:[{schoolStaffUserId:99,decision:'none',allowed:false,packetAllowed:false}]};
 snapshot.intakeResponses.submission = {
  guardianWaiverIntake: { clients: [0, 1].map(() => ({ sections: { emergency_contacts: { payload: { phone: '3035550100' }, signatureData: capture.signatureData, signatureMeta: { signedAt: '2026-11-09' } } } })) },
  insuranceInfo: { primary: { memberId: 'KEEP' }, authorizationAgreed: true, authorizationSignature: 'Parent', authorizationSignatureData: capture.signatureData },
  communicationDraft: { smsPreference: 'no', signatureAccepted: true },
  communicationPreferences: { emailPreference: 'no', signatureAccepted: true }
 };
 await render();
 wrapper.vm.intakeLocale = locale;
 wrapper.vm.lastSignatureData = capture.signatureData;
 wrapper.vm.guardianEmail = ''; // clear-and-retype must not preserve the old signer
 wrapper.vm.guardianEmail = 'testing+corrected@itsco.health';
 await flushPromises();
 expect(wrapper.vm.embeddedSmartSchoolRoi).toMatchObject({signatureData:null,needsResign:true,signer:{email:'testing+corrected@itsco.health'},staffDecisions:[{schoolStaffUserId:99,decision:'none',allowed:false,packetAllowed:false}]});
 expect(wrapper.vm.embeddedSmartDisclosure).toBeNull();
 expect(wrapper.vm.embeddedPacketSections).toEqual({});
 expect(wrapper.vm.lastSignatureData).toBe('');
 const saved = wrapper.vm.buildServerProgressIntakeData().responses.submission;
 for (const child of saved.guardianWaiverIntake.clients) expect(child.sections.emergency_contacts).toMatchObject({ payload: { phone: '3035550100' }, signatureData: '', signatureMeta: null });
 expect(saved.insuranceInfo).toMatchObject({ primary: { memberId: 'KEEP' }, authorizationAgreed: false, authorizationSignature: '', authorizationSignatureData: '' });
 expect(saved.communicationDraft.signatureAccepted).toBe(false);
 expect(saved.communicationPreferences.signatureAccepted).toBe(false);
 expect(wrapper.vm.docStatus).toEqual({});
});
it.each([false, true])('restores answers and all signed agreements with invitation parameter present=%s', async withInvite => {
 if (withInvite) route.query.coGuardian = 'original-invitation';
 await render();
 expect(get).toHaveBeenCalledWith('/public-intake/resume-test/progress', expect.objectContaining({ params: { sessionToken: route.query.session, coGuardianToken: withInvite ? 'original-invitation' : undefined } }));
 expect(wrapper.vm.isCoGuardianInvitee).toBe(true);
 expect(wrapper.vm.submissionId).toBe(121);
 expect(wrapper.vm.guardianEmail).toBe('second@example.test');
 expect(wrapper.vm.intakeResponses.clients[0].ownAnswer).toBe('second parent answer');
 expect(wrapper.vm.embeddedSmartDisclosure).toEqual(capture);
 expect(wrapper.vm.embeddedPacketSections).toEqual(progress.intakeData.progressSnapshot.embeddedPacketSections);
 expect(wrapper.vm.coGuardianPaymentCollectionAvailable).toBe(false);
 expect(post.mock.calls.some(([url]) => url.endsWith('/session') || url.endsWith('/finalize'))).toBe(false);
});
it('does not overwrite saved progress when restoring the return link fails', async () => {
 const original = get.getMockImplementation();
 get.mockImplementation(async (...args) => { if (args[0].endsWith('/progress')) throw { response: { data: { error: { message: 'Invitation no longer active' } } } }; return original(...args); });
 await render();
 expect(wrapper.vm.stepError).toBe('Invitation no longer active');
 await wrapper.vm.saveServerProgress();
 expect(post.mock.calls.some(([url]) => url.endsWith('/progress'))).toBe(false);
});
it('does not autosave initial empty state while the saved enrollment is still loading', async () => {
 const original = get.getMockImplementation(); let finish;
 get.mockImplementation(async (...args) => args[0].endsWith('/progress') ? new Promise(resolve => { finish = resolve; }) : original(...args));
 await render();
 await wrapper.vm.saveServerProgress();
 expect(post.mock.calls.some(([url]) => url.endsWith('/progress'))).toBe(false);
 finish({ data: progress }); await flushPromises();
 expect(wrapper.vm.embeddedSmartDisclosure).toEqual(capture);
});
it('warns about leaving while edited answers are still waiting for a save', async () => {
 await render();
 wrapper.vm.intakeResponses.clients[0].ownAnswer = 'Updated answer';
 await flushPromises();
 const leaving = new Event('beforeunload', { cancelable: true });
 window.dispatchEvent(leaving);
 expect(leaving.defaultPrevented).toBe(true);
 await flushPromises();
 expect(post.mock.calls.filter(([url]) => url.endsWith('/progress')).at(-1)[1].intakeData.responses.clients[0].ownAnswer).toBe('Updated answer');
 const afterSave = new Event('beforeunload', { cancelable: true });
 window.dispatchEvent(afterSave);
 expect(afterSave.defaultPrevented).toBe(false);
});
it('preserves an existing signed roster including an old empty child placeholder', async () => {
 const snapshot = progress.intakeData.progressSnapshot;
 snapshot.clients.push({ firstName: '', lastName: '', dateOfBirth: '' });
 snapshot.intakeResponses.clients.push({});
 const roster = [{ fullName: 'Child Example', dateOfBirth: '2015-01-01' }, { fullName: '', dateOfBirth: '' }];
 snapshot.embeddedSmartDisclosure = { ...capture, sharedSigningChildren: roster };
 snapshot.embeddedPacketSections = Object.fromEntries(Object.keys(snapshot.embeddedPacketSections).map(key => [key, { ...capture, sharedSigningChildren: roster }]));
 await render();
 expect(wrapper.vm.embeddedSmartDisclosure).toEqual(snapshot.embeddedSmartDisclosure);
 expect(wrapper.vm.embeddedPacketSections).toEqual(snapshot.embeddedPacketSections);
});

it('keeps all invited siblings and blocks second-parent roster mutations', async () => {
 progress.coGuardianInvite.dependents.push({ id: 202, firstName: 'Sibling', lastName: 'Example', dateOfBirth: '2017-02-02' });
 const snapshot = progress.intakeData.progressSnapshot;
 snapshot.clients.push({ firstName: 'Sibling', lastName: 'Example', dateOfBirth: '2017-02-02' });
 snapshot.intakeResponses.clients.push({ ownAnswer: 'sibling observations' });
 await render();
 expect(wrapper.vm.clients).toHaveLength(2);
 expect(wrapper.vm.intakeResponses.clients[1].ownAnswer).toBe('sibling observations');
 wrapper.vm.onClickAddClient(); wrapper.vm.addAnotherChildFromReview(); wrapper.vm.removeClient(0);
 wrapper.vm.onSelectMultiClientPlan('one'); wrapper.vm.chooseServiceSubject('self');
 expect(wrapper.vm.clients.map(c => c.clientId)).toEqual([201, 202]);
 expect(wrapper.vm.intakeForSelf).toBe(false);
 expect(wrapper.find('.child-review-add').exists()).toBe(false);
});
it('keeps the original parent able to add another child', async () => {
 delete progress.coGuardianInvite;
 await render();
 expect(wrapper.vm.isCoGuardianInvitee).toBe(false);
 wrapper.vm.onClickAddClient(); wrapper.vm.acceptMultiClientConsent();
 expect(wrapper.vm.clients).toHaveLength(2);
});
it('restores the signing step by ID after dropping an old extra child placeholder', async () => {
 const snapshot = progress.intakeData.progressSnapshot;
 snapshot.clients.push({ firstName: '', lastName: '', dateOfBirth: '' });
 snapshot.intakeResponses.clients.push({ ownAnswer: 'preserved accidental extra' });
 snapshot.currentFlowIndex = 26;
 snapshot.currentFlowStepId = 'disclosure';
 await render();
 expect(wrapper.vm.clients).toHaveLength(1);
 expect(wrapper.vm.excludedCoGuardianChildren[0].answers.ownAnswer).toBe('preserved accidental extra');
 expect(wrapper.vm.currentFlowStep?.id).toBe('disclosure');
});

it('reopens the completion page after a reload and shows each child packet once stored', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout'] });
 delete progress.coGuardianInvite;
 progress = { alreadyCompleted: true, submissionId: 1406, status: 'submitted', intakeData: null };
 const original = get.getMockImplementation();
 get.mockImplementation(async (url, ...rest) => url === '/public-intake/resume-test' ? { data: {
  link: { id: 1, form_type: 'intake', scope_type: 'school', organization_id: 61, intake_steps: [{ id: 'q', type: 'questions', label: 'Questions' }], intake_fields: [] },
  organization: { id: 61, name: 'Columbia Elementary School', organization_type: 'school' }, agency: { id: 2, name: 'ITSCO' }, templates: []
 } } : url.includes('/status/1406') ? { data: {
  status: 'submitted', downloadUrl: null, emailDelivery: { attempted: true, sent: true, essentialConfirmation: true },
  intakeData: { guardian: { firstName: 'Demo' }, clients: [{ firstName: 'Ann', lastName: 'Example' }, { firstName: 'Ben', lastName: 'Example' }] },
  clientBundles: [{ clientId: 1, clientName: 'Ann Example', downloadUrl: 'https://storage.example/a.pdf' }, { clientId: 2, clientName: 'Ben Example', downloadUrl: 'https://storage.example/b.pdf' }]
 } } : original(url, ...rest));
 await render();
 expect(wrapper.vm.step).toBe(3);
 await vi.advanceTimersByTimeAsync(1100); await flushPromises();
 expect(get).toHaveBeenCalledWith('/public-intake/resume-test/status/1406', expect.anything());
 expect(wrapper.vm.expectedChildCount).toBe(2);
 expect(wrapper.text()).toContain("View Ann Example's enrollment packet");
 expect(wrapper.text()).toContain("View Ben Example's enrollment packet");
 expect(wrapper.text()).not.toContain('0 of 2 PDF packets ready');
 expect(post.mock.calls.some(([url]) => url.endsWith('/session') || url.endsWith('/finalize'))).toBe(false);
});

it.each([false,true])('opens a portal-started enrollment for self=%s with own account details and no old child answers', async forSelf => {
 progress = { submissionId: 150, intakeData: { portalEnrollment: { userId: 8, email: 'parent@example.test' }, intakeForSelf: forSelf,
  guardian: { firstName: 'Parent', lastName: 'Example', email: 'parent@example.test', relationship: forSelf ? 'Self' : 'Parent' },
  clients: [], progressStep: 1, responses: { guardian: {}, submission: { service_subject: forSelf ? 'self' : 'dependent' }, clients: [] } } };
 await render();
 expect(wrapper.vm.intakeForSelf).toBe(forSelf);expect(wrapper.vm.guardianEmail).toBe('parent@example.test');
 expect(wrapper.vm.portalEnrollmentEmail).toBe('parent@example.test');expect(wrapper.vm.isCoGuardianInvitee).toBe(false);
 expect(wrapper.vm.intakeResponses.clients.every(answer => !answer.ownAnswer)).toBe(true);
 const emailInput = wrapper.find('input#guardianEmail');
 if (emailInput.exists()) expect(emailInput.attributes()).toHaveProperty('readonly');
 expect(wrapper.vm.embeddedSmartDisclosure).not.toEqual(capture);
});

it('shows signing access and the exact return link before starting a blocked school ROI',async()=>{
 route.query={};get.mockImplementation(async url=>({data:url==='/public-intake/resume-test'?{
  link:{id:1,form_type:'smart_school_roi',scope_type:'school',organization_id:2,intake_steps:[]},templates:[],
  organization:{id:2,name:'Example School',organization_type:'school'},agency:{id:3,name:'Care agency'},
  issuedLink:{status:'issued',signing_access:{allowed:false,message:'Sign in before starting your release.',loginUrl:'https://auricwell.com/itsco/login?redirect=%2Fintake%2Fresume-test'}}
 }: {}}));
 await render();expect(wrapper.text()).toContain('Sign in before starting your release.');expect(wrapper.find('a[href*="redirect=%2Fintake%2Fresume-test"]').exists()).toBe(true);
 expect(post.mock.calls.some(([url])=>url.endsWith('/session')||url.endsWith('/finalize'))).toBe(false);
});
