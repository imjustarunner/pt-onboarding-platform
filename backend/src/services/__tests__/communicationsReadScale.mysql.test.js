import {beforeAll,afterAll,expect,it,vi} from 'vitest';
import mysql from 'mysql2/promise';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createServer} from 'node:http';
import {readFile,writeFile} from 'node:fs/promises';
import {applyConversaPackageMigrations} from './fixtures/conversaPackageMigrations.js';
import {messageInboxPolicySql,messageInboxPolicyCteSql,messageEvidenceKeySql} from '../messageInboxPolicy.js';
import {mailboxAccessCteSql,privateMailboxVisibilitySql,resolvedMailboxVisibilitySql} from '../privateMailboxPolicy.js';
import {performance} from 'node:perf_hooks';
import {channel} from 'node:diagnostics_channel';
import {loadSchoolEventStaffing,loadSchoolEventWarningCounts} from '../schoolEventStaffingRead.js';
const state=vi.hoisted(()=>({db:null,queries:[],plans:[]}));
vi.mock('../../config/database.js',()=>({default:{getConnection:()=>state.db.getConnection(),execute:async(sql,params)=>{state.queries.push([sql,params]);
 if(process.env.COMMUNICATIONS_EXPLAIN && sql.startsWith('WITH')){const [[plan]]=await state.db.execute('EXPLAIN FORMAT=JSON '+sql,params);state.plans.push(JSON.parse(plan.EXPLAIN));}
 return state.db.execute(sql,params);},query:async(sql,params)=>{state.queries.push([sql,params]);return state.db.query(sql,params);}},onTableWrite:vi.fn()}));
