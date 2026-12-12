import { reactive } from 'vue';
import { mount, shallowMount, flushPromises } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import BillingWorkspaceView from '../BillingWorkspaceView.vue';
import api from '../../../services/api';
import { billingTotals } from '../../../utils/billingWorkspace';
import { canAccessBillingWorkspace } from '../../../config/medicalBillingAccess';

vi.mock('../../../services/api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock('../../../store/agency', () => ({ useAgencyStore: () => ({ currentAgency: { id: 1, name: 'Management Agency' } }) }));
vi.mock('../../../store/auth', () => ({ useAuthStore: () => ({ user: { id: 5, role: 'support', first_name: 'Test', last_name: 'Biller' } }) }));
const mockRoute = vi.hoisted(() => ({query:{},meta:{}}));
const router=vi.hoisted(()=>({replace:vi.fn(),push:vi.fn()}));
vi.mock('vue-router', () => ({ useRoute: () => mockRoute, useRouter: () => router }));
vi.mock('../../../components/billing/BillingFeeSchedule.vue',()=>({default:{name:'BillingFeeSchedule',props:['agencyId','agencyName','serviceCodesPath','initialMode','initialScope','initialProviderId','initialPayerId','initialCategoryKey'],emits:['context-change'],template:'<section data-testid="fee-schedules">Fee schedules for {{ agencyName }}</section>'}}));
vi.mock('../../../components/admin/ClaimMdWorkspace.vue', () => ({ default: { props: ['agencyId'], template: '<div data-testid="claim-tools">Claim tools for {{ agencyId }}</div>', methods: { showHistory: vi.fn(), editClaim: vi.fn(), reviewClaim: vi.fn() } } }));
vi.mock('../../../components/admin/MedicalBillingReportsPanel.vue', () => ({ default: { template: '<div>Company reports</div>' } }));
vi.mock('../MedicalBillingView.vue', () => ({ default: { template: '<div>Company settings</div>' } }));
vi.mock('../../../components/billing/RemittanceWorkspace.vue', () => ({default:{props:['agencyId','agencyName'],template:'<div data-testid="remittances">Payments for {{ agencyName }}</div>'}}));
vi.mock('../../../components/admin/SecondaryClaimPanel.vue',()=>({default:{name:'SecondaryClaimPanel',props:['agencyId','claimId'],template:'<section data-testid="secondary-review">Secondary insurance</section>'}}));
vi.mock('../../../components/admin/CallBillingQueue.vue', () => ({ default: { template: '<div />' } }));
vi.mock('../../../components/admin/PlannedBillingServices.vue', () => ({ default: { template: '<div />' } }));
vi.mock('../../../components/billing/ClientPendingTasks.vue',()=>({default:{template:'<div />'}}));
vi.mock('../../../components/billing/PayerEftPanel.vue', () => ({ default: { template: '<div />' } }));
vi.mock('../../../components/billing/BankFeedPanel.vue', () => ({ default: { template: '<div />' } }));
vi.mock('../../../components/billing/InsuranceVerificationQueue.vue',()=>({default:{props:['agencyId','clientId'],template:'<div data-testid="insurance-verification">Coverage tasks for {{ agencyId }} client {{ clientId }}</div>'}}));
vi.mock('../../../components/billing/InsuranceCardTasks.vue',()=>({default:{props:['agencyId'],template:'<div data-testid="insurance-followup">Insurance follow-up for {{ agencyId }}</div>'}}));
const data = () => ({ organizations: [{ id: 1, name: 'Company One', colors: { primary: '#23564f' }, counts: { ready: 4, submitted: 2 }, connection: { configured: true, mode: 'disabled' }, enrollments: [] }, { id: 3, name: 'Company Three', counts: { rejected: 2 }, connection: { configured: false }, enrollments: [] }], claims: [{ id: 8, agency_id: 1, client_id: 12, clinical_note_id: 10, claim_lifecycle: 'submitted', amount_cents: 10000 }], total: 1, capabilities: { claims: true, enrollments: true, paymentPosting: false }, updatedAt: '2026-09-24T12:00:00Z' });
const button = (w, text) => w.findAll('button').find(b => b.text() === text);
beforeEach(() => { mockRoute.query={}; mockRoute.meta={}; vi.clearAllMocks(); localStorage.clear(); api.get.mockResolvedValue({ data: data() }); });
describe('billing workspace', () => {
  it('explains retained test exclusions and includes those records only after an explicit choice', async () => {
    mockRoute.query={agencyId:'1',billingSection:'claims'};
    const hidden=data();hidden.hiddenTestRecords=8;hidden.claims=[];hidden.total=0;
    api.get.mockResolvedValue({data:hidden});const w=mount(BillingWorkspaceView);await flushPromises();
    const calls=()=>api.get.mock.calls.filter(([path])=>path==='/medical-billing/workspace');
    expect(calls().at(-1)[1].params.includeDemo).toBeUndefined();
    expect(w.get('[data-testid="billing-hidden-test-records"]').text()).toContain('8 retained test work items');
    const shown=data();shown.hiddenTestRecords=0;shown.claims=[{agency_id:1,client_id:2304,key:'note:132',clinical_note_id:132,is_demo_client:true,stage:'ready_to_submit'}];
    api.get.mockResolvedValue({data:shown});await w.get('[data-testid="billing-include-demo"]').setValue(true);await flushPromises();
    expect(calls().at(-1)[1].params).toMatchObject({agencyId:'1',includeDemo:true});
    expect(w.text()).toContain('Note #132');expect(w.text()).toContain('Test record');
    expect(w.find('[data-testid="billing-hidden-test-records"]').exists()).toBe(false);
    expect(api.post).not.toHaveBeenCalled();
    await w.get('[data-testid="organization-scope"]').setValue('3');await flushPromises();
    expect(w.get('[data-testid="billing-include-demo"]').element.checked).toBe(false);
    expect(calls().at(-1)[1].params.agencyId).toBe('3');expect(calls().at(-1)[1].params.includeDemo).toBeUndefined();w.unmount();
  });
  it('shows the actual authorized agency id and server slug even when a QA organization shares its business name', async () => {
    mockRoute.query = { billingScope: '450', billingSection: 'claims' };
    const payload = data();
    payload.organizations = [{ ...payload.organizations[0], id: 450, name: 'ITSCOLLC', slug: 'auricwell-qa-demo' }];
    payload.claims = [];
    api.get.mockResolvedValue({ data: payload });
    const w = mount(BillingWorkspaceView); await flushPromises();
    expect(w.get('[data-testid="billing-scope-identity"]').text()).toBe('Organization #450 · auricwell-qa-demo');
    expect(w.get('.scope-context').text()).toContain('Billing for ITSCOLLC');
    expect(api.get.mock.calls.find(([path]) => path === '/medical-billing/workspace')[1].params.agencyId).toBe('450');
    w.unmount();
  });
  it.each(['needs_help','needs_review','submitted_or_processing','awaiting_signatures'])('opens the dashboard link in the matching scoped %s queue',async billingStatus=>{
    mockRoute.query={billingSection:'claims',agencyId:'1',billingStatus};
    const w=mount(BillingWorkspaceView);await flushPromises();
    const request=api.get.mock.calls.find(([path])=>path==='/medical-billing/workspace');
    expect(request[1].params).toMatchObject({agencyId:'1',status:billingStatus});expect(w.find('h1').text()).toBe('Claims');w.unmount();
  });
  it('mounts the canonical fee schedule from a provider deep link with the correct practice and payer',async()=>{
    mockRoute.query={billingSection:'fee-schedules',billingScope:'3',feeMode:'self_pay',feeScope:'provider',feeProviderId:'22',feePayerId:'SAVED',feeCategory:'licensed'};
    const payload=data();payload.organizations[1].slug='practice-three';api.get.mockResolvedValue({data:payload});
    const w=mount(BillingWorkspaceView);await flushPromises();const fees=w.findComponent({name:'BillingFeeSchedule'});
    expect(fees.props()).toMatchObject({agencyId:3,agencyName:'Company Three',initialMode:'self_pay',initialScope:'provider',initialProviderId:22,initialPayerId:'SAVED',initialCategoryKey:'licensed',serviceCodesPath:'/practice-three/admin/settings?agencyId=3&category=general&item=service-codes'});
    expect(api.get.mock.calls.filter(([path])=>path==='/medical-billing/workspace')[0][1].params.agencyId).toBe('3');
    fees.vm.$emit('context-change',{mode:'insurance',scope:'payer',payerId:'COCHA',providerUserId:0,categoryKey:''});await flushPromises();
    expect(router.replace).toHaveBeenLastCalledWith({query:expect.objectContaining({billingSection:'fee-schedules',billingScope:'3',feeMode:'insurance',feeScope:'payer',feePayerId:'COCHA',feeProviderId:undefined,feeCategory:undefined})});w.unmount();
  });
  it('requires a practice before mounting rates and resets the mounted fee schedule when practice changes',async()=>{
    mockRoute.query={billingSection:'fee-schedules'};const w=mount(BillingWorkspaceView);await flushPromises();expect(w.findComponent({name:'BillingFeeSchedule'}).exists()).toBe(false);expect(w.text()).toContain('Select a practice');
    await w.find('[data-testid="organization-scope"]').setValue('1');await flushPromises();const original=w.findComponent({name:'BillingFeeSchedule'});expect(original.props('agencyId')).toBe(1);
    await w.find('[data-testid="organization-scope"]').setValue('3');await flushPromises();const changed=w.findComponent({name:'BillingFeeSchedule'});expect(changed.props('agencyId')).toBe(3);expect(changed.vm).not.toBe(original.vm);w.unmount();
  });
  it('starts with all authorized companies and distinguishes accepted claims from payment', async () => {
    const w = mount(BillingWorkspaceView); await flushPromises();
    expect(api.get.mock.calls[0][1].params.agencyId).toBeUndefined();
    expect(w.text()).toContain('Cross-company work queue'); expect(w.text()).toContain('Company Three');
    expect(w.text()).toContain('Accepted does not mean paid'); expect(w.text()).not.toContain('Payments posted');
    expect(w.text()).toContain('Signed in as Test Biller'); w.unmount();
  });
  it('opens the sole authorized agency directly, even when it differs from the login agency', async () => {
    const payload = data(); payload.organizations = [payload.organizations[1]];
    payload.claims = [{ ...payload.claims[0], agency_id: 3 }];
    api.get.mockResolvedValue({ data: payload });
    const w = mount(BillingWorkspaceView); await flushPromises();
    expect(api.get.mock.calls.filter(([path]) => path === '/medical-billing/workspace').map(([, options]) => options.params.agencyId)).toEqual([undefined, '3']);
    expect(w.find('[data-testid="organization-scope"]').exists()).toBe(false);
    expect(w.find('.company-panel').exists()).toBe(false);
    expect(w.find('.scope-context').text()).toContain('Company Three');
    expect(w.find('.scope-context').text()).toContain('Signed in as Test Biller');
    expect(w.find('[data-testid="insurance-followup"]').text()).toContain('for 3');
    expect(w.text()).toContain('Claim work queue');
    expect(w.text()).not.toContain('Cross-company');
    expect(w.findAll('th').map(th => th.text())).not.toContain('Organization');
    await button(w, 'Claims').trigger('click'); await flushPromises();
    expect(w.find('[data-testid="claim-tools"]').text()).toContain('Claim tools for 3');
    await button(w, 'Payments').trigger('click'); await flushPromises();
    expect(w.find('[data-testid="remittances"]').text()).toContain('Company Three');
    w.unmount();
  });
  it('opens single-agency settings without another company chooser', async () => {
    const payload = data(); payload.organizations = [payload.organizations[0]];
    api.get.mockResolvedValue({ data: payload });
    mockRoute.query = { billingSection: 'settings', billingScope: 'all' };
    const w = shallowMount(BillingWorkspaceView); await flushPromises();
    expect(w.findAll('select')).toHaveLength(0);
    expect(w.find('medical-billing-view-stub').attributes('billing-agency-id')).toBe('1');
    expect(w.text()).not.toContain('Choose a company');
    w.unmount();
  });
  it('keeps an old all-company saved view scoped to the sole authorized agency', async () => {
    localStorage.setItem('billing-views:5', JSON.stringify([{ id: 1, name: 'Old all-company view', scope: 'all', status: 'all' }]));
    const payload = data(); payload.organizations = [payload.organizations[0]];
    api.get.mockResolvedValue({ data: payload });
    const w = mount(BillingWorkspaceView); await flushPromises();
    await button(w, 'Reports').trigger('click'); await flushPromises();
    api.get.mockClear();
    await button(w, 'Old all-company view').trigger('click'); await flushPromises();
    expect(w.find('[data-testid="claim-tools"]').text()).toContain('Claim tools for 1');
    expect(api.get.mock.calls.filter(([path]) => path === '/medical-billing/workspace').every(([, options]) => options.params.agencyId === '1')).toBe(true);
    w.unmount();
  });
  it('clears the sole agency if its scoped refresh is denied', async () => {
    const payload = data(); payload.organizations = [payload.organizations[0]];
    api.get.mockResolvedValueOnce({ data: payload }).mockRejectedValue({ response: { data: { error: { message: 'Access denied' } } } });
    const w = mount(BillingWorkspaceView); await flushPromises();
    expect(w.text()).toContain('Access denied');
    expect(w.text()).not.toContain('Company One');
    expect(w.text()).not.toContain('Claim #8');
    expect(w.find('.scope-bar').exists()).toBe(false);
    w.unmount();
  });
  it('identifies the billing manager without changing the treating company or signed-in identity', async () => {
    const payload = data(); payload.organizations[0].billingManager = {id:17,name:'Plot Twist Co'};
    api.get.mockResolvedValue({data:payload});
    const w = mount(BillingWorkspaceView); await flushPromises();
    expect(w.text()).toContain('Billing managed by Plot Twist Co');
    expect(w.text()).toContain('Company One'); expect(w.text()).toContain('Signed in as Test Biller');
    expect(w.find('[data-testid="organization-scope"]').text()).toContain('All authorized companies'); w.unmount();
  });
  it('keeps company details in the cross-company context, then drills into a selected company', async () => {
    const w = mount(BillingWorkspaceView); await flushPromises();
    await w.find('[aria-label="View Company One billing details"]').trigger('click');
    expect(w.find('[aria-label="Company billing details"]').exists()).toBe(true);
    expect(w.find('[data-testid="organization-scope"]').element.value).toBe('all');
    await button(w, 'Work in Company One').trigger('click'); await flushPromises();
    expect(api.get.mock.calls.filter(([path])=>path==='/medical-billing/workspace').at(-1)[1].params.agencyId).toBe('1');
    expect(w.attributes('style')).toContain('--bw-brand: #1555b0'); expect(w.find('.brand-lockup').text()).toContain('AuricWell'); expect(w.find('.scope-context').text()).toContain('Company One'); w.unmount();
  });
  it('discards stale scope responses instead of replacing the current agency data', async () => {
    const w = mount(BillingWorkspaceView); await flushPromises();
    let resolveOld; api.get.mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve; }));
    await w.find('[data-testid="organization-scope"]').setValue('1'); await flushPromises();
    api.get.mockResolvedValue({ data: { ...data(), claims: [{ id: 99, agency_id: 3, client_id: 90, claim_lifecycle: 'draft' }] } });
    await w.find('[data-testid="organization-scope"]').setValue('3'); await flushPromises();
    resolveOld({ data: data() }); await flushPromises();
    expect(w.text()).toContain('Claim #99'); expect(w.text()).not.toContain('Claim #8'); w.unmount();
  });
  it('passes the selected practice to the shared remittance workspace', async () => {
    const w = mount(BillingWorkspaceView); await flushPromises();
    await w.find('[data-testid="organization-scope"]').setValue('1'); await flushPromises();
    await button(w, 'Payments').trigger('click'); await flushPromises();
    expect(w.find('[data-testid="remittances"]').text()).toContain('Company One');
    expect(w.text()).not.toContain('Payments for Company Three'); w.unmount();
  });
  it('honors the hub link to the existing claims section and practice', async () => {
    mockRoute.query = { billingScope: '3', billingSection: 'claims' };
    const w = mount(BillingWorkspaceView); await flushPromises();
    expect(api.get.mock.calls.filter(([path]) => path === '/medical-billing/workspace')[0][1].params.agencyId).toBe('3');
    expect(w.find('h1').text()).toBe('Claims');
    expect(w.find('[data-testid="organization-scope"]').element.value).toBe('3');
    expect(w.find('.brand-lockup').text()).toContain('AuricWell');
    w.unmount();
  });
  it('locks AuricWell to the server-selected practice',async()=>{
    mockRoute.meta={auricwellPreview:true};mockRoute.query={billingScope:'3'};
    const w=mount(BillingWorkspaceView);await flushPromises();
    expect(api.get.mock.calls[0][1].params.agencyId).toBe('1');
    expect(w.find('[data-testid="organization-scope"]').exists()).toBe(false);
    w.unmount();
  });
  it('clears financial results after an authorization failure', async () => {
    const w = mount(BillingWorkspaceView); await flushPromises();
    api.get.mockRejectedValue({ response: { data: { error: { message: 'Access denied' } } } });
    await button(w, 'Refresh').trigger('click'); await flushPromises();
    expect(w.text()).toContain('Access denied'); expect(w.text()).not.toContain('Claim #8'); w.unmount();
  });
  it('unknown claim data stays unknown and submitted is never counted as paid', () => {
    expect(billingTotals([{ counts: null }])).toBeNull();
    expect(billingTotals(data().organizations)).toMatchObject({ paid: 0, progress: 2 });
  });
  it('allows a delegated management biller to enter without billing permission on the login organization', () => {
    expect(canAccessBillingWorkspace({ role: 'support', billingAgencyIds: [377] })).toBe(true);
    expect(canAccessBillingWorkspace({ role: 'support', billingAgencyIds: [] })).toBe(false);
    expect(canAccessBillingWorkspace({ role: 'admin', billingAgencyIds: [] })).toBe(false);
    expect(canAccessBillingWorkspace({ role: 'admin', billingAgencyIds: [2] })).toBe(true);
    expect(canAccessBillingWorkspace({ role: 'super_admin', billingAgencyIds: [] })).toBe(true);
    expect(canAccessBillingWorkspace({ role: 'provider', billingAgencyIds: [377] })).toBe(false);
    expect(canAccessBillingWorkspace({ role: 'provider_plus', billingAgencyIds: [377] })).toBe(false);
  });
});


