import { beforeEach, expect, it, vi } from 'vitest';
import { flushPromises, shallowMount } from '@vue/test-utils';
import { defineComponent, ref } from 'vue';
const mocks = vi.hoisted(() => ({ api: { get: vi.fn(), post: vi.fn(), put: vi.fn() }, agency: { currentAgency: { id: 2, slug: 'practice', name: 'Synthetic practice' } }, auth: { user: { role: 'admin' } } }));
vi.mock('../../../services/api', () => ({ default: mocks.api }));
vi.mock('../../../store/agency', () => ({ useAgencyStore: () => mocks.agency }));
vi.mock('../../../store/auth', () => ({ useAuthStore: () => mocks.auth }));
import Workbench from '../AuricWellTransitionWorkbench.vue';
const chart = { id: 41, agency_id: 2, full_name: 'Taylor Example', date_of_birth: null, organization_id: 20, provider_id: 9, client_type: 'school' };
let searchRows, caseload, failSearch;
beforeEach(() => {
  vi.clearAllMocks(); searchRows = []; caseload = []; failSearch = false;
  mocks.auth.user = { role: 'admin' };
  mocks.api.get.mockImplementation(async (url, options) => {
    if (url === '/provider-scheduling/providers') return { data: [{ id: 7, first_name: 'Jordan', last_name: 'Example' }] };
    if (url.includes('/affiliated-organizations')) return { data: [{ id: 20, name: 'Synthetic School', organization_type: 'school' }] };
    if (url === '/clients/41') return { data: chart };
    if (url === '/clients') { if (options.params.search && failSearch) throw new Error('Lookup unavailable'); return { data: options.params.search ? searchRows : caseload }; }
    throw new Error(`Unexpected read ${url}`);
  });
  mocks.api.post.mockImplementation(async url => {
    if (url === '/clients/demographics/preview') return { data: { parsed: { fullName: 'Taylor Example', dateOfBirth: '2010-02-03' } } };
    if (url === '/clients') return { data: { client: { id: 55, agency_id: 2, organization_id: 20, provider_id: 7 } } };
    return { data: {} };
  });
  mocks.api.put.mockResolvedValue({ data: {} });
});
async function open() { const wrapper = shallowMount(Workbench, { props: { scopedAgencyId: 2 } }); await flushPromises(); await wrapper.get('.aw-context select').setValue('7'); await flushPromises(); return wrapper; }
async function click(wrapper, text) { const button = wrapper.findAll('button').find(b => b.text() === text); expect(button, text).toBeTruthy(); await button.trigger('click'); await flushPromises(); }
async function identity(wrapper) { await wrapper.get('.aw-identity textarea').setValue('Legal Name: Taylor Example\nDate of Birth: 2/3/2010'); await click(wrapper, 'Read patient info and find matches'); }
it('retains the agenda across tabs and resets it when the provider selection changes', async () => {
  const agenda = defineComponent({
    name: 'AuricWellAgendaImport',
    setup() { return { paste: ref('') }; },
    template: '<textarea v-model="paste" aria-label="Synthetic retained paste" />'
  });
  const wrapper = shallowMount(Workbench, { props: { scopedAgencyId: 2 }, global: { stubs: { AuricWellAgendaImport: agenda } } });
  await flushPromises();
  await wrapper.get('.aw-context select').setValue('7'); await flushPromises();
  await click(wrapper, '2. Import schedule');
  await wrapper.get('[aria-label="Synthetic retained paste"]').setValue('Monday 09:00 Synthetic Client');
  await click(wrapper, '1. Clients and chart records');
  expect(wrapper.get('[aria-label="Synthetic retained paste"]').isVisible()).toBe(false);
  await click(wrapper, '2. Import schedule');
  expect(wrapper.get('[aria-label="Synthetic retained paste"]').element.value).toBe('Monday 09:00 Synthetic Client');
  await wrapper.get('.aw-context select').setValue(''); await flushPromises();
  expect(wrapper.find('[aria-label="Synthetic retained paste"]').exists()).toBe(false);
  await wrapper.get('.aw-context select').setValue('7'); await flushPromises();
  await click(wrapper, '2. Import schedule');
  expect(wrapper.get('[aria-label="Synthetic retained paste"]').element.value).toBe('');
  wrapper.unmount();
});
it('reuses an incomplete school chart and preserves its primary provider and identity', async () => {
  searchRows = [chart]; const wrapper = await open(); await identity(wrapper); await click(wrapper, 'Use this existing chart');
  expect(mocks.api.post).toHaveBeenCalledWith('/clients/41/provider-assignments', expect.objectContaining({ provider_user_id: 7, is_primary: false }), expect.anything());
  expect(mocks.api.post.mock.calls.some(([url]) => url === '/clients')).toBe(false);
  expect(wrapper.findComponent({ name: 'AuricWellClientImportPanel' }).props('clientId')).toBe(41);
  expect(wrapper.text()).toContain('Chart #41'); wrapper.unmount();
});
it('does not permit creation after a failed lookup', async () => {
  failSearch = true; const wrapper = await open(); await identity(wrapper);
  expect(wrapper.text()).toContain('Lookup unavailable'); expect(wrapper.find('.aw-candidates').exists()).toBe(false);
  expect(mocks.api.post.mock.calls.some(([url]) => url === '/clients')).toBe(false); wrapper.unmount();
});
it('holds a same-name chart with missing DOB for identity review', async () => {
  searchRows = [chart]; const wrapper = await open(); await identity(wrapper);
  expect(wrapper.text()).toContain('matching or missing DOB needs review'); expect(wrapper.get('.aw-check input').element.disabled).toBe(true); wrapper.unmount();
});
it('creates only after explicit new-client review, then keeps the new ID when demographics fail', async () => {
  const wrapper = await open(); await identity(wrapper); await wrapper.get('.aw-check input').setValue(true); await wrapper.get('.aw-candidates select').setValue('20');
  mocks.api.post.mockImplementation(async url => { if (url === '/clients') return { data: { client: { id: 55, agency_id: 2, organization_id: 20 } } }; throw new Error('Demographics unavailable'); });
  await click(wrapper, 'Create this new client and assign provider');
  expect(wrapper.text()).toContain('Chart #55 is saved'); expect(wrapper.findComponent({ name: 'AuricWellClientImportPanel' }).props('clientId')).toBe(55);
  expect(mocks.api.post.mock.calls.filter(([url]) => url === '/clients')).toHaveLength(1);
  expect(mocks.api.post).toHaveBeenCalledWith('/clients', expect.objectContaining({ date_of_birth: '2010-02-03' }), expect.anything()); expect(wrapper.find('.aw-candidates').exists()).toBe(false); wrapper.unmount();
});
it('locks provider changes and navigation while a child saves', async () => {
  caseload = [{ ...chart, provider_id: 7 }]; const wrapper = await open(); await wrapper.get('.aw-caseload li button').trigger('click'); await flushPromises();
  const panel = wrapper.findComponent({ name: 'AuricWellClientImportPanel' }); panel.vm.$emit('busy', true); await flushPromises();
  expect(wrapper.get('.aw-context').element.disabled).toBe(true); expect(wrapper.vm.beforeNavigate()).toBe(false);
  panel.vm.$emit('busy', false); await flushPromises(); expect(wrapper.vm.beforeNavigate()).toBe(true); wrapper.unmount();
});
it('keeps partial agenda results visible without claiming a successful import', async () => {
  const wrapper = await open(); await click(wrapper, '2. Import schedule');
  wrapper.findComponent({ name: 'AuricWellAgendaImport' }).vm.$emit('saved', { complete: false, error: 'One visit still needs review', savedAppointmentIds: [81] });
  await flushPromises(); expect(wrapper.get('[role=alert]').text()).toContain('One visit still needs review');
  expect(wrapper.text()).not.toContain('Agenda import saved.'); wrapper.unmount();
});
it('opens the named employee and scheduling tab in the workspace practice without changing global company settings',async()=>{
 const wrapper=shallowMount(Workbench,{props:{contextAgency:{id:377,slug:'tisi',name:'Inner Strength'},scopedAgencyId:377,initialProviderId:7,initialTab:'agenda'}});await flushPromises();
 expect(mocks.api.get).toHaveBeenCalledWith('/provider-scheduling/providers',expect.objectContaining({params:{agencyId:377,includeTutoring:true}}));
 expect(mocks.api.get).toHaveBeenCalledWith('/clients',expect.objectContaining({params:{agency_id:377,provider_id:7}}));
 expect(wrapper.findComponent({name:'AuricWellAgendaImport'}).props('agencyId')).toBe(377);
 expect(mocks.agency.currentAgency.id).toBe(2);wrapper.unmount();
});

