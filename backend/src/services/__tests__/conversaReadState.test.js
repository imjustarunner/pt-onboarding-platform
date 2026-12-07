import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
vi.mock('../../config/database.js',()=>({default:{},onTableWrite:vi.fn()}));
import {messageAfterReadSql,chatUnreadPredicate,markCommunicationReadThrough,readMessageId,visibleCommunicationReadPosition} from '../conversaReadState.service.js';
import {markSupportTicketRead,ticketUnreadSql} from '../supportTicketRead.service.js';
import {personalConversationUnreadSql} from '../groupEmailConversationPolicy.js';
import {authoritativeConversationTicketSql} from '../conversationTicketPolicy.js';
import {conversaSqlite} from './helpers/conversaSqlite.js';
import {captureReadEpoch,markUnreadEpoch,withReadEpoch,readEpochValue} from '../conversaReadEpoch.service.js';
import {markSmsReadPosition,visibleSmsReadPosition} from '../conversaSmsReadState.service.js';
import CommunicationConversation from '../../models/CommunicationConversation.model.js';

let db;
const when='2026-12-06 10:00:00';
beforeEach(()=>{
 db=conversaSqlite(`
 CREATE TABLE communication_messages(id INTEGER PRIMARY KEY,conversation_id INTEGER,sent_at TEXT,created_at TEXT,send_status TEXT,direction TEXT DEFAULT 'inbound',is_internal_note INTEGER DEFAULT 0,support_ticket_message_id INTEGER);
 CREATE TABLE communication_conversation_reads(conversation_id INTEGER,user_id INTEGER,last_read_at TEXT,forced_unread INTEGER DEFAULT 0,last_read_message_id INTEGER,last_read_sms_message_id INTEGER,PRIMARY KEY(conversation_id,user_id));
 CREATE TABLE communication_conversations(id INTEGER PRIMARY KEY,agency_id INTEGER,channel TEXT DEFAULT 'email',status TEXT,owner_user_id INTEGER,support_ticket_id INTEGER,last_message_at TEXT,created_at TEXT,external_thread_id TEXT);
 CREATE TABLE support_tickets(id INTEGER PRIMARY KEY,agency_id INTEGER,created_at TEXT,status TEXT,claimed_by_user_id INTEGER,source_channel TEXT DEFAULT 'email');
 CREATE TABLE support_ticket_messages(id INTEGER PRIMARY KEY,ticket_id INTEGER,author_user_id INTEGER,is_deleted INTEGER DEFAULT 0,created_at TEXT);
 CREATE TABLE support_ticket_reads(ticket_id INTEGER,user_id INTEGER,last_read_at TEXT,forced_unread INTEGER DEFAULT 0,last_read_message_id INTEGER,PRIMARY KEY(ticket_id,user_id));
 CREATE TABLE message_logs(id INTEGER PRIMARY KEY,agency_id INTEGER,sms_thread_key TEXT,direction TEXT,created_at TEXT);
 CREATE TABLE chat_messages(id INTEGER PRIMARY KEY,thread_id INTEGER,sender_user_id INTEGER,created_at TEXT);
 CREATE TABLE chat_thread_reads(thread_id INTEGER,user_id INTEGER,last_read_message_id INTEGER,last_read_at TEXT,forced_unread INTEGER DEFAULT 0,PRIMARY KEY(thread_id,user_id));
 CREATE TABLE chat_message_views(message_id INTEGER,user_id INTEGER,PRIMARY KEY(message_id,user_id));
 CREATE TABLE conversa_user_read_epochs(user_id INTEGER PRIMARY KEY,epoch INTEGER NOT NULL DEFAULT 0,updated_at TEXT DEFAULT CURRENT_TIMESTAMP);
 INSERT INTO communication_conversations(id,agency_id,status,owner_user_id,last_message_at,created_at) VALUES(10,2,'needs_reply',5,'${when}','${when}'),(20,2,'resolved',6,'${when}','${when}');
 `);
});
afterEach(()=>db.close());
function incoming(id,conversation=10,extra={}){
 const values={sent_at:when,created_at:when,send_status:'received',direction:'inbound',is_internal_note:0,support_ticket_message_id:null,...extra};
 db.raw.prepare('INSERT INTO communication_messages(id,conversation_id,sent_at,created_at,send_status,direction,is_internal_note,support_ticket_message_id) VALUES(?,?,?,?,?,?,?,?)')
 .run(id,conversation,values.sent_at,values.created_at,values.send_status,values.direction,values.is_internal_note,values.support_ticket_message_id);
}
function nativeUnread(user=5,conversation=10){return db.raw.prepare(`SELECT m.id FROM communication_messages m
 LEFT JOIN communication_conversation_reads r ON r.conversation_id=m.conversation_id AND r.user_id=?
 WHERE m.conversation_id=? AND m.direction='inbound' AND m.is_internal_note=0 AND m.send_status NOT IN('cancelled','preparing') AND ${messageAfterReadSql()} ORDER BY m.id`).all(user,conversation).map(row=>row.id);}