import Conversation from '../../models/CommunicationConversation.model.js';
import Inbox from '../../models/CommunicationInbox.model.js';
import {createMobileConversaStore} from '../mobile/conversa.service.js';
const socketPath=process.env.COMMUNICATIONS_MYSQL_SOCKET;
const isolatedPort=Number(process.env.COMMUNICATIONS_MYSQL_PORT);
const connection=socketPath?{socketPath}:{host:'127.0.0.1',port:isolatedPort};
const fixturePassword=process.env.COMMUNICATIONS_MYSQL_PASSWORD || '';
const mode=process.env.COMMUNICATIONS_MEASURE || 'after';
let admin,db,name;const workerUser=`comm_reader_${process.pid}`;let workerIdentityCreated=false;const measurements={mode,timings:{},results:{}};
async function timed(label,fn){state.queries=[];const t=performance.now();try{const result=await fn();measurements.timings[label]={ms:Math.round((performance.now()-t)*100)/100,queries:state.queries.length};if(process.env.COMMUNICATIONS_ANALYZE && ['summary','list','mobile','mobileAll'].includes(label)){for(const [index,[sql,params]]of state.queries.entries()){if(!sql.includes('MAX_EXECUTION_TIME'))continue;const [plan]=await state.db.query('EXPLAIN ANALYZE '+sql,params);await writeFile(process.env.COMMUNICATIONS_ANALYZE+'.'+label+'.'+index+'.txt',plan[0].EXPLAIN);}};return result;}catch(e){measurements.timings[label]={ms:Math.round((performance.now()-t)*100)/100,queries:state.queries.length,error:e.code || e.message};throw e;}}
async function rows(sql,values){for(let i=0;i<values.length;i+=500)await db.query(sql+' VALUES ?',[values.slice(i,i+500)]);}
beforeAll(async()=>{
 if(!socketPath && (!Number.isInteger(isolatedPort)||isolatedPort<1))throw Error('An explicit isolated COMMUNICATIONS_MYSQL_SOCKET or COMMUNICATIONS_MYSQL_PORT is required');
 admin=await mysql.createConnection({...connection,user:'root',password:fixturePassword,multipleStatements:true});
 const [[version]]=await admin.query('SELECT VERSION() AS version');expect(version.version).toMatch(/^8\.0\./);measurements.mysql=version.version;
 name=`communications_read_test_${process.pid}`;await admin.query(`CREATE DATABASE ${name} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
 db=mysql.createPool({...connection,user:'root',password:fixturePassword,database:name,connectionLimit:8,multipleStatements:true,charset:'utf8mb4_unicode_ci',timezone:'+00:00'});state.db=db;measurements.schema=name;
 await db.query(`CREATE TABLE agencies(id INT PRIMARY KEY,slug VARCHAR(100),name VARCHAR(100),organization_type VARCHAR(30),is_active BOOLEAN DEFAULT 1,is_archived BOOLEAN DEFAULT 0,feature_flags JSON,logo_url VARCHAR(255),logo_path VARCHAR(255),icon_id INT);
 CREATE TABLE users(id INT PRIMARY KEY,role VARCHAR(40) DEFAULT 'provider',email VARCHAR(255),work_email VARCHAR(255) COLLATE utf8mb4_0900_ai_ci,personal_email VARCHAR(255),username VARCHAR(255),first_name VARCHAR(40),last_name VARCHAR(40),is_active BOOLEAN DEFAULT 1,is_archived BOOLEAN DEFAULT 0,terminated_at DATETIME,status VARCHAR(30) DEFAULT 'ACTIVE',profile_photo_path VARCHAR(255));
 CREATE TABLE user_agencies(user_id INT,agency_id INT,is_active BOOLEAN DEFAULT 1,has_billing_access BOOLEAN DEFAULT 0,PRIMARY KEY(user_id,agency_id),KEY(agency_id));
 CREATE TABLE email_sender_identities(id INT PRIMARY KEY,agency_id INT,identity_key VARCHAR(100),display_name VARCHAR(255),from_email VARCHAR(255),reply_to VARCHAR(255),signature_image_url VARCHAR(255),signature_image_path VARCHAR(255),is_active BOOLEAN DEFAULT 1,KEY(agency_id));
 CREATE TABLE support_tickets(id INT PRIMARY KEY,agency_id INT,status VARCHAR(40),claimed_by_user_id INT,school_organization_id INT,source_channel VARCHAR(30),subject VARCHAR(500),source_email_from VARCHAR(255),source_email_recipients TEXT);
 CREATE TABLE support_ticket_messages(id INT PRIMARY KEY);
 CREATE TABLE support_ticket_email_messages(id INT PRIMARY KEY,ticket_id INT,direction VARCHAR(20),send_status VARCHAR(30),from_email VARCHAR(255),from_name VARCHAR(255),internet_message_id VARCHAR(255),sent_at DATETIME,created_at DATETIME,KEY(ticket_id));`);
 let foundation=await readFile(new URL('../../../../database/migrations/1310_unified_communications_inbox.sql',import.meta.url),'utf8');
 await db.query(foundation.split('-- Seed shared inboxes')[0]);
 await db.query(`ALTER TABLE communication_inboxes ADD owner_user_id INT;
 ALTER TABLE communication_conversations ADD is_spam BOOLEAN DEFAULT 0, ADD is_unknown_sender BOOLEAN DEFAULT 0;
 ALTER TABLE communication_messages ADD send_status VARCHAR(30) DEFAULT 'received', ADD auto_reply_kind VARCHAR(60), ADD is_auto_reply BOOLEAN DEFAULT 0;
 ALTER TABLE communication_conversation_reads MODIFY last_read_at DATETIME NULL, ADD forced_unread BOOLEAN DEFAULT 0;
 CREATE TABLE user_communications(id INT AUTO_INCREMENT PRIMARY KEY,agency_id INT,channel VARCHAR(20) DEFAULT 'email',delivery_status VARCHAR(20) DEFAULT 'sent',template_type VARCHAR(100),subject VARCHAR(500),metadata JSON,KEY idx_communications_inbox_category(agency_id,template_type,subject(191)));
 CREATE TABLE clients(id INT PRIMARY KEY,agency_id INT,provider_id INT,created_via_dev_fill BOOLEAN DEFAULT 0,full_name VARCHAR(100),initials VARCHAR(20),contact_phone VARCHAR(30));
 CREATE TABLE client_provider_assignments(client_id INT,provider_user_id INT,is_active BOOLEAN);
 CREATE TABLE message_logs(id INT PRIMARY KEY,agency_id INT,sms_thread_key VARCHAR(255),client_id INT,user_id INT,assigned_user_id INT,number_id INT,direction VARCHAR(20),delivery_status VARCHAR(30),created_at DATETIME,KEY(agency_id,sms_thread_key));
 CREATE TABLE twilio_numbers(id INT,agency_id INT,phone_number VARCHAR(30));CREATE TABLE twilio_number_assignments(number_id INT,user_id INT,is_active BOOLEAN,sms_access_enabled BOOLEAN);
 CREATE TABLE mobile_message_archives(user_id INT,source_kind VARCHAR(20),source_id INT,archived_at DATETIME,PRIMARY KEY(user_id,source_kind,source_id));
 CREATE TABLE user_communication_contacts(owner_user_id INT,agency_id INT,email VARCHAR(255),trust_status VARCHAR(20));
 CREATE TABLE chat_thread_participants(thread_id INT,user_id INT);
 CREATE TABLE managed_workspace_groups(id INT PRIMARY KEY,agency_id INT,chat_thread_id INT,label VARCHAR(255),email VARCHAR(255));
 CREATE TABLE organization_affiliations(organization_id INT,agency_id INT,is_active BOOLEAN);CREATE TABLE agency_schools(school_organization_id INT,agency_id INT,is_active BOOLEAN);
 CREATE TABLE school_profiles(school_organization_id INT,itsco_email VARCHAR(255));CREATE TABLE icons(id INT PRIMARY KEY,file_path VARCHAR(255));
 CREATE TABLE client_guardians(client_id INT,guardian_user_id INT,relationship_type VARCHAR(30),relationship_title VARCHAR(30),access_enabled BOOLEAN);`);
 await db.query(`ALTER TABLE support_tickets ADD created_at DATETIME DEFAULT CURRENT_TIMESTAMP;
 ALTER TABLE support_ticket_messages ADD ticket_id INT,ADD author_user_id INT,ADD is_deleted BOOLEAN DEFAULT 0,ADD created_at DATETIME DEFAULT CURRENT_TIMESTAMP;
 CREATE TABLE support_ticket_reads(ticket_id INT,user_id INT,last_read_at DATETIME,forced_unread BOOLEAN DEFAULT 0,PRIMARY KEY(ticket_id,user_id));
 CREATE TABLE chat_thread_reads(thread_id INT,user_id INT,last_read_message_id INT,last_read_at DATETIME,PRIMARY KEY(thread_id,user_id));`);
 await applyConversaPackageMigrations(db);
 await db.query("INSERT INTO agencies(id,slug,name) VALUES(10,'real-tenant','Synthetic agency'),(20,'other-tenant','Other agency')");
 const users=Array.from({length:3000},(_,i)=>[i+1,`person${i+1}@example.invalid`,`work${i+1}@example.invalid`,`person${i+1}@example.invalid`]);
 await rows('INSERT INTO users(id,email,work_email,username)',users);await rows('INSERT INTO user_agencies(user_id,agency_id)',users.map(([id])=>[id,id<=600?10:20]));
 await rows('INSERT INTO communication_inboxes(id,agency_id,kind,identity_key,display_name,from_email,owner_user_id)',Array.from({length:800},(_,i)=>[i+1,i<160?10:20,i===0||i===1?'personal':'shared',i===2?'support':i===3?'legacy':`box${i+1}`,`Box ${i+1}`,i===3?'person2@example.invalid':`box${i+1}@example.invalid`,i<2?i+1:null]));
 await db.query("INSERT INTO email_sender_identities(id,agency_id,identity_key,from_email,display_name) VALUES(1,10,'support','support@example.invalid','Support'),(2,10,'messages','messages@example.invalid','Messages');INSERT INTO communication_inbox_members(inbox_id,user_id) VALUES(2,1),(4,1)");
 const count=Number(process.env.COMMUNICATIONS_SCALE || 2000);measurements.fixture={users:users.length,inboxes:800,conversations:count,messages:count*3,loggedTemplates:count*4,nonNullThreadIds:count};
 await rows('INSERT INTO communication_conversations(id,agency_id,inbox_id,owner_user_id,channel,subject,last_message_at,created_at,external_thread_id)',Array.from({length:count},(_,i)=>[i+1,i%10===9?20:10,(i%5)+1,i%5===1?2:1,'email',i%3===0?'Registration packet':'Scale correspondence','2026-11-30 18:00:00','2026-11-30 17:00:00',`thread-${i+1}`]));
 const messages=[];for(let i=1;i<=count;i++)for(let j=0;j<3;j++)messages.push([(i-1)*3+j+1,i,'inbound',JSON.stringify({email:'external@example.invalid',name:'Synthetic sender'}),`<mail-${i}-${j}@example.invalid>`,'2026-11-30 18:00:00']);
 await rows('INSERT INTO communication_messages(id,conversation_id,direction,from_json,internet_message_id,sent_at)',messages);
 await rows('INSERT INTO user_communications(agency_id,template_type,subject,metadata)',Array.from({length:count*4},(_,i)=>[10,['client_assigned','school_enrollment_packet_status','client_exchange_demo_audit','school_provider_assignment'][i%4],i%3===0?'Registration packet':'Scale correspondence',JSON.stringify({threadId:`unrelated-${i}`,internetMessageId:`<unrelated-${i}@example.invalid>`})]));
 const migration=await readFile(new URL('../../../../database/migrations/1925_inbox_evidence_lookup_indexes.sql',import.meta.url),'utf8');
 const migrationStarted=performance.now();let writing=true,writes=0,maxWriteMs=0;
 const concurrentWriter=(async()=>{while(writing){const started=performance.now();await db.query('UPDATE user_communications SET subject=subject WHERE id=1');maxWriteMs=Math.max(maxWriteMs,performance.now()-started);writes++;await new Promise(resolve=>setTimeout(resolve,5));}})();
 try{await db.query(migration);}finally{writing=false;await concurrentWriter;}
 measurements.migration={ms:performance.now()-migrationStarted,concurrentWrites:writes,maxWriteMs,rows:count*4,algorithm:'INPLACE',lock:'NONE'};
 await db.query(migration); // Repeat safely after partial/retried releases.
 await db.query('ANALYZE TABLE communication_conversations,communication_messages,communication_inboxes,user_communications,user_agencies');
});
afterAll(async()=>{if(process.env.COMMUNICATIONS_RESULTS)await writeFile(process.env.COMMUNICATIONS_RESULTS,JSON.stringify({...measurements,plans:state.plans},null,2)+'\n');if(db)await db.end();if(admin){if(workerIdentityCreated)await admin.query(`DROP USER '${workerUser}'@'localhost','${workerUser}'@'%'`);if(name)await admin.query(`DROP DATABASE ${name}`);await admin.end();}});
it('measures real inbox and summary/list SQL at scale',async()=>{
 const boxes=await timed('inboxes',()=>Inbox.listForAgency({agencyId:10,userId:1,includeActivity:true}));expect(boxes.some(i=>Number(i.id)===2||Number(i.id)===4)).toBe(false);expect(boxes.some(i=>Number(i.id)===1)).toBe(true);
 const options={agencyId:10,userId:1,scopeToUserId:1,groupInboxIds:[3],allowedGroupInboxIds:[],includeGlobal:false};
 const summary=await timed('summary',()=>Conversation.attentionSummary(options));expect(state.queries).toHaveLength(1);expect(summary.unread).toBeGreaterThan(0);measurements.results.summary=summary;
 if(process.env.COMMUNICATIONS_EXPLAIN){for(const [sql,params] of state.queries){const [[plan]]=await db.execute('EXPLAIN FORMAT=JSON '+sql,params);state.plans.push(JSON.parse(plan.EXPLAIN));}}
 const list=await timed('list',()=>Conversation.list({...options,limit:80}));expect(list.length).toBe(80);expect(list.every(c=>![2,3,4].includes(Number(c.inbox_id))&&Number(c.agency_id)===10)).toBe(true);measurements.results.listIds=list.map(r=>r.id);
 const store=createMobileConversaStore({execute:async(sql,params)=>{state.queries.push([sql,params]);return db.execute(sql,params);},query:async(sql,params)=>{state.queries.push([sql,params]);return db.query(sql,params);}});const mobile=await timed('mobile',()=>store.emailInbox(1,{agencyId:10,suite:'email'}));measurements.results.mobileIds=mobile[0].map(r=>r.id);measurements.results.mobileCounts=mobile[1];expect(mobile[0].length).toBeGreaterThan(0);
 const mobileAll=await timed('mobileAll',()=>store.emailInbox(1,{agencyId:10}));expect(mobileAll).toEqual(mobile);
});
it('preserves historical classification for actual thread/message evidence, human replies and demo boundaries',async()=>{
 const start=1000000;
 const cases=[
  ['staff From and subject alone','Provider assignment','support@example.invalid',null,'correspondence'],
  ['untrusted subject','Provider assignment','external@example.invalid',null,'correspondence'],
  ['human reply','Digital enrollment packet','support@example.invalid',null,'correspondence'],
  ['demo before human','DEMO: example','support@example.invalid',null,'demo'],
  ['logged thread','Historical assignment','external@example.invalid','thread-match','provider_assignments'],
  ['logged message','Historical packet','external@example.invalid',null,'enrollment_packets'],
  ['other agency log','Cross agency','external@example.invalid','other-agency','correspondence'],
  ['wrong subject log','Actual subject','external@example.invalid','wrong-subject','correspondence'],
  ['dev client','Client mail','external@example.invalid',null,'demo'],
  ['testing recipient','Testing mail','external@example.invalid',null,'demo'],
  ['QA agency','Mail','external@example.invalid',null,'demo'],
  ['non-email','Not email','support@example.invalid',null,'correspondence'],
  ['long JSON value','Long value','external@example.invalid','x'.repeat(255),'correspondence'],
  ['case insensitive evidence','Mixed evidence','external@example.invalid','mixed-thread','provider_assignments'],
  ['duplicate evidence','Duplicates','external@example.invalid','duplicate-thread','provider_assignments'],
  ['null evidence','Null evidence','external@example.invalid',null,'correspondence'],
  ['array staff From alone','Provider assigned','support@example.invalid',null,'correspondence'],
  ['other agency sender','Provider assignment','other@example.invalid',null,'correspondence'],
  ['full Unicode evidence','Unicode equality','external@example.invalid','ß'.repeat(128),'provider_assignments'],
  ['trusted demo name','Ordinary subject','support@example.invalid',null,'demo'],
  ['untrusted demo name','Ordinary subject','external@example.invalid',null,'correspondence'],
  ['internal assignment','Provider assignment','support@example.invalid',null,'correspondence'],
  ['cancelled human correspondence','Provider assignment','support@example.invalid',null,'correspondence']
 ];
 await db.query("INSERT INTO agencies(id,slug) VALUES(99,'synthetic-qa-tenant');INSERT INTO email_sender_identities(id,agency_id,identity_key,from_email) VALUES(9,20,'other','other@example.invalid');INSERT INTO clients(id,agency_id,created_via_dev_fill) VALUES(1,10,1)");
 for(let n=0;n<cases.length;n++){
  const [label,subject,email,thread]=cases[n],id=start+n;
  await db.execute('INSERT INTO communication_conversations(id,agency_id,inbox_id,owner_user_id,channel,subject,external_thread_id,created_at,last_message_at) VALUES(?,?,?,?,?,?,?,?,?)',[id,n===10?99:10,1,1,n===11?'sms':'email',subject,n===11?'canonical-sms-fixture':thread,'2026-11-30 17:00:00','2026-11-30 18:00:00']);
  await db.execute('INSERT INTO communication_messages(id,conversation_id,direction,from_json,subject,internet_message_id,sent_at) VALUES(?,?,?,?,?,?,?)',[start+n,id,'inbound',JSON.stringify(n===16?[{email}]:{email}),subject,`<case-${n}@example.invalid>`,'2026-11-30 18:00:00']);
  if(n===2||n===3)await db.execute("INSERT INTO communication_messages(id,conversation_id,direction,from_json,in_reply_to) VALUES(?,?,'inbound',?,?)",[start+100+n,id,JSON.stringify({email:'human@example.invalid'}),'<reply@example.invalid>']);
 }
 // SMS hydration reads its canonical carrier log, rather than mirrored email rows.
 await db.execute("INSERT INTO message_logs(id,agency_id,sms_thread_key,direction,created_at) VALUES(?,10,'canonical-sms-fixture','INBOUND','2026-11-30 18:00:00')",[start+11]);
 await db.execute('UPDATE communication_messages SET from_json=? WHERE conversation_id=?',[JSON.stringify({email:'support@example.invalid',name:'Client exchange demo testing'}),start+19]);
 await db.execute('UPDATE communication_messages SET from_json=? WHERE conversation_id=?',[JSON.stringify({email:'external@example.invalid',name:'Client exchange demo testing'}),start+20]);
 await db.execute('UPDATE communication_messages SET is_internal_note=1 WHERE conversation_id=?',[start+21]);
 await db.execute("UPDATE communication_messages SET send_status='cancelled' WHERE conversation_id=?",[start+22]);
 await db.execute("INSERT INTO communication_links(conversation_id,entity_type,entity_id) VALUES(?,'client',1)",[start+8]);
 await db.execute('UPDATE communication_messages SET to_json=? WHERE conversation_id=?',[JSON.stringify([{email:'testing+qa@example.invalid'}]),start+9]);
 const log=async(n,template,metadata,agency=10,subject=cases[n][1])=>db.execute('INSERT INTO user_communications(agency_id,template_type,subject,metadata) VALUES(?,?,?,?)',[agency,template,subject,JSON.stringify(metadata)]);
 await log(4,'client_assigned',{threadId:'thread-match'});await log(5,'intake_packet_completion',{internetMessageId:'<case-5@example.invalid>'});
 await log(6,'client_assigned',{threadId:'other-agency'},20);await log(7,'client_assigned',{threadId:'wrong-subject'},10,'Different subject');
 await log(12,'client_assigned',{threadId:'x'.repeat(255)+'not-the-same'});await log(13,'client_assigned',{threadId:'MIXED-THREAD'});
 await log(14,'client_assigned',{threadId:'duplicate-thread'});await log(14,'client_assigned',{threadId:'duplicate-thread'});await log(15,'client_assigned',{threadId:null});await log(18,'client_assigned',{threadId:'s'.repeat(256)});
 // Thread-level evidence cannot suppress a human message. These four historical
 // fixtures represent independently identified application-generated messages.
 await db.query('UPDATE communication_messages SET is_auto_reply=1 WHERE id IN (?,?,?,?)',[4,13,14,18].map(n=>start+n));
 const old=messageInboxPolicySql({userId:1}),next=messageInboxPolicySql({userId:1,materializedEvidence:true});
 const [classified]=await db.execute(`WITH authorized_conversations AS (SELECT * FROM communication_conversations WHERE id>=${start} LIMIT 18446744073709551615),${messageInboxPolicyCteSql()}
 SELECT c.id,${old.category} AS original_category,${next.category} AS revised_category FROM authorized_conversations c LEFT JOIN inbox_policy_matches inbox_policy ON inbox_policy.conversation_id=c.id ORDER BY c.id`);
 expect(classified).toHaveLength(cases.length);
 for(const row of classified){const n=row.id-start;expect(row.original_category,cases[n][0]).toBe(cases[n][4]);expect(row.revised_category,cases[n][0]).toBe(row.original_category);}
 measurements.classificationCases=cases.length;
});
it('preserves full Unicode and PAD SPACE evidence equality through compact candidate keys',async()=>{
 const pairs=[['Résumé','resume'],['straße','strasse'],['é','e\u0301'],['a ','a'],['a\u00a0','a'],['a\u3000','a'],['a\0','a'],['ﬀ','ff'],['Ⅰ','i'],['K','k'],['İ','i'],['😀','😁'],['ß'.repeat(1500),'ss'.repeat(1500)],['a','ab'],['Thread-1','thread-2'],['x'.repeat(255),'x'.repeat(255)+'suffix'],['a b','ab'],[null,'null'],[null,null]];
 for(let n=0;n<pairs.length;n++){
  const [[row]]=await db.query(`SELECT a COLLATE utf8mb4_unicode_ci=b COLLATE utf8mb4_unicode_ci AS original_equal,
    ${messageEvidenceKeySql('a')}=${messageEvidenceKeySql('b')} AS key_equal,
    (${messageEvidenceKeySql('a')}=${messageEvidenceKeySql('b')} AND a COLLATE utf8mb4_unicode_ci=b COLLATE utf8mb4_unicode_ci) AS matched
    FROM (SELECT CONVERT(? USING utf8mb4) AS a,CONVERT(? USING utf8mb4) AS b) evidence`,pairs[n]);
  expect(row.matched,`Unicode pair ${n}`).toBe(row.original_equal);
  if(row.original_equal===1)expect(row.key_equal,`Unicode key pair ${n}`).toBe(1);
 }
 expect(()=>messageEvidenceKeySql('a; SELECT 1')).toThrow('Invalid evidence column');
 expect(()=>messageEvidenceKeySql('a','untrusted')).toThrow('Invalid evidence metadata key');
 measurements.unicodeCandidateKeyCases=pairs.length;
});
it('rechecks full canonical message and thread IDs even when candidate keys collide',async()=>{
 const base=2000000;
 await db.execute("INSERT INTO agencies(id,slug,name) VALUES(1234,'collision-fixture','Synthetic collision fixture')");
 for(let n=0;n<2;n++){
  await db.execute("INSERT INTO communication_conversations(id,agency_id,inbox_id,owner_user_id,channel,subject,external_thread_id) VALUES(?,1234,NULL,1,'email','Collision subject',?)",[base+n,n===0?'actual-thread':'different-thread']);
  await db.execute("INSERT INTO communication_messages(id,conversation_id,direction,internet_message_id) VALUES(?,?,'inbound',?)",[base+n,base+n,n===0?'actual-message':'different-message']);
 }
 await db.execute("INSERT INTO user_communications(agency_id,template_type,subject,metadata) VALUES(1234,'client_assigned','Collision subject',?)",[JSON.stringify({threadId:'actual-thread',internetMessageId:'actual-message'})]);
 let forced=messageInboxPolicyCteSql();
 for(const args of [['c.external_thread_id'],['pm.internet_message_id'],['pu.metadata','threadId'],['pu.metadata','internetMessageId']]){
  const expression=messageEvidenceKeySql(...args),key=forced.includes(expression)?expression:args[1]==='threadId'?'pu.inbox_thread_key':'pu.inbox_message_key';expect(forced).toContain(key);forced=forced.replaceAll(key,'0');
 }
 // The collision injection must apply to both sides of the exact-message lookup.
 forced=forced.replaceAll('notice_source.inbox_message_key','0');
 const original=messageInboxPolicySql({userId:1}),materialized=messageInboxPolicySql({userId:1,materializedEvidence:true});
 const [classified]=await db.query(`WITH authorized_conversations AS (SELECT * FROM communication_conversations WHERE agency_id=1234 LIMIT 18446744073709551615),${forced}
 SELECT c.id,${original.category} AS original_category,${materialized.category} AS revised_category FROM authorized_conversations c LEFT JOIN inbox_policy_matches inbox_policy ON inbox_policy.conversation_id=c.id ORDER BY c.id`);
 expect(classified.map(r=>r.original_category)).toEqual(['provider_assignments','correspondence']);
 expect(classified.map(r=>r.revised_category)).toEqual(classified.map(r=>r.original_category));
 measurements.forcedCandidateKeyCollisionRows=classified.length;
});
it('keeps inferred, ambiguous, explicit and cross-agency mailbox ownership identical to the original policy',async()=>{
 await db.query("UPDATE users SET work_email='PERSON2@example.invalid' WHERE id=3;INSERT INTO communication_inboxes(id,agency_id,kind,identity_key,display_name,from_email,owner_user_id) VALUES(9001,10,'shared','ambiguous','Ambiguous','person2@example.invalid',NULL),(9002,20,'shared','cross-tenant','Other agency','person1@example.invalid',NULL),(9003,10,'personal','explicit','Explicit','person2@example.invalid',1),(9004,NULL,'shared','global','Global','global@example.invalid',NULL)");
 for(const userId of [1,2,3]){
  const [rows]=await db.execute(`WITH ${mailboxAccessCteSql({agencyId:10})} SELECT i.id,${privateMailboxVisibilitySql(userId)} AS original_visibility,${resolvedMailboxVisibilitySql(userId)} AS revised_visibility FROM mailbox_access i WHERE i.id IN(1,2,4,9001,9003,9004)`);
  for(const row of rows)expect(row.revised_visibility,`viewer ${userId} inbox ${row.id}`).toBe(row.original_visibility);
  const boxes=await Inbox.listForAgency({agencyId:10,userId});expect(boxes.some(b=>b.id===9002)).toBe(false);expect(boxes.some(b=>b.id===9001)).toBe(false);
 }
 // Neither prior inbox membership nor an assignment overrides private ownership.
 const list=await Conversation.list({agencyId:10,userId:1,scopeToUserId:1,groupInboxIds:[3],allowedGroupInboxIds:[],limit:200});expect(list.every(c=>![2,4].includes(c.inbox_id))).toBe(true);
 const mobile=createMobileConversaStore(db);const [privateRows]=await db.execute('SELECT id FROM communication_conversations WHERE inbox_id IN(2,4)');const denied=new Set(privateRows.map(r=>r.id));expect((await mobile.emails(1,{agencyId:10})).every(c=>!denied.has(c.id))).toBe(true);
});
it('supports parallel summaries, lists, inboxes and mobile requests without zero-count fallbacks',async()=>{
 const opts={agencyId:10,userId:1,scopeToUserId:1,groupInboxIds:[3],allowedGroupInboxIds:[],includeGlobal:false};
 const expected=await Conversation.attentionSummary(opts);measurements.summaryReuse=[expected.unread];for(let n=0;n<5;n++){const next=await Conversation.attentionSummary(opts);expect(next).toEqual(expected);measurements.summaryReuse.push(next.unread);}expect(expected.unread).toBeGreaterThan(0);
 const t=performance.now();const completed=await Promise.all(Array.from({length:4},async()=>{
  const [summary,list,boxes,mobile]=await Promise.all([Conversation.attentionSummary(opts),Conversation.list({...opts,limit:80}),Inbox.listForAgency({agencyId:10,userId:1}),createMobileConversaStore(db).emailInbox(1,{agencyId:10})]);
  expect(summary).toEqual(expected);expect(list).toHaveLength(80);expect(boxes.length).toBeGreaterThan(0);expect(mobile[1].some(r=>r.unread>0)).toBe(true);return true;
 }));measurements.concurrency={requests:16,completed:completed.length*4,ms:Math.round(performance.now()-t),poolConnections:8};
});
it('recovers after a real MySQL statement timeout and propagates errors rather than cached/fabricated counts',async()=>{
 await expect(db.execute('SELECT /*+ MAX_EXECUTION_TIME(1) */ COUNT(*) FROM communication_messages a JOIN communication_messages b ON SHA2(a.internet_message_id,256)=SHA2(b.internet_message_id,256)')).rejects.toMatchObject({code:'ER_QUERY_TIMEOUT'});
 const result=await Conversation.attentionSummary({agencyId:10,userId:1,scopeToUserId:1,includeGlobal:false});expect(result.unread).toBeGreaterThan(0);measurements.statementTimeoutRecovery=true;
});
it('provisions changed sender inboxes concurrently and performs no writes on a settled configuration',async()=>{
 await rows('INSERT INTO email_sender_identities(id,agency_id,identity_key,display_name,from_email)',Array.from({length:40},(_,i)=>[100+i,10,`sync${i}`,`Synthetic ${i}`,`sync${i}@example.invalid`]));
 await timed('concurrentProvisioning',()=>Promise.all(Array.from({length:24},()=>Inbox.ensureFromSenderIdentities(10))));
 const [[count]]=await db.query("SELECT COUNT(*) AS n FROM communication_inboxes WHERE agency_id=10 AND identity_key LIKE 'sync%'");expect(count.n).toBe(40);
 state.queries=[];await Inbox.ensureFromSenderIdentities(10);expect(state.queries).toHaveLength(1);expect(state.queries[0][0]).toMatch(/^SELECT/);measurements.provisioning={concurrentRequests:24,created:40,unchangedWrites:0};
});
it('synchronizes sender changes across independent application processes without insert-select deadlocks',async()=>{
 await db.query("UPDATE email_sender_identities SET display_name=CONCAT('Updated synthetic ',id) WHERE agency_id=10");
 const source=`import Inbox from ${JSON.stringify(new URL('../../models/CommunicationInbox.model.js',import.meta.url).href)};import pool from ${JSON.stringify(new URL('../../config/database.js',import.meta.url).href)};try {await Inbox.ensureFromSenderIdentities(10);}finally {await pool.end();}`;
 // Docker's loopback-published port presents the bridge address to MySQL.
 // The second account is confined to this disposable schema's two fixture tables.
 await admin.query(`CREATE USER '${workerUser}'@'localhost' IDENTIFIED BY 'communications_fixture_only';CREATE USER '${workerUser}'@'%' IDENTIFIED BY 'communications_fixture_only'`);workerIdentityCreated=true;
 for(const host of ['localhost','%'])await admin.query(`GRANT SELECT ON ${name}.email_sender_identities TO '${workerUser}'@'${host}';GRANT SELECT,INSERT,UPDATE ON ${name}.communication_inboxes TO '${workerUser}'@'${host}'`);
 const env={PATH:process.env.PATH,NODE_ENV:'test',SKIP_DB_CONNECT:'1',DB_HOST:socketPath || '127.0.0.1',DB_PORT:String(isolatedPort || 1),DB_USER:workerUser,DB_PASSWORD:'communications_fixture_only',DB_NAME:name};
 const t=performance.now();await Promise.all(Array.from({length:8},()=>promisify(execFile)(process.execPath,['--input-type=module','--eval',source],{cwd:new URL('../../../',import.meta.url),env,timeout:30000,maxBuffer:20000})));
 const [[mismatch]]=await db.query('SELECT COUNT(*) AS n FROM communication_inboxes i JOIN email_sender_identities e ON e.agency_id=i.agency_id AND e.identity_key=i.identity_key WHERE e.agency_id=10 AND NOT(i.display_name<=>e.display_name)');expect(mismatch.n).toBe(0);measurements.crossProcessProvisioning={processes:8,ms:Math.round(performance.now()-t),mismatchedRows:0};
});
it('rechecks departmental group and active agency membership on the next desktop/mobile read',async()=>{
 const opts={agencyId:10,userId:1,scopeToUserId:1,groupInboxIds:[3],groupOnly:true,includeGlobal:false};
 expect((await Conversation.list({...opts,allowedGroupInboxIds:[3]})).length).toBeGreaterThan(0);
 expect(await Conversation.list({...opts,allowedGroupInboxIds:[]})).toEqual([]);
 let keys=['support'];
 const store=createMobileConversaStore(db,{listAgencies:async()=>{const [agencies]=await db.execute('SELECT a.* FROM agencies a JOIN user_agencies ua ON ua.agency_id=a.id WHERE ua.user_id=1 AND ua.is_active=1');return {agencies};},groupKeys:async()=>keys});
 expect((await store.emails(1,{agencyId:10,suite:'groups'})).length).toBeGreaterThan(0);
 keys=[];expect(await store.emails(1,{agencyId:10,suite:'groups'})).toEqual([]);
 await db.execute('UPDATE user_agencies SET is_active=0 WHERE user_id=1 AND agency_id=10');
 expect(await store.emails(1,{agencyId:10})).toEqual([]);
 await db.execute('UPDATE user_agencies SET is_active=1 WHERE user_id=1 AND agency_id=10');
 expect((await store.emails(1,{agencyId:10})).length).toBeGreaterThan(0);
});

it('binds search text containing SQL punctuation and literal question marks safely',async()=>{
 const [before]=await db.execute('SELECT COUNT(*) AS n FROM communication_conversations');
 expect(await Conversation.list({agencyId:10,userId:1,q:"?'; DROP TABLE communication_conversations; --"})).toEqual([]);
 const [after]=await db.execute('SELECT COUNT(*) AS n FROM communication_conversations');expect(after).toEqual(before);
});
it('records prepared versus text protocol behavior and keeps repeated text aggregates exact',async()=>{
 const opts={agencyId:10,userId:1,scopeToUserId:1,groupInboxIds:[3],allowedGroupInboxIds:[],includeGlobal:false};
 state.queries=[];const expected=await Conversation.attentionSummary(opts),[sql,params]=state.queries[0];
 const connection=await db.getConnection();const prepared=[],text=[];
 try{for(let n=0;n<3;n++){const [rows]=await connection.execute(sql,params);prepared.push(rows.reduce((n,r)=>n+Number(r.unread_count),0));}
 for(let n=0;n<3;n++){const [rows]=await connection.query(sql,params);text.push(rows.reduce((n,r)=>n+Number(r.unread_count),0));}
 }finally{connection.release();}
 expect(text).toEqual(Array(3).fill(expected.unread));measurements.protocolComparison={preparedUnread:prepared,textUnread:text,expectedUnread:expected.unread};
});

it('keeps filtered unread pages stable in both sort directions before hydrating previews',async()=>{
 const opts={agencyId:10,userId:1,scopeToUserId:1,groupInboxIds:[3],allowedGroupInboxIds:[],includeGlobal:false,filter:'unread'};
 for(const sort of ['newest','oldest']){
  const whole=await Conversation.list({...opts,sort,limit:20});
  const [first,second]=await Promise.all([Conversation.list({...opts,sort,limit:10}),Conversation.list({...opts,sort,limit:10,offset:10})]);
  expect(whole).toHaveLength(20);expect(new Set(whole.map(r=>r.id)).size).toBe(20);
  expect([...first,...second].map(r=>r.id)).toEqual(whole.map(r=>r.id));
  expect(whole.every(r=>r.is_unread&&r.message_category==='correspondence'),JSON.stringify(whole.filter(r=>!r.is_unread||r.message_category!=='correspondence').map(({id,message_category,is_unread,forced_unread,last_read_at,last_inbound_at,is_snoozed})=>({id,message_category,is_unread,forced_unread,last_read_at,last_inbound_at,is_snoozed})))).toBe(true);
 }
});

it('serves concurrent synthetic HTTP reads and recovers after a database failure',async()=>{
 const opts={agencyId:10,userId:1,scopeToUserId:1,groupInboxIds:[3],allowedGroupInboxIds:[],includeGlobal:false};
 // Read-only adapters over the real models/store; synthetic fixture principal,
 // no production sessions, signing secrets, messages or application records.
 const server=createServer(async(req,res)=>{
  try{
   const url=new URL(req.url,'http://fixture.invalid');
   if(url.searchParams.has('timeout'))await db.execute('SELECT /*+ MAX_EXECUTION_TIME(1) */ COUNT(*) FROM communication_messages a JOIN communication_messages b ON SHA2(a.internet_message_id,256)=SHA2(b.internet_message_id,256)');
   const result=url.pathname==='/summary'?await Conversation.attentionSummary(opts)
    :url.pathname==='/conversations'?await Conversation.list({...opts,limit:80})
    :url.pathname==='/inboxes'?await Inbox.listForAgency({agencyId:10,userId:1})
    :await createMobileConversaStore(db).emailInbox(1,{agencyId:10});
   res.setHeader('Content-Type','application/json');res.end(JSON.stringify(result));
  }catch(error){(measurements.httpErrors ||= []).push({path:new URL(req.url,'http://fixture.invalid').pathname,code:error.code,injected:req.url.includes('timeout=1')});res.statusCode=500;res.end(JSON.stringify({error:{code:error.code}}));}
 });
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 const origin=`http://127.0.0.1:${server.address().port}`;
 try{
  const durations=[];const t=performance.now();await Promise.all(Array.from({length:4},()=>['summary','conversations','inboxes','mobile']).flat().map(async path=>{
   const start=performance.now(),response=await fetch(`${origin}/${path}`),data=await response.json();expect(response.status,`${path}: ${data.error?.code || 'response'}`).toBe(200);
   if(path==='summary')expect(data.unread).toBeGreaterThan(0);else if(path==='mobile')expect(data[1].some(row=>row.unread>0)).toBe(true);else expect(data.length).toBeGreaterThan(0);
   durations.push(Math.round(performance.now()-start));
  }));
  const failed=await fetch(`${origin}/summary?timeout=1`);expect(failed.status).toBe(500);expect(await failed.json()).toEqual({error:{code:'ER_QUERY_TIMEOUT'}});
  const recovered=await fetch(`${origin}/summary`);expect(recovered.status).toBe(200);expect((await recovered.json()).unread).toBeGreaterThan(0);
  measurements.concurrentHttp={requests:16,successes:16,ms:Math.round(performance.now()-t),maxRequestMs:Math.max(...durations),failedReadStatus:500,recoveredStatus:200,fixtureAdapters:true};
 }finally{await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));}
});

