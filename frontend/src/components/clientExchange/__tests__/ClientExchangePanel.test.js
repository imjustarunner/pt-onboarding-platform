import { mount, flushPromises } from '@vue/test-utils';
import { reactive } from 'vue';
import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ store: null, get: vi.fn(), post: vi.fn(), user: { id: 7, role: 'provider' }, route: { params: {}, query: {} } }));
vi.mock('../../../store/agency', () => ({ useAgencyStore: () => mocks.store }));
vi.mock('../../../store/auth', () => ({ useAuthStore: () => ({ user: mocks.user }) }));
vi.mock('vue-router', () => ({ useRoute: () => mocks.route }));
vi.mock('../../../services/api', () => ({ default: { get: mocks.get, post: mocks.post } }));
vi.mock('../../../composables/useClientDisplayMode', () => ({ useClientDisplayMode: () => ({ getClientLabel: () => 'Referral' }) }));
import Panel from '../ClientExchangePanel.vue';
const makeWrapper = () => mount(Panel, { global: { stubs: { RouterLink: true, ListingCard: true, ClientDisplayModeToggle: true, PostListingModal: true } } });
it.each([false, true])('card requests preserve warning review before submission (warnings=%s)', async warnings => {
  const listing = { id: 17, agencyId: 450, status: 'open', currentProviderUserId: 99,
    viewerFit: { status: 'match', canRequest: true, blockers: [], adjustments: warnings ? [{ code: 'age', message: 'Review the age difference.', fingerprint: 'age-v1' }] : [] } };
  mocks.user = { id: 7, role: 'provider' };
  mocks.route.params = {}; mocks.route.query = {};
  mocks.store = reactive({ currentAgency: { id: 450 }, userAgencies: [], agencies: [], fetchUserAgencies: vi.fn().mockResolvedValue([]) });
  mocks.post.mockReset().mockResolvedValue({ data: {} });
  mocks.get.mockReset().mockImplementation(async url => ({ data: url.endsWith('/17') ? { listing, requests: [] } : { listings: [listing], requests: [] } }));
  const wrapper = makeWrapper(); await flushPromises();
  wrapper.findComponent({ name: 'ListingCard' }).vm.$emit('request', listing); await flushPromises();
  if (warnings) {
    expect(mocks.post).not.toHaveBeenCalled();
    expect(wrapper.text()).toContain('Review the age difference.');
  } else expect(mocks.post).toHaveBeenCalledWith('/client-exchange/listings/17/requests', { message: '' });
  wrapper.unmount();
});
describe('exchange agency loading', () => {
  beforeEach(() => {
    mocks.store = reactive({ currentAgency: null, userAgencies: [], agencies: [], fetchUserAgencies: vi.fn().mockResolvedValue([]) });
    mocks.get.mockReset().mockResolvedValue({ data: { listings: [], requests: [] } });
    mocks.route.params = {}; mocks.route.query = {};
  });
  it('loads when agency hydration finishes after mount', async () => {
    const wrapper = makeWrapper();
    await flushPromises();
    expect(mocks.get).not.toHaveBeenCalled();
    mocks.store.currentAgency = { id: 2, name: 'ITSCO' };
    await flushPromises();
    expect(mocks.get).toHaveBeenCalledWith('/client-exchange/listings', { params: { agencyId: 2 } });
    wrapper.unmount();
  });
  it('uses the route agency and reloads when the user changes agency', async () => {
    mocks.store.userAgencies = [{ id: 2, slug: 'itsco' }, { id: 3, slug: 'other' }];
    mocks.store.currentAgency = { id: 3 };
    mocks.route.params = { organizationSlug: 'itsco' };
    const wrapper = makeWrapper(); await flushPromises();
    expect(mocks.get).toHaveBeenCalledWith('/client-exchange/listings', { params: { agencyId: 2 } });
    await wrapper.find('select').setValue('3'); await flushPromises();
    expect(mocks.get).toHaveBeenCalledWith('/client-exchange/listings', { params: { agencyId: 3 } });
    wrapper.unmount();
  });
});

