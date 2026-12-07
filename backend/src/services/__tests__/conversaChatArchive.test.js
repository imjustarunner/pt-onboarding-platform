import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
const m=vi.hoisted(()=>({execute:vi.fn(),authorize:vi.fn(),accessFilter:vi.fn(),readContent:vi.fn()}));
vi.mock('../../config/database.js',()=>({default:{execute:(...args)=>m.execute(...args)}}));
vi.mock('../chatEncryption.service.js',()=>({readChatMessageContent:(...args)=>m.readContent(...args)}));
vi.mock('../../controllers/chat.controller.js',()=>({assertThreadAccess:m.authorize}));
vi.mock('../chatResourceAccess.service.js',()=>({currentChatCollectionFilterSql:(...args)=>m.accessFilter(...args)}));
import {personalChatArchiveSql,setPersonalChatArchive,listPersonalChatArchive} from '../conversaChatArchive.service.js';
import {chatCollectionFilterSql} from '../chatCurrentAccessPolicy.js';
import {getPersonalChatArchive,postPersonalChatArchive} from '../../controllers/conversaChatArchive.controller.js';
import {conversaSqlite} from './helpers/conversaSqlite.js';

let db;
const when='2026-12-06 10:00:00';
beforeEach(()=>{
 vi.resetAllMocks();
 db=conversaSqlite(`
 CREATE TABLE agencies(id INTEGER PRIMARY KEY,name TEXT,is_active INTEGER DEFAULT 1,is_archived INTEGER DEFAULT 0);
 CREATE TABLE users(id INTEGER PRIMARY KEY,first_name TEXT,last_name TEXT,role TEXT DEFAULT 'staff',is_active INTEGER DEFAULT 1,is_archived INTEGER DEFAULT 0,is_assistant_account INTEGER DEFAULT 0,status TEXT DEFAULT 'ACTIVE');
 CREATE TABLE user_agencies(user_id INTEGER,agency_id INTEGER,is_active INTEGER DEFAULT 1);
 CREATE TABLE organization_affiliations(organization_id INTEGER,agency_id INTEGER,is_active INTEGER);
 CREATE TABLE agency_schools(school_organization_id INTEGER,agency_id INTEGER,is_active INTEGER);
 CREATE TABLE chat_threads(id INTEGER PRIMARY KEY,agency_id INTEGER,organization_id INTEGER,thread_type TEXT DEFAULT 'direct',message_channel TEXT DEFAULT 'internal',client_id INTEGER,company_event_id INTEGER,name TEXT);
 CREATE TABLE family_shared_conversations(thread_id INTEGER);CREATE TABLE dependent_portal_threads(thread_id INTEGER);CREATE TABLE dependent_private_conversations(thread_id INTEGER);
 CREATE TABLE chat_messages(id INTEGER PRIMARY KEY,thread_id INTEGER,sender_user_id INTEGER,body TEXT,body_ciphertext TEXT,body_iv TEXT,body_auth_tag TEXT,encryption_key_id TEXT,parent_message_id INTEGER,created_at TEXT);
 CREATE TABLE chat_message_deletes(message_id INTEGER,user_id INTEGER,PRIMARY KEY(message_id,user_id));
 CREATE TABLE chat_thread_deletes(thread_id INTEGER,user_id INTEGER,deleted_at TEXT,PRIMARY KEY(thread_id,user_id));
 CREATE TABLE chat_thread_participants(thread_id INTEGER,user_id INTEGER,PRIMARY KEY(thread_id,user_id));
 CREATE TABLE mobile_message_archives(user_id INTEGER,source_kind TEXT,source_id INTEGER,archived_at TEXT DEFAULT CURRENT_TIMESTAMP,last_message_id INTEGER,PRIMARY KEY(user_id,source_kind,source_id));
 INSERT INTO agencies VALUES(2,'Synthetic agency',1,0),(3,'Other agency',1,0);
 INSERT INTO users(id,first_name,last_name) VALUES(5,'Reader','One'),(6,'Reader','Two');
 INSERT INTO user_agencies VALUES(5,2,1),(6,2,1);
 INSERT INTO chat_threads(id,agency_id,name) VALUES(9,2,'General'),(10,2,'Another thread'),(12,3,'Other agency');
 INSERT INTO chat_thread_participants VALUES(9,5),(9,6),(10,5),(10,6),(12,5),(12,6);
 `);
 m.execute.mockImplementation((...args)=>db.execute(...args));
 m.accessFilter.mockImplementation(async(userId,_alias,options)=>chatCollectionFilterSql({userId,...options}));
 m.readContent.mockImplementation(row=>({body:row.body||''}));m.authorize.mockResolvedValue(undefined);
});
afterEach(()=>db.close());
const message=(id,{thread=9,sender=6,body=`Message ${id}`,at=when,parent=null}={})=>db.raw.prepare('INSERT INTO chat_messages(id,thread_id,sender_user_id,body,created_at,parent_message_id) VALUES(?,?,?,?,?,?)').run(id,thread,sender,body,at,parent);
const archive=(user=5,thread=9,messageId=1)=>setPersonalChatArchive({userId:user,threadId:thread,messageId},db);
const state=(user=5,thread=9)=>Number(db.raw.prepare(`SELECT ${personalChatArchiveSql({userId:user})} AS archived FROM chat_threads t WHERE t.id=?`).get(thread).archived);
const list=(input={},options={})=>listPersonalChatArchive({userId:5,...input},{db,accessFilter:m.accessFilter,readContent:m.readContent,...options});

