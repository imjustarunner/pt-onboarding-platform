vi.mock('../../config/database.js',()=>({default:{execute:m.execute},onTableWrite:vi.fn()}));
vi.mock('../clientExchangeDemo.service.js',()=>({isDemoExchangeListing:vi.fn(async()=>false)}));
import {isDemoExchangeListing} from '../clientExchangeDemo.service.js';
import {beforeEach, afterEach, it, expect, vi} from 'vitest';
vi.mock('../exchangeSmsPreference.service.js',()=>({exchangeSmsOptedOut:vi.fn(async()=>false)}));
import {exchangeSmsOptedOut} from '../exchangeSmsPreference.service.js';
const m=vi.hoisted(()=>({prefs:vi.fn(),send:vi.fn(),channel:vi.fn(),gate:vi.fn(),sender:vi.fn(),agency:vi.fn(),execute:vi.fn()}));
vi.mock('../../models/User.model.js',()=>({default:{findById:vi.fn(async()=>({id:7,role:'provider',personal_phone:'+17195550100'})),normalizePhone:v=>v}}));
vi.mock('../../models/UserPreferences.model.js',()=>({default:{findByUserId:m.prefs}}));
vi.mock('../../models/Notification.model.js',()=>({default:{}}));
vi.mock('../../models/Agency.model.js',()=>({default:{findById:m.agency}}));
vi.mock('../../models/AgencyNotificationPreferences.model.js',()=>({default:{getByAgencyId:vi.fn(async()=>null)}}));
vi.mock('../../models/NotificationSmsLog.model.js',()=>({default:{create:vi.fn(async()=>({id:1})),updateStatus:vi.fn()}}));
vi.mock('../smsCompliance.service.js',()=>({resolveRegisteredSmsSender:m.sender}));
vi.mock('../pushNotification.service.js',()=>({}));
vi.mock('../notificationGatekeeper.service.js',()=>({default:{decideChannels:m.gate}}));
vi.mock('../notificationPreferences.service.js',()=>({isNotificationChannelEnabled:m.channel}));
vi.mock('../vonage.service.js',()=>({default:{sendSms:m.send}}));
vi.mock('../smsProfileAudit.service.js',()=>({recordSmsProfileAudit:vi.fn()}));
import Dispatcher from '../notificationDispatcher.service.js';
const notification={id:9,type:'client_exchange_match',user_id:7,agency_id:2};
beforeEach(()=>{vi.clearAllMocks();isDemoExchangeListing.mockResolvedValue(false);m.sender.mockResolvedValue('+17197163884');m.agency.mockResolvedValue({id:2,slug:'itsco',feature_flags:{companyEventsSenderNumberId:3}});m.prefs.mockResolvedValue({notification_categories:{staff_communications_2:{choices:{exchangeMatches:true}}}});m.channel.mockResolvedValue(true);m.gate.mockResolvedValue({sms:true});m.send.mockResolvedValue({sid:'mock'});vi.stubEnv('CLIENT_EXCHANGE_CLINICAL_SMS_AGENCY_IDS','');});
afterEach(()=>vi.unstubAllEnvs());
it('requires signed exchange consent even when the general SMS switch is enabled',async()=>{m.prefs.mockResolvedValue({notification_categories:{}});expect(await Dispatcher.dispatchForNotification(notification)).toMatchObject({reason:'exchange_sms_not_consented'});expect(m.send).not.toHaveBeenCalled();});
it('honors NOEXCHANGE even if a queued notification has earlier signed preferences',async()=>{
 exchangeSmsOptedOut.mockResolvedValueOnce(true);
 expect(await Dispatcher.dispatchForNotification(notification)).toMatchObject({reason:'exchange_sms_opted_out'});
 expect(exchangeSmsOptedOut).toHaveBeenCalledWith({agencyId:2,phone:'+17195550100'});
 expect(m.send).not.toHaveBeenCalled();
});
it('includes the category-only opt-out instruction in Exchange texts',async()=>{
 await Dispatcher.dispatchForNotification(notification);
 expect(m.send.mock.calls[0][0].body).toContain('Reply NOEXCHANGE to stop Client Exchange texts only.');
});
it('respects per-type opt-out and contact hours',async()=>{m.channel.mockResolvedValue(false);await Dispatcher.dispatchForNotification(notification);expect(m.send).not.toHaveBeenCalled();m.channel.mockResolvedValue(true);m.gate.mockResolvedValue({sms:false});await Dispatcher.dispatchForNotification(notification);expect(m.send).not.toHaveBeenCalled();});
it('keeps clinical details out of ordinary SMS and links to the secure exchange',async()=>{await Dispatcher.dispatchForNotification(notification,{context:{exchangeSummary:'Age: 9 · Diagnosis: F41.1'}});expect(m.send).toHaveBeenCalledWith(expect.objectContaining({staffNotificationKind:'exchangeMatches',body:expect.stringContaining('New client added to the exchange.')}));expect(m.send.mock.calls[0][0].body).toContain('/client-exchange');expect(m.send.mock.calls[0][0].body).not.toContain('F41.1');});
it('uses the configured staff campaign and ignores the old clinical-summary override',async()=>{
 vi.stubEnv('CLIENT_EXCHANGE_CLINICAL_SMS_AGENCY_IDS','2');
 await Dispatcher.dispatchForNotification({...notification,related_entity_type:'client_exchange_listing',related_entity_id:881},{context:{exchangeSummary:'Age: 9 · Diagnosis: F41.1'}});
 expect(m.sender).toHaveBeenCalledWith({agencyId:2,purpose:'workforce',numberId:3,requiredPurpose:'polling'});
 const text=m.send.mock.calls[0][0];expect(text.from).toBe('+17197163884');
 expect(text.body).not.toMatch(/Age:|F41|881|listingId/);
});
it('does not fall back to another number when the configured staff sender is unavailable',async()=>{
 m.sender.mockResolvedValue(null);expect(await Dispatcher.dispatchForNotification(notification)).toMatchObject({reason:'missing_from_number'});
 expect(m.sender).toHaveBeenCalledTimes(1);expect(m.send).not.toHaveBeenCalled();
});

