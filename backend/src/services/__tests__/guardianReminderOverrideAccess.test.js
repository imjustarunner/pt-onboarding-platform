import {beforeEach,it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({execute:vi.fn(),clients:vi.fn(),get:vi.fn(),put:vi.fn(),consent:vi.fn()}));
vi.mock('../../config/database.js',()=>({default:{execute:m.execute}}));
vi.mock('../../models/ClientGuardian.model.js',()=>({default:{listClientsForGuardian:m.clients,isNoView:p=>!!p?.noView}}));
vi.mock('../guardianClinicalAccess.service.js',()=>({requireClinicalScope:vi.fn(),ageOn:()=>10}));
vi.mock('../sessionNotification.service.js',()=>({getClientPreferences:m.get,putClientPreferences:m.put,getTenantSettings:vi.fn(async()=>({platform:{},channelsEnabled:{}})),resolveEffectiveChannels:()=>({in_app:true,email:true,sms:true}),loadClientConsent:m.consent}));
vi.mock('../smsCompliance.service.js',()=>({resolveRegisteredSmsSender:vi.fn(async()=>null)}));
import {guardianReminderPreferences} from '../guardianAppointments.service.js';
const request={userId:10,clientId:20,agencyId:450};
beforeEach(()=>{vi.resetAllMocks();m.execute.mockImplementation(async sql=>sql.includes('SELECT c.id')?[[{id:20}]]:[[]]);m.clients.mockResolvedValue([{client_id:20,agency_id:450,permissions_json:{}}]);m.get.mockResolvedValue({isDefault:false,channels:{email:true,sms:false},reminderLead:null});m.consent.mockResolvedValue({email:true,sms:false});m.put.mockImplementation(async(_a,_c,clean)=>clean);});
it('returns only consented channels for the signed-in family recipient',async()=>{
 expect(await guardianReminderPreferences(request)).toMatchObject({availableChannels:['in_app','email']});expect(m.get).toHaveBeenCalledWith(450,20,10);expect(m.consent).toHaveBeenCalledWith(20,450,10);
});
it('saves an explicit own frequency and ignores a supplied other-recipient identity',async()=>{
 const input={guardianUserId:99,channels:{email:true},reminderLead:{mode:'custom',rules:[{id:'own',offsetMinutes:90,channels:['email']}]}};
 await guardianReminderPreferences({...request,input});expect(m.put).toHaveBeenCalledWith(450,20,expect.objectContaining({reminderLead:{mode:'custom',rules:[expect.objectContaining({offsetMinutes:90,channels:['email'],askConfirmation:true})]}}),10);
});
it('rejects unavailable text delivery without enrolling or changing consent',async()=>{
 await expect(guardianReminderPreferences({...request,input:{reminderLead:{mode:'custom',rules:[{id:'text',offsetMinutes:90,channels:['sms']}]}}})).rejects.toMatchObject({status:400});expect(m.put).not.toHaveBeenCalled();
});
it('denies unrelated clients before reading or writing preferences',async()=>{
 await expect(guardianReminderPreferences({...request,clientId:21,input:{reminderLead:{mode:'off'}}})).rejects.toMatchObject({status:403});expect(m.get).not.toHaveBeenCalled();expect(m.put).not.toHaveBeenCalled();
});
