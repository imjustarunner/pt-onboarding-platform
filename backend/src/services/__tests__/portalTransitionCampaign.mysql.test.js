import {beforeAll,beforeEach,afterAll,describe,it,expect,vi} from 'vitest';
import mysql from 'mysql2/promise';
import {readFile} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
vi.mock('../../config/database.js',()=>({default:{},onTableWrite:vi.fn()}));
vi.mock('../clientTextConsent.service.js',()=>({CLIENT_TEXT_CONSENT_VERSION:'current',clientTextPrograms:async()=>({
  reminders:{scope:'fixture-campaign',phone_number:'+13035550101'},care:{scope:'fixture-campaign',phone_number:'+13035550102'}}),
  clientTextDisclosure:()=> 'Both optional text services',recordAffirmativeClientTexts:vi.fn()}));
import {transitionCandidates,transitionStore} from '../portalTransitionCampaignStore.js';
import {createTransitionTextLink,transitionTextContext,confirmTransitionTexts} from '../portalTransitionTexts.service.js';
const socketPath=process.env.PORTAL_TRANSITION_TEST_SOCKET;

describe.skipIf(!socketPath)('durable transition campaign on isolated MySQL',()=>{
  let admin,pool;
  const schema='portal_transition_'+randomBytes(5).toString('hex');
  beforeAll(async()=>{
    if (socketPath!=='/private/tmp/pt-transition-mysql-20261201/mysql.sock') throw Error('Only the disposable task socket is permitted.');
    admin=await mysql.createConnection({socketPath,user:'root',password:'',multipleStatements:true});
    await admin.query(`CREATE DATABASE ${schema} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    pool=mysql.createPool({socketPath,user:'root',password:'',database:schema,multipleStatements:true,connectionLimit:5,timezone:'+00:00'});
    await pool.query(`
      CREATE TABLE agencies(id INT PRIMARY KEY,name VARCHAR(80),slug VARCHAR(80),portal_url VARCHAR(80),is_active INT DEFAULT 1,is_archived INT DEFAULT 0,organization_type VARCHAR(30) DEFAULT 'agency');
      CREATE TABLE users(id INT PRIMARY KEY,email VARCHAR(100),first_name VARCHAR(50),phone_number VARCHAR(30),personal_phone VARCHAR(30),work_phone VARCHAR(30),
        password_hash VARCHAR(80),temporary_password_hash VARCHAR(80),is_active INT DEFAULT 1,is_archived INT DEFAULT 0,is_demo INT DEFAULT 0,
        terminated_at DATETIME,status_expires_at DATETIME,status VARCHAR(30) DEFAULT 'PENDING_SETUP',role VARCHAR(30) DEFAULT 'client_guardian');
      CREATE TABLE clients(id INT PRIMARY KEY,agency_id INT,organization_id INT,client_status_id INT,status VARCHAR(30) DEFAULT 'ACTIVE',compliance_archived_at DATETIME,is_demo INT DEFAULT 0,onboarding_docs_json JSON);
      CREATE TABLE client_statuses(id INT PRIMARY KEY,agency_id INT,status_key VARCHAR(30),is_active INT DEFAULT 1);
      CREATE TABLE client_guardians(client_id INT,guardian_user_id INT,access_enabled INT DEFAULT 1,permissions_json JSON,relationship_type VARCHAR(30) DEFAULT 'parent');
      CREATE TABLE client_portal_independence(client_id INT,user_id INT,status VARCHAR(20));
      CREATE TABLE user_activity_log(id INT AUTO_INCREMENT PRIMARY KEY,action_type VARCHAR(80),user_id INT,agency_id INT,metadata JSON);
      CREATE TABLE user_communications(id INT PRIMARY KEY,user_id INT,template_type VARCHAR(80),sent_at DATETIME,external_message_id VARCHAR(100),delivery_status VARCHAR(30));
      CREATE TABLE family_portal_migration_deliveries(guardian_user_id INT,status VARCHAR(30));
      CREATE TABLE appointments(id INT PRIMARY KEY,agency_id INT,parent_agency_id INT,start_at DATETIME,status VARCHAR(30));
      CREATE TABLE appointment_participants(appointment_id INT,client_id INT,role VARCHAR(30));
    `);
    const migration=await readFile(new URL('../../../../database/migrations/1908_portal_transition_campaign.sql',import.meta.url),'utf8');
    await pool.query(migration);await pool.query(migration);
  });
  afterAll(async()=>{if(pool)await pool.end();if(admin){await admin.query(`DROP DATABASE ${schema}`);await admin.end();}});
  beforeEach(async()=>{
    for(const table of ['agencies','users','clients','client_statuses','client_guardians','client_portal_independence','user_activity_log','user_communications',
      'family_portal_migration_deliveries','appointments','appointment_participants','portal_transition_campaign_queue','portal_transition_campaign_windows','portal_transition_text_links']) await pool.query(`TRUNCATE TABLE ${table}`);
    await pool.query("INSERT INTO agencies(id,name,slug) VALUES (2,'Synthetic ITSCO','itsco'),(6,'Synthetic NLU','nlu')");
    await pool.query("INSERT INTO client_statuses(id,agency_id,status_key) VALUES (2,2,'current'),(6,6,'being_seen'),(4,2,'inactive')");
    for(let i=1;i<=65;i++){
      const agency=i%2?2:6;
      await pool.execute('INSERT INTO users(id,email,first_name) VALUES (?,?,?)',[i,`family${i}@example.test`,'Synthetic']);
      await pool.execute("INSERT INTO clients(id,agency_id,organization_id,client_status_id,onboarding_docs_json) VALUES (?,?,?,?,JSON_OBJECT('recordsImport',JSON_OBJECT('status','complete')))",[i,agency,agency,agency]);
      await pool.execute('INSERT INTO client_guardians(client_id,guardian_user_id,permissions_json) VALUES (?,?,JSON_OBJECT())',[i,i]);
      await pool.execute("INSERT INTO appointments(id,agency_id,start_at,status) VALUES (?,?,DATE_ADD(UTC_TIMESTAMP(),INTERVAL 7 DAY),'confirmed')",[i,agency]);
      await pool.execute("INSERT INTO appointment_participants VALUES (?,?,'client')",[i,i]);
    }
  });
  it('deduplicates siblings and a guardian shared across both agencies without losing FIFO queue order',async()=>{
    await pool.query('INSERT INTO client_guardians(client_id,guardian_user_id,permissions_json) VALUES (2,1,JSON_OBJECT()),(3,1,JSON_OBJECT())');
    const db=await pool.getConnection();try {
      const store=transitionStore(db,'owner-chat-20261201');expect(await store.discover()).toBe(65);await store.discover();
      const [[count]]=await db.query('SELECT COUNT(*) AS total FROM portal_transition_campaign_queue');expect(Number(count.total)).toBe(65);
      const [[family]]=await db.query('SELECT COUNT(*) AS total FROM portal_transition_campaign_queue WHERE guardian_user_id=1');expect(Number(family.total)).toBe(1);
    }finally{db.release();}
  });
  it('filters actual setup/login, import, appointment, access, inactive/demo and ambiguous-address changes',async()=>{
    await pool.query(`UPDATE users SET password_hash='synthetic-established' WHERE id=1;
      INSERT INTO user_activity_log(action_type,user_id) VALUES ('login',2);
      UPDATE clients SET onboarding_docs_json=JSON_OBJECT('recordsImport',JSON_OBJECT('status','pending')) WHERE id=3;
      UPDATE appointments SET status='cancelled' WHERE id=4;
      UPDATE client_guardians SET permissions_json=JSON_OBJECT('noContact',true) WHERE guardian_user_id=5;
      UPDATE clients SET status='ARCHIVED' WHERE id=6;
      UPDATE users SET is_demo=1 WHERE id=7;
      UPDATE users SET email='family8@example.test' WHERE id=9;
      INSERT INTO client_portal_independence VALUES (10,500,'active');
      INSERT INTO family_portal_migration_deliveries VALUES (11,'sent');
      UPDATE users SET password_hash='synthetic-temp',temporary_password_hash='synthetic-temp' WHERE id=12;
      UPDATE appointments SET start_at=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 1 DAY) WHERE id=13;
      UPDATE clients SET client_status_id=4 WHERE id=15;`);
    const rows=await transitionCandidates(pool);const ids=rows.map(r=>r.guardian_user_id);
    for(let id=1;id<=11;id++)expect(ids).not.toContain(id);
    expect(ids).toContain(12);expect(ids).not.toContain(13);expect(ids).not.toContain(15);
  });
  it('enforces the single 50-total allowance under competing database transactions',async()=>{
    const a=await pool.getConnection(),b=await pool.getConnection();
    try {
      const left=transitionStore(a,'owner-chat-20261201'),right=transitionStore(b,'owner-chat-20261201');
      await left.discover();const key='2026-12-01:09';await left.openWindow(key);
      const attempts=async store=>{const claimed=[];for(let i=0;i<35;i++){const item=await store.claimNext(key);if(!item)break;claimed.push(item);await store.finish(item,'sent',null,{id:`synthetic-${item.id}`});}return claimed;};
      const claimed=(await Promise.all([attempts(left),attempts(right)])).flat();
      expect(claimed).toHaveLength(50);expect(new Set(claimed.map(i=>i.id)).size).toBe(50);
      expect(new Set(claimed.map(i=>i.agency_id)).size).toBe(2);
      expect((await left.openWindow(key)).attempts).toBe(50);expect(await right.claimNext(key)).toBeNull();
      const next='2026-12-01:15';await left.openWindow(next);expect(await left.claimNext(next)).not.toBeNull();
      const [[actors]]=await a.query('SELECT COUNT(*) AS total FROM user_activity_log WHERE user_id IS NOT NULL');expect(Number(actors.total)).toBe(0);
    }finally{a.release();b.release();}
  });
  it('recovers held eligibility but never recycles sent or uncertain deliveries',async()=>{
    const db=await pool.getConnection();try {
      const store=transitionStore(db,'owner-chat-20261201');await store.discover();
      await db.query("UPDATE portal_transition_campaign_queue SET state='unknown' WHERE guardian_user_id=1");
      await db.query("UPDATE portal_transition_campaign_queue SET state='sent' WHERE guardian_user_id=2");
      await db.query("UPDATE portal_transition_campaign_queue SET state='waiting' WHERE guardian_user_id=3");
      await store.discover();const [rows]=await db.query('SELECT guardian_user_id,state FROM portal_transition_campaign_queue WHERE guardian_user_id<=3 ORDER BY guardian_user_id');
      expect(rows.map(r=>r.state)).toEqual(['unknown','sent','queued']);
    }finally{db.release();}
  });
  it('does not transfer a queue row to another account when email addresses collide or change',async()=>{
    const db=await pool.getConnection();try {
      const store=transitionStore(db,'owner-chat-20261201');await store.discover();
      await db.query("UPDATE users SET email='new@example.test' WHERE id=1");
      await store.discover();const [[row]]=await db.query('SELECT recipient_hash FROM portal_transition_campaign_queue WHERE guardian_user_id=1');
      const {transitionHash}=await import('../portalTransitionCampaignPolicy.js');expect(row.recipient_hash).toBe(transitionHash('family1@example.test'));
      expect(row.recipient_hash).not.toBe(transitionHash('new@example.test'));
    }finally{db.release();}
  });
  it('uses a sent, scoped text capability and atomically records its one-time confirmation',async()=>{
    const db=await pool.getConnection();try {
      await db.query("UPDATE users SET phone_number='+13035550100' WHERE id=1");
      const store=transitionStore(db,'owner-chat-20261201');await store.discover();
      const [[item]]=await db.query('SELECT * FROM portal_transition_campaign_queue WHERE guardian_user_id=1');
      const [recipient]=await transitionCandidates(db,1);
      const token=(await createTransitionTextLink(item,recipient,db)).split('/').pop();
      await expect(transitionTextContext(token,{db})).rejects.toHaveProperty('status',410);
      await db.query("INSERT INTO user_communications(id,user_id,template_type,sent_at,external_message_id,delivery_status) VALUES (900,1,'portal_transition_campaign',UTC_TIMESTAMP(),'synthetic-sent','sent')");
      await db.execute("UPDATE portal_transition_campaign_queue SET state='sent',communication_id=900,external_message_id='synthetic-sent',sent_at=UTC_TIMESTAMP() WHERE id=?",[item.id]);
      const context=await transitionTextContext(token,{db});expect(context.phone).toBe('+13035550100');
      const input={confirm:'yes',version:context.version,revision:context.revision};
      const record=vi.fn(async(_evidence,options)=>{await db.beginTransaction();try{await options.beforeRecord(db);await db.commit();return {activated:true};}catch(error){await db.rollback();throw error;}});
      expect(await confirmTransitionTexts({token,input},{db,record})).toMatchObject({activated:true});
      expect((await transitionTextContext(token,{db})).link.consent_at).not.toBeNull();
      expect(await confirmTransitionTexts({token,input},{db,record})).toEqual({alreadySaved:true});expect(record).toHaveBeenCalledTimes(1);
      await db.query("UPDATE users SET phone_number='+13035550109' WHERE id=1");
      await expect(transitionTextContext(token,{db})).rejects.toHaveProperty('status',410);
    }finally{db.release();}
  });
});