it('requests agency-qualified tutors in the EHR provider selector',async()=>{
 const wrapper=await open();
 expect(mocks.api.get).toHaveBeenCalledWith('/provider-scheduling/providers',expect.objectContaining({params:{agencyId:2,includeTutoring:true}}));
 wrapper.unmount();
});

it('repairs only the selected provider existing office visits and displays the result',async()=>{
 const wrapper=await open();mocks.api.post.mockResolvedValueOnce({data:{linked:3,checked:4,hasMore:false,afterId:123}});
 await click(wrapper,'Link existing office reservations');
 expect(mocks.api.post).toHaveBeenCalledWith('/auricwell-agenda-import/office-reservations/reconcile',{agencyId:2,providerId:7,afterId:0,confirm:true},expect.anything());
 expect(wrapper.text()).toContain('3 sessions linked');wrapper.unmount();
});

it('shows office reconciliation progress and results beside the button while the import tab is open',async()=>{
 const wrapper=await open();await click(wrapper,'2. Import schedule');
 mocks.api.post.mockResolvedValue({data:{linked:2,checked:3,hasMore:false,afterId:13}});
 await click(wrapper,'Link existing office reservations');
 const status=wrapper.findAll('[role=status]').find(p=>p.text().includes('2 sessions linked'));
 expect(status).toBeTruthy();expect(status.isVisible()).toBe(true);
 expect(mocks.api.post).toHaveBeenCalledWith('/auricwell-agenda-import/office-reservations/reconcile',expect.objectContaining({agencyId:2,providerId:7,confirm:true}),expect.anything());wrapper.unmount();
});
