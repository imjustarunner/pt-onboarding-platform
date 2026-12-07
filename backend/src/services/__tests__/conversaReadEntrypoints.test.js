import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const h=vi.hoisted(()=>({db:null,connection:null,body:[],hydrated:null,onBody:null,events:[],threadAccess:vi.fn(),messageAccess:vi.fn()}));
vi.mock('bcrypt',()=>({default:{}}));
vi.mock('../../config/database.js',()=>({default:{
  execute:async(...args)=>{h.events.push(args[0]);return h.db.execute(...args);},
  getConnection:async()=>h.connection
},onTableWrite:vi.fn()}));
vi.mock('../ticketEmailInboxAdapter.service.js',()=>({syncEmailTicketsToInbox:vi.fn(),buildConversationContext:async()=>({})}));
vi.mock('../channelInboxAdapter.service.js',()=>({syncSmsAndCallsToInbox:vi.fn(),hydrateChannelMessages:async()=>h.hydrated}));
vi.mock('../smsConversationPresentation.service.js',()=>({describeSmsConversations:async rows=>rows}));
vi.mock('../unifiedEmail/unifiedEmailSender.service.js',()=>({sendEmailFromIdentity:vi.fn()}));
vi.mock('../supportTicketEmail.service.js',()=>({sendSupportTicketEmailReply:vi.fn()}));
vi.mock('../emailWork.service.js',()=>({changeEmailWork:vi.fn()}));
vi.mock('../emailSendMailbox.service.js',()=>({resolveEmailSendMailbox:vi.fn()}));
vi.mock('../unifiedInboxAi.service.js',()=>({computeResponseTimeMetrics:vi.fn()}));
vi.mock('../communicationAttachments.service.js',()=>({persistOutboundAttachments:vi.fn(),loadOutboundAttachments:vi.fn()}));
vi.mock('../emailDeliveryChoice.service.js',()=>({planEmailDelivery:vi.fn(),recordEmailDeliveryChoice:vi.fn()}));
vi.mock('../clinicalSmsSend.service.js',()=>({sendClinicalSms:vi.fn(),parseSmsConversationTarget:vi.fn()}));
vi.mock('../chatResourceAccess.service.js',()=>({requireCurrentChatAgencyAccess:vi.fn(),
  requireCurrentChatThreadAccess:(...args)=>h.threadAccess(...args),currentChatCollectionFilterSql:vi.fn()}));
vi.mock('../familySecureMessageAccess.service.js',async original=>({...await original(),
  assertCanReadFamilySecureMessage:(...args)=>h.messageAccess(...args)}));
vi.mock('../teamMeetingStart.service.js',()=>({startAdhocTeamMeeting:vi.fn()}));
import Conversation from '../../models/CommunicationConversation.model.js';
import User from '../../models/User.model.js';
import { getConversationDetail, updateConversation } from '../unifiedInbox.service.js';
import { markRead as chatMarkRead, markUnread as chatMarkUnread, deleteForMe, bulkDeleteForMe } from '../../controllers/chat.controller.js';
import { captureReadEpoch } from '../conversaReadEpoch.service.js';
import { chatUnreadPredicate } from '../conversaReadState.service.js';
import { personalConversationUnreadSql } from '../groupEmailConversationPolicy.js';
import { conversaSqlite } from './helpers/conversaSqlite.js';

