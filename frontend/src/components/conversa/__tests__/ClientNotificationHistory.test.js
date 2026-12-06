import {it,expect,vi,beforeEach} from 'vitest';
import {mount,flushPromises} from '@vue/test-utils';
vi.mock('../../../services/api',()=>({default:{get:vi.fn()}}));
import api from '../../../services/api';
import History from '../ClientNotificationHistory.vue';
beforeEach(()=>vi.clearAllMocks());
it('shows invitation and SMS delivery progress for the selected dependent without claiming a read',async()=>{
 api.get.mockResolvedValue({data:{notifications:[{id:'invite-1',type:'guardian_enrollment_invitation',channel:'email',status:'sent',recipient:'parent@example.test',occurredAt:'2026-10-27T18:00:00Z'},{id:'sms-2',type:'session_reminder',channel:'sms',status:'delivered',recipient:'+15550001111',occurredAt:'2026-10-27T18:00:00Z'}]}});
 const w=mount(History,{props:{clientId:5,guardian:true}});await flushPromises();
 expect(api.get).toHaveBeenCalledWith('/guardian-portal/clients/5/notification-history',expect.anything());
 expect(w.text()).toContain('Guardian enrollment invitation');expect(w.text()).toContain('Text · Delivered');expect(w.text()).toContain('does not confirm that someone read it');w.unmount();
});
it('clears the prior dependent and ignores an obsolete response',async()=>{
 let old;api.get.mockImplementationOnce(()=>new Promise(resolve=>old=resolve)).mockResolvedValueOnce({data:{notifications:[]}});
 const w=mount(History,{props:{clientId:5,guardian:true}});await w.setProps({clientId:6});await flushPromises();
 old({data:{notifications:[{id:'private-old',type:'must not appear'}],hasMore:true}});await flushPromises();
 expect(w.text()).not.toContain('must not appear');expect(w.text()).not.toContain('Load older');w.unmount();
});
it('offers a Spanish history with a genuine failure state',async()=>{
 api.get.mockRejectedValue(new Error('offline'));const w=mount(History,{props:{clientId:5,guardian:true,language:'es'}});await flushPromises();expect(w.text()).toContain('Historial de comunicaciones');expect(w.get('[role=alert]').text()).toContain('No se pudo cargar');w.unmount();
});
it.each([['en','Not sent (skipped)','Delivery not recorded','Recipient not recorded'],['es','No enviada (omitida)','Entrega no registrada','Destinatario no registrado']])
('distinguishes skipped and unknown delivery evidence in %s',async(language,skipped,unknown,recipient)=>{
 api.get.mockResolvedValue({data:{notifications:[{id:'session-1',type:'session_change',channel:'sms',status:'skipped',recipient:'•••0111',occurredAt:'2026-11-02T18:49:00Z'},{id:'session-2',type:'other',channel:'sms',status:'unknown',recipient:null,occurredAt:'2026-11-02T18:49:00Z'}]}});
 const w=mount(History,{props:{clientId:5,guardian:true,language}});await flushPromises();
 const rows=w.findAll('li');expect(rows[0].text()).toContain(skipped);expect(rows[1].text()).toContain(unknown);expect(rows[1].text()).toContain(recipient);
 expect(rows[1].text()).not.toContain('Account contact');expect(rows[1].text()).not.toContain('sms · Sent');w.unmount();
});

it('separates internal scheduling logs from messages without claiming the family received them', async () => {
 api.get.mockResolvedValue({data:{notifications:[{id:'session-99',type:'internal_schedule_record',channel:'in_app',status:'internal',recipient:null},{id:'email-1',type:'session_change',channel:'email',status:'sent',recipient:'synthetic@example.com'}]}});
 const w=mount(History,{props:{clientId:5}});await flushPromises();
 expect(w.findAll('li')).toHaveLength(1);expect(w.text()).toContain('1 internal scheduling records');
 expect(w.find('li').text()).toContain('Appointment notification');
 await w.get('input[type=checkbox]').setValue(true);expect(w.findAll('li')).toHaveLength(2);
 expect(w.findAll('li').find(row=>row.text().includes('Internal record only'))).toBeTruthy();w.unmount();
});

it('keeps older message history reachable when a page contains only internal records', async () => {
 api.get.mockResolvedValue({data:{notifications:[],hasMore:true,nextOffset:50}});
 const w=mount(History,{props:{clientId:5,guardian:true}});await flushPromises();
 expect(w.text()).toContain('No messages on this page');expect(w.text()).toContain('Load older communications');
 await w.findAll('button').find(b=>b.text()==='Load older communications').trigger('click');await flushPromises();
 expect(api.get).toHaveBeenLastCalledWith('/guardian-portal/clients/5/notification-history',expect.objectContaining({params:{offset:50}}));w.unmount();
});

it('labels a new booking as scheduled and a later move as rescheduled',async()=>{
 api.get.mockResolvedValue({data:{notifications:[{id:'email-22',type:'appointment_scheduled',channel:'email',status:'sent',recipient:'synthetic@example.test'},{id:'email-23',type:'appointment_rescheduled',channel:'email',status:'sent',recipient:'synthetic@example.test'}]}});
 const w=mount(History,{props:{clientId:5}});await flushPromises();expect(w.findAll('li strong').map(e=>e.text())).toEqual(['Appointment scheduled','Appointment rescheduled']);w.unmount();
});