it('shows the shared client details before allowing a request and prevents duplicate requests', async () => {
  const listing = { viewerFit: { status: 'match', canRequest: true }, id: 4, agencyId: 2, status: 'requested', currentProviderUserId: 99, presentingProblems: ['Current treatment concern'], diagnoses: ['F41.1 — Anxiety'], pendingRequestCount: 1 };
  mocks.user = { id: 7, role: 'provider' };
  mocks.store = reactive({ currentAgency: { id: 2 }, userAgencies: [], agencies: [], fetchUserAgencies: vi.fn().mockResolvedValue([]) });
  mocks.route.query = { listingId: '4' };
  let requested = false;
  mocks.get.mockImplementation(async url => ({ data: url.endsWith('/4') ? { listing, requests: requested ? [{ id: 8, listingId: 4, status: 'pending' }] : [] } : url.endsWith('my-requests') ? { requests: requested ? [{ id: 8, listingId: 4, status: 'pending' }] : [] } : { listings: [listing] } }));
  mocks.post.mockImplementation(async () => { requested = true; return { data: {} }; });
  const wrapper = makeWrapper(); await flushPromises();
  expect(wrapper.text()).toContain('Current treatment concern'); expect(wrapper.text()).toContain('F41.1 — Anxiety');
  const request = wrapper.findAll('button').find(button => button.text() === 'Request this client');
  expect(request).toBeDefined(); await request.trigger('click'); await flushPromises();
  expect(mocks.post).toHaveBeenCalledWith('/client-exchange/listings/4/requests', { message: '' });
  expect(wrapper.findAll('button').some(button => button.text() === 'Request this client')).toBe(false);
  wrapper.unmount();
});
it('uses initials in the exchange regardless of the chart display mode', async () => {
  mocks.user = { id: 7, role: 'provider' };
  mocks.store = reactive({ currentAgency: { id: 2 }, userAgencies: [], agencies: [], fetchUserAgencies: vi.fn().mockResolvedValue([]) });
  mocks.route.query = {};
  mocks.get.mockResolvedValue({ data: { listings: [{ id: 4, clientId: null, clientInitials: 'AB', full_name: 'Synthetic Name', status: 'open' }], requests: [] } });
  const wrapper = makeWrapper(); await flushPromises();
  expect(wrapper.findComponent({ name: 'ListingCard' }).props('clientLabel')).toBe('AB');
  expect(wrapper.text()).not.toContain('Synthetic Name'); wrapper.unmount();
});
it('shows the saved referral reference and opens its details after posting', async () => {
  const listing = { id: 12, status: 'open', notes: 'Synthetic referral notes' };
  mocks.user = { id: 7, role: 'provider' };
  mocks.store = reactive({ currentAgency: { id: 450 }, userAgencies: [], agencies: [], fetchUserAgencies: vi.fn().mockResolvedValue([]) });
  mocks.route.query = {};
  mocks.get.mockImplementation(async url => ({ data: url.endsWith('/12') ? { listing, requests: [] } : { listings: [listing], requests: [] } }));
  const wrapper = makeWrapper(); await flushPromises();
  await wrapper.findAll('button').find(button => button.text() === 'Internal referral').trigger('click');
  wrapper.findComponent({ name: 'PostListingModal' }).vm.$emit('posted', listing);
  await flushPromises();
  expect(wrapper.find('[role="status"]').text()).toContain('Referral #12 posted');
  expect(wrapper.text()).toContain('Synthetic referral notes');
  expect(wrapper.find('.cep-detail-posted').text()).toContain('Referral #12');
});

it('lets a QA provider request a clean demo match and still hides staff-only demos', async () => {
  const visible = { id: 17, agencyId: 450, status: 'open', isDemo: true, demoRequestAllowed: true, currentProviderUserId: 99, viewerFit: { status: 'match', canRequest: true, blockers: [], adjustments: [] } };
  mocks.user = { id: 1438, role: 'provider' };
  mocks.store = reactive({ currentAgency: { id: 450 }, userAgencies: [], agencies: [], fetchUserAgencies: vi.fn().mockResolvedValue([]) });
  mocks.route.query = { listingId: '17' };
  mocks.get.mockImplementation(async url => ({ data: url.endsWith('/17') ? { listing: visible, requests: [] } : { listings: [visible], requests: [] } }));
  const wrapper = makeWrapper(); await flushPromises();
  expect(wrapper.text()).toContain('Match');
  expect(wrapper.findComponent({ name: 'ListingCard' }).props('canRequest')).toBe(true);
  expect(wrapper.findAll('button').some(button => button.text() === 'Request this client')).toBe(true);
  wrapper.unmount();
});

