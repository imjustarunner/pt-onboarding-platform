import {describe,it,expect,vi} from 'vitest';
import {mount,flushPromises} from '@vue/test-utils';
import api from '../../../services/api';
import Bridge from '../GuardianSchoolCareBridge.vue';
vi.mock('../../../services/api',()=>({default:{get:vi.fn()}}));
const schools=[{organization_id:20,name:'Current School',status:'current',providers:[{name:'Taylor Provider',service_day:'Wednesday',status:'current'}],staff:[{name:'Robin Staff',status:'current',access_state:'roi'}],roi:{status:'issued'}},{organization_id:19,name:'Previous School',status:'former',providers:[{name:'Old Provider',service_day:'Monday',status:'former'}],staff:[{name:'Old Staff',status:'former'}],roi:{status:'completed',signed_at:'2025-09-10',document_id:42}}];
describe('SchoolCareBridge family view',()=>{
 it('opens the assigned school release in Tasks & documents',async()=>{
  const w=mount(Bridge,{props:{schools,clientId:8}});await w.findAll('button').find(b=>b.text()==='Open the assigned release').trigger('click');expect(w.emitted('navigate')[0]).toEqual(['documents']);w.unmount();
 });
 it('shows the school service day, provider, ROI and included staff',()=>{
  const w=mount(Bridge,{props:{schools,clientId:8}});expect(w.text()).toContain('Wednesday');expect(w.text()).toContain('Taylor Provider');expect(w.text()).toContain('Robin Staff');expect(w.text()).toContain('Awaiting signature');expect(w.text()).not.toContain('Old Provider');
 });
 it('labels former schools and providers while retaining their signed ROI access',()=>{
  const w=mount(Bridge,{props:{schools,schoolId:19,clientId:8}});expect(w.text()).toContain('Former school');expect(w.text()).toContain('Previous assignment');expect(w.text()).toContain('Old Staff');expect(w.text()).toContain('Open my signed release');expect(w.text()).not.toContain('Taylor Provider');
 });
 it('opens the signed ROI through the authorized client document endpoint',async()=>{
  api.get.mockResolvedValueOnce({data:{url:'https://storage.googleapis.com/test/roi.pdf'}});
  const click=vi.spyOn(HTMLAnchorElement.prototype,'click').mockImplementation(()=>{});
  const w=mount(Bridge,{props:{schools,schoolId:19,clientId:8}});
  await w.findAll('button').find(b=>b.text()==='Open my signed release').trigger('click');await flushPromises();
  expect(api.get).toHaveBeenCalledWith('/guardian-portal/clients/8/intake-documents/42/download-url');expect(click).toHaveBeenCalled();click.mockRestore();w.unmount();
 });
 it('switches school context and returns to the client care dashboard',async()=>{
  const w=mount(Bridge,{props:{schools,clientId:8}});await w.get('select').setValue('19');expect(w.emitted('update:schoolId')[0]).toEqual([19]);await w.get('.return-care').trigger('click');expect(w.emitted('navigate')[0]).toEqual(['overview']);
 });
});

it('shows an existing signature in the practice timezone while keeping the expiry as a calendar date',()=>{const w=mount(Bridge,{props:{clientId:8,timeZone:'America/Denver',schools:[{organization_id:20,name:'Current School',status:'current',roi:{status:'completed',signed_at:'2026-11-13T04:21:08.426Z',expires_at:'2030-11-13'}}]}});expect(w.text()).toContain('Nov 12, 2026');expect(w.text()).toContain('MST');expect(w.text()).toContain('11/13/2030');w.unmount();});

it('shows each person’s effective ROI even if a previously signed release is on file',()=>{
 const staff=['roi_docs','roi','denied','expired','limited','none'].map(access_state=>({name:access_state,access_state,status:'current'}));
 const w=mount(Bridge,{props:{schools:[{...schools[0],staff,roi:{status:'completed'}}]}});
 const rows=w.get('[aria-label="School staff and sharing permissions"]').findAll('li').map(el=>el.text());
 expect(rows).toEqual(['roi_docsSelected goals and objectives may be shared','roiProvider communication is allowed',
   'deniedPermission to share was denied','expiredSchool release expired','limitedSchool coordination only','noneNo current sharing permission']);
 w.unmount();
});

it('shows the assigned provider’s public photo, credential, biography and profile link',()=>{
 const w=mount(Bridge,{props:{clientId:8,schools:[{...schools[0],providers:[{name:'Taylor Provider',credential:'LPC',photo_url:'/public-photo.png',bio:'Public school biography',profile_url:'/synthetic/provider/12',status:'current'}]}]}});
 expect(w.get('img.provider-photo').attributes('src')).toBe('/public-photo.png');expect(w.text()).toContain('Taylor Provider, LPC');expect(w.text()).toContain('Public school biography');expect(w.get('a[href="/synthetic/provider/12"]').text()).toBe('Public profile');w.unmount();
});