describe('unified clinical and claim workflow', () => {
  it('shows every lifecycle filter and sends organization sorting to the whole result set', async () => {
    const w = mount(BillingWorkspaceView); await flushPromises();
    expect(api.get.mock.calls[0][1].params.status).toBe('all');
    const filters = w.findAll('.queue-tabs button').map(b=>b.text());
    expect(filters).toEqual(expect.arrayContaining(['All claims','Note needed','Draft','Pending review','Revisions needed','Final checks required','Submitted','Processing','Paid','Denied','On hold','Closed']));
    await w.findAll('.claim-work-table th button').find(b=>b.text().startsWith('Organization')).trigger('click'); await flushPromises();
    expect(api.get.mock.calls.filter(([url])=>url==='/medical-billing/workspace').at(-1)[1].params).toMatchObject({sortBy:'organization',direction:'asc'});
    w.unmount();
  });
  it('opens an unsigned clinical draft in a visible read-only drawer', async () => {
    const payload=data();payload.claims=[{id:null,key:'draft:16',source:'draft',agency_id:1,client_id:12,client_name:'DEMO QA Client',draft_id:16,stage:'draft',readOnly:true,canReviewClaim:false}];
    api.get.mockResolvedValue({data:payload});const w=mount(BillingWorkspaceView);await flushPromises();
    await button(w,'Draft #16').trigger('click');await flushPromises();
    const drawer=w.find('[role="dialog"]');expect(drawer.exists()).toBe(true);expect(drawer.text()).toContain('The provider’s note is in progress');
    expect(drawer.text()).not.toContain('Edit billing fields');expect(drawer.text()).not.toContain('Review for submission');expect(drawer.find('[data-testid="claim-tools"]').exists()).toBe(false);expect(api.post).not.toHaveBeenCalled();
    w.unmount();
  });
  it('shows recorded note minutes, units and location without running final checks or creating a claim',async()=>{
    const payload=data();payload.claims=[{id:null,key:'note:132',agency_id:1,client_id:2304,clinical_note_id:132,stage:'ready_to_submit',duration_minutes:60,service_location_id:121,units:4,place_of_service:'02'}];
    api.get.mockResolvedValue({data:payload});const w=mount(BillingWorkspaceView);await flushPromises();await button(w,'Note #132').trigger('click');await flushPromises();
    const facts=w.get('[role="dialog"] .claim-facts');
    expect(facts.text()).toContain('Recorded minutes60');expect(facts.text()).toContain('Service locationSaved location unavailable');expect(facts.text()).toContain('Units4');expect(facts.text()).toContain('Place of service02');
    expect(api.post).not.toHaveBeenCalled();w.unmount();
  });
  it('opens an approved note as a claim for review without transmitting it', async () => {
    const payload=data();payload.claims=[{id:null,key:'note:71',source:'note',agency_id:1,client_id:12,client_name:'DEMO QA Client',clinical_note_id:71,clinical_session_id:9,stage:'ready_to_submit',canPrepareClaim:true,readOnly:false}];
    api.get.mockResolvedValue({data:payload});api.post.mockResolvedValue({data:{claim:{id:25,claim_lifecycle:'draft'}}});const w=mount(BillingWorkspaceView);await flushPromises();
    await button(w,'Note #71').trigger('click');await flushPromises();await button(w,'Run final checks').trigger('click');await flushPromises();
    expect(api.post).toHaveBeenCalledWith('/medical-billing/claims',{agencyId:1,clientId:12,clinicalSessionId:9,clinicalNoteId:71},{skipGlobalLoading:true});expect(w.find('[role="dialog"]').text()).toContain('Claim #25');expect(api.post.mock.calls.some(([url])=>url.endsWith('/submit'))).toBe(false);
    w.unmount();
  });
  it('opens insurance verification directly in the selected billing scope', async () => {
    const w=mount(BillingWorkspaceView);await flushPromises();await w.find('[data-testid="organization-scope"]').setValue('3');await flushPromises();await button(w,'Insurance verification').trigger('click');await flushPromises();expect(w.find('[data-testid="insurance-verification"]').text()).toContain('for 3');w.unmount();
  });
});