it.each([
  { status: 'not_match', canRequest: false, blockers: [{ code: 'insurance', message: 'You are not verified to accept Tricare.' }], adjustments: [], label: 'Request blocked' },
  { status: 'not_match', canRequest: true, blockers: [], adjustments: [{ code: 'schedule', message: 'Open availability before care begins.' }], label: 'Can request' }
])('explains fit and enforces the request state ($label)', async fit => {
  const listing = { id: 4, agencyId: 2, status: 'open', clientType: 'clinical', currentProviderUserId: 99,
    viewerFit: fit, preferences: { modality: 'in_person', serviceLocation: 'Denver', insurance: 'Tricare' } };
  mocks.user = { id: 7, role: 'provider' };
  mocks.store = reactive({ currentAgency: { id: 2 }, userAgencies: [], agencies: [], fetchUserAgencies: vi.fn().mockResolvedValue([]) });
  mocks.route.query = { listingId: '4' };
  mocks.get.mockImplementation(async url => ({ data: url.endsWith('/4') ? { listing, requests: [] } : { listings: [listing], requests: [] } }));
  const wrapper = makeWrapper(); await flushPromises();
  expect(wrapper.text()).toContain(fit.label);
  expect(wrapper.text()).toContain('In-person location: Denver');
  expect(wrapper.text()).toContain('Clinical / Therapy');
  expect(wrapper.text()).toContain([...fit.blockers, ...fit.adjustments][0].message);
  expect(wrapper.findAll('button').some(button => button.text() === 'Request this client')).toBe(fit.canRequest);
  wrapper.unmount();
});

