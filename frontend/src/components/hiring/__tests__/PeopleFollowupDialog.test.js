import {beforeEach,afterEach,describe,it,expect,vi} from 'vitest';
import {mount,flushPromises} from '@vue/test-utils';
import Dialog from '../PeopleFollowupDialog.vue';
const m=vi.hoisted(()=>({get:vi.fn(),post:vi.fn(),put:vi.fn()}));
vi.mock('../../../services/api',()=>({default:m}));
const actionData={checkin:{label:'Check in and offer help',status:'open'},response:{label:'Request a response by a deadline',status:'awaiting_response',deadline:true},extend:{label:'Extend the response deadline',status:'deadline_extended',deadline:true},hold:{label:'Put follow-up on hold',status:'on_hold'},decline:{label:'Not selected',status:'not_selected',closing:true},withdraw:{label:'Withdraw the offer',status:'offer_withdrawn',closing:true},separation:{label:'Prepare a separation review',status:'separation_review',closing:true,reviewOnly:true}};
const actions=ids=>ids.map(id=>({id,...actionData[id]}));
let data,generated,wrapper;
beforeEach(()=>{
  vi.clearAllMocks();
  data={facts:{firstName:'Alex',organization:'Example Practice',stageLabel:'Offer extended',employment:'not_started',caseStatus:'open',outstanding:['Agreement'],startDate:'2026-12-20'},events:[],communications:[],recipient:'alex@example.test',replyTo:'people@example.test',savedDrafts:[],coverage:'Recorded company outreach only.',blockedReason:null,
    tones:[{id:'patient',label:'Patient and supportive'},{id:'straightforward',label:'Straightforward'},{id:'firm',label:'Firm'},{id:'final',label:'Final notice'}],goals:[{id:'retain',label:'Win them back / Keep working together'},{id:'clarify',label:'Get a clear decision'},{id:'close',label:'Close the process'}],
    actions:actions(['checkin','response','extend','hold','withdraw']),actionsByEmployment:{not_started:actions(['checkin','response','extend','hold','withdraw']),unknown:actions(['checkin','response','extend','hold','separation']),started:actions(['checkin','response','extend','hold','separation'])},
    suggestions:[{goal:'retain',action:'checkin',explanation:'14 days since the last recorded reply. Consider authorized flexibility.'},{goal:'clarify',action:'response',explanation:'Choose a response deadline.'},{goal:'close',action:'withdraw',explanation:'Review the record before a closing decision.'}]};
  generated={id:'11111111-2222-4333-8444-555555555555',subject:'Next steps',body:'Hi Alex,\n\nPlease reply.',html:'<p>Hi Alex, please reply.</p>',generator:'template',status:'draft',stale:false,reviewHash:'reviewed-message',selection:{action:'checkin',tone:'straightforward',goal:'clarify',employment:'not_started'}};
  m.get.mockImplementation(async()=>({data:structuredClone(data)}));
  m.post.mockImplementation(async(url,body)=>({data:url.endsWith('/drafts')?{...generated,selection:body}:url.endsWith('/contacts')?{ok:true,responsePaused:true}:{id:generated.id,status:'sent',communicationId:91}}));
  m.put.mockImplementation(async(url,body)=>({data:{...generated,...body,selection:{...generated.selection,reason:body.reason}}}));
});
afterEach(()=>{wrapper?.unmount();document.body.innerHTML='';});
const field=label=>[...document.querySelectorAll('.pf-dialog label')].find(node=>node.textContent.trim().startsWith(label))?.querySelector('select,input,textarea');
async function set(label,value){const node=field(label);node.value=value;node.dispatchEvent(new Event(node.tagName==='TEXTAREA' || node.tagName==='INPUT'?'input':'change',{bubbles:true}));await flushPromises();}
async function click(label){const node=[...document.querySelectorAll('.pf-dialog button')].find(node=>node.textContent.trim()===label);expect(node,`Button ${label}`).toBeTruthy();node.click();await flushPromises();}
async function setup(){wrapper=mount(Dialog,{props:{userId:715,agencyId:2,personName:'Alex Example'},attachTo:document.body});await flushPromises();return wrapper;}
describe('per-person strategy and reviewed communications',()=>{
  it('loads only on open and shows context, goal, outcome and tone separately',async()=>{
    await setup();expect(m.get).toHaveBeenCalledWith('/hiring/candidates/715/follow-up',{params:{agencyId:2}});
    for(const label of ['Your goal for this person','Desired outcome','Tone','Employment status'])expect(field(label)).toBeTruthy();
    expect(document.body.textContent).toContain('Offer extended');expect(m.post).not.toHaveBeenCalled();
  });
  it('allows firm retention with explicitly offered flexibility, independent of closing',async()=>{
    await setup();await set('Your goal','retain');await set('Tone','firm');await set('Offer or flexibility','We can discuss a later start date.');await click('Generate draft');
    expect(m.post).toHaveBeenCalledWith('/hiring/candidates/715/follow-up/drafts',expect.objectContaining({goal:'retain',action:'checkin',tone:'firm',offer:'We can discuss a later start date.'}),{params:{agencyId:2}});
    expect(document.body.textContent).toContain('14 days');expect(document.querySelector('iframe')).toBeNull();
  });
  it('selects the stage-appropriate closing outcome and requires a decision reason',async()=>{
    await setup();await set('Your goal','close');expect(field('Desired outcome').value).toBe('withdraw');
    await click('Generate draft');await click('Review message & outcome');expect(document.body.textContent).toContain('Enter the internal decision reason');
    expect(m.put).not.toHaveBeenCalled();expect(m.post.mock.calls.some(([url])=>url.endsWith('/confirm'))).toBe(false);
  });
  it('keeps a closing goal while employment review changes the appropriate outcome',async()=>{
    await setup();await set('Your goal','close');await set('Employment status','started');expect(field('Desired outcome').value).toBe('separation');expect(field('Your goal').value).toBe('close');
  });
  it('clears a draft when goal, tone or desired outcome changes',async()=>{
    await setup();await click('Generate draft');expect(field('Subject')).toBeTruthy();await set('Tone','patient');expect(field('Subject')).toBeUndefined();
    expect(document.querySelector('iframe')).toBeNull();
  });
  it('saves edits and shows the reviewed email before explicit send confirmation',async()=>{
    await setup();await click('Generate draft');await set('Subject','My edited subject');await click('Review message & outcome');
    expect(m.put).toHaveBeenCalledWith(expect.stringContaining(generated.id),expect.objectContaining({subject:'My edited subject'}),{params:{agencyId:2}});
    expect(document.querySelector('iframe').getAttribute('sandbox')).toBe('');
    let button=[...document.querySelectorAll('button')].find(node=>node.textContent==='Confirm action & send email');expect(button.disabled).toBe(true);
    field('I reviewed').click();await flushPromises();await click('Confirm action & send email');
    expect(m.post).toHaveBeenCalledWith(expect.stringContaining('/confirm'),expect.objectContaining({confirmed:true,reviewHash:'reviewed-message'}),{params:{agencyId:2}});
    expect(document.body.textContent).toContain('Inbox receipt is not yet confirmed');
  });
  it('requires separate authority confirmation for an offered incentive',async()=>{
    await setup();await set('Your goal','retain');await set('Offer or flexibility','A later start date can be discussed.');await click('Generate draft');await click('Review message & outcome');
    field('I reviewed').click();await flushPromises();let button=[...document.querySelectorAll('button')].find(node=>node.textContent==='Confirm action & send email');expect(button.disabled).toBe(true);
    field('I am authorized').click();await flushPromises();expect(button.disabled).toBe(false);
  });
  it('pauses the previous review when a reply is logged and invalidates an old draft',async()=>{
    await setup();await click('Generate draft');await click('Log contact or reply');await set('Outcome','response');await set('Contact note','Confirmed they still want to continue.');
    document.querySelector('.pf-contact').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));await flushPromises();
    expect(m.post).toHaveBeenCalledWith(expect.stringContaining('/contacts'),expect.objectContaining({outcome:'response'}),{params:{agencyId:2}});
    expect(document.body.textContent).toContain('previous deadline review is paused');expect(field('Subject')).toBeUndefined();
  });
  it('retains the same draft ID on an uncertain send retry',async()=>{
    await setup();await click('Generate draft');await click('Review message & outcome');field('I reviewed').click();await flushPromises();
    m.post.mockRejectedValueOnce(Error('network timeout'));await click('Confirm action & send email');expect(document.body.textContent).toContain('retry to retrieve its receipt');
    field('I reviewed').click();await flushPromises();await click('Confirm action & send email');
    expect(m.post.mock.calls.filter(([url])=>url.endsWith('/confirm')).map(([url])=>url)).toEqual([`/hiring/candidates/715/follow-up/drafts/${generated.id}/confirm`,`/hiring/candidates/715/follow-up/drafts/${generated.id}/confirm`]);
  });
  it('discards a delayed generation response when the person or company changes',async()=>{
    await setup();let release;m.post.mockImplementationOnce(()=>new Promise(resolve=>{release=resolve;}));
    document.querySelector('.pf-main button.pf-primary').click();await flushPromises();await wrapper.setProps({userId:716,agencyId:3});await flushPromises();
    release({data:{...generated,subject:'OLD COMPANY PRIVATE DRAFT'}});await flushPromises();expect(document.body.textContent).not.toContain('OLD COMPANY PRIVATE DRAFT');expect(field('Subject')).toBeUndefined();
  });
  it('shows closed decisions as retained records without offering a new send',async()=>{
    data.facts.closed=true;data.savedDrafts=[{...generated,status:'sent',selection:{...generated.selection,reason:'Reviewed decision.'}}];await setup();
    expect(field('Desired outcome')).toBeUndefined();await click('View record');expect(document.body.textContent).toContain('Reviewed decision.');expect(document.querySelector('iframe')).toBeTruthy();
  });
});
