import {beforeEach,expect,it,vi} from 'vitest';
vi.mock('../../config/database.js',()=>({default:{},onTableWrite:vi.fn()}));
import {createFamilyNotificationReplyRouter} from '../familyNotificationReplyRouting.service.js';
import {familyNotificationReplyTo} from '../familyNotificationReplyPolicy.js';
let db,persist,link,candidates,route,rows,confirmReceipt;
const reply={fromEmail:'parent@example.test',messageId:'<reply@example.test>',inReplyTo:'<notice@example.test>',subject:'Re: School',bodyText:'Thanks, I received this.\n\nOn Monday Staff wrote:\n> old message',gmailPayload:{headers:[{name:'From',value:'Parent <parent@example.test>'},{name:'Authentication-Results',value:'mx.google.com; dmarc=pass header.from=example.test'}]}};
beforeEach(()=>{
 rows=[{id:51,agency_id:2,client_id:7,recipient_address:'parent@example.test',metadata:{familyNotification:{appointmentId:20},cancellationReceiptId:30}}];
 db={execute:vi.fn(async sql=>{
  if(sql.includes('FROM user_communications'))return [rows];
  if(sql.includes('FROM communication_inboxes'))return [[{id:9}]];
  if(sql.includes('FROM appointments'))return [[{id:12}]];
  return [{affectedRows:1}];
 })};
 persist=vi.fn(async()=>({ingested:true,conversationId:44,messageId:99}));link=vi.fn();candidates=vi.fn(async()=>[{id:7},{id:8}]);
 confirmReceipt=vi.fn(async()=>({confirmed:true}));
 route=createFamilyNotificationReplyRouter({db,persist,link,candidates,confirmReceipt,attachments:async()=>[],html:async()=>null});
});
it.each(['itsco.health','nextleveluplcc.com','innerstrengthin.com'])('uses the Messages reply mailbox for both old SSO and new portal charts at %s',domain=>{
 expect(familyNotificationReplyTo({domain,tenant:{id:2}})).toBe(`messages@${domain}`);
});
it('binds a reply to the exact chart and defers current ownership to the persistence transaction',async()=>{
 expect(await route(reply)).toMatchObject({ingested:true});
 expect(persist).toHaveBeenCalledWith(expect.objectContaining({agencyId:2,inboxId:9,routingContext:{clientId:7,appointmentId:20,sourceCommunicationId:51},deliveryId:reply.messageId,bodyText:'Thanks, I received this.'}));
 expect(persist.mock.calls[0][0]).not.toHaveProperty('ownerUserId');
 expect(link).toHaveBeenCalledWith(44,[7]);
 expect(confirmReceipt).toHaveBeenCalledWith({database:db,receiptId:30,agencyId:2,clientId:7,communicationId:51,method:'authenticated_email_reply'});
});
it('retries filing an existing message after a transient projection failure without resending email',async()=>{
 persist.mockResolvedValue({ingested:true,duplicate:true,conversationId:44});link.mockRejectedValueOnce(Error('temporary DB outage'));
 await expect(route(reply)).rejects.toThrow('temporary DB outage');
 await expect(route(reply)).resolves.toMatchObject({duplicate:true});expect(link).toHaveBeenCalledTimes(2);
});
it.each([
 {fromEmail:'other@example.test'},
 {inReplyTo:null,subject:'Client 7'},
 {gmailPayload:{headers:[{name:'From',value:'parent@example.test'},{name:'Authentication-Results',value:'mx.google.com; dmarc=fail header.from=example.test'}]}}
])('does not file or acknowledge unmatched or unauthenticated mail %j',async patch=>{
 expect(await route({...reply,...patch})).toMatchObject({ingested:false});expect(persist).not.toHaveBeenCalled();
});
it('does not infer which sibling or agency an ambiguous header chain concerns',async()=>{
 rows.push({...rows[0],agency_id:3});expect(await route(reply)).toMatchObject({ingested:false});expect(link).not.toHaveBeenCalled();
});
it('does not attach a message to a revoked relationship',async()=>{
 candidates.mockResolvedValue([{id:8}]);expect(await route(reply)).toMatchObject({ingested:false});expect(persist).not.toHaveBeenCalled();
});
it('preserves mail for retry when its Messages inbox has not been configured',async()=>{
 const old=db.execute.getMockImplementation();db.execute.mockImplementation(sql=>sql.includes('FROM communication_inboxes')?[[]]:old(sql));
 await expect(route(reply)).rejects.toThrow('Configure');expect(persist).not.toHaveBeenCalled();
});
it('does not confirm receipt for an empty quoted-only reply',async()=>{
 await route({...reply,bodyText:'\nOn Monday Staff wrote:\n> old message'});
 expect(confirmReceipt).not.toHaveBeenCalled();
});