it('follows a task deep link without remounting the billing workspace',async()=>{mockRoute.query=reactive({});const w=mount(BillingWorkspaceView);await flushPromises();Object.assign(mockRoute.query,{billingSection:'insurance',agencyId:'3',clientId:'22'});await flushPromises();expect(w.find('h1').text()).toBe('Insurance verification');expect(w.find('[data-testid=insurance-verification]').text()).toContain('for 3 client 22');expect(api.get.mock.calls.filter(([path])=>path==='/medical-billing/workspace').at(-1)[1].params).toEqual(expect.objectContaining({agencyId:'3',clientId:'22'}));w.unmount();});


it.each([
 ['draft',null,1,null,true],['ready',null,1,null,true],['closed',null,1,null,true],
 ['paid',null,1,'2026-11-01',true],['submitted',null,1,'2026-11-01',true],['accepted',null,1,'2026-11-01',true],['processing',null,1,'2026-11-01',true],['submitted',null,1,null,false],['ready',null,1,'2026-11-01',false],
 ['draft',8,2,null,false],['void',null,1,null,false]
])('offers manual secondary review only for an eligible primary (%s, parent %s, sequence %s, submitted %s)',async(claim_lifecycle,parent_claim_id,payer_sequence,claimmd_submitted_at,visible)=>{
 const payload=data();payload.claims=[{...payload.claims[0],claim_lifecycle,parent_claim_id,payer_sequence,claimmd_submitted_at}];api.get.mockResolvedValue({data:payload});
 const w=mount(BillingWorkspaceView);await flushPromises();await w.vm.$.setupState.openClaim(payload.claims[0]);await flushPromises();
 expect(w.find('[data-testid="secondary-review"]').exists()).toBe(visible);w.unmount();
});

