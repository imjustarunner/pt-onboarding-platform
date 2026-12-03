import {afterAll,beforeAll,beforeEach,describe,it,expect} from 'vitest';
import mysql from 'mysql2/promise';
import crypto from 'node:crypto';
import {assessmentFirstReleaseMigration} from '../../scripts/assessmentFirstReleaseMigration.mjs';

describe.skipIf(!process.env.PROVIDER_REFERRAL_TEST_SOCKET)('assessment-first migration on disposable MySQL8',()=>{
  let db;const database='assessment_044_'+crypto.randomBytes(5).toString('hex');
  beforeAll(async()=>{
    db=await mysql.createConnection({socketPath:process.env.PROVIDER_REFERRAL_TEST_SOCKET,user:'root'});
    await db.query('CREATE DATABASE '+database);await db.query('USE '+database);
  });
  beforeEach(async()=>{
    await db.query('DROP TABLE IF EXISTS clinical_diagnoses');await db.query('DROP TABLE IF EXISTS clinical_migrations_log');
    await db.query('CREATE TABLE clinical_diagnoses(id INT PRIMARY KEY,agency_id INT,client_id INT,icd10_code VARCHAR(20),is_primary TINYINT,is_active TINYINT,created_at TIMESTAMP NULL,updated_at TIMESTAMP NULL) ENGINE=InnoDB');
    await db.query('CREATE TABLE clinical_migrations_log(id INT AUTO_INCREMENT PRIMARY KEY,migration_name VARCHAR(255),execution_time_ms INT,success TINYINT,error_message TEXT)');
  });
  afterAll(async()=>{if(db){await db.query('DROP DATABASE '+database);await db.end();}});
  it('verifies readiness without applying DDL or adding a migration receipt',async()=>{
    const proof=await assessmentFirstReleaseMigration(db);
    expect(proof).toMatchObject({ready:false,applied:false,alreadyApplied:false});
    const [[row]]=await db.query('SELECT COUNT(*) AS n FROM clinical_migrations_log');expect(row.n).toBe(0);
  });
  it('adds the nullable column instantly, preserves existing records, and never replays a completed receipt',async()=>{
    await db.query("INSERT INTO clinical_diagnoses(id,agency_id,client_id,icd10_code,is_primary,is_active) VALUES(1,2,100,'F41.9',1,1)");
    expect(await assessmentFirstReleaseMigration(db,{mode:'apply'})).toMatchObject({ready:true,applied:true,algorithm:'INSTANT',backfillRowsWritten:0});
    expect(await assessmentFirstReleaseMigration(db,{mode:'apply'})).toMatchObject({ready:true,applied:false,alreadyApplied:true});
    const [[row]]=await db.query('SELECT id,icd10_code,documentation_date FROM clinical_diagnoses');expect(row).toEqual({id:1,icd10_code:'F41.9',documentation_date:null});
    const [[history]]=await db.query('SELECT COUNT(*) AS n FROM clinical_migrations_log');expect(history.n).toBe(1);
  });
  it('blocks unreceipted DDL instead of changing history',async()=>{
    await db.query('ALTER TABLE clinical_diagnoses ADD documentation_date DATE NULL');
    await expect(assessmentFirstReleaseMigration(db,{mode:'apply'})).rejects.toThrow('Schema and original migration receipt disagree');
  });
  it('preserves and blocks an original failed migration receipt',async()=>{
    await db.query("INSERT INTO clinical_migrations_log(migration_name,execution_time_ms,success,error_message) VALUES('044_diagnosis_documentation_date',5,0,'Original failure')");
    await expect(assessmentFirstReleaseMigration(db,{mode:'apply'})).rejects.toThrow('Original failed, duplicate or conflicting migration evidence');
    const [[row]]=await db.query('SELECT success,error_message FROM clinical_migrations_log');expect(row).toEqual({success:0,error_message:'Original failure'});
  });
  it('rejects an incompatible existing column even when a successful receipt exists',async()=>{
    await db.query('ALTER TABLE clinical_diagnoses ADD documentation_date VARCHAR(20) NULL');
    await db.query("INSERT INTO clinical_migrations_log(migration_name,success) VALUES('044_diagnosis_documentation_date',1)");
    await expect(assessmentFirstReleaseMigration(db)).rejects.toThrow('Existing documentation date column differs');
  });
});
