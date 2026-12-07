import {afterAll,beforeAll,beforeEach,expect,it,vi} from 'vitest';
import mysql from 'mysql2/promise';
import {readFile} from 'node:fs/promises';
import {applyConversaPackageMigrations} from './fixtures/conversaPackageMigrations.js';
const state=vi.hoisted(()=>({db:null}));
vi.mock('../../config/database.js',()=>({default:{execute:(...args)=>state.db.execute(...args),query:(...args)=>state.db.query(...args),getConnection:()=>state.db.getConnection()},onTableWrite:vi.fn()}));
vi.mock('../parentContact.service.js',()=>({syncEmailParentContact:async()=>{}}));
vi.mock('../../models/UserCommunicationContact.model.js',()=>({default:{isBlocked:async()=>null}}));
import Conversation from '../../models/CommunicationConversation.model.js';
import {createFamilyNotificationReplyRouter} from '../familyNotificationReplyRouting.service.js';
import {persistInboundEmail} from '../inboundEmailPersistence.service.js';
import {recordExplicitAssignment} from '../communicationRoutingProvenance.service.js';
import {runUnknownSenderReclassificationTick} from '../senderTrust.service.js';
const socket=process.env.SCHOOL_FAMILY_TEST_SOCKET || process.env.CONVERSA_TEST_MYSQL_SOCKET;
const enabled=!!socket&&(socket.startsWith('/private/tmp/pt-school-family-validation-') || socket.startsWith('/tmp/conversa-candidate-mysql-'))&&socket.endsWith('/mysql.sock');
const name=`codex_family_release_${process.pid}`;
let admin,route;
const reply={fromEmail:'parent@example.test',messageId:'<reply@example.test>',inReplyTo:'<direct@example.test>',referencesHeader:'<newer@example.test>',subject:'Re: Session',bodyText:'Received, thanks.',gmailPayload:{headers:[{name:'From',value:'Parent <parent@example.test>'},{name:'Authentication-Results',value:'mx.google.com; dmarc=pass header.from=example.test'}]}};
const providerInbox=(id,filter='all',agencyId=2)=>Conversation.list({agencyId,userId:id,scopeToUserId:id,isAdminViewer:false,filter,channel:'email',includeGlobal:false,limit:80});
beforeAll(async()=>{
 if(!enabled)return;
 admin=await mysql.createConnection({socketPath:socket,user:'root',multipleStatements:true});
 await admin.query(`CREATE DATABASE ${name} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
 state.db=mysql.createPool({socketPath:socket,user:'root',database:name,connectionLimit:5,multipleStatements:true,charset:'utf8mb4_unicode_ci',timezone:'Z'});
 await state.db.query(`CREATE TABLE agencies(id INT PRIMARY KEY,slug VARCHAR(100),name VARCHAR(100),organization_type VARCHAR(30),is_active BOOLEAN DEFAULT 1,is_archived BOOLEAN DEFAULT 0,feature_flags JSON,logo_url VARCHAR(255),logo_path VARCHAR(255),icon_id INT);
 CREATE TABLE users(id INT PRIMARY KEY,role VARCHAR(40) DEFAULT 'provider',email VARCHAR(255),work_email VARCHAR(255) COLLATE utf8mb4_0900_ai_ci,personal_email VARCHAR(255),username VARCHAR(255),first_name VARCHAR(40),last_name VARCHAR(40),is_active BOOLEAN DEFAULT 1,is_archived BOOLEAN DEFAULT 0,terminated_at DATETIME,status VARCHAR(30) DEFAULT 'ACTIVE',profile_photo_path VARCHAR(255));
 CREATE TABLE user_agencies(user_id INT,agency_id INT,is_active BOOLEAN DEFAULT 1,has_billing_access BOOLEAN DEFAULT 0,PRIMARY KEY(user_id,agency_id),KEY(agency_id));
 CREATE TABLE email_sender_identities(id INT PRIMARY KEY,agency_id INT,identity_key VARCHAR(100),display_name VARCHAR(255),from_email VARCHAR(255),reply_to VARCHAR(255),signature_image_url VARCHAR(255),signature_image_path VARCHAR(255),is_active BOOLEAN DEFAULT 1,KEY(agency_id));
 CREATE TABLE support_tickets(id INT PRIMARY KEY,agency_id INT,status VARCHAR(40),claimed_by_user_id INT,school_organization_id INT,source_channel VARCHAR(30),subject VARCHAR(500),source_email_from VARCHAR(255),source_email_recipients TEXT);
 CREATE TABLE support_ticket_messages(id INT PRIMARY KEY);
 CREATE TABLE support_ticket_email_messages(id INT PRIMARY KEY,ticket_id INT,direction VARCHAR(20),send_status VARCHAR(30),from_email VARCHAR(255),from_name VARCHAR(255),internet_message_id VARCHAR(255),sent_at DATETIME,created_at DATETIME,KEY(ticket_id));`);
 let foundation=await readFile(new URL('../../../../database/migrations/1310_unified_communications_inbox.sql',import.meta.url),'utf8');
 await state.db.query(foundation.split('-- Seed shared inboxes')[0]);
 await state.db.query(`ALTER TABLE communication_inboxes ADD owner_user_id INT;
 ALTER TABLE communication_conversations ADD is_spam BOOLEAN DEFAULT 0, ADD is_unknown_sender BOOLEAN DEFAULT 0;
 ALTER TABLE communication_messages ADD send_status VARCHAR(30) DEFAULT 'received', ADD auto_reply_kind VARCHAR(60);
 ALTER TABLE communication_conversation_reads MODIFY last_read_at DATETIME NULL, ADD forced_unread BOOLEAN DEFAULT 0;
 CREATE TABLE user_communications(id INT AUTO_INCREMENT PRIMARY KEY,agency_id INT,template_type VARCHAR(100),subject VARCHAR(500),metadata JSON,KEY idx_communications_inbox_category(agency_id,template_type,subject(191)));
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
 await state.db.query(`ALTER TABLE users ADD status_expires_at DATETIME;
 ALTER TABLE clients ADD email VARCHAR(255);
 ALTER TABLE client_guardians ADD id INT AUTO_INCREMENT PRIMARY KEY, ADD permissions_json JSON;
 ALTER TABLE communication_conversations ADD sender_trust VARCHAR(30) DEFAULT 'unknown';
 ALTER TABLE communication_messages ADD is_group_email BOOLEAN DEFAULT 0, ADD is_auto_reply BOOLEAN DEFAULT 0, ADD suppress_push BOOLEAN DEFAULT 0;
 ALTER TABLE user_communications ADD client_id INT, ADD recipient_address VARCHAR(255), ADD channel VARCHAR(20), ADD delivery_status VARCHAR(20);
 CREATE TABLE appointments(id INT PRIMARY KEY,agency_id INT,provider_user_id INT);
 CREATE TABLE appointment_participants(appointment_id INT,client_id INT);
 CREATE TABLE agency_contacts(client_id INT,agency_id INT,is_active BOOLEAN,email VARCHAR(255));
 CREATE TABLE communication_email_receipts(inbox_id INT,delivery_hash VARCHAR(64),message_id INT,UNIQUE(inbox_id,delivery_hash));
 CREATE TABLE cancellation_email_receipts(id INT PRIMARY KEY,agency_id INT,client_id INT,communication_id INT,delivery_status VARCHAR(20),confirmed_at DATETIME);
 INSERT INTO agencies(id,slug,name) VALUES(2,'synthetic-family','Synthetic family agency'),(3,'other-family','Other synthetic agency');
 INSERT INTO users(id,role,first_name,last_name,email,username) VALUES(9,'client_guardian','Synthetic','Guardian','parent@example.test','parent@example.test'),(12,'provider','Synthetic','Provider','provider@example.test','provider@example.test'),(13,'provider','Other','Provider','other@example.test','other@example.test');
 INSERT INTO user_agencies(user_id,agency_id) VALUES(9,2),(12,2),(13,2);
 INSERT INTO clients(id,agency_id,provider_id,full_name,initials) VALUES(7,2,12,'Synthetic child','Syn Chi'),(8,2,12,'Synthetic sibling','Syn Sib');
 INSERT INTO client_guardians(client_id,guardian_user_id,relationship_type,access_enabled,permissions_json) VALUES(7,9,'parent',1,JSON_OBJECT()),(8,9,'parent',1,JSON_OBJECT());
 INSERT INTO email_sender_identities(id,agency_id,identity_key,from_email,display_name) VALUES(1,2,'messages','messages@example.test','Messages');
 INSERT INTO communication_inboxes(id,agency_id,sender_identity_id,identity_key,display_name,from_email) VALUES(1,2,1,'messages','Messages','messages@example.test');
 INSERT INTO appointments(id,agency_id,provider_user_id) VALUES(20,2,12),(21,2,13);
 INSERT INTO appointment_participants VALUES(20,7),(21,7);`);
 await state.db.query(await readFile(new URL('../../../../database/migrations/1925_inbox_evidence_lookup_indexes.sql',import.meta.url),'utf8'));
 await state.db.query(`ALTER TABLE clients ADD organization_id INT,ADD status VARCHAR(30) DEFAULT 'ACTIVE';
 ALTER TABLE users ADD sees_clients BOOLEAN DEFAULT 1,ADD has_provider_access BOOLEAN DEFAULT 0;
 ALTER TABLE user_agencies ADD agency_role VARCHAR(40);
 ALTER TABLE appointments ADD business_type VARCHAR(40) DEFAULT 'mental_health',ADD learning_context_json JSON,ADD service_location_id INT;
 ALTER TABLE client_provider_assignments ADD organization_id INT;
 CREATE TABLE service_locations(id INT PRIMARY KEY,school_organization_id INT);
 CREATE TABLE client_agency_assignments(client_id INT,agency_id INT,is_active BOOLEAN,KEY(client_id,agency_id));
 CREATE TABLE client_service_enrollments(id INT PRIMARY KEY,client_id INT,agency_id INT,provider_user_id INT,organization_id INT,service_kind VARCHAR(40),service_status VARCHAR(40) DEFAULT 'active',is_active BOOLEAN DEFAULT 1,KEY(client_id,agency_id));
 CREATE TABLE provider_public_profiles(user_id INT PRIMARY KEY,public_details_json JSON);
 CREATE TABLE provider_public_service_enrollments(user_id INT,agency_id INT,is_active BOOLEAN);`);
 await state.db.query(`ALTER TABLE support_tickets ADD created_at DATETIME DEFAULT CURRENT_TIMESTAMP;
 ALTER TABLE support_ticket_messages ADD ticket_id INT,ADD author_user_id INT,ADD is_deleted BOOLEAN DEFAULT 0,ADD created_at DATETIME DEFAULT CURRENT_TIMESTAMP;
 CREATE TABLE support_ticket_reads(ticket_id INT,user_id INT,last_read_at DATETIME,forced_unread BOOLEAN DEFAULT 0,PRIMARY KEY(ticket_id,user_id));
 CREATE TABLE chat_thread_reads(thread_id INT,user_id INT,last_read_message_id INT,last_read_at DATETIME,PRIMARY KEY(thread_id,user_id));`);
 await applyConversaPackageMigrations(state.db);
 route=createFamilyNotificationReplyRouter({db:state.db,persist:persistInboundEmail,attachments:async()=>[],html:async()=>null});
},30000);
beforeEach(async()=>{
 if(!enabled)return;
 await state.db.query(`DELETE FROM communication_routing_assignments;DELETE FROM communication_routing_events;DELETE FROM communication_sender_review_events;
 DELETE FROM client_service_enrollments;UPDATE clients SET provider_id=12 WHERE agency_id=2;
 DELETE FROM communication_email_receipts; DELETE FROM communication_conversations; DELETE FROM support_tickets; DELETE FROM cancellation_email_receipts; DELETE FROM user_communications;
 INSERT INTO user_communications(id,agency_id,client_id,recipient_address,template_type,channel,delivery_status,metadata) VALUES
 (51,2,7,'parent@example.test','session_cancellation','email','sent',JSON_OBJECT('internetMessageId','<direct@example.test>','familyNotification',JSON_OBJECT('appointmentId',20),'cancellationReceiptId',30)),
 (52,2,7,'parent@example.test','session_cancellation','email','sent',JSON_OBJECT('internetMessageId','<newer@example.test>','familyNotification',JSON_OBJECT('appointmentId',21),'cancellationReceiptId',31)),
 (53,2,7,'parent@example.test','ordinary_correspondence','email','sent',JSON_OBJECT('internetMessageId','<ordinary@example.test>'));
 INSERT INTO cancellation_email_receipts VALUES(30,2,7,51,'sent',NULL),(31,2,7,52,'sent',NULL);`);
});
afterAll(async()=>{if(state.db)await state.db.end();if(admin){await admin.query(`DROP DATABASE ${name}`);await admin.end();}});
it.skipIf(!enabled)('acknowledges only the direct cancellation receipt and assigns the unique current provider',async()=>{
 await route(reply);
 const [receipts]=await state.db.query('SELECT id,confirmed_at FROM cancellation_email_receipts ORDER BY id');
 expect(receipts.map(r=>[r.id,!!r.confirmed_at])).toEqual([[30,true],[31,false]]);
 const [[conversation]]=await state.db.query('SELECT owner_user_id FROM communication_conversations');expect(conversation.owner_user_id).toBe(12);
});
it.skipIf(!enabled)('moves new family mail to the current eligible provider while duplicate receipts do not reroute history',async()=>{
 const first=await route({...reply,referencesHeader:null});
 await state.db.execute('UPDATE clients SET provider_id=13 WHERE id=7 AND agency_id=2');
 expect(await route({...reply,referencesHeader:null})).toMatchObject({duplicate:true});
 let [[row]]=await state.db.execute('SELECT owner_user_id FROM communication_conversations WHERE id=?',[first.conversationId]);expect(row.owner_user_id).toBe(12);
 await persistInboundEmail({inboxId:1,agencyId:2,conversationId:first.conversationId,deliveryId:'<current-owner@example.test>',fromEmail:reply.fromEmail,subject:'Follow-up',bodyText:'A new question.',routingContext:{clientId:7,appointmentId:20,sourceCommunicationId:51}});
 [[row]]=await state.db.execute('SELECT owner_user_id FROM communication_conversations WHERE id=?',[first.conversationId]);expect(row.owner_user_id).toBe(13);
 expect(await providerInbox(12)).toEqual([]);expect((await providerInbox(13)).map(row=>row.id)).toContain(first.conversationId);
 const [events]=await state.db.execute('SELECT old_owner_user_id,new_owner_user_id,actor_kind FROM communication_routing_events WHERE conversation_id=? ORDER BY id',[first.conversationId]);
 expect(events).toEqual([{old_owner_user_id:null,new_owner_user_id:12,actor_kind:'family_reply_router'},{old_owner_user_id:12,new_owner_user_id:13,actor_kind:'family_reply_router'}]);
});
it.skipIf(!enabled)('preserves explicit work ownership when the current care provider changes',async()=>{
 const first=await route({...reply,referencesHeader:null});
 const db=await state.db.getConnection();
 try{
  await db.beginTransaction();
  await db.execute('UPDATE communication_conversations SET owner_user_id=13 WHERE id=? AND agency_id=2',[first.conversationId]);
  await recordExplicitAssignment({database:db,conversationId:first.conversationId,agencyId:2,ownerUserId:13,previousOwnerUserId:12,actorUserId:12});
  await db.commit();
 }catch(error){await db.rollback();throw error;}finally{db.release();}
 await persistInboundEmail({inboxId:1,agencyId:2,conversationId:first.conversationId,deliveryId:'<explicit-owner@example.test>',fromEmail:reply.fromEmail,subject:'Follow-up',bodyText:'A new question.',routingContext:{clientId:7,appointmentId:20,sourceCommunicationId:51}});
 const [[row]]=await state.db.execute('SELECT c.owner_user_id,r.source,r.needs_review FROM communication_conversations c JOIN communication_routing_assignments r ON r.conversation_id=c.id WHERE c.id=?',[first.conversationId]);
 expect(row).toMatchObject({owner_user_id:13,source:'explicit_support',needs_review:0});
});
it.skipIf(!enabled)('holds unverified legacy ownership for restricted review instead of exposing the new reply',async()=>{
 await state.db.query(`INSERT INTO communication_conversations(id,agency_id,inbox_id,owner_user_id,channel,subject,is_unknown_sender) VALUES(901,2,1,12,'email','Historical notice',0);
 INSERT INTO communication_messages(conversation_id,channel,direction,internet_message_id,send_status) VALUES(901,'email','outbound','<direct@example.test>','sent');`);
 expect(await route(reply)).toMatchObject({conversationId:901});
 const [[row]]=await state.db.execute('SELECT c.owner_user_id,r.source,r.needs_review FROM communication_conversations c JOIN communication_routing_assignments r ON r.conversation_id=c.id WHERE c.id=901');
 expect(row).toMatchObject({owner_user_id:12,source:'legacy_unknown',needs_review:1});
 expect(await providerInbox(12)).toEqual([]);
});
it.skipIf(!enabled)('does not acknowledge an older cancellation ancestor of ordinary correspondence',async()=>{
 expect(await route({...reply,inReplyTo:'<ordinary@example.test>',referencesHeader:'<direct@example.test>'})).toEqual({ingested:false});
 const [receipts]=await state.db.query('SELECT confirmed_at FROM cancellation_email_receipts');expect(receipts.every(r=>r.confirmed_at===null)).toBe(true);
});
it.skipIf(!enabled)('shows the exact filed reply immediately in the assigned provider normal and unread inboxes without a worker tick',async()=>{
 const result=await route({...reply,referencesHeader:null});
 const [links]=await state.db.query("SELECT entity_id FROM communication_links WHERE entity_type='client'");expect(links.map(l=>l.entity_id)).toEqual([7]);
 for(const filter of ['all','unread'])expect((await providerInbox(12,filter)).map(c=>Number(c.id))).toContain(Number(result.conversationId));
 expect(await providerInbox(13)).toEqual([]);expect(await providerInbox(12,'all',3)).toEqual([]);
});
it.skipIf(!enabled)('can separately reclassify an initially hidden known sender through the real background worker',async()=>{
 const result=await route({...reply,referencesHeader:null});
 // Explicitly recreate a stored unknown row; this worker control is separate from immediate-delivery correctness.
 await state.db.execute('UPDATE communication_conversations SET is_unknown_sender=1 WHERE id=?',[result.conversationId]);
 expect(await providerInbox(12)).toEqual([]);
 expect(await runUnknownSenderReclassificationTick()).toMatchObject({checked:1,updated:1});
 expect((await providerInbox(12)).map(c=>Number(c.id))).toContain(Number(result.conversationId));
});
it.skipIf(!enabled)('keeps duplicate deliveries idempotent with exact chart filing and immediate visibility',async()=>{
 const first=await route({...reply,referencesHeader:null});
 expect(await route({...reply,referencesHeader:null})).toMatchObject({duplicate:true,conversationId:first.conversationId});
 const [[counts]]=await state.db.query('SELECT COUNT(*) n FROM communication_messages');expect(Number(counts.n)).toBe(1);
 expect((await providerInbox(12)).map(c=>Number(c.id))).toEqual([Number(first.conversationId)]);
});
it.skipIf(!enabled)('does not join a referenced conversation belonging to a sibling and another provider',async()=>{
 await state.db.query(`INSERT INTO communication_conversations(id,agency_id,inbox_id,owner_user_id,channel,subject,is_unknown_sender) VALUES(900,2,1,13,'email','Other sibling',0);
 INSERT INTO communication_messages(conversation_id,channel,direction,internet_message_id,send_status) VALUES(900,'email','outbound','<newer@example.test>','sent');
 INSERT INTO communication_links(conversation_id,entity_type,entity_id) VALUES(900,'client',8);`);
 const result=await route(reply);expect(Number(result.conversationId)).not.toBe(900);
 const [links]=await state.db.query("SELECT entity_id FROM communication_links WHERE conversation_id=? AND entity_type='client'",[result.conversationId]);expect(links.map(r=>r.entity_id)).toEqual([7]);
 const [[message]]=await state.db.query('SELECT in_reply_to,references_header FROM communication_messages WHERE id=?',[result.messageId]);expect(message).toMatchObject({in_reply_to:reply.inReplyTo,references_header:reply.referencesHeader});
 expect((await providerInbox(12)).map(c=>Number(c.id))).toContain(Number(result.conversationId));
});
it.skipIf(!enabled)('retains threading when the exact direct notification already belongs to a conversation',async()=>{
 await state.db.query(`INSERT INTO communication_conversations(id,agency_id,inbox_id,owner_user_id,channel,subject,is_unknown_sender) VALUES(901,2,1,12,'email','Direct notice',0);
 INSERT INTO communication_messages(conversation_id,channel,direction,internet_message_id,send_status) VALUES(901,'email','outbound','<direct@example.test>','sent');
 INSERT INTO communication_links(conversation_id,entity_type,entity_id) VALUES(901,'client',7);`);
 expect(await route(reply)).toMatchObject({conversationId:901});
});

it.skipIf(!enabled)('keeps legacy app links from widening or hiding personal and assigned email in lists and counts', async () => {
 await state.db.query(`INSERT INTO communication_inboxes(id,agency_id,sender_identity_id,identity_key,display_name,from_email,kind,owner_user_id)
   VALUES(10,2,1,'personal_12','Synthetic provider','provider@example.test','personal',12),
     (20,2,1,'personal_13','Other provider','other@example.test','personal',13);
 INSERT INTO support_tickets(id,agency_id,status,claimed_by_user_id,source_channel)
   VALUES(201,2,'closed',13,'app'),(202,2,'open',12,'app'),(203,2,'open',13,'app'),(204,2,'open',12,'app');
 INSERT INTO communication_conversations(id,agency_id,inbox_id,owner_user_id,channel,subject,status,support_ticket_id,is_unknown_sender)
   VALUES(1001,2,10,12,'email','Own personal mail','needs_reply',201,0),
     (1002,2,20,13,'email','Other personal mail','needs_reply',202,0),
     (1003,2,1,12,'email','Assigned mail','needs_reply',203,0),
     (1004,2,1,13,'email','Other assigned mail','needs_reply',204,0);
 INSERT INTO communication_messages(conversation_id,channel,direction,send_status,body_text)
   VALUES(1001,'email','inbound','received','Synthetic one'),(1002,'email','inbound','received','Synthetic two'),
     (1003,'email','inbound','received','Synthetic three'),(1004,'email','inbound','received','Synthetic four');`);
 const rows=await providerInbox(12);
 expect(rows.map(row=>row.id).sort()).toEqual([1001,1003]);
 expect(rows.every(row=>row.owner_user_id===12 && row.ticket_relationship==='related_followup' && row.ticket_status===null)).toBe(true);
 const own=await Conversation.findById(1001);
 expect(own).toMatchObject({owner_user_id:12,status:'needs_reply',support_ticket_id:201,ticket_status:null,
   ticket_relationship:'related_followup',last_message_direction:'inbound'});
 const options={agencyId:2,userId:12,scopeToUserId:12,channel:'email',includeGlobal:false};
 const summary=await Conversation.attentionSummary(options);
 expect(summary.unread).toBe(2);expect(summary.assignedToYou).toBe(2);expect(summary.unreadViews.tickets).toBe(0);
 expect(await Conversation.attentionSummary({...options,unreadOnly:true})).toMatchObject({unread:2});
 expect((await Conversation.list({...options,filter:'assigned'})).map(row=>row.id).sort()).toEqual([1001,1003]);
 expect(await providerInbox(12,'all',3)).toEqual([]);
});

it.skipIf(!enabled)('preserves canonical email and nonemail legacy claimant ownership', async () => {
 await state.db.query(`INSERT INTO support_tickets(id,agency_id,status,claimed_by_user_id,source_channel)
   VALUES(205,2,'open',12,'email'),(206,2,'open',12,'app');
 INSERT INTO communication_conversations(id,agency_id,inbox_id,owner_user_id,channel,subject,status,support_ticket_id,is_unknown_sender)
   VALUES(1005,2,1,13,'email','Canonical email','needs_reply',205,0),
     (1006,2,1,13,'call','Legacy call','needs_reply',206,0);`);
 for(const id of [1005,1006])expect(await Conversation.findById(id)).toMatchObject({owner_user_id:12,ticket_status:'open',ticket_relationship:null});
 expect((await providerInbox(12)).map(row=>row.id)).toEqual([1005]);
 const calls=await Conversation.list({agencyId:2,userId:12,scopeToUserId:12,channel:'call',includeGlobal:false});
 expect(calls.map(row=>row.id)).toEqual([1006]);
});
