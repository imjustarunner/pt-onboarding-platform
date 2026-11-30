import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import ProviderDayPlanner from '../ProviderDayPlanner.vue';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(async()=>({data:{revision:1}})) }));
vi.mock('../../../services/api', () => ({ default: api }));
const options = {
  timeZone: 'America/Denver',
  clients: [
    { id: 41, label: 'Alex Example', schools: [{ id: 50, days: ['Monday'] }] },
    { id: 42, label: 'Casey Example', schools: [], defaultLocationId: 5 },
    { id: 43, label: 'Jordan Example', schools: [], defaultLocationId: 5 }
  ],
  locations: [{ id: 5, name: 'Main office', placeOfService: '11', officeId: 1 },
    { id: 6, name: 'Oak School', placeOfService: '03', schoolId: 50 }],
  schoolSlots: [],
  services: ['90832', '90834', '90837'].map((serviceCode, index) => ({
    id: index + 1, serviceCode, name: 'Therapy', modality: 'EITHER', defaultDurationMinutes: 50
  }))
};

const button = (wrapper, label) => wrapper.findAll('button').find(item => item.text().includes(label));
let wrapper;
beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-27T12:00:00Z'));
  api.get.mockImplementation(async url => ({ data: url.endsWith('/options') ? options : { busy: [{ start: '08:00', end: '08:30' }], reservations: [] } }));
  api.post.mockImplementation(async (url, body) => ({ data: url.endsWith('/preview') ? {
    rows: body.rows.map(row => ({ ...row, officeRooms: [], errors: [], warnings: [] })),
    summary: { newAppointments: body.rows.length, existingAppointments: 0, blockedRows: 0 }, previewToken: 'checked'
  } : { complete: true, createdCount: body.rows.length, existingCount: 0 } }));
});
afterEach(() => { wrapper?.unmount(); wrapper = undefined; vi.useRealTimers(); });

async function open() {
  wrapper = mount(ProviderDayPlanner, { props: { agencyId: 2, providerId: 7, initialDate: '2026-11-30' } });
  await flushPromises();
  return wrapper;
}

describe('provider day planner', () => {
  it('shows the assigned school weekday, places a client by drag, and updates the end when the code changes', async () => {
    await open();
    expect(wrapper.text()).toContain('Oak School');
    expect(wrapper.text()).toContain('Office / community clients');
    expect(wrapper.get('button[aria-label="8:00 AM, occupied"]').element.disabled).toBe(true);
    await button(wrapper, 'Alex Example').trigger('dragstart', { dataTransfer: { setData: vi.fn() } });
    await wrapper.get('button[aria-label="9:00 AM"]').trigger('drop');
    const row = wrapper.get('.draft-row');
    expect(row.findAll('select').map(field => field.element.value)).toEqual(['2', 'ONCE']);
    expect(row.get('[role=combobox]').element.value).toBe('Oak School');
    expect(row.findAll('input[type=time]').map(field => field.element.value)).toEqual(['09:00', '09:45']);
    await row.get('select').setValue('1');
    expect(row.findAll('input[type=time]')[1].element.value).toBe('09:30');
    await row.get('select').setValue('3');
    expect(row.findAll('input[type=time]')[1].element.value).toBe('10:00');
    await wrapper.get('input[type=date]').setValue('2026-12-01');
    await flushPromises();
    expect(wrapper.text()).toContain('Oak School');
    expect(wrapper.find('.draft-row').exists()).toBe(false);
    await wrapper.get('input[type=date]').setValue('2026-11-30');
    expect(wrapper.get('.draft-row').text()).toContain('Alex Example');
  });

  it('requests one revalidated room for the entire office block and saves only after a preview', async () => {
    await open();
    await button(wrapper, 'Casey Example').trigger('click');
    await wrapper.get('button[aria-label="9:15 AM"]').trigger('click');
    await button(wrapper, 'Jordan Example').trigger('click');
    await wrapper.get('button[aria-label="11:00 AM"]').trigger('click');
    expect(wrapper.text()).toContain('2 office visits · 1h 30m');
    const room = { officeId: 1, office: 'Main office', roomId: 10, room: 'Room A', date: '2026-11-30',
      weekday: 1, startHour: 9, endHour: 12, timeZone: 'America/Denver' };
    api.get.mockResolvedValueOnce({ data: { rooms: [room], awaiting: [] } });
    await button(wrapper, 'Find a room').trigger('click'); await flushPromises();
    expect(api.get).toHaveBeenLastCalledWith('/auricwell-agenda-import/planner/office-options', expect.objectContaining({
      params: { agencyId: 2, providerId: 7, date: '2026-11-30', startTime: '09:15', endTime: '11:45' }
    }));
    api.post.mockResolvedValueOnce({ data: { id: 501 } });
    await button(wrapper, 'Request and use this office').trigger('click'); await flushPromises();
    expect(api.post).toHaveBeenLastCalledWith('/availability/office-requests', expect.objectContaining({
      preferredOfficeIds: [1], preferredRoomIds: [10], requirePreferredRoom: true,
      slots: [{ weekday: 1, startHour: 9, endHour: 12, roomId: 10 }]
    }), expect.any(Object));
    expect(wrapper.text()).toContain('Room request #501 is awaiting approval');
    expect(button(wrapper, 'Book appointments')).toBeUndefined();
    await button(wrapper, 'Check appointments').trigger('click'); await flushPromises();
    await button(wrapper, 'Book appointments').trigger('click'); await flushPromises();
    expect(api.post.mock.calls.map(([url]) => url)).toEqual(['/availability/office-requests',
      '/auricwell-agenda-import/planner/preview', '/auricwell-agenda-import/planner/commit']);
    expect(wrapper.emitted('saved')).toHaveLength(1);
  });
});

