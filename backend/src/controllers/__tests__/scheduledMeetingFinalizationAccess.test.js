import {beforeEach,it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({list:vi.fn(),context:vi.fn(),finalize:vi.fn()}));
vi.mock('../../services/scheduledMeetingFinalization.service.js',()=>({listInPersonFinalizations:m.list,scheduledFinalizationContext:m.context,finalizeScheduledMeeting:m.finalize}));
import {listPendingInPersonMeetings,getInPersonFinalization,previewInPersonFinalization,saveInPersonFinalization} from '../scheduledMeetingFinalization.controller.js';
const response=()=>({set:vi.fn(),status:vi.fn().mockReturnThis(),json:vi.fn()});
beforeEach(()=>{vi.clearAllMocks();m.list.mockResolvedValue([]);m.context.mockResolvedValue({public:{eventId:7}});m.finalize.mockResolvedValue({eventId:7});});
it.each([listPendingInPersonMeetings,getInPersonFinalization,previewInPersonFinalization,saveInPersonFinalization])('requires normal sign-in rather than a meeting invitation token',async handler=>{
 const res=response();await handler({teamMeetingInvitationAccess:{eventId:7},user:{id:101},params:{eventId:'7'},body:{}},res,vi.fn());expect(res.status).toHaveBeenCalledWith(403);expect(m.list).not.toHaveBeenCalled();expect(m.context).not.toHaveBeenCalled();expect(m.finalize).not.toHaveBeenCalled();
});
it('does not let a delegated application session attest for the host',async()=>{
 const res=response();await saveInPersonFinalization({user:{id:101},actorUser:{id:202},params:{eventId:'7'},body:{}},res,vi.fn());expect(res.status).toHaveBeenCalledWith(403);expect(m.finalize).not.toHaveBeenCalled();
});
it('uses the signed-in actor, independent of actor fields in the request body',async()=>{
 const req={user:{id:101},params:{eventId:'7'},body:{actorId:202}},res=response();await saveInPersonFinalization(req,res,vi.fn());expect(m.finalize).toHaveBeenCalledWith(7,101,req.body);expect(res.set).toHaveBeenCalledWith('Cache-Control','no-store');
});
