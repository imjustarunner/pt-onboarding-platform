import { beforeEach, expect, it, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { defineComponent, onMounted } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
const mocks = vi.hoisted(() => ({ post: vi.fn(), patch: vi.fn(), get: vi.fn(), put: vi.fn() }));
vi.mock('../../../../services/api', () => ({ default: mocks }));
vi.mock('../../../../store/auth', () => ({ useAuthStore: () => ({ user:{id:10,role:'support'} }) }));
import Panel from '../ClientEhrBringUpToDatePanel.vue';
const ReadyAssignments=defineComponent({name:'ClientUpdateAssignments',emits:['ready'],setup(_, {emit,expose}){onMounted(()=>emit('ready',true));expose({prepareLeave:()=>true});},template:'<section data-ready-assignments />'});
const stubs = { ClientUpdateAssignments:ReadyAssignments, NoteAidTreatmentPlanImportReview:true, ClientPayerLinkage:true, ClientTransitionInvitation:true, Teleport:true };
const mountPanel = initialTexts => mount(Panel, { props: { open: true, clientId: 12, agencyId: 2, creationFlow: true, initialIntakeServiceCode: '90791', initialTexts }, global: { stubs } });
async function confirmCompletion(wrapper){const review=wrapper.find('[aria-label="Review records import completion"]');if(review.find('input[type=checkbox]').exists())await review.find('input[type=checkbox]').setValue(true);await review.findAll('button').find(b=>b.text()==='Complete records import').trigger('click');await flushPromises();}
beforeEach(() => { vi.clearAllMocks(); vi.spyOn(window,'confirm').mockReturnValue(false); setActivePinia(createPinia()); mocks.patch.mockResolvedValue({ data: {} }); mocks.get.mockResolvedValue({ data: { drafts: {} } }); mocks.put.mockResolvedValue({ data: { revision: 1 } }); });
it('imports supplied demographics and signals completion for the saved client', async () => {
  mocks.post.mockResolvedValue({ data: { parsed: { fullName: 'Synthetic Client' } } });
  const wrapper = mountPanel({ demographics: 'Legal Name: Synthetic Client' }); await flushPromises();
  expect(mocks.post).toHaveBeenCalledWith('/clients/12/demographics/import', expect.objectContaining({ demographics: expect.objectContaining({ fullName: 'Synthetic Client' }) }), expect.anything());
  expect(wrapper.emitted('section-imported')).toHaveLength(1);
  expect(wrapper.findAll('button').some(b => b.text() === 'Mark done')).toBe(false);
  expect(mocks.post.mock.calls.some(([url]) => url.endsWith('/note-aid-setup-complete'))).toBe(false);
  wrapper.unmount();
});
it('retries intake after a failure without repeating successful demographics or calling finalization', async () => {
  let failIntake = true;
  mocks.post.mockImplementation(async url => {
    if (url.endsWith('/intake-note/import')) { if (failIntake) throw new Error('Unavailable'); return {data:{draft:{id:5,status:'draft'}}}; }
    return {data:{parsed:{fullName:'Synthetic Client'},plan:{id:6,status:'draft'}}};
  });
  const wrapper=mountPanel({demographics:'Legal Name: Synthetic Client',intake:'Presenting Problem: Concern',plan:'Original treatment plan'});
  await flushPromises();expect(wrapper.emitted('imported')).toBeUndefined();
  failIntake=false;await wrapper.findAll('button').find(b=>b.text()==='Finish client import').trigger('click');
  await wrapper.findAll('button').find(b=>b.text()==='Import remaining pasted sections').trigger('click');await flushPromises();
  expect(mocks.post.mock.calls.filter(([url])=>url.endsWith('/demographics/import'))).toHaveLength(1);
  expect(mocks.post).toHaveBeenCalledWith('/clients/12/intake-note/import',expect.objectContaining({serviceCode:'90791',recordsImport:{text:'Presenting Problem: Concern'}}),expect.anything());
  expect(mocks.post.mock.calls.some(([url])=>url.endsWith('/finalize')||url.endsWith('/treatment-plans/parse'))).toBe(false);expect(mocks.patch).not.toHaveBeenCalled();
  expect(wrapper.emitted('section-imported')).toHaveLength(1);wrapper.unmount();
});
it('requires a selected intake type and saves H0031 as an unlinked record',async()=>{
 mocks.post.mockResolvedValue({data:{draft:{id:5,status:'draft'}}});
 const wrapper=mount(Panel,{props:{open:true,clientId:12,agencyId:2,initialTexts:{intake:'Original intake'}},global:{stubs}});await flushPromises();
 await wrapper.findAll('button').find(b=>b.text()==='Import intake').trigger('click');await flushPromises();
 expect(mocks.post.mock.calls.some(([url])=>url.endsWith('/intake-note/import'))).toBe(false);expect(wrapper.text()).toContain('Choose H0031 or 90791');
 await wrapper.get('[data-intake-service]').setValue('H0031');await wrapper.findAll('button').find(b=>b.text()==='Import intake').trigger('click');await flushPromises();
 expect(mocks.post).toHaveBeenCalledWith('/clients/12/intake-note/import',expect.objectContaining({serviceCode:'H0031',recordsImport:{text:'Original intake'}}),expect.anything());expect(wrapper.text()).toContain('unlinked, nonbillable imported note');wrapper.unmount();
});
it('saves a plan draft directly without a second parser or blocking staff completion on clinical scales',async()=>{
 mocks.post.mockResolvedValue({data:{plan:{id:6,status:'draft'}}});
 const wrapper=mountPanel({plan:'Original plan with incomplete scales'});await flushPromises();
 expect(mocks.post).toHaveBeenCalledWith('/medical-billing/treatment-plans',expect.objectContaining({recordsImport:{text:'Original plan with incomplete scales'},status:'draft',finalize:false}),expect.anything());
 expect(mocks.post.mock.calls.some(([url])=>url.endsWith('/treatment-plans/parse')||url.endsWith('/note-aid-setup-complete'))).toBe(false);
 expect(wrapper.findComponent({name:'NoteAidTreatmentPlanImportReview'}).exists()).toBe(false);expect(wrapper.emitted('section-imported')).toHaveLength(1);expect(wrapper.text()).toContain('provider must review and finalize');wrapper.unmount();
});
it('retains historical source dates and authors as unsigned intake/plan drafts without finalization', async () => {
  mocks.post.mockImplementation(async url => {
    if(url.endsWith('/intake-note/import'))return {data:{draft:{id:5,status:'draft'}}};
    if(url.endsWith('/treatment-plans/parse'))return {data:{parsed:{goals:[]}}};
    return {data:{plan:{id:6,status:'draft'}}};
  });
  const wrapper=mount(Panel,{props:{open:true,clientId:12,agencyId:2,historicalImport:true,hideDemographics:true,sourceSystem:'Prior EHR',initialTexts:{intake:'Original intake',plan:'Original plan'}},global:{stubs:{NoteAidTreatmentPlanImportReview:true,Teleport:true}}});
  await flushPromises();
  await wrapper.get('[data-intake-service]').setValue('90791');
  const dates=wrapper.findAll('input[type=date]');await dates[0].setValue('2020-03-04');await dates[1].setValue('2021-05-06');
  const authors=wrapper.findAll('.ehr-source-fields input:not([type=date])');await authors[0].setValue('Original Intake Author');await authors[1].setValue('Original Plan Author');
  await wrapper.get('input[type=checkbox]').setValue(true);
  await wrapper.findAll('button').find(b=>b.text()==='Save historical intake and plan for clinical review').trigger('click');await flushPromises();
  expect(mocks.post).toHaveBeenCalledWith('/clients/12/intake-note/import',expect.objectContaining({historicalImport:expect.objectContaining({sourceSystem:'Prior EHR',sourceDate:'2020-03-04',sourceAuthor:'Original Intake Author',reviewed:true})}),expect.anything());
  expect(mocks.post).toHaveBeenCalledWith('/medical-billing/treatment-plans',expect.objectContaining({status:'draft',finalize:false,effectiveDate:'2021-05-06',historicalImport:expect.objectContaining({sourceAuthor:'Original Plan Author',sourceText:'Original plan'})}),expect.anything());
  expect(mocks.patch).not.toHaveBeenCalled();
  expect(mocks.post.mock.calls.some(([url])=>url.endsWith('/finalize')||url.endsWith('/note-aid-setup-complete'))).toBe(false);
  expect(wrapper.text()).toContain('clinical review remains pending');expect(wrapper.emitted('imported')).toHaveLength(1);wrapper.unmount();
});

it('imports a single new section while retaining the other pasted drafts', async () => {
  mocks.post.mockResolvedValue({data:{result:{primary:{}}}});
  const wrapper=mount(Panel,{props:{open:true,clientId:12,agencyId:2,initialTexts:{insurance:'Example (00050): Primary',contacts:'Name\nPat Example',intake:'Intake draft'}},global:{stubs}});await flushPromises();
  await wrapper.findAll('button').find(b=>b.text()==='Import insurance').trigger('click');await flushPromises();
  expect(mocks.post.mock.calls.map(([url])=>url)).toEqual(['/clients/12/chart-import/start','/clients/12/chart-import/sections/insurance']);
  expect(wrapper.get('textarea[data-section=contacts]').element.value).toBe('Name\nPat Example');expect(wrapper.get('textarea[data-section=intake]').element.value).toBe('Intake draft');expect(wrapper.emitted('section-imported')).toHaveLength(1);wrapper.unmount();
});
it('restores saved drafts and successful section imports, and preserves edits during status refresh', async () => {
  mocks.get.mockResolvedValue({data:{drafts:{comments:{revision:3,value:{text:'Private saved draft',imported:true}}}}});
  const wrapper=mount(Panel,{props:{open:true,clientId:12,agencyId:2},global:{stubs}});await flushPromises();
  expect(wrapper.get('textarea[data-section=comments]').element.value).toBe('Private saved draft');expect(wrapper.text()).toContain('Patient comments · imported');
  expect(wrapper.get('textarea[data-section=comments]').attributes('disabled')).toBeDefined();await wrapper.findAll('button').find(b=>b.text()==='Edit imported section').trigger('click');
  await wrapper.get('textarea[data-section=comments]').setValue('New private draft');await wrapper.setProps({recordStatus:{demographics:'done'}});
  expect(wrapper.get('textarea[data-section=comments]').element.value).toBe('New private draft');await wrapper.vm.prepareLeave();
  expect(mocks.put).toHaveBeenCalledWith('/clients/12/chart-import/drafts/comments',expect.objectContaining({text:'New private draft',revision:3,metadata:expect.objectContaining({imported:false})}),expect.anything());wrapper.unmount();
});
it('allows records completion independently while payer linkage still gates invitations', async () => {
  mocks.post.mockResolvedValue({data:{result:{primary:{}}}});
  const wrapper=mount(Panel,{props:{open:true,clientId:12,agencyId:2,creationFlow:true,requireVerifiedPayers:true,initialTexts:{insurance:'Example (00050): Primary'}},global:{stubs}});await flushPromises();
  expect(wrapper.emitted('imported')).toBeUndefined();const finish=()=>wrapper.findAll('button').find(b=>b.text()==='Finish client import');expect(finish().attributes('disabled')).toBeUndefined();
  wrapper.findComponent({name:'ClientPayerLinkage'}).vm.$emit('ready-change',true);await flushPromises();await finish().trigger('click');await flushPromises();await confirmCompletion(wrapper);expect(wrapper.emitted('imported')).toHaveLength(1);wrapper.unmount();
});
it('blocks next-client navigation when a private draft save fails',async()=>{
  const wrapper=mount(Panel,{props:{open:true,clientId:12,agencyId:2},global:{stubs}});await flushPromises();mocks.put.mockRejectedValue({response:{status:409,data:{error:{message:'Draft changed in another window'}}}});
  await wrapper.get('textarea[data-section=comments]').setValue('Keep this draft');await expect(wrapper.vm.prepareLeave()).resolves.toBe(false);expect(wrapper.text()).toContain('Draft changed in another window');expect(wrapper.get('textarea[data-section=comments]').element.value).toBe('Keep this draft');wrapper.unmount();
});

it('places patient comments first and contacts directly below demographics, with one coverage paste',async()=>{
 const wrapper=mount(Panel,{props:{open:true,clientId:12,agencyId:2},global:{stubs}});await flushPromises();
 const keys=wrapper.findAll('textarea[data-section]').map(node=>node.attributes('data-section'));
 expect(keys.slice(0,3)).toEqual(['comments','demographics','contacts']);expect(keys.filter(key=>['insurance','payer'].includes(key))).toEqual(['insurance']);wrapper.unmount();
});
it('shows primary and secondary coverage together and autosaves both',async()=>{
 const wrapper=mount(Panel,{props:{open:true,clientId:12,agencyId:2},global:{stubs}});await flushPromises();

 await wrapper.get('textarea[data-section=insurance]').setValue('Primary policy');
 expect(wrapper.get('textarea[data-section=secondaryInsurance]').element.value).toBe('');
 await wrapper.get('textarea[data-section=secondaryInsurance]').setValue('Secondary policy');
 expect(wrapper.get('textarea[data-section=insurance]').element.value).toBe('Primary policy');await wrapper.vm.prepareLeave();
 expect(mocks.put).toHaveBeenLastCalledWith('/clients/12/chart-import/drafts/insurance',expect.objectContaining({metadata:expect.objectContaining({position:'primary',coverageDrafts:{primary:{text:'Primary policy',imported:false},secondary:{text:'Secondary policy',imported:false}}})}),expect.anything());wrapper.unmount();
});
it('imports all filled coverage slots with their own position even while the selected slot is empty',async()=>{
 mocks.post.mockResolvedValue({data:{result:{secondary:{}}}});
 const wrapper=mount(Panel,{props:{open:true,clientId:12,agencyId:2},global:{stubs}});await flushPromises();
 await wrapper.get('textarea[data-section=secondaryInsurance]').setValue('Secondary policy');
 await wrapper.findAll('button').find(b=>b.text()==='Import all filled sections').trigger('click');await flushPromises();
 expect(mocks.post).toHaveBeenCalledWith('/clients/12/chart-import/sections/insurance',{text:'Secondary policy',position:'secondary'},expect.anything());
 expect(wrapper.emitted('section-imported')).toHaveLength(1);wrapper.unmount();
});
it('requires payer linkage for a secondary-only draft after returning to blank primary',async()=>{
 mocks.get.mockResolvedValue({data:{drafts:{insurance:{revision:1,value:{text:'Secondary policy',position:'secondary',imported:true,coverageDrafts:{primary:{text:'',imported:false},secondary:{text:'Secondary policy',imported:true}}}}}}});
 const wrapper=mount(Panel,{props:{open:true,clientId:12,agencyId:2,creationFlow:true,requireVerifiedPayers:true},global:{stubs}});await flushPromises();
 expect(wrapper.get('textarea[data-section=insurance]').element.value).toBe('');
 expect(wrapper.get('textarea[data-section=secondaryInsurance]').element.value).toBe('Secondary policy');
 const finish=wrapper.findAll('button').find(b=>b.text()==='Finish client import');expect(finish.attributes('disabled')).toBeUndefined();expect(wrapper.emitted('imported')).toBeUndefined();wrapper.unmount();
});
it('routes source guardian channels separately and reimports demographics after correcting their owner',async()=>{
 mocks.post.mockResolvedValue({data:{parsed:{fullName:'Synthetic Client',contactPhone:'555-111-2222',email:'parent@example.test'}}});
 const wrapper=mount(Panel,{props:{open:true,clientId:12,agencyId:2,initialTexts:{demographics:'Legal Name\nSynthetic Client'}},global:{stubs}});await flushPromises();
 const button=()=>wrapper.findAll('button').find(b=>b.text()==='Import patient info');
 await button().trigger('click');await flushPromises();
 expect(mocks.post.mock.calls.some(([url])=>url.endsWith('/demographics/import'))).toBe(false);
 await wrapper.get('.ehr-contact-review input[type="checkbox"]').setValue(true);await button().trigger('click');await flushPromises();
 expect(mocks.post).toHaveBeenCalledWith('/clients/12/demographics/import',expect.objectContaining({contactOwner:'guardian'}),expect.anything());
 await wrapper.get('section[aria-label="Patient info"] select').setValue('client');
 await wrapper.get('.ehr-contact-review input[type="checkbox"]').setValue(true);await button().trigger('click');await flushPromises();
 expect(mocks.post.mock.calls.filter(([url])=>url.endsWith('/demographics/import'))).toHaveLength(2);
 expect(mocks.post).toHaveBeenLastCalledWith('/clients/12/demographics/import',expect.objectContaining({contactOwner:'client'}),expect.anything());wrapper.unmount();
});

it('places assignments after the records and saves pending assignment changes as drafts before leaving',async()=>{
 const leave=vi.fn(()=>false);const AssignmentStub=defineComponent({name:'ClientUpdateAssignments',emits:['busy','ready','updated'],setup(_, {expose}){expose({prepareLeave:()=>false,saveWorkingDraft:leave});},template:'<section data-assignments>Assignments controls</section>'});
 const wrapper=mount(Panel,{props:{open:true,clientId:12,agencyId:2},global:{stubs:{...stubs,ClientUpdateAssignments:AssignmentStub}}});await flushPromises();
 expect(wrapper.find('[data-assignments]').exists()).toBe(true);expect(wrapper.html().indexOf('data-assignments')).toBeGreaterThan(wrapper.html().indexOf('data-section="plan"'));
 expect(await wrapper.vm.prepareLeave()).toBe(false);expect(leave).toHaveBeenCalledOnce();
 await wrapper.findAll('button').find(button=>button.text()==='Mark done').trigger('click');await flushPromises();expect(mocks.post.mock.calls.some(([url])=>url.endsWith('/note-aid-setup-complete'))).toBe(false);expect(wrapper.emitted('done')).toBeUndefined();
 wrapper.findComponent(AssignmentStub).vm.$emit('busy',true);await flushPromises();expect(wrapper.emitted('busy').at(-1)).toEqual([true]);
 wrapper.findComponent(AssignmentStub).vm.$emit('busy',false);wrapper.findComponent(AssignmentStub).vm.$emit('ready',true);leave.mockReturnValue(true);await flushPromises();expect(await wrapper.vm.prepareLeave()).toBe(true);
 await wrapper.findAll('button').find(button=>button.text()==='Mark done').trigger('click');await flushPromises();await confirmCompletion(wrapper);expect(mocks.post).toHaveBeenCalledWith('/clients/12/chart-import/complete',{keptBlankSections:expect.any(Array)},expect.anything());expect(wrapper.emitted('done')).toHaveLength(1);wrapper.unmount();
});

it('honors client-owned contact channels selected before creating an office chart',async()=>{
 mocks.post.mockResolvedValue({data:{parsed:{fullName:'Synthetic adult',email:'adult@example.test'}}});
 const wrapper=mount(Panel,{props:{open:true,clientId:12,agencyId:2,creationFlow:true,requireVerifiedPayers:true,initialContactOwner:'client',initialContactOwnerConfirmed:true,initialTexts:{demographics:'Legal Name\nSynthetic adult'}},global:{stubs}});await flushPromises();
 expect(mocks.post).toHaveBeenCalledWith('/clients/12/demographics/import',expect.objectContaining({contactOwner:'client'}),expect.anything());wrapper.unmount();
});
it('keeps assignments and the portal invitation inside the creation flow before final completion',async()=>{
 const AssignmentStub=defineComponent({name:'ClientUpdateAssignments',emits:['ready'],setup(_, {emit,expose}){onMounted(()=>emit('ready',false));expose({prepareLeave:()=>true});},template:'<section data-create-assignments />'});
 const wrapper=mount(Panel,{props:{open:true,clientId:12,agencyId:2,creationFlow:true,requireVerifiedPayers:true},global:{stubs:{...stubs,ClientUpdateAssignments:AssignmentStub}}});await flushPromises();const finish=()=>wrapper.findAll('button').find(button=>button.text()==='Finish client import');expect(finish().attributes('disabled')).toBeUndefined();
 expect(wrapper.html().indexOf('data-create-assignments')).toBeLessThan(wrapper.html().indexOf('client-transition-invitation-stub'));expect(wrapper.html().indexOf('client-transition-invitation-stub')).toBeLessThan(wrapper.html().indexOf('Finish client import'));
 wrapper.findComponent(AssignmentStub).vm.$emit('ready',true);await flushPromises();expect(finish().attributes('disabled')).toBeUndefined();wrapper.unmount();
});

it('explains the remaining steps and distinguishes a saved paste from a successful import',async()=>{
 mocks.post.mockResolvedValue({data:{}});
 const wrapper=mount(Panel,{props:{open:true,clientId:12,agencyId:2,creationFlow:true,requireVerifiedPayers:true,autoImport:false,pendingProviderAssignment:true,initialTexts:{demographics:'Legal Name\nSynthetic Client'}},global:{stubs}});await flushPromises();
 expect(wrapper.text()).toContain('Patient info · Ready to import');expect(wrapper.get('[aria-label="Remaining import steps"]').text()).toContain('Import patient info.');expect(wrapper.text()).toContain('Resolve the provider assignment');expect(wrapper.findAll('button').find(button=>button.text()==='Finish client import').attributes('disabled')).toBeUndefined();wrapper.unmount();
});
it('keeps the import open when server completion fails after sections have saved',async()=>{
 mocks.post.mockImplementation(async url=>{if(url.endsWith('/chart-import/complete'))throw{response:{status:409,data:{error:{message:'Review a remaining section'}}}};return{data:{parsed:{fullName:'Synthetic Client'}}};});
 const wrapper=mount(Panel,{props:{open:true,clientId:12,agencyId:2,creationFlow:true,requireVerifiedPayers:true,initialTexts:{demographics:'Legal Name\nSynthetic Client'}},global:{stubs}});await flushPromises();
 await wrapper.findAll('button').find(button=>button.text()==='Finish client import').trigger('click');await flushPromises();await confirmCompletion(wrapper);expect(wrapper.text()).toContain('Review a remaining section');expect(wrapper.emitted('imported')).toBeUndefined();expect(wrapper.get('textarea[data-section=demographics]').element.value).toContain('Synthetic Client');wrapper.unmount();
});

it('uses the client profile drafts over stale creation pastes, including an intentionally cleared field',async()=>{
 mocks.get.mockResolvedValue({data:{drafts:{plan:{revision:5,value:{text:'Latest source plan',imported:true,needsReview:false}},comments:{revision:3,value:{text:'',imported:false}},intake:{revision:2,value:{text:'Saved H0031 source',imported:true,serviceCode:'H0031'}}}}});
 mocks.post.mockResolvedValue({data:{progress:{status:'complete'}}});
 const wrapper=mount(Panel,{props:{open:true,clientId:12,agencyId:2,creationFlow:true,requireVerifiedPayers:true,autoImport:false,initialTexts:{plan:'Stale creation plan',comments:'Removed old comment',intake:'Old intake'}},global:{stubs}});await flushPromises();
 expect(wrapper.get('textarea[data-section=plan]').element.value).toBe('Latest source plan');expect(wrapper.get('textarea[data-section=comments]').element.value).toBe('');expect(wrapper.get('[data-intake-service]').element.value).toBe('H0031');
 await wrapper.findAll('button').find(b=>b.text()==='Finish client import').trigger('click');await flushPromises();await confirmCompletion(wrapper);
 expect(mocks.post).toHaveBeenCalledWith('/clients/12/chart-import/complete',{keptBlankSections:expect.any(Array)},expect.anything());expect(mocks.post.mock.calls.some(([url])=>url.endsWith('/intake-note/import')||url==='/medical-billing/treatment-plans')).toBe(false);expect(wrapper.emitted('imported')).toHaveLength(1);wrapper.unmount();
});
it('marks imported intake and plan drafts done without attesting to clinical finalization',async()=>{
 mocks.get.mockResolvedValue({data:{drafts:{intake:{value:{text:'Original intake',serviceCode:'90791',imported:true,needsReview:true}},plan:{value:{text:'Original plan',imported:true,needsReview:true}}}}});mocks.post.mockResolvedValue({data:{}});
 const wrapper=mount(Panel,{props:{open:true,clientId:12,agencyId:2},global:{stubs}});await flushPromises();await wrapper.findAll('button').find(b=>b.text()==='Mark done').trigger('click');await flushPromises();await confirmCompletion(wrapper);
 expect(mocks.post).toHaveBeenCalledWith('/clients/12/chart-import/complete',{keptBlankSections:expect.any(Array)},expect.anything());expect(wrapper.emitted('done')).toHaveLength(1);expect(mocks.post.mock.calls.some(([url])=>url.endsWith('/finalize')||url.endsWith('/note-aid-setup-complete'))).toBe(false);wrapper.unmount();
});

it('restores the latest coverage slot and contact owner rather than stale creation defaults',async()=>{
 mocks.get.mockResolvedValue({data:{drafts:{demographics:{value:{text:'Saved demographics',imported:true,contactOwner:'client'}},insurance:{value:{text:'Saved secondary',position:'secondary',coverageDrafts:{primary:{text:'Latest primary',imported:true},secondary:{text:'Saved secondary',imported:true}},imported:true}}}}});
 const wrapper=mount(Panel,{props:{open:true,clientId:12,agencyId:2,creationFlow:true,autoImport:false,initialTexts:{insurance:'Stale primary'}},global:{stubs}});await flushPromises();
 expect(wrapper.get('section[aria-label="Patient info"] select').element.value).toBe('client');expect(wrapper.get('textarea[data-section=insurance]').element.value).toBe('Latest primary');expect(wrapper.get('textarea[data-section=secondaryInsurance]').element.value).toBe('Saved secondary');expect(wrapper.find('select[aria-label="Coverage position"]').exists()).toBe(false);expect(wrapper.get('textarea[data-section=insurance]').element.value).toBe('Latest primary');wrapper.unmount();
});
it('requires remaining pasted data to import and blank sections to be confirmed before completion',async()=>{
 mocks.post.mockResolvedValue({data:{result:{message:'Saved'}}});const wrapper=mount(Panel,{props:{open:true,clientId:12,agencyId:2},global:{stubs}});await flushPromises();
 await wrapper.get('textarea[data-section=comments]').setValue('Source comment');await wrapper.findAll('button').find(b=>b.text()==='Mark done').trigger('click');
 const complete=()=>wrapper.findAll('button').find(b=>b.text()==='Complete records import');expect(complete().attributes('disabled')).toBeDefined();expect(wrapper.text()).toContain('Patient comments');
 await wrapper.findAll('button').find(b=>b.text()==='Import remaining pasted sections').trigger('click');await flushPromises();expect(complete().attributes('disabled')).toBeDefined();expect(wrapper.get('textarea[data-section=comments]').attributes('disabled')).toBeDefined();
 expect(wrapper.emitted('done')).toBeUndefined();expect(wrapper.emitted('section-imported')).toHaveLength(1);await confirmCompletion(wrapper);expect(wrapper.emitted('done')).toHaveLength(1);expect(mocks.post).toHaveBeenLastCalledWith('/clients/12/chart-import/complete',{keptBlankSections:expect.arrayContaining(['intake','plan','contacts'])},expect.anything());wrapper.unmount();
});
it('offers to import unsaved pasted information on leaving, or preserves it as a private draft',async()=>{
 mocks.post.mockResolvedValue({data:{result:{message:'Saved'}}});const wrapper=mount(Panel,{props:{open:true,clientId:12,agencyId:2},global:{stubs}});await flushPromises();await wrapper.get('textarea[data-section=comments]').setValue('Saved source comment');
 expect(await wrapper.vm.prepareLeave()).toBe(true);expect(mocks.post).not.toHaveBeenCalled();expect(mocks.put).toHaveBeenCalled();
 window.confirm.mockReturnValue(true);expect(await wrapper.vm.prepareLeave()).toBe(true);expect(mocks.post).toHaveBeenCalledWith('/clients/12/chart-import/sections/comments',expect.objectContaining({text:'Saved source comment'}),expect.anything());wrapper.unmount();
});
it('keeps the explicit finish action available for referral and task creation flows too',async()=>{
 mocks.post.mockResolvedValue({data:{parsed:{fullName:'Synthetic Client'}}});const wrapper=mountPanel({demographics:'Legal Name: Synthetic Client'});await flushPromises();
 expect(wrapper.emitted('imported')).toBeUndefined();await wrapper.findAll('button').find(b=>b.text()==='Finish client import').trigger('click');await confirmCompletion(wrapper);expect(wrapper.emitted('imported')).toHaveLength(1);wrapper.unmount();
});
it('updates contacts alone without making hidden old insurance or intake drafts block the invitation or completion',async()=>{
 mocks.get.mockResolvedValue({data:{drafts:{insurance:{value:{text:'Unimported old primary',coverageDrafts:{primary:{text:'Unimported old primary',imported:false},secondary:{text:'',imported:false}}}},intake:{value:{text:'Unimported old intake'}}}}});mocks.post.mockResolvedValue({data:{result:[]}});
 const w=mount(Panel,{props:{open:true,clientId:12,agencyId:2,onlySections:['contacts'],autoImport:false},global:{stubs}});await flushPromises();expect(w.find('textarea[data-section=insurance]').exists()).toBe(false);expect(w.find('textarea[data-section=intake]').exists()).toBe(false);expect(w.findComponent({name:'ClientUpdateAssignments'}).exists()).toBe(false);
 await w.get('textarea[data-section=contacts]').setValue('Synthetic parent contact');await w.findAll('button').find(b=>b.text()==='Import additional contacts').trigger('click');await flushPromises();expect(w.findComponent({name:'ClientTransitionInvitation'}).props('sendingEnabled')).toBe(true);await w.findAll('button').find(b=>b.text()==='Mark done').trigger('click');await confirmCompletion(w);expect(mocks.post).toHaveBeenCalledWith('/clients/12/chart-import/start',{sections:['contacts']},expect.anything());expect(mocks.post).toHaveBeenCalledWith('/clients/12/chart-import/complete',{keptBlankSections:[]},expect.anything());expect(w.emitted('done')).toHaveLength(1);w.unmount();
});

it('accepts a later secondary paste while primary coverage stays imported and imports only the new box',async()=>{
 mocks.get.mockResolvedValue({data:{drafts:{insurance:{value:{text:'Saved primary',position:'primary',imported:true,coverageDrafts:{primary:{text:'Saved primary',imported:true},secondary:{text:'',imported:false}}}}}}});
 mocks.post.mockResolvedValue({data:{result:{secondary:{}}}});
 const wrapper=mount(Panel,{props:{open:true,clientId:12,agencyId:2},global:{stubs}});await flushPromises();
 expect(wrapper.get('textarea[data-section=insurance]').attributes('disabled')).toBeDefined();expect(wrapper.get('textarea[data-section=secondaryInsurance]').attributes('disabled')).toBeUndefined();
 await wrapper.get('textarea[data-section=secondaryInsurance]').setValue('New secondary policy');
 await wrapper.findAll('button').find(button=>button.text()==='Import insurance').trigger('click');await flushPromises();
 expect(mocks.post.mock.calls.filter(([url])=>url.endsWith('/sections/insurance')).map(([,body])=>[body.position,body.text])).toEqual([['secondary','New secondary policy']]);
 expect(wrapper.get('textarea[data-section=insurance]').element.value).toBe('Saved primary');wrapper.unmount();
});

it('uses fresh merge pastes and preserves saved drafts and insurance slots left blank',async()=>{
 mocks.get.mockResolvedValue({data:{drafts:{
  comments:{revision:3,value:{text:'Previous chart comment',imported:true}},
  contacts:{revision:2,value:{text:'Parent already saved',imported:true}},
  insurance:{revision:4,value:{text:'Previous primary',imported:true,coverageDrafts:{primary:{text:'Previous primary',imported:true},secondary:{text:'Saved secondary',imported:true}}}}
 }}});
 const wrapper=mount(Panel,{props:{open:true,clientId:12,agencyId:2,mergeExisting:true,preferIncomingPastes:true,
  initialTexts:{comments:'Fresh chart comment',insurance:'Updated primary'},initialCoverageDrafts:{primary:{text:'Updated primary'},secondary:{text:''}}},global:{stubs}});
 await flushPromises();
 expect(wrapper.get('textarea[data-section=comments]').element.value).toBe('Fresh chart comment');
 expect(wrapper.get('textarea[data-section=contacts]').element.value).toBe('Parent already saved');
 expect(wrapper.get('textarea[data-section=secondaryInsurance]').element.value).toBe('Saved secondary');
 await wrapper.vm.prepareLeave({confirmPending:false});
 expect(mocks.put).toHaveBeenCalledWith('/clients/12/chart-import/drafts/insurance',expect.objectContaining({
  revision:4,metadata:expect.objectContaining({coverageDrafts:{primary:{text:'Updated primary',imported:false},secondary:{text:'Saved secondary',imported:true}}})
 }),expect.anything());
 wrapper.unmount();
});

it('sends only the unresolved policy to Billing and completes the import while coverage review is pending',async()=>{
  mocks.post.mockImplementation(async (url,body)=>{
    if(url.endsWith('/sections/insurance')){
      if(body.deferToBilling)return {data:{result:{taskId:91}}};
      if(body.position==='primary')throw Error('Choose the client’s relationship to the subscriber.');
    }
    return {data:{result:{}}};
  });
  const wrapper=mount(Panel,{props:{open:true,clientId:12,agencyId:2,creationFlow:true,autoImport:false,onlySections:['insurance']},global:{stubs}});
  await flushPromises();
  await wrapper.get('textarea[data-section=insurance]').setValue('Example Plan: Primary\nMember ID\nTEST\nPolicy Holder\nUnclear');
  await wrapper.get('textarea[data-section=secondaryInsurance]').setValue('Other Plan: Secondary\nMember ID\nTEST2\nPolicy Holder\nSelf');
  await wrapper.findAll('button').find(b=>b.text()==='Import insurance').trigger('click');
  await flushPromises();
  expect(wrapper.text()).toContain('Choose the client’s relationship to the subscriber.');
  expect(wrapper.text()).toContain('Secondary insurance imported.');
  await wrapper.findAll('button').find(b=>b.text()==='Send primary insurance to Billing').trigger('click');
  await flushPromises();
  expect(mocks.post).toHaveBeenCalledWith('/clients/12/chart-import/sections/insurance',
    expect.objectContaining({position:'primary',deferToBilling:true,text:expect.stringContaining('Unclear')}),expect.anything());
  expect(wrapper.text()).toContain('Sent to Billing · Task #91');
  await wrapper.findAll('button').find(b=>b.text()==='Finish client import').trigger('click');
  await confirmCompletion(wrapper);
  expect(mocks.post).toHaveBeenCalledWith('/clients/12/chart-import/complete',{keptBlankSections:[]},expect.anything());
  expect(wrapper.emitted('imported')).toHaveLength(1);
  wrapper.unmount();
});

it('restores the Billing handoff on reload and requires new review after changing the policy paste',async()=>{
  const text='Example Plan: Secondary\nMember ID\nTEST2\nPolicy Holder\nUnclear';
  mocks.get.mockResolvedValue({data:{drafts:{insurance:{revision:1,billingTaskIds:{secondary:91},value:{
    position:'secondary',text,coverageDrafts:{primary:{text:'',imported:false},secondary:{text,imported:false}}
  }}}}});
  const wrapper=mount(Panel,{props:{open:true,clientId:12,agencyId:2,creationFlow:true,autoImport:false,onlySections:['insurance']},global:{stubs}});
  await flushPromises();
  expect(wrapper.text()).toContain('Sent to Billing · Task #91');
  const section=wrapper.get('textarea[data-section=secondaryInsurance]').element.parentElement.parentElement;
  await wrapper.findAll('select').find(select=>section.contains(select.element)).setValue('self');
  expect(wrapper.get('textarea[data-section=secondaryInsurance]').element.value).toContain('Relationship to Subscriber:\tself');
  expect(wrapper.text()).toContain('Self coverage uses the client’s saved name, birth date and address');
  expect(wrapper.text()).not.toContain('Sent to Billing · Task #91');
  await wrapper.findAll('button').find(b=>b.text()==='Finish client import').trigger('click');
  expect(wrapper.findAll('button').find(b=>b.text()==='Complete records import').attributes('disabled')).toBeDefined();
  wrapper.unmount();
});

it('compares current and pasted guardian details before saving and leaves the portal account separate', async () => {
  const contact = { fullName: 'Casey Example', email: 'new@example.test', phone: '303-555-0110', relationshipType: 'Parent' };
  const preview = { token: 'review-token', needsReview: true, rows: [{
    index: 0, incoming: contact, current: { ...contact, email: 'old@example.test', active: true },
    defaults: { fullName: 'incoming', email: 'incoming', phone: 'incoming', relationshipType: 'incoming' },
    profileExists: true, accountStatus: 'linked', detailsDiffer: true, isGuardian: true, missing: []
  }] };
  mocks.post.mockImplementation(async url => url.endsWith('/contacts/preview') ? { data: { preview } } : { data: { result: [] } });
  const w = mount(Panel, {
    props: { open: true, clientId: 12, agencyId: 2, initialTexts: { contacts: 'Edit\nCasey Example\nEmail\nnew@example.test\nRelationship\nParent' } },
    global: { stubs }
  });
  await flushPromises();
  await w.findAll('button').find(button => button.text() === 'Import additional contacts').trigger('click');
  await flushPromises();
  expect(mocks.post.mock.calls.some(([url]) => url.endsWith('/sections/contacts'))).toBe(false);
  expect(w.text()).toContain('Guardian portal account already linked');
  expect(w.text()).toContain('Guardian enrollment profile on file');
  expect(w.get('[aria-label="Email, From TherapyNotes"]').element.checked).toBe(true);
  await w.get('[aria-label="Email, On this chart"]').setValue(true);
  await w.findAll('button').find(button => button.text() === 'Save chosen contact details').trigger('click');
  await flushPromises();
  expect(mocks.post).toHaveBeenCalledWith('/clients/12/chart-import/sections/contacts', expect.objectContaining({
    contactReview: { token: 'review-token', choices: { 0: { email: 'current' } } }, preparePrimaryGuardian: false
  }), expect.anything());
  w.unmount();
});

it('lets staff retain the saved client-owned phone without copying SMS consent from a different number', async () => {
  mocks.post.mockImplementation(async url => url.endsWith('/demographics/parse') ? { data: {
    parsed: { fullName: 'Synthetic Client', contactPhone: '303-555-0110', textMessagesOk: true, appointmentReminderType: 'Text' },
    currentContact: { contactPhone: '303-555-0199' }
  } } : { data: {} });
  const w = mount(Panel, { props: {
    open: true, clientId: 12, agencyId: 2, initialTexts: { demographics: 'Legal Name: Synthetic Client' },
    initialContactOwner: 'client', initialContactOwnerConfirmed: true
  }, global: { stubs } });
  await flushPromises();
  await w.findAll('button').find(button => button.text() === 'Import patient info').trigger('click');
  await flushPromises();
  expect(mocks.post.mock.calls.some(([url]) => url.endsWith('/demographics/import'))).toBe(false);
  expect(w.get('[aria-label="Phone, From TherapyNotes"]').element.checked).toBe(true);
  await w.get('[aria-label="Phone, On this chart"]').setValue(true);
  await w.findAll('button').find(button => button.text() === 'Save chosen patient info').trigger('click');
  await flushPromises();
  expect(mocks.post).toHaveBeenCalledWith('/clients/12/demographics/import', expect.objectContaining({
    mergeExisting: true, demographics: expect.objectContaining({ contactPhone: '', textMessagesOk: undefined, appointmentReminderType: '' })
  }), expect.anything());
  w.unmount();
});