it.each(['staff','support','admin','super_admin','provider'])('shows the server-authorized audit to %s even when the local role is stale',async role=>{
  const listing={id:4,agencyId:2,status:'open',canViewAudit:true,canManageClaims:true};mocks.user={id:7,role};
  mocks.store=reactive({currentAgency:{id:2},userAgencies:[],agencies:[],fetchUserAgencies:vi.fn().mockResolvedValue([])});mocks.route.query={listingId:'4'};
  mocks.get.mockImplementation(async url=>({data:url.endsWith('/audit')?{providers:[],canReview:true}:url.endsWith('/4')?{listing,requests:[]}:{listings:[listing],requests:[]}}));
  const wrapper=makeWrapper();await flushPromises();expect(wrapper.text()).toContain('Matching and delivery audit');wrapper.unmount();
});
it('requires acknowledgement of the specific age/format warnings before submitting a request',async()=>{
  const listing={id:4,agencyId:2,status:'open',viewerFit:{status:'not_match',canRequest:true,canAssign:false,adjustments:[{code:'age',message:'Client age 8 is outside your listed ages.',fingerprint:'age-v1'},{code:'format_availability',message:'Client wants in person; you offer virtual only.',fingerprint:'format-v1'}]}};
  mocks.user={id:7,role:'provider'};mocks.store=reactive({currentAgency:{id:2},userAgencies:[],agencies:[],fetchUserAgencies:vi.fn().mockResolvedValue([])});mocks.route.query={listingId:'4'};
  mocks.get.mockImplementation(async url=>({data:url.endsWith('/4')?{listing,requests:[]}:{listings:[listing],requests:[]}}));mocks.post.mockReset().mockResolvedValue({data:{}});
  const wrapper=makeWrapper();await flushPromises();const request=wrapper.findAll('button').find(b=>b.text()==='Request this client');
  expect(request.attributes('disabled')).toBeDefined();expect(wrapper.text()).toContain('Client wants in person; you offer virtual only.');
  await wrapper.find('input[type="checkbox"]').setValue(true);expect(request.attributes('disabled')).toBeDefined();await wrapper.find('#exchange-request-note').setValue('I will offer in-person care at my assigned office.');expect(request.attributes('disabled')).toBeUndefined();await request.trigger('click');await flushPromises();
  expect(mocks.post).toHaveBeenCalledWith('/client-exchange/listings/4/requests',{message:'I will offer in-person care at my assigned office.',acknowledgedWarnings:['age-v1','format-v1']});wrapper.unmount();
});
it('remembers a collapsed help notice for this user and agency',async()=>{
 localStorage.clear();mocks.user={id:7,role:'provider'};mocks.store=reactive({currentAgency:{id:2},userAgencies:[],agencies:[],fetchUserAgencies:vi.fn().mockResolvedValue([])});mocks.get.mockResolvedValue({data:{listings:[],requests:[]}});
 let wrapper=makeWrapper();await flushPromises();let help=wrapper.find('details.cep-banner');expect(help.element.open).toBe(true);help.element.open=false;await help.trigger('toggle');expect(localStorage.getItem('client-exchange-help-v1:7:2')).toBe('collapsed');wrapper.unmount();
 wrapper=makeWrapper();await flushPromises();expect(wrapper.find('details.cep-banner').element.open).toBe(false);wrapper.unmount();localStorage.clear();
});
it.each([false,true])('refreshes the audit after saved preferences, keeping a 429 refresh failure distinct (limited=%s)',async limited=>{
 const listing={id:19,clientId:4,agencyId:450,status:'open',canViewAudit:true,preferences:{modality:'virtual',insurance:'Self-pay'},hasClinicalConcerns:true};
 mocks.user={id:7,role:'support'};mocks.store=reactive({currentAgency:{id:450},userAgencies:[],agencies:[],fetchUserAgencies:vi.fn().mockResolvedValue([])});mocks.route.query={listingId:'19'};
 let afterSave=false;mocks.get.mockReset().mockImplementation(async url=>{
  if(url.endsWith('/19')&&afterSave&&limited)throw {response:{status:429,headers:{'retry-after':'120'}}};
  return {data:url.endsWith('/audit')?{providers:[],canReview:true}:url.endsWith('/19')?{listing,requests:[]}:{listings:[listing],requests:[]}};
 });
 const wrapper=makeWrapper();await flushPromises();const before=mocks.get.mock.calls.filter(([url])=>url.endsWith('/audit')).length;afterSave=true;
 wrapper.findComponent({name:'ClientExchangeEssentialsEditor'}).vm.$emit('saved');await flushPromises();
 expect(mocks.get.mock.calls.filter(([url])=>url.endsWith('/audit')).length).toBe(before+(limited?0:1));
 if(limited){expect(wrapper.text()).toContain('Matching details were saved, but the listing and matching audit could not be refreshed');expect(wrapper.text()).toContain('before refreshing');}
 wrapper.unmount();
});
it('does not let an older detail response replace the saved matching details',async()=>{
 const listing={id:19,clientId:4,agencyId:450,status:'open',canViewAudit:true,preferences:{modality:'virtual',insurance:'Self-pay'},hasClinicalConcerns:true};
 mocks.user={id:7,role:'support'};mocks.store=reactive({currentAgency:{id:450},userAgencies:[],agencies:[],fetchUserAgencies:vi.fn().mockResolvedValue([])});mocks.route.query={listingId:'19'};
 const pending=[];mocks.get.mockReset().mockImplementation(url=>url.endsWith('/19')?new Promise(resolve=>pending.push(resolve)):Promise.resolve({data:url.endsWith('/audit')?{providers:[],canReview:true}:{listings:[listing],requests:[]}}));
 const wrapper=makeWrapper();await flushPromises();
 wrapper.findComponent({name:'ClientExchangeEssentialsEditor'}).vm.$emit('saved');await flushPromises();expect(pending).toHaveLength(2);
 pending[1]({data:{listing:{...listing,presentingProblems:['Fresh concern']},requests:[]}});await flushPromises();
 pending[0]({data:{listing:{...listing,presentingProblems:['Stale concern']},requests:[]}});await flushPromises();
 expect(wrapper.text()).toContain('Fresh concern');expect(wrapper.text()).not.toContain('Stale concern');wrapper.unmount();
});
it('ignores a saved-listing refresh failure after switching to another listing',async()=>{
 const listing={id:19,clientId:4,agencyId:450,status:'open',canViewAudit:true,preferences:{modality:'virtual',insurance:'Self-pay'},hasClinicalConcerns:true};
 const other={...listing,id:20,clientId:5,clientInitials:'NEXT'};
 mocks.user={id:7,role:'support'};mocks.store=reactive({currentAgency:{id:450},userAgencies:[],agencies:[],fetchUserAgencies:vi.fn().mockResolvedValue([])});mocks.route.query={listingId:'19'};
 let afterSave=false,rejectRefresh;mocks.get.mockReset().mockImplementation(url=>{
  if(url.endsWith('/19')&&afterSave)return new Promise((resolve,reject)=>{rejectRefresh=reject;});
  return Promise.resolve({data:url.endsWith('/audit')?{providers:[],canReview:true}:url.endsWith('/19')?{listing,requests:[]}:url.endsWith('/20')?{listing:other,requests:[]}:{listings:[listing,other],requests:[]}});
 });
 const wrapper=makeWrapper();await flushPromises();afterSave=true;
 wrapper.findComponent({name:'ClientExchangeEssentialsEditor'}).vm.$emit('saved');await flushPromises();
 wrapper.findAllComponents({name:'ListingCard'}).find(card=>card.props('listing').id===20).vm.$emit('select');await flushPromises();
 rejectRefresh({response:{status:429,headers:{'retry-after':'120'}}});await flushPromises();
 expect(wrapper.findComponent({name:'ClientExchangeEssentialsEditor'}).props('listing').id).toBe(20);
 expect(wrapper.text()).not.toContain('Matching details were saved, but');wrapper.unmount();
});
it('aggregates authorized agencies and restores the saved scope and sort',async()=>{
 localStorage.clear();mocks.user={id:70,role:'support'};mocks.route.params={organizationSlug:'itsco'};mocks.route.query={};mocks.store=reactive({currentAgency:{id:2},userAgencies:[{id:2,name:'ITSCO'},{id:3,name:'Other Agency'}],agencies:[],fetchUserAgencies:vi.fn().mockResolvedValue([])});
 mocks.get.mockReset().mockImplementation(async(url,config)=>({data:{listings:url.endsWith('/listings')?[{id:Number(config.params.agencyId)*10,agencyId:config.params.agencyId,status:'open'}]:[],requests:[]}}));
 let wrapper=makeWrapper();await flushPromises();expect(mocks.get).toHaveBeenCalledWith('/client-exchange/listings',{params:{agencyId:2}});expect(mocks.get).toHaveBeenCalledWith('/client-exchange/listings',{params:{agencyId:3}});expect(wrapper.findAllComponents({name:'ListingCard'})).toHaveLength(2);
 await wrapper.get('[aria-label="Sort exchange listings"]').setValue('client');
 await wrapper.get('[aria-label="Sort exchange listings direction"]').setValue('desc');
 await wrapper.find('select').setValue('3');await flushPromises();wrapper.unmount();
 wrapper=makeWrapper();await flushPromises();expect(wrapper.find('select').element.value).toBe('3');
 expect(wrapper.get('[aria-label="Sort exchange listings"]').element.value).toBe('client');
 expect(wrapper.get('[aria-label="Sort exchange listings direction"]').element.value).toBe('desc');
 wrapper.unmount();localStorage.clear();
});


