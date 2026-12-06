import {beforeEach,expect,it,vi} from 'vitest';
vi.mock('../../config/database.js',()=>({default:{},onTableWrite:vi.fn()}));
import {createSchoolSessionProviderNotices} from '../schoolSessionProviderNotice.service.js';
let db,send,queue,rows,current,claim;
const appointment={id:20,agencyId:2,providerUserId:12};
beforeEach(()=>{
 current={id:20,agency_id:2,provider_user_id:12,work_email:'provider@example.test',full_name:'Synthetic Child',actor_name:'Synthetic Guardian',start_at:'2026-12-07 19:00:00',end_at:'2026-12-07 19:30:00',status:'canceled_by_guardian',source_timezone:'America/Denver'};
 rows=[{id:1,agency_id:2,appointment_id:20,client_id:7,provider_id:12,event_key:'canceled',payload:JSON.stringify({actorUserId:9,reason:'Sick today'})}];claim=1;
 db={execute:vi.fn(async sql=>sql.startsWith('SELECT * FROM school_session_provider_notices')?[rows]:sql.includes('SELECT a.*')?[[current]]:[{affectedRows:claim}])};
 send=vi.fn(async()=>({id:'sent',communicationId:51}));queue=createSchoolSessionProviderNotices({db,send,scheduleUrl:async()=>'/my-schedule?scheduleAction=appointment&scheduleAppointmentId=20',encrypt:v=>v,decrypt:v=>v,setting:async()=>({isSchool:true,locationLabel:'Synthetic School'}),attendance:async()=>({count:1,message:'1 of 3 school attendance events.'})});
});
it('persists the cancellation notice for independent delivery after the appointment is canceled',async()=>{
 await queue.queue({appointment,clientId:7,eventKey:'canceled',actorUserId:9,reason:'Sick today'});
 expect(db.execute).toHaveBeenCalledWith(expect.stringContaining('INSERT IGNORE'),[20,2,7,12,'canceled',JSON.stringify({reason:'Sick today',actorUserId:9})]);
});
it('notifies the provider with child, school, local time, actor and reason without guardian capabilities',async()=>{
 expect(await queue.processDue()).toMatchObject({sent:1});
 const message=send.mock.calls[0][0];expect(message).toMatchObject({to:'provider@example.test',userId:12,subject:'School session canceled'});
 for(const text of ['Synthetic Child','Synthetic School','Synthetic Guardian','Sick today','12:00 PM'])expect(message.text).toContain(text);
 expect(message.html).not.toMatch(/appointment-response|portal-setup|action=cancel|opt.out/);expect(message.cc).toBeUndefined();expect(message.text).toContain('scheduleAppointmentId=20');expect(message.html).toContain('Open this session in My Schedule');
});
it('holds an uncertain provider transport result without an automatic resend',async()=>{
 send.mockRejectedValue(Error('connection interrupted'));expect(await queue.processDue()).toMatchObject({review:1});
 expect(db.execute).toHaveBeenCalledWith(expect.stringContaining("status='review' WHERE id=?"),[1]);
});
it('does not deliver a notice after assignment or active membership no longer matches',async()=>{
 current=null;expect(await queue.processDue()).toMatchObject({skipped:1});expect(send).not.toHaveBeenCalled();
});
it('does not send a notice when another worker already claimed it',async()=>{
 claim=0;await queue.processDue();expect(send).not.toHaveBeenCalled();
});
