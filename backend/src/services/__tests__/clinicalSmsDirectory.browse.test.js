import { beforeEach, expect, it, vi } from 'vitest';
const mocks=vi.hoisted(()=>({
 execute:vi.fn(),user:vi.fn(),agencies:vi.fn(),settings:vi.fn(),line:vi.fn(),client:vi.fn(),guardians:vi.fn(),access:vi.fn(),family:vi.fn(),preview:vi.fn()
}));
vi.mock('../../config/database.js',()=>({default:{execute:mocks.execute}}));
vi.mock('../../models/User.model.js',()=>({default:{findById:mocks.user,getAgencies:mocks.agencies}}));
vi.mock('../../models/UserCallSettings.model.js',()=>({default:{getByUserId:mocks.settings}}));
vi.mock('../../models/Client.model.js',()=>({default:{findById:mocks.client}}));
vi.mock('../../models/ClientGuardian.model.js',()=>({default:{listForClient:mocks.guardians}}));
vi.mock('../clinicalSmsLine.service.js',()=>({availableClinicalSmsLine:mocks.line}));
vi.mock('../clinicalSmsAccess.service.js',async importOriginal=>({
 ...(await importOriginal()),assertClinicalSmsRecipient:mocks.access
}));
vi.mock('../providerSmsRelayIdentity.service.js',()=>({resolveRelayFamily:mocks.family}));
vi.mock('../clinicalSmsSend.service.js',()=>({sendClinicalSms:mocks.preview}));
import { browseConfirmedSmsRecipients, findConfirmedSmsRecipients } from '../clinicalSmsDirectory.service.js';
const input={userId:7,agencyId:2,numberId:9};
beforeEach(()=>{
 vi.clearAllMocks();
 mocks.user.mockResolvedValue({id:7,role:'provider',is_active:1,is_archived:0,status:'ACTIVE_EMPLOYEE'});
 mocks.agencies.mockResolvedValue([{id:2}]);
 mocks.settings.mockResolvedValue({sms_outbound_enabled:true});
 mocks.line.mockResolvedValue({agencyId:2,numberId:9});
 mocks.execute.mockResolvedValue([[{id:1,full_name:'Example Child'}]]);
 mocks.client.mockImplementation(async id=>({id,agency_id:2,contact_phone:'+13035550100'}));
 mocks.guardians.mockResolvedValue([{guardian_user_id:20,first_name:'Morgan',last_name:'Example',relationship_title:'Parent',phone:'+13035550101'}]);
 mocks.family.mockImplementation(async(_client,phone)=>phone.endsWith('0101')?{guardianUserId:20,guardian:true}:null);
 mocks.access.mockResolvedValue();
 mocks.preview.mockResolvedValue({to:'+13035550101'});
});
it('browses without a name and lists the confirmed guardian under the correct client',async()=>{
 expect(await browseConfirmedSmsRecipients(input)).toEqual({recipients:[{
  clientId:1,guardianUserId:20,clientName:'Example Child',name:'Morgan Example',relationship:'Parent',phoneEnding:'0101'
 }],nextCursor:null});
 expect(mocks.access).toHaveBeenCalledWith(expect.objectContaining({user:expect.objectContaining({id:7}),client:expect.objectContaining({id:1})}));
 expect(mocks.preview).toHaveBeenCalledWith(expect.objectContaining({userId:7,clientId:1,guardianUserId:20,numberId:9,preview:true}));
 expect(JSON.stringify(await browseConfirmedSmsRecipients(input))).not.toContain('+1303');
});
it('continues after an empty eligible page so inaccessible clients cannot hide later eligible ones',async()=>{
 mocks.execute.mockResolvedValue([Array.from({length:25},(_,i)=>({id:i+1,full_name:'Client '+i}))]);
 mocks.access.mockRejectedValue(Object.assign(new Error('Not assigned'),{status:403}));
 expect(await browseConfirmedSmsRecipients(input)).toEqual({recipients:[],nextCursor:'25'});
 expect(mocks.preview).not.toHaveBeenCalled();
 mocks.execute.mockResolvedValue([[{id:26,full_name:'Later Client'}]]);
 mocks.access.mockResolvedValue();
 const page=await browseConfirmedSmsRecipients({...input,cursor:'25'});
 expect(page.recipients[0].clientId).toBe(26);
 expect(mocks.execute.mock.calls.at(-1)[0]).toContain('OFFSET 25');
 expect(page.nextCursor).toBeNull();
});
it('keeps old short searches empty and supports a one-letter search in browse mode',async()=>{
 expect(await findConfirmedSmsRecipients({...input,query:'a'})).toEqual([]);
 expect(mocks.execute).not.toHaveBeenCalled();
 await browseConfirmedSmsRecipients({...input,query:'a'});
 expect(mocks.execute.mock.calls[0][1]).toEqual([2,'%a%','%a%','%a%',7,7]);
});
it('rechecks sending permission, agency and provider line before loading client names',async()=>{
 mocks.settings.mockResolvedValue({sms_outbound_enabled:false});
 expect((await browseConfirmedSmsRecipients(input)).recipients).toEqual([]);
 mocks.settings.mockResolvedValue({sms_outbound_enabled:true});
 mocks.agencies.mockResolvedValue([{id:6}]);
 expect((await browseConfirmedSmsRecipients(input)).recipients).toEqual([]);
 mocks.agencies.mockResolvedValue([{id:2}]);
 expect((await browseConfirmedSmsRecipients({...input,numberId:10})).recipients).toEqual([]);
 expect(mocks.execute).not.toHaveBeenCalled();
});
it('excludes opt-outs and propagates service failures for a retry',async()=>{
 mocks.preview.mockRejectedValueOnce(Object.assign(new Error('Not confirmed'),{status:409}));
 expect((await browseConfirmedSmsRecipients(input)).recipients).toEqual([]);
 mocks.preview.mockRejectedValueOnce(Object.assign(new Error('Unavailable'),{status:503}));
 await expect(browseConfirmedSmsRecipients(input)).rejects.toMatchObject({status:503});
});
it.each(['-1','1;DROP TABLE clients','1.5','9007199254740992'])('rejects invalid page %s before reading client data',async cursor=>{
 await expect(browseConfirmedSmsRecipients({...input,cursor})).rejects.toMatchObject({status:400});
 expect(mocks.execute).not.toHaveBeenCalled();
});
