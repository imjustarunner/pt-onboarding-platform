import { beforeEach, expect, it, vi } from 'vitest';
const m=vi.hoisted(()=>({send:vi.fn()}));
vi.mock('../../config/database.js',()=>({default:{}}));
vi.mock('../../models/Agency.model.js',()=>({default:{findById:async()=>({id:2,name:'Example Agency'})}}));
vi.mock('../../models/User.model.js',()=>({default:{findById:async()=>({id:7})}}));
vi.mock('../meetingRecipientIdentity.service.js',()=>({resolveMeetingRecipient:async()=>({email:'trainer@example.test'})}));
vi.mock('../tenantMessageMailboxes.service.js',()=>({ensureTenantNotificationsMailbox:async()=>({domain:'example.test',notifications:{id:4}})}));
vi.mock('../../utils/tenantMeetingUrl.js',()=>({tenantMeetingBase:async()=>'https://example.test/agency'}));
vi.mock('../unifiedEmail/unifiedEmailSender.service.js',()=>({sendEmailFromIdentity:m.send}));
import { notifyWaitingTrainingHost } from '../scheduledTrainingHostWaiting.service.js';

const event={id:10,provider_id:7,agency_id:2,kind:'TEAM_MEETING',meeting_subtype:'training',title:'Training <1>'};
beforeEach(()=>vi.clearAllMocks());
it('sends the branded training link from notifications with a no-reply address and a transport receipt',async()=>{
 const db={execute:vi.fn().mockResolvedValueOnce([[{waiting:1}]]).mockResolvedValueOnce([{affectedRows:1}]).mockResolvedValueOnce([{}])};
 m.send.mockResolvedValue({messageId:'message',communicationId:15});
 await notifyWaitingTrainingHost(event,8,db);
 expect(m.send).toHaveBeenCalledWith(expect.objectContaining({senderIdentityId:4,to:'trainer@example.test',replyToOverride:'noreply@example.test',fromDisplayNameOverride:'Example Agency Notifications',linkUrl:'https://example.test/agency/join/team-meeting/10'}));
 expect(m.send.mock.calls[0][0].html).toContain('data-portal-email=');
 expect(m.send.mock.calls[0][0].html).toContain('Training &lt;1&gt;');
 expect(db.execute.mock.calls.at(-1)[1]).toEqual(['sent',15,expect.any(String),7]);
});
it('does not alert for host presence or other meeting types',async()=>{
 const db={execute:vi.fn()};
 await notifyWaitingTrainingHost(event,7,db);
 await notifyWaitingTrainingHost({...event,meeting_subtype:'interview'},8,db);
 expect(db.execute).not.toHaveBeenCalled();
});