it('selects across the filtered initial claim queue and submits only those explicit eligible originals', async () => {
  mockRoute.query={agencyId:'1',billingSection:'claims',billingStatus:'pending_initial_submission'};
  const original={id:8,claimId:8,agency_id:1,claim_reference:'CLAIM-8',batchEditable:true,batchInitial:true,service_lines:[]};
  const second={...original,id:9,claimId:9,claim_reference:'CLAIM-9'};
  const retry={...original,id:10,claimId:10,batchInitial:false};
  const payload=data();payload.organizations[0].connection.mode='test';payload.claims=[original];payload.total=3;
  api.get.mockImplementation(async (url,config)=>({data:url==='/medical-billing/workspace'&&config?.params?.batchSelection
    ? {batchClaims:[original,second,retry]}:payload}));
  api.post.mockResolvedValue({data:{submitted:[{claimId:8}],held:[{claimId:9,message:'Coverage needs review.'}]}});
  const confirm=vi.spyOn(window,'confirm').mockReturnValue(true);
  const wrapper=mount(BillingWorkspaceView);
  try {
    await flushPromises();
    await button(wrapper,'Select all matching claims').trigger('click');
    await flushPromises();
    expect(wrapper.text()).toContain('3 selected');
    await button(wrapper,'Check and submit selected initial claims (2)').trigger('click');
    await flushPromises();
    expect(api.post).toHaveBeenCalledWith('/medical-billing/claims/bulk-submit',
      {agencyId:1,approved:true,accountMode:'test',claimIds:[8,9]}, {skipGlobalLoading:true});
    expect(wrapper.text()).toContain('CLAIM-9 · Coverage needs review.');
  } finally {wrapper.unmount();confirm.mockRestore();}
});

