// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import ReferenceWorkspace from '../ReferenceWorkspace.vue';
const api = vi.hoisted(() => ({get:vi.fn(),post:vi.fn()}));
vi.mock('../../../services/api', () => ({default:api}));
const refs = [{name:'First Reference',email:'first@example.test'},{name:'Second Reference',email:'second@example.test'}];
beforeEach(() => {vi.clearAllMocks();api.post.mockResolvedValue({data:{sent:[{id:1}]}});api.get.mockImplementation(async url => ({data:url.endsWith('reference-workspace')?{contacts:[],questionnaire:{scale:'1–5',traits:[]},consent:{allowed:true,message:'Authorized'}}:[]}));});
describe('per-reference workspace', () => {
  it.each([true, false])('keeps the reference list, request history and send preparation visible alongside consent allowed=%s', async allowed => {
    api.get.mockImplementation(async url => ({data:url.endsWith('reference-workspace')
      ? {contacts:[],questionnaire:{version:3,traits:[]},consent:{allowed,message:allowed?'Authorized in signed application #1643.':'Reference authorization is required.'}}
      : url.endsWith('reference-requests') ? [{id:47,reference_index:0,status:'send_failed'}] : []}));
    const wrapper = mount(ReferenceWorkspace,{props:{userId:2,agencyId:1,references:refs}});await flushPromises();
    expect(wrapper.text()).toContain(allowed?'Authorized in signed application #1643.':'Reference authorization is required.');
    expect(wrapper.findAll('nav button')).toHaveLength(2);
    expect(wrapper.text()).toContain('First Reference');expect(wrapper.text()).toContain('#47');
    await wrapper.findAll('button').find(button=>button.text()==='Email online reference link').trigger('click');
    expect(wrapper.find('[aria-label="Prepare reference request"]').exists()).toBe(true);
    expect(api.post).not.toHaveBeenCalled();wrapper.unmount();
  });
  it('opens the exact received reference rather than the first contact', async () => {
    api.get.mockImplementation(async url => ({data:url.endsWith('reference-requests') ? [{id:47,reference_index:1,status:'completed',responses_json:{referenceName:'Second Reference'}}] : url.endsWith('reference-workspace') ? {contacts:[],questionnaire:{traits:[]}} : []}));
    const wrapper = mount(ReferenceWorkspace,{props:{userId:2,agencyId:1,references:refs,referenceRequestId:47,initialReferenceIndex:0}}); await flushPromises();
    expect(wrapper.findAll('nav button')[1].attributes('aria-pressed')).toBe('true');
    expect(wrapper.find('#reference-2-request-47').exists()).toBe(true);
  });
  it('sends only the selected reference and includes a deadline', async () => {
    const wrapper = mount(ReferenceWorkspace,{props:{userId:2,agencyId:1,references:refs}});await flushPromises();
    await wrapper.findAll('nav button')[1].trigger('click');
    await wrapper.findAll('button').find(b=>b.text()==='Email online reference link').trigger('click');await flushPromises();
    expect(api.post).not.toHaveBeenCalled();
    await wrapper.findAll('button').find(b=>b.text()==='Send reference request').trigger('click');await flushPromises();
    expect(api.post.mock.calls[0][1]).toMatchObject({referenceIndex:1,onlyIfNotSent:false});expect(api.post.mock.calls[0][1].deadline).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
  it('saves a private phone-completion note without requiring invented questionnaire answers', async () => {
    const wrapper = mount(ReferenceWorkspace,{props:{userId:2,agencyId:1,references:refs}});await flushPromises();
    await wrapper.findAll('form select')[1].setValue('completed');await wrapper.find('textarea').setValue('Completed phone call with PO.');await wrapper.find('form').trigger('submit');await flushPromises();
    expect(api.post.mock.calls[0][1]).toMatchObject({referenceIndex:0,method:'phone',outcome:'completed',note:'Completed phone call with PO.',responses:null});
  });
});

describe('reference integrity and Plotline presentation', () => {
  it('separates a replacement contact from an older person’s completed answers at the same index', async () => {
    api.get.mockImplementation(async url => ({data:url.endsWith('reference-workspace') ? {contacts:[],questionnaire:{traits:[]},consent:{allowed:true,message:'Authorized'}} : url.endsWith('reference-requests') ? [{id:47,reference_index:0,reference_name:'Former Reference',reference_email:'former@example.test',status:'completed',responses_json:{strengths:'Former reference response'}}] : []}));
    const wrapper = mount(ReferenceWorkspace,{props:{userId:2,agencyId:1,references:[refs[0]]}});await flushPromises();
    expect(wrapper.find('.contact-heading').text()).toContain('First Reference');expect(wrapper.find('.status-badge').text()).toBe('Not yet requested');
    expect(wrapper.find('.answer-panel').exists()).toBe(false);expect(wrapper.findAll('nav button')).toHaveLength(2);
    await wrapper.findAll('nav button')[1].trigger('click');await flushPromises();
    expect(wrapper.find('.contact-heading').text()).toContain('Former Reference');expect(wrapper.find('.answer-panel').text()).toContain('Former reference response');
    expect(wrapper.find('form').exists()).toBe(false);expect(api.post).not.toHaveBeenCalled();wrapper.unmount();
  });
  it('shows completed saved answers from a receipt link even when the profile reference list is empty', async () => {
    api.get.mockImplementation(async url => ({data:url.endsWith('reference-requests')
      ? [{id:47, reference_index:2, reference_name:'Saved QA Referee', reference_email:'qa@example.test', status:'completed', completed_at:'2026-12-01T12:00:00Z', responses_json:{questionnaireVersion:3,referenceName:'Saved QA Referee',strengths:'Retained synthetic answers'}}]
      : url.endsWith('reference-workspace') ? {contacts:[],questionnaire:{version:3,traits:[]},consent:{allowed:false,message:'Authorization is not recorded.'}} : []}));
    const wrapper = mount(ReferenceWorkspace,{props:{userId:2,agencyId:1,references:[],referenceRequestId:47}});await flushPromises();
    expect(wrapper.text()).toContain('Authorization needed for new invitations');expect(wrapper.text()).toContain('Completed references remain available for pre-hire review.');expect(wrapper.text()).toContain('Retained synthetic answers');expect(wrapper.find('#reference-2-request-47').exists()).toBe(true);
    expect(wrapper.find('nav button').attributes('aria-pressed')).toBe('true');expect(wrapper.text()).toContain('Saved history');expect(wrapper.text()).not.toContain('No reference contacts yet');
    expect(wrapper.find('form').exists()).toBe(false);expect(wrapper.find('[aria-label="Reference outreach"]').exists()).toBe(false);expect(api.post).not.toHaveBeenCalled();wrapper.unmount();
  });
  it('keeps a historical phone reference readable without a current application contact', async () => {
    api.get.mockImplementation(async url => ({data:url.endsWith('reference-workspace') ? {contacts:[{id:13,reference_index:4,outcome:'completed',contact_method:'phone',note:'Retained phone interview'}],questionnaire:{traits:[]}} : []}));
    const wrapper = mount(ReferenceWorkspace,{props:{userId:2,agencyId:1,references:[],referenceContactId:13}});await flushPromises();
    expect(wrapper.text()).toContain('Retained phone interview');expect(wrapper.find('#reference-2-contact-13').exists()).toBe(true);expect(wrapper.text()).toContain('Completed by phone');expect(api.post).not.toHaveBeenCalled();wrapper.unmount();
  });
  it('displays Plotline and the selected company without losing the confidentiality guidance', async () => {
    const wrapper = mount(ReferenceWorkspace,{props:{userId:2,agencyId:1,references:refs,company:{name:'QA Consulting',logo_path:'/qa-logo.png'},candidateName:'QA Applicant'}});await flushPromises();
    expect(wrapper.find('img[alt="Plotline by PlotTwistCo"]').attributes('src')).toContain('plotline-primary-transparent.webp');
    expect(wrapper.text()).toContain('A People Operations Platform');expect(wrapper.text()).toContain('QA Consulting');expect(wrapper.text()).toContain('References for QA Applicant');expect(wrapper.text()).toContain('answers, ratings and contact notes stay private');wrapper.unmount();
  });
  it('allows question review but prevents a new send when authorization is missing', async () => {
    api.get.mockImplementation(async url => ({data:url.endsWith('reference-workspace') ? {contacts:[],questionnaire:{traits:[]},consent:{allowed:false,message:'Authorization needed'}} : []}));
    const wrapper = mount(ReferenceWorkspace,{props:{userId:2,agencyId:1,references:refs}});await flushPromises();
    await wrapper.findAll('button').find(b=>b.text()==='Email online reference link').trigger('click');
    const send = wrapper.findAll('button').find(b=>b.text()==='Send reference request');expect(send.attributes('disabled')).toBeDefined();await send.trigger('click');expect(api.post).not.toHaveBeenCalled();wrapper.unmount();
  });
  it('fails closed when the workspace did not return an authorization result', async () => {
    api.get.mockImplementation(async url => ({data:url.endsWith('reference-workspace') ? {contacts:[],questionnaire:{traits:[]}} : []}));
    const wrapper = mount(ReferenceWorkspace,{props:{userId:2,agencyId:1,references:refs}});await flushPromises();
    await wrapper.findAll('button').find(b=>b.text()==='Email online reference link').trigger('click');
    expect(wrapper.findAll('button').find(b=>b.text()==='Send reference request').attributes('disabled')).toBeDefined();
    expect(api.post).not.toHaveBeenCalled();wrapper.unmount();
  });
  it('never labels unavailable history as an empty reference list and supports a retry', async () => {
    api.get.mockRejectedValue(new Error('Temporary failure'));
    const wrapper = mount(ReferenceWorkspace,{props:{userId:2,agencyId:1,references:[]}});await flushPromises();
    expect(wrapper.find('[role="alert"]').text()).toContain('Could not load references');expect(wrapper.text()).not.toContain('No reference contacts yet');
    api.get.mockImplementation(async url => ({data:url.endsWith('reference-workspace') ? {contacts:[],questionnaire:{traits:[]}} : []}));
    await wrapper.findAll('button').find(b=>b.text()==='Refresh references').trigger('click');await flushPromises();expect(wrapper.text()).toContain('No reference contacts yet');wrapper.unmount();
  });
  it('ignores an older response after switching applicant and company', async () => {
    const pending=[];api.get.mockImplementation(url => new Promise(resolve=>pending.push({url,resolve})));
    const wrapper = mount(ReferenceWorkspace,{props:{userId:2,agencyId:1,references:[]}});await wrapper.setProps({userId:3,agencyId:9});
    const reply=(row,name)=>row.resolve({data:row.url.endsWith('reference-workspace') ? {contacts:[],questionnaire:{traits:[]}} : row.url.endsWith('reference-requests') ? [{id:47,reference_index:0,reference_name:name,status:'completed',responses_json:{strengths:name}}] : []});
    pending.slice(3).forEach(row=>reply(row,'New applicant response'));await flushPromises();pending.slice(0,3).forEach(row=>reply(row,'OLD PRIVATE RESPONSE'));await flushPromises();
    expect(wrapper.text()).toContain('New applicant response');expect(wrapper.text()).not.toContain('OLD PRIVATE RESPONSE');expect(api.get.mock.calls[3][1]).toEqual({params:{agencyId:9}});wrapper.unmount();
  });
  it('does not hide saved answers after a contact-note save fails', async () => {
    api.get.mockImplementation(async url=>({data:url.endsWith('reference-workspace') ? {contacts:[],questionnaire:{traits:[]}} : url.endsWith('reference-requests') ? [{id:47,reference_index:0,status:'completed',responses_json:{strengths:'Saved answer remains'}}] : []}));
    api.post.mockRejectedValue(new Error('Temporary failure'));
    const wrapper=mount(ReferenceWorkspace,{props:{userId:2,agencyId:1,references:refs}});await flushPromises();await wrapper.find('textarea').setValue('An additional private note');await wrapper.find('form').trigger('submit');await flushPromises();
    expect(wrapper.text()).toContain('Saved answer remains');expect(wrapper.find('[role="alert"]').exists()).toBe(true);wrapper.unmount();
  });
});
