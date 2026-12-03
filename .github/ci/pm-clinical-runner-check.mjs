import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
const require = createRequire(new URL('../../backend/package.json', import.meta.url));
const mysql = require('mysql2/promise');
assert.equal(process.env.CI, 'true');
assert.equal(process.env.DB_HOST, '127.0.0.1');
assert.equal(process.env.DB_PORT, '33316');
const database = 'pm_clinical_runner_ci';
const db = await mysql.createConnection({host:'127.0.0.1',port:33316,user:'root',multipleStatements:true});
try {
  await db.query(`CREATE DATABASE ${database} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
    GRANT ALL PRIVILEGES ON ${database}.* TO 'family_billing_test'@'%'; USE ${database};
    CREATE TABLE clinical_treatment_plans(id INT PRIMARY KEY,agency_id INT,client_id INT,status VARCHAR(32),
      created_at DATETIME,updated_at DATETIME,title VARCHAR(255),created_by_user_id INT);
    INSERT INTO clinical_treatment_plans VALUES
      (1,2,5,'active','2026-01-01',NULL,'Prior signed content',7),
      (2,2,5,'finalized','2026-02-01',NULL,'Latest signed content',7),
      (3,2,5,'draft','2026-03-01',NULL,'Pending draft',7),
      (4,3,5,'active','2026-01-01',NULL,'Other practice',7),
      (5,2,6,'active','2026-01-01',NULL,'Other client',7),
      (6,2,7,'final','2026-01-01',NULL,'Tie older id',7),
      (7,2,7,'active','2026-01-01',NULL,'Tie latest id',7),
      (8,2,5,'active','2026-01-01',NULL,'Other author',8);`);
  const [before] = await db.query('SELECT id,title FROM clinical_treatment_plans ORDER BY id');
  for (const migration of ['040','041','040','041']) {
    const result=spawnSync(process.execPath,['database/run-clinical-migrations.js',`--migration=${migration}`],{
      encoding:'utf8',timeout:45000,env:{...process.env,CLINICAL_DB_HOST:'127.0.0.1',CLINICAL_DB_PORT:'33316',
        CLINICAL_DB_USER:'family_billing_test',CLINICAL_DB_PASSWORD:'synthetic-only',CLINICAL_DB_NAME:database}
    });
    assert.equal(result.status,0,`Clinical runner ${migration} failed: ${result.stderr}`);
  }
  const [after]=await db.query('SELECT id,title FROM clinical_treatment_plans ORDER BY id');
  assert.deepEqual(after,before);
  const [states]=await db.query('SELECT status FROM clinical_treatment_plans ORDER BY id');
  assert.deepEqual(states.map(r=>r.status),['superseded','finalized','draft','active','active','superseded','active','active']);
  const [logs]=await db.query('SELECT migration_name,success FROM clinical_migrations_log ORDER BY migration_name');
  assert.deepEqual(logs.map(r=>[r.migration_name,Number(r.success)]),[
    ['040_single_active_treatment_plan',1],['041_treatment_plan_template_selection',1]]);
  const [[column]]=await db.query(`SELECT IS_NULLABLE nullable,COLLATION_NAME collation FROM information_schema.columns
    WHERE table_schema=? AND table_name='clinical_treatment_plans' AND column_name='plan_aid_id'`,[database]);
  assert.deepEqual(column,{nullable:'YES',collation:'utf8mb4_unicode_ci'});
  console.log(JSON.stringify({clinicalRunnerMysql8Passed:5,runnerRepeatVerified:true,preservedContentAndDrafts:true,providerAuthorsPreserved:true}));
} finally {await db.query(`DROP DATABASE ${database}`);await db.end();}
