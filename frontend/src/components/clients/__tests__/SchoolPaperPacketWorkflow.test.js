import {mount,flushPromises} from '@vue/test-utils';
import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import SchoolPaperPacketWorkflow from '../SchoolPaperPacketWorkflow.vue';
import api from '../../../services/api';
vi.mock('../../../services/api',()=>({default:{get:vi.fn(),post:vi.fn(),put:vi.fn(),patch:vi.fn()}}));
vi.mock('../../documents/PDFPreview.vue',()=>({default:{props:['pdfUrl'],template:'<div data-test="packet">{{pdfUrl}}</div>'}}));
const saveInsurance=vi.fn(),saveRoi=vi.fn(),pendingRoi=vi.fn(),reloadRoi=vi.fn();
let context,w;
const steps=['demographics','guardian1','guardian2','school','insurance'];
const guardian=(id)=>({guardian_user_id:id,first_name:'Synthetic',last_name:`Parent ${id}`,email:`parent${id}@example.com`,relationship_title:'Parent',access_enabled:1});
beforeEach(()=>{
 vi.stubGlobal('URL',Object.assign(class extends URL {},{createObjectURL:vi.fn(()=> 'blob:synthetic-paper'),revokeObjectURL:vi.fn()}));
 vi.clearAllMocks();saveInsurance.mockResolvedValue(true);saveRoi.mockResolvedValue(true);pendingRoi.mockReturnValue([{schoolStaffUserId:99,nextState:'roi_docs'}]);reloadRoi.mockResolvedValue();
 context={documents:[{id:9,mime_type:'application/pdf',scan_status:'clean',submittedDate:'2026-11-15'}],client:{id:4,agency_id:2,organization_id:3,full_name:'Synthetic Student',date_of_birth:'2018-01-02',insurance_type_id:7},schoolName:'Example School',guardians:[guardian(20),guardian(21)],state:{completedSteps:[],invitations:{}},packetRead:{id:11,documentId:9,status:'applied',roiSignatureDetected:true,disclosureSignatureDetected:true,versionLabel:'2026-08-20'}};
 api.get.mockImplementation(async(path)=>path.includes('/view')?{data:{text:async()=>JSON.stringify({url:'/synthetic-private-packet.pdf'})},headers:{'content-type':'application/json'}}:{data:path.endsWith('/paper-packet-processing')?structuredClone(context):path==='/client-settings/insurance-types'?[{id:7,label:'Commercial',is_active:1}]:[]});
 api.put.mockImplementation(async(path,{step,data})=>{if(step==='draft'){context.workingDraft={...structuredClone(data),clientId:4,agencyId:2};context.state.workingDraftRevision=Number(context.state.workingDraftRevision||0)+1;return {data:{state:structuredClone(context.state)}};}context.state.completedSteps=[...new Set([...context.state.completedSteps,step])];if(step==='consents'&&data.evidenceReview)context.state.consentReview={...data.evidenceReview,kind:'human_source_review'};if(step==='demographics')context.state.documentId=data.documentId;if(step.startsWith('guardian'))context.state[`${step}Id`]=data.guardianUserId||null;return {data:{state:structuredClone(context.state)}};});
 api.post.mockResolvedValue({data:{state:{completedSteps:steps,processedAt:'2026-11-07T22:00:00Z',invitations:{20:{status:'sent'},21:{status:'failed'}}}}});
});
afterEach(()=>{w?.unmount();vi.useRealTimers();vi.unstubAllGlobals();});
async function render({realRoi=false}={}){w=mount(SchoolPaperPacketWorkflow,{props:{clientId:4},global:{stubs:{
 PDFPreview:{props:['pdfUrl'],emits:['loaded'],mounted(){this.$emit('loaded',{totalPages:6})},template:'<div data-test="packet">{{pdfUrl}}</div>'},
 ClientInsuranceEditor:{template:'<form><input value="Unsaved policy edit" /></form>',methods:{save:saveInsurance}},
 AssignmentCoverageReview:true,ClientTransitionInvitation:true,ClientOnboardingRoiStaffPanel:realRoi?false:{template:'<div data-test="roi"/>',methods:{saveAllDirty:saveRoi,getPendingChanges:pendingRoi,reload:reloadRoi}}
}}});await flushPromises();}
const next=()=>w.findAll('.paper-actions button').at(-1).trigger('click');
it('saves the single insurance editor as a draft and advances without requesting a separate verification',async()=>{
 context.state={documentId:9,completedSteps:steps.slice(0,4)};await render();await w.findAll('nav button')[4].trigger('click');expect(w.text()).not.toContain('Verify insurance (optional)');await next();await flushPromises();expect(saveInsurance).toHaveBeenCalledExactlyOnceWith({paperEntry:true});expect(api.post).not.toHaveBeenCalled();expect(w.get('.paper-entry h4').text()).toContain('Paper consents and release');
});
it('keeps the PDF visible beside one step and resumes saved progress with separate guardian accounts',async()=>{
 await render();expect(w.get('[data-test="packet"]').text()).toContain('synthetic-private-packet.pdf');expect(w.findAll('fieldset')).toHaveLength(1);
 await next();await flushPromises();expect(w.get('.paper-entry h4').text()).toContain('Parent 1');await next();await flushPromises();expect(context.state.guardian1Id).toBe(20);
 w.unmount();await render();expect(w.get('.paper-entry h4').text()).toContain('Client demographics');await w.findAll('nav button')[2].trigger('click');await next();await flushPromises();expect(context.state.guardian2Id).toBe(21);expect(api.post).not.toHaveBeenCalled();expect(w.get('[data-test="packet"]').exists()).toBe(true);
});
it('saves insurance corrections before advancing, and stays on the step when that save fails',async()=>{
 context.state={completedSteps:steps.slice(0,4),documentId:9,guardian1Id:20,guardian2Id:21,sharedCustody:'yes'};await render();await w.findAll('nav button')[4].trigger('click');
 saveInsurance.mockResolvedValueOnce(false);await next();await flushPromises();expect(w.get('.paper-entry h4').text()).toContain('Insurance');expect(api.put).not.toHaveBeenCalled();
 await next();await flushPromises();expect(saveInsurance).toHaveBeenCalledTimes(2);expect(api.put).toHaveBeenCalledWith(expect.anything(),{step:'insurance',data:{reviewed:true,insuranceTypeId:7}});expect(w.get('.paper-entry h4').text()).toContain('Paper consents and release');expect(w.findAll('form form')).toHaveLength(0);
});
it('finishes only after saving ROI corrections and displays each recipient outcome',async()=>{
 context.state={completedSteps:steps,documentId:9,guardian1Id:20,guardian2Id:21,sharedCustody:'yes'};await render();
 await fillHuman();
 saveRoi.mockResolvedValueOnce(false);await next();await flushPromises();expect(api.post).not.toHaveBeenCalled();expect(w.get('[role="alert"]').text()).toContain('ROI corrections');
 await next();await flushPromises();expect(api.post).not.toHaveBeenCalled();expect(w.get('.paper-entry h4').text()).toContain('Review');await next();await flushPromises();expect(api.post).toHaveBeenCalledExactlyOnceWith('/clients/4/paper-packet-processing/complete',{signaturesConfirmed:true,staffRoiConfirmed:true});expect(w.text()).toContain('Parent 20: sent');expect(w.text()).toContain('Parent 21: failed');
 await w.findAll('button').find(b=>b.text()==='Retry welcome emails').trigger('click');await flushPromises();expect(saveRoi).toHaveBeenCalledTimes(2);expect(api.post).toHaveBeenCalledTimes(2);
});
it('finishes the seventh review and keeps welcome delivery and follow-up state on the profile',async()=>{
 context.state={completedSteps:[...steps,'consents'],documentId:9,guardian1Id:20,guardian2Id:21,sharedCustody:'yes',consentReview:{kind:'human_source_review',documentId:9,evaluationId:11,roi:{signerName:'Synthetic Parent',signedDate:'2026-11-10',page:5},disclosure:{signerName:'Synthetic Parent',signedDate:'2026-11-10',page:6}}};
 await render();await w.findAll('nav button')[6].trigger('click');
 expect(w.findAll('button').some(b=>b.text()==='Finish paper packet review')).toBe(true);
 const saved={...context.state,processedAt:'2026-11-17T15:00:00Z',insuranceReview:{followUpRequired:true,missingFields:['Member ID pending']},invitations:{20:{status:'not_sent'}},pendingActions:['provider','service_day']};api.post.mockResolvedValueOnce({data:{state:saved}});
 await next();await flushPromises();expect(w.emitted('close')).toHaveLength(1);expect(w.emitted('processed')[0][0]).toEqual(saved);expect(api.post).toHaveBeenCalledExactlyOnceWith('/clients/4/paper-packet-processing/complete',expect.objectContaining({signaturesConfirmed:true,staffRoiConfirmed:true}));
});
it('offers Finish for an already processed packet without retrying a failed preview or sending invitations',async()=>{
 context.state={completedSteps:[...steps,'consents'],documentId:9,processedAt:'2026-11-17T15:00:00Z',invitations:{20:{status:'not_sent'}},insuranceReview:{followUpRequired:true,missingFields:['Member ID pending']}};const saved=structuredClone(context.state);await render();
 await w.findAll('nav button')[6].trigger('click');await w.findAll('button').find(b=>b.text()==='Finish paper packet review').trigger('click');await flushPromises();
 expect(w.emitted('close')).toHaveLength(1);expect(w.emitted('processed')[0][0]).toEqual(saved);expect(api.post).not.toHaveBeenCalled();expect(w.text()).toContain('Welcome email status appears below');expect(w.text()).toContain('Send pending welcome emails');
});
it('keeps an unmatched paper packet pending without offering a new signature form',async()=>{
 context.state={completedSteps:steps,documentId:9};context.packetRead.status='needs_review';context.packetRead.versionLabel='';await render();await w.findAll('nav button')[5].trigger('click');expect(w.text()).toContain('Confirm the evidence on this uploaded packet');await next();await flushPromises();expect(api.put).not.toHaveBeenCalled();expect(w.text()).toContain('Printed packet version');expect(w.text()).toContain('no new signatures');expect(w.find('canvas').exists()).toBe(false);expect(api.post).not.toHaveBeenCalled();
});

