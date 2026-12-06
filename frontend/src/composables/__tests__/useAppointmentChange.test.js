import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../../services/api.js', () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));
import api from '../../services/api.js';
import { useAppointmentChange } from '../useAppointmentChange.js';
beforeEach(() => { vi.clearAllMocks(); api.get.mockResolvedValue({ data: { workflow: null } }); });
describe('appointment change workflow', () => {
  it('saves a one-time office request as pending without adding an unsecured client offer', async () => {
    const change = useAppointmentChange(); await change.openWizard({ appointmentId: 4 });
    Object.assign(change.customOffer, {localStart:'2030-01-03T10:15',modality:'BOTH',roomId:8,rooms:[{id:8,buildingId:3,label:'Office #8',needsRequest:true,windowLabel:'One time, 10–12'}],requiresOfficeRequest:true});
    api.post.mockResolvedValue({data:{id:90}});api.put.mockResolvedValue({data:{ok:true}});
    await change.requestOfferOffice();
    expect(api.post).toHaveBeenCalledWith('/appointments/4/change/replacement-options/office-request',{localStart:'2030-01-03T10:15',modality:'BOTH',roomId:8,confirmOneTime:true},expect.anything());
    expect(change.facts.offeredSlots).toEqual([]);expect(change.facts.pendingOfficeRequests[0]).toMatchObject({requestId:90,roomId:8});expect(change.open.value).toBe(true);
    expect(api.put).toHaveBeenCalledWith('/appointments/4/change/draft',expect.objectContaining({pendingOfficeRequests:[expect.objectContaining({requestId:90})]}),expect.anything());
  });
  it('adds a nonpublished time only after the server confirms its room is secured', async () => {
    const change=useAppointmentChange();await change.openWizard({appointmentId:4});change.customOffer.localStart='2030-01-03T10:15';change.customOffer.modality='IN_PERSON';
    api.post.mockResolvedValue({data:{slot:null,rooms:[{id:8,needsRequest:true}],requiresOfficeRequest:true}});await change.addCustomOffer();expect(change.facts.offeredSlots).toEqual([]);
    api.post.mockResolvedValue({data:{slot:{key:'secured',roomId:8},rooms:[{id:8,needsRequest:false}]}});await change.addCustomOffer();await change.addCustomOffer();expect(change.facts.offeredSlots).toEqual([{key:'secured',roomId:8}]);
  });
  it('lets a provider reuse an already-offered time without duplicating it', async () => {
    const change=useAppointmentChange();await change.openWizard({appointmentId:4});const slot={key:'shared',alreadyOffered:true,invitedCount:2};change.toggleOfferSlot(slot);expect(change.facts.offeredSlots).toHaveLength(1);change.toggleOfferSlot({...slot});expect(change.facts.offeredSlots).toHaveLength(0);
  });
  it('requires a separate client-facing reason and includes reviewed follow-up instructions', async () => {
    const change = useAppointmentChange(); await change.openWizard({ appointmentId: 4 });
    Object.assign(change.facts, { eventType: 'canceled', initiator: 'provider', reasons: ['illness'], reasonOther: 'Internal detail' });
    expect(change.canContinueFromStep(2)).toBe(false);
    change.facts.clientFacingReason = 'Your provider is unavailable.'; change.facts.followUpMessage = 'Please contact support this week.';
    expect(change.canContinueFromStep(2)).toBe(true);
    api.put.mockResolvedValue({ data: { ok: true } }); await change.saveDraft();
    expect(api.put).toHaveBeenCalledWith('/appointments/4/change/draft', expect.objectContaining({ clientFacingReason: 'Your provider is unavailable.', followUpAction: 'client_contact_support', followUpMessage: 'Please contact support this week.' }), expect.anything());
  });
  it('saves facts on the server and restores a draft when reopened', async () => {
    const change = useAppointmentChange(); await change.openWizard({ appointmentId: 4, context: { clientId: 8 } });
    change.facts.eventType = 'canceled'; change.facts.initiator = 'client'; change.facts.reasons = ['illness'];
    api.put.mockResolvedValue({ data: { ok: true } });
    expect(await change.saveDraft()).toBe(true);
    expect(api.put).toHaveBeenCalledWith('/appointments/4/change/draft', expect.objectContaining({ clientId: 8, eventType: 'canceled' }), expect.anything());
    const facts = api.put.mock.calls[0][1]; change.closeWizard();
    api.get.mockResolvedValue({ data: { workflow: { status: 'draft', facts } } });
    await change.openWizard({ appointmentId: 4 });
    expect(change.facts.reasons).toEqual(['illness']); expect(change.context.clientId).toBe(8);
  });
  it('keeps the form open when saving fails', async () => {
    const change = useAppointmentChange(); await change.openWizard({ appointmentId: 4 });
    api.put.mockRejectedValue(new Error('offline'));
    expect(await change.saveDraft()).toBe(false); expect(change.open.value).toBe(true); expect(change.error.value).toBeTruthy();
  });
  it('does not advance through a failed consequence preview', async () => {
    const change = useAppointmentChange(); await change.openWizard({ appointmentId: 4 });
    change.facts.eventType = 'canceled'; change.facts.initiator = 'client'; api.post.mockRejectedValue(new Error('offline'));
    await change.goNext(); expect(change.step.value).toBe(1);
  });
  it('requires signature confirmation and sends the no-show reason-known selection', async () => {
    const change = useAppointmentChange(); await change.openWizard({ appointmentId: 4 });
    change.facts.eventType = 'no_show'; change.facts.reasonKnown = false;
    await change.complete(); expect(api.post).not.toHaveBeenCalled();
    change.signatureConfirmed.value = true; api.post.mockResolvedValue({ data: { ok: true } });
    await change.complete();
    expect(api.post).toHaveBeenCalledWith('/appointments/4/change/complete', expect.objectContaining({ reasonKnown: false, signatureConfirmed: true }), expect.anything());
  });
  it('offers existing replacement sessions for a cancellation by date and title for the same client', async () => {
    const change = useAppointmentChange(); await change.openWizard({ appointmentId: 4, context: { clientId: 8 } });
    change.facts.eventType = 'canceled'; change.facts.initiator = 'client';
    api.post.mockResolvedValue({ data: { preview: { appointment: { agencyId: 2 } } } });
    api.get.mockResolvedValue({ data: { appointments: [
      { id: 4, status: 'confirmed' },
      { id: 5, status: 'confirmed', title: 'Tutoring', startAt: '2026-09-15 17:00:00' },
      { id: 6, status: 'no_show' }
    ] } });
    await change.goNext();
    expect(change.replacements.value).toEqual([{ id: 5, label: expect.stringContaining('Tutoring') }]);
    expect(api.get).toHaveBeenCalledWith('/appointments', expect.objectContaining({ params: expect.objectContaining({ clientId: 8, agencyId: 2 }) }));
  });
  it('reopens a completed change as its signed nonbillable session note', async () => {
    api.get.mockResolvedValue({ data: { workflow: { status: 'completed', facts: { eventType: 'canceled' }, narrative: 'Signed cancellation note.' } } });
    const change = useAppointmentChange(); await change.openWizard({ appointmentId: 4 });
    expect(change.step.value).toBe(4); expect(change.localNarrative.value).toBe('Signed cancellation note.');
  });
});