it('keeps navigation unread counts identical under tenant, mailbox, channel and department filters', async () => {
 const cases = [
  { agencyId:10,userId:1,scopeToUserId:1,includeGlobal:false },
  { agencyId:10,userId:2,scopeToUserId:2,includeGlobal:false },
  { agencyId:20,userId:601,scopeToUserId:601,includeGlobal:false },
  { agencyId:10,userId:1,scopeToUserId:1,groupInboxIds:[3],allowedGroupInboxIds:[],includeGlobal:true },
  { agencyId:10,userId:1,scopeToUserId:1,groupInboxIds:[3],allowedGroupInboxIds:[3],includeGlobal:false },
  { agencyId:10,userId:1,scopeToUserId:1,groupInboxIds:[3],allowedGroupInboxIds:[3],groupOnly:true,includeGlobal:false },
  { agencyId:10,userId:1,scopeToUserId:1,channel:'email',includeGlobal:false },
  { agencyId:10,userId:1,scopeToUserId:1,channel:'sms',hideSupportReminderSms:true,includeGlobal:false }
 ];
 for(const opts of cases){
  const full=await Conversation.attentionSummary(opts),nav=await Conversation.attentionSummary({...opts,unreadOnly:true});
  expect(nav.unread).toBe(full.unread);
  expect(Object.fromEntries(Object.entries(nav.unreadByChannel).filter(([,n])=>n))).toEqual(Object.fromEntries(Object.entries(full.unreadByChannel).filter(([,n])=>n)));
 }
 const opts=cases[0],before=await Conversation.attentionSummary({...opts,unreadOnly:true});
 const [visible]=await Conversation.list({...opts,filter:'unread',limit:1});
 expect(visible).toBeDefined();await Conversation.markRead(visible.id,1);
 expect((await Conversation.attentionSummary({...opts,unreadOnly:true})).unread).toBe(before.unread-1);
 await Conversation.markUnread(visible.id,1);
 expect((await Conversation.attentionSummary({...opts,unreadOnly:true})).unread).toBe(before.unread);
});

