import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import AuricWellAgendaImport from '../AuricWellAgendaImport.vue';
import api from '../../../services/api';
vi.mock('../../../services/api', () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn(async()=>({data:{revision:1}})) } }));

const options = { timeZone: 'America/Denver', clients: [{ id: 41, label: 'Avery Hart' }], services: [{ id: 3, name: 'Therapy', serviceCode: '90834' }], locations: [{ id: 5, name: 'Office', placeOfService: '11' }] };
const preview = { rows: [{ rowId: 'line-1', clientInput: 'Avery Hart', clientId: 41, date: '2026-11-16', startTime: '09:00', endTime: '09:50', tenantServiceId: 3, serviceLocationId: 5, modality: 'IN_PERSON', recurrence: 'ONCE', occurrenceCount: 1, errors: [], warnings: [], status: 'ready' }], summary: { newAppointments: 1, existingAppointments: 0, blockedRows: 0, sameDayWarning: false }, previewToken: 'reviewed-token' };
const button = (wrapper, text) => wrapper.findAll('button').find(item => item.text().includes(text));
async function setup() {
  const wrapper = mount(AuricWellAgendaImport, { props: { agencyId: 2, providerId: 19, providerLabel: 'Jordan Provider' } });
  await flushPromises();
  await wrapper.get('input[type=date]').setValue('2026-11-16');
  await wrapper.get('textarea').setValue('Monday | 09:00 | 09:50 | Avery Hart');
  return wrapper;
}
beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockResolvedValue({ data: options });
  api.post.mockImplementation(async url => ({ data: url.endsWith('/preview') ? structuredClone(preview) : { ok: true, complete: true, createdCount: 1, existingCount: 0, appointments: [{ id: 100 }] } }));
});

it('focuses the scheduling result beside the button and reports saved/duplicate counts after a partial failure',async()=>{
  const originalScroll=HTMLElement.prototype.scrollIntoView,scroll=vi.fn();HTMLElement.prototype.scrollIntoView=scroll;
  const wrapper=await setup();await button(wrapper,'Read pasted agenda').trigger('click');await flushPromises();
  api.post.mockResolvedValueOnce({data:{complete:false,error:'Synthetic code restriction',message:'Recheck this same agenda; saved visits are skipped.',appointments:[{id:100,existing:false}],savedAppointmentIds:[100,101]}});
  await wrapper.findAll('input[type=checkbox]').at(-1).setValue(true);
  await button(wrapper,'Create reviewed').trigger('click');await flushPromises();
  const feedback=wrapper.get('.aw-agenda-result');expect(feedback.attributes('role')).toBe('alert');
  expect(feedback.text()).toContain('Synthetic code restriction');expect(feedback.text()).toContain('2 appointments confirmed in the app');
  expect(feedback.text()).toContain('100, 101');expect(scroll).toHaveBeenCalledWith({block:'center',behavior:'smooth'});
  expect(button(wrapper,'Create reviewed').element.disabled).toBe(true);
  wrapper.unmount();if(originalScroll)HTMLElement.prototype.scrollIntoView=originalScroll;else delete HTMLElement.prototype.scrollIntoView;
});

it('preserves confirmed batches and labels an interrupted request as unconfirmed instead of claiming nothing saved',async()=>{
  const wrapper=await setup();await button(wrapper,'Read pasted agenda').trigger('click');await flushPromises();
  api.post.mockResolvedValueOnce({data:{hasMore:true,completedCount:1,totalCount:2,appointments:[{id:100,existing:false}],continuationToken:'next-batch'}})
    .mockRejectedValueOnce(new Error('Network interrupted'));
  await wrapper.findAll('input[type=checkbox]').at(-1).setValue(true);await button(wrapper,'Create reviewed').trigger('click');await flushPromises();
  expect(wrapper.get('.aw-agenda-result').text()).toContain('1 appointments confirmed in the app');
  expect(wrapper.text()).toContain('outcome could not be confirmed');expect(wrapper.text()).toContain('skip them automatically');
  expect(wrapper.get('.aw-agenda-result').text()).toContain('100');wrapper.unmount();
});

