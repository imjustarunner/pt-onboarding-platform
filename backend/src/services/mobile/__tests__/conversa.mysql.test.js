import {beforeAll,afterAll,beforeEach,describe,expect,it,vi} from 'vitest';
import mysql from 'mysql2/promise';import {readFile} from 'node:fs/promises';
import {applyConversaPackageMigrations} from '../../__tests__/fixtures/conversaPackageMigrations.js';
vi.mock('../../../config/database.js',()=>({default:{execute:vi.fn()},onTableWrite:vi.fn()}));
import {reserveSecureDelivery} from '../secureInvitation.service.js';
import {createMobileConversaStore,mobileThreadItem,normalizeMobilePreferences,requireMobileThreadMembership} from '../conversa.service.js';
import {mobileEmailSchoolIdentities,mobileEmailPersonIdentities} from '../emailSchoolIdentity.service.js';
import {recordSchoolGroupEmail} from '../../schoolGroupEmailInbox.service.js';
it('uses names rather than numeric thread IDs and separates group conversations from direct messages',()=>{
 const base={thread_id:8,thread_type:'direct',participants:[{id:2,first_name:'Ari',last_name:'Example'},{id:3,first_name:'Sam',last_name:'Example'}],last_message:{body:'Hello',sender_user_id:2}};
 expect(mobileThreadItem(base,1)).toMatchObject({category:'groups',title:'Ari Example, Sam Example'});
 expect(mobileThreadItem({...base,message_channel:'secure'},1)).toMatchObject({category:'secure',title:'Ar••• Ex•••, Sa••• Ex•••',preview:'Secure message · tap to unlock'});
});
it('normalizes swipe and shortcut preferences without accepting unsupported destinations',()=>{
 expect(normalizeMobilePreferences({swipeLeft:'delete-everything',pinnedNavigation:['mywork','admin','mywork','home'],usage:{admin:100,home:4}})).toMatchObject({swipeLeft:'archive',swipeRight:'read',pinnedNavigation:['mywork','home'],usage:{home:4}});
});
it('keeps four ordered bottom shortcuts and validates slot counts',()=>{expect(normalizeMobilePreferences({navigationMode:'pinned',navigationSlots:4,pinnedNavigation:['home','notifications','tasks','mywork']})).toMatchObject({navigationSlots:4,pinnedNavigation:['home','notifications','tasks','mywork']});expect(normalizeMobilePreferences({navigationSlots:99})).toMatchObject({navigationSlots:4});});
it('shares fresh email authorization within one inbox request and rechecks on the next',async()=>{let reads=0;const db={execute:async()=>[[{id:null,_mobile_counts:[]}]]},store=createMobileConversaStore(db,{listAgencies:async()=>{reads++;return {agencies:[{id:2}]};}});expect(await store.emailInbox(1,{suite:'email'})).toEqual([[],[]]);expect(reads).toBe(1);await store.emailInbox(1,{suite:'all'});expect(reads).toBe(2);});
it('skips aggregate email queries for a folder when current counts are already loaded',async()=>{const execute=vi.fn(async()=>[[]]),store=createMobileConversaStore({execute});expect(await store.emailInbox(1,{suite:'email',includeCounts:false})).toEqual([[],[]]);expect(execute).toHaveBeenCalledTimes(1);expect(execute.mock.calls[0][0]).not.toContain('COUNT(*) AS total');});
it('shares current departmental rights per agency, then rechecks them for the next request',async()=>{
 let allowed=true;const lookups=vi.fn(async()=>allowed?['support','payroll']:[]),execute=vi.fn(async sql=>sql.startsWith('SELECT * FROM communication_inboxes')?[[{id:10,agency_id:2,kind:'shared',identity_key:'support',from_email:'support@example.invalid'},{id:11,agency_id:2,kind:'shared',identity_key:'payroll',from_email:'payroll@example.invalid'},{id:20,agency_id:3,kind:'shared',identity_key:'support',from_email:'support@other.invalid'}]]:sql.includes('_mobile_counts')?[[{id:null,_mobile_counts:[]}]]:[[]]);
 const store=createMobileConversaStore({execute},{listAgencies:async()=>({agencies:[{id:2},{id:3}]}),groupKeys:lookups});await store.emailInbox(1,{suite:'groups'});expect(lookups.mock.calls.map(call=>call[0].agencyId)).toEqual([2,3]);const firstSql=execute.mock.calls.find(([sql])=>sql.includes('c.id,c.agency_id,c.inbox_id'))[0];expect(firstSql).toContain('COALESCE(c.inbox_id,0) IN(10,11,20)');
 allowed=false;execute.mockClear();await store.emailInbox(1,{suite:'groups',includeCounts:false});expect(lookups.mock.calls.map(call=>call[0].agencyId)).toEqual([2,3,2,3]);expect(execute.mock.calls.find(([sql])=>sql.includes('c.id,c.agency_id,c.inbox_id'))[0]).not.toContain('COALESCE(c.inbox_id,0) IN(10,11,20)');expect(execute.mock.calls.find(([sql])=>sql.includes('c.id,c.agency_id,c.inbox_id'))[0]).toContain('NOT IN(?,?,?)');
});
describe.runIf(process.env.MOBILE_MYSQL_TEST==='1')('personal mobile inbox SQL',()=>{
 let admin,db,store;const name=`auricwell_conversa_test_${process.pid}`;
 beforeAll(async()=>{
  const options=process.env.MOBILE_MYSQL_SOCKET?{socketPath:process.env.MOBILE_MYSQL_SOCKET}:{host:'127.0.0.1',port:Number(process.env.MOBILE_MYSQL_PORT || 3412)};
  admin=await mysql.createConnection({...options,user:'root',password:process.env.MOBILE_MYSQL_PASSWORD || '',multipleStatements:true});await admin.query(`CREATE DATABASE ${name} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  db=mysql.createPool({...options,user:'root',password:process.env.MOBILE_MYSQL_PASSWORD || '',database:name,timezone:'+00:00',multipleStatements:true});
  await db.query(`CREATE TABLE chat_threads(id INT PRIMARY KEY,agency_id INT,message_channel VARCHAR(20),organization_id INT,client_id INT);CREATE TABLE chat_thread_participants(thread_id INT,user_id INT);
    CREATE TABLE chat_messages(id INT PRIMARY KEY,thread_id INT,parent_message_id INT,sender_user_id INT);
    CREATE TABLE chat_thread_reads(thread_id INT,user_id INT,last_read_message_id INT);CREATE TABLE chat_message_views(message_id INT,user_id INT);
    CREATE TABLE chat_message_deletes(message_id INT,user_id INT);CREATE TABLE chat_message_mentions(message_id INT,mentioned_user_id INT);
    CREATE TABLE chat_message_attachments(id INT PRIMARY KEY,message_id INT);
    CREATE TABLE agencies(id INT PRIMARY KEY,is_active BOOLEAN DEFAULT 1,is_archived BOOLEAN DEFAULT 0,name VARCHAR(120),logo_url VARCHAR(255),icon_id INT,organization_type VARCHAR(30),slug VARCHAR(90),feature_flags JSON);CREATE TABLE icons(id INT PRIMARY KEY,file_path VARCHAR(255));CREATE TABLE school_profiles(school_organization_id INT,itsco_email VARCHAR(320) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci);CREATE TABLE organization_affiliations(organization_id INT,agency_id INT,is_active BOOLEAN);
    CREATE TABLE users(id INT PRIMARY KEY,email VARCHAR(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci,work_email VARCHAR(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci,personal_email VARCHAR(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci,role VARCHAR(40) DEFAULT 'provider',profile_photo_path VARCHAR(255));
    CREATE TABLE agency_schools(school_organization_id INT,agency_id INT,is_active BOOLEAN);
    CREATE TABLE user_agencies(user_id INT,agency_id INT,is_active BOOLEAN DEFAULT 1);
    CREATE TABLE communication_inboxes(id INT PRIMARY KEY,agency_id INT DEFAULT 10,identity_key VARCHAR(60),kind VARCHAR(20),display_name VARCHAR(255),owner_user_id INT,from_email VARCHAR(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci);
    CREATE TABLE communication_conversations(id INT PRIMARY KEY,agency_id INT,inbox_id INT,owner_user_id INT,channel VARCHAR(20),subject VARCHAR(100),status ENUM('new','needs_reply','waiting_on_them','follow_up','resolved'),last_message_preview TEXT,last_message_at DATETIME,created_at DATETIME,archived_at DATETIME,is_spam BOOLEAN DEFAULT 0,support_ticket_id INT NULL,is_unknown_sender BOOLEAN DEFAULT 0,external_thread_id VARCHAR(80),snoozed_until DATETIME);
    CREATE TABLE communication_messages(id INT PRIMARY KEY,is_auto_reply BOOLEAN DEFAULT 0,author_user_id INT,conversation_id INT,direction VARCHAR(20),is_internal_note BOOLEAN DEFAULT 0,send_status VARCHAR(20),sent_at DATETIME,created_at DATETIME,from_json JSON,to_json JSON,cc_json JSON,auto_reply_kind VARCHAR(60),subject VARCHAR(100),internet_message_id VARCHAR(255),in_reply_to VARCHAR(255));
    CREATE TABLE communication_conversation_reads(conversation_id INT,user_id INT,forced_unread BOOLEAN DEFAULT 0,last_read_at DATETIME);
    CREATE TABLE communication_participants(id INT PRIMARY KEY,conversation_id INT,is_primary BOOLEAN,email VARCHAR(100),display_name VARCHAR(100));
    CREATE TABLE managed_workspace_groups(id INT PRIMARY KEY,agency_id INT DEFAULT 10,chat_thread_id INT,label VARCHAR(255),email VARCHAR(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci);CREATE TABLE email_sender_identities(id INT PRIMARY KEY,from_email VARCHAR(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci,is_active BOOLEAN DEFAULT 1);
    CREATE TABLE message_logs(id INT PRIMARY KEY,agency_id INT,sms_thread_key VARCHAR(80),user_id INT,assigned_user_id INT,number_id INT,direction VARCHAR(10),delivery_status VARCHAR(24),created_at DATETIME);
    CREATE TABLE clients(id INT PRIMARY KEY,full_name VARCHAR(100),initials VARCHAR(10),contact_phone VARCHAR(20),agency_id INT,created_via_dev_fill BOOLEAN DEFAULT 0);
    CREATE TABLE client_guardians(client_id INT,guardian_user_id INT,relationship_type VARCHAR(24),relationship_title VARCHAR(30),access_enabled BOOLEAN);
    ALTER TABLE users ADD first_name VARCHAR(50),ADD last_name VARCHAR(50),ADD phone_number VARCHAR(20),ADD personal_phone VARCHAR(20),ADD work_phone VARCHAR(20),ADD is_active BOOLEAN DEFAULT 1;
    ALTER TABLE users ADD username VARCHAR(100), ADD is_archived BOOLEAN DEFAULT 0, ADD is_assistant_account BOOLEAN DEFAULT 0, ADD status VARCHAR(40) DEFAULT NULL;
    ALTER TABLE email_sender_identities ADD agency_id INT;
    CREATE TABLE user_communications(id INT AUTO_INCREMENT PRIMARY KEY,agency_id INT,channel VARCHAR(20),delivery_status VARCHAR(30),template_type VARCHAR(60),subject VARCHAR(100),metadata JSON);
    CREATE TABLE support_ticket_email_messages(ticket_id INT,direction VARCHAR(10),from_email VARCHAR(100),from_name VARCHAR(100),internet_message_id VARCHAR(255));
    CREATE TABLE communication_links(conversation_id INT,entity_type VARCHAR(30),entity_id INT);
    CREATE TABLE twilio_numbers(id INT,agency_id INT,phone_number VARCHAR(20));
    CREATE TABLE twilio_number_assignments(number_id INT,user_id INT,is_active BOOLEAN,sms_access_enabled BOOLEAN);`);
  await db.query(`CREATE TABLE IF NOT EXISTS support_tickets(id INT PRIMARY KEY,agency_id INT,status VARCHAR(40),claimed_by_user_id INT,source_channel VARCHAR(30),subject VARCHAR(100),source_email_from VARCHAR(100),source_email_recipients VARCHAR(100));
    CREATE TABLE IF NOT EXISTS user_communication_contacts(id INT PRIMARY KEY,owner_user_id INT,agency_id INT,email VARCHAR(254) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci,trust_status VARCHAR(20));`);
  await db.query(await readFile(new URL('../../../../../database/migrations/1925_inbox_evidence_lookup_indexes.sql',import.meta.url),'utf8'));
  await db.query(await readFile(new URL('../../../../../database/migrations/1769_mobile_conversa_preferences.sql',import.meta.url),'utf8'));await db.query(await readFile(new URL('../../../../../database/migrations/1779_mobile_secure_delivery.sql',import.meta.url),'utf8'));
  await db.query(`ALTER TABLE support_tickets ADD created_at DATETIME DEFAULT CURRENT_TIMESTAMP;
    CREATE TABLE support_ticket_messages(id INT PRIMARY KEY,ticket_id INT,author_user_id INT,is_deleted BOOLEAN DEFAULT 0,created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE support_ticket_reads(ticket_id INT,user_id INT,last_read_at DATETIME,forced_unread BOOLEAN DEFAULT 0,PRIMARY KEY(ticket_id,user_id));
    ALTER TABLE chat_threads ADD thread_type VARCHAR(20) DEFAULT 'direct',ADD company_event_id INT;
    ALTER TABLE chat_messages ADD created_at DATETIME DEFAULT CURRENT_TIMESTAMP;
    CREATE TABLE family_shared_conversations(thread_id INT PRIMARY KEY);
    CREATE TABLE dependent_portal_threads(thread_id INT PRIMARY KEY);
    CREATE TABLE dependent_private_conversations(thread_id INT PRIMARY KEY);`);
  await applyConversaPackageMigrations(db);
  store=createMobileConversaStore(db);
 });
 afterAll(async()=>{await db?.end();if(admin){await admin.query(`DROP DATABASE IF EXISTS ${name}`);await admin.end();}});
 beforeEach(async()=>{
  await db.query(`TRUNCATE icons;TRUNCATE school_profiles;TRUNCATE organization_affiliations;TRUNCATE agency_schools;TRUNCATE support_tickets;TRUNCATE user_communication_contacts;TRUNCATE mobile_secure_deliveries;TRUNCATE chat_threads;TRUNCATE chat_thread_participants;TRUNCATE chat_messages;TRUNCATE chat_thread_reads;TRUNCATE chat_message_views;TRUNCATE chat_message_deletes;TRUNCATE chat_message_mentions;TRUNCATE chat_message_attachments;TRUNCATE mobile_message_archives;TRUNCATE mobile_workspace_preferences;TRUNCATE communication_conversations;TRUNCATE communication_messages;TRUNCATE communication_participants;TRUNCATE communication_conversation_reads;TRUNCATE users;TRUNCATE user_agencies;TRUNCATE agencies;TRUNCATE managed_workspace_groups;TRUNCATE email_sender_identities;TRUNCATE communication_inboxes;TRUNCATE message_logs;TRUNCATE clients;TRUNCATE client_guardians;TRUNCATE user_communications;TRUNCATE support_ticket_email_messages;TRUNCATE communication_links;TRUNCATE twilio_numbers;
    INSERT INTO agencies(id) VALUES(10),(20);
    INSERT INTO users(id,email,work_email,personal_email) VALUES(1,'owner@example.invalid',NULL,NULL),(2,'staff@example.invalid',NULL,'personal@example.invalid');
    INSERT INTO user_agencies VALUES(1,10,1),(2,10,1);
    INSERT INTO communication_inboxes(id,kind,owner_user_id,from_email) VALUES(1,'personal',1,'owner@example.invalid'),(2,'personal',2,'staff@example.invalid');`);
 });
 async function mail(id,{owner=1,inbox=1,agency=10,unknown=false,email='outside@example.invalid',status='new',channel='email'}={}){
  await db.execute(`INSERT INTO communication_conversations(id,agency_id,inbox_id,owner_user_id,channel,subject,status,last_message_preview,last_message_at,created_at,is_unknown_sender)VALUES(?,?,?,?,?,?,?,'Preview','2026-11-06 12:00:00','2026-11-06 12:00:00',?)`,[id,agency,inbox,owner,channel,`MESSAGE-${id}`,status,unknown?1:0]);
  await db.execute(`INSERT INTO communication_messages(id,conversation_id,direction,send_status,sent_at,created_at,from_json)VALUES(?,?,'inbound','sent','2026-11-06 12:00:00','2026-11-06 12:00:00',?)`,[id,id,JSON.stringify({name:'Fixture sender',email})]);
  await db.execute('INSERT INTO communication_participants(id,conversation_id,is_primary,email,display_name)VALUES(?,?,1,?,?)',[id,id,email,'Fixture sender']);
 }
 it('keeps known recipient spam personal and excludes unknown mail even from device folders',async()=>{
  await mail(1);await mail(2);await db.query("INSERT INTO user_communication_contacts VALUES(1,1,10,'OUTSIDE@example.invalid','blocked')");
  expect(await store.emails(1,{suite:'all'})).toHaveLength(0);expect(await store.emails(1,{suite:'unknown'})).toHaveLength(0);expect(await store.emails(1,{suite:'spam'})).toHaveLength(2);expect((await store.emailCounts(1)).find(row=>row.category==='spam').total).toBe(2);
  await mail(3,{owner:2,inbox:2,unknown:true});expect(await store.emails(2,{suite:'spam'})).toHaveLength(0);expect(await store.emails(2,{suite:'unknown'})).toHaveLength(0);
  await mail(4);expect(await store.emails(1,{suite:'spam'})).toHaveLength(3);
 });
 it('shows trusted canonical spam even when archived, without making it active mail',async()=>{await mail(1);await db.query('UPDATE communication_conversations SET is_spam=1,archived_at=NOW() WHERE id=1');expect(await store.emails(1,{suite:'all'})).toHaveLength(0);expect(await store.emails(1,{suite:'spam'})).toHaveLength(1);});
 it('does not turn a personal Safe contact into support review clearance',async()=>{
  await mail(1,{unknown:true});await mail(2,{unknown:true});
  await db.query("INSERT INTO user_communication_contacts VALUES(1,2,10,'outside@example.invalid','safe')");expect(await store.emails(1,{suite:'unknown'})).toHaveLength(0);
  await db.query("INSERT INTO user_communication_contacts VALUES(2,1,10,'OUTSIDE@example.invalid','safe')");expect(await store.emails(1,{suite:'unknown'})).toHaveLength(0);expect(await store.emails(1,{suite:'email'})).toHaveLength(0);
  await db.query('UPDATE communication_conversations SET is_unknown_sender=0 WHERE id=1');expect((await store.emails(1,{suite:'email'})).map(item=>item.id)).toEqual([1]);
 });
 it('counts unread shared mail by the same personal read markers as the web inbox',async()=>{
  await db.query("INSERT INTO communication_inboxes(id,agency_id,kind,identity_key,display_name,from_email) VALUES(5,10,'shared','support','Support','support@example.invalid')");
  for(const [id,status,claimant] of [[1,'open',1],[2,'closed',1],[3,'open',2],[4,'open',null]]){await mail(id,{inbox:5});await db.execute('INSERT INTO support_tickets(id,agency_id,status,claimed_by_user_id) VALUES(?,10,?,?)',[id,status,claimant]);await db.execute('UPDATE communication_conversations SET support_ticket_id=? WHERE id=?',[id,id]);}
  const grouped=createMobileConversaStore(db,{listAgencies:async()=>({agencies:[{id:10}]}),groupAccess:async()=>true});
  expect((await grouped.emails(1,{suite:'groups'}))).toHaveLength(4);expect((await grouped.emails(1,{suite:'groups',filter:'unread'})).map(i=>i.id)).toEqual([4,3,2,1]);expect((await grouped.emails(1,{suite:'groups'}))[0]).toMatchObject({groupName:'Support',destinationAccount:'support@example.invalid'});expect((await grouped.emailCounts(1)).find(c=>c.category==='groups').unread).toBe(4);
  await db.execute('UPDATE support_tickets SET claimed_by_user_id=2 WHERE id=1');expect(await grouped.emails(1,{suite:'groups',filter:'unread'})).toHaveLength(4);
  await db.execute('UPDATE communication_conversations SET is_unknown_sender=1 WHERE id=4');
  expect((await grouped.emails(1,{suite:'groups',filter:'unread'})).map(item=>item.id)).toEqual([3,2,1]);
  expect(await grouped.emails(1,{suite:'unknown'})).toEqual([]);
  expect((await grouped.emailCounts(1)).filter(row=>row.category==='groups')).toEqual(expect.arrayContaining([
    expect.objectContaining({unread:3,unknown:false})
  ]));
  expect((await grouped.emailCounts(1)).some(row=>row.unknown)).toBe(false);

 });
 it('keeps combined lists and badges identical to independent reads across folders, filters and empty pages',async()=>{
  for(const [id,options] of [[1,{}],[2,{status:'resolved'}],[3,{unknown:true}],[4,{channel:'sms'}],[5,{owner:2,inbox:2}]])await mail(id,options);
  await db.query("INSERT INTO communication_inboxes(id,agency_id,kind,identity_key,display_name,from_email) VALUES(5,10,'shared','support','Support','support@example.invalid')");
  await mail(6,{inbox:5});await mail(7);await db.query('UPDATE communication_conversations SET is_spam=1 WHERE id=7');
  await db.query("UPDATE communication_messages SET direction='outbound',author_user_id=1 WHERE id=2;INSERT INTO communication_conversation_reads(conversation_id,user_id,forced_unread,last_read_at) VALUES(1,1,0,'2026-11-07')");
  const grouped=createMobileConversaStore(db,{listAgencies:async()=>({agencies:[{id:10}]}),groupAccess:async()=>true});
  const sorted=rows=>rows.toSorted((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
  for(const suite of ['all','email','sms','groups','notices','spam','unknown'])for(const filter of ['all','unread','sent','needs']){
   const options={suite,filter};const expectedItems=await grouped.emails(1,options),expectedCounts=await grouped.emailCounts(1);
   const [items,counts]=await grouped.emailInbox(1,options);expect(items).toEqual(expectedItems);expect(sorted(counts)).toEqual(sorted(expectedCounts));
  }
  const [empty,counts]=await grouped.emailInbox(1,{suite:'all',beforeAt:'1970-01-01'});expect(empty).toEqual([]);expect(counts.some(row=>row.total>0)).toBe(true);
  expect(await grouped.emailInbox(1,{suite:'all',includeCounts:false})).toEqual([await grouped.emails(1,{suite:'all'}),[]]);
 });
 it('uses the exact school recipient logo with mixed collations, not a school named in the subject',async()=>{
  await mail(1);
  await db.query("INSERT INTO agencies(id,name,organization_type,logo_url,icon_id) VALUES(77,'Bradley','school','fallback.png',8);INSERT INTO icons VALUES(8,'schools/bradley-icon.png');INSERT INTO school_profiles VALUES(77,'Bradley@Example.invalid');INSERT INTO organization_affiliations VALUES(77,10,1)");
  await db.execute("UPDATE communication_messages SET auto_reply_kind='school_group_notification',to_json=JSON_ARRAY(JSON_OBJECT('email','bradley@example.invalid')) WHERE conversation_id=1");
  const candidates=[{id:1,latest_kind:'school_group_notification'}];
  const identities=await mobileEmailSchoolIdentities(candidates,{db});
  expect(identities.get(1)).toMatchObject({schoolId:77,schoolName:'Bradley',avatar:expect.stringContaining('bradley-icon.png')});
  await db.execute("UPDATE communication_messages SET to_json=JSON_ARRAY(),cc_json=JSON_ARRAY(JSON_OBJECT('email',' BRADLEY@example.invalid ')) WHERE conversation_id=1");
  expect((await mobileEmailSchoolIdentities(candidates,{db})).get(1)?.schoolId).toBe(77);
  await db.execute('UPDATE communication_conversations SET agency_id=20 WHERE id=1');
  expect((await mobileEmailSchoolIdentities(candidates,{db})).size).toBe(0);
  await db.execute('UPDATE communication_conversations SET agency_id=10 WHERE id=1');
  await db.execute('UPDATE organization_affiliations SET is_active=0');
  expect((await mobileEmailSchoolIdentities(candidates,{db})).size).toBe(0);
 });
 it('resolves a school sender alias without notification metadata and respects deactivation',async()=>{await mail(1,{email:'Rudy@example.invalid'});await db.query("INSERT INTO agencies(id,name,organization_type,logo_url) VALUES(78,'Rudy','school','schools/rudy.png');INSERT INTO school_profiles VALUES(78,'rudy@example.invalid');INSERT INTO organization_affiliations VALUES(78,10,1)");expect((await store.emails(1))[0]).toMatchObject({schoolId:78,schoolName:'Rudy',avatar:expect.stringContaining('rudy.png')});await db.query('UPDATE agencies SET is_active=0 WHERE id=78');expect((await store.emails(1))[0].schoolId).toBeUndefined();});
 it('uses a real provider face with an active agency membership and exact sender alias',async()=>{await mail(1,{email:'work@example.invalid'});await db.query("UPDATE users SET work_email='WORK@example.invalid',profile_photo_path='people/staff.png' WHERE id=2");expect((await store.emails(1))[0]).toMatchObject({staffId:2,avatar:expect.stringContaining('staff.png')});await db.query('UPDATE user_agencies SET is_active=0 WHERE user_id=2');expect((await store.emails(1))[0].staffId).toBeUndefined();});
 it('keeps non-ticket school notifications unread per user in both Groups and All',async()=>{
  await db.query("INSERT INTO communication_inboxes(id,agency_id,kind,identity_key,display_name,from_email) VALUES(5,10,'shared','schools','Schools','schools@example.invalid')");
  const database={execute:async(sql,args)=>{
   if(sql.startsWith('UPDATE communication_conversations'))return db.execute(sql,args);
   if(sql.includes('FROM school_profiles'))return [[{school_organization_id:20,itsco_email:'school@example.invalid',name:'Example School'}]];
   if(sql.includes('FROM email_sender_identities'))return [[{id:5,from_email:'schools@example.invalid'}]];
   if(sql.includes('FROM communication_inboxes'))return [[{id:5}]];
   if(sql.includes('FROM users'))return [[]];
   throw Error(`Unexpected notification query: ${sql}`);
  }};
  await recordSchoolGroupEmail({agencyId:10,to:['school@example.invalid'],fromEmail:'schools@example.invalid',subject:'Example School - Paper Enrollment Packet Uploaded',messageId:'<school-packet@example.invalid>'},{database,persistEmail:async()=>{await mail(1,{inbox:5,owner:null,status:'needs_reply'});return {conversationId:1,messageId:1};}});
  const [[saved]]=await db.execute('SELECT status,support_ticket_id FROM communication_conversations WHERE id=1');
  expect(saved).toMatchObject({status:'resolved',support_ticket_id:null});
  const grouped=createMobileConversaStore(db,{listAgencies:async()=>({agencies:[{id:10}]}),groupAccess:async()=>true});
  expect((await grouped.emails(1,{suite:'groups'}))[0]).toMatchObject({id:1,unread:true,needsReply:false,category:'groups'});
  expect((await grouped.emails(1,{suite:'all'})).some(row=>row.id===1)).toBe(true);
  await db.execute('INSERT INTO communication_conversation_reads(conversation_id,user_id,last_read_at) VALUES(1,1,NOW())');
  expect((await grouped.emails(1,{suite:'groups'}))[0].unread).toBe(false);
  expect((await grouped.emails(2,{suite:'groups'}))[0].unread).toBe(true);
  expect((await grouped.emailCounts(2)).find(row=>row.category==='groups').unread).toBe(1);
 });
 it('Sent is authored by this user and excludes failed or internal outbound mail',async()=>{
  for(let id=1;id<=4;id++)await mail(id,{status:'new'});
  await db.query("INSERT INTO communication_messages(id,conversation_id,direction,author_user_id,send_status,is_internal_note,created_at) VALUES (11,1,'outbound',1,'sent',0,NOW()),(12,2,'outbound',2,'sent',0,NOW()),(13,3,'outbound',1,'failed',0,NOW()),(14,4,'outbound',1,'sent',1,NOW())");
  expect((await store.emails(1,{filter:'sent'})).map(i=>i.id)).toEqual([1]);expect((await store.emailCounts(1)).reduce((n,c)=>n+c.sent,0)).toBe(1);
 });
 it('reserves exactly one secure send under concurrent retries in MySQL',async()=>{
  const args={senderId:1,requestKey:'synthetic-unique-request-001',agencyId:10,clientId:20,recipientKey:'client',text:'Synthetic secure text'};
  const receipts=await Promise.all(Array.from({length:8},()=>reserveSecureDelivery(args,db)));
  expect(receipts.filter(r=>r.fresh)).toHaveLength(1);expect(new Set(receipts.map(r=>r.row.id)).size).toBe(1);
  await expect(reserveSecureDelivery({...args,clientId:21},db)).rejects.toMatchObject({status:409});
 });
 async function seedMailRange(start,end,{statusFor=()=>'new'}={}){
  const ids=Array.from({length:end-start},(_,index)=>start+index),at='2026-11-06 12:00:00';
  await db.query('INSERT INTO communication_conversations(id,agency_id,inbox_id,owner_user_id,channel,subject,status,last_message_preview,last_message_at,created_at,is_unknown_sender) VALUES ?',[ids.map(id=>[id,10,1,1,'email',`MESSAGE-${id}`,statusFor(id),'Preview',at,at,0])]);
  await db.query('INSERT INTO communication_messages(id,conversation_id,direction,send_status,sent_at,created_at,from_json) VALUES ?',[ids.map(id=>[id,id,'inbound','sent',at,at,JSON.stringify({name:'Fixture sender',email:'outside@example.invalid'})])]);
  await db.query('INSERT INTO communication_participants(id,conversation_id,is_primary,email,display_name) VALUES ?',[ids.map(id=>[id,id,1,'outside@example.invalid','Fixture sender'])]);
 }
 it('excludes another staff mailbox and a tenant with no active membership',async()=>{
  await mail(1);await mail(2,{owner:2,inbox:2});await mail(3,{owner:1,inbox:2});await mail(4,{agency:20});await mail(5,{owner:2,inbox:1});
  expect((await store.emails(1)).map(item=>item.id).sort()).toEqual([1,5]);
  expect((await store.emailCounts(1)).reduce((sum,c)=>sum+c.total,0)).toBe(2);
  await db.execute('UPDATE agencies SET is_active=0 WHERE id=10');expect(await store.emails(1)).toHaveLength(0);await db.execute('UPDATE agencies SET is_active=1 WHERE id=10');
  await db.execute('UPDATE user_agencies SET is_active=0 WHERE user_id=1');expect(await store.emails(1)).toHaveLength(0);
 });
 it('archives only for its owner, excludes archives by default, and restores them',async()=>{
  await mail(1);await store.archive(1,'email',1,true);expect(await store.emails(1)).toHaveLength(0);expect((await store.emails(1,{includeArchived:true}))[0].archived).toBe(true);
  expect((await store.archives(2)).size).toBe(0);await store.archive(1,'email',1,false);expect(await store.emails(1)).toHaveLength(1);
 });
 it('keeps historical unknown mail out of device previews despite an app-user or group address match',async()=>{
  await db.query("INSERT INTO managed_workspace_groups(id,email) VALUES(1,'group@example.invalid')");
  await mail(1,{unknown:true,email:'group@example.invalid'});await mail(2,{unknown:true,email:'personal@example.invalid'});await mail(3,{unknown:true,email:'unregistered@example.invalid'});
  expect(await store.emails(1)).toEqual([]);expect(await store.emails(1,{suite:'unknown'})).toEqual([]);
  expect(await store.emailCounts(1)).toEqual([]);
 });
 it('does not override stored review state using global directories with mixed historical collations',async()=>{
  await db.query("UPDATE users SET work_email=' work@example.invalid ' WHERE id=2; INSERT INTO managed_workspace_groups(id,email) VALUES(1,' GROUP@EXAMPLE.INVALID '); INSERT INTO email_sender_identities(id,from_email,is_active) VALUES(1,' IDENTITY@EXAMPLE.INVALID ',1); INSERT INTO communication_inboxes(id,kind,owner_user_id,from_email) VALUES(3,'shared',NULL,' MAILBOX@EXAMPLE.INVALID ');");
  const known=['staff@example.invalid','work@example.invalid','personal@example.invalid','group@example.invalid','identity@example.invalid','mailbox@example.invalid'];
  for(const [i,email] of known.entries())await mail(i+1,{unknown:true,email});
  await mail(99,{unknown:true,email:'unregistered@example.invalid'});await mail(100,{unknown:true,email:'work@example.invalid.evil.invalid'});
  expect(await store.emails(1)).toEqual([]);expect(await store.emails(1,{suite:'email'})).toEqual([]);
  expect(await store.emails(1,{suite:'unknown'})).toEqual([]);expect(await store.emailCounts(1)).toEqual([]);
 });
 it('computes counts beyond a visible page and filters before pagination',async()=>{
  await seedMailRange(1,106,{statusFor:id=>id<=3?'resolved':'new'});
  expect(await store.emails(1)).toHaveLength(101);expect((await store.emailCounts(1))[0]).toMatchObject({total:105,unread:105,needs:102});
  await db.execute("INSERT INTO communication_conversation_reads(conversation_id,user_id,forced_unread,last_read_at) VALUES(105,1,0,'2026-11-06 13:00:00')");expect((await store.emails(1,{filter:'unread'})).some(item=>item.id===105)).toBe(false);
  expect((await store.emailCounts(1))[0].unread).toBe(104);
  const next=await store.emails(1,{beforeAt:'2026-11-06T12:00:00Z',beforeKey:`email:${String(56).padStart(20,'0')}`});expect(next).toHaveLength(55);expect(next.at(-1).id).toBe(1);
 });
 it('counts a sent reply in the middle of a thread rather than only the newest sender',async()=>{
  await db.query('INSERT INTO chat_messages(id,thread_id,parent_message_id,sender_user_id) VALUES(100,10,NULL,2),(101,10,100,1),(102,10,100,2)');
  expect((await store.extraCounts(1,[10])).threads.sent).toBe(1);
  await db.query('INSERT INTO chat_message_deletes VALUES(101,1)');expect((await store.extraCounts(1,[10])).threads.sent).toBe(0);
 });
 it('counts only authorized threads and leaves messages above unread until actually viewed',async()=>{
  await db.query(`INSERT INTO chat_messages(id,thread_id,parent_message_id,sender_user_id) VALUES(100,10,NULL,1),(101,10,100,2),(200,20,NULL,1),(201,20,200,2);
    INSERT INTO chat_message_mentions VALUES(101,1),(201,1);INSERT INTO chat_message_attachments VALUES(1,101),(2,201);`);
  expect(await store.extraCounts(1,[10])).toEqual({threads:{total:1,unread:1,needs:1,sent:1},mentions:{total:1,unread:1,needs:1,sent:0},files:{total:1,unread:1,needs:0,sent:0}});
  await db.execute('INSERT INTO chat_message_views VALUES(101,1)');expect((await store.extraCounts(1,[10])).threads.unread).toBe(0);
 });
 it('keeps current membership and school-staff secure-message restrictions on device sign-ins',async()=>{
  await db.query(`INSERT INTO chat_threads(id,agency_id,message_channel) VALUES(10,10,'internal'),(11,10,'secure');INSERT INTO chat_thread_participants VALUES(10,1),(11,1),(10,2),(11,2);UPDATE users SET role='school_staff' WHERE id=2;`);
  await expect(requireMobileThreadMembership(1,11,db)).resolves.toBe(true);await expect(requireMobileThreadMembership(2,10,db)).resolves.toBe(true);
  await expect(requireMobileThreadMembership(2,11,db)).rejects.toMatchObject({status:403});await db.execute('UPDATE user_agencies SET is_active=0 WHERE user_id=1');await expect(requireMobileThreadMembership(1,11,db)).rejects.toMatchObject({status:403});
 });
 it('opens linked organization chats for current participants and rejects revoked, secure, and unrelated threads',async()=>{
  await db.query(`
    INSERT INTO agencies(id,organization_type) VALUES(77,'school');
    INSERT INTO organization_affiliations VALUES(77,20,1);
    INSERT INTO user_agencies VALUES(1,77,1);
    INSERT INTO chat_threads(id,agency_id,message_channel,organization_id) VALUES
      (10,20,'internal',77),(11,20,'secure',77),(12,20,'internal',NULL),(13,20,'internal',77);
    INSERT INTO chat_thread_participants VALUES(10,1),(11,1),(12,1),(13,2);
  `);
  await expect(requireMobileThreadMembership(1,10,db)).resolves.toBe(true);
  for(const thread of [11,12,13])await expect(requireMobileThreadMembership(1,thread,db)).rejects.toMatchObject({status:403});
  await db.execute('UPDATE organization_affiliations SET is_active=0 WHERE organization_id=77');
  await expect(requireMobileThreadMembership(1,10,db)).rejects.toMatchObject({status:403});
  await db.execute('INSERT INTO agency_schools VALUES(77,20,1)');
  await expect(requireMobileThreadMembership(1,10,db)).resolves.toBe(true);
  await db.execute('INSERT INTO organization_affiliations VALUES(77,10,1)');
  await expect(requireMobileThreadMembership(1,10,db)).rejects.toMatchObject({status:403});
  await db.execute('DELETE FROM organization_affiliations');
  await db.execute('UPDATE user_agencies SET is_active=0 WHERE user_id=1 AND agency_id=77');
  await expect(requireMobileThreadMembership(1,10,db)).rejects.toMatchObject({status:403});
 });
 it('orders mixed source kinds consistently when a timestamp has more than a page',async()=>{
  await seedMailRange(1000,1105);
  await mail(1,{channel:'sms'});const rows=await store.emails(1);expect(rows[0]).toMatchObject({id:1,category:'sms',unknown:false});
  await db.execute('UPDATE communication_conversations SET is_unknown_sender=1 WHERE id=1');expect((await store.emails(1)).some(row=>row.id===1)).toBe(false);
 });
 it('uses the signed-in author and incoming replies for SMS folders, and shows the guardian',async()=>{
  await mail(1,{channel:'sms'});await mail(2,{channel:'sms'});await mail(3,{channel:'sms'});
  await db.query(`DELETE FROM communication_messages;
   UPDATE agencies SET name='Example clinic' WHERE id=10;
   UPDATE users SET first_name='Casey',last_name='Example',phone_number='+12025550101' WHERE id=2;
   INSERT INTO clients(id,full_name,initials,contact_phone) VALUES(27,'Child Example','CE',NULL);
   INSERT INTO client_guardians VALUES(27,2,'parent','Parent',1);
   UPDATE communication_conversations SET external_thread_id='sms:v2:client:27:+12025550102:+12025550101' WHERE id=1;
   UPDATE communication_conversations SET external_thread_id=CONCAT('legacy-',id) WHERE id IN(2,3);
   INSERT INTO message_logs VALUES
    (1,10,'sms:v2:client:27:+12025550102:+12025550101',1,1,9,'OUTBOUND','delivered','2026-11-06 11:00:00'),
    (2,10,'sms:v2:client:27:+12025550102:+12025550101',1,1,9,'INBOUND','received','2026-11-06 12:00:00'),
    (3,10,'legacy-2',2,1,9,'OUTBOUND','delivered','2026-11-06 12:00:00'),
    (4,10,'legacy-3',1,1,9,'OUTBOUND','failed','2026-11-06 12:00:00');`);
  const [sent,counts]=await store.emailInbox(1,{suite:'sms',filter:'sent'});
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({id:1,title:'Casey Example',hasSent:true,unread:true,sms:{relationship:'Parent',clientName:'Child Example',organizationName:'Example clinic'}});
  expect(counts.find(row=>row.category==='sms')).toMatchObject({total:3,unread:1,sent:1});
  await db.query("INSERT INTO communication_conversation_reads(conversation_id,user_id,forced_unread,last_read_at) VALUES(1,1,0,'2026-11-06 12:01:00')");
  expect(await store.emails(1,{suite:'sms',filter:'unread'})).toEqual([]);
 });
 it('shows a mailbox-less SMS in every matching folder even with group access',async()=>{
  await db.query("INSERT INTO communication_inboxes(id,agency_id,kind,identity_key,display_name) VALUES(5,10,'shared','support','Support')");
  await mail(1,{channel:'sms',inbox:null});
  await db.query("UPDATE communication_conversations SET external_thread_id='legacy-thread' WHERE id=1; INSERT INTO message_logs VALUES(1,10,'legacy-thread',1,1,9,'OUTBOUND','delivered','2026-11-06 11:00:00')");
  const grouped=createMobileConversaStore(db,{listAgencies:async()=>({agencies:[{id:10}]}),groupAccess:async()=>true});
  for(const filter of ['all','unread','sent']) expect((await grouped.emails(1,{suite:'sms',filter})).map(i=>i.id)).toEqual([1]);
  expect((await grouped.emailCounts(1)).find(i=>i.category==='sms')).toMatchObject({total:1,unread:1,sent:1});
 });
 it('moves trusted review notices out of the normal unread count without hiding them',async()=>{
  await mail(1,{email:'school@example.invalid'});
  await mail(2,{email:'school@example.invalid'});
  await db.query("INSERT INTO email_sender_identities(id,agency_id,from_email) VALUES(1,10,'school@example.invalid'); UPDATE communication_conversations SET subject='Provider assignment notice' WHERE id IN (1,2)");
  // The same sender and subject on a human email cannot suppress it. Only
  // the exact automated notification has application provenance.
  await db.query("UPDATE communication_messages SET internet_message_id='<assignment-1@example.invalid>' WHERE id=1");
  await db.query("INSERT INTO user_communications(agency_id,channel,delivery_status,template_type,metadata) VALUES(10,'email','sent','client_assigned',JSON_OBJECT('internetMessageId','<assignment-1@example.invalid>'))");
  expect((await store.emails(1,{filter:'unread'})).map(i=>i.id)).toEqual([2]);
  expect((await store.emails(1,{suite:'notices'})).map(i=>i.id)).toEqual([1]);
  const counts=await store.emailCounts(1);
  expect(counts.find(i=>i.category==='email').unread).toBe(1);
  expect(counts.find(i=>i.category==='notices').unread).toBe(1);
 });
 it('persists personal swipe and navigation choices without crossing accounts',async()=>{
  await store.savePreferences(1,{swipeRight:'unread',navigationMode:'pinned',pinnedNavigation:['mywork','home']});expect(await store.preferences(1)).toMatchObject({swipeRight:'unread',navigationMode:'pinned',pinnedNavigation:['mywork','home']});expect((await store.preferences(2)).swipeRight).toBe('read');
 });
 it('keeps personal mail from a group sender separate from authorized actual group inbox delivery',async()=>{
  await db.query(`INSERT INTO chat_threads(id,agency_id,message_channel) VALUES(30,10,'internal');INSERT INTO chat_thread_participants VALUES(30,1);
    INSERT INTO managed_workspace_groups(id,agency_id,chat_thread_id,email)VALUES(1,10,30,'clinical@example.invalid');
    INSERT INTO communication_inboxes(id,agency_id,kind,identity_key,from_email)VALUES(3,10,'shared','clinical','clinical@example.invalid'),(4,10,'shared','payroll','payroll@example.invalid');`);
  await mail(1,{email:'clinical@example.invalid'});await mail(2,{owner:2,inbox:2,email:'clinical@example.invalid'});await mail(3,{owner:0,inbox:3,email:'outside@example.invalid'});await mail(4,{owner:0,inbox:4});await mail(5,{email:'ordinary@example.invalid'});
  const scoped=createMobileConversaStore(db,{listAgencies:async()=>({agencies:[{id:10}]}),groupAccess:async()=>false});
  const items=await scoped.emails(1);expect(items.map(row=>row.id).sort()).toEqual([1,3,5]);expect(items.filter(row=>row.category==='groups').map(row=>row.id).sort()).toEqual([3]);
  expect((await scoped.emails(1,{suite:'groups'})).map(row=>row.id).sort()).toEqual([3]);expect((await scoped.emails(1,{suite:'email'})).map(row=>row.id).sort()).toEqual([1,5]);
  const counts=await scoped.emailCounts(1);expect(counts.find(row=>row.category==='groups').total).toBe(1);expect(counts.reduce((n,row)=>n+row.total,0)).toBe(3);
 });
 it('uses current explicit grants for secondary mailbox scope and retains personal ownership checks',async()=>{
  await db.query(`INSERT INTO communication_inboxes(id,agency_id,kind,owner_user_id,from_email)VALUES(6,20,'personal',1,'secondary@example.invalid'),(7,20,'personal',2,'other@example.invalid')`);
  await mail(1,{agency:20,inbox:6});await mail(2,{agency:20,inbox:7,owner:2});
  let granted=true;const scoped=createMobileConversaStore(db,{listAgencies:async()=>({agencies:granted?[{id:10},{id:20}]:[{id:10}]}),groupAccess:async()=>false});
  expect((await scoped.emails(1)).map(row=>row.id)).toEqual([1]);granted=false;expect(await scoped.emails(1)).toEqual([]);
 });

});

it('keeps navigation fixed even when an older device submits usage ordering',()=>{expect(normalizeMobilePreferences({navigationMode:'automatic',usage:{home:100000},pinnedNavigation:['mywork','home']})).toMatchObject({navigationMode:'pinned',lockedNavigation:'calendar',pinnedNavigation:['mywork','home'],navigationSlots:4});});
