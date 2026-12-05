import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import mysql from 'mysql2/promise';
import { createCollectiveContactReferralService } from '../collectiveContactReferral.service.js';

const socketPath = process.env.EVIDENCE_TEST_SOCKET;
const staff = {id:7,role:'support',email:'staff@example.test'};
const recipient = {id:8,role:'client_guardian',email:'parent@example.test'};
const accepting = item => ({decision:'accept', reviewHash:item.reviewHash, authorityConfirmed:true});

describe.skipIf(!socketPath)('collective contact referral transactions', () => {
  const schema = `contact_referral_${randomUUID().slice(0,8)}`;
  let owner, db, service, send;
  beforeAll(async () => {
    owner = await mysql.createConnection({socketPath,user:'root'});
    await owner.query(`CREATE DATABASE ${schema}`);
    db = mysql.createPool({socketPath,user:'root',database:schema,multipleStatements:true});
    await db.query(`CREATE TABLE agencies (id INT PRIMARY KEY,name VARCHAR(100),slug VARCHAR(100),organization_type VARCHAR(30) DEFAULT 'agency',is_active INT DEFAULT 1,is_archived INT DEFAULT 0);
      CREATE TABLE users (id INT PRIMARY KEY,first_name VARCHAR(100),last_name VARCHAR(100),phone_number VARCHAR(20),email VARCHAR(255),role VARCHAR(30),is_active INT DEFAULT 1,is_archived INT DEFAULT 0);
      CREATE TABLE clients (id INT AUTO_INCREMENT PRIMARY KEY,agency_id INT,organization_id INT,full_name VARCHAR(150),initials VARCHAR(20),date_of_birth DATE,provider_id INT,status VARCHAR(32),client_type VARCHAR(32));
      CREATE TABLE client_guardians (client_id INT,guardian_user_id INT,relationship_type VARCHAR(30),access_enabled INT,permissions_json JSON,PRIMARY KEY(client_id,guardian_user_id));
      CREATE TABLE user_agencies (user_id INT,agency_id INT,is_active INT DEFAULT 1,PRIMARY KEY(user_id,agency_id));
      CREATE TABLE client_agency_assignments(client_id INT,agency_id INT,is_primary INT,is_active INT,PRIMARY KEY(client_id,agency_id));
      CREATE TABLE mental_range_memberships(agency_id INT PRIMARY KEY,included BOOL);
      CREATE TABLE intake_links(id INT AUTO_INCREMENT PRIMARY KEY,public_key VARCHAR(64) UNIQUE,organization_id INT,form_type VARCHAR(24),title VARCHAR(100),scope_type VARCHAR(24),language_code VARCHAR(5),is_active INT,create_client INT,create_guardian INT,requires_assignment INT,inherits_office_master INT,master_channel VARCHAR(32));
      CREATE TABLE agency_office_intake_masters(agency_id INT,language_code VARCHAR(5),published_intake_link_id INT,PRIMARY KEY(agency_id,language_code));
      CREATE TABLE intake_submissions(id INT PRIMARY KEY,intake_link_id INT,status VARCHAR(30));
      CREATE TABLE notifications(id INT AUTO_INCREMENT PRIMARY KEY,type VARCHAR(30),severity VARCHAR(20),title VARCHAR(100),message VARCHAR(255),user_id INT,agency_id INT,related_entity_type VARCHAR(20),related_entity_id INT,actor_source VARCHAR(40));
      INSERT INTO agencies(id,name,slug) VALUES (1,'Source Practice','itsco'),(2,'Receiving Practice','nlu'),(3,'Other Practice','other');
      INSERT INTO mental_range_memberships VALUES (1,TRUE),(2,TRUE),(3,FALSE);
      INSERT INTO users (id,first_name,last_name,phone_number,email,role) VALUES (7,'Synthetic','Support',NULL,'staff@example.test','support'),
        (8,'Synthetic','Parent','7195550101','parent@example.test','client_guardian'),(9,'Other','Parent','7195550102','other@example.test','client_guardian'),
        (10,'Receiving','Support',NULL,'receiver@example.test','support');
      INSERT INTO user_agencies VALUES(7,1,1),(7,2,1),(10,2,1);
      INSERT INTO intake_links(public_key,organization_id,form_type,language_code,is_active) VALUES('published-office-fixture',2,'intake','en',1);
      INSERT INTO agency_office_intake_masters VALUES(2,'en',LAST_INSERT_ID());`);
    for (const migration of ['1858_client_chart_identity_members.sql','1934_nlu_bridge_enrollment.sql','1932_collective_contact_referrals.sql']) {
      const sql = await readFile(new URL(`../../../../database/migrations/${migration}`,import.meta.url),'utf8');
      await db.query(sql);
      if (migration.startsWith('193')) await db.query(sql);
    }
    send = vi.fn(async () => 'sent');
    const encryption = {
      encryptBuffer: async (bytes,{aad}) => ({encryptedBuffer:Buffer.from(bytes.toString('base64')),context:aad}),
      decryptBuffer: async ({encryptedBuffer,context,aad}) => {
        if (context !== aad) throw Error('Mismatched context');
        return Buffer.from(encryptedBuffer.toString(),'base64');
      }
    };
    service = createCollectiveContactReferralService({db,send,encryption,privacy:async()=>false,
      clients:{create:async (data,{executor}) => {
        const [created] = await executor.execute('INSERT INTO clients(agency_id,organization_id,full_name,initials,status,client_type) VALUES (?,?,?,?,?,?)',
          [data.agency_id,data.organization_id,data.full_name,data.initials,data.status,data.client_type]);
        return {id:created.insertId};
      }},
      findPacket:async(agencyId,{serviceType}) => serviceType==='bridge' ? {publicKey:`office-intake-bridge-${agencyId}-en`} : null,
      links:{findByPublicKey:async key => (await db.execute('SELECT * FROM intake_links WHERE public_key=?',[key]))[0][0],
        create:async (data,executor) => {
          const [row] = await executor.execute('INSERT INTO intake_links(public_key,title,organization_id,form_type,language_code,is_active,master_channel) VALUES (?,?,?,?,?,TRUE,?)',
            [data.publicKey,data.title,data.organizationId,data.formType,data.languageCode,data.masterChannel]);
          return {id:row.insertId};
        }}
    });
  });
  beforeEach(async () => {
    send.mockClear();
    await db.query(`DELETE FROM collective_contact_referral_events; DELETE FROM collective_contact_referrals; DELETE FROM notifications;
      DELETE FROM client_chart_identity_members; DELETE FROM client_guardians; DELETE FROM client_agency_assignments; DELETE FROM clients;
      INSERT INTO clients (id,agency_id,organization_id,full_name,initials,date_of_birth,status) VALUES
        (11,1,1,'Taylor Test Child','TayChi','2015-01-12','ACTIVE'),(12,2,2,'Different Test Child','DifChi','2015-01-12','ACTIVE');
      INSERT INTO client_guardians VALUES (11,8,'guardian',1,'{}'),(12,8,'guardian',1,'{}');`);
  });
  afterAll(async () => { if (db) await db.end(); if (owner) { await owner.query(`DROP DATABASE ${schema}`); await owner.end(); } });

  async function request() {
    const input = {requestId:randomUUID(),destinationId:2,recipientId:8,service:'Reading tutoring',reason:'Support with reading confidence'};
    await service.submit(11,input,staff);
    return input;
  }

  it('keeps the referral private until the correct signed-in recipient accepts, then links only that child', async () => {
    const options = await service.options(11,staff);
    expect(options.destinations.map(item=>item.id)).toEqual([2]);
    const input = await request();
    await service.submit(11,input,staff);
    expect(send).toHaveBeenCalledTimes(1);
    expect((await service.incoming(12,staff)).items).toEqual([]);
    expect((await service.familyList({...recipient,id:9})).items).toEqual([]);
    const [item] = (await service.familyList(recipient)).items;
    expect(item).toMatchObject({reason:input.reason,service:input.service,status:'pending'});
    await expect(service.respond(item.id,accepting(item),{...recipient,id:9})).rejects.toHaveProperty('status',404);
    await expect(service.respond(item.id,{...accepting(item),reviewHash:'old'},recipient)).rejects.toHaveProperty('status',409);
    await Promise.all([service.respond(item.id,accepting(item),recipient),service.respond(item.id,accepting(item),recipient)]);
    const [ids] = await db.query('SELECT client_id,identity_id FROM client_chart_identity_members ORDER BY client_id');
    expect(ids).toHaveLength(2);
    expect(ids[0].client_id).toBe(11);
    expect(ids[1].client_id).not.toBe(12);
    expect(ids[0].identity_id).toBe(ids[1].identity_id);
    const [received] = (await service.incoming(ids[1].client_id,{id:10,role:'support'})).items;
    expect(received).toMatchObject({status:'accepted',service:input.service,email:recipient.email});
    expect(received).not.toHaveProperty('reason');
    expect(received).not.toHaveProperty('sourceName');
  });

  it('sends a distinct Bridge packet bound to one account and disables it upon revocation', async () => {
    const input = await request();
    const [item] = (await service.familyList(recipient)).items;
    await service.respond(item.id,accepting(item),recipient);
    const [[row]] = await db.execute('SELECT destination_client_id FROM collective_contact_referrals WHERE id=?',[input.requestId]);
    await expect(service.issuePacket(row.destination_client_id,item.id,{channel:'bridge'},{...staff,scopedAgencyId:1})).rejects.toHaveProperty('status',403);
    expect(await service.issuePacket(row.destination_client_id,item.id,{channel:'bridge'},staff)).toMatchObject({channel:'bridge',deliveryState:'sent'});
    const [[link]] = await db.query("SELECT public_key,master_channel FROM intake_links WHERE public_key LIKE 'referral-enroll-%' ORDER BY id DESC LIMIT 1");
    expect(link.master_channel).toBe('bridge');
    expect(await service.packetAccess({...recipient,id:9},link.public_key)).toBeNull();
    expect(await service.packetAccess(recipient,link.public_key)).toMatchObject({client_id:row.destination_client_id});
    await service.respond(item.id,{decision:'revoke'},recipient);
    expect(await service.packetAccess(recipient,link.public_key)).toBeNull();
    expect((await service.familyList(recipient)).items[0]).toMatchObject({status:'revoked',packetPath:null});
    expect((await service.incoming(row.destination_client_id,staff)).items[0]).not.toHaveProperty('email');
  });
});