it('previews encrypted PDF bytes and releases the private blob when closed',async()=>{
 const previous=api.get.getMockImplementation();
 api.get.mockImplementation(async(path,options)=>path.includes('/view')?{data:new Blob(['synthetic PDF'],{type:'application/pdf'}),headers:{'content-type':'application/pdf'}}:previous(path,options));
 await render();expect(w.get('[data-test="packet"]').text()).toBe('blob:synthetic-paper');
 expect(api.get).toHaveBeenCalledWith('/clients/4/paper-packet-processing/documents/9/view',{responseType:'blob',skipGlobalLoading:true});
 expect(api.get).not.toHaveBeenCalledWith('/phi-documents/clients/4');
 w.unmount();expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:synthetic-paper');
});

async function fillHuman(){await w.findAll('nav button')[5].trigger('click');await w.findAll('.paper-human-review input').find(i=>i.attributes('placeholder')).setValue('1.02');for(const select of w.findAll('.paper-signature-evidence select'))await select.setValue('present');for(const input of w.findAll('.paper-signature-evidence input'))await input.setValue(input.attributes('type')==='date'?'2026-11-12':input.attributes('type')==='number'?'1':'Synthetic Parent');for(const input of w.findAll('input[type="checkbox"]'))await input.setValue(true);}
it('offers usable, explicit source review when OCR misses signatures, and advances only after the reviewer records them',async()=>{
 context.state={completedSteps:steps,documentId:9};context.packetRead.status='needs_review';context.packetRead.roiSignatureDetected=false;context.packetRead.disclosureSignatureDetected=false;context.packetRead.reviewReasons=['replacement_packet_requires_review','roi_signature_missing'];
 await render();await w.findAll('nav button')[5].trigger('click');expect(w.text()).toContain('Confirm the evidence');await next();await flushPromises();expect(api.put).not.toHaveBeenCalled();await fillHuman();await next();await flushPromises();expect(api.put).toHaveBeenCalledWith(expect.anything(),expect.objectContaining({step:'consents',data:expect.objectContaining({staffChanges:[{schoolStaffUserId:99,nextState:'roi_docs'}],evidenceReview:expect.objectContaining({documentId:9,evaluationId:11,versionLabel:'1.02',sourceViewed:true,denyReviewed:true})})}));expect(w.get('.paper-entry h4').text()).toContain('Review');expect(w.text()).toContain('Synthetic Parent');
});
it('autosaves a working entry and restores it after a literal remount without marking a step complete',async()=>{
 vi.useFakeTimers();await render();await w.findAll('label').find(l=>l.text()==='Preferred language').get('input').setValue('B20-UNSAVED-REMOUNT-PROBE');await vi.advanceTimersByTimeAsync(600);await flushPromises();expect(w.text()).toContain('Entry draft saved. Save insurance policy changes separately before reloading.');expect(context.state.completedSteps).toEqual([]);w.unmount();await render();expect(w.findAll('label').find(l=>l.text()==='Preferred language').get('input').element.value).toBe('B20-UNSAVED-REMOUNT-PROBE');expect(api.post).not.toHaveBeenCalled();vi.useRealTimers();
});
it('keeps a failed autosave visible and does not close or approve the form',async()=>{vi.useFakeTimers();await render();api.put.mockRejectedValueOnce(Error('Unavailable'));await w.findAll('label').find(l=>l.text()==='Preferred language').get('input').setValue('Unsaved');await vi.advanceTimersByTimeAsync(600);await flushPromises();expect(w.text()).toContain('could not save');expect(context.state.completedSteps).toEqual([]);expect(w.emitted('close')).toBeUndefined();vi.useRealTimers();});

