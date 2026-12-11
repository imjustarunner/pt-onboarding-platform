import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import WorkHoursEditor from '../WorkHoursEditor.vue';

const get = vi.hoisted(() => vi.fn());
vi.mock('../../../services/api', () => ({ default: { get } }));
vi.mock('../../../store/agency', () => ({ useAgencyStore: () => ({ currentAgency: null }) }));

let wrapper;
afterEach(() => {
  wrapper?.unmount();
  vi.resetAllMocks();
});

describe('Planned Out from an employee schedule', () => {
  it('opens for the schedule owner without a selected organization in the header', async () => {
    get.mockImplementation(async url => url.endsWith('/agencies')
      ? { data: { agencies: [{ id: 5, name: 'Example practice' }] } }
      : { data: { timezone: 'America/New_York' } });
    wrapper = mount(WorkHoursEditor, { props: {
      userId: 21, forceOpen: true, scheduleTimeZone: 'America/Denver'
    } });
    await flushPromises();
    const button = wrapper.get('[data-testid="work-hours-set-vacation"]');
    expect(button.element.disabled).toBe(false);
    await button.trigger('click');
    await flushPromises();
    expect(get).toHaveBeenCalledWith('/availability/providers/21/day-cancellation/agencies', { skipGlobalLoading: true });
    const modal = document.body.querySelector('dialog.pom-dialog');
    expect(modal.open).toBe(true);
    expect(modal.querySelector('input[type="checkbox"]').checked).toBe(true);
    expect(modal.textContent).toContain('Example practice');
    expect(modal.textContent).toContain('Mountain Time');
  });

  it('gives a retryable error when no scheduling access is available', async () => {
    get.mockImplementation(async url => {
      if (url.endsWith('/agencies')) throw new Error('Request failed');
      return { data: {} };
    });
    wrapper = mount(WorkHoursEditor, { props: { userId: 21, forceOpen: true } });
    await flushPromises();
    await wrapper.get('[data-testid="work-hours-set-vacation"]').trigger('click');
    await flushPromises();
    expect(wrapper.get('[role="alert"]').text()).toContain('Could not open Planned Out');
    expect(wrapper.get('[data-testid="work-hours-set-vacation"]').element.disabled).toBe(false);
  });
});
