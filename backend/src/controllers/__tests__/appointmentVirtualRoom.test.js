import {beforeEach,it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({authorize:vi.fn(),edit:vi.fn(),read:vi.fn(),scope:vi.fn(),replace:vi.fn(),saved:vi.fn(),prepare:vi.fn(),plan:vi.fn(),client:vi.fn(),context:vi.fn(),join:vi.fn(),queue:vi.fn(),execute:vi.fn()}));
vi.mock('../../services/appointmentStaffTools.service.js',()=>({default:{authorize:m.authorize,authorizeEdit:m.edit}}));
vi.mock('../../config/database.js',()=>({default:{execute:m.execute}}));
vi.mock('../../services/appointmentVirtualRoom.service.js',()=>({appointmentVirtualRooms:{read:m.read,scope:m.scope,replace:m.replace}}));
vi.mock('../../services/staffAppointmentMeet.service.js',()=>({savedStaffAppointmentMeet:m.saved,prepareStaffAppointmentMeet:m.prepare}));
vi.mock('../../services/sessionNotification.service.js',()=>({buildDeliveryPlan:m.plan}));
vi.mock('../../services/guardianAppointments.service.js',()=>({authorizedAppointmentClient:m.client}));
vi.mock('../../services/clientServiceEnrollment.service.js',()=>({guardianContextAllowsAppointment:m.context}));
vi.mock('../../services/appointmentJoinEmail.service.js',()=>({appointmentJoinEmail:m.join}));
vi.mock('../../services/manualSessionReminder.service.js',()=>({default:{queue:m.queue}}));
import {getVirtualRoom,prepareVirtualRoom,replaceVirtualRoom,virtualLinkRecipients,sendVirtualLink} from '../appointmentVirtualRoom.controller.js';
const a={id:1,agencyId:2,providerUserId:7};
function request(userId=8,body={},query={}){return {user:{id:userId,role:userId===7?'provider':'support'},params:{id:'1'},body,query};}
function response(){return {json:vi.fn(),status:vi.fn().mockReturnThis()};}
beforeEach(()=>{
 vi.resetAllMocks();m.authorize.mockResolvedValue(a);m.edit.mockResolvedValue(a);m.scope.mockResolvedValue({recurring:true});m.read.mockResolvedValue({url:'https://meet.google.com/abc-defg-hij',type:'google_meet',revision:1});m.plan.mockResolvedValue({appointment:a,clientId:11,deliveries:[{channel:'email',recipientGuardianUserId:5,recipientClientId:11},{channel:'sms',recipientGuardianUserId:5,recipientClientId:11}]});m.client.mockResolvedValue({permissions_json:{},portal_access:{limited:false}});m.context.mockReturnValue(true);m.execute.mockResolvedValue([[{first_name:'Synthetic',last_name:'Guardian'}]]);m.join.mockResolvedValue({url:'https://meet.google.com/abc-defg-hij'});m.queue.mockResolvedValue({queued:1});
});
it('lets staff prepare on behalf of the provider without returning the private room URL',async()=>{
 const res=response(),next=vi.fn();await prepareVirtualRoom(request(),res,next);expect(next).not.toHaveBeenCalled();expect(m.prepare).toHaveBeenCalledWith(a,null,{allowGuests:true});expect(res.json.mock.calls[0][0]).toMatchObject({ready:true,canReveal:false,revision:1});expect(JSON.stringify(res.json.mock.calls)).not.toContain('https://');
});
it('requires the actual assigned provider before revealing or replacing a room',async()=>{
 for(const method of [getVirtualRoom,replaceVirtualRoom]){const res=response(),next=vi.fn();await method(request(8,{revision:1,confirmFuture:true,url:'https://doxy.me/provider'},{reveal:'1'}),res,next);expect(next).toHaveBeenCalledWith(expect.objectContaining({status:403}));expect(res.json).not.toHaveBeenCalled();}expect(m.replace).not.toHaveBeenCalled();
});
it('reveals to the authorized provider and checks agency access first',async()=>{
 const res=response(),next=vi.fn();await getVirtualRoom(request(7,{}, {reveal:'1'}),res,next);expect(res.json).toHaveBeenCalledWith(expect.objectContaining({url:'https://meet.google.com/abc-defg-hij'}));
 m.authorize.mockRejectedValue(Object.assign(Error('Denied'),{status:403}));m.read.mockClear();await getVirtualRoom(request(7),response(),next);expect(m.read).not.toHaveBeenCalled();
});
it('requires explicit future confirmation and the expected room revision',async()=>{
 const next=vi.fn();await replaceVirtualRoom(request(7,{revision:1,url:'https://doxy.me/provider'}),response(),next);expect(next).toHaveBeenCalledWith(expect.objectContaining({status:400}));
 await replaceVirtualRoom(request(7,{revision:1,confirmFuture:true,url:'https://doxy.me/provider'}),response(),vi.fn());expect(m.replace).toHaveBeenCalledWith(a,'https://doxy.me/provider',7,1);
});
it.each([{billingOnly:true},{noView:true},{canViewAppointments:false},{coGuardianInviteRestricted:true}])('excludes an account without care access %j',async permissions=>{
 m.client.mockResolvedValue({permissions_json:permissions});const res=response();await virtualLinkRecipients(request(),res,vi.fn());expect(res.json).toHaveBeenCalledWith({recipients:[]});
});
it('never invents SMS consent, include affiliation contacts or exposes a room in the recipient list',async()=>{
 m.plan.mockResolvedValue({appointment:a,clientId:11,deliveries:[{channel:'email',recipientGuardianUserId:5,recipientClientId:11},{channel:'sms',recipientAffiliationId:4,recipientClientId:11}]});const res=response();await virtualLinkRecipients(request(),res,vi.fn());expect(res.json).toHaveBeenCalledWith({recipients:[{userId:5,clientId:11,channel:'email',name:'Synthetic Guardian'}]});expect(m.join).not.toHaveBeenCalled();expect(m.prepare).not.toHaveBeenCalled();
});
it('queues just the chosen current permitted recipient and records the authenticated staff actor',async()=>{
 const res=response(),next=vi.fn();await sendVirtualLink(request(8,{userId:5,clientId:11,channel:'sms'}),res,next);expect(next).not.toHaveBeenCalled();expect(m.queue).toHaveBeenCalledWith(a,expect.any(Function),8,{channels:['sms'],virtualLink:{userId:5,clientId:11,channel:'sms',name:'Synthetic Guardian'}});expect(res.status).toHaveBeenCalledWith(202);expect(JSON.stringify(res.json.mock.calls)).not.toContain('https://');
});
it('does not enqueue after consent is removed or an authorized room cannot be resolved',async()=>{
 const next=vi.fn();m.plan.mockResolvedValue({appointment:a,deliveries:[]});await sendVirtualLink(request(8,{userId:5,clientId:11,channel:'sms'}),response(),next);expect(next).toHaveBeenCalledWith(expect.objectContaining({status:409}));expect(m.queue).not.toHaveBeenCalled();
});
it('fails closed when current guardian permission cannot resolve a room',async()=>{
 m.join.mockResolvedValue(null);const next=vi.fn();await sendVirtualLink(request(8,{userId:5,clientId:11,channel:'email'}),response(),next);expect(next).toHaveBeenCalledWith(expect.objectContaining({status:409}));expect(m.queue).not.toHaveBeenCalled();
});
it('does not turn billing-only schedule visibility into care-recipient or meeting-send access',async()=>{
 const req={...request(),user:{id:8,role:'billing'}};
 for(const action of [prepareVirtualRoom,virtualLinkRecipients,sendVirtualLink]){const next=vi.fn();await action(req,response(),next);expect(next).toHaveBeenCalledWith(expect.objectContaining({status:403}));}
 expect(m.prepare).not.toHaveBeenCalled();expect(m.client).not.toHaveBeenCalled();expect(m.queue).not.toHaveBeenCalled();
});