it('does not dirty or save a packet merely by inspecting another already available step',async()=>{
 vi.useFakeTimers();context.state.completedSteps=steps;await render();api.put.mockClear();await w.findAll('nav button')[0].trigger('click');await vi.advanceTimersByTimeAsync(800);await flushPromises();expect(api.put).not.toHaveBeenCalled();expect(w.text()).not.toContain('Unsaved changes');expect(w.text()).toContain('Client 000004 · Document #9 · Evaluation #11');
});

it('explains sequential controls and retains earlier source review IDs without inventing a completed negative case',async()=>{
 context.state.previousPackets=[{documentId:7,consentReview:{versionLabel:'1.01'},processedAt:'2026-11-11T10:00:00Z'}];await render();expect(w.findAll('nav button')[3].attributes('disabled')).toBeDefined();expect(w.findAll('nav button')[3].attributes('title')).toContain('Save the preceding step');expect(w.text()).toContain('Document #7 · Version 1.01');expect(api.put).not.toHaveBeenCalled();expect(api.post).not.toHaveBeenCalled();
});

it('does not request a quarantined preview and refreshes a completed check without replacing unsaved entry',async()=>{
 context.documents[0].scan_status='pending';await render();
 expect(api.get.mock.calls.some(([url])=>url.endsWith('/view'))).toBe(false);
 await w.get('input[maxlength="255"]').setValue('Unsaved synthetic name');
 api.post.mockResolvedValueOnce({data:{status:'queued',message:'Queued'}});
 await w.findAll('button').find(b=>b.text()==='Check file and read packet').trigger('click');await flushPromises();
 context.documents[0].scan_status='clean';
 await w.findAll('button').find(b=>b.text()==='Refresh file-check status').trigger('click');await flushPromises();
 expect(w.get('input[maxlength="255"]').element.value).toBe('Unsaved synthetic name');
 expect(w.get('[data-test="packet"]').text()).toContain('synthetic-private-packet.pdf');
 expect(api.post).toHaveBeenCalledTimes(1);
});