describe('school support hour selection', () => {
  async function setup() {
    const change = useAppointmentChange(); await change.openWizard({appointmentId:4});
    change.facts.eventType = 'canceled'; change.facts.initiator = 'client';
    api.get.mockResolvedValue({data:{eligible:true,balanceHours:2,pendingHours:1,availableHours:1,canRequest:true}});
    await change.refreshSchoolSupport(); return change;
  }
  it('keeps provider balances outside the clinical preview and stores only the selected benefit flag', async () => {
    const change = await setup(); change.facts.useSchoolSupportHour = true;
    api.put.mockResolvedValue({data:{ok:true}}); await change.saveDraft();
    expect(change.schoolSupport.value.availableHours).toBe(1); expect(change.preview.value).toBeNull();
    const payload = api.put.mock.calls[0][1]; expect(payload.useSchoolSupportHour).toBe(true); expect(payload).not.toHaveProperty('balanceHours');
  });
  it('initiates a fractional request using the actual cancellation and persists its selected amount', async () => {
    const change = await setup();
    api.get.mockResolvedValue({data:{eligible:true,balanceHours:.5,pendingHours:0,availableHours:.5,maximumHours:.5,canRequest:true}});
    await change.refreshSchoolSupport();expect(change.facts.schoolSupportHours).toBe(.5);
    change.facts.useSchoolSupportHour=true;change.facts.schoolSupportHours=.25;
    api.put.mockResolvedValue({data:{ok:true}});await change.saveDraft();
    expect(api.put.mock.calls[0][1]).toMatchObject({eventType:'canceled',useSchoolSupportHour:true,schoolSupportHours:.25});
    change.step.value=3;expect(change.canContinueFromStep(3)).toBe(true);
    change.facts.schoolSupportHours=.75;expect(change.canContinueFromStep(3)).toBe(false);
  });
  it('requires review again if another request used the last available hour', async () => {
    const change = await setup(); change.facts.useSchoolSupportHour = true; change.step.value = 3;
    api.post.mockResolvedValue({data:{preview:{}}});
    api.get.mockResolvedValue({data:{eligible:true,availableHours:0,canRequest:false}});
    await change.goNext(); expect(change.step.value).toBe(3); expect(change.facts.useSchoolSupportHour).toBe(true);
    expect(change.canContinueFromStep(3)).toBe(false);
    change.facts.useSchoolSupportHour = false; expect(change.canContinueFromStep(3)).toBe(true);
  });
  it('allows cancellation without the benefit when the balance service is unavailable', async () => {
    const change = await setup(); api.get.mockRejectedValue(new Error('offline')); await change.refreshSchoolSupport();
    expect(change.schoolSupportError.value).toBeTruthy(); expect(change.canContinueFromStep(3)).toBe(true);
    change.facts.useSchoolSupportHour = true; expect(change.canContinueFromStep(3)).toBe(false);
  });
  it('clears the selection when changing to a reschedule and ignores a stale balance response after closing', async () => {
    const change = await setup(); change.facts.useSchoolSupportHour = true; change.facts.eventType = 'rescheduled';
    await change.refreshSchoolSupport(); expect(change.facts.useSchoolSupportHour).toBe(false);
    change.facts.eventType = 'canceled'; change.facts.initiator = 'client'; let resolve;
    api.get.mockImplementationOnce(() => new Promise(r => {resolve=r;}));
    const pending=change.refreshSchoolSupport(); change.closeWizard(); resolve({data:{eligible:true,availableHours:9}}); await pending;
    expect(change.schoolSupport.value).toBeNull();
  });
});