const at='2026-12-06 12:00:00';
beforeEach(()=>{
 vi.clearAllMocks();h.body=[];h.hydrated=null;h.onBody=null;h.events=[];
 h.threadAccess.mockResolvedValue(undefined);h.messageAccess.mockResolvedValue(undefined);
 h.db=conversaSqlite(`
  CREATE TABLE communication_conversations(id INTEGER PRIMARY KEY,agency_id INTEGER,channel TEXT DEFAULT 'email',external_thread_id TEXT,created_at TEXT,last_message_at TEXT,support_ticket_id INTEGER,owner_user_id INTEGER,status TEXT);
  CREATE TABLE communication_messages(id INTEGER PRIMARY KEY,conversation_id INTEGER,direction TEXT DEFAULT 'inbound',send_status TEXT DEFAULT 'received',is_internal_note INTEGER DEFAULT 0,created_at TEXT,sent_at TEXT,support_ticket_message_id INTEGER);
  CREATE TABLE communication_conversation_reads(conversation_id INTEGER,user_id INTEGER,last_read_at TEXT,forced_unread INTEGER DEFAULT 0,last_read_message_id INTEGER,last_read_sms_message_id INTEGER,PRIMARY KEY(conversation_id,user_id));
  CREATE TABLE support_tickets(id INTEGER PRIMARY KEY,agency_id INTEGER,source_channel TEXT,created_by_source_key TEXT,created_at TEXT,status TEXT,claimed_by_user_id INTEGER);
  CREATE TABLE support_ticket_messages(id INTEGER PRIMARY KEY,ticket_id INTEGER,author_user_id INTEGER,is_deleted INTEGER DEFAULT 0,created_at TEXT);
  CREATE TABLE support_ticket_reads(ticket_id INTEGER,user_id INTEGER,last_read_at TEXT,forced_unread INTEGER DEFAULT 0,last_read_message_id INTEGER,PRIMARY KEY(ticket_id,user_id));
  CREATE TABLE message_logs(id INTEGER PRIMARY KEY,agency_id INTEGER,sms_thread_key TEXT,direction TEXT,created_at TEXT);
  CREATE TABLE managed_workspace_groups(agency_id INTEGER);
  CREATE TABLE conversa_user_read_epochs(user_id INTEGER PRIMARY KEY,epoch INTEGER NOT NULL DEFAULT 0,updated_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE chat_threads(id INTEGER PRIMARY KEY,message_channel TEXT DEFAULT 'internal');
  CREATE TABLE chat_messages(id INTEGER PRIMARY KEY,thread_id INTEGER,sender_user_id INTEGER,parent_message_id INTEGER,created_at TEXT);
  CREATE TABLE chat_thread_participants(thread_id INTEGER,user_id INTEGER,created_at TEXT);
  CREATE TABLE chat_thread_reads(thread_id INTEGER,user_id INTEGER,last_read_message_id INTEGER,last_read_at TEXT,forced_unread INTEGER DEFAULT 0,PRIMARY KEY(thread_id,user_id));
  CREATE TABLE chat_message_views(message_id INTEGER,user_id INTEGER,PRIMARY KEY(message_id,user_id));
  CREATE TABLE chat_message_deletes(message_id INTEGER,user_id INTEGER,deleted_at TEXT DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(message_id,user_id));
  CREATE TABLE client_secure_message_records(message_id INTEGER,thread_id INTEGER,sender_user_id INTEGER,audience_json TEXT);
  CREATE TABLE family_shared_conversations(thread_id INTEGER,audience_json TEXT);
  INSERT INTO communication_conversations VALUES(10,2,'email','thread-a','${at}','${at}',NULL,5,'needs_reply'),(20,3,'email','thread-b','${at}','${at}',NULL,6,'resolved');
  INSERT INTO chat_threads VALUES(9,'internal'),(12,'internal');
  INSERT INTO chat_thread_participants VALUES(9,5,'2026-01-01'),(9,6,'2026-01-01');
 `);
 // Dialect functions needed to compile the real family visibility predicate.
 // These fixtures use ordinary internal threads; secure audience policy has
 // its own tests and is not reimplemented here.
 h.db.raw.function('JSON_CONTAINS',(_document,_candidate)=>0);
 h.db.raw.function('JSON_TYPE',value=>Array.isArray(JSON.parse(value||'null'))?'ARRAY':'NULL');
 h.connection={execute:h.db.execute,beginTransaction:async()=>h.db.raw.exec('BEGIN IMMEDIATE'),
  commit:async()=>h.db.raw.exec('COMMIT'),rollback:async()=>h.db.raw.exec('ROLLBACK'),release:vi.fn()};
 vi.spyOn(Conversation,'findById').mockImplementation(async id=>h.db.raw.prepare('SELECT * FROM communication_conversations WHERE id=?').get(id));
 vi.spyOn(Conversation,'listMessages').mockImplementation(async()=>{
  h.events.push('BODY_FETCH');const onBody=h.onBody;h.onBody=null;if(onBody)await onBody();return h.body;
 });
});
afterEach(()=>{vi.restoreAllMocks();h.db.close();});
const inbound=(id,conversation=10,ticketMessage=null)=>h.db.raw.prepare(`INSERT INTO communication_messages(id,conversation_id,created_at,sent_at,support_ticket_message_id) VALUES(?,?,?,?,?)`).run(id,conversation,at,at,ticketMessage);
const readState=()=>h.db.raw.prepare('SELECT * FROM communication_conversation_reads WHERE conversation_id=10 AND user_id=5').get();
const unread=()=>Number(h.db.raw.prepare(h.db.translate(`SELECT ${personalConversationUnreadSql(5,{ticketAlias:null})} AS unread FROM communication_conversations c WHERE c.id=10`)).get().unread);
const response=()=>({status:vi.fn().mockReturnThis(),json:vi.fn().mockReturnThis(),set:vi.fn().mockReturnThis()});
const invoke=async(handler,body={},extra={})=>{
 const res=response(),next=vi.fn();await handler({user:{id:5},params:{threadId:'9'},body,...extra},res,next);
 return {res,next,data:res.json.mock.calls[0]?.[0]};
};