it('shows the missing required field without silently swallowing Save and continue',async()=>{
 context.client.date_of_birth=null;await render();await next();await flushPromises();
 expect(w.get('[role="alert"]').text()).toContain('Date of birth');
 expect(w.get('[role="alert"]').text()).toContain('leave this step pending');
 expect(api.put).not.toHaveBeenCalled();expect(w.get('.paper-entry h4').text()).toContain('Client demographics');
 const date=w.get('input[type="date"]');await date.setValue('2016-03-12');await next();await flushPromises();
 expect(api.put).toHaveBeenCalledWith(expect.anything(),expect.objectContaining({step:'demographics',data:expect.objectContaining({dateOfBirth:'2016-03-12'})}));
 expect(w.get('.paper-entry h4').text()).toContain('Parent 1');
});
it('hydrates a date-only field from a serialized database DATE without timezone conversion',async()=>{
 context.client.date_of_birth='2016-03-12T00:00:00.000Z';await render();expect(w.get('input[type="date"]').element.value).toBe('2016-03-12');
});
it('shows missing entry emails and unreviewed custody from step one without inventing OCR findings',async()=>{
 context.guardians=[];context.packetRead.status='needs_review';context.packetRead.reviewReasons=['replacement_packet_requires_review'];
 await render();const pending=w.get('[aria-label="Pending packet entry"]');expect(pending.text()).toContain('Parent 1 email is not recorded');expect(pending.text()).not.toContain('Parent 2 email is not recorded');expect(pending.text()).toContain('rights have not been reviewed');expect(pending.text()).toContain('file check does not confirm');expect(w.get('.paper-entry h4').text()).toContain('Client demographics');expect(api.put).not.toHaveBeenCalled();expect(api.post).not.toHaveBeenCalled();
});
it('restores a specific missing-email and unclear-custody working entry without marking the packet complete',async()=>{
 context.state.documentId=9;context.workingDraft={documentId:9,evaluationId:11,stage:0,secondPortalAccount:true,guardianForms:[{firstName:'Parent',lastName:'QA',email:'first@example.com'},{firstName:'Other',lastName:'QA',email:''}],sharedCustody:'unsure'};
 await render();const pending=w.get('[aria-label="Pending packet entry"]');expect(pending.text()).not.toContain('Parent 1 email is not recorded');expect(pending.text()).toContain('Parent 2 email is not recorded');expect(pending.text()).toContain('rights are unclear');expect(context.state.completedSteps).toEqual([]);expect(api.post).not.toHaveBeenCalled();
});
it('requires the insurance editor completion guard before advancing and skips it for explicit Self-Pay',async()=>{
 context.state={documentId:9,completedSteps:['demographics','guardian1','guardian2','school']};await render();await w.findAll('nav button')[4].trigger('click');saveInsurance.mockResolvedValueOnce(false);await next();await flushPromises();expect(saveInsurance).toHaveBeenCalledWith({paperEntry:true});expect(api.put).not.toHaveBeenCalled();expect(w.get('.paper-entry h4').text()).toContain('Insurance');expect(w.text()).toContain('Save the available insurance details');
 w.unmount();api.get.mockImplementation(async(path)=>path.includes('/view')?{data:{text:async()=>JSON.stringify({url:'/synthetic.pdf'})},headers:{'content-type':'application/json'}}:{data:path.endsWith('/paper-packet-processing')?structuredClone(context):path==='/client-settings/insurance-types'?[{id:7,label:'Self-Pay',insurance_key:'self_pay',is_active:1}]:[]});saveInsurance.mockClear();await render();await w.findAll('nav button')[4].trigger('click');await next();await flushPromises();expect(saveInsurance).not.toHaveBeenCalled();expect(w.get('.paper-entry h4').text()).toContain('Paper consents');
});
it('passes only the explicit partial-information confirmation to the server and displays saved lookup needs without blocking Finish',async()=>{
 context.state={documentId:9,completedSteps:['demographics','guardian1','guardian2','school']};saveInsurance.mockResolvedValue({saved:true,followUpRequired:true});await render();await w.findAll('nav button')[4].trigger('click');await next();await flushPromises();expect(api.put).toHaveBeenCalledWith('/clients/4/paper-packet-processing',expect.objectContaining({step:'insurance',data:{reviewed:true,insuranceTypeId:7}}));
 w.unmount();context.state={documentId:9,completedSteps:[...steps,'consents'],processedAt:'2026-11-14T15:00:00Z',insuranceReview:{partialInformationConfirmed:true,followUpRequired:true,missingFields:['Secondary Member ID is missing.'],coverageVerifiedByThisStep:false},invitations:{}};await render();const followup=w.get('[aria-label="Insurance staff follow-up"]');expect(followup.text()).toContain('Secondary Member ID is missing');expect(followup.text()).toContain('does not verify coverage');expect(w.text()).toContain('Paper packet processed');
});
it('does not restore an old autosave response after another child opens',async()=>{vi.useFakeTimers();await render();let finish;api.put.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve}));await w.findAll('label').find(l=>l.text()==='Preferred language').get('input').setValue('Old child probe');await vi.advanceTimersByTimeAsync(600);await flushPromises();context.client={...context.client,id:5,full_name:'Other Synthetic'};context.documents=[{id:10,mime_type:'application/pdf',scan_status:'clean'}];context.packetRead={...context.packetRead,id:12,documentId:10};context.state={completedSteps:[],workingDraftRevision:0};await w.setProps({clientId:5});await flushPromises();finish({data:{state:{workingDraftRevision:999}}});await flushPromises();expect(w.findAll('label').find(l=>l.text()==='Preferred language').get('input').element.value).not.toBe('Old child probe');expect(w.vm.state.workingDraftRevision).toBe(0);vi.useRealTimers();});