it('preserves a suppressed no-show notice and historical cancellation suppression without rescheduling',async()=>{
 const change=useAppointmentChange();await change.openWizard({appointmentId:4});change.facts.eventType='no_show';change.replacementOptions.value={retrospective:true};change.facts.reasonKnown=false;change.facts.outreach=['called'];
 expect(change.retrospective.value).toBe(false);change.facts.notificationMode='none';expect(change.canContinueFromStep(2)).toBe(true);
 api.put.mockResolvedValue({data:{ok:true}});await change.saveDraft();expect(api.put).toHaveBeenCalledWith('/appointments/4/change/draft',expect.objectContaining({notificationMode:'none',followUpAction:'none',offeredSlots:[]}),expect.anything());
 change.facts.eventType='canceled';change.facts.initiator='client';expect(change.retrospective.value).toBe(true);
});

it('submits reviewed forward cancellations with the office choice and tracks work after returning to the calendar',async()=>{
 vi.useFakeTimers();
 try{
  const operation={id:'11111111-1111-4111-8111-111111111111',status:'queued',count:3,completed:0,officeReservationDisposition:'keep'};
  api.get.mockImplementation(async url=>({data:url.endsWith('/cancellation-options')?{seriesAvailable:true,officeReservationAvailable:true,singleClient:true}:url.includes('/change/cancellations/')?{...operation,status:'completed',completed:3,appointmentStatus:'canceled_by_provider'}:{workflow:null}}));
  const change=useAppointmentChange();await change.openWizard({appointmentId:4,context:{clientId:8}});
  Object.assign(change.facts,{eventType:'canceled',cancellationScope:'future',initiator:'provider',reasons:['illness'],clientFacingReason:'The provider is unavailable.'});
  api.post.mockResolvedValueOnce({data:{preview:{narrative:'Reviewed notes.',seriesChange:{count:3,reviewToken:'reviewed-selection'}}}});
  await change.refreshPreview();change.signatureConfirmed.value=true;api.post.mockResolvedValueOnce({data:{queued:true,seriesOperation:operation}});
  await change.complete();expect(api.post).toHaveBeenLastCalledWith('/appointments/4/change/complete',expect.objectContaining({cancellationScope:'future',officeReservationDisposition:'keep',cancellationReviewToken:'reviewed-selection',signatureConfirmed:true}),expect.anything());
  change.closeWizard();expect(change.seriesJobs.value).toHaveLength(1);await vi.advanceTimersByTimeAsync(2500);expect(change.seriesJobs.value[0].status).toBe('completed');await vi.advanceTimersByTimeAsync(10_000);expect(change.seriesJobs.value).toEqual([]);
 }finally{vi.useRealTimers();}
});
it('keeps cancellation disabled if office and recurrence options cannot be checked, then recovers on retry',async()=>{
 api.get.mockImplementation(async url=>{if(url.endsWith('/cancellation-options'))throw new Error('offline');return{data:{workflow:null}};});
 const change=useAppointmentChange();await change.openWizard({appointmentId:4});change.facts.eventType='canceled';change.facts.initiator='client';expect(change.canContinueFromStep(1)).toBe(false);
 api.get.mockResolvedValue({data:{seriesAvailable:true,officeReservationAvailable:true}});await change.loadCancellationOptions();expect(change.canContinueFromStep(1)).toBe(true);expect(change.facts.officeReservationDisposition).toBe('keep');
});
it('reuses an unchanged series preview while advancing review steps, with the server token retained for signing',async()=>{
 api.get.mockImplementation(async url=>({data:url.endsWith('/cancellation-options')?{seriesAvailable:true,officeReservationAvailable:true}:{workflow:null}}));
 const change=useAppointmentChange();await change.openWizard({appointmentId:4,context:{clientId:8}});Object.assign(change.facts,{eventType:'canceled',cancellationScope:'future',initiator:'provider',reasons:['illness'],clientFacingReason:'Unavailable.'});
 api.post.mockReset().mockResolvedValue({data:{preview:{seriesChange:{reviewToken:'current'}}}});await change.refreshPreview();await change.refreshPreview();expect(api.post).toHaveBeenCalledTimes(1);
 change.facts.officeReservationDisposition='release';await change.refreshPreview();expect(api.post).toHaveBeenCalledTimes(2);
});

