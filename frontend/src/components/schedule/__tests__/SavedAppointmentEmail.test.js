import {expect,it,vi} from 'vitest';
import {mount,flushPromises} from '@vue/test-utils';
vi.mock('../../../services/api',()=>({default:{get:vi.fn()}}));
import api from '../../../services/api';
import Preview from '../SavedAppointmentEmail.vue';
it('loads the stored email only on request and disables actions and tracking without removing the practice mark',async()=>{
 api.get.mockResolvedValue({data:{subject:'Synthetic appointment',html:'<h2>Confirm your appointment</h2><a href="https://example.test/private-action">Confirm appointment</a><img src="https://auricwell.com/assets/branding/innerstrength-mark.png" srcset="https://auricwell.com/api/open/secret 2x"><p style="background-image:url(https://auricwell.com/api/open/secret)">Saved content</p><img src="https://example.test/open/token"><script>alert(1)</script>'}});
 const w=mount(Preview,{props:{appointmentId:20,communicationId:30}});expect(api.get).not.toHaveBeenCalled();await w.find('button').trigger('click');await flushPromises();
 expect(api.get).toHaveBeenCalledWith('/appointments/20/communications/30/email',{skipGlobalLoading:true});
 const iframe=w.find('iframe');expect(iframe.attributes('sandbox')).toBe('');const html=iframe.attributes('srcdoc');expect(html).toContain('Confirm appointment');expect(html).toContain('innerstrength-mark.png');expect(html).not.toContain('private-action');expect(html).not.toContain('open/token');expect(html).not.toContain('<script>');expect(html).not.toContain('/api/open/secret');w.unmount();
});