it('keeps real staff changes pending until the reviewed consents request succeeds, without direct ROI or expiry writes',async()=>{
 context.state={completedSteps:steps,documentId:9};context.packetRead.status='needs_review';context.packetRead.roiSignatureDetected=false;
 let committed=false;const originalGet=api.get.getMockImplementation(),originalPut=api.put.getMockImplementation();
 api.get.mockImplementation(async(path,...args)=>path.endsWith('/school-roi-access')?{data:{staff:[{school_staff_user_id:99,first_name:'QA',last_name:'Counselor',access_level:committed?'roi_docs':'packet',effective_access_state:committed?'roi_docs':'packet'}],roi_expires_at:null,paper_packet_vision:{status:'needs_review'}}}:originalGet(path,...args));
 await render({realRoi:true});await w.findAll('nav button')[5].trigger('click');const roi=w.findComponent({name:'ClientOnboardingRoiStaffPanel'});expect(roi.props('deferChanges')).toBe(true);
 expect(roi.findComponent({name:'ClientOnboardingRoiExpiryEditor'}).exists()).toBe(false);expect(roi.text()).not.toContain('Save changes');expect(roi.text()).not.toContain('Mark complete');
 await roi.get('select').setValue('roi_docs');await next();await flushPromises();expect(api.put.mock.calls.some(([path])=>path.includes('/school-roi-access/'))).toBe(false);expect(api.put.mock.calls.some(([,body])=>body.step==='consents')).toBe(false);
 await fillHuman();api.put.mockImplementationOnce(async()=>{throw{response:{status:409,data:{error:{message:'Source review changed.'}}}}});await next();await flushPromises();expect(w.text()).toContain('Source review changed.');expect(roi.get('select').element.value).toBe('roi_docs');
 expect(api.put.mock.calls.some(([path])=>path.includes('/school-roi-access/'))).toBe(false);
 api.put.mockImplementation(async(path,body)=>{if(body.step==='consents')committed=true;return originalPut(path,body);});await next();await flushPromises();
 expect(api.put).toHaveBeenCalledWith('/clients/4/paper-packet-processing',expect.objectContaining({step:'consents',data:expect.objectContaining({staffChanges:[{schoolStaffUserId:99,nextState:'roi_docs'}],evidenceReview:expect.objectContaining({documentId:9,evaluationId:11})})}));
 expect(api.get.mock.calls.filter(([path])=>path.endsWith('/school-roi-access'))).toHaveLength(2);expect(api.put.mock.calls.every(([path])=>path==='/clients/4/paper-packet-processing')).toBe(true);expect(api.post).not.toHaveBeenCalled();expect(w.get('.paper-entry h4').text()).toContain('Review');
});
it('allows prepared primary-parent corrections and advances without activating the account',async()=>{context.guardians[0]={...guardian(20),access_enabled:0,permissions_json:{pendingGuardianVerification:true,accountPreparationSource:'saved_guardian_contact'}};api.patch.mockResolvedValue({data:{ok:true}});await render();await next();await flushPromises();expect(w.text()).toContain('Portal account prepared');const phone=w.find('input[type="tel"]');expect(phone.attributes('readonly')).toBeUndefined();await phone.setValue('719-555-0123');await next();await flushPromises();expect(api.patch).toHaveBeenCalledWith('/clients/4/guardians/20',expect.objectContaining({contact:expect.objectContaining({phone:'719-555-0123'})}),{skipGlobalLoading:true});expect(api.patch.mock.calls[0][1]).not.toHaveProperty('accessEnabled');expect(w.get('.paper-entry h4').text()).toContain('Other parent and contacts');});
it('defaults a listed other parent to contact only and adds contacts inside the wizard without a nested form',async()=>{context.guardians=[guardian(20)];context.state={completedSteps:['demographics','guardian1'],documentId:9,guardian1Id:20};const baseGet=api.get.getMockImplementation();api.get.mockImplementation(async(path,...args)=>path==='/clients/4/contacts'?{data:{items:[]}}:baseGet(path,...args));await render();await w.findAll('nav button')[2].trigger('click');await flushPromises();expect(w.text()).toContain('Contact only — no portal account');await w.findAll('button').find(button=>button.text()==='Add contact').trigger('click');expect(w.find('form form').exists()).toBe(false);expect(w.findAll('input[type="email"]')).toHaveLength(1);expect(api.post).not.toHaveBeenCalled();});

