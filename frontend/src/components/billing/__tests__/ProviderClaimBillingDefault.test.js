import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import ProviderClaimBillingDefault from '../ProviderClaimBillingDefault.vue';
import api from '../../../services/api';
vi.mock('../../../services/api', () => ({default: {get: vi.fn(), patch: vi.fn()}}));

const options = [{id: 22, name: 'Avery Mentor', supervisorType: 'clinical'}];
const path = '/medical-billing/claim-billing-mode';
const self = {mode: 'self', supervisors: options};
const supervised = {mode: 'billing_supervisor', billingSupervisorUserId: 22, preferredSupervisorUserId: 22, supervisors: options};
const open = (props = {}) => mount(ProviderClaimBillingDefault, {props: {agencyId: 7, userId: 9, providerName: 'Riley', ...props}});

describe('provider billing default', () => {
  beforeEach(() => vi.resetAllMocks());
  it('reads and saves for the selected provider and practice, preserving a comparison provider', async () => {
    const settings = new Map([[9, self], [10, self]]);
    api.get.mockImplementation(async (_, {params}) => ({data: settings.get(params.userId)}));
    api.patch.mockImplementation(async (_, payload) => {
      settings.set(payload.userId, supervised);
      return {data: settings.get(payload.userId)};
    });
    const wrapper = open();
    await flushPromises();
    expect(api.get).toHaveBeenCalledWith(path, {params: {agencyId: 7, userId: 9}, skipGlobalLoading: true});
    expect(api.patch).not.toHaveBeenCalled();
    await wrapper.find('select').setValue('billing_supervisor');
    await wrapper.findAll('select')[1].setValue(22);
    await wrapper.find('form').trigger('submit');
    await flushPromises();
    expect(api.patch).toHaveBeenCalledWith(path, {agencyId: 7, userId: 9, mode: 'billing_supervisor', billingSupervisorUserId: 22}, {skipGlobalLoading: true});
    expect(wrapper.text()).toContain('default saved');
    await wrapper.setProps({userId: 10});
    await flushPromises();
    expect(wrapper.find('select').element.value).toBe('self');
    await wrapper.setProps({userId: 9});
    await flushPromises();
    expect(wrapper.findAll('select')[1].element.value).toBe('22');
    expect(api.patch).toHaveBeenCalledTimes(1);
  });

  it('never presents a failed or stale read as a self-billing preference', async () => {
    let resolveOld;
    api.get.mockImplementationOnce(() => new Promise(resolve => {resolveOld = resolve;}))
      .mockRejectedValueOnce(new Error('temporary')).mockResolvedValueOnce({data: supervised});
    const wrapper = open();
    await wrapper.setProps({userId: 10});
    await flushPromises();
    resolveOld({data: self});
    await flushPromises();
    expect(wrapper.find('form').exists()).toBe(false);
    await wrapper.get('button').trigger('click');
    await flushPromises();
    expect(wrapper.find('select').element.value).toBe('billing_supervisor');
  });

  it('shows the designated billing assignment that takes priority over a preferred clinician', async () => {
    const designated = {id: 23, name: 'Jules Billing', supervisorType: 'billing'};
    api.get.mockResolvedValue({data: {...supervised, billingSupervisorUserId: 23, supervisors: [...options, designated]}});
    const wrapper = open({viewOnly: true});
    await flushPromises();
    expect(wrapper.findAll('select')[1].element.value).toBe('23');
    expect(wrapper.text()).toContain('Jules Billing, takes priority');
    expect(wrapper.find('fieldset').element.disabled).toBe(true);
    await wrapper.find('form').trigger('submit');
    expect(api.patch).not.toHaveBeenCalled();
  });
});
