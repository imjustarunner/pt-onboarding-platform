import {beforeEach,it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({execute:vi.fn(),candidates:vi.fn(),programs:vi.fn(),gate:vi.fn(),approval:vi.fn(),mode:vi.fn(),enabled:vi.fn(),
  access:vi.fn(),log:vi.fn(),connection:{execute:vi.fn(),beginTransaction:vi.fn(),commit:vi.fn(),rollback:vi.fn(),release:vi.fn()}}));
vi.mock('../../config/database.js',()=>({default:{execute:m.execute,getConnection:async()=>m.connection},onTableWrite:vi.fn()}));
vi.mock('../../models/UserCommunication.model.js',()=>({default:{create:m.log}}));
vi.mock('../portalTransitionCampaignStore.js',()=>({transitionCandidates:m.candidates,transitionStore:vi.fn()}));
vi.mock('../clientTextConsent.service.js',()=>({clientTextPrograms:m.programs}));
vi.mock('../routineParentEmailPause.service.js',()=>({routineParentEmailGate:m.gate}));
vi.mock('../emailSettings.service.js',()=>({emailRequiresAdminApproval:m.approval,getEmailSendingMode:m.mode,isEmailNotificationsEnabled:m.enabled}));
vi.mock('../emailComplianceFooter.service.js',()=>({assertRecipientAllowsEmail:async()=>({allowed:true})}));
vi.mock('../clientPortalEmail.service.js',()=>({clientEmailContext:async()=>({clinical:true,portal:{id:2},brand:{clinical:true,name:'ITSCO',displayName:'AuricWell Portal',products:[]}})}));
vi.mock('../portalInvitationAccess.service.js',()=>({preparePortalInvitationAccess:m.access}));
vi.mock('../clientPortalContext.service.js',()=>({clientPortalInviteUrl:()=> 'https://auricwell.com/new_account/synthetic'}));
vi.mock('../familyPortalLocale.service.js',()=>({familyEnrollmentContext:async()=>({locale:'en'}),portalUrlWithLocale:url=>url}));
vi.mock('../portalTransitionTexts.service.js',()=>({createTransitionTextLink:async()=> 'https://auricwell.com/api/public/portal-transition-texts/synthetic'}));
import {transitionDeliveryPreflight,assertTransitionTransport,transitionSupportSender,processPortalTransitionCampaign,prepareTransitionDelivery} from '../portalTransitionCampaign.service.js';
import {transitionHash} from '../portalTransitionCampaignPolicy.js';
const recipient={guardian_user_id:12,client_id:44,agency_id:2,agency_slug:'itsco',email:'parent@example.test'};
const item={id:9,...recipient,recipient_hash:transitionHash(recipient.email),state:'sending',communication_id:71,last_window:'2026-12-01:09'};
const sender={id:7,agency_id:2,from_email:'support@itsco.health',canonical:1};
const input={queueId:9,identity:sender,to:recipient.email,userId:12,clientId:44,source:'auto',communicationId:71,replyTo:sender.from_email};
const options=()=>({db:{execute:async()=>[[item]]},env:{PORTAL_TRANSITION_CAMPAIGN_ENABLED:'true',PORTAL_TRANSITION_CAMPAIGN_APPROVAL_REFERENCE:'owner-chat-20261201'},
  now:()=>new Date('2026-12-01T16:00:00Z'),canRun:async()=>true,preflight:async()=>({ready:true,sender})});