describe('real model personal read commands',()=>{
 it('orders native model markRead and markUnread and does not accept a delayed receipt',async()=>{
  inbound(1);expect(await Conversation.markRead(10,5,{messageId:1,observedReadEpoch:'0'})).toMatchObject({applied:true});
  expect(await Conversation.markUnread(10,5)).toMatchObject({readEpoch:'1'});
  expect(await Conversation.markRead(10,5,{messageId:1,observedReadEpoch:'0'})).toMatchObject({applied:false,stale:true});
  expect(unread()).toBe(1);expect(readState().forced_unread).toBe(1);
 });
 it('explicit SMS Mark read captures the exact tenant/thread source rather than email or ticket IDs',async()=>{
  h.db.raw.exec(`UPDATE communication_conversations SET channel='sms',external_thread_id='line-a',support_ticket_id=77 WHERE id=10;
   INSERT INTO message_logs VALUES(101,2,'line-a','INBOUND','${at}'),(102,3,'line-a','INBOUND','${at}'),(103,2,'line-b','INBOUND','${at}'),(104,2,'line-a','OUTBOUND','${at}');`);
  inbound(999);const result=await Conversation.markRead(10,5);
  expect(result).toMatchObject({applied:true,value:{readThroughSmsMessageId:101}});
  expect(readState().last_read_sms_message_id).toBe(101);expect(readState().last_read_message_id).toBeNull();
  expect(h.db.raw.prepare('SELECT COUNT(*) n FROM support_ticket_reads').get().n).toBe(0);
 });
});

describe('reader and PATCH integration carry body-bound receipts',()=>{
 it('captures the epoch before fetching the body and preserves same-second later mail',async()=>{
  inbound(1);h.body=[{id:1,channel:'email',direction:'inbound',send_status:'received'}];
  h.onBody=async()=>inbound(2);
  const result=await getConversationDetail(10,{userId:5});
  expect(result).toMatchObject({readEpoch:'0',readAcknowledged:true});expect(readState().last_read_message_id).toBe(1);expect(unread()).toBe(1);
  expect(h.events.findIndex(sql=>sql.includes('FROM conversa_user_read_epochs'))).toBeLessThan(h.events.indexOf('BODY_FETCH'));
 });
 it('returns a stale-read acknowledgment when a real manual unread commits while the body loads',async()=>{
  inbound(1);h.body=[{id:1,channel:'email',direction:'inbound'}];h.onBody=()=>Conversation.markUnread(10,5);
  const result=await getConversationDetail(10,{userId:5});
  expect(result).toMatchObject({readEpoch:'0',readAcknowledged:false});expect(readState().forced_unread).toBe(1);expect(unread()).toBe(1);
 });
 it('does not acknowledge preview-only content',async()=>{
  inbound(1);h.body=[{id:1,channel:'email',direction:'inbound'}];
  const result=await getConversationDetail(10,{userId:5,markRead:false});
  expect(result).toMatchObject({readEpoch:'0',readAcknowledged:false});expect(readState()).toBeUndefined();
 });
 it('uses the largest returned inbound SMS source ID and never reads its linked ticket',async()=>{
  h.db.raw.exec(`UPDATE communication_conversations SET channel='sms',external_thread_id='line-a',support_ticket_id=77 WHERE id=10;
   INSERT INTO message_logs VALUES(101,2,'line-a','INBOUND','${at}'),(102,2,'line-a','INBOUND','${at}'),(103,2,'line-a','INBOUND','${at}');`);
  h.hydrated=[{id:'sms-log-102',channel:'sms',direction:'inbound'},{id:'sms-log-101',channel:'sms',direction:'inbound'}];
  const result=await getConversationDetail(10,{userId:5});
  expect(result.readAcknowledged).toBe(true);expect(readState().last_read_sms_message_id).toBe(102);expect(unread()).toBe(1);
  expect(h.db.raw.prepare('SELECT COUNT(*) n FROM support_ticket_reads').get().n).toBe(0);
 });
 it('bounds canonical email by returned ticket message IDs, never its newer revision or mirror ID',async()=>{
  h.db.raw.exec(`INSERT INTO support_tickets VALUES(77,2,'email',NULL,'${at}','open',6);
   UPDATE communication_conversations SET support_ticket_id=77 WHERE id=10;
   INSERT INTO support_ticket_messages VALUES(101,77,6,0,'${at}'),(102,77,6,0,'${at}');`);
  inbound(1001,10,101);inbound(1002,10,102);
  h.body=[{id:1001,support_ticket_message_id:101,channel:'email',direction:'inbound'}];
  const result=await getConversationDetail(10,{userId:5});
  expect(result).toMatchObject({readAcknowledged:true,ticketThreadRevision:102});
  expect(h.db.raw.prepare('SELECT last_read_message_id FROM support_ticket_reads').get().last_read_message_id).toBe(101);
  expect(readState().last_read_message_id).toBe(1001);expect(unread()).toBe(1);
 });
 it('passes the received epoch and SMS body ID through PATCH without clearing a newer manual unread',async()=>{
  h.db.raw.exec(`UPDATE communication_conversations SET channel='sms',external_thread_id='line-a' WHERE id=10;INSERT INTO message_logs VALUES(101,2,'line-a','INBOUND','${at}');`);
  await Conversation.markUnread(10,5);
  const result=await updateConversation(10,{markRead:true,smsMessageLogId:101,observedReadEpoch:'0'},{userId:5});
  expect(result).toMatchObject({readAcknowledged:false,readEpoch:'1'});expect(readState().forced_unread).toBe(1);
 });
});