function personalUnread(conversation,user=5,{mobile=false}={}){
 const sql=mobile?`SELECT ${personalConversationUnreadSql(user,{ticketAlias:null})} AS unread FROM communication_conversations c WHERE c.id=?`
  :`SELECT ${personalConversationUnreadSql(user)} AS unread FROM communication_conversations c LEFT JOIN support_tickets t ON t.id=c.support_ticket_id AND ${authoritativeConversationTicketSql()} WHERE c.id=?`;
 return Number(db.raw.prepare(db.translate(sql)).get(conversation).unread);
}
function ticketFixture({source='email'}={}){
 db.raw.prepare('INSERT INTO support_tickets(id,agency_id,created_at,status,claimed_by_user_id,source_channel) VALUES(101,2,?,?,?,?)').run(when,'open',9,source);
 db.raw.prepare('UPDATE communication_conversations SET support_ticket_id=101 WHERE id IN (10,20)').run();
 db.raw.prepare('INSERT INTO support_ticket_messages(id,ticket_id,author_user_id,created_at) VALUES(1001,101,9,?)').run(when);
 incoming(1,10,{support_ticket_message_id:1001});incoming(2,20,{support_ticket_message_id:1001});
}
function ticketUnread(user=5){return Number(db.raw.prepare(`SELECT ${ticketUnreadSql(user)} AS unread FROM support_tickets t WHERE t.id=101`).get().unread);}

describe('personal read positions execute against SQL',()=>{
 it('keeps a new inbound arriving in the same second unread after acknowledging the returned body',async()=>{
  incoming(1);incoming(2);expect(visibleCommunicationReadPosition([{id:1,send_status:'received'}])).toBe(1);
  await markCommunicationReadThrough({conversationId:10,userId:5,messageId:1},db);
  expect(nativeUnread()).toEqual([2]);expect(personalUnread(10)).toBe(1);
 });
 it('keeps receipts personal and monotonic across out-of-order read positions',async()=>{
  incoming(1);incoming(2);incoming(3);
  await markCommunicationReadThrough({conversationId:10,userId:5,messageId:2},db);
  await markCommunicationReadThrough({conversationId:10,userId:5,messageId:1},db);
  expect(nativeUnread(5)).toEqual([3]);expect(nativeUnread(6)).toEqual([1,2,3]);
  expect(db.raw.prepare('SELECT last_read_message_id FROM communication_conversation_reads').get().last_read_message_id).toBe(2);
 });
 it('rejects another conversation, cancelled message and invisible preparing position before a receipt write',async()=>{
  incoming(1,20);incoming(2,10,{send_status:'cancelled'});incoming(3,10,{send_status:'preparing'});
  for(const messageId of [1,2,3])await expect(markCommunicationReadThrough({conversationId:10,userId:5,messageId},db)).rejects.toMatchObject({status:409});
  expect(db.raw.prepare('SELECT COUNT(*) n FROM communication_conversation_reads').get().n).toBe(0);
 });
 it('does not acknowledge any content for an empty returned body',async()=>{
  incoming(1);await markCommunicationReadThrough({conversationId:10,userId:5,messageId:0},db);
  expect(nativeUnread()).toEqual([1]);expect(db.calls).toEqual([]);
 });
 it('retains historical timestamp semantics until that user writes a bounded receipt',async()=>{
  incoming(1);incoming(2,10,{sent_at:'2026-12-06 10:00:01'});
  db.raw.prepare('INSERT INTO communication_conversation_reads(conversation_id,user_id,last_read_at,last_read_message_id) VALUES(10,5,?,NULL)').run(when);
  expect(nativeUnread()).toEqual([2]);
  await markCommunicationReadThrough({conversationId:10,userId:5,messageId:1},db);
  incoming(3,10,{sent_at:when});expect(nativeUnread()).toEqual([2,3]);
 });
 it('selects only visible valid positions and uses canonical ticket positions instead of mirror ids',()=>{
  const rows=[{id:4,support_ticket_message_id:50},{id:8,support_ticket_message_id:51,send_status:'preparing'},{id:6,support_ticket_message_id:49},{id:Number.MAX_SAFE_INTEGER+1},{id:7,send_status:'cancelled'}];
  expect(visibleCommunicationReadPosition(rows)).toBe(6);expect(visibleCommunicationReadPosition(rows,{ticket:true})).toBe(50);
  expect(()=>readMessageId('9 OR 1=1')).toThrow();expect(()=>messageAfterReadSql({messageAlias:'m;DELETE'})).toThrow();
 });
});

