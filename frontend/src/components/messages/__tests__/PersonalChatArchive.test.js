import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import Archive from '../PersonalChatArchive.vue';
import api from '../../../services/api';
vi.mock('../../../services/api',()=>({default:{get:vi.fn(),post:vi.fn()}}));
let wrapper;
const row=(id=10,extra={})=>({threadId:id,messageId:id+100,title:`Conversation ${id}`,agencyName:'Fixture organization',preview:`Message ${id}`,...extra});
const page=(items=[row()],extra={})=>({data:{items,nextBeforeId:null,partial:false,...extra}});
const render=()=>mount(Archive,{props:{viewerId:5},global:{stubs:{teleport:true}},attachTo:document.body});
const button=label=>wrapper.findAll('button').find(item=>item.text()===label);
const search=async text=>{await wrapper.get('input[type="search"]').setValue(text);await wrapper.get('form').trigger('submit');await flushPromises();};
beforeEach(()=>{vi.resetAllMocks();api.get.mockResolvedValue(page());api.post.mockResolvedValue(page());});
afterEach(()=>{wrapper?.unmount();document.body.innerHTML='';});

describe('personal chat archive lifecycle',()=>{
  it('loads a personal archive without mutating messages or read state',async()=>{
    wrapper=render();await flushPromises();
    expect(api.get).toHaveBeenCalledWith('/chat/archive',expect.objectContaining({params:{},skipGlobalLoading:true}));
    expect(api.post).not.toHaveBeenCalled();expect(wrapper.text()).toContain('Conversation 10');
    expect(wrapper.text()).toContain('Archiving affects your inbox only');
  });
  it('searches through a request body and reports incomplete text without claiming complete results',async()=>{
    wrapper=render();await flushPromises();api.post.mockResolvedValueOnce(page([],{partial:true,nextBeforeId:180}));
    await search('  a family phrase  ');
    expect(api.post).toHaveBeenCalledWith('/chat/archive/search',{query:'a family phrase'},expect.objectContaining({skipGlobalLoading:true}));
    expect(wrapper.text()).toContain('Some message text could not be searched');
    expect(wrapper.text()).toContain('No matches in this part of the history');
    expect(button('Search older messages')).toBeDefined();
    api.post.mockResolvedValueOnce(page([row(12)]));await button('Search older messages').trigger('click');await flushPromises();
    expect(api.post).toHaveBeenLastCalledWith('/chat/archive/search',{query:'a family phrase',beforeId:180},expect.any(Object));
    expect(wrapper.text()).toContain('Conversation 12');expect(wrapper.text()).toContain('results may be incomplete');
  });
  it('restores only this actor’s archive marker and removes all result rows for that thread',async()=>{
    api.get.mockResolvedValueOnce(page([row(10),row(10,{messageId:111}),row(12)]));
    wrapper=render();await flushPromises();await button('Restore to my inbox').trigger('click');await flushPromises();
    expect(api.post).toHaveBeenCalledWith('/chat/threads/10/archive',{archived:false},{skipGlobalLoading:true});
    expect(wrapper.text()).not.toContain('Conversation 10');expect(wrapper.text()).toContain('Conversation 12');
    expect(wrapper.emitted('updated')).toHaveLength(1);
    expect(api.post.mock.calls.every(([path])=>!/(?:read|delete)$/.test(path))).toBe(true);
  });
  it('does not apply a pending previous-account archive load to the current account',async()=>{
    let finish;api.get.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
    wrapper=render();api.get.mockResolvedValueOnce(page([row(20)]));await wrapper.setProps({viewerId:6});await flushPromises();
    finish(page([row(10,{title:'Previous account message'})]));await flushPromises();
    expect(wrapper.text()).not.toContain('Previous account message');expect(wrapper.text()).toContain('Conversation 20');
  });
  it('switching viewer during a restore cannot remove the new viewer’s results or leave their controls busy',async()=>{
    let finish;api.post.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
    wrapper=render();await flushPromises();await button('Restore to my inbox').trigger('click');
    api.get.mockResolvedValueOnce(page([row(20)]));await wrapper.setProps({viewerId:6});await flushPromises();
    expect(button('Restore to my inbox').attributes('disabled')).toBeUndefined();
    finish(page([]));await flushPromises();
    expect(wrapper.text()).toContain('Conversation 20');expect(wrapper.emitted('updated')).toBeUndefined();
    expect(button('Restore to my inbox').attributes('disabled')).toBeUndefined();
  });
  it('a delayed earlier search response cannot replace the latest search',async()=>{
    let finish;wrapper=render();await flushPromises();
    api.post.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
    await wrapper.get('input').setValue('first');await wrapper.get('form').trigger('submit');
    api.post.mockResolvedValueOnce(page([row(20,{title:'Second search result'})]));
    await search('second');finish(page([row(10,{title:'First search result'})]));await flushPromises();
    expect(wrapper.text()).toContain('Second search result');expect(wrapper.text()).not.toContain('First search result');
  });
  it('a failed restore keeps the conversation available and reports an unconfirmed change',async()=>{
    api.post.mockRejectedValueOnce({response:{status:503,data:{error:{message:'Archive write unavailable'}}}});
    wrapper=render();await flushPromises();await button('Restore to my inbox').trigger('click');await flushPromises();
    expect(wrapper.text()).toContain('Conversation 10');expect(wrapper.get('[role="alert"]').text()).toContain('Archive write unavailable');
    expect(wrapper.emitted('updated')).toBeUndefined();expect(button('Restore to my inbox').attributes('disabled')).toBeUndefined();
  });
  it('clears previously shown archive results if a page request loses authorization',async()=>{
    api.get.mockResolvedValueOnce(page([row()],{nextBeforeId:5}));wrapper=render();await flushPromises();
    api.get.mockRejectedValueOnce({response:{status:403}});await button('Load more conversations').trigger('click');await flushPromises();
    expect(wrapper.text()).not.toContain('Conversation 10');expect(wrapper.get('[role="alert"]').exists()).toBe(true);
  });
  it('opens the selected authorized result and keeps navigation distinct from restoring',async()=>{
    wrapper=render();await flushPromises();await wrapper.get('.archive-open').trigger('click');
    expect(wrapper.emitted('open')[0][0]).toMatchObject({threadId:10,messageId:110});
    expect(api.post).not.toHaveBeenCalled();
  });
});
