import fs from'node:fs';import assert from'node:assert/strict';import mysql from'mysql2/promise';import{definitions,source,shape,runDec4Migrations}from'./coordinatedDec4Migration.mjs';import{splitSqlStatements,stripSqlLineComments}from'../utils/migrationSql.js';import{loadSource}from'../training-packages/__tests__/vm-helper.js';
assert.equal(process.env.NODE_ENV,'test');const port=Number(process.env.DEC4_TEST_MYSQL_PORT);assert.ok(port>0);const opts={host:'127.0.0.1',port,user:'root',password:process.env.DEC4_TEST_MYSQL_PASSWORD||'',dateStrings:true,charset:'utf8mb4_unicode_ci'};const admin=await mysql.createConnection(opts),names=[],proof={passed:false,mysqlVersion:null,productionConnections:0,cases:[]};let dbs,manifest={};const check=async(name,fn)=>{await fn();proof.cases.push(name);};
async function fresh(label){const databases={main:'dec4_guard_'+process.pid+'_'+label+'_main',clinical:'dec4_guard_'+process.pid+'_'+label+'_clinical'};const result={};for(const key of ['main','clinical']){names.push(databases[key]);await admin.query('CREATE DATABASE '+databases[key]+' CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');result[key]=await mysql.createConnection({...opts,database:databases[key]});await result[key].query(`CREATE TABLE ${key==='main'?'migrations_log':'clinical_migrations_log'}(migration_name VARCHAR(255),execution_time_ms INT,success BOOLEAN,error_message TEXT)`);}
 const sql=fs.readFileSync(new URL('../../../database/migrations/1752_client_update_workflows.sql',import.meta.url),'utf8');await result.main.query(splitSqlStatements(stripSqlLineComments(sql)).find(s=>/^CREATE TABLE IF NOT EXISTS client_portal_share_events\b/.test(s)));await result.clinical.query(fs.readFileSync(new URL('../../../database/clinical_migrations/045_current_clinical_context.sql',import.meta.url),'utf8'));return{dbs:result,databases};}