describe('AuricWell agenda review', () => {
  it('continues long imports with signed batches and reports every saved appointment together',async()=>{
    const wrapper=await setup();await button(wrapper,'Read pasted agenda').trigger('click');await flushPromises();
    await wrapper.findAll('input[type=checkbox]').at(-1).setValue(true);
    api.post.mockResolvedValueOnce({data:{complete:false,hasMore:true,continuationToken:'continue-safely',completedCount:4,totalCount:5,appointments:[{id:100},{id:101},{id:102},{id:103}]}})
      .mockResolvedValueOnce({data:{complete:true,completedCount:5,totalCount:5,appointments:[{id:104}]}});
    await button(wrapper,'Create reviewed').trigger('click');await flushPromises();
    const requests=api.post.mock.calls.filter(([url])=>url.endsWith('/commit'));
    expect(requests).toHaveLength(2);expect(requests[1][1].previewToken).toBe('continue-safely');
    expect(wrapper.emitted('saved')[0][0]).toMatchObject({createdCount:5,appointments:[{id:100},{id:101},{id:102},{id:103},{id:104}]});
    expect(wrapper.emitted('busy').at(-1)).toEqual([false]);wrapper.unmount();
  });
  it('reads without booking, invalidates a checked preview on edits, and locks the parent while requests run', async () => {
    const wrapper = await setup();
    await button(wrapper, 'Read pasted agenda').trigger('click'); await flushPromises();
    expect(api.post.mock.calls.map(([url]) => url)).toEqual(['/auricwell-agenda-import/preview']);
    expect(button(wrapper, 'Create reviewed').element.disabled).toBe(true);
    await wrapper.findAll('input[type=checkbox]').at(-1).setValue(true);
    expect(button(wrapper, 'Create reviewed').element.disabled).toBe(false);
    await wrapper.get('input[aria-label="Start for row 1"]').setValue('10:00');
    expect(button(wrapper, 'Create reviewed').element.disabled).toBe(true);
    expect(wrapper.emitted('busy').some(([value]) => value === true)).toBe(true);
    expect(wrapper.emitted('busy').at(-1)).toEqual([false]);
    wrapper.unmount();
  });

  it('commits the reviewed tenant/provider rows only after explicit confirmation and reports saved IDs', async () => {
    const wrapper = await setup();
    await button(wrapper, 'Read pasted agenda').trigger('click'); await flushPromises();
    await wrapper.findAll('input[type=checkbox]').at(-1).setValue(true);
    await button(wrapper, 'Create reviewed').trigger('click'); await flushPromises();
    expect(api.post).toHaveBeenLastCalledWith('/auricwell-agenda-import/commit', expect.objectContaining({ agencyId: 2, providerId: 19, confirm: true, previewToken: 'reviewed-token', rows: [expect.objectContaining({ clientId: 41 })] }), expect.objectContaining({ headers: { 'X-Agency-Id': '2' } }));
    expect(wrapper.emitted('saved')[0][0]).toMatchObject({ agencyId: 2, providerId: 19, appointments: [{ id: 100 }] });
    expect(wrapper.text()).toContain('Scheduled 1 new appointments');
    expect(button(wrapper, 'Create reviewed').element.disabled).toBe(true);
    wrapper.unmount();
  });

  it('clears the old preview and paste when switching providers', async () => {
    const wrapper = await setup();
    await button(wrapper, 'Read pasted agenda').trigger('click'); await flushPromises();
    await wrapper.setProps({ providerId: 20 }); await flushPromises();
    expect(wrapper.get('textarea').element.value).toBe('');
    expect(button(wrapper, 'Create reviewed')).toBeUndefined();
    expect(api.get).toHaveBeenCalledWith('/auricwell-agenda-import/options', { params: { agencyId: 2, providerId: 20 }, headers: { 'X-Agency-Id': '2' } });
    wrapper.unmount();
  });
});

