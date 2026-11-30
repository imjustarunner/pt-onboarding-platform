import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import mysql from 'mysql2/promise';
import { splitSqlStatements } from '../../../../database/migrationSqlUtils.js';

test('Kimi category migration is idempotent and preserves NLU, client records, and practice ownership', {skip:!process.env.AGENCY_ACCESS_TEST_SOCKET}, async()=>{
  assert.match(process.env.AGENCY_ACCESS_TEST_SOCKET,/^\/private\/tmp\/agency-access-[\w-]+\.sock$/);
  const db=await mysql.createConnection({socketPath:process.env.AGENCY_ACCESS_TEST_SOCKET,user:'root'});
  try {
    await db.query('CREATE DATABASE kimi_readiness_test');await db.query('USE kimi_readiness_test');
    await db.query(`CREATE TABLE agencies(id INT AUTO_INCREMENT PRIMARY KEY,name VARCHAR(255),slug VARCHAR(100) UNIQUE,organization_type VARCHAR(30),
      is_active BOOLEAN DEFAULT 1,is_archived BOOLEAN DEFAULT 0,account_owner_user_id INT,portal_url VARCHAR(100),timezone VARCHAR(100),logo_url VARCHAR(500),color_palette JSON,use_default_password BOOLEAN)`);
    await db.query('CREATE TABLE agency_business_types(agency_id INT,business_type VARCHAR(50),is_enabled BOOLEAN,sort_order INT,UNIQUE KEY(agency_id,business_type))');
    await db.query('CREATE TABLE user_agency_practice_categories(agency_id INT,user_id INT,category VARCHAR(50),is_active BOOLEAN,effect VARCHAR(10),UNIQUE KEY(agency_id,user_id,category))');
    await db.query('CREATE TABLE organization_affiliations(id INT AUTO_INCREMENT PRIMARY KEY,agency_id INT,organization_id INT,is_active BOOLEAN,UNIQUE KEY(agency_id,organization_id))');
    await db.query('CREATE TABLE clients(id INT PRIMARY KEY,agency_id INT,organization_id INT,full_name VARCHAR(100))');
    await db.query("INSERT INTO agencies(id,name,slug,organization_type,account_owner_user_id) VALUES(6,'NLU','nlu','agency',1),(432,'Kimi Cain Life Coaching','kimi','life_coach',532)");
    await db.query("INSERT INTO clients VALUES(1,6,6,'Synthetic NLU client'),(2,432,432,'Synthetic coaching client')");
    await db.query("INSERT INTO agency_business_types VALUES(6,'mental_health',1,0),(432,'coaching',1,0)");
    const [before]=await db.query('SELECT * FROM clients ORDER BY id');
    const migration=await fs.readFile(new URL('../../../../database/migrations/1895_kimi_agency_client_categories.sql',import.meta.url),'utf8');
    for(let run=0;run<2;run++)for(const sql of splitSqlStatements(migration))await db.query(sql);
    const [categories]=await db.query('SELECT business_type FROM agency_business_types WHERE agency_id=432 AND is_enabled=1 ORDER BY business_type');
    assert.deepEqual(categories.map(row=>row.business_type),['coaching','learning','mental_health']);
    const [practiceCategories]=await db.query('SELECT category FROM user_agency_practice_categories WHERE agency_id=432 AND user_id=532 AND is_active=1 ORDER BY category');
    assert.deepEqual(practiceCategories.map(row=>row.category),['coaching','mental_health','tutoring']);
    const [children]=await db.query('SELECT a.slug,a.organization_type FROM agencies a JOIN organization_affiliations oa ON oa.organization_id=a.id WHERE oa.agency_id=432 ORDER BY a.slug');
    assert.deepEqual(children.map(row=>[row.slug,row.organization_type]),[['kimi-clinical','clinical'],['kimi-learning','learning']]);
    assert.deepEqual((await db.query('SELECT * FROM clients ORDER BY id'))[0],before);
    assert.equal((await db.query('SELECT COUNT(*) AS count FROM agencies'))[0][0].count,4);
    assert.equal((await db.query('SELECT account_owner_user_id FROM agencies WHERE id=432'))[0][0].account_owner_user_id,532);
    assert.equal((await db.query('SELECT COUNT(*) AS count FROM agency_business_types WHERE agency_id=6'))[0][0].count,1);
  } finally {await db.query('DROP DATABASE IF EXISTS kimi_readiness_test');await db.end();}
});
