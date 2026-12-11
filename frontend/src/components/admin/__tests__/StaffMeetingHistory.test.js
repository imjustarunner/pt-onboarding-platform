import { afterEach, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import StaffMeetingHistory from '../StaffMeetingHistory.vue';

const get = vi.hoisted(() => vi.fn());
vi.mock('../../../services/api', () => ({ default: { get } }));

const base = '/team-meetings/staff-history';
const employee = { id: 12, name: 'Example Employee', inactive: true };
const meeting = { id: 21, type: 'team', category: 'cpa', title: 'Onboarding', status: 'ACTIVE', inPerson: true, location: 'Front desk',
  startAt: '2026-12-09T22:00:00Z', endAt: '2026-12-09T23:00:00Z', timeZone: 'America/Denver', hostName: 'Example Lead' };
let wrapper;

afterEach(() => {
  wrapper?.unmount();
  vi.resetAllMocks();
});

it('shows payroll the read-only CPA attendance exception without submitting a claim',async()=>{
  get.mockImplementation(async url=>url.endsWith('/21') ? {data:{meeting,canSeeAmount:true,participants:[
    {userId:12,name:'Example Employee',claims:[],compensationReview:{minutes:0,serviceCode:'MEETING',attendanceSource:'Unrecorded',classification:'LPCC',classificationSource:'Effective compensation agreement',effectiveOn:'2026-10-01',action:'Ask the host to verify actual attendance.'}}]}} :
    {data:{meetings:[meeting],total:1,hasMore:false}});
  wrapper=mount(StaffMeetingHistory,{props:{agencyId:5}});await flushPromises();
  await wrapper.get('.meeting-heading').trigger('click');await flushPromises();
  expect(wrapper.text()).toContain('Ask the host to verify actual attendance.');
  expect(wrapper.text()).toContain('0 min · Unrecorded · MEETING');
  expect(wrapper.text()).toContain('Effective compensation agreement');
});
it('finds an inactive employee and shows their attendance and linked payroll status', async () => {
  get.mockImplementation(async (url, { params }) => {
    if (url.endsWith('/employees')) return { data: { employees: [employee] } };
    if (url.endsWith('/21')) return { data: {
      meeting: { ...meeting, scheduledBy: 'Example Scheduler' }, canSeeAmount: false, participants: [
        { userId: 12, name: employee.name, role: 'Participant', attended: true, attendanceMinutes: 55,
          claims: [{ id: 33, status: 'approved', minutes: 55, appliedAmount: 100 }] }
      ]
    } };
    return { data: { employee: params.employeeId ? employee : null, meetings: [meeting], total: 1, hasMore: false } };
  });
  wrapper = mount(StaffMeetingHistory, { props: { agencyId: 5 } });
  await flushPromises();
  await wrapper.get('.employee-search input').setValue('Example');
  await wrapper.get('.employee-search').trigger('submit');
  await flushPromises();
  await wrapper.get('.employee-results button').trigger('click');
  await flushPromises();
  expect(get).toHaveBeenCalledWith(base, expect.objectContaining({ params: expect.objectContaining({ agencyId: 5, employeeId: 12 }) }));
  expect(wrapper.get('h2').text()).toBe('Meetings for Example Employee');
  await wrapper.get('.meeting-heading').trigger('click');
  await flushPromises();
  expect(wrapper.text()).toContain('Scheduled by Example Scheduler');
  expect(wrapper.text()).toContain('Front desk');
  expect(wrapper.get('.selected-employee').text()).toContain('55 min recorded');
  expect(wrapper.text()).toContain('Claim #33 · Approved');
  expect(wrapper.text()).not.toContain('$100');
});
