import { mount, flushPromises } from '@vue/test-utils';
import { beforeEach, it, expect, vi } from 'vitest';
const m = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  replace: vi.fn(),
  query: {}
}));
vi.mock('vue-router', () => ({
  useRoute: () => ({ query: m.query, params: { organizationSlug: 'itsco' } }),
  useRouter: () => ({ replace: m.replace, push: vi.fn() })
}));
vi.mock('../../services/api', () => ({
  default: { get: m.get, post: m.post }
}));
vi.mock('../admin/OfficeCoverageFlagsView.vue', () => ({
  default: { template: '<div>Reported conflicts</div>' }
}));
import View from '../admin/OfficeApprovalsView.vue';
const request = (key, name, source) => ({
  key,
  providerName: name,
  sourceLabel: source,
  startDate: '2026-10-30',
  frequencyLabel: 'Every 2 weeks',
  timezone: 'America/Denver',
  slots: [{ startHour: 17, endHour: 19 }],
  roomRequest: true,
  openToAlternativeRoom: true
});
const requests = [
  request('intake:878', 'Randy', 'Availability request'),
  request('booking:36', 'Chase', 'Calendar request'),
  request('booking:39', 'Halle', 'Calendar request')
];
const context = {
  request: requests[0],
  rooms: [
    {
      roomId: 5,
      officeId: 1,
      officeName: 'Windchime',
      roomLabel: '#5',
      available: false,
      reason: 'Already booked on November 13',
      requested: true
    },
    {
      roomId: 6,
      officeId: 1,
      officeName: 'Windchime',
      roomLabel: '#6',
      available: true,
      timezone: 'America/Denver',
      window: {
        startDate: '2026-10-30',
        checkedDates: ['2026-10-30', '2026-11-13']
      }
    }
  ],
  warnings: [],
  window: { startDate: '2026-10-30' },
  horizon: 'All remaining requested occurrences.'
};
beforeEach(() => {
  vi.clearAllMocks();
  m.query = {};
  m.get.mockImplementation(async (url) => ({
    data: url.endsWith('/context') ? context : { requests }
  }));
  m.post.mockResolvedValue({ data: { ok: true } });
});
const mountView = () =>
  mount(View, {
    global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } }
  });
it('shows Randy, Chase and Halle in one queue without switching request-source tabs', async () => {
  const w = mountView();
  await flushPromises();
  for (const name of ['Randy', 'Chase', 'Halle'])
    expect(w.text()).toContain(name);
  expect(w.findAll('.request')).toHaveLength(3);
  expect(w.text()).not.toContain('Calendar / Provider Update requests');
  w.unmount();
});
it('shows recurrence conflicts, requires an available room and confirms the precise room before deciding', async () => {
  const w = mountView();
  await flushPromises();
  await w.find('.request').trigger('click');
  await flushPromises();
  expect(w.text()).toContain('Already booked on November 13');
  const radios = w.findAll('input[type=radio]');
  expect(radios[0].attributes('disabled')).toBeDefined();
  let button = w.findAll('button').find((b) => b.text() === 'Review approval');
  expect(button.attributes('disabled')).toBeDefined();
  await radios[1].setValue();
  expect(button.attributes('disabled')).toBeDefined();
  await w.get('.alternative-warning input').setValue(true);
  expect(button.attributes('disabled')).toBeUndefined();
  await button.trigger('click');
  expect(w.find('.confirmation').text()).toContain('#6');
  expect(w.find('.confirmation').text()).toContain('5pm–7pm');
  await w
    .findAll('button')
    .find((b) => b.text() === 'Confirm approval')
    .trigger('click');
  await flushPromises();
  expect(m.post).toHaveBeenCalledWith(
    '/office-schedule/approvals/intake%3A878/decision',
    expect.objectContaining({ action: 'approve', roomId: 6, acknowledgeAlternativeRoom: true }),
    expect.objectContaining({skipGlobalLoading:true})
  );
  w.unmount();
});
it('does not enable approval after failed conflict loading', async () => {
  m.get.mockImplementation(async (url) => {
    if (url.endsWith('/context')) throw new Error('network failure');
    return { data: { requests } };
  });
  const w = mountView();
  await flushPromises();
  await w.find('.request').trigger('click');
  await flushPromises();
  expect(w.text()).toContain('Approval is disabled');
  expect(w.findAll('button').some((b) => b.text() === 'Confirm approval')).toBe(
    false
  );
  w.unmount();
});
it('requires acknowledgment of an existing provider reservation and supports direct notification links', async () => {
  m.query = { request: 'intake:878' };
  m.get.mockImplementation(async (url) => ({
    data: url.endsWith('/context')
      ? {
          ...context,
          warnings: [
            {
              message: 'Already reserved in Room 4',
              startAt: '2026-10-30 23:00:00'
            }
          ]
        }
      : { requests }
  }));
  const w = mountView();
  await flushPromises();
  await w.findAll('input[type=radio]')[1].setValue();
  const approve = w
    .findAll('button')
    .find((b) => b.text() === 'Review approval');
  expect(approve.attributes('disabled')).toBeDefined();
  await w.get('.alternative-warning input').setValue(true);
  await w.findAll('input[type=checkbox]').find(input=>!input.element.closest('.alternative-warning')).setValue(true);
  expect(approve.attributes('disabled')).toBeUndefined();
  expect(w.find('.workspace').classes()).toContain('detail-open');
  await w.find('.back').trigger('click');
  expect(w.find('.workspace').classes()).not.toContain('detail-open');
  w.unmount();
});
it('requires a typed denial reason and sends it with the decision from an embedded review',async()=>{
 const w=mount(View,{props:{embedded:true,requestKey:'intake:878'},global:{stubs:{RouterLink:true}}});
 await flushPromises();
 expect(w.find('.queue').exists()).toBe(false);
 await w.findAll('button').find(b=>b.text()==='Deny request').trigger('click');
 const confirm=w.get('.confirmation .btn-danger');
 expect(confirm.attributes('disabled')).toBeDefined();
 await w.get('textarea').setValue('Requested times need to be changed; please contact the CPA.');
 expect(confirm.attributes('disabled')).toBeUndefined();await confirm.trigger('click');await flushPromises();
 expect(m.post).toHaveBeenCalledWith('/office-schedule/approvals/intake%3A878/decision',expect.objectContaining({action:'deny',approverComment:'Requested times need to be changed; please contact the CPA.'}),expect.objectContaining({skipGlobalLoading:true}));
 expect(w.emitted('decided')).toBeTruthy();w.unmount();
});
it('shows the requested room and attached session before compact alternative room choices',async()=>{
 m.get.mockImplementation(async url=>({data:url.endsWith('/context')?{...context,request:{...requests[0],clientLinked:true},rooms:[{...context.rooms[1],requested:false},{...context.rooms[1],roomId:10,roomLabel:'Office #10',requested:true}]}:{requests}}));
 const w=mountView();await flushPromises();await w.get('.request').trigger('click');await flushPromises();
 expect(w.get('.request-facts').text()).toContain('Windchime · Office #10');expect(w.get('.request-facts').text()).toContain('Client session attached');
 expect(w.findAll('.room')).toHaveLength(1);expect(w.get('.room').text()).toContain('Office #10');
 await w.get('.alternatives-toggle').trigger('click');expect(w.findAll('.room')).toHaveLength(2);
 expect(w.findAll('.room')[0].text()).toContain('Office #10');w.unmount();
});
it('removes a decided request immediately while the background queue refresh is slow',async()=>{
 const w=mountView();await flushPromises();await w.get('.request').trigger('click');await flushPromises();
 await w.findAll('button').find(button=>button.text()==='Deny request').trigger('click');await w.get('textarea').setValue('Please request future dates.');
 m.get.mockImplementation(()=>new Promise(()=>{}));
 await w.get('.confirmation .btn-danger').trigger('click');await flushPromises();
 expect(w.findAll('.request').map(row=>row.text()).join(' ')).not.toContain('Randy');
 expect(w.text()).toContain('Decision saved');expect(w.vm.$.setupState.saving).toBe(false);w.unmount();
});