const close=async()=>{for(const d of Object.values(dbs||{}))await d.end();dbs=null;};
try{const[[v]]=await admin.query('SELECT VERSION() v');assert.match(v.v,/^8\.0\.44/);proof.mysqlVersion=v.v;let f=await fresh('gold');dbs=f.dbs;for(const d of definitions){await dbs[d.key].query(source(d).sql);const s=await shape(dbs[d.key],d);manifest[d.name]={sourceSha256:d.sha,targetColumns:s.columns.filter(c=>d.columns.includes(c.name)).map(({position,...c})=>c)};}await close();
 f=await fresh('apply');dbs=f.dbs;await dbs.clinical.query("INSERT INTO clinical_client_context(agency_id,client_id,presenting_problem,revision,updated_by_user_id) VALUES(2,7,'Synthetic existing concern',5,12)");await dbs.main.query("INSERT INTO client_portal_share_events(agency_id,client_id,recipient_user_id,kind,reference_id) VALUES(2,7,20,'assessment','synthetic-old')");const[[old]]=await dbs.clinical.query('SELECT * FROM clinical_client_context');
 await check('verify mode performs no DDL in either database',async()=>{assert.equal((await runDec4Migrations(dbs,{manifest,databases:f.databases})).ready,false);});await check('both source migrations execute with MySQL8 INSTANT and preserve prior fields',async()=>{const r=await runDec4Migrations(dbs,{manifest,databases:f.databases,mode:'apply'});assert.ok(r.ready&&r.migrations.every(m=>m.applied));const[[row]]=await dbs.clinical.query('SELECT * FROM clinical_client_context');for(const k of Object.keys(old))assert.equal(row[k],old[k]);assert.equal(row.medications_json,null);assert.equal(row.diagnoses_explicitly_set,0);const[[event]]=await dbs.main.query('SELECT assigned_by_user_id FROM client_portal_share_events');assert.equal(event.assigned_by_user_id,null);});await check('successful migration history never replays',async()=>{const r=await runDec4Migrations(dbs,{manifest,databases:f.databases,mode:'apply'});assert.ok(r.migrations.every(m=>m.alreadyApplied&&!m.applied));});
 await dbs.clinical.query('CREATE TABLE clinical_diagnoses(id BIGINT AUTO_INCREMENT PRIMARY KEY,agency_id INT,client_id INT,clinical_note_id BIGINT,clinical_session_id BIGINT,icd10_code VARCHAR(20),description TEXT,concern_kind VARCHAR(50),justification TEXT,onset_date DATE,is_primary INT,is_active INT,created_by_user_id INT,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,documentation_date DATE)');
 // Install the chart service's prerequisites only in the disposable clinical fixture.
 for (const filename of [
   '028_diagnosis_review_controls.sql',
   '049_diagnosis_recorded_at.sql',
   '050_clinical_diagnosis_sets.sql',
   '056_diagnosis_set_provenance.sql'
 ]) {
   const sql = fs.readFileSync(new URL('../../../database/clinical_migrations/' + filename, import.meta.url), 'utf8');
   for (const statement of splitSqlStatements(stripSqlLineComments(sql))) await dbs.clinical.query(statement);
 }
 process.env.CLIENT_CHAT_ENCRYPTION_KEY_BASE64 = Buffer.alloc(32,71).toString('base64');
 const crypto = await import('../services/clinicalNoteCrypto.service.js');
 const pool = mysql.createPool({...opts, database:f.databases.clinical, connectionLimit:3});
 try {
   const chartDependencies = {
     '../config/clinicalDatabase.js': {default:pool},
     './clinicalNoteCrypto.service.js': crypto,
     './clinicalDiagnosisCatalog.js': await import('../services/clinicalDiagnosisCatalog.js'),
     './treatmentPlanPrecedence.service.js': await import('../services/treatmentPlanPrecedence.service.js'),
     '../../../frontend/src/utils/diagnosisContent.js': await import('../../../frontend/src/utils/diagnosisContent.js')
   };
   const diagnosisSets = await loadSource(new URL('../services/clinicalDiagnosisSets.service.js', import.meta.url), {
     ...chartDependencies,
     'node:crypto': await import('node:crypto')
   });
   const service = await loadSource(new URL('../services/clientClinicalContext.service.js', import.meta.url), {
     ...chartDependencies,
     './clinicalDiagnosisSets.service.js': diagnosisSets,
     './clinicalDiagnosisAttach.service.js': {upsertClinicalDiagnosis:async()=>{throw Error('Unexpected diagnosis insertion')}},
     './clinicalDiagnosisPolicy.service.js': {saveDiagnosisReview:async()=>{throw Error('Unexpected diagnosis review')}}
   });
   await check('actual chart service encrypts medications and preserves existing presenting problem',async()=>{const r=await service.saveClientClinicalContext({agencyId:2,clientId:7,actorUserId:12,input:{revision:5,medications:{items:[{name:'Synthetic medication'}],commentsHtml:''}}});assert.equal(r.presentingProblem,old.presenting_problem);assert.equal(r.medications.items[0].name,'Synthetic medication');const[[row]]=await dbs.clinical.query('SELECT medications_json FROM clinical_client_context');assert.ok(!row.medications_json.includes('Synthetic medication'));assert.equal(JSON.parse(crypto.maybeDecryptNotePayload(row.medications_json)).items[0].name,'Synthetic medication');});await check('stale chart revision rolls back without partial medication writes',async()=>{await assert.rejects(service.saveClientClinicalContext({agencyId:2,clientId:7,actorUserId:12,input:{revision:5,medications:{items:[],commentsHtml:''}}}),e=>e.status===409);});
   await check('explicit empty diagnosis list is recorded without deleting diagnosis history', async () => {
     await dbs.clinical.execute(`INSERT INTO clinical_diagnoses
       (agency_id,client_id,icd10_code,description,justification,is_primary,is_active)
       VALUES (2,7,'F41.9','Synthetic prior diagnosis','Synthetic rationale',1,1)`);
     await dbs.clinical.execute(`UPDATE clinical_client_context SET diagnoses_recorded_at='2026-12-01 10:00:00'
       WHERE agency_id=2 AND client_id=7`);
     const result = await service.saveClientClinicalContext({agencyId:2,clientId:7,actorUserId:12,input:{revision:6,diagnoses:[]}});
     assert.ok(result.diagnosesExplicitlySet);
     assert.equal(result.diagnoses.length,0);
     const [sets] = await dbs.clinical.execute(`SELECT * FROM clinical_diagnosis_sets
       WHERE agency_id=2 AND client_id=7 ORDER BY id`);
     assert.equal(sets.length,2);
     const [prior, cleared] = sets;
     assert.equal(prior.source_ref,'legacy_chart');
     assert.equal(prior.recorded_by_user_id,null);
     assert.equal(JSON.parse(prior.diagnoses_enc)._enc,true);
     const [diagnosis] = JSON.parse(crypto.maybeDecryptNotePayload(prior.diagnoses_enc));
     assert.equal(diagnosis.icd10Code,'F41.9');
     assert.equal(diagnosis.justification,'Synthetic rationale');
     assert.equal(cleared.recorded_by_user_id,12);
     assert.equal(JSON.parse(cleared.diagnoses_enc)._enc,true);
     assert.deepEqual(JSON.parse(crypto.maybeDecryptNotePayload(cleared.diagnoses_enc)),[]);
     assert.equal(JSON.parse(cleared.change_details_enc)._enc,true);
     const changes = JSON.parse(crypto.maybeDecryptNotePayload(cleared.change_details_enc));
     assert.equal(changes.removed[0].icd10Code,'F41.9');
     const [[row]] = await dbs.clinical.execute('SELECT is_active FROM clinical_diagnoses WHERE agency_id=2 AND client_id=7');
     assert.equal(row.is_active,0);
   });
 }finally{await pool.end();}
 await check('future share attribution does not infer a historical human actor',async()=>{await dbs.main.query("INSERT INTO client_portal_share_events(agency_id,client_id,recipient_user_id,kind,reference_id,assigned_by_user_id) VALUES(2,7,20,'assessment','synthetic-new',12)");const[rows]=await dbs.main.query('SELECT assigned_by_user_id FROM client_portal_share_events ORDER BY id');assert.deepEqual(rows.map(r=>r.assigned_by_user_id),[null,12]);});await close();
 f=await fresh('failed');dbs=f.dbs;await dbs.main.query("INSERT INTO migrations_log VALUES('1929_original_failure',0,0,'original evidence')");await check('original failed main history blocks BOTH schemas before DDL',async()=>{await assert.rejects(runDec4Migrations(dbs,{manifest,databases:f.databases,mode:'apply'}));assert.ok(!(await shape(dbs.clinical,definitions[0])).columns.some(c=>c.name==='medications_json'));const[[row]]=await dbs.main.query('SELECT error_message FROM migrations_log');assert.equal(row.error_message,'original evidence');});await close();
 f=await fresh('partial');dbs=f.dbs;await dbs.clinical.query('ALTER TABLE clinical_client_context ADD COLUMN medications_json LONGTEXT NULL');await check('partial or unreceipted schema is never silently adopted or replayed',async()=>assert.rejects(runDec4Migrations(dbs,{manifest,databases:f.databases,mode:'apply'})));proof.passed=true;
}catch(e){proof.errorCode=e.code||'DEC4_NATIVE_FAILED';proof.error=String(e.message).slice(0,600);process.exitCode=1;}finally{await close();for(const n of names)await admin.query('DROP DATABASE IF EXISTS '+n);await admin.end();fs.writeFileSync('/tmp/dec4-native-result.json',JSON.stringify(proof,null,2)+'\n');fs.writeFileSync('/tmp/dec4-schema-manifest.json',JSON.stringify(manifest,null,2)+'\n');console.log(JSON.stringify(proof));}process.exit(process.exitCode||0);