it('offers an explicit reread of the existing packet and preserves entered data while the new read is pending',async()=>{
 await render();await w.get('input[maxlength="255"]').setValue('Unsaved synthetic name');
 api.post.mockResolvedValueOnce({data:{status:'clean',readingQueued:true,message:'Reading queued'}});
 await w.findAll('button').find(b=>b.text()==='Reread packet details').trigger('click');await flushPromises();
 expect(api.post).toHaveBeenCalledWith('/clients/4/paper-packet-processing/documents/9/check',{reread:true});
 await w.findAll('button').find(b=>b.text()==='Refresh file-check status').trigger('click');await flushPromises();expect(w.text()).toContain('Packet reading is still running');
 context.packetRead.id=12;await w.findAll('button').find(b=>b.text()==='Refresh file-check status').trigger('click');await flushPromises();
 expect(w.get('input[maxlength="255"]').element.value).toBe('Unsaved synthetic name');expect(w.findAll('button').some(b=>b.text()==='Refresh file-check status')).toBe(false);
});

const demographicReading=fields=>({documentId:9,snapshotId:'UNCHANGED-WRITTEN-ANSWERS',sourceLocale:'en',translationStatus:'original',sourceValues:{},dateOfBirthNeedsReview:false,fields,parent1:{},parent2:{},responses:[]});
const demographicInput=label=>w.findAll('.paper-fields label').find(l=>l.text()===label).get('input');
it('prefills the open review from packet proposals instead of an abbreviated chart name and old OCR mistakes',async()=>{
 context.client.full_name='J Lee';context.client.address_street='03/14/2015';context.client.address_city='Male 123 Main Colorado Springs parent or custodian of the';
 context.packetReading=demographicReading({firstName:'Jordan',lastName:'Taylor Lee',dateOfBirth:'2015-03-14',gender:'male',address_street:'123 Main St',address_city:'Colorado Springs',address_state:'CO',address_zip:'80919'});
 await render();
 expect(demographicInput('Client first name').element.value).toBe('Jordan');expect(demographicInput('Client last name').element.value).toBe('Taylor Lee');expect(w.get('.paper-fields select').element.value).toBe('Male');expect(demographicInput('Street address').element.value).toBe('123 Main St');expect(demographicInput('City').element.value).toBe('Colorado Springs');
 expect(context.client.full_name).toBe('J Lee');expect(context.state.completedSteps).toEqual([]);expect(api.put).not.toHaveBeenCalled();expect(w.text()).toContain('Use English packet details');
});
it('applies a completed reread with the same written-response snapshot while preserving staff edits',async()=>{
 context.packetReading=demographicReading({firstName:'Jordan',lastName:'Lee',grade:'4',address_street:'03/14/2015',address_city:'Male 123 Main parent or custodian of the'});
 await render();expect(demographicInput('City').element.value).toBe('');expect(demographicInput('Street address').element.value).toBe('');
 api.post.mockResolvedValueOnce({data:{status:'clean',readingQueued:true,message:'Reading queued'}});
 await w.findAll('button').find(b=>b.text()==='Reread packet details').trigger('click');await flushPromises();
 await demographicInput('Client first name').setValue('Staff corrected name');await demographicInput('Street address').setValue('456 Reviewed St');await demographicInput('Grade').setValue('');
 context.packetRead.id=12;context.packetReading.fields={firstName:'Jordan',lastName:'Taylor Lee',grade:'5',gender:'Male',address_street:'123 Main St',address_city:'Colorado Springs'};
 await w.findAll('button').find(b=>b.text()==='Refresh file-check status').trigger('click');await flushPromises();
 expect(demographicInput('Client first name').element.value).toBe('Staff corrected name');expect(demographicInput('Client last name').element.value).toBe('Taylor Lee');expect(demographicInput('Street address').element.value).toBe('456 Reviewed St');expect(demographicInput('City').element.value).toBe('Colorado Springs');expect(demographicInput('Grade').element.value).toBe('');expect(w.get('.paper-fields select').element.value).toBe('Male');expect(context.state.completedSteps).toEqual([]);
});
it('automatically refreshes a queued first read and fills previously unavailable proposals',async()=>{
 vi.useFakeTimers();vi.spyOn(document,'hidden','get').mockReturnValue(false);await render();
 api.post.mockResolvedValueOnce({data:{status:'clean',readingQueued:true,message:'Reading queued'}});
 await w.findAll('button').find(b=>b.text()==='Reread packet details').trigger('click');await flushPromises();
 context.packetRead.id=12;context.packetReading=demographicReading({firstName:'Jordan',lastName:'Taylor Lee',gender:'Male',address_city:'Colorado Springs'});
 await vi.advanceTimersByTimeAsync(4000);await flushPromises();
 expect(demographicInput('Client first name').element.value).toBe('Jordan');expect(demographicInput('City').element.value).toBe('Colorado Springs');expect(w.findAll('button').some(b=>b.text()==='Refresh file-check status')).toBe(false);
});
it('retains saved staff edits and the proposal baseline through a remount and reread',async()=>{
 vi.useFakeTimers();context.packetReading=demographicReading({firstName:'Jordan',lastName:'Lee',address_city:'Colorado Springs'});await render();
 await demographicInput('Client first name').setValue('Staff entered name');await vi.advanceTimersByTimeAsync(600);await flushPromises();
 expect(context.workingDraft.demographicBaseline.firstName).toBe('Jordan');w.unmount();
 context.packetReading.fields={firstName:'Jordan',lastName:'Taylor Lee',address_city:'Denver'};await render();
 expect(demographicInput('Client first name').element.value).toBe('Staff entered name');expect(demographicInput('Client last name').element.value).toBe('Taylor Lee');expect(demographicInput('City').element.value).toBe('Denver');
});
it('does not automatically replace demographics that staff have already completed',async()=>{
 context.state.completedSteps=['demographics'];context.packetReading=demographicReading({firstName:'Different',lastName:'Proposal',gender:'Male'});await render();
 expect(demographicInput('Client first name').element.value).toBe('Synthetic');expect(demographicInput('Client last name').element.value).toBe('Student');expect(api.put).not.toHaveBeenCalled();
});