describe('chat row and aggregate view parity',()=>{
 beforeEach(()=>db.raw.exec(`INSERT INTO chat_messages VALUES(1,9,6,'${when}'),(2,9,5,'${when}'),(3,9,6,'${when}'),(4,9,6,'${when}');`));
 const unread=(user,joined)=>{
  const predicate=chatUnreadPredicate({userId:user,...(joined?{readAlias:'r'}:{})});
  return db.raw.prepare(`SELECT m.id FROM chat_messages m ${joined?'LEFT JOIN chat_thread_reads r ON r.thread_id=m.thread_id AND r.user_id='+user:''} WHERE m.thread_id=9 AND ${predicate} ORDER BY m.id`).all().map(row=>row.id);
 };
 it('uses identical personal positions and exact views in both aggregate and joined-row forms',()=>{
  db.raw.exec(`INSERT INTO chat_thread_reads VALUES(9,5,1,'${when}',0);INSERT INTO chat_message_views VALUES(3,5);`);
  expect(unread(5,true)).toEqual([4]);expect(unread(5,false)).toEqual([4]);
  expect(unread(7,true)).toEqual([1,2,3,4]);expect(unread(7,false)).toEqual([1,2,3,4]);
 });
 it('does not count an own send as unread or let another user view satisfy my receipt',()=>{
  db.raw.exec('INSERT INTO chat_message_views VALUES(1,6);');
  expect(unread(5,false)).toEqual([1,3,4]);expect(unread(5,true)).toEqual([1,3,4]);
 });
 it('honors explicit unread beyond its rewound position even when an older body-view receipt arrives late',()=>{
  db.raw.exec(`INSERT INTO chat_thread_reads VALUES(9,5,3,'${when}',1);INSERT INTO chat_message_views VALUES(4,5);`);
  expect(unread(5,true)).toEqual([4]);expect(unread(5,false)).toEqual([4]);
 });
});