describe('real chat controller read/unread transaction boundary',()=>{
 beforeEach(()=>h.db.raw.exec(`INSERT INTO chat_messages VALUES(1,9,6,NULL,'${at}'),(2,9,5,NULL,'${at}'),(3,9,6,NULL,'${at}'),(8,12,6,NULL,'${at}');`));
 it('requires a version for a body-bound receipt while retaining the ID-less explicit Mark read command',async()=>{
  const oldReader=await invoke(chatMarkRead,{lastReadMessageId:3});
  expect(oldReader.next).toHaveBeenCalledWith(expect.objectContaining({status:409}));
  expect(h.db.calls).toEqual([]);
  const explicit=await invoke(chatMarkRead);
  expect(explicit.next).not.toHaveBeenCalled();
  expect(explicit.data).toMatchObject({readAcknowledged:true,readThroughMessageId:3,readEpoch:'0'});
 });
 it('preserves explicit unread after an older body acknowledgment and exposes the applied result',async()=>{
  const read=await invoke(chatMarkRead,{lastReadMessageId:3,observedReadEpoch:'0'});expect(read.next).not.toHaveBeenCalled();expect(read.data.readAcknowledged).toBe(true);
  const marked=await invoke(chatMarkUnread);expect(marked.next).not.toHaveBeenCalled();expect(marked.data).toMatchObject({unread:true,readEpoch:'1'});
  const stale=await invoke(chatMarkRead,{lastReadMessageId:3,observedReadEpoch:'0'});expect(stale.next).not.toHaveBeenCalled();expect(stale.data).toMatchObject({readAcknowledged:false,readEpoch:'1'});
  expect(h.db.raw.prepare('SELECT last_read_message_id,forced_unread FROM chat_thread_reads WHERE thread_id=9 AND user_id=5').get()).toEqual({last_read_message_id:2,forced_unread:1});
 });
 it('rejects another thread watermark or hidden message, and rolls back the first epoch row',async()=>{
  h.db.raw.exec('INSERT INTO chat_message_deletes(message_id,user_id) VALUES(3,5)');
  for(const id of [8,3]){const result=await invoke(chatMarkRead,{lastReadMessageId:id,observedReadEpoch:'0'});expect(result.next).toHaveBeenCalledWith(expect.objectContaining({status:409}));}
  expect(h.db.raw.prepare('SELECT COUNT(*) n FROM chat_thread_reads').get().n).toBe(0);
  expect(await captureReadEpoch(5)).toBe('0');
 });
 it('performs exact current access before opening the read transaction and retains device restrictions',async()=>{
  h.threadAccess.mockRejectedValue(Object.assign(new Error('Access revoked'),{status:403}));
  const result=await invoke(chatMarkRead,{lastReadMessageId:3,observedReadEpoch:'0'},{quickView:{mobileDeviceSessionId:9}});
  expect(result.next).toHaveBeenCalledWith(expect.objectContaining({status:403}));
  expect(h.threadAccess).toHaveBeenCalledWith(5,9,{requireActiveAgency:true});
  expect(h.db.calls).toEqual([]);expect(h.messageAccess).not.toHaveBeenCalled();
 });
});