describe('personal archives execute production predicates',()=>{
 it('isolates archive and restore from the other reader and preserves messages and participants',async()=>{
  message(1);expect(await archive()).toMatchObject({archived:true});expect(state(5)).toBe(1);expect(state(6)).toBe(0);
  await archive(6);await setPersonalChatArchive({userId:5,threadId:9,archived:false},db);
  expect(state(5)).toBe(0);expect(state(6)).toBe(1);
  expect(db.raw.prepare('SELECT COUNT(*) n FROM chat_messages').get().n).toBe(1);expect(db.raw.prepare('SELECT COUNT(*) n FROM chat_thread_participants WHERE thread_id=9').get().n).toBe(2);
 });
 it('wakes only the reader receiving a new message, including a same-second arrival',async()=>{
  message(1);await archive(5);await archive(6);message(2,{sender:5});
  expect(state(5)).toBe(1);expect(state(6)).toBe(0);
  message(3,{sender:6});expect(state(5)).toBe(0);
 });
 it('does not wake from a message hidden from that user',async()=>{
  message(1);await archive();message(2);db.raw.exec('INSERT INTO chat_message_deletes VALUES(2,5)');
  expect(state()).toBe(1);expect(await list()).toMatchObject({items:[{threadId:9,messageId:1,preview:'Message 1'}]});
 });
 it('rejects a position from another thread or a hidden message without changing any archive',async()=>{
  message(1);message(2,{thread:10});message(3);db.raw.exec('INSERT INTO chat_message_deletes VALUES(3,5)');
  for(const messageId of [2,3])await expect(archive(5,9,messageId)).rejects.toMatchObject({status:409});
  expect(db.raw.prepare('SELECT COUNT(*) n FROM mobile_message_archives').get().n).toBe(0);
 });
 it('does not lose incoming work arriving after the caller captured its visible archive position',async()=>{
  message(1);message(2);expect(await archive(5,9,1)).toMatchObject({archived:false,readThroughMessageId:1});
  expect(state()).toBe(0);
 });
 it('supports an empty conversation without treating a later first message as archived',async()=>{
  expect(await archive(5,9,0)).toMatchObject({archived:true});message(1);expect(state()).toBe(0);
 });
 it('uses a conservative timestamp fallback for legacy archives without inferring ids',()=>{
  message(1,{at:'2026-12-06 09:59:59'});db.raw.prepare("INSERT INTO mobile_message_archives VALUES(5,'chat',9,?,NULL)").run(when);
  expect(state()).toBe(1);message(2,{at:when});expect(state()).toBe(0);
 });
 it.each([
  "UPDATE chat_threads SET message_channel='secure',client_id=7 WHERE id=9",
  "UPDATE chat_threads SET thread_type='channel' WHERE id=9",
  "UPDATE chat_threads SET thread_type='group',company_event_id=99 WHERE id=9",
  'INSERT INTO family_shared_conversations VALUES(9)',
  'INSERT INTO dependent_private_conversations VALUES(9)'
 ])('preserves specialized conversation rules: %s',async setup=>{
  message(1);db.raw.exec(setup);await expect(archive()).rejects.toMatchObject({status:400});
  expect(db.raw.prepare('SELECT COUNT(*) n FROM mobile_message_archives').get().n).toBe(0);
 });
});

