import { describe, it, expect, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
const m = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('../../../store/auth',()=>({useAuthStore:()=>({user:{id:8,role:'support'}})}));
vi.mock('../../../services/api', () => ({ default: { get: m.get } }));
vi.mock('vue-router', () => ({ useRoute: () => ({ params: { organizationSlug: 'demo' } }) }));
vi.mock('../../../store/agency', () => ({ useAgencyStore: () => ({ currentAgency: { id: 450 } }) }));
vi.mock('../../../composables/useClientDisplayMode', () => ({ useClientDisplayMode: () => ({ getClientLabel: c => c.fullName, getAvatarLetters: () => 'QA' }) }));
import Panel from '../OfficeIntakeQueuePanel.vue';

describe('new enrollment saved preferences', () => {
  it('keeps demos off by default and updates the badge when the demo filter changes', async () => {
    const live = { id: 1, agencyId: 450, fullName: 'Live enrollment', clientType: 'clinical' };
    const demo = { id: 2, agencyId: 450, fullName: 'QA enrollment', clientType: 'clinical', isDemo: true };
    m.get.mockImplementation(async (url, { params } = {}) => ({
      data: {
        clients: url.endsWith('pending-office-clients')
          ? params.demo === 'all' ? [live, demo] : [live]
          : []
      }
    }));
    const wrapper = mount(Panel, { global: { stubs: { QuickPostClientToExchange: true, ClientDisplayModeToggle: true, RouterLink: true } } });
    await flushPromises();
    expect(wrapper.findAll('.oiq-tr, .oiq-card')).toHaveLength(1);
    expect(wrapper.emitted('count').at(-1)).toEqual([1]);
    await wrapper.get('[aria-label="Enrollment demos"]').setValue('all');
    await flushPromises();
    expect(wrapper.findAll('.oiq-tr, .oiq-card')).toHaveLength(2);
    expect(wrapper.emitted('count').at(-1)).toEqual([2]);
    wrapper.unmount();
  });
  it.each([
    [{ serviceSubject: 'dependent' }, 'Child / dependent'],
    [{ serviceSubject: 'representative' }, 'Adult represented'],
    [{ serviceSubject: 'on_behalf' }, 'Another person'],
    [{ adaptiveMeta: { whoFor: 'myself' } }, 'Self'],
    [{}, 'Not recorded']
  ])('displays only the recorded enrollment subject: %j', async (subject, expected) => {
    const client = { id: 2415, fullName: 'Synthetic Client', clientType: 'clinical', ...subject };
    m.get.mockImplementation(async url => ({ data: url.endsWith('pending-office-clients') ? { clients: [client] } : url === '/users' || url.endsWith('/notes') ? [] : {} }));
    const wrapper = mount(Panel, { global: { stubs: { QuickPostClientToExchange: true, ClientDisplayModeToggle: true, RouterLink: true } } });
    await flushPromises();
    await wrapper.find('.oiq-tr, .oiq-card').trigger('click');
    await flushPromises();
    const field = wrapper.findAll('.oiq-detail-label').find(label => label.text() === 'For').element.parentElement;
    expect(field.querySelector('.oiq-detail-value').textContent).toBe(expected);
    wrapper.unmount();
  });
  it.each([['flexible', 'Flexible'], ['2pm', '2pm'], ['after 4:15 PM on school days', 'after 4:15 PM on school days']])('preserves legacy time answer %s until structured times are saved', async (saved, displayed) => {
    const client = { id: 2319, fullName: 'Synthetic Adult', clientType: 'office',
      intakePreferences: { preferredDays: ['Monday'], preferredTimeOfDay: saved, timezone: 'America/Denver' } };
    m.get.mockImplementation(async url => ({ data: url.endsWith('pending-office-clients') ? { clients: [client] } : url === '/users' || url.endsWith('/notes') ? [] : {} }));
    const w = mount(Panel, { global: { stubs: { QuickPostClientToExchange: true, ClientDisplayModeToggle: true, RouterLink: true } } });
    await flushPromises();
    await w.find('.oiq-tr, .oiq-card').trigger('click');
    await flushPromises();
    expect(w.text()).toContain(`Preferred times: ${displayed}`);
    expect(w.text()).toContain('Days: Monday');
    expect(w.text()).toContain('Time zone: America/Denver');
    w.unmount();
  });
  it('shows the stored calendar DOB and structured scheduling windows when opened', async () => {
    const client = { id: 2319, fullName: 'Synthetic Adult', dateOfBirth: '1990-04-04T00:00:00.000Z', clientType: 'office',
      intakePreferences: { preferredModality: 'in_person', preferredLocation: 'Colorado Springs', preferredTimeOfDay: 'flexible',
        exchangeSchedule: { days: ['Monday', 'Tuesday'], periods: ['afternoon'], timezone: 'America/Denver',
          windows: [{ day: 'Monday', start: '14:00', end: '15:30' }] } } };
    m.get.mockImplementation(async url => ({ data: url.endsWith('pending-office-clients') ? { clients: [client] } : url === '/users' || url.endsWith('/notes') ? [] : {} }));
    const w = mount(Panel, { global: { stubs: { QuickPostClientToExchange: true, ClientDisplayModeToggle: true, RouterLink: true } } });
    await flushPromises();
    await w.find('.oiq-tr, .oiq-card').trigger('click');
    await flushPromises();
    expect(w.text()).toContain('Apr 4, 1990');
    expect(w.text()).not.toContain('1990-04-04T');
    expect(w.text()).toContain('Colorado Springs');
    expect(w.text()).toContain('Monday');
    expect(w.text()).toContain('Preferred times: Afternoon');
    expect(w.text()).not.toContain('Flexible');
    expect(w.text()).toContain('2:00 PM');
    expect(w.text()).toContain('3:30 PM');
    expect(w.text()).toContain('America/Denver');
    w.unmount();
  });
});