it('switches between exact dates and recurrence, and retains explicit resolution for ambiguous initials', async () => {
  const wrapper = await setup();
  await wrapper.get('select').setValue('recurring');
  expect(button(wrapper, 'Read pasted agenda').element.disabled).toBe(true);
  await wrapper.findAll('input[type=date]')[1].setValue('2026-12-17');
  api.get.mockResolvedValue({ data: { ...options, clients: [...options.clients, { id: 42, label: 'Ava Harris' }] } });
  await button(wrapper, 'Refresh provider').trigger('click');
  await flushPromises();
  api.post.mockResolvedValueOnce({ data: { ...preview, previewToken: null, rows: [{ ...preview.rows[0], clientId: null,
    clientInput: 'AvHa', clientCandidateIds: [41, 42], status: 'blocked', errors: ['Multiple clients match.'] }] } });
  await button(wrapper, 'Read pasted agenda').trigger('click');
  await flushPromises();
  expect(api.post).toHaveBeenLastCalledWith('/auricwell-agenda-import/preview', expect.objectContaining({ scheduleMode: 'recurring', untilDate: '2026-12-17' }), expect.objectContaining({ headers: { 'X-Agency-Id': '2' } }));
  const select = wrapper.get('[aria-label="Client for row 1"]');
  expect(select.element.value).toBe('');
  expect(wrapper.text()).toContain('Multiple clients match.');
  await select.trigger('focus');
  await select.setValue('Ava Harris');
  await select.trigger('keydown', { key: 'ArrowDown' });
  await select.trigger('keydown', { key: 'Enter' });
  await flushPromises();
  await button(wrapper, 'Check reviewed appointments').trigger('click');
  await flushPromises();
  expect(api.post).toHaveBeenLastCalledWith('/auricwell-agenda-import/preview', expect.objectContaining({ rows: [expect.objectContaining({ clientId: 42 })] }), expect.objectContaining({ headers: { 'X-Agency-Id': '2' } }));
  wrapper.unmount();
});

async function choose(wrapper, label, query) {
  const input = wrapper.get(`input[aria-label="${label}"]`);
  await input.trigger('focus'); await input.setValue(query);
  await input.trigger('keydown', { key: 'ArrowDown' }); await input.trigger('keydown', { key: 'Enter' });
  await flushPromises();
}

it('keeps school overrides editable without asking for a legacy timed slot, and carries four-week recurrence into booking',async()=>{
  api.get.mockResolvedValue({data:{...options,locations:[{id:7,name:'Synthetic North School',placeOfService:'03',schoolId:70}]}});
  api.post.mockResolvedValueOnce({data:{...preview,rows:[{...preview.rows[0],serviceLocationId:7,schoolSlotId:999,recurrence:'EVERY_4_WEEKS',recurrenceSource:'inferred',schoolSlotWillBeAssigned:true,pastedDates:['2026-12-04','2027-01-01']}]}});
  const wrapper=await setup();
  await wrapper.get('select').setValue('recurring');await wrapper.findAll('input[type=date]')[1].setValue('2027-02-01');
  await button(wrapper,'Read pasted agenda').trigger('click');await flushPromises();
  expect(wrapper.get('select[aria-label="Repeat for row 1"]').element.value).toBe('EVERY_4_WEEKS');
  expect(wrapper.find('[aria-label="School slot for row 1"]').exists()).toBe(false);
  expect(wrapper.text()).toContain('School place is assigned automatically');
  expect(wrapper.text()).not.toContain('23:59');
  await choose(wrapper,'Location for row 1','North');
  await button(wrapper,'Check reviewed appointments').trigger('click');await flushPromises();
  expect(api.post.mock.calls.at(-1)[1].rows[0]).toMatchObject({serviceLocationId:7,schoolSlotId:null,modality:'IN_PERSON',locationOverride:true,recurrence:'EVERY_4_WEEKS'});
  wrapper.unmount();
});
const multiOptions = () => ({ ...options, clients: [...options.clients.map(client => ({ ...client, schoolIds: [70] })), { id: 42, label: 'Jamie Quinn', schoolIds: [71] }],
  services: [{ ...options.services[0], modality: 'EITHER' }], locations: [...options.locations,
    { id: 6, name: "Telehealth - In Patient's Home", placeOfService: '10', billing_office_name: 'QA North Office' },
    { id: 7, name: 'Cedar School', placeOfService: '03', schoolId: 70 }, { id: 8, name: 'Aspen School', placeOfService: '03', schoolId: 71 }] });