it('copies Spanish packet proposals into English fields and posts only a reviewed response snapshot',async()=>{
 context.packetReading={documentId:9,snapshotId:'SOURCE-ES-1',sourceLocale:'es',translationStatus:'translated',sourceValues:{administrativeSex:'Masculino'},dateOfBirthNeedsReview:false,fields:{firstName:'José',lastName:'Prueba',dateOfBirth:'2023-09-23',gender:'Male'},parent1:{firstName:'María',lastName:'Prueba',relationshipTitle:'Mother'},responses:[{key:'medicalInformation',label:'Medical information',sourceText:'No tiene alergias.',sourceLocale:'es',englishText:'No allergies.',status:'translated'}]};
 await render();await w.findAll('button').find(b=>b.text()==='Use English packet details').trigger('click');expect(w.findAll('.paper-fields input')[0].element.value).toBe('José');expect(w.get('.paper-fields select').element.value).toBe('Male');
 await w.get('[aria-label="Medical information in English"]').setValue('No known food allergies.');await w.findAll('.english-entry input[type="checkbox"]')[0].setValue(true);await next();await flushPromises();
 expect(api.put).toHaveBeenCalledWith('/clients/4/paper-packet-processing',expect.objectContaining({step:'demographics',data:expect.objectContaining({firstName:'José',gender:'Male',englishResponses:{snapshotId:'SOURCE-ES-1',reviewed:true,answers:{medicalInformation:'No known food allergies.'}}})}));
});


