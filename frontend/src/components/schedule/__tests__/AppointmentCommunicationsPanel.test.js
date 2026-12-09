import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import Panel from '../AppointmentCommunicationsPanel.vue';
import AppointmentConversa from '../AppointmentConversa.vue';
import api from '../../../services/api';
vi.mock('../../../services/api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));
const row = (id, deliveryId, status) => ({ id, channel: 'email', kind: 'cancellation', createdAt: '2026-10-20 14:00:00', metadata: { cancellationDeliveryId: deliveryId, deliveryStatus: status, body: 'Your appointment was canceled due to provider illness.', clientFacingReason: 'Provider illness', recipient: 'client@example.test' } });
beforeEach(() => vi.clearAllMocks());
describe('session communication delivery history', () => {
  it('offers retry only for the latest definitely unsent delivery and preserves prior attempts', async () => {
    api.get.mockResolvedValue({ data: { communications: [row(1, 12, 'failed'), row(2, 12, 'sent'), row(3, 13, 'review'), row(4, 14, 'held'), row(5, 15, 'sending'), row(6, 16, 'skipped'), row(7, 17, 'failed')] } });
    const wrapper = mount(Panel, { props: { appointmentId: 5 } }); await flushPromises();
    expect(wrapper.findAll('li')).toHaveLength(7);
    const retryButtons = wrapper.findAll('button').filter(button => button.text() === 'Retry unsent notification');
    expect(retryButtons).toHaveLength(2);
    expect(wrapper.findAll('li').filter(li => li.find('button').exists()).map(li => li.attributes('data-delivery-id'))).toEqual(['17', '16']);
    expect(wrapper.text()).toContain('manual review required'); expect(wrapper.text()).toContain('Provider illness');
  });
  it('retries once through the cancellation delivery endpoint and reloads the resulting status', async () => {
    api.get.mockResolvedValueOnce({ data: { communications: [row(1, 12, 'failed')] } }).mockResolvedValue({ data: { communications: [row(2, 12, 'sent'), row(1, 12, 'failed')] } });
    api.post.mockResolvedValue({ data: { ok: true } });
    const wrapper = mount(Panel, { props: { appointmentId: 5 } }); await flushPromises();
    await wrapper.find('li button').trigger('click'); await flushPromises();
    expect(api.post).toHaveBeenCalledWith('/appointments/5/cancellation-notifications/12/retry', {}, { skipGlobalLoading: true });
    expect(wrapper.findAll('li button')).toHaveLength(0); expect(wrapper.text()).toContain('rechecked');
  });
  it('shows a delivery failure without claiming a resend succeeded', async () => {
    api.get.mockResolvedValue({ data: { communications: [row(1, 12, 'failed')] } });
    api.post.mockRejectedValue({ response: { data: { error: { message: 'Delivery is uncertain; review required' } } } });
    const wrapper = mount(Panel, { props: { appointmentId: 5 } }); await flushPromises();
    await wrapper.find('li button').trigger('click'); await flushPromises();
    expect(wrapper.find('[role=alert]').text()).toContain('Delivery is uncertain'); expect(wrapper.text()).not.toContain('was rechecked');
  });
});
it('distinguishes notification outcomes, free-text replies and authorized secure session comments',async()=>{
 api.get.mockImplementation(async url=>({data:url.includes('secure-session-comments')?{comments:[{id:41,body:'Secure preparation comment',author:{name:'Provider Example'},createdAt:'2026-11-13T18:00:00Z',isOwn:true}]}:{timeline:[{id:'reminder-1',category:'notifications',kind:'Scheduled reminder',channel:'sms',createdAt:'2026-11-13T17:00:00Z',metadata:{deliveryStatus:'failed',reason:'Text not accepted'}},{id:'communication-2',category:'replies',direction:'inbound',kind:'notification_reply',channel:'email',createdAt:'2026-11-13T17:30:00Z',metadata:{deliveryStatus:'received',body:'I have a question about this session.',actionStatus:'review'}}]}}));
 const wrapper=mount(Panel,{props:{appointmentId:5,clientId:21}});await flushPromises();expect(wrapper.text()).toContain('Text not accepted');expect(wrapper.text()).toContain('Reply received');expect(wrapper.text()).toContain('Secure preparation comment');
 expect(api.get).toHaveBeenCalledWith('/secure-session-comments/appointments/5',{params:{clientId:21},skipGlobalLoading:true});
 await wrapper.findAll('button').find(button=>button.text()==='Secure comments').trigger('click');expect(wrapper.findAll('ol>li')).toHaveLength(1);expect(wrapper.find('ol').text()).toContain('AuricWell secure session comment');expect(wrapper.find('ol').text()).not.toContain('I have a question');wrapper.unmount();
});
it('preserves delivery history while withholding comments when clinical access is denied',async()=>{
 api.get.mockImplementation(async url=>{if(url.includes('secure-session-comments'))throw {response:{status:403}};return {data:{timeline:[row(1,12,'sent')]}};});
 const wrapper=mount(Panel,{props:{appointmentId:5,clientId:21}});await flushPromises();expect(wrapper.text()).toContain('Email sent');expect(wrapper.text()).toContain('current clinical access');expect(wrapper.findAll('.communication-comments')).toHaveLength(0);wrapper.unmount();
});

it('filters actual reminders separately from scheduling activity and displays confirmed delivery',async()=>{
 api.get.mockResolvedValue({data:{timeline:[
  {id:'1',direction:'system',kind:'reminder',channel:'in_app',createdAt:'2026-11-21T08:00:00Z',bodyPreview:'Scheduled 1 session notification(s)',metadata:{count:1}},
  {id:'2',direction:'outbound',kind:'Scheduled reminder',channel:'email',createdAt:'2026-11-21T16:00:00Z',metadata:{deliveryStatus:'delivered',body:'Actual message text',deliveredAt:'2026-11-21T16:00:04Z'}}
 ]}});
 const wrapper=mount(Panel,{props:{appointmentId:5}});await flushPromises();
 expect(wrapper.text()).toContain('View scheduling activity');
 expect(wrapper.text()).toContain('Delivery confirmed');
 await wrapper.get('select').setValue('Scheduled reminder');
 expect(wrapper.findAll('li')).toHaveLength(1);
 expect(wrapper.get('li').text()).toContain('Actual message text');
 wrapper.unmount();
});


describe('appointment texts in Conversa', () => {
 const props = { appointmentId: 5, agencyId: 6, clientId: 21, clientName: 'Example Student' };
 const options = { props, global: { stubs: { SecureFamilyAudience: true } } };

 it('uses the selected eligible guardian and displayed line in the appointment send request', async () => {
   const from = '+12025550101';
   const phone = '+12025550102';
   api.get.mockResolvedValue({ data: { person: { displayName: props.clientName,
     methods: [{ id: 'sms', available: true }], appointmentText: { recipients: [
       { id: 0, name: props.clientName, phone: '+12025550103', numberId: 8, from },
       { id: 45, name: 'Example Guardian', phone, numberId: 8, from }
     ] } } } });
   api.post.mockResolvedValue({ data: { ok: true } });
   const wrapper = mount(AppointmentConversa, options);
   await flushPromises();
   await wrapper.findAll('button').find(button => button.text() === 'Text').trigger('click');
   await wrapper.get('select').setValue('45');
   expect(wrapper.text()).toContain('Example Guardian');
   expect(wrapper.text()).toContain('From '+from);
   await wrapper.get('textarea').setValue('Please call the office.');
   await wrapper.findAll('button').find(button => button.text() === 'Send through Conversa').trigger('click');
   await flushPromises();
   expect(api.get).toHaveBeenCalledWith('/messages/hub/people/client%3A21%406', { params: { agencyId: 6, appointmentId: 5 }, skipGlobalLoading: true });
   expect(api.post).toHaveBeenCalledWith('/messages/hub/send', expect.objectContaining({
     agencyId: 6, appointmentId: 5, personKey: 'client:21@6', method: 'sms',
     appointmentTextRecipient: { recipientId: 45, phone, numberId: 8, from }
   }), expect.anything());
   wrapper.unmount();
 });

 it('displays the real unavailable reason and prevents composing or sending', async () => {
   api.get.mockResolvedValue({ data: { person: { displayName: props.clientName,
     methods: [{ id: 'sms', available: false, reason: 'The recipient opted out.' }], appointmentText: { recipients: [] } } } });
   const wrapper = mount(AppointmentConversa, options);
   await flushPromises();
   await wrapper.findAll('button').find(button => button.text() === 'Text').trigger('click');
   expect(wrapper.text()).toContain('The recipient opted out.');
   expect(wrapper.get('textarea').element.disabled).toBe(true);
   expect(wrapper.findAll('button').find(button => button.text() === 'Send through Conversa').element.disabled).toBe(true);
   expect(api.post).not.toHaveBeenCalled();
   wrapper.unmount();
 });
});