it('adds a modifier from the open claim to one chosen line without posting other billing fields', async () => {
  mockRoute.query={agencyId:'1',billingSection:'claims'};
  const payload=data();
  const item={id:8,claimId:8,agency_id:1,claim_reference:'CLAIM-8',claim_lifecycle:'ready',stage:'ready_to_submit',
    batchEditable:true,billing_revision:4,service_lines:[{lineNumber:1,procedureCode:'90832'},{lineNumber:2,procedureCode:'90834'}]};
  payload.claims=[item];
  api.get.mockResolvedValue({data:payload});
  api.post.mockResolvedValue({data:{updated:[{claimId:8,changedLines:1}],held:[]}});
  const w=mount(BillingWorkspaceView);
  await flushPromises();
  await w.vm.$.setupState.openClaim(item);
  await button(w,'Add modifier').trigger('click');
  const form=w.get('form[aria-label="Claim line modifier"]');
  await form.get('input[maxlength="2"]').setValue('GT');
  await form.findAll('.batch-lines input')[1].setValue(true);
  await form.get('textarea').setValue('Verified selected service line.');
  await form.get('.batch-attestation input').setValue(true);
  await form.trigger('submit');await flushPromises();
  expect(api.post.mock.calls).toEqual([['/medical-billing/claims/bulk-modifiers',
    {agencyId:1,mode:'manual',modifier:'GT',reason:'Verified selected service line.',attested:true,
      claims:[{claimId:8,revision:4,lineNumbers:[2]}]}, {skipGlobalLoading:true}]]);
  expect(w.get('[role="dialog"]').text()).toContain('Modifier saved.');
  w.unmount();
});