it('browses matched, requestable and blocked profiles in order and withdraws the viewer’s pending request', async () => {
  const listings = [
    { id:3, agencyId:450, clientInitials:'Blocked', status:'open', viewerFit:{ status:'blocked', canRequest:false } },
    { id:2, agencyId:450, clientInitials:'Available', status:'requested', viewerFit:{ status:'review', canRequest:true } },
    { id:1, agencyId:450, clientInitials:'Matched', status:'open', viewerFit:{ status:'match', canRequest:true } }
  ];
  let request = { id:90, listingId:2, status:'pending', createdAt:'2026-11-01T19:00:00Z' };
  mocks.user = { id:7, role:'provider' };
  mocks.route.query = {};
  mocks.store = reactive({ currentAgency:{ id:450 }, userAgencies:[], agencies:[], fetchUserAgencies:vi.fn().mockResolvedValue([]) });
  mocks.get.mockReset().mockImplementation(async url => {
    const listing = listings.find(row => url.endsWith('/' + row.id));
    return { data: listing ? { listing, requests:[] } : { listings, requests:[request] } };
  });
  mocks.post.mockReset().mockImplementation(async () => {
    request = { ...request, status:'withdrawn', resolvedAt:'2026-11-02T19:00:00Z' };
    return { data:{ request } };
  });
  const wrapper = makeWrapper();
  await flushPromises();
  const cards = wrapper.findAllComponents({ name:'ListingCard' });
  expect(cards.map(card => card.props('listing').id)).toEqual([1,2,3]);
  cards[0].vm.$emit('select');
  await flushPromises();
  const button = label => wrapper.findAll('button').find(row => row.text() === label);
  expect(wrapper.get('[aria-label="Your request"]').text()).toContain('haven’t requested');
  await button('Next').trigger('click');
  await flushPromises();
  expect(wrapper.get('[aria-label="Your request"]').text()).toContain('Your request · pending');
  await button('Withdraw my request').trigger('click');
  await flushPromises();
  expect(mocks.post).toHaveBeenCalledWith('/client-exchange/requests/90/withdraw', {}, { headers:{ 'X-Agency-Id':'450' } });
  expect(wrapper.get('[aria-label="Your request"]').text()).toContain('Your request · withdrawn');
  await button('Next').trigger('click');
  expect(button('Next').attributes('disabled')).toBeDefined();
  wrapper.unmount();
});