const multipleRows = () => [
  { ...preview.rows[0], rowId: 'first', serviceLocationId: 6, modality: 'TELEHEALTH', locationInput: 'Telehealth', schoolSlotId: 99 },
  { ...preview.rows[0], rowId: 'second', clientId: 42, clientInput: 'Jamie Quinn', serviceLocationId: 6, modality: 'TELEHEALTH' },
  { ...preview.rows[0], rowId: 'third', date: '2026-11-17', serviceLocationId: 6, modality: 'TELEHEALTH' }
];

it('filters school/day rows and bulk-applies a searched location without changing Include or unrelated visits', async () => {
  api.get.mockResolvedValue({ data: multiOptions() });
  api.post.mockResolvedValueOnce({ data: { ...preview, rows: multipleRows() } });
  const wrapper = await setup();
  await button(wrapper, 'Read pasted agenda').trigger('click'); await flushPromises();
  await wrapper.findAll('input[type=checkbox]').at(-1).setValue(true);
  await choose(wrapper, 'Filter by school', 'Cedar');
  const dateSelect = wrapper.findAll('select').find(select => select.findAll('option').some(option => option.text() === 'All dates'));
  await dateSelect.setValue('2026-11-16');
  expect(wrapper.text()).toContain('1 of 3 rows shown');
  await button(wrapper, 'Select shown rows').trigger('click');
  await choose(wrapper, 'Bulk location', 'Cedar');
  await button(wrapper, 'Apply to 1 selected rows').trigger('click');
  expect(wrapper.text()).toContain('Updated 1 rows');
  expect(button(wrapper, 'Create reviewed').element.disabled).toBe(true);
  await button(wrapper, 'Check reviewed appointments').trigger('click'); await flushPromises();
  const sent = api.post.mock.calls.at(-1)[1];
  expect(sent.rows).toHaveLength(3);
  expect(sent.rows[0]).toMatchObject({ serviceLocationId: 7, modality: 'IN_PERSON', locationOverride: true, schoolSlotId: null, include: true });
  expect(sent.rows[1]).toMatchObject({ serviceLocationId: 6, modality: 'TELEHEALTH', include: true });
  expect(sent.rows[2]).toMatchObject({ serviceLocationId: 6, modality: 'TELEHEALTH', include: true });
  expect(api.post.mock.calls.every(([url]) => url.endsWith('/preview'))).toBe(true);
  wrapper.unmount();
});

it('clears bulk selection on filter changes and shows telehealth review counts', async () => {
  api.get.mockResolvedValue({ data: multiOptions() });
  api.post.mockResolvedValueOnce({ data: { ...preview, rows: multipleRows() } });
  const wrapper = await setup(); await button(wrapper, 'Read pasted agenda').trigger('click'); await flushPromises();
  expect(wrapper.text()).toContain('3 telehealth rows');
  await button(wrapper, 'Select shown rows').trigger('click');
  expect(button(wrapper, 'Apply to 3 selected rows')).toBeTruthy();
  await wrapper.get('input[type=search]').setValue('Jamie');
  expect(wrapper.text()).toContain('1 of 3 rows shown');
  expect(button(wrapper, 'Apply to 0 selected rows').element.disabled).toBe(true);
  wrapper.unmount();
});

it('keeps a single inferred weekly row across review and marks a frequency edit as explicit', async () => {
  const wrapper = await setup(); await wrapper.get('select').setValue('recurring');
  await wrapper.findAll('input[type=date]')[1].setValue('2026-12-23');
  api.post.mockResolvedValueOnce({ data: { ...preview, rows: [{ ...preview.rows[0], recurrence: 'WEEKLY', recurrenceSource: 'inferred',
    occurrenceDates: ['2026-11-16', '2026-11-23'], pastedDates: ['2026-11-16', '2026-11-23'] }] } });
  await button(wrapper, 'Read pasted agenda').trigger('click'); await flushPromises();
  expect(wrapper.findAll('tbody tr')).toHaveLength(1);
  expect(wrapper.get('[aria-label="Repeat for row 1"]').element.value).toBe('WEEKLY');
  await wrapper.get('[aria-label="Repeat for row 1"]').setValue('ONCE');
  await button(wrapper, 'Check reviewed appointments').trigger('click'); await flushPromises();
  expect(api.post.mock.calls.at(-1)[1].rows[0]).toMatchObject({ recurrence: 'ONCE', recurrenceSource: 'manual' });
  wrapper.unmount();
});

