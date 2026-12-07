import {afterAll,beforeAll,describe,expect,it,vi} from 'vitest';
import mysql from 'mysql2/promise';
import {readFile} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import {splitSqlStatements,stripSqlLineComments} from '../../utils/migrationSql.js';
import {saveClientClinicalContext} from '../clientClinicalContext.service.js';
import {diagnosisSetHistory} from '../clinicalDiagnosisSets.service.js';
vi.mock('../treatmentPlanIntakeContext.service.js',()=>({loadTreatmentPlanIntakeContext:async()=>[]}));
vi.mock('../clinicalDiagnosisPolicy.service.js',()=>({validateDiagnosisWrite:vi.fn(),saveDiagnosisReview:vi.fn()}));
const url=process.env.AURICWELL_SIGNING_TEST_MYSQL_URL;
describe.skipIf(!url)('grouped chart diagnosis history on MySQL',()=>{
 let admin,db,name;
 beforeAll(async()=>{
  const u=new URL(url);
  if(u.hostname!=='127.0.0.1'||!u.port||u.pathname && u.pathname!=='/')throw Error('Use a dedicated local fixture');
  const options={host:u.hostname,port:Number(u.port),user:u.username,password:u.password,timezone:'Z'};
  admin=await mysql.createConnection(options);name='aw_dx_sets_'+randomBytes(8).toString('hex');await admin.query('CREATE DATABASE '+name);
  db=mysql.createPool({...options,database:name});
  vi.stubEnv('CLIENT_CHAT_ENCRYPTION_KEY_BASE64',Buffer.alloc(32,8).toString('base64'));
  for (const f of ['001_create_clinical_data_plane','002_medical_billing_foundations','006_diagnosis_justification_and_plan_note_links','007_treatment_plan_effective_date_direction_diagnoses','008_diagnosis_concern_kind','044_diagnosis_documentation_date','045_current_clinical_context','047_client_chart_medications','048_treatment_plan_publication_history','049_diagnosis_recorded_at','050_clinical_diagnosis_sets','051_plan_diagnosis_event_month']){
   const sql=await readFile(new URL('../../../../database/clinical_migrations/'+f+'.sql',import.meta.url),'utf8');
   for (const q of splitSqlStatements(stripSqlLineComments(sql)))await db.query(q);
  }

 });
 afterAll(async()=>{vi.unstubAllEnvs();await db?.end();if(admin){if(name)await admin.query('DROP DATABASE '+name);await admin.end();}});
 it('preserves full dated sets, resolves source on server, and rejects cross-client and stale choices',async()=>{
  const scope={agencyId:7,clientId:19,actorUserId:32};
  const rows=['F41.1','F32.A','Z63.4'].map((icd10Code,i)=>({icd10Code,isPrimary:i===0,description:'Synthetic fixture',justification:'Synthetic evidence '+icd10Code}));
  const update=(revision,input,context=scope)=>saveClientClinicalContext({...context,input:{revision,...input}},db);
  for(let i=0;i<10;i++)await update(i,{diagnoses:[{...rows[0],justification:'Earlier '+i}]});
  await update(10,{diagnoses:rows});await update(11,{diagnoses:[rows[2]]});
  const history=await diagnosisSetHistory(scope,db);
  expect(history).toHaveLength(10);
  expect(history[1].diagnoses).toEqual(rows);
  expect(new Set(history.map(set=>set.key)).size).toBe(10);
  await expect(update(12,{diagnosisSetKey:history[1].key},{...scope,clientId:20})).rejects.toMatchObject({status:409});
  await expect(update(0,{diagnosisSetKey:history[1].key},{...scope,clientId:20})).rejects.toMatchObject({status:409});
  const selected=await update(12,{diagnosisSetKey:history[1].key});
  expect(selected.diagnoses.map(d=>d.justification).sort()).toEqual(rows.map(d=>d.justification).sort());
  await expect(update(12,{diagnosisSetKey:history[1].key})).rejects.toMatchObject({status:409});
  const [[cipher]]=await db.query('SELECT diagnoses_enc FROM clinical_diagnosis_sets ORDER BY id DESC LIMIT 1');
  expect(JSON.parse(cipher.diagnoses_enc)._enc).toBe(true);expect(cipher.diagnoses_enc).not.toContain('Synthetic evidence');
 });
});
