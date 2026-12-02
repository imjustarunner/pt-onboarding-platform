import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { defineComponent, ref } from 'vue';
import { mount, flushPromises } from '@vue/test-utils';
vi.mock('../../services/api',()=>({default:{post:vi.fn()}}));
import api from '../../services/api';
import { useClientSessionSnapshots } from '../useClientSessionSnapshots.js';

let wrapper,state,clients;
const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};};
beforeEach(()=>{api.post.mockReset();});
afterEach(()=>wrapper?.unmount());
function render(rows){
  clients=ref(rows);
  wrapper=mount(defineComponent({setup(){state=useClientSessionSnapshots(clients);return()=>null;}}));
}
it('shows date results while unread messages are still pending, then merges counts without losing dates',async()=>{
  const messages=deferred();
  api.post.mockImplementation(async(_url,body)=>body.detail==='dates'
    ? {data:{items:[{clientId:5,nextAt:'2026-12-10T12:00:00Z',unavailable:false}]}} : messages.promise);
  render([{id:5,agency_id:2}]);expect(state.snapshots.value['2:5'].loading).toBe(true);await flushPromises();
  expect(state.snapshots.value['2:5']).toMatchObject({nextAt:'2026-12-10T12:00:00Z',loading:false,messagesLoading:true});
  messages.resolve({data:{items:[{clientId:5,unreadFamilyMessages:3,unreadCorrespondence:1}]}});await flushPromises();
  expect(state.snapshots.value['2:5']).toMatchObject({nextAt:'2026-12-10T12:00:00Z',unreadFamilyMessages:3,unreadCorrespondence:1,messagesLoading:false});
});
it('loads two agency batches concurrently and displays the first without waiting for the other',async()=>{
  const second=deferred();
  api.post.mockImplementation(async(_url,body)=>body.agencyId===3?second.promise:{data:{items:[{clientId:5,nextAt:'2026-12-10T12:00:00Z'}]}});
  render([{id:5,agency_id:2},{id:6,agency_id:3}]);await flushPromises();
  expect(api.post).toHaveBeenCalledTimes(2);
  expect(state.snapshots.value['2:5'].nextAt).toBe('2026-12-10T12:00:00Z');expect(state.snapshots.value['3:6'].loading).toBe(true);
  clients.value=[];await flushPromises();second.resolve({data:{items:[{clientId:6,nextAt:'old'}]}});await flushPromises();
  expect(state.snapshots.value).toEqual({});expect(api.post).toHaveBeenCalledTimes(2);
});
it('keeps successful date batches when a different batch or unread counts fail',async()=>{
  api.post.mockImplementation(async(_url,body)=>{
    if(body.agencyId===3 || body.detail==='messages')throw Error('unavailable');
    return {data:{items:[{clientId:5,nextAt:'2026-12-10T12:00:00Z'}]}};
  });
  render([{id:5,agency_id:2},{id:6,agency_id:3}]);await flushPromises();
  expect(state.snapshots.value['2:5']).toMatchObject({nextAt:'2026-12-10T12:00:00Z',messagesUnavailable:true,loading:false});
  expect(state.snapshots.value['3:6']).toMatchObject({unavailable:true,loading:false});expect(state.error.value).toContain('Refresh to retry');
});
it('never represents an omitted unauthorized chart as having no appointments',async()=>{
  api.post.mockResolvedValue({data:{items:[]}});render([{id:5,agency_id:2}]);await flushPromises();
  expect(state.snapshots.value['2:5']).toMatchObject({unavailable:true,messagesUnavailable:true,loading:false,messagesLoading:false});
});
it('deduplicates linked charts and limits batches to 200 clients',async()=>{
  api.post.mockResolvedValue({data:{items:[]}});
  render(Array.from({length:201},(_,i)=>({id:i+1,agency_id:2,linkedCaseloadCharts:[{id:i+1,agency_id:2}]})));await flushPromises();
  const dates=api.post.mock.calls.filter(([,body])=>body.detail==='dates');expect(dates.map(([,body])=>body.clientIds.length)).toEqual([200,1]);
  expect(new Set(dates.flatMap(([,body])=>body.clientIds)).size).toBe(201);
});
