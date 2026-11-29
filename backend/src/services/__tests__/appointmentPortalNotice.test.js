import {expect,it,vi} from 'vitest';
vi.mock('../../config/database.js',()=>({default:{},onTableWrite:()=>()=>{}}));
import {publishAppointmentPortalNotice} from '../appointmentPortalNotice.service.js';
it('saves portal notices for every authorized account before first login, without sending external messages',async()=>{
 const create=vi.fn(),db={execute:vi.fn(async()=>[[]])};
 expect(await publishAppointmentPortalNotice({batchId:10,appointmentId:20,agencyId:2,clientId:8,recipients:[{userId:4,lastLogin:null},{userId:5,email:'',phone:''}],message:{subject:'Schedule saved',text:'Open your portal for your schedule.'}},{db,create})).toEqual({created:2});
 expect(create.mock.calls.map(([arg])=>arg.userId)).toEqual([4,5]);expect(create.mock.calls[0][0]).toMatchObject({relatedEntityType:'appointment',relatedEntityId:20,audienceJson:{clientId:8,scheduleNoticeBatchId:10},actorSource:'system'});
});
it('does not duplicate an already recorded batch or grant a notice to an unknown account',async()=>{const create=vi.fn(),db={execute:vi.fn(async()=>[[{id:1}]])};expect(await publishAppointmentPortalNotice({batchId:10,appointmentId:20,agencyId:2,clientId:8,recipients:[{userId:4},{userId:null}],message:{subject:'Saved',text:'Saved'}},{db,create})).toEqual({created:0});expect(create).not.toHaveBeenCalled();});