describe('manual unread epoch orders delayed receipts transactionally',()=>{
 let provider,connection;
 beforeEach(()=>{
  connection={execute:db.execute,beginTransaction:vi.fn(async()=>db.raw.exec('BEGIN IMMEDIATE')),
   commit:vi.fn(async()=>db.raw.exec('COMMIT')),rollback:vi.fn(async()=>db.raw.exec('ROLLBACK')),release:vi.fn()};
  provider={execute:db.execute,getConnection:vi.fn(async()=>connection)};
 });
 const receipt=(position,epoch,userId=5)=>withReadEpoch(userId,epoch,conn=>markCommunicationReadThrough({conversationId:10,userId,messageId:position},conn),provider);
 const nativeUnreadCommand=userId=>markUnreadEpoch(userId,async conn=>conn.execute(`INSERT INTO communication_conversation_reads(conversation_id,user_id,last_read_at,forced_unread,last_read_message_id)
  VALUES(10,?,NULL,1,0) ON DUPLICATE KEY UPDATE forced_unread=1`,[userId]),provider);
 it('does not write during capture and allows independent read acknowledgments in the same epoch',async()=>{
  incoming(1);incoming(2);expect(await captureReadEpoch(5,provider)).toBe('0');
  expect(db.raw.prepare('SELECT COUNT(*) n FROM conversa_user_read_epochs').get().n).toBe(0);
  expect(await receipt(1,'0')).toMatchObject({applied:true,readEpoch:'0'});expect(await receipt(2,'0')).toMatchObject({applied:true,readEpoch:'0'});
  expect(nativeUnread()).toEqual([]);expect(await captureReadEpoch(5,provider)).toBe('0');
 });
 it('rejects a delayed same-position native receipt after a manual unread without undoing it',async()=>{
  incoming(1);const observed=await captureReadEpoch(5,provider);await receipt(1,observed);
  expect(await nativeUnreadCommand(5)).toMatchObject({applied:true,readEpoch:'1'});
  const result=await receipt(1,observed);expect(result).toEqual({applied:false,stale:true,readEpoch:'1'});
  expect(personalUnread(10)).toBe(1);expect(db.raw.prepare('SELECT forced_unread FROM communication_conversation_reads WHERE user_id=5').get().forced_unread).toBe(1);
  expect(await receipt(1,await captureReadEpoch(5,provider))).toMatchObject({applied:true,readEpoch:'1'});expect(personalUnread(10)).toBe(0);
 });
 it('rejects a delayed canonical-ticket receipt while preserving explicit unread and mirror parity',async()=>{
  ticketFixture();const observed=await captureReadEpoch(5,provider);
  await withReadEpoch(5,observed,conn=>markSupportTicketRead({ticketId:101,userId:5,messageId:1001},conn),provider);
  await markUnreadEpoch(5,conn=>markSupportTicketRead({ticketId:101,userId:5,messageId:1001,unread:true},conn),provider);
  const stale=await withReadEpoch(5,observed,conn=>markSupportTicketRead({ticketId:101,userId:5,messageId:1001},conn),provider);
  expect(stale.applied).toBe(false);expect(ticketUnread()).toBe(1);expect(personalUnread(10)).toBe(1);expect(personalUnread(20,5,{mobile:true})).toBe(1);
 });
 it('orders a manual unread after a completed read and isolates a different reader epoch',async()=>{
  incoming(1);await receipt(1,'0');await nativeUnreadCommand(5);
  expect(await captureReadEpoch(5,provider)).toBe('1');expect(await captureReadEpoch(6,provider)).toBe('0');
  expect(await receipt(1,'0',6)).toMatchObject({applied:true,readEpoch:'0'});expect(personalUnread(10,5)).toBe(1);expect(personalUnread(10,6)).toBe(0);
 });
 it('rolls back both the epoch and state if manual unread cannot complete',async()=>{
  incoming(1);await receipt(1,'0');const failure=Error('synthetic unread write failure');
  await expect(markUnreadEpoch(5,async conn=>{
   await conn.execute('UPDATE communication_conversation_reads SET forced_unread=1 WHERE conversation_id=10 AND user_id=5');throw failure;
  },provider)).rejects.toBe(failure);
  expect(await captureReadEpoch(5,provider)).toBe('0');expect(personalUnread(10)).toBe(0);expect(connection.rollback).toHaveBeenCalledOnce();
 });
 it('rolls back a partial receipt and never reruns its callback on failure',async()=>{
  incoming(1);const work=vi.fn(async conn=>{await markCommunicationReadThrough({conversationId:10,userId:5,messageId:1},conn);throw Error('synthetic second write failure');});
  await expect(withReadEpoch(5,'0',work,provider)).rejects.toThrow('synthetic second write failure');
  expect(work).toHaveBeenCalledOnce();expect(nativeUnread()).toEqual([1]);expect(connection.rollback).toHaveBeenCalledOnce();expect(connection.release).toHaveBeenCalledOnce();
 });
 it('does not invoke a stale callback and releases its transaction connection',async()=>{
  await nativeUnreadCommand(5);const work=vi.fn();const result=await withReadEpoch(5,'0',work,provider);
  expect(result).toEqual({applied:false,stale:true,readEpoch:'1'});expect(work).not.toHaveBeenCalled();expect(connection.commit).toHaveBeenCalledTimes(2);expect(connection.release).toHaveBeenCalledTimes(2);
 });
 it('allows an explicit legacy Mark read while rejecting null or malformed observed tokens',async()=>{
  incoming(1);await nativeUnreadCommand(5);expect(await receipt(1,undefined)).toMatchObject({applied:true,readEpoch:'1'});expect(personalUnread(10)).toBe(0);
  for(const value of [null,'',-1,'1.0','1 OR 1=1',{},Number.MAX_SAFE_INTEGER+1])await expect(withReadEpoch(5,value,()=>{},provider)).rejects.toMatchObject({status:400});
  expect(readEpochValue('18446744073709551615')).toBe('18446744073709551615');expect(()=>readEpochValue('18446744073709551616')).toThrow();
 });
 it('requires a transaction provider rather than committing a caller-owned active transaction',async()=>{
  await expect(withReadEpoch(5,'0',()=>{},connection)).rejects.toMatchObject({status:500,code:'CONVERSA_READ_TRANSACTION_REQUIRED'});
  expect(connection.beginTransaction).not.toHaveBeenCalled();
 });
});

