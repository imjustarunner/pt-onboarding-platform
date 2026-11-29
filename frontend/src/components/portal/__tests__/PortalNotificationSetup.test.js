import { beforeEach, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import Setup from '../PortalNotificationSetup.vue';
import api from '../../../services/api';
vi.mock('../../../services/api', () => ({ default: { get: vi.fn(), put: vi.fn(), post: vi.fn() } }));
const response = (complete = false, sms = false) => ({ data: { complete, smsStatus: 'needs_consent', phoneLastFour: '0101', textConsent:{version:'v1',disclosure:'Both services disclosure',phone:'+13035550101',senderNumbers:{reminders:'+13035550102',care:'+13035550103'}}, preferences: { isDefault: !complete, channels: { email: true, sms }, optionalRemindersEnabled: true, confirmationRequestsEnabled: true, providerPushedUpdatesEnabled: true, schedulingChangesEnabled: true } } });
beforeEach(() => { vi.resetAllMocks(); api.get.mockResolvedValue(response()); api.put.mockResolvedValue({ data: {} }); });
it('makes notification review a primary task and completes when texts are declined', async () => {
  const w = mount(Setup, { props: { clientId: 1 } }); await flushPromises();
  expect(w.text()).toContain('Priority task'); expect(w.find('form').exists()).toBe(true);
  api.get.mockResolvedValue(response(true));
  await w.find('form').trigger('submit'); await flushPromises();
  expect(api.put).toHaveBeenCalledWith('/guardian-portal/clients/1/reminder-preferences', expect.objectContaining({ channels: { email: true, sms: false } }));
  expect(w.text()).toContain('Notification setup is complete.'); expect(w.find('form').exists()).toBe(false); w.unmount();
});
it('activates both services after displaying the disclosure and an affirmative confirmation', async () => {
  api.get.mockResolvedValue(response(false,true));api.post.mockResolvedValue({data:{activated:true,outcomes:{reminders:{confirmation:'accepted'},care:{confirmation:'accepted'}}}});
  const w=mount(Setup,{props:{clientId:1}});await flushPromises();
  expect(w.text()).toContain('Both services disclosure');expect(w.text()).toContain('+13035550103');
  expect(api.post).not.toHaveBeenCalled();
  await w.findAll('button').find(b=>b.text().includes('activate both')).trigger('click');await flushPromises();
  expect(api.post).toHaveBeenCalledWith('/guardian-portal/clients/1/notification-setup/sms-consent',expect.objectContaining({confirm:'yes',version:'v1',phone:'+13035550101',disclosure:'Both services disclosure',requestKey:expect.any(String)}));
  expect(w.text()).toContain('Check each texting number');w.unmount();
});
it('does not fetch or modify private settings in preview', async () => {
  const w = mount(Setup, { props: { clientId: 1, preview: true } }); await flushPromises();
  expect(api.get).not.toHaveBeenCalled(); expect(w.find('section').exists()).toBe(false); w.unmount();
});
it('ignores responses for a previously selected client', async () => {
  let old; api.get.mockImplementationOnce(() => new Promise(resolve => { old = resolve; })).mockResolvedValue(response(true));
  const w = mount(Setup, { props: { clientId: 1 } }); await w.setProps({ clientId: 2 }); await flushPromises();
  old(response()); await flushPromises(); expect(w.text()).toContain('Preferences saved'); expect(w.text()).not.toContain('Priority task'); w.unmount();
});