beforeEach(()=>{
  vi.clearAllMocks();m.candidates.mockResolvedValue([recipient]);m.execute.mockImplementation(async sql=>sql.includes('email_sender_identities')?[[sender]]:sql.includes('AS established')?[[{established:0}]]:[[]]);
  m.programs.mockResolvedValue({reminders:{scope:'campaign:one',phone_number:'+13035550101'},care:{scope:'campaign:one',phone_number:'+13035550102'}});m.gate.mockResolvedValue({allowed:true});
  m.approval.mockResolvedValue(false);m.mode.mockResolvedValue('all');m.enabled.mockResolvedValue(true);
  m.connection.execute.mockImplementation(async sql=>sql.startsWith('SELECT')?[[{is_active:1}]]:[{affectedRows:0}]);
  m.access.mockResolvedValue({tokenResult:{token:'synthetic'}});m.log.mockResolvedValue({id:71});
});
it('preflights both configured text services and the exact shared support mailbox',async()=>{
  expect(await transitionDeliveryPreflight(item)).toMatchObject({ready:true,sender});
  expect(m.gate).toHaveBeenCalledWith(expect.objectContaining({templateType:'portal_transition_campaign',source:'auto'}),expect.anything());
  expect(m.execute.mock.calls.find(([sql])=>sql.includes('email_sender_identities'))[1]).toEqual([2,'support@itsco.health']);
});
it.each(['login','address','cancelled'])('rechecks eligibility before sending after %s',async()=>{
  m.candidates.mockResolvedValue([]);expect(await transitionDeliveryPreflight(item)).toMatchObject({ready:false,ineligible:true});
  expect(m.programs).not.toHaveBeenCalled();
});
it('holds missing and mismatched texting programs without claiming enrollment',async()=>{
  m.programs.mockResolvedValue({reminders:{scope:'a'},care:{scope:'b'}});
  expect(await transitionDeliveryPreflight(item)).toMatchObject({ready:false,reason:'combined_text_program_not_ready'});
});
it('honors approval and recipient preference holds',async()=>{
  m.approval.mockResolvedValue(true);expect(await transitionDeliveryPreflight(item)).toMatchObject({reason:'requires_approval'});
  m.approval.mockResolvedValue(false);m.gate.mockResolvedValue({allowed:false,reason:'recipient_email_off'});
  expect(await transitionDeliveryPreflight(item)).toMatchObject({reason:'recipient_email_off'});
});
it('never guesses an ambiguous support sender',async()=>{
  m.execute.mockResolvedValue([[{id:1,canonical:0},{id:2,canonical:0}]]);
  await expect(transitionSupportSender(2,'itsco')).rejects.toHaveProperty('code','support_sender_unavailable');
});
it('allows only an active worker, exact family/agency receipt and approved support reply address',async()=>{
  expect(await assertTransitionTransport(input,options())).toEqual(item);
});
it.each([{queueId:null},{userId:13},{clientId:45},{communicationId:72},{generatedByUserId:1},{source:'manual'},
  {to:'other@example.test'},{cc:'other@example.test'},{bcc:'other@example.test'},{identity:{...sender,agency_id:6}},
  {replyTo:'provider@example.test'}])('rejects changed/replayed transport %j',async patch=>{
  await expect(assertTransitionTransport({...input,...patch},options())).rejects.toHaveProperty('code');
});
it('refuses dispatch after the window or from a retired revision',async()=>{
  await expect(assertTransitionTransport(input,{...options(),now:()=>new Date('2026-12-01T20:00:00Z')})).rejects.toHaveProperty('code');
  await expect(assertTransitionTransport(input,{...options(),canRun:async()=>false})).rejects.toHaveProperty('code');
  await expect(assertTransitionTransport(input,{...options(),preflight:async()=>({ready:false})})).rejects.toHaveProperty('code');
});
it('disabled workers do not even acquire a database connection',async()=>{
  const db={getConnection:vi.fn()};expect(await processPortalTransitionCampaign({db,env:{}})).toEqual({status:'disabled'});
  expect(db.getConnection).not.toHaveBeenCalled();
});
it('prepares a real framed email receipt with automation attribution and generates access only at send time',async()=>{
  expect(await prepareTransitionDelivery({...item,approval_reference:'owner-chat-20261201'})).toMatchObject({ready:true,communicationId:71});
  expect(m.access).toHaveBeenCalledExactlyOnceWith({id:12});
  expect(m.log).toHaveBeenCalledWith(expect.objectContaining({body:expect.stringContaining('data-portal-email="v2"'),
    deliveryStatus:'skipped',generatedByUserId:null,metadata:expect.objectContaining({actor:{kind:'automation',source:'auricwell_transition_campaign'},approvalReference:'owner-chat-20261201'})}));
  expect(m.connection.execute.mock.calls.some(([sql])=>sql.includes('UPDATE users'))).toBe(false);
});
it('does not restore a disabled agency membership or issue links after a concurrent password setup',async()=>{
  m.connection.execute.mockResolvedValue([[{is_active:0}]]);await expect(prepareTransitionDelivery(item)).rejects.toHaveProperty('code','agency_access_disabled');
  expect(m.connection.rollback).toHaveBeenCalled();expect(m.access).not.toHaveBeenCalled();
  m.connection.execute.mockImplementation(async sql=>sql.startsWith('SELECT')?[[{is_active:1}]]:[{affectedRows:0}]);
  const execute=m.execute.getMockImplementation();m.execute.mockImplementation((sql,args)=>sql.includes('AS established')?Promise.resolve([[{established:1}]]):execute(sql,args));
  expect(await prepareTransitionDelivery(item)).toMatchObject({ready:false,ineligible:true,reason:'password_already_set'});
  expect(m.access).not.toHaveBeenCalled();expect(m.log).not.toHaveBeenCalled();
});