describe('canonical email read authority',()=>{
 it('keeps same-second canonical arrivals unread in desktop and mobile regardless of mirror receipt state',async()=>{
  ticketFixture();
  db.raw.prepare('INSERT INTO support_ticket_messages VALUES(1002,101,NULL,0,?)').run(when);
  incoming(3,10,{support_ticket_message_id:1002});incoming(4,20,{support_ticket_message_id:1002});
  await markSupportTicketRead({ticketId:101,userId:5,messageId:1001,readBefore:new Date('2026-12-06T10:00:00Z')},db);
  expect(ticketUnread()).toBe(1);expect(personalUnread(10)).toBe(1);expect(personalUnread(20,5,{mobile:true})).toBe(1);
  expect(db.raw.prepare('SELECT last_read_message_id FROM communication_conversation_reads WHERE conversation_id=10 AND user_id=5').get().last_read_message_id).toBe(1);
  expect(db.calls.some(([sql])=>sql.startsWith('SELECT MAX(id)'))).toBe(false);
 });
 it('never marks another reader or another thread read and never resolves or takes ownership',async()=>{
  ticketFixture();await markSupportTicketRead({ticketId:101,userId:5,messageId:1001},db);
  expect(ticketUnread(5)).toBe(0);expect(ticketUnread(6)).toBe(1);
  expect(db.raw.prepare('SELECT status,claimed_by_user_id FROM support_tickets WHERE id=101').get()).toEqual({status:'open',claimed_by_user_id:9});
  expect(db.raw.prepare('SELECT status,owner_user_id FROM communication_conversations WHERE id=10').get()).toEqual({status:'needs_reply',owner_user_id:5});
  db.raw.prepare('INSERT INTO support_ticket_messages VALUES(1003,202,8,0,?)').run(when);
  await expect(markSupportTicketRead({ticketId:101,userId:7,messageId:1003},db)).rejects.toMatchObject({status:409});
  expect(db.raw.prepare('SELECT COUNT(*) n FROM support_ticket_reads WHERE user_id=7').get().n).toBe(0);
 });
 it('does not couple read state to work status or assignment',async()=>{
  ticketFixture();expect(ticketUnread()).toBe(1);db.raw.exec("UPDATE support_tickets SET status='closed',claimed_by_user_id=5 WHERE id=101");expect(ticketUnread()).toBe(1);
  await markSupportTicketRead({ticketId:101,userId:5,messageId:1001},db);expect(ticketUnread()).toBe(0);
  db.raw.exec("UPDATE support_tickets SET status='open',claimed_by_user_id=NULL WHERE id=101");expect(ticketUnread()).toBe(0);
  await markSupportTicketRead({ticketId:101,userId:5,unread:true,messageId:1001},db);expect(ticketUnread()).toBe(1);
 });
 it('does not let related legacy app work mark its separate email conversation read',async()=>{
  ticketFixture({source:'app'});await markSupportTicketRead({ticketId:101,userId:5,messageId:1001},db);
  expect(db.raw.prepare('SELECT COUNT(*) n FROM communication_conversation_reads').get().n).toBe(0);
  expect(personalUnread(10)).toBe(1);expect(personalUnread(10,5,{mobile:true})).toBe(1);
 });
 it('preserves legacy timestamp receipts, and ignores deleted or own canonical messages',()=>{
  ticketFixture();db.raw.prepare('INSERT INTO support_ticket_reads VALUES(101,5,?,0,NULL)').run(when);expect(ticketUnread()).toBe(0);
  db.raw.prepare('UPDATE support_ticket_reads SET last_read_message_id=1001 WHERE ticket_id=101 AND user_id=5').run();
  db.raw.prepare('INSERT INTO support_ticket_messages VALUES(1002,101,5,0,?),(1003,101,9,1,?)').run(when,when);expect(ticketUnread()).toBe(0);
  db.raw.prepare('INSERT INTO support_ticket_messages VALUES(1004,101,9,0,?)').run(when);expect(ticketUnread()).toBe(1);
 });
});