it('loads event staffing with real distinct previews, full counts and independent request totals',async()=>{
 await db.query(`CREATE TABLE company_event_session_dates(id INT PRIMARY KEY,company_event_id INT);
 CREATE TABLE company_event_session_providers(session_date_id INT,provider_user_id INT);
 CREATE TABLE company_event_session_provider_requests(session_date_id INT,status VARCHAR(30));
 INSERT INTO company_event_session_dates VALUES(1,21),(2,21),(3,22),(4,999);
 INSERT INTO company_event_session_provider_requests VALUES(1,'pending'),(1,'APPROVED'),(2,'PENDING'),(3,'PENDING'),(4,'PENDING')`);
 await rows('INSERT INTO company_event_session_providers(session_date_id,provider_user_id)',[
  ...Array.from({length:12},(_,i)=>[1,i+1]),[2,1],[2,2],[3,15],[4,20]
 ]);
 const reads=[];const result=await loadSchoolEventStaffing({execute:async(...args)=>{reads.push(args);return db.execute(...args);}},[21,22,23]);
 expect(reads).toHaveLength(3);expect(result.get(21).assigned).toBe(12);expect(result.get(21).assignedProviders).toHaveLength(8);
 expect(new Set(result.get(21).assignedProviders.map(r=>r.id)).size).toBe(8);expect(result.get(21).pending).toBe(2);
 expect(result.get(22).assigned).toBe(1);expect(result.get(22).pending).toBe(1);expect(result.get(23)).toEqual({assigned:0,assignedProviders:[],pending:0});
 expect(result.has(999)).toBe(false);
 const warnings=await loadSchoolEventWarningCounts(db,[21,22,23]);
 expect(warnings.get(21)).toEqual({assigned:14,pending:2});expect(warnings.get(22)).toEqual({assigned:1,pending:1});
 measurements.schoolEventStaffing={events:3,queries:reads.length,previewLimit:8,trueDistinctCount:12};
});