it('links an unmatched repeating source once without changing its inferred weekly frequency', async () => {
  const wrapper = await setup(); await wrapper.get('select').setValue('recurring');
  await wrapper.findAll('input[type=date]')[1].setValue('2026-12-23');
  api.post.mockResolvedValueOnce({ data: { ...preview, previewToken: null, rows: [{ ...preview.rows[0], clientId: null, clientInput: 'Avery (Avery) Hart',
    recurrence: 'WEEKLY', recurrenceSource: 'inferred', pastedDates: ['2026-11-16', '2026-11-23'], errors: ['Choose the client from this provider’s caseload.'], status: 'blocked' }] } });
  await button(wrapper, 'Read pasted agenda').trigger('click'); await flushPromises();
  expect(wrapper.findAll('tbody tr')).toHaveLength(1);
  expect(wrapper.get('[aria-label="Repeat for row 1"]').element.value).toBe('WEEKLY');
  await choose(wrapper, 'Client for row 1', 'Avery');
  await button(wrapper, 'Check reviewed appointments').trigger('click'); await flushPromises();
  expect(api.post.mock.calls.at(-1)[1].rows).toEqual([expect.objectContaining({ clientId: 41, recurrence: 'WEEKLY', recurrenceSource: 'inferred' })]);
  expect(api.post.mock.calls.some(([url]) => url.endsWith('/commit'))).toBe(false);
  wrapper.unmount();
});

it('shows the saved school and normalized grade next to the matched client',async()=>{
 const enriched={...options,clients:[{id:41,label:'Avery Hart',grade:'8',schoolLabels:['Example School']}]};
 api.get.mockImplementation(async url=>({data:url.endsWith('/draft')?{revision:0,draft:null}:enriched}));
 const wrapper=await setup();await button(wrapper,'Read pasted agenda').trigger('click');await flushPromises();
 expect(wrapper.text()).toContain('Example School · Grade 8th');wrapper.unmount();
});
it('restores pasted work and overrides after reopening but requires a fresh preview and confirmation',async()=>{
 const saved={text:'Saved synthetic paste',weekStart:'2026-11-30',scheduleMode:'recurring',untilDate:'2026-12-29',timeZone:'America/Denver',defaults:{recurrence:'ONCE'},rows:[{...preview.rows[0],include:true,serviceOverride:true,locationOverride:true,recurrence:'BIWEEKLY'}]};
 api.get.mockImplementation(async url=>({data:url.endsWith('/draft')?{revision:4,draft:saved}:options}));
 const wrapper=mount(AuricWellAgendaImport,{props:{agencyId:2,providerId:19}});await flushPromises();
 expect(wrapper.get('textarea').element.value).toBe(saved.text);expect(wrapper.text()).toContain('Saved draft restored');
 expect(button(wrapper,'Create reviewed').element.disabled).toBe(true);
 await button(wrapper,'Check reviewed appointments').trigger('click');await flushPromises();
 expect(api.post.mock.calls.at(-1)[1].rows[0]).toMatchObject({recurrence:'BIWEEKLY',locationOverride:true});wrapper.unmount();
});

it('distinguishes new saves from previously scheduled visits while a continuation is running',async()=>{
 const wrapper=await setup();await button(wrapper,'Read pasted agenda').trigger('click');await flushPromises();
 let finish;
 api.post.mockResolvedValueOnce({data:{hasMore:true,createdSoFarCount:2,reusedSoFarCount:23,remainingCount:10,appointments:[{id:100,existing:false},{id:101,existing:false}],continuationToken:'next'}})
  .mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
 await wrapper.findAll('input[type=checkbox]').at(-1).setValue(true);await button(wrapper,'Create reviewed').trigger('click');await flushPromises();
 expect(wrapper.text()).toContain('2 new appointments saved · 23 already scheduled · 10 remaining to check');
 finish({data:{complete:true,remainingCount:0,appointments:[]}});await flushPromises();wrapper.unmount();
});
