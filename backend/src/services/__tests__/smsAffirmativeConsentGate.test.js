import {beforeEach,it,expect,vi} from 'vitest';
vi.mock('../../config/database.js',()=>({default:{execute:vi.fn()}}));
vi.mock('../clientTextConsent.service.js',()=>({affirmativeClientTextGrant:vi.fn()}));
import pool from '../../config/database.js';
import {affirmativeClientTextGrant} from '../clientTextConsent.service.js';
import {prepareSmsDelivery,recordedReminderConsent} from '../smsCompliance.service.js';
const registration={provider:'notifyre',brandId:'brand',campaignId:'campaign',brandName:'Agency',legalName:'Agency LLC',resellerId:'r',supportContact:'help@example.test',website:'https://example.test',termsUrl:'https://example.test/terms',privacyUrl:'https://example.test/privacy',evidenceUrl:'https://example.test/consent',purposes:['reminders','care'],keywordOwner:'notifyre',approved:true,numberLinked:true};
const evidence={source:'client_affirmative',grants:[{clientId:101,recipientUserId:55,consentEventId:9}]};
const message={agencyId:2,clientId:101,recipientUserId:55,to:'+13035550100',from:'+13035550101',purpose:'care',body:'Provider message'};
beforeEach(()=>{
 vi.resetAllMocks();vi.stubEnv('NOTIFYRE_CLIENT_CAMPAIGNS_JSON',JSON.stringify({'2':{brandId:'brand',campaignId:'campaign'}}));
 pool.execute.mockImplementation(async sql=>sql.includes('SELECT n.phone_number')?[[{phone_number:message.from}]]:sql.includes('FROM twilio_numbers')?[[{id:3,agency_id:2,phone_number:message.from,is_active:1,campaign_id:'campaign',registration_json:registration}]]:sql.includes('SELECT evidence_json')?[[{evidence_json:evidence}]]:[[]]);
 affirmativeClientTextGrant.mockResolvedValue({source:'email_confirmation',collectedAt:'2026-11-01T00:00:00Z'});
});
it.each(['reminders','care'])('rechecks affirmative %s consent at the final send boundary',async purpose=>{
 expect(await prepareSmsDelivery({...message,purpose})).toMatchObject({purpose,guardianFailureTarget:{clientId:101,guardianId:55,numberId:3}});
 expect(affirmativeClientTextGrant).toHaveBeenCalledWith(expect.objectContaining({evidence,clientId:101,recipientUserId:55,phone:message.to,purpose,sender:expect.objectContaining({agency_id:2})}));
 affirmativeClientTextGrant.mockResolvedValue(null);await expect(prepareSmsDelivery({...message,purpose})).rejects.toMatchObject({code:'sms_affirmative_recipient_changed'});
});
it('uses the same evidence validator for reminder status and honors STOP before consulting a grant',async()=>{
 expect(await recordedReminderConsent(2,message.to,{clientId:101,recipientUserId:55})).toMatchObject({source:'email_confirmation'});
 const execute=pool.execute.getMockImplementation();pool.execute.mockImplementation(async(sql,...args)=>sql.includes("purpose = 'suppression' AND status = 'opted_out'")?[[{stopped:1}]]:execute(sql,...args));
 affirmativeClientTextGrant.mockClear();expect(await recordedReminderConsent(2,message.to,{clientId:101,recipientUserId:55})).toBeNull();
 await expect(prepareSmsDelivery(message)).rejects.toMatchObject({code:'sms_opted_out'});expect(affirmativeClientTextGrant).not.toHaveBeenCalled();
});
