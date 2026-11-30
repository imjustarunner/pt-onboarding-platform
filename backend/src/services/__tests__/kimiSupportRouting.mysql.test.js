// Explicit, disposable local database only; never use the app's DB configuration.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import mysql from 'mysql2/promise';
import pool from '../../config/database.js';
import { canWorkSharedPlatformSupportTicket, sharedPlatformSupportVisibilitySql } from '../sharedSupportEmailAccess.service.js';
import { supportTicketReplyRole } from '../supportTicketEmail.service.js';
import { notifyReferralSupport } from '../referralSupportNotifications.service.js';
import { sendCodexAssistantMail } from '../codexAssistantMail.service.js';
test.after(()=>pool.end());

const socket=process.env.KIMI_SUPPORT_TEST_SOCKET;
test('Kimi support migration, isolation, grants, notifications and automation preflight on local MySQL', {skip:!socket}, async t=>{
  assert.match(socket,/^\/private\/tmp\/kimi-support-[a-z0-9-]+\.sock$/);
  const db=await mysql.createConnection({socketPath:socket,user:'root',multipleStatements:true});
  t.after(()=>db.end());
  await db.query(`DROP DATABASE IF EXISTS kimi_support_test; CREATE DATABASE kimi_support_test; USE kimi_support_test;
    CREATE TABLE agencies (id INT PRIMARY KEY,slug VARCHAR(100),portal_url VARCHAR(100),organization_type VARCHAR(50),
      account_owner_user_id INT,is_active INT DEFAULT 1,is_archived INT DEFAULT 0,support_team_email VARCHAR(255));
    CREATE TABLE users (id INT PRIMARY KEY,role VARCHAR(40),status VARCHAR(40) DEFAULT 'ACTIVE',is_active INT DEFAULT 1,
      is_archived INT DEFAULT 0,is_assistant_account INT DEFAULT 0,is_demo INT DEFAULT 0,has_platform_support INT DEFAULT 0);
    CREATE TABLE user_agencies (agency_id INT,user_id INT,is_active INT DEFAULT 1,agency_role VARCHAR(40));
    CREATE TABLE email_sender_identities (id INT AUTO_INCREMENT PRIMARY KEY,agency_id INT,identity_key VARCHAR(100),
      display_name VARCHAR(255),from_email VARCHAR(255),reply_to VARCHAR(255),inbound_addresses_json JSON,is_active INT DEFAULT 1,
      UNIQUE KEY agency_identity(agency_id,identity_key));
    CREATE TABLE email_inbound_routes (id INT AUTO_INCREMENT PRIMARY KEY,sender_identity_id INT,email_address VARCHAR(255) UNIQUE,is_active INT DEFAULT 1);
    CREATE TABLE communication_inboxes (id INT AUTO_INCREMENT PRIMARY KEY,agency_id INT,sender_identity_id INT,kind VARCHAR(40),
      identity_key VARCHAR(100),display_name VARCHAR(255),from_email VARCHAR(255),is_active INT DEFAULT 1,owner_user_id INT,
      UNIQUE KEY agency_identity(agency_id,identity_key));
    CREATE TABLE agency_email_settings (agency_id INT PRIMARY KEY,default_sender_identity_id INT,updated_by_user_id INT,
      notifications_enabled INT DEFAULT 1,template_sender_identity_json JSON);
    CREATE TABLE support_tickets (id INT PRIMARY KEY,agency_id INT,target_scope VARCHAR(20),source_channel VARCHAR(40),
      topic VARCHAR(40),source_email_recipients JSON);
    INSERT INTO agencies (id,slug,organization_type,account_owner_user_id) VALUES (432,'kimi','life_coach',532),(2,'other','agency',6);
    INSERT INTO users (id,role,has_platform_support) VALUES (532,'provider',0),(5,'support',1),(6,'admin',0),(7,'support',1);
    UPDATE users SET is_active=0 WHERE id=7;
    INSERT INTO user_agencies (agency_id,user_id,agency_role) VALUES (432,532,'provider'),(2,6,'admin');
    INSERT INTO agency_email_settings (agency_id,notifications_enabled,template_sender_identity_json) VALUES(2,0,JSON_OBJECT('other',99));
    INSERT INTO email_sender_identities(agency_id,identity_key,display_name,from_email,reply_to,is_active) VALUES(432,'support','Legacy support','legacy@kimicain.test','legacy@kimicain.test',1);
    INSERT INTO communication_inboxes(agency_id,sender_identity_id,kind,identity_key,from_email,is_active,owner_user_id) VALUES(432,1,'personal','support','legacy@kimicain.test',1,532);
    INSERT INTO agency_email_settings(agency_id,default_sender_identity_id,notifications_enabled,template_sender_identity_json) VALUES(432,1,0,JSON_OBJECT('prior',88));`);
  const [legacySender]=await db.query('SELECT * FROM email_sender_identities WHERE id=1');
  const [legacyInbox]=await db.query('SELECT * FROM communication_inboxes WHERE id=1');
  let supportSenderId;
  const migration=await readFile(new URL('../../../../database/migrations/1896_kimi_support_group_routing.sql',import.meta.url),'utf8');
  await t.test('migration is repeatable and preserves unrelated settings',async()=>{
    await db.query(migration); await db.query(migration);
    const [[state]]=await db.query(`SELECT (SELECT COUNT(*) FROM email_sender_identities) identities,
      (SELECT COUNT(*) FROM email_inbound_routes WHERE target_scope='platform') routes,
      (SELECT COUNT(*) FROM communication_inboxes WHERE agency_id=432 AND kind='shared' AND owner_user_id IS NULL) inboxes,
      (SELECT notifications_enabled FROM agency_email_settings WHERE agency_id=2) other_notifications`);
    assert.deepEqual(state,{identities:2,routes:1,inboxes:1,other_notifications:0});
    [[{id:supportSenderId}]]=await db.query("SELECT id FROM email_sender_identities WHERE agency_id=432 AND identity_key='support_group'");
    const [[settings]]=await db.query('SELECT default_sender_identity_id,updated_by_user_id,notifications_enabled,template_sender_identity_json FROM agency_email_settings WHERE agency_id=432');
    assert.equal(settings.default_sender_identity_id,supportSenderId); assert.equal(settings.updated_by_user_id,null);
    assert.equal(settings.notifications_enabled,0);assert.deepEqual(settings.template_sender_identity_json,{prior:88});
    assert.deepEqual((await db.query('SELECT * FROM email_sender_identities WHERE id=1'))[0],legacySender);
    assert.deepEqual((await db.query('SELECT * FROM communication_inboxes WHERE id=1'))[0],legacyInbox);
  });
  const recipient=JSON.stringify(['support@kimicain.com']);
  await db.query(`INSERT INTO support_tickets VALUES
    (1,432,'platform','email','general',?), (2,2,'platform','email','general',?),
    (3,432,'tenant','email','general',?), (4,432,'platform','email','payroll',?),
    (5,432,'platform','portal','general',?), (6,432,'platform','email','general',JSON_ARRAY('support@other.test'))`,
  Array(5).fill(recipient));
  const [[ticket]]=await db.query('SELECT * FROM support_tickets WHERE id=1');
  await t.test('queue SQL and direct permission agree on tenant, route, topic and channel',async()=>{
    const [visible]=await db.query(`SELECT t.id FROM support_tickets t WHERE ${sharedPlatformSupportVisibilitySql()} ORDER BY t.id`);
    assert.deepEqual(visible.map(r=>r.id),[1]);
    const [all]=await db.query('SELECT * FROM support_tickets ORDER BY id');
    for(const row of all) assert.equal(await canWorkSharedPlatformSupportTicket({ticket:row,userId:5,db}),row.id===1);
  });
  await t.test('revocation and inactive/assistant/demo identities immediately lose access',async()=>{
    for(const [column,value,reset] of [['has_platform_support',0,1],['is_active',0,1],['is_archived',1,0],
      ['is_assistant_account',1,0],['is_demo',1,0],['status','INACTIVE','ACTIVE']]) {
      await db.query(`UPDATE users SET ${column}=? WHERE id=5`,[value]);
      assert.equal(await canWorkSharedPlatformSupportTicket({ticket,userId:5,db}),false,column);
      await db.query(`UPDATE users SET ${column}=? WHERE id=5`,[reset]);
    }
    await db.query('UPDATE email_inbound_routes SET is_active=0');
    assert.equal(await canWorkSharedPlatformSupportTicket({ticket,userId:5,db}),false);
    await db.query('UPDATE email_inbound_routes SET is_active=1');
    await db.query('UPDATE communication_inboxes SET owner_user_id=532 WHERE sender_identity_id=?',[supportSenderId]);
    assert.equal(await canWorkSharedPlatformSupportTicket({ticket,userId:5,db}),false);
    assert.deepEqual((await db.query(`SELECT t.id FROM support_tickets t WHERE ${sharedPlatformSupportVisibilitySql()}`))[0],[]);
    await db.query('UPDATE communication_inboxes SET owner_user_id=NULL WHERE sender_identity_id=?',[supportSenderId]);
  });
  await t.test('owner can reply only in the owned practice without a global role change',async()=>{
    assert.equal(await supportTicketReplyRole({id:532,role:'provider'},ticket,db),'admin');
    assert.equal(await supportTicketReplyRole({id:532,role:'provider'},{...ticket,agency_id:2},db),'provider');
    const [[owner]]=await db.query('SELECT role FROM users WHERE id=532'); assert.equal(owner.role,'provider');
    await db.query('UPDATE user_agencies SET is_active=0 WHERE user_id=532');
    assert.equal(await supportTicketReplyRole({id:532,role:'provider'},ticket,db),'provider');
    await db.query('UPDATE user_agencies SET is_active=1 WHERE user_id=532');
  });
  await t.test('notifications reach the practice owner and active platform team only for a shared support route',async()=>{
    const notices=[];
    await notifyReferralSupport({agencyId:432,ticketId:1,shareWithPlatform:true},{database:db,notify:async n=>notices.push(n)});
    assert.deepEqual(notices.map(n=>n.userId).sort((a,b)=>a-b),[5,532]);
    notices.length=0;
    await notifyReferralSupport({agencyId:432,ticketId:3,shareWithPlatform:true},{database:db,notify:async n=>notices.push(n)});
    assert.deepEqual(notices.map(n=>n.userId),[532]);
    assert.ok(notices.every(n=>n.actorUserId===null));
  });
  await t.test('automation preflight accepts the exact granted independent agency mailbox and refuses another tenant',async()=>{
    const input={requestId:'d7a70377-0cfb-49ad-8d9a-59aa8c37976c',agencyId:432,from:'support@kimicain.com',
      to:'test@example.test',subject:'Synthetic test',text:'Local preflight only'};
    const options={input,principal:'synthetic-automation',configuration:JSON.stringify({kimi:['support@kimicain.com']}),db,preflight:true,
      send:()=>assert.fail('Must not send'),log:()=>assert.fail('Must not create delivery')};
    assert.equal((await sendCodexAssistantMail(options)).status,'ready');
    await assert.rejects(sendCodexAssistantMail({...options,input:{...input,agencyId:2}}),{code:'MAIL_ALIAS_UNAVAILABLE'});
    await assert.rejects(sendCodexAssistantMail({...options,configuration:'{}'}),{code:'MAIL_ALIAS_NOT_GRANTED'});
  });
  await t.test('conflicting ownership or an existing foreign route fails before tenant writes',async()=>{
    await db.query("INSERT INTO email_sender_identities(agency_id,identity_key,from_email) VALUES(2,'support','support@other.test'); UPDATE email_inbound_routes SET sender_identity_id=LAST_INSERT_ID()");
    await assert.rejects(db.query(migration),e=>e.code==='ER_CHECK_CONSTRAINT_VIOLATED');
    const [[route]]=await db.query('SELECT sender_identity_id FROM email_inbound_routes');
    const [[foreign]]=await db.query('SELECT id FROM email_sender_identities WHERE agency_id=2');
    assert.equal(route.sender_identity_id,foreign.id);
    await db.query('UPDATE email_inbound_routes SET sender_identity_id=?',[supportSenderId]);
    await db.query('UPDATE agencies SET account_owner_user_id=6 WHERE id=432');
    await assert.rejects(db.query(migration),e=>e.code==='ER_CHECK_CONSTRAINT_VIOLATED');
  });
});
