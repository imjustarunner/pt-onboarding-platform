import {expect,it,vi} from 'vitest';
vi.mock('../../config/database.js',()=>({default:{},onTableWrite:vi.fn()}));
import {setStaffReminderEmailPreference} from '../staffReminderEmailPreference.service.js';
function fixture(){return {access:vi.fn(async()=>({id:5,agency_id:2})),links:vi.fn(async()=>[{guardian_user_id:9,access_enabled:1,email:'guardian@example.test'}]),authorize:vi.fn(async()=>{}),save:vi.fn(async()=>{})};}
const input={user:{id:7,role:'admin'},clientId:5,agencyId:2,recipientId:9,expectedEmail:'guardian@example.test',enabled:true,requested:true};
it('records the real staff actor and requires a current authorized recipient at the expected address',async()=>{
 const deps=fixture();expect(await setStaffReminderEmailPreference(input,deps)).toMatchObject({ok:true,enabled:true});
 expect(deps.save).toHaveBeenCalledWith({agencyId:2,guardianUserId:9,email:'guardian@example.test',enabled:true,actorUserId:7});
});
it('rejects stale contacts, missing recipient requests and unauthorized access without saving or sending',async()=>{
 for(const variation of [{requested:false},{expectedEmail:'old@example.test'},{recipientId:99}]){const deps=fixture();await expect(setStaffReminderEmailPreference({...input,...variation},deps)).rejects.toHaveProperty('status');expect(deps.save).not.toHaveBeenCalled();}
 const deps=fixture();deps.authorize.mockRejectedValue(Object.assign(new Error('Revoked'),{status:403}));await expect(setStaffReminderEmailPreference(input,deps)).rejects.toHaveProperty('status',403);expect(deps.save).not.toHaveBeenCalled();
});
