import {beforeEach,it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({execute:vi.fn(),find:vi.fn(),update:vi.fn(),evaluate:vi.fn(),cancel:vi.fn(),notify:vi.fn(),authorize:vi.fn(),portalUrl:vi.fn()}));
vi.mock('../clientPortalContext.service.js',async original=>({...await original(),clientFamilyPortalUrl:m.portalUrl}));
vi.mock('../guardianAppointments.service.js',()=>({requireGuardianCancellation:m.authorize}));
vi.mock('../../config/database.js',()=>({default:{execute:m.execute}}));
vi.mock('../../models/Appointment.model.js',()=>({default:{findById:m.find,update:m.update}}));
vi.mock('../../models/Agency.model.js',()=>({default:{findById:async()=>({id:450,slug:'auricwell-qa-demo',feature_flags:{qaSandbox:{syntheticOnly:true}}})}}));
vi.mock('../appointmentReminder.service.js',()=>({logCommunication:vi.fn()}));
vi.mock('../appointmentServiceSetting.service.js',()=>({resolveAppointmentServiceSetting:async()=>({isSchool:false})}));
vi.mock('../bookingCancellationPolicy.service.js',()=>({evaluateCancel:m.evaluate}));
vi.mock('../appointment.service.js',()=>({cancelAppointment:m.cancel}));
vi.mock('../notificationDispatcher.service.js',()=>({default:{createNotificationAndDispatch:m.notify}}));
import {applyAppointmentReply,escalateUnknownAppointmentReply} from '../appointmentReply.service.js';
beforeEach(()=>{vi.resetAllMocks();m.portalUrl.mockResolvedValue('https://auricwell.com/auricwell-qa-demo/guardian?panel=appointments&clientId=2271&appointmentId=68');m.execute.mockResolvedValue([{insertId:91}]);m.find.mockResolvedValue({id:68,status:'scheduled',agencyId:450,providerUserId:1433,startAt:'2099-11-02 17:00:00'});m.evaluate.mockResolvedValue({allowed:true,recommendedFeeCents:8000});});
it('keeps a late cancellation scheduled until the family acknowledges the exact fee',async()=>{
 const result=await applyAppointmentReply({appointmentId:68,agencyId:450,clientId:2271,rawBody:'N'});
 expect(m.portalUrl).toHaveBeenCalledWith({agencyId:450,clientId:2271,path:'guardian?panel=appointments&clientId=2271&appointmentId=68'});expect(result.status).toBe('pending_review');expect(result.ackMessage).toContain('$80.00');expect(result.ackMessage).toContain('https://auricwell.com/auricwell-qa-demo/guardian?panel=appointments&clientId=2271&appointmentId=68');expect(m.cancel).not.toHaveBeenCalled();expect(m.update).not.toHaveBeenCalled();
 expect(m.execute.mock.calls.some(([sql])=>sql.includes("'$.clientReply','declined'")||sql.includes("SET status='canceled'"))).toBe(false);
});
it('cancels a fee-free reply with a zero-fee race guard',async()=>{
 m.evaluate.mockResolvedValue({allowed:true,recommendedFeeCents:0});
 const result=await applyAppointmentReply({appointmentId:68,agencyId:450,clientId:2271,rawBody:'N'});
 expect(result.status).toBe('applied');expect(m.cancel).toHaveBeenCalledWith(68,expect.objectContaining({expectedFeeCents:0,actorRole:'client'}));
});
it('routes a request for another session to staff without changing the appointment',async()=>{
 const result=await escalateUnknownAppointmentReply({appointmentId:68,agencyId:450,clientId:2271,rawBody:'Can I request an additional session?'});
 expect(result).toMatchObject({needsSupport:true,status:'pending_review',fallThroughToInbox:true});
 expect(m.notify).toHaveBeenCalledOnce();expect(m.cancel).not.toHaveBeenCalled();expect(m.update).not.toHaveBeenCalled();
});

it('records which guardian canceled and acknowledges with the AuricWell login link',async()=>{
 m.evaluate.mockResolvedValue({allowed:true,recommendedFeeCents:0});
 const result=await applyAppointmentReply({appointmentId:68,agencyId:450,clientId:2271,guardianUserId:92,rawBody:'N'});
 expect(m.authorize).toHaveBeenCalledWith(expect.objectContaining({userId:92,clientId:2271}));
 expect(m.cancel).toHaveBeenCalledWith(68,expect.objectContaining({actorRole:'guardian',actorUserId:92,status:'canceled_by_guardian'}));
 expect(result.ackMessage).toContain('https://auricwell.com');
});
it.each(['Y','R'])('does not reopen a canceled appointment for a late %s reply',async rawBody=>{
 m.find.mockResolvedValue({id:68,status:'canceled_by_guardian',agencyId:450});
 const result=await applyAppointmentReply({appointmentId:68,agencyId:450,clientId:2271,guardianUserId:92,rawBody});
 expect(result.status).toBe('already_resolved');expect(m.execute).not.toHaveBeenCalled();expect(m.cancel).not.toHaveBeenCalled();
});
it('does not confirm if cancellation wins the concurrent status update',async()=>{
 m.execute.mockResolvedValue([{insertId:91,affectedRows:0}]);
 const result=await applyAppointmentReply({appointmentId:68,agencyId:450,clientId:2271,guardianUserId:92,rawBody:'Y'});
 expect(result.status).toBe('already_resolved');expect(m.notify).not.toHaveBeenCalled();
});
it('denies a guardian who lost appointment access',async()=>{
 m.authorize.mockRejectedValue(Object.assign(Error('Access revoked'),{status:403}));
 await expect(applyAppointmentReply({appointmentId:68,agencyId:450,clientId:2271,guardianUserId:92,rawBody:'N'})).rejects.toThrow('Access revoked');
 expect(m.execute).not.toHaveBeenCalled();expect(m.cancel).not.toHaveBeenCalled();
});

it.each([true, false])('keeps the visit booked and completes the R review only after provider inbox creation (%s)', async available => {
  m.execute.mockResolvedValue([{insertId:91,affectedRows:1}]);
  if (available) m.notify.mockResolvedValue({id:61});
  else m.notify.mockRejectedValue(new Error('fixture notification unavailable'));
  const reply = await applyAppointmentReply({appointmentId:68,agencyId:450,clientId:2271,rawBody:'R'});
  expect(reply).toMatchObject({clientReply:'reschedule',status:available ? 'applied' : 'pending_review'});
  expect(m.notify).toHaveBeenCalledWith(expect.objectContaining({userId:1433,agencyId:450,relatedEntityId:68}), expect.anything());
  expect(m.execute.mock.calls.some(([sql]) => sql.includes("reviews SET status = 'applied'"))).toBe(available);
  expect(m.cancel).not.toHaveBeenCalled();
  expect(reply.ackMessage).toContain('stays scheduled');
});
