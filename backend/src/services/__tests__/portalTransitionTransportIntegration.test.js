import {beforeEach,it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({execute:vi.fn(),guard:vi.fn(),approval:vi.fn(),deliver:vi.fn(),sent:vi.fn(),gmail:vi.fn()}));
vi.mock('../../config/database.js',()=>({default:{execute:m.execute},onTableWrite:vi.fn()}));
vi.mock('../portalTransitionCampaign.service.js',()=>({assertTransitionTransport:m.guard}));
vi.mock('../unifiedEmail/gmailClient.js',()=>({getGmailClient:m.gmail,getImpersonatedUser:()=> 'automation@example.test'}));
vi.mock('../unifiedEmail/verifiedSender.js',()=>({assertVerifiedGmailSender:async()=>{}}));
vi.mock('../workspaceMimeDelivery.js',()=>({deliverWorkspaceMime:m.deliver}));
vi.mock('../emailSettings.service.js',()=>({getEmailSendingMode:async()=> 'all',isEmailNotificationsEnabled:async()=>true,emailRequiresAdminApproval:m.approval}));
vi.mock('../managedWorkspaceGroupAccess.service.js',()=>({managedGroupEnvelope:async x=>x}));
vi.mock('../priorityEventEmail.service.js',()=>({priorityEventEmailRecipient:async x=>x,savePriorityEventInboxCopy:vi.fn(),PRIORITY_EVENT_EMAILS:new Set()}));
vi.mock('../automationEmailOpsNotify.service.js',()=>({notifyTestingInboxOfHeldEmail:async()=>{}}));
vi.mock('../../models/EmailSenderIdentity.model.js',()=>({default:{findById:async()=>({id:7,agency_id:2,identity_key:'support',from_email:'support@itsco.health',display_name:'ITSCO'})}}));
vi.mock('../../models/UserCommunication.model.js',()=>({default:{generateTrackingToken:()=>null,setTrackingToken:vi.fn()}}));
vi.mock('../communicationLogging.service.js',()=>({default:{markAsSent:m.sent}}));
vi.mock('../routineParentEmailPause.service.js',()=>({routineParentEmailGate:async()=>({allowed:true})}));
vi.mock('../emailComplianceFooter.service.js',()=>({assertRecipientAllowsEmail:async()=>({allowed:true}),appendComplianceFooter:async x=>x}));
vi.mock('../schoolCommunicationContext.service.js',()=>({isSchoolCommunication:async()=>false}));
vi.mock('../misdirectedEmailReport.service.js',()=>({createMisdirectedEmailReportLink:async()=>null}));
vi.mock('../activityProtection.service.js',()=>({protectOutboundEmail:async()=>{}}));
vi.mock('../contactCommsLogging.service.js',()=>({logContactCommunicationIfApplicable:async()=>{}}));
vi.mock('../ssoEmailCopy.service.js',()=>({withSsoSenderCopy:async()=>null}));
vi.mock('../outboundEmailQuality.service.js',()=>({validateOutboundEmailQuality:()=>({ok:true}),formatQualityFlags:()=>''}));
vi.mock('../../utils/hogwartsTestEmail.js',()=>({buildTestInboxRedirectMetadata:()=>({}),extractEmailAddresses:()=>[],rewriteHogwartsOutboundRecipient:async x=>({...x,redirected:false})}));
import {sendEmailFromIdentity,sendNotificationEmail} from '../unifiedEmail/unifiedEmailSender.service.js';
const input={senderIdentityId:7,to:'family@example.test',userId:12,clientId:44,templateType:'portal_transition_campaign',subject:'Your portal is ready',
  text:'Set your password in your secure portal.',html:'<div data-portal-email="v2">Your portal is ready</div>',replyToOverride:'support@itsco.health',
  portalTransitionDeliveryId:9,existingCommunicationId:71,preloggedReceipt:true,source:'auto'};
beforeEach(()=>{
  vi.clearAllMocks();m.guard.mockResolvedValue({id:9,last_window:'2026-12-01:09',approval_reference:'owner-chat-20261201'});
  m.approval.mockResolvedValue(false);m.deliver.mockResolvedValue({data:{id:'synthetic-accepted',relay:{messageId:'<synthetic@example.test>'}}});
  m.sent.mockResolvedValue({});m.gmail.mockResolvedValue({});m.execute.mockImplementation(async sql=>sql.trim().startsWith('SELECT')?[[]]:[{affectedRows:1}]);
});
it('runs the schedule guard twice and preserves automation attribution on the sent receipt',async()=>{
  expect(await sendEmailFromIdentity(input)).toMatchObject({id:'synthetic-accepted',communicationId:71});
  expect(m.guard).toHaveBeenCalledTimes(2);expect(m.deliver).toHaveBeenCalledTimes(1);
  expect(m.sent).toHaveBeenCalledWith(71,'synthetic-accepted',expect.objectContaining({actor:{kind:'automation',source:'auricwell_transition_campaign'},approvalReference:'owner-chat-20261201',campaignQueueId:9}));
});
it('a late schedule/eligibility change blocks the actual provider call',async()=>{
  m.guard.mockResolvedValueOnce({id:9}).mockRejectedValueOnce(Error('Window ended'));
  await expect(sendEmailFromIdentity(input)).rejects.toThrow('Window ended');expect(m.deliver).not.toHaveBeenCalled();
});
it('holds approvals without adding a generic pending send that could escape the batch',async()=>{
  m.approval.mockResolvedValue(true);expect(await sendEmailFromIdentity(input)).toMatchObject({skipped:true,reason:'requires_approval',communicationId:71});
  expect(m.deliver).not.toHaveBeenCalled();expect(m.execute).toHaveBeenCalledWith(expect.stringContaining("delivery_status='skipped'"),[71]);
});
it('rejects generic notification and unreserved receipt paths',async()=>{
  await expect(sendNotificationEmail(input)).rejects.toThrow('scheduled dispatcher');
  await expect(sendEmailFromIdentity({...input,preloggedReceipt:false})).rejects.toThrow('reserved receipt');expect(m.deliver).not.toHaveBeenCalled();
});