describe('authorized archive search and bounded pagination',()=>{
 it('uses current participant and tenant rights before decrypting previews',async()=>{
  message(1);message(2,{thread:12,body:'Do not decrypt another agency'});await archive(5,9,1);await archive(5,12,2);
  expect((await list()).items.map(row=>row.threadId)).toEqual([9]);expect(m.readContent.mock.calls.map(([row])=>row.thread_id)).toEqual([9]);
  db.raw.exec('UPDATE user_agencies SET is_active=0 WHERE user_id=5 AND agency_id=2');m.readContent.mockClear();
  expect((await list()).items).toEqual([]);expect(m.readContent).not.toHaveBeenCalled();
 });
 it('rechecks participant membership and does not read a removed user archive',async()=>{
  message(1);await archive();db.raw.exec('DELETE FROM chat_thread_participants WHERE thread_id=9 AND user_id=5');
  expect((await list()).items).toEqual([]);expect(m.readContent).not.toHaveBeenCalled();
 });
 it('excludes private hidden history from text search',async()=>{
  message(1,{body:'Sensitive hidden term'});message(2,{body:'Visible text'});await archive(5,9,2);
  db.raw.exec('INSERT INTO chat_message_deletes VALUES(1,5)');
  expect((await list({query:'Sensitive'})).items).toEqual([]);expect(m.readContent.mock.calls.map(([row])=>row.message_id)).toEqual([2]);
 });
 it('honors the viewer thread-deletion cutoff while retaining another reader archive',async()=>{
  message(1);await archive(5);await archive(6);db.raw.prepare('INSERT INTO chat_thread_deletes VALUES(9,5,?)').run(when);
  expect((await list()).items).toEqual([]);expect((await list({userId:6})).items.map(row=>row.threadId)).toEqual([9]);
 });
 it('reports unavailable encryption as partial instead of successful empty content',async()=>{
  message(1);await archive();m.readContent.mockImplementation(()=>{throw Error('synthetic missing key');});
  expect(await list({query:'Message'})).toMatchObject({items:[],scanned:1,unavailable:1,partial:true,nextBeforeId:null});
  expect(await list()).toMatchObject({items:[{threadId:9,preview:''}],unavailable:1,partial:true});
 });
 it('continues searching bounded authorized history when the first page has no text matches',async()=>{
  for(let id=1;id<=205;id++)message(id,{body:id===1?'Needle in older history':'Unrelated text',parent:id===1?null:1});
  await archive(5,9,205);
  const first=await list({query:'needle'});expect(first).toMatchObject({items:[],scanned:200,partial:false,nextBeforeId:6,searchScope:'archived_message_history'});
  const next=await list({query:'needle',beforeId:first.nextBeforeId});expect(next).toMatchObject({items:[{threadId:9,messageId:1,rootMessageId:1}],scanned:5,nextBeforeId:null});
  expect(m.readContent).toHaveBeenCalledTimes(205);
 });
 it('keeps failures explicit and validates cursors/search size before access work',async()=>{
  await expect(list({query:'x'.repeat(201)})).rejects.toMatchObject({status:400});
  await expect(list({beforeId:'9 OR 1=1'})).rejects.toMatchObject({status:400});expect(m.accessFilter).not.toHaveBeenCalled();
  m.accessFilter.mockRejectedValue(Error('access store unavailable'));await expect(list()).rejects.toThrow('access store unavailable');expect(m.readContent).not.toHaveBeenCalled();
 });
});

describe('archive HTTP boundaries',()=>{
 const response=()=>({status:vi.fn().mockReturnThis(),json:vi.fn().mockReturnThis(),set:vi.fn().mockReturnThis()});
 it.each([
  {quickView:{}},{auricwellPreview:{}},{user:{id:5,demoMode:true}},{user:{id:5,isDemoPreview:true}},
  {user:{id:5,isOfficePreview:true}},{user:{id:5,mobileDevice:{id:1}}}
 ])('does not broaden a restricted session into multi-organization archive access: %j',async restriction=>{
  for(const handler of [getPersonalChatArchive,postPersonalChatArchive]){
   const res=response(),next=vi.fn();await handler({user:{id:5},method:'GET',query:{},params:{threadId:'9'},...restriction},res,next);
   expect(res.status).toHaveBeenCalledWith(403);expect(next).not.toHaveBeenCalled();
  }
  expect(m.authorize).not.toHaveBeenCalled();expect(m.execute).not.toHaveBeenCalled();expect(m.accessFilter).not.toHaveBeenCalled();
 });
 it('requires exact current thread authorization before any archive write',async()=>{
  message(1);m.authorize.mockRejectedValue(Object.assign(Error('revoked'),{status:404}));
  const res=response(),next=vi.fn();await postPersonalChatArchive({user:{id:5},params:{threadId:'9'},body:{messageId:1}},res,next);
  expect(m.authorize).toHaveBeenCalledWith(5,9,{requireActiveAgency:true});expect(next).toHaveBeenCalledWith(expect.objectContaining({status:404}));expect(m.execute).not.toHaveBeenCalled();
 });
 it('returns private noncacheable archive results through the real service',async()=>{
  message(1);await archive();const res=response(),next=vi.fn();
  await getPersonalChatArchive({user:{id:5},method:'POST',body:{query:'Message 1'}},res,next);
  expect(next).not.toHaveBeenCalled();expect(res.set).toHaveBeenCalledWith('Cache-Control','no-store');expect(res.json).toHaveBeenCalledWith(expect.objectContaining({items:[expect.objectContaining({threadId:9})]}));
 });
});