it('shows and searches full client names and their school, including on other weekdays', async () => {
  await open();
  await wrapper.get('input[type=search]').setValue('Oak');
  expect(button(wrapper, 'Alex Example')).toBeTruthy();
  expect(button(wrapper, 'Casey Example')).toBeUndefined();
  await wrapper.get('input[type=date]').setValue('2026-12-01');
  await flushPromises();
  expect(wrapper.get('.client-group h4').text()).toBe('Oak School');
});
it('defaults attendance and service, changes the psychotherapy code with actual minutes and preserves duration on a time move', async () => {
  await open(); await button(wrapper, 'Casey Example').trigger('click');
  await wrapper.get('button[aria-label="9:15 AM"]').trigger('click');
  const row = wrapper.get('.draft-row');
  expect(row.text()).toContain('45 minutes');
  expect(row.get('input[readonly]').element.value).toBe('Client Only');
  await row.get('input[type=number]').setValue('60');
  expect(row.get('select').element.value).toBe('3');
  expect(row.findAll('input[type=time]')[1].element.value).toBe('10:15');
  await row.findAll('input[type=time]')[0].setValue('10:00');
  expect(row.findAll('input[type=time]')[1].element.value).toBe('11:00');
  await row.findAll('input[type=time]')[1].setValue('10:30');
  expect(row.get('select').element.value).toBe('1');
  expect(row.get('input[type=number]').element.value).toBe('30');
});
it('offers all repeat frequencies and sends a bounded 30-day series to preview', async () => {
  await open(); await button(wrapper, 'Casey Example').trigger('click');
  await wrapper.get('button[aria-label="9:15 AM"]').trigger('click');
  const row = wrapper.get('.draft-row');
  const recurrence = row.findAll('select')[1];
  expect(recurrence.findAll('option').map(o=>o.element.value)).toEqual(['ONCE','WEEKLY','BIWEEKLY','EVERY_3_WEEKS','EVERY_4_WEEKS','MONTHLY']);
  await recurrence.setValue('BIWEEKLY');
  expect(row.get('input[type=date]').attributes('max')).toBe('2026-12-29');
  expect(row.text()).toContain('3 visits');
  expect(wrapper.text()).toContain('3 visits · 2h 15m total');
  expect(row.text()).toContain('Extend this series');
  await button(wrapper, 'Check appointments').trigger('click'); await flushPromises();
  expect(api.post.mock.calls[0][1].rows[0]).toMatchObject({recurrence:'BIWEEKLY',untilDate:'2026-12-29',attendance:'CLIENT_ONLY'});
});
it('uses a searchable app location list and keeps required school defaults', async () => {
  await open(); await button(wrapper, 'Alex Example').trigger('click');
  await wrapper.get('button[aria-label="9:15 AM"]').trigger('click');
  const input = wrapper.get('.draft-row [role=combobox]');
  await input.trigger('focus'); await input.setValue('Oak');
  expect(document.body.querySelector('[role=listbox]').textContent).toContain('Oak School');
  expect(document.body.querySelector('[role=listbox]').textContent).not.toContain('Main office');
});
it('continues signed batches until the full series is saved, with progress and without rebooking completed visits', async () => {
  await open(); await button(wrapper, 'Casey Example').trigger('click');
  await wrapper.get('button[aria-label="9:15 AM"]').trigger('click');
  await wrapper.get('.draft-row').findAll('select')[1].setValue('WEEKLY');
  await button(wrapper, 'Check appointments').trigger('click'); await flushPromises();
  api.post.mockResolvedValueOnce({data:{complete:false,hasMore:true,continuationToken:'next-batch',completedCount:4,totalCount:5,appointments:[1,2,3,4].map(id=>({id,existing:false}))}})
    .mockResolvedValueOnce({data:{complete:true,completedCount:5,totalCount:5,appointments:[{id:5,existing:false}],createdCount:1,existingCount:0}});
  await button(wrapper, 'Book appointments').trigger('click'); await flushPromises();
  expect(api.post.mock.calls.at(-1)[1].previewToken).toBe('next-batch');
  expect(wrapper.text()).toContain('Booked 5 new appointments');
  expect(wrapper.text()).toContain('Extend each series from an appointment');
  expect(wrapper.emitted('saved')[0][0].appointments).toHaveLength(5);
});

it('shows each school client grade and restores unfinished plans on re-entry',async()=>{
 const enriched={...options,clients:options.clients.map(c=>c.id===41?{...c,grade:'5'}:c)};
 api.get.mockImplementation(async url=>({data:url.endsWith('/options')?enriched:url.endsWith('/draft')?{revision:2,draft:{date:'2026-11-30',drafts:{'2026-11-30':[{rowId:'restored',clientId:41,date:'2026-11-30',startTime:'09:00',endTime:'09:45',tenantServiceId:2,serviceLocationId:6,recurrence:'BIWEEKLY',untilDate:'2026-12-29',durationMinutes:45}]}}}:{busy:[],reservations:[]}}));
 await open();expect(wrapper.text()).toContain('Oak School · Grade 5th');
 expect(wrapper.get('.draft-row').text()).toContain('Alex Example');expect(wrapper.get('.draft-row').findAll('select')[1].element.value).toBe('BIWEEKLY');
 expect(button(wrapper,'Book appointments')).toBeUndefined();
});