it.each([
 [{id:2,slug:'itsco'},'https://app.itsco.health/dashboard?tab=my&my=availability'],
 [{id:2,slug:'nextlevelup'},'https://app.nextleveluplcc.com/dashboard?tab=my&my=availability'],
 [{id:2,slug:'practice',custom_domain:'portal.example.test'},'https://portal.example.test/dashboard?tab=my&my=availability']
])('links to the provider’s own availability in the notifying agency',async(agency,link)=>{
 m.agency.mockResolvedValue(agency);
 await Dispatcher.dispatchForNotification(notification);
 expect(m.send.mock.calls[0][0].body).toContain(`Full? Turn off Accepting new clients and save: ${link}`);
 expect(m.send.mock.calls[0][0].body).not.toMatch(/admin\/users|providerId|userId/);
});

it('blocks a previously created demo match notification at SMS and push dispatch',async()=>{
 isDemoExchangeListing.mockResolvedValue(true);
 const demo={...notification,related_entity_type:'client_exchange_listing',related_entity_id:44};
 await expect(Dispatcher.dispatchForNotification(demo)).resolves.toMatchObject({dispatched:false,reason:'demo_exchange_provider_notifications_suppressed'});
 await expect(Dispatcher.dispatchPushForNotification(demo)).resolves.toMatchObject({dispatched:false,reason:'demo_exchange_provider_notifications_suppressed'});
 expect(m.send).not.toHaveBeenCalled();
});

it.each([{id:3,slug:'nlu',senderId:4},{id:377,slug:'tisi',senderId:5}])('routes $slug kiosk texts through its approved workforce sender without requiring polling enrollment',async agency=>{
 m.agency.mockResolvedValue({id:agency.id,slug:agency.slug,feature_flags:{companyEventsSenderNumberId:agency.senderId}});
 m.prefs.mockResolvedValue({notification_categories:{[`staff_communications_${agency.id}`]:{choices:{kioskArrivals:true}}}});
 m.execute.mockResolvedValue([[{start_at:'2026-12-04 15:00:00',timezone:'America/Denver'}]]);
 const result=await Dispatcher.dispatchForNotification({...notification,type:'kiosk_checkin',agency_id:agency.id});
 expect(result.dispatched).toBe(true);expect(m.sender).toHaveBeenCalledWith({agencyId:agency.id,purpose:'workforce',numberId:agency.senderId,requiredPurpose:null});
 expect(m.send).toHaveBeenCalledWith(expect.objectContaining({purpose:'workforce',agencyId:agency.id,staffNotificationKind:'kioskArrivals',body:expect.stringContaining('appointment')}));
});