it('adds the U9 preset to selected service lines through the billing correction route', async () => {
  mockRoute.query={agencyId:'1',billingSection:'claims',billingStatus:'pending_initial_submission'};
  const payload=data();
  payload.claims=[{id:8,claimId:8,agency_id:1,claim_reference:'CLAIM-8',batchEditable:true,batchInitial:true,billing_revision:4,date_of_service:'2026-12-10',client_id:33,rendering_provider_name:'Case Rendering',supervisor_name:'Case Supervisor',
    service_lines:[{lineNumber:1,procedureCode:'90837',modifiers:['95']},{lineNumber:2,procedureCode:'99051',modifiers:[]}]}];
  api.get.mockResolvedValue({data:payload});
  api.post.mockResolvedValue({data:{updated:[{claimId:8,changedLines:1}],held:[]}});
  const wrapper=mount(BillingWorkspaceView);
  await flushPromises();
  await wrapper.get('[aria-label="Select CLAIM-8"]').setValue(true);
  await button(wrapper,'Add modifiers').trigger('click');
  const form=wrapper.get('form[aria-label="Bulk claim modifiers"]');
  expect(form.text()).toContain('Case Rendering');expect(form.text()).toContain('Case Supervisor');expect(form.text()).toContain('Chart #33');
  await form.findAll('select')[0].setValue('colorado_medicaid_u9');
  await form.findAll('select')[1].setValue('90837');
  await button(form,'Select displayed lines').trigger('click');
  await form.get('textarea').setValue('Reviewed the oversight billing rule.');
  await form.get('.batch-attestation input').setValue(true);
  await form.trigger('submit');
  await flushPromises();
  expect(api.post).toHaveBeenCalledWith('/medical-billing/claims/bulk-modifiers',
    {agencyId:1,mode:'colorado_medicaid_u9',modifier:'',reason:'Reviewed the oversight billing rule.',attested:true,
      claims:[{claimId:8,revision:4,lineNumbers:[1]}]}, {skipGlobalLoading:true});
  expect(api.post.mock.calls.some(([url])=>url.endsWith('bulk-submit'))).toBe(false);
  wrapper.unmount();
});