it('defaults to current dates, keeps ended requests accessible, and searches within the selected view', async () => {
  const past = { ...request('booking:1', 'Historical Provider', 'Calendar request'), id: 1, startDate: '2026-02-19', pastRequestedTime: true };
  m.get.mockResolvedValue({ data: { requests: [...requests, past] } });
  const w = mountView(); await flushPromises();
  expect(w.findAll('.request')).toHaveLength(3);
  expect(w.get('h1 .count').text()).toBe('3');
  expect(w.get('.queue-periods').text()).toContain('Past dates (1)');
  expect(w.findAll('.request').some(row => row.text().includes('Historical Provider'))).toBe(false);
  await w.findAll('.queue-periods button').find(button => button.text() === 'Past dates (1)').trigger('click');
  expect(w.findAll('.request')).toHaveLength(1);
  expect(w.get('.request').text()).toContain('Past dates · unresolved');
  await w.get('input[type=search]').setValue('Chase');
  expect(w.findAll('.request')).toHaveLength(0);
  expect(w.text()).toContain('No requests match this view.');
  await w.get('input[type=search]').setValue('');
  await w.findAll('.queue-periods button').find(button => button.text() === 'All pending (4)').trigger('click');
  expect(w.findAll('.request')).toHaveLength(4);
  expect(m.post).not.toHaveBeenCalled(); w.unmount();
});

it('opens an ended request from a notification and explains that session details do not confirm a room', async () => {
  const past = { ...request('booking:63', 'Historical Session', 'Calendar request'), id: 63, clientLinked: true, pastRequestedTime: true };
  m.query = { request: past.key };
  m.get.mockImplementation(async url => ({ data: url.endsWith('/context') ? { ...context, request: past } : { requests: [past, ...requests] } }));
  const w = mountView(); await flushPromises();
  expect(w.findAll('.request')).toHaveLength(1);
  expect(w.get('.queue-periods button[aria-pressed=true]').text()).toBe('Past dates (1)');
  expect(w.get('.past-request').text()).toContain('still unresolved');
  expect(w.get('.session-pending').text()).toContain('does not confirm a room reservation');
  expect(w.get('.request-facts').text()).toContain('room request is still pending');
  expect(m.post).not.toHaveBeenCalled(); w.unmount();
});

it('shows the next remaining weekly date while retaining the original series anchor', async () => {
  const ongoing = { ...requests[1], startDate: '2026-02-19', nextRequestedDate: '2026-12-10', pastRequestedTime: false };
  m.get.mockResolvedValue({ data: { requests: [ongoing] } });
  const w = mountView(); await flushPromises();
  expect(w.get('.request').text()).toContain('Next: Thu, Dec 10, 2026');
  expect(w.get('.request').text()).toContain('Series began Thu, Feb 19, 2026');
  w.unmount();
});