describe('real personal deletion controllers preserve unrelated unread messages',()=>{
 beforeEach(()=>{
  h.db.raw.exec(`ALTER TABLE chat_messages ADD COLUMN body TEXT DEFAULT 'Example message';
   INSERT INTO chat_messages(id,thread_id,sender_user_id,parent_message_id,created_at) VALUES
    (1,9,6,NULL,'${at}'),(2,9,5,NULL,'${at}'),(3,9,6,NULL,'${at}'),(8,12,6,NULL,'${at}');
   INSERT INTO chat_thread_reads VALUES(9,5,0,'${at}',0),(9,6,0,'${at}',0);
   INSERT INTO chat_message_views VALUES(2,5),(3,6);
   CREATE TABLE notifications(user_id INTEGER,type TEXT,related_entity_type TEXT,related_entity_id INTEGER,message TEXT);
   INSERT INTO notifications VALUES(5,'chat_message','chat_thread',9,'Example Sender: Example message'),(6,'chat_message','chat_thread',9,'Example Sender: Example message');`);
  vi.spyOn(User,'findById').mockResolvedValue({first_name:'Example',last_name:'Sender'});
 });
 const unreadChatIds=userId=>h.db.raw.prepare(`SELECT m.id FROM chat_messages m WHERE m.thread_id=9
  AND ${chatUnreadPredicate({userId})} AND NOT EXISTS(SELECT 1 FROM chat_message_deletes d WHERE d.message_id=m.id AND d.user_id=${userId}) ORDER BY m.id`).all().map(row=>row.id);
 const unchangedPersonalState=()=>({
  reads:h.db.raw.prepare('SELECT * FROM chat_thread_reads ORDER BY user_id').all(),
  views:h.db.raw.prepare('SELECT * FROM chat_message_views ORDER BY message_id,user_id').all()
 });
 it('deleting the highest message leaves an earlier incoming message unread and does not advance either receipt',async()=>{
  const before=unchangedPersonalState();expect(unreadChatIds(5)).toEqual([1,3]);
  const result=await invoke(deleteForMe,{}, {params:{threadId:'9',messageId:'3'}});
  expect(result.next).not.toHaveBeenCalled();expect(result.data).toEqual({ok:true});
  expect(unreadChatIds(5)).toEqual([1]);expect(unreadChatIds(6)).toEqual([2]);
  expect(unchangedPersonalState()).toEqual(before);
  expect(h.db.raw.prepare('SELECT message_id,user_id FROM chat_message_deletes').all()).toEqual([{message_id:3,user_id:5}]);
  expect(h.db.raw.prepare('SELECT user_id FROM notifications').all()).toEqual([{user_id:6}]);
  expect(h.db.raw.prepare('SELECT COUNT(*) n FROM conversa_user_read_epochs').get().n).toBe(0);
 });
 it('bulk deletion is confined to this actor and thread without reading or deleting lower unopened messages',async()=>{
  const before=unchangedPersonalState();
  const result=await invoke(bulkDeleteForMe,{messageIds:[2,3,8,3]});
  expect(result.next).not.toHaveBeenCalled();expect(result.data).toEqual({ok:true,deletedCount:2});
  expect(unreadChatIds(5)).toEqual([1]);expect(unreadChatIds(6)).toEqual([2]);
  expect(unchangedPersonalState()).toEqual(before);
  expect(h.db.raw.prepare('SELECT message_id,user_id FROM chat_message_deletes ORDER BY message_id').all()).toEqual([{message_id:2,user_id:5},{message_id:3,user_id:5}]);
  expect(h.db.raw.prepare('SELECT id FROM chat_messages ORDER BY id').all()).toEqual([{id:1},{id:2},{id:3},{id:8}]);
  expect(h.db.raw.prepare('SELECT COUNT(*) n FROM conversa_user_read_epochs').get().n).toBe(0);
 });
});