it('downloads a filtered provider and date range across pages and can include all statuses',async()=>{
 const payload={...data(),worklistProviders:[{id:8,name:'Synthetic Provider'}]};
 const csv=new Blob(['example'],{type:'text/csv'});
 api.get.mockImplementation(async(path)=>({data:path.endsWith('worklist.csv')?csv:payload}));
 const original=URL.createObjectURL, revoke=URL.revokeObjectURL;URL.createObjectURL=vi.fn(()=> 'blob:local-synthetic');URL.revokeObjectURL=vi.fn();
 vi.useFakeTimers({toFake:['setTimeout','clearTimeout']});
 const click=vi.spyOn(HTMLAnchorElement.prototype,'click').mockImplementation(()=>{});
 const w=mount(BillingWorkspaceView);
 try{
  await flushPromises();
  await w.get('[data-testid=worklist-provider]').setValue('8');
  await w.get('[data-testid=worklist-provider-group]').setValue('prelicensed');
  await w.get('[data-testid=worklist-from]').setValue('2026-11-30');
  await w.get('[data-testid=worklist-to]').setValue('2026-12-04');
  await w.get('[data-testid=worklist-display]').setValue('initials');
  await button(w,'Sort by provider').trigger('click');
  await button(w,'Pending review').trigger('click');await flushPromises();
  await w.get('[data-testid=worklist-export]').trigger('click');await flushPromises();
  const downloads=()=>api.get.mock.calls.filter(([path])=>path.endsWith('worklist.csv'));
  expect(downloads()[0][1]).toMatchObject({responseType:'blob',params:{providerId:'8',providerGroup:'prelicensed',serviceFrom:'2026-11-30',serviceTo:'2026-12-04',clientDisplay:'initials',sortBy:'provider_name',direction:'asc',status:'pending_review'}});
  expect(downloads()[0][1].params.page).toBeUndefined();expect(click).toHaveBeenCalledTimes(1);
  await w.findAll('select').find(s=>s.findAll('option').some(o=>o.text()==='All statuses')).setValue('all');
  await w.get('[data-testid=worklist-export]').trigger('click');await flushPromises();expect(downloads()[1][1].params.status).toBe('all');
  await w.get('[data-testid=worklist-from]').setValue('2026-12-08');expect(w.get('[data-testid=worklist-export]').element.disabled).toBe(true);
 }finally{w.unmount();vi.runOnlyPendingTimers();vi.useRealTimers();click.mockRestore();URL.createObjectURL=original;URL.revokeObjectURL=revoke;}
});

