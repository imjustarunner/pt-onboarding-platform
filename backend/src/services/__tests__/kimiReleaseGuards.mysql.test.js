import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import mysql from 'mysql2/promise';
import { splitSqlStatements } from '../../../../database/migrationSqlUtils.js';
import { agencyAccessMysqlEnabled, agencyAccessMysqlOptions } from './agencyAccessMysqlFixture.js';

const script = await fs.readFile(new URL('../../../../database/release/1895_kimi_agency_client_categories_guarded.sql', import.meta.url), 'utf8');
async function apply(db) {
  const parts = script.split('DELIMITER $$\n');
  assert.equal(parts.length, 2);
  const body = parts[1].split('$$\nDELIMITER ;\n');
  assert.equal(body.length, 2);
  for (const sql of splitSqlStatements(parts[0])) await db.query(sql);
  await db.query(body[0]);
  for (const sql of splitSqlStatements(body[1])) await db.query(sql);
}
async function fixture() {
  const db = await mysql.createConnection({ ...agencyAccessMysqlOptions(), multipleStatements: true, charset: 'utf8mb4' });
  await db.query(`DROP DATABASE IF EXISTS onboarding_stage; CREATE DATABASE onboarding_stage CHARACTER SET utf8mb4; USE onboarding_stage;
    CREATE TABLE agencies(id INT AUTO_INCREMENT PRIMARY KEY,name VARCHAR(255),slug VARCHAR(100) UNIQUE,organization_type VARCHAR(30),is_active BOOLEAN DEFAULT 1,is_archived BOOLEAN DEFAULT 0,account_owner_user_id INT,portal_url VARCHAR(100),timezone VARCHAR(100),logo_url VARCHAR(500),color_palette JSON,use_default_password BOOLEAN) ENGINE=InnoDB;
    CREATE TABLE agency_business_types(agency_id INT,business_type VARCHAR(50),is_enabled BOOLEAN,sort_order INT,UNIQUE KEY(agency_id,business_type)) ENGINE=InnoDB;
    CREATE TABLE user_agency_practice_categories(agency_id INT,user_id INT,category VARCHAR(50),is_active BOOLEAN,effect VARCHAR(10),UNIQUE KEY(agency_id,user_id,category)) ENGINE=InnoDB;
    CREATE TABLE organization_affiliations(id INT AUTO_INCREMENT PRIMARY KEY,agency_id INT,organization_id INT,is_active BOOLEAN) ENGINE=InnoDB;
    CREATE TABLE migrations_log(id INT AUTO_INCREMENT PRIMARY KEY,migration_name VARCHAR(255),execution_time_ms INT,success BOOLEAN,error_message TEXT) ENGINE=InnoDB;
    CREATE TABLE users(id INT PRIMARY KEY,is_active BOOLEAN,is_archived BOOLEAN,status VARCHAR(40),role VARCHAR(30)) ENGINE=InnoDB;
    CREATE TABLE user_agencies(user_id INT,agency_id INT,is_active BOOLEAN) ENGINE=InnoDB;
    CREATE TABLE user_agency_access_rollout(id INT PRIMARY KEY,enabled BOOLEAN) ENGINE=InnoDB;
    CREATE TABLE user_agency_access_profiles(user_id INT,agency_id INT,role_baseline VARCHAR(40)) ENGINE=InnoDB;
    CREATE TABLE document_templates(id INT PRIMARY KEY,agency_id INT,is_active BOOLEAN,html_content TEXT) ENGINE=InnoDB;
    CREATE TABLE intake_links(id INT PRIMARY KEY,organization_id INT,scope_type VARCHAR(20),form_type VARCHAR(20),create_client BOOLEAN,is_active BOOLEAN,custom_messages JSON,allowed_document_template_ids JSON) ENGINE=InnoDB;
    CREATE TABLE clients(id INT PRIMARY KEY,agency_id INT,organization_id INT,full_name VARCHAR(100)) ENGINE=InnoDB;
    INSERT INTO agencies(id,name,slug,organization_type,account_owner_user_id) VALUES(6,'Synthetic NLU','nlu','agency',1),(432,'Edited coaching name','kimi','life_coach',532);
    INSERT INTO users VALUES(532,1,0,'ACTIVE_EMPLOYEE','provider'); INSERT INTO user_agencies VALUES(532,432,1),(532,6,1);
    INSERT INTO user_agency_access_rollout VALUES(1,1); INSERT INTO user_agency_access_profiles VALUES(532,432,'provider'),(532,6,'provider');
    INSERT INTO clients VALUES(1,6,6,'Synthetic NLU record'),(2,432,432,'Synthetic coaching record');
    INSERT INTO agency_business_types VALUES(6,'mental_health',1,0),(432,'coaching',1,0);
    INSERT INTO user_agency_practice_categories VALUES(6,532,'tutoring',1,'grant'),(432,532,'coaching',1,'grant');
    INSERT INTO document_templates VALUES(1,432,1,'Owner-edited participation'),(2,432,1,'Owner-edited privacy'),(3,432,1,'Owner-edited fees');
    INSERT INTO intake_links VALUES(1,432,'agency','intake',1,1,JSON_OBJECT('serviceScope','coaching'),JSON_ARRAY(1,2,3));`);
  for (let n = 1443; n <= 1447; n++) await db.query('INSERT INTO migrations_log(migration_name,success) VALUES(?,1)', [`${n}_existing_seed`]);
  return db;
}
async function snapshot(db) {
  const result = {};
  for (const table of ['agencies', 'agency_business_types', 'user_agency_practice_categories', 'organization_affiliations', 'migrations_log', 'users', 'user_agencies', 'user_agency_access_profiles', 'clients', 'document_templates', 'intake_links']) {
    result[table] = (await db.query(`SELECT * FROM ${table}`))[0];
  }
  return result;
}
test('exact guarded Kimi migration is atomic, idempotent, preserves edited agreements and NLU records, and leaves no procedure', { skip: !agencyAccessMysqlEnabled }, async () => {
  const db = await fixture();
  try {
    const before = await snapshot(db);
    await apply(db);
    const after = await snapshot(db);
    await apply(db);
    assert.deepEqual(await snapshot(db), after);
    for (const table of ['users', 'user_agencies', 'user_agency_access_profiles', 'clients', 'document_templates', 'intake_links']) assert.deepEqual(after[table], before[table]);
    assert.deepEqual(after.agencies.find(a => a.id === 432), before.agencies.find(a => a.id === 432));
    assert.deepEqual(after.agency_business_types.filter(a => a.agency_id === 6), before.agency_business_types.filter(a => a.agency_id === 6));
    assert.deepEqual(after.user_agency_practice_categories.filter(a => a.agency_id === 6), before.user_agency_practice_categories.filter(a => a.agency_id === 6));
    assert.equal(after.agency_business_types.filter(a => a.agency_id === 432 && a.is_enabled).length, 3);
    assert.equal(after.user_agency_practice_categories.filter(a => a.agency_id === 432 && a.is_active && a.effect === 'grant').length, 3);
    assert.equal(after.organization_affiliations.filter(a => a.agency_id === 432 && a.is_active).length, 2);
    assert.equal(after.migrations_log.filter(a => a.migration_name === '1895_kimi_agency_client_categories' && a.success).length, 1);
    assert.equal((await db.query("SELECT COUNT(*) n FROM information_schema.routines WHERE routine_schema=DATABASE() AND routine_name='apply_kimi_categories_1895_release'"))[0][0].n, 0);
    assert.ok(after.agencies.some(a => a.name === 'Kimi Cain — Clinical'));
  } finally { await db.query('DROP DATABASE IF EXISTS onboarding_stage'); await db.end(); }
});
const denied = [
  ['changed owner', 'UPDATE agencies SET account_owner_user_id=999 WHERE id=432', /TARGET_MISSING_OR_OWNER_CHANGED/],
  ['inactive membership', 'UPDATE user_agencies SET is_active=0 WHERE agency_id=432', /ACTIVE_OWNER_MEMBERSHIP_REQUIRED/],
  ['disabled access rollout', 'UPDATE user_agency_access_rollout SET enabled=0', /ACCESS_ROLLOUT_REQUIRED/],
  ['inactive agreement', 'UPDATE document_templates SET is_active=0 WHERE id=3', /THREE_OWNED_ACTIVE_AGREEMENTS_REQUIRED/],
  ['another practice child affiliation', "INSERT INTO agencies(id,name,slug,organization_type) VALUES(433,'Other child','kimi-clinical','clinical'); INSERT INTO organization_affiliations(agency_id,organization_id,is_active) VALUES(6,433,1)", /CHILD_AFFILIATION_CONFLICT/],
  ['migration number collision', "INSERT INTO migrations_log(migration_name,success) VALUES('1895_other_migration',1)", /MIGRATION_NUMBER_COLLISION/],
  ['missing seed receipt', "DELETE FROM migrations_log WHERE migration_name='1444_existing_seed'", /EXISTING_SEEDS_NOT_VERIFIED/],
  ['failure after business-category writes', "ALTER TABLE user_agency_practice_categories ADD CONSTRAINT reject_new_tutoring CHECK(category<>'tutoring' OR agency_id<>432)", /check constraint|violated/i],
];
for (const [name, mutation, expected] of denied) test(`guard rejects ${name} without partial configuration or audit changes`, { skip: !agencyAccessMysqlEnabled }, async () => {
  const db = await fixture();
  try {
    await db.query(mutation);
    const before = await snapshot(db);
    await assert.rejects(apply(db), expected);
    assert.deepEqual(await snapshot(db), before);
  } finally { await db.query('DROP PROCEDURE IF EXISTS apply_kimi_categories_1895_release'); await db.query('DROP DATABASE IF EXISTS onboarding_stage'); await db.end(); }
});
