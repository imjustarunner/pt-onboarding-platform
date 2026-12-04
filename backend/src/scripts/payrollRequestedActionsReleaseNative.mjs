import assert from 'node:assert/strict';
import fs from 'node:fs';
import mysql from 'mysql2/promise';
import {randomUUID} from 'node:crypto';
import {migrationName,sourceSha256,snapshot,run1926} from './payrollRequestedActionsReleaseMigration.mjs';
import {requestedPayrollAction} from '../services/payrollRequestedActions.service.js';
import {collectTimeClaimNotices} from '../services/payrollTimeClaimNotifications.service.js';
const database='payroll1926_test_'+process.pid,base={host:'127.0.0.1',port:Number(process.env.PAYROLL_TEST_MYSQL_PORT),user:'root',password:process.env.PAYROLL_TEST_MYSQL_PASSWORD||'',connectTimeout:10000,multipleStatements:true,timezone:'+00:00'};
assert.ok(base.port>0);const db=await mysql.createConnection(base);let pool;const result={passed:false,cases:[],sourceSha256};
const check=(name,fn)=>Promise.resolve().then(fn).then(()=>{result.cases.push(name);console.log(JSON.stringify({nativeCasePassed:name}));});
try{
 const [[v]]=await db.query('SELECT VERSION() AS version');result.mysqlVersion=v.version;assert.ok(v.version.startsWith('8.0.'));
 await db.query('CREATE DATABASE `'+database+'`');await db.query('USE `'+database+'`');
 await db.query(`CREATE TABLE migrations_log(migration_name VARCHAR(255),execution_time_ms INT,success BOOLEAN,error_message TEXT);
 CREATE TABLE users(id INT PRIMARY KEY,first_name VARCHAR(100),last_name VARCHAR(100),email VARCHAR(200),is_archived BOOLEAN DEFAULT 0);
 CREATE TABLE user_agencies(user_id INT,agency_id INT,is_active BOOLEAN);
 CREATE TABLE payroll_periods(id INT PRIMARY KEY,agency_id INT,status VARCHAR(30),period_start DATE,period_end DATE,posted_at DATETIME,finalized_at DATETIME,ran_at DATETIME,ran_by_user_id INT);
 CREATE TABLE agencies(id INT PRIMARY KEY);
 CREATE TABLE payroll_summaries(payroll_period_id INT);
 CREATE TABLE payroll_time_claims(id INT AUTO_INCREMENT PRIMARY KEY,agency_id INT,user_id INT,submitted_by_user_id INT NULL,status VARCHAR(30),claim_type VARCHAR(30),claim_date DATE,payload_json JSON,suggested_payroll_period_id INT);
 INSERT INTO users VALUES(7,'Synthetic','Payroll','synthetic@example.invalid',0),(9,'Synthetic','Prior actor','prior@example.invalid',0);
 INSERT INTO agencies VALUES(2);
 INSERT INTO user_agencies VALUES(7,2,1);
 INSERT INTO payroll_periods VALUES(3,2,'staged','2026-12-01','2026-12-14',NULL,NULL,NULL,NULL);
`);
 const legacy=fs.readFileSync(new URL('../../../database/migrations/143_payroll_adjustments_and_summary_fields.sql',import.meta.url),'utf8');await db.query(legacy.slice(legacy.indexOf('CREATE TABLE IF NOT EXISTS payroll_adjustments')));await db.query('INSERT INTO payroll_adjustments(payroll_period_id,agency_id,user_id,bonus_amount,updated_by_user_id,mileage_amount) VALUES(3,2,7,10,9,17)');
 await db.query(fs.readFileSync(new URL('../../../database/migrations/1908_payroll_bonus_notifications.sql',import.meta.url),'utf8'));
 const sql=fs.readFileSync(new URL('../../../database/migrations/1926_payroll_requested_actions.sql',import.meta.url),'utf8');
 const before=await snapshot(db);await db.query(sql);const manifest={mysqlVersion:v.version,sourceSha256,shape:await snapshot(db)};
 fs.writeFileSync('/tmp/payroll1926-schema-manifest.json',JSON.stringify(manifest,null,2)+'\n');
 await check('actual MySQL8 migration SQL and generated marker/index',async()=>{assert.equal(before.columns.length,1);assert.ok(manifest.shape.columns.some(c=>c.name==='payroll_notice_requested'&&c.extra.includes('STORED GENERATED')));});
 await db.query('DROP TABLE payroll_requested_actions,payroll_time_claim_notifications');await db.query('ALTER TABLE payroll_time_claims DROP INDEX idx_time_claim_notice_requested,DROP COLUMN payroll_notice_requested,DROP COLUMN payroll_notice_json');await db.query('ALTER TABLE payroll_bonus_notifications MODIFY actor_user_id INT NOT NULL,DROP COLUMN automation_subject,DROP COLUMN approved_by_name,DROP COLUMN approval_reference');
 await check('preflight performs no DDL',async()=>{const r=await run1926(db,{sql,manifest,database});assert.equal(r.ready,false);assert.deepEqual(await snapshot(db),before);});
 await check('apply only1926 once and exact schema check',async()=>{assert.equal((await run1926(db,{sql,manifest,database,mode:'apply'})).applied,true);assert.equal((await run1926(db,{sql,manifest,database,mode:'apply'})).alreadyApplied,true);const [[r]]=await db.query('SELECT COUNT(*) n FROM migrations_log');assert.equal(r.n,1);});
 await check('changed SQL fails before DDL',async()=>{await assert.rejects(run1926(db,{sql:sql+'\n',manifest,database,mode:'apply'}));});
 await check('failed/conflicting original ledger is preserved and blocks',async()=>{await db.query("INSERT INTO migrations_log VALUES('1926_conflicting',0,0,'original evidence')");await assert.rejects(run1926(db,{sql,manifest,database,mode:'apply'}));await db.query("DELETE FROM migrations_log WHERE migration_name='1926_conflicting'");});
 pool=mysql.createPool({...base,database,multipleStatements:false,connectionLimit:5});
 const actor={type:'automation',subject:'synthetic-payroll-release-automation',name:'Synthetic approving owner'},bonus={requestId:randomUUID(),agencyId:2,userId:7,operation:'bonus',periodId:3,amount:20,reason:'Synthetic release validation',awardedBy:'Synthetic approvers',approvalReference:'synthetic-not-production'};
 const deps={db:pool,now:new Date('2026-12-04T04:00:00Z'),rate:async()=>30,window:async()=>({ok:true,suggestedPayrollPeriodId:3})};
 await check('reproduce actual legacy NOTNULL actor constraint without impersonating a human',async()=>{await assert.rejects(requestedPayrollAction(bonus,actor,deps),e=>e.code==='ER_BAD_NULL_ERROR');const [[r]]=await db.query('SELECT bonus_amount,updated_by_user_id FROM payroll_adjustments');assert.equal(Number(r.bonus_amount),10);assert.equal(r.updated_by_user_id,9);});
 const repair=fs.readFileSync(new URL('../../../database/migrations/1928_payroll_automation_adjustment_attribution.sql',import.meta.url),'utf8');
 await check('online1928 permits NULL automation actor and retains original foreign keys',async()=>{const [before]=await db.query("SELECT CONSTRAINT_NAME,REFERENCED_TABLE_NAME FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='payroll_adjustments' AND REFERENCED_TABLE_NAME IS NOT NULL ORDER BY CONSTRAINT_NAME");await db.query(repair);const [after]=await db.query("SELECT CONSTRAINT_NAME,REFERENCED_TABLE_NAME FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='payroll_adjustments' AND REFERENCED_TABLE_NAME IS NOT NULL ORDER BY CONSTRAINT_NAME");assert.deepEqual(after,before);assert.equal(before.length,4);const [[r]]=await db.query('SELECT bonus_amount,updated_by_user_id,mileage_amount FROM payroll_adjustments');assert.equal(Number(r.bonus_amount),10);assert.equal(r.updated_by_user_id,9);assert.equal(Number(r.mileage_amount),17);});
 await check('preflight leaves source and ledger untouched',async()=>{assert.equal((await requestedPayrollAction(bonus,actor,{...deps,preflight:true})).status,'ready');const [[r]]=await db.query('SELECT COUNT(*) n FROM payroll_requested_actions');assert.equal(r.n,0);});
 await check('concurrent sameUUID bonus credits once and preserves other adjustments',async()=>{const r=await Promise.all([requestedPayrollAction(bonus,actor,deps),requestedPayrollAction(bonus,actor,deps)]);assert.equal(r.filter(x=>x.reused).length,1);const [[a]]=await db.query('SELECT * FROM payroll_adjustments');assert.equal(Number(a.bonus_amount),30);assert.equal(Number(a.mileage_amount),17);assert.equal(a.updated_by_user_id,null);});
 await check('automation subject separate from owner and human actor NULL',async()=>{const [[r]]=await db.query('SELECT * FROM payroll_requested_actions');assert.equal(r.actor_user_id,null);assert.equal(r.automation_subject,actor.subject);assert.equal(r.approved_by_name,actor.name);});
 await check('changed sameUUID payload rejected',async()=>{await assert.rejects(requestedPayrollAction({...bonus,amount:50},actor,deps),e=>e.code==='PAYROLL_REQUEST_CHANGED');});
 await check('locked period and wrong tenant rejected',async()=>{await db.query("UPDATE payroll_periods SET status='posted'");await assert.rejects(requestedPayrollAction({...bonus,requestId:randomUUID()},actor,deps),e=>e.code==='PAYROLL_PERIOD_UNAVAILABLE');await db.query("UPDATE payroll_periods SET status='staged'");await assert.rejects(requestedPayrollAction({...bonus,agencyId:6,requestId:randomUUID()},actor,deps),e=>e.code==='PAYROLL_EMPLOYEE_UNAVAILABLE');});
 const meeting={requestId:randomUUID(),agencyId:2,userId:7,operation:'external_meeting',claimDate:'2026-12-03',startTime:'19:17',endTime:'19:57',timeZone:'America/Denver',purpose:'Synthetic release validation',rateType:'admin_time',approvalReference:'synthetic-not-production'};
 await check('completed40minute meeting and sameUUID retry create one submitted claim',async()=>{const a=await requestedPayrollAction(meeting,actor,deps),b=await requestedPayrollAction(meeting,actor,deps);assert.equal(a.totalMinutes,40);assert.equal(a.estimatedAmount,20);assert.equal(b.claimId,a.claimId);const [[r]]=await db.query('SELECT * FROM payroll_time_claims');assert.equal(r.submitted_by_user_id,null);assert.equal(r.status,'submitted');assert.equal(r.payroll_notice_requested,1);});
 await check('overlap and missing assigned rate blocked',async()=>{await assert.rejects(requestedPayrollAction({...meeting,requestId:randomUUID()},actor,deps),e=>e.code==='MEETING_TIME_OVERLAP');await assert.rejects(requestedPayrollAction({...meeting,requestId:randomUUID()},actor,{...deps,rate:async()=>null}),e=>e.code==='MEETING_RATE_UNAVAILABLE');});
 await check('immutable notification snapshot survives later edits and collector retries',async()=>{await db.query(`UPDATE payroll_time_claims SET payload_json=JSON_OBJECT('purpose','edited')`);await collectTimeClaimNotices(pool);await collectTimeClaimNotices(pool);const [[r]]=await db.query('SELECT COUNT(*) n,MAX(reason) reason,MAX(actor_user_id) actor FROM payroll_time_claim_notifications');assert.equal(r.n,1);assert.equal(r.reason,meeting.purpose);assert.equal(r.actor,null);});
 result.passed=true;
}catch(e){result.errorCode=e.code||'PAYROLL_NATIVE_ACCEPTANCE_FAILED';result.error=String(e.message).slice(0,700);process.exitCode=1;}
finally{await pool?.end();await db.query('DROP DATABASE IF EXISTS `'+database+'`').catch(()=>{});await db.end();fs.writeFileSync('/tmp/payroll1926-native-result.json',JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result));}

// Imported application modules may retain housekeeping timers. All fixture pools and schemas are closed above.
process.exit(process.exitCode || 0);