describe('bounded SMS reads use exact source positions in every personal inbox',()=>{
 let provider;
 beforeEach(()=>{
  db.raw.exec(`UPDATE communication_conversations SET channel='sms',external_thread_id='line-a' WHERE id=10;
    UPDATE communication_conversations SET channel='sms',external_thread_id='line-b' WHERE id=20;`);
  const connection={execute:db.execute,beginTransaction:async()=>db.raw.exec('BEGIN IMMEDIATE'),
   commit:async()=>db.raw.exec('COMMIT'),rollback:async()=>db.raw.exec('ROLLBACK'),release:vi.fn()};
  provider={execute:db.execute,getConnection:async()=>connection};
 });
 const sms=(id,{agency=2,key='line-a',direction='INBOUND',at=when}={})=>
  db.raw.prepare('INSERT INTO message_logs VALUES(?,?,?,?,?)').run(id,agency,key,direction,at);
 const receipt=(id,epoch='0',user=5)=>CommunicationConversation.markSmsReadThrough(10,user,id,{observedReadEpoch:epoch},provider);
 const state=()=>db.raw.prepare('SELECT * FROM communication_conversation_reads WHERE conversation_id=10 AND user_id=5').get();
 it('keeps a same-second arrival after the fetched SMS body unread in desktop and mobile',async()=>{
  sms(101);const observed=await captureReadEpoch(5,provider),position=visibleSmsReadPosition([{id:'sms-log-101',direction:'inbound'}]);
  sms(102);expect(await receipt(position,observed)).toMatchObject({applied:true,value:{readThroughSmsMessageId:101}});
  expect(personalUnread(10)).toBe(1);expect(personalUnread(10,5,{mobile:true})).toBe(1);
  await receipt(102);expect(personalUnread(10)).toBe(0);expect(personalUnread(10,5,{mobile:true})).toBe(0);
  expect(personalUnread(10,6)).toBe(1);expect(state().last_read_sms_message_id).toBe(102);
 });
 it('selects the largest valid visible inbound ID regardless of same-second ordering',()=>{
  const body=[{id:'sms-log-102',direction:'inbound'},{id:'sms-log-101',direction:'inbound'},
   {id:'sms-log-500',direction:'outbound'},{id:'sms-log-600',direction:'inbound',is_internal_note:true},
   {id:'chat-999',direction:'inbound'},{meta:{messageLogId:'not-a-number'},direction:'inbound'},
   {meta:{messageLogId:Number.MAX_SAFE_INTEGER+1},direction:'inbound'}];
  expect(visibleSmsReadPosition(body)).toBe(102);
  expect(visibleSmsReadPosition([{meta:{messageLogId:103},direction:'INBOUND'}])).toBe(103);
 });
 it('rejects another tenant, another source thread, outbound and non-SMS source positions',async()=>{
  sms(101,{agency:3});sms(102,{key:'line-b'});sms(103,{direction:'OUTBOUND'});sms(104);
  for(const id of [101,102,103])await expect(receipt(id)).rejects.toMatchObject({status:409,code:'CONVERSA_SMS_READ_POSITION_UNAVAILABLE'});
  db.raw.exec("UPDATE communication_conversations SET channel='email' WHERE id=10");
  await expect(receipt(104)).rejects.toMatchObject({status:409});
  expect(state()).toBeUndefined();expect(db.raw.prepare('SELECT COUNT(*) n FROM conversa_user_read_epochs').get().n).toBe(0);
 });
 it('keeps source watermarks monotonic without affecting native message positions or other readers',async()=>{
  sms(101);sms(102);await receipt(102);await receipt(101);
  expect(state().last_read_sms_message_id).toBe(102);expect(state().last_read_message_id).toBeNull();
  expect(personalUnread(10,5)).toBe(0);expect(personalUnread(10,6)).toBe(1);
 });
 it('ignores a later own send and other tenant/source activity after the bounded read',async()=>{
  sms(101);await receipt(101);sms(102,{direction:'OUTBOUND'});sms(103,{agency:3});sms(104,{key:'line-b'});
  expect(personalUnread(10)).toBe(0);expect(personalUnread(10,5,{mobile:true})).toBe(0);expect(personalUnread(20)).toBe(1);
 });
 it('preserves legacy timestamps until the first bounded SMS receipt, then detects equal-time arrivals',async()=>{
  sms(101);sms(102,{at:'2026-12-06 10:00:01'});
  db.raw.prepare('INSERT INTO communication_conversation_reads(conversation_id,user_id,last_read_at) VALUES(10,5,?)').run(when);
  expect(personalUnread(10)).toBe(1);await receipt(102);sms(103,{at:'2026-12-06 10:00:01'});
  expect(personalUnread(10)).toBe(1);expect(state().last_read_sms_message_id).toBe(102);
 });
 it('does not let a delayed source receipt clear a newer manual unread command',async()=>{
  sms(101);await receipt(101);
  await markUnreadEpoch(5,conn=>conn.execute('UPDATE communication_conversation_reads SET forced_unread=1 WHERE conversation_id=10 AND user_id=5'),provider);
  expect(await receipt(101,'0')).toEqual({applied:false,stale:true,readEpoch:'1'});
  expect(state().forced_unread).toBe(1);expect(personalUnread(10)).toBe(1);expect(personalUnread(10,5,{mobile:true})).toBe(1);
  await receipt(101,await captureReadEpoch(5,provider));expect(state().forced_unread).toBe(0);expect(personalUnread(10)).toBe(0);
 });
 it('does not use a linked ticket receipt or work status as an SMS receipt',async()=>{
  sms(101);ticketFixture();await markSupportTicketRead({ticketId:101,userId:5,messageId:1001},db);
  expect(personalUnread(10)).toBe(1);expect(personalUnread(10,5,{mobile:true})).toBe(1);
  db.raw.exec("DELETE FROM communication_messages;UPDATE support_tickets SET status='closed',claimed_by_user_id=5 WHERE id=101;");
  await receipt(101);expect(personalUnread(10)).toBe(0);
  expect(db.raw.prepare('SELECT status,claimed_by_user_id FROM support_tickets').get()).toEqual({status:'closed',claimed_by_user_id:5});
 });
 it('does not write a source position for an empty returned SMS body',async()=>{
  sms(101);await markSmsReadPosition({conversationId:10,userId:5,messageLogId:0},db);
  expect(state()).toBeUndefined();expect(personalUnread(10)).toBe(1);
 });
});
