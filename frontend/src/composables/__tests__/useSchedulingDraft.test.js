import {afterEach,beforeEach,describe,it,expect,vi} from 'vitest';
import {mount,flushPromises} from '@vue/test-utils';
import {defineComponent,ref} from 'vue';
const api=vi.hoisted(()=>({get:vi.fn(),put:vi.fn()}));
vi.mock('../../services/api',()=>({default:api}));
import {useSchedulingDraft} from '../useSchedulingDraft.js';
let stored,wrapper,field,draft;
function open(providerId=7){return mount(defineComponent({setup(){field=ref('');draft=useSchedulingDraft({delay:10,context:()=>({agencyId:2,providerId,url:'/draft'}),snapshot:()=>({text:field.value}),restore:value=>{field.value=value.text;}});void draft.load();return {field};},template:'<input v-model="field" />'}));}
beforeEach(()=>{vi.clearAllMocks();stored=new Map();api.get.mockImplementation(async(_url,{params})=>({data:stored.get(params.providerId)||{revision:0,draft:null}}));api.put.mockImplementation(async(_url,body)=>{stored.set(body.providerId,{revision:body.revision+1,draft:body.draft});return {data:{revision:body.revision+1}};});});
afterEach(()=>{wrapper?.unmount();wrapper=null;});
describe('server-side scheduling draft recovery',()=>{
 it('restores the same provider after leaving and reopening and keeps other providers separate',async()=>{
  wrapper=open();await flushPromises();await wrapper.get('input').setValue('Synthetic schedule');await draft.save();await flushPromises();wrapper.unmount();
  wrapper=open();await flushPromises();expect(wrapper.get('input').element.value).toBe('Synthetic schedule');expect(draft.label.value).toContain('restored');wrapper.unmount();
  wrapper=open(8);await flushPromises();expect(wrapper.get('input').element.value).toBe('');
 });
 it('flushes edits on close using the authenticated adapter with a captured practice scope',async()=>{
  wrapper=open();await flushPromises();await wrapper.get('input').setValue('Synthetic');wrapper.unmount();wrapper=null;await flushPromises();
  expect(api.put).toHaveBeenCalledWith('/draft',expect.objectContaining({agencyId:2,providerId:7,revision:0,draft:{text:'Synthetic'}}),expect.objectContaining({adapter:'fetch',fetchOptions:{keepalive:true},headers:{'X-Agency-Id':'2'}}));
 });
 it('keeps failed/conflicting saves visible and warns before unload instead of saying saved',async()=>{
  wrapper=open();await flushPromises();await wrapper.get('input').setValue('Unsaved');api.put.mockRejectedValue({response:{status:409,data:{error:{message:'Changed in another window'}}}});
  await draft.save();expect(draft.label.value).toContain('Changed in another window');expect(draft.dirty.value).toBe(true);
  const event=new Event('beforeunload',{cancelable:true});window.dispatchEvent(event);expect(event.defaultPrevented).toBe(true);expect(stored.size).toBe(0);
 });
 it('saves edits made during an in-flight request with the next revision',async()=>{
  wrapper=open();await flushPromises();let finish;api.put.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
  await wrapper.get('input').setValue('first');const saving=draft.save();await wrapper.get('input').setValue('second');finish({data:{revision:1}});await saving;await flushPromises();
  expect(api.put.mock.calls.at(-1)[1]).toMatchObject({revision:1,draft:{text:'second'}});expect(draft.dirty.value).toBe(false);
 });
});