it('provides standard languages with free entry and defaults source evidence without asking for PDF page input', async () => {
 context.state={completedSteps:steps,documentId:9,guardian1Id:20};
 context.reviewDefaults={locale:'es',signerName:'Synthetic Parent 20',submittedDate:'2026-11-15',roi:{signedDate:'2026-11-03',dateSource:'paper',page:5},disclosure:{signedDate:'2026-11-15',dateSource:'submission',page:6}};
 await render();
 expect(w.vm.humanEvidence.locale).toBe('es');
 expect(w.vm.humanEvidence.roi).toMatchObject({signerName:'Synthetic Parent 20',signedDate:'2026-11-03',page:5});
 expect(w.vm.humanEvidence.disclosure).toMatchObject({signedDate:'2026-11-15',dateSource:'submission'});
 await w.findAll('nav button')[5].trigger('click');
 expect(w.text()).toContain('second parent signature is optional');
 expect(w.find('input[type="number"]').exists()).toBe(false);
 await w.findAll('nav button')[0].trigger('click');
 expect(w.findAll('datalist option').map(option=>option.attributes('value'))).toEqual(['English','Spanish','Unknown']);
});
it('defaults a new second parent to a contact without preparing a portal account', async () => {
 context.state={completedSteps:['demographics','guardian1'],documentId:9,guardian1Id:20};context.guardians=[guardian(20)];
 await render();expect(w.vm.guardianForms[1].preparePortalAccount).toBe(false);
});

it('corrects a schedule upload without completing enrollment or deleting the source',async()=>{
 context.canClassify=true;await render();
 await w.findAll('button').find(button=>button.text()==='This is a supporting document').trigger('click');
 expect(w.get('[aria-label="Confirm supporting document"]').text()).toContain('original file will stay in Documents');
 await w.findAll('button').find(button=>button.text()==='Save as supporting document').trigger('click');await flushPromises();
 expect(api.post).toHaveBeenCalledExactlyOnceWith('/clients/4/paper-packet-processing/documents/9/classification',{classification:'supporting_document'},{skipGlobalLoading:true});
 expect(w.emitted('reclassified')).toHaveLength(1);expect(w.emitted('close')).toHaveLength(1);expect(w.emitted('processed')).toBeUndefined();
});
it('keeps the upload open when correction fails, and preserves the processing history',async()=>{
 context.canClassify=true;await render();api.post.mockRejectedValueOnce({response:{data:{error:{message:'The packet source changed.'}}}});
 await w.findAll('button').find(button=>button.text()==='This is a supporting document').trigger('click');
 await w.findAll('button').find(button=>button.text()==='Save as supporting document').trigger('click');await flushPromises();
 expect(w.text()).toContain('The packet source changed.');expect(w.emitted('close')).toBeUndefined();expect(w.emitted('reclassified')).toBeUndefined();
});
it('does not offer classification changes after a packet has been processed',async()=>{
 context.canClassify=true;context.state.processedAt='2026-12-01T00:00:00Z';await render();
 expect(w.text()).not.toContain('This is a supporting document');
});