it('lists nearest replacement sessions first across timezones and uses upcoming order before the server limit',async()=>{
 const change=useAppointmentChange();await change.openWizard({appointmentId:4,context:{clientId:8}});change.facts.eventType='canceled';change.facts.initiator='client';
 api.post.mockResolvedValue({data:{preview:{appointment:{agencyId:2}}}});
 api.get.mockResolvedValue({data:{appointments:[
  {id:15,status:'confirmed',startAt:'2027-11-09 23:00:00'},
  {id:6,status:'scheduled',startAt:'2026-11-25T17:00:00-07:00'},
  {id:5,status:'confirmed',startAt:'2026-11-25 23:00:00'},
  {id:4,status:'confirmed',startAt:'2026-11-25 17:00:00'},
  {id:7,status:'canceled_by_provider',startAt:'2026-11-25 17:00:00'},
  {id:8,status:'scheduled',startAt:'invalid'}
 ]}});await change.goNext();
 expect(change.replacements.value.map(a=>a.id)).toEqual([5,6,15]);
 expect(api.get).toHaveBeenCalledWith('/appointments',expect.objectContaining({params:expect.objectContaining({order:'upcoming',agencyId:2,clientId:8})}));
});

it.each(['client','parent_guardian','facility_school'])('visits school benefit review before consequences for %s',async initiator=>{
 const change=useAppointmentChange();await change.openWizard({appointmentId:4});
 Object.assign(change.facts,{eventType:'canceled',initiator,reasons:['illness'],clientFacingReason:'The school session is canceled.'});
 change.cancellationOptions.value={singleClient:true};change.step.value=2;
 api.post.mockResolvedValue({data:{preview:{appointment:{agencyId:2}}}});
 api.get.mockResolvedValue({data:{eligible:true,balanceHours:2,pendingHours:0,availableHours:2,maximumHours:1,canRequest:true}});
 await change.goNext();expect(change.step.value).toBe(5);expect(change.hasSchoolSupportStep.value).toBe(true);
 change.facts.useSchoolSupportHour=true;change.facts.schoolSupportHours=.5;
 await change.goNext();expect(change.step.value).toBe(3);
 change.goBack();expect(change.step.value).toBe(5);change.goBack();expect(change.step.value).toBe(2);
 expect(api.get).toHaveBeenCalledWith('/appointments/4/change/school-support',expect.objectContaining({params:expect.objectContaining({initiator})}));
});
it('clears a school benefit when the cause changes to the provider and never inserts its step',async()=>{
 const change=useAppointmentChange();await change.openWizard({appointmentId:4});
 Object.assign(change.facts,{eventType:'canceled',initiator:'provider',useSchoolSupportHour:true});
 await change.refreshSchoolSupport();expect(change.facts.useSchoolSupportHour).toBe(false);expect(change.stepOrder.value).toEqual([1,2,3,4]);
});

