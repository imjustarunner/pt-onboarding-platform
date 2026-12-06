import {expect,it,vi} from 'vitest';
import {mount,flushPromises} from '@vue/test-utils';
vi.mock('../../../services/api',()=>({default:{get:vi.fn()}}));
import api from '../../../services/api';
import Preview from '../SavedAppointmentEmail.vue';
it('loads the stored email only on request and disables actions and tracking without removing the practice mark',async()=>{
 api.get.mockResolvedValue({data:{subject:'Synthetic appointment',html:'<h2>Confirm your appointment</h2><a href="https://example.test/private-action">Confirm appointment</a><img src="https://auricwell.com/assets/branding/innerstrength-mark.png" srcset="https://auricwell.com/api/open/secret 2x"><p style="background-image:url(https://auricwell.com/api/open/secret)">Saved content</p><img src="https://example.test/open/token"><script>alert(1)</script>'}});
 const w=mount(Preview,{props:{appointmentId:20,communicationId:30}});expect(api.get).not.toHaveBeenCalled();await w.find('button').trigger('click');await flushPromises();
 expect(api.get).toHaveBeenCalledWith('/appointments/20/communications/30/email',{skipGlobalLoading:true,skipTeamMeetingAccess:true});
 const iframe=w.find('iframe');expect(iframe.attributes('sandbox')).toBe('');const html=iframe.attributes('srcdoc');expect(html).toContain('Confirm appointment');expect(html).toContain('innerstrength-mark.png');expect(html).not.toContain('private-action');expect(html).not.toContain('open/token');expect(html).not.toContain('<script>');expect(html).not.toContain('/api/open/secret');w.unmount();
});

it('loads a meeting receipt through its authorized meeting endpoint and clears it on context change',async()=>{api.get.mockClear();api.get.mockResolvedValue({data:{subject:'Meeting copy',html:'<p>Original invitation</p>'}});const w=mount(Preview,{props:{meetingType:'team',meetingId:7,communicationId:51}});await w.find('button').trigger('click');await flushPromises();expect(api.get).toHaveBeenCalledWith('/team-meetings/notification-center/team/7/emails/51',expect.objectContaining({skipTeamMeetingAccess:true}));expect(w.find('iframe').attributes('srcdoc')).toContain('Original invitation');await w.setProps({meetingId:8});expect(w.find('iframe').exists()).toBe(false);w.unmount();});