it('drops an in-flight export when the user switches billing practices', async () => {
  let finish;
  api.get.mockImplementation((path) => path.endsWith('worklist.csv')
    ? new Promise(resolve => { finish=resolve; }) : Promise.resolve({data:data()}));
  const w=mount(BillingWorkspaceView);
  const create=URL.createObjectURL;
  URL.createObjectURL=vi.fn();
  try {
    await flushPromises();
    await w.get('[data-testid=worklist-export]').trigger('click');
    expect(finish).toBeTypeOf('function');
    await w.get('[data-testid=organization-scope]').setValue('3');
    finish({data:new Blob(['obsolete CSV'])});await flushPromises();
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  } finally {w.unmount();URL.createObjectURL=create;}
});

it('opens the treating provider’s default from Note needed and reaches the practice payer settings', async () => {
  const payload = data();
  mockRoute.query = {billingScope: '1', billingSection: 'claims'};
  payload.claims = [{agency_id: 1, client_id: 12, key: 'session:61', stage: 'note_needed',
    service_code: 'H0004', provider_user_id: 14, provider_name: 'Riley Clinician', assigned_supervisor_names: 'Avery Mentor'}];
  const responses = {
    '/medical-billing/workspace': payload,
    '/medical-billing/billing-suggestions': {items: []},
    '/medical-billing/claim-billing-mode': {mode: 'self', supervisors: []},
    '/medical-billing/service-codes': {items: []},
    '/medical-billing/service-fees': {agreement: null, history: [], activationEnabled: false, canEdit: false},
    '/medical-billing/eligibility-automation': {
      policy: null, clients: [], nextAfter: null, totals: {enrolled: 0}, offices: [], usage: [], recent: [],
      workerEnabled: false, connectionReady: false, accountLimit: null,
      intake: {enabled: false, workerEnabled: false, officeId: null, billingQueueConfigured: false, jobs: []}
    },
    '/medical-billing/supervised-payer-policies': {items: []},
    '/medical-billing/supervised-provider-readiness': {providers: []}
  };
  api.get.mockImplementation(async path => {
    if (!Object.hasOwn(responses, path)) throw new Error('Missing billing test response for ' + path);
    return {data: responses[path]};
  });
  const wrapper = mount(BillingWorkspaceView);
  await flushPromises();
  expect(wrapper.get('tbody').text()).toContain('Avery Mentor');
  await wrapper.get('tbody .action').trigger('click');
  const drawer = wrapper.get('[role=dialog]');
  expect(drawer.text()).toContain('Claim not prepared');
  const details = drawer.findAll('details').find(item => item.text().includes('Provider billing settings'));
  details.element.open = true;
  await details.trigger('toggle');
  await flushPromises();
  expect(api.get).toHaveBeenCalledWith('/medical-billing/claim-billing-mode', {params: {agencyId: 1, userId: 14}, skipGlobalLoading: true});
  expect(drawer.get('[aria-label="Provider claim billing default"] select').element.value).toBe('self');
  await button(drawer, 'Open payer billing settings').trigger('click');
  await flushPromises();
  expect(router.replace).toHaveBeenCalledWith({query: expect.objectContaining({billingSection: 'settings', billingScope: '1'})});
  expect(wrapper.get('[aria-labelledby="eligibility-automation-title"]').text()).toContain('0 clients enrolled');
  expect(wrapper.get('[aria-label="Supervised billing policies"]').text()).toContain('New payer/product policy');
  expect(api.get.mock.calls.map(([path]) => path).filter(path => !Object.hasOwn(responses, path))).toEqual([]);
  expect(api.post).not.toHaveBeenCalled();
  wrapper.unmount();
});