it.each(['occurrence','future'])('allows a no-email/text cancellation with no client message for %s scope while retaining internal reasons',async scope=>{
 const change=useAppointmentChange();await change.openWizard({appointmentId:4});
 Object.assign(change.facts,{eventType:'canceled',cancellationScope:scope,initiator:'agency',reasons:['scheduling_error'],notificationMode:'none',clientFacingReason:'',suppressionReason:'',followUpAction:'none'});
 expect(change.canContinueFromStep(2)).toBe(true);
 api.put.mockResolvedValue({data:{ok:true}});await change.saveDraft();
 expect(api.put.mock.calls.at(-1)[1]).toMatchObject({notificationMode:'none',clientFacingReason:null,reasons:['scheduling_error']});
 change.facts.notificationMode='send';expect(change.canContinueFromStep(2)).toBe(false);
 change.facts.clientFacingReason='This appointment was scheduled in error.';expect(change.canContinueFromStep(2)).toBe(true);
});
it('continues to require the internal cancellation details when email and text are off',async()=>{
 const change=useAppointmentChange();await change.openWizard({appointmentId:4});Object.assign(change.facts,{eventType:'canceled',notificationMode:'none',clientFacingReason:'',followUpAction:'none'});
 change.facts.initiator='';change.facts.reasons=[];expect(change.canContinueFromStep(2)).toBe(false);
 change.facts.initiator='agency';change.facts.reasons=['other'];change.facts.reasonOther='';expect(change.canContinueFromStep(2)).toBe(false);
 change.facts.reasonOther='Entered in error';expect(change.canContinueFromStep(2)).toBe(true);
});
