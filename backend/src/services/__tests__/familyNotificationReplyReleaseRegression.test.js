import {beforeEach,expect,it,vi} from 'vitest';
vi.mock('../../config/database.js',()=>({default:{},onTableWrite:vi.fn()}));
import {createFamilyNotificationReplyRouter} from '../familyNotificationReplyRouting.service.js';

let db,persist,link,candidates,route,rows,confirmReceipt;
const notice=(id,messageId,appointmentId,receiptId,extra={})=>({id,agency_id:2,client_id:7,recipient_address:'parent@example.test',metadata:{internetMessageId:messageId,familyNotification:{appointmentId},cancellationReceiptId:receiptId},...extra});
const reply={fromEmail:'parent@example.test',messageId:'<reply@example.test>',inReplyTo:'<direct@example.test>',referencesHeader:'<newer@example.test>',subject:'Re: Session',bodyText:'Received, thanks.',gmailPayload:{headers:[{name:'From',value:'Parent <parent@example.test>'},{name:'Authentication-Results',value:'mx.google.com; dmarc=pass header.from=example.test'}]}};
beforeEach(()=>{
 rows=[notice(51,'<direct@example.test>',20,30),notice(52,'<newer@example.test>',21,31)];
 db={execute:vi.fn(async(sql,params)=>{
  if(sql.includes('FROM user_communications'))return [rows.filter(r=>params.includes(r.metadata.internetMessageId)).sort((a,b)=>b.id-a.id)];
  if(sql.includes('FROM communication_inboxes'))return [[{id:9}]];
  if(sql.includes('FROM appointments'))return [[{id:params[1]===20?12:13}]];
  return [{affectedRows:1}];
 })};
 persist=vi.fn(async()=>({ingested:true,conversationId:44,messageId:99}));link=vi.fn();candidates=vi.fn(async()=>[{id:7},{id:8}]);
 confirmReceipt=vi.fn(async()=>({confirmed:true}));
 route=createFamilyNotificationReplyRouter({db,persist,link,candidates,confirmReceipt,attachments:async()=>[],html:async()=>null});
});
const acknowledgments=()=>confirmReceipt.mock.calls.map(([input])=>[input.receiptId,input.agencyId,input.clientId,input.communicationId]);
it('uses the direct cancellation parent, even when References contains a newer notice for the same child',async()=>{
 await route(reply);
 expect(persist).toHaveBeenCalledWith(expect.objectContaining({routingContext:{clientId:7,appointmentId:20,sourceCommunicationId:51},verifiedParentMessageId:reply.inReplyTo,inReplyTo:reply.inReplyTo,referencesHeader:reply.referencesHeader}));
 expect(acknowledgments()).toEqual([[30,2,7,51]]);
});
it('does not acknowledge an old cancellation when the direct parent is ordinary correspondence',async()=>{
 expect(await route({...reply,inReplyTo:'<ordinary@example.test>',referencesHeader:'<direct@example.test>'})).toEqual({ingested:false});
 expect(persist).not.toHaveBeenCalled();expect(acknowledgments()).toEqual([]);
});
it('does not let a referenced sibling or other agency override a unique direct parent',async()=>{
 rows[1]=notice(52,'<newer@example.test>',21,31,{agency_id:3,client_id:8});
 expect(await route(reply)).toMatchObject({ingested:true});expect(link).toHaveBeenCalledWith(44,[7]);
});
it.each(['<direct@example.test> <newer@example.test>','invalid header'])('does not guess from malformed or multiple direct parents: %s',async inReplyTo=>{
 expect(await route({...reply,inReplyTo})).toEqual({ingested:false});expect(persist).not.toHaveBeenCalled();
});
it('refuses ambiguous References-only notification context, even for the same child',async()=>{
 expect(await route({...reply,inReplyTo:null,referencesHeader:'<direct@example.test> <newer@example.test>'})).toEqual({ingested:false});
 expect(persist).not.toHaveBeenCalled();
});
it('can file a unique References-only reply without claiming direct receipt confirmation',async()=>{
 expect(await route({...reply,inReplyTo:null,referencesHeader:'<direct@example.test>'})).toMatchObject({ingested:true});
 expect(acknowledgments()).toEqual([]);
});
it('refuses duplicate delivery evidence for one direct Message-ID',async()=>{
 rows.push({...rows[0],id:53});expect(await route(reply)).toEqual({ingested:false});expect(persist).not.toHaveBeenCalled();
});
it('makes the verified, filed conversation visible only after chart projection succeeds',async()=>{
 await route(reply);
 const call=db.execute.mock.calls.findIndex(([sql])=>sql.includes('SET is_unknown_sender=0'));
 expect(call).toBeGreaterThanOrEqual(0);
 expect(db.execute.mock.calls[call][1]).toEqual([44,2,9]);
 expect(link.mock.invocationCallOrder[0]).toBeLessThan(db.execute.mock.invocationCallOrder[call]);
});
it('leaves unfiled or revoked mail untrusted and unacknowledged',async()=>{
 candidates.mockResolvedValue([{id:8}]);await route(reply);
 expect(db.execute.mock.calls.some(([sql])=>sql.includes('SET is_unknown_sender=0'))).toBe(false);
 expect(acknowledgments()).toEqual([]);
});
it('retries the visibility projection on an idempotent message receipt',async()=>{
 persist.mockResolvedValue({ingested:true,duplicate:true,conversationId:44});
 const execute=db.execute.getMockImplementation();let failed=false;
 db.execute.mockImplementation((sql,params)=>{if(sql.includes('SET is_unknown_sender=0')&&!failed){failed=true;throw Error('temporary visibility failure');}return execute(sql,params);});
 await expect(route(reply)).rejects.toThrow('temporary visibility failure');
 await expect(route(reply)).resolves.toMatchObject({duplicate:true});
 expect(link).toHaveBeenCalledTimes(2);
});