it('measures navigation after most correspondence has been read without changing counts or caching access',async()=>{
 await db.query(`INSERT INTO communication_conversation_reads(conversation_id,user_id,last_read_at,forced_unread)
  SELECT id,1,NOW(),0 FROM communication_conversations
  ON DUPLICATE KEY UPDATE last_read_at=NOW(),forced_unread=0`);
 await db.query('UPDATE communication_conversation_reads SET forced_unread=1 WHERE user_id=1 AND conversation_id IN(1,3,4,5)');
 const opts={agencyId:10,userId:1,scopeToUserId:1,includeGlobal:false};
 const full=await timed('navigationFullSummary',()=>Conversation.attentionSummary(opts));
 const nav=await timed('navigationUnreadOnly',()=>Conversation.attentionSummary({...opts,unreadOnly:true}));
 expect(nav.unread).toBe(full.unread);expect(nav.unread).toBeGreaterThan(0);
 measurements.navigation={fullUnread:full.unread,navigationUnread:nav.unread,
  speedup:measurements.timings.navigationFullSummary.ms/measurements.timings.navigationUnreadOnly.ms};
});


it('measures mixed concurrent scoped traffic with queue, SQL and request timings',async()=>{
 // Mostly read history, recent and old activity, unknown/spam/archive/snooze,
 // personal and departmental mail, two users and two agencies. No result cache.
 await db.query(`DELETE FROM communication_conversation_reads;
 INSERT INTO communication_conversation_reads(conversation_id,user_id,last_read_at,forced_unread)
 SELECT id,1,NOW(),MOD(id,100)=0 FROM communication_conversations WHERE MOD(id,20)<17;
 INSERT INTO communication_conversation_reads(conversation_id,user_id,last_read_at,forced_unread)
 SELECT id,2,NOW(),0 FROM communication_conversations WHERE MOD(id,10)<8;
 UPDATE communication_conversations SET
 last_message_at=DATE_SUB(NOW(),INTERVAL MOD(id,365) DAY),
 is_unknown_sender=MOD(id,31)=0,is_spam=MOD(id,97)=0,
 archived_at=IF(MOD(id,83)=0,NOW(),NULL),
 snoozed_until=IF(MOD(id,47)=0,DATE_ADD(NOW(),INTERVAL 1 DAY),NULL),
 status=IF(MOD(id,4)=0,'resolved','needs_reply'),
 owner_user_id=IF(agency_id=20,601,owner_user_id) WHERE id<1000000;
 INSERT INTO support_tickets(id,agency_id,status,claimed_by_user_id,source_channel,subject)
 SELECT id,agency_id,IF(MOD(id,7)=0,'waiting','new'),IF(MOD(id,11)=0,1,NULL),'email',subject
 FROM communication_conversations WHERE inbox_id=3 AND id<1000000;
 UPDATE communication_conversations c JOIN support_tickets t ON t.id=c.id SET c.support_ticket_id=t.id;
 UPDATE communication_messages SET direction=IF(MOD(id,3)=0,'outbound','inbound'),
 send_status=IF(MOD(id,151)=0,'cancelled','sent') WHERE conversation_id<1000000;
 INSERT INTO user_communications(agency_id,template_type,subject,metadata)
 SELECT agency_id,'client_assigned',subject,JSON_OBJECT('threadId',external_thread_id)
 FROM communication_conversations WHERE MOD(id,23)=0 AND id<1000000`);
 const cases=[
  {agencyId:10,userId:1,scopeToUserId:1,groupInboxIds:[3],allowedGroupInboxIds:[],includeGlobal:false},
  {agencyId:10,userId:2,scopeToUserId:2,includeGlobal:false,channel:'email'},
  {agencyId:10,userId:1,scopeToUserId:1,groupInboxIds:[3],allowedGroupInboxIds:[3],groupOnly:true,includeGlobal:false},
  {agencyId:20,userId:601,scopeToUserId:601,includeGlobal:false}
 ];
 const expected=await Promise.all(cases.map(async options=>({summary:await Conversation.attentionSummary(options),list:(await Conversation.list({...options,limit:40})).map(row=>row.id),navigation:await Conversation.attentionSummary({...options,unreadOnly:true})})));
 const metrics=[],requests=[];const observed=value=>metrics.push(value);channel('communications.read').subscribe(observed);
 const workloads=cases.flatMap((options,index)=>[
  {kind:'summary',run:()=>Conversation.attentionSummary(options),expected:expected[index].summary},
  {kind:'list',run:async()=>(await Conversation.list({...options,limit:40})).map(row=>row.id),expected:expected[index].list},
  {kind:'navigation',run:()=>Conversation.attentionSummary({...options,unreadOnly:true}),expected:expected[index].navigation},
  {kind:'unread',run:()=>Conversation.list({...options,filter:'unread',limit:40})}
 ]);
 const server=createServer(async(req,res)=>{
  const index=Number(new URL(req.url,'http://fixture.invalid').searchParams.get('index')),job=workloads[index];
  const started=performance.now();
  try{const result=await job.run();if(job.expected)expect(result).toEqual(job.expected);
   res.setHeader('Content-Type','application/json');res.end(JSON.stringify({ok:true}));
   requests.push({kind:job.kind,status:200,ms:performance.now()-started});
  }catch(error){requests.push({kind:job.kind,status:500,code:error.code||'assertion',ms:performance.now()-started});res.statusCode=500;res.end('{}');}
 });
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 const origin=`http://127.0.0.1:${server.address().port}`;
 const cpu=async()=>process.env.COMMUNICATIONS_MYSQL_CONTAINER?Number((await promisify(execFile)('docker',['exec',process.env.COMMUNICATIONS_MYSQL_CONTAINER,'cat','/sys/fs/cgroup/cpu.stat'])).stdout.match(/usage_usec (\d+)/)[1]):null;
 const cpuBefore=await cpu(),started=performance.now();
 try{for(let wave=0;wave<3;wave++)await Promise.all(workloads.map(async(_,index)=>expect((await fetch(`${origin}/?index=${index}`)).status).toBe(200)));}
 finally{
  const ms=performance.now()-started,cpuAfter=await cpu();
  channel('communications.read').unsubscribe(observed);await new Promise(resolve=>server.close(resolve));
  const percentile=(values,p)=>{const sorted=values.toSorted((a,b)=>a-b);return sorted[Math.min(sorted.length-1,Math.floor(sorted.length*p))]||0;};
  measurements.mixedTraffic={requests:requests.length,concurrency:16,waves:3,ms,errors:requests.filter(r=>r.status!==200),
   requestP50Ms:percentile(requests.map(r=>r.ms),.5),requestP95Ms:percentile(requests.map(r=>r.ms),.95),requestMaxMs:Math.max(...requests.map(r=>r.ms)),
   queueP95Ms:percentile(metrics.map(r=>r.queueMs),.95),sqlP95Ms:percentile(metrics.map(r=>r.sqlMs),.95),
   databaseCpuMs:cpuBefore===null?null:(cpuAfter-cpuBefore)/1000,databaseCpuCores:cpuBefore===null?null:(cpuAfter-cpuBefore)/1000/ms,metrics};
 }
 expect(requests).toHaveLength(48);expect(requests.every(r=>r.status===200)).toBe(true);
});
