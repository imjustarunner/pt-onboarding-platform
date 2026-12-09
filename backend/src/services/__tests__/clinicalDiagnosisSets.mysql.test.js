import {afterAll,beforeAll,describe,expect,it,vi} from 'vitest';
import mysql from 'mysql2/promise';
import {readFile} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import {splitSqlStatements,stripSqlLineComments} from '../../utils/migrationSql.js';
import {publishReviewedDiagnoses,publishProgressDiagnosisChange,saveClientClinicalContext,readClientClinicalContext} from '../clientClinicalContext.service.js';
import {loadCurrentClinicalDiagnoses} from '../currentClinicalDiagnoses.service.js';
import {recordDocumentDiagnoses,diagnosisFingerprint,diagnosisSetHistory,encounterDiagnosisSet} from '../clinicalDiagnosisSets.service.js';
vi.mock('../../models/clinical/ClinicalTreatmentPlan.model.js',()=>({default:{listByClient:async()=>[]}}));
vi.mock('../treatmentPlanIntakeContext.service.js',()=>({loadTreatmentPlanIntakeContext:async()=>[]}));
vi.mock('../clinicalDiagnosisPolicy.service.js',()=>({validateDiagnosisWrite:vi.fn(),saveDiagnosisReview:vi.fn()}));
const url=process.env.AURICWELL_SIGNING_TEST_MYSQL_URL;
const socketPath=process.env.PROVIDER_REFERRAL_TEST_SOCKET;
describe.skipIf(!url && !socketPath)('grouped chart diagnosis history on MySQL',()=>{
 let admin,db,name;
 beforeAll(async()=>{
  const u=new URL(url || 'mysql://root@127.0.0.1:3306');
  if(u.hostname!=='127.0.0.1'||!u.port||u.pathname && u.pathname!=='/')throw Error('Use a dedicated local fixture');
  const options={...(socketPath ? {socketPath} : {}),host:u.hostname,port:Number(u.port),user:u.username,password:u.password,timezone:'Z'};
  admin=await mysql.createConnection(options);name='aw_dx_sets_'+randomBytes(8).toString('hex');await admin.query('CREATE DATABASE '+name);
  db=mysql.createPool({...options,database:name});
  vi.stubEnv('CLIENT_CHAT_ENCRYPTION_KEY_BASE64',Buffer.alloc(32,8).toString('base64'));
  for (const f of ['001_create_clinical_data_plane','002_medical_billing_foundations','006_diagnosis_justification_and_plan_note_links','007_treatment_plan_effective_date_direction_diagnoses','008_diagnosis_concern_kind','028_diagnosis_review_controls','044_diagnosis_documentation_date','045_current_clinical_context','047_client_chart_medications','048_treatment_plan_publication_history','049_diagnosis_recorded_at','050_clinical_diagnosis_sets','051_plan_diagnosis_event_month','056_diagnosis_set_provenance']){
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
  await update(10,{diagnoses:rows});await update(11,{diagnoses:[rows[2]],removalReasons:{'F41.1':'Resolved','F32.A':'Entered in error'}});
  const history=await diagnosisSetHistory(scope,db);
  expect(history).toHaveLength(10);
  expect(history[0].changes.removed.map(row=>row.reason)).toEqual(['Resolved','Entered in error']);
  expect(history[0].changes.lineage['Z63.4'].added).toEqual(history[1].changes.lineage['Z63.4'].added);
  expect(history[0].changes.lineage['Z63.4'].entryId).toBe(history[1].changes.lineage['Z63.4'].entryId);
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

 it('retains the intake source through plan carry-forward and links only confirmed progress edits to the note',async()=>{
  const scope={agencyId:45,clientId:101,actorUserId:21};
  const rows=['F41.1','F32.A','Z63.4'].map((icd10Code,i)=>({icd10Code,isPrimary:i===0,description:'Synthetic diagnosis '+i,justification:'Synthetic rationale '+i}));
  const connection=await db.getConnection();
  try {
    await connection.beginTransaction();
    await publishReviewedDiagnoses({...scope,diagnoses:rows,sourceRef:'signed_intake:1010'},connection);
    await recordDocumentDiagnoses(scope,rows,rows,'plan:2020',connection);
    await connection.commit();
    const [intake]=await diagnosisSetHistory(scope,connection);
    const resolvePlan=(planRows)=>loadCurrentClinicalDiagnoses(scope,{clinical:connection,chartDiagnoses:[],chartContext:{},intake:null,plans:[{id:2020,status:'active',effective_date:'2026-12-01',planDiagnoses:planRows,approval:{ready:true}}]});
    expect((await resolvePlan(rows)).source.setId).toBe(intake.id);
    expect((await resolvePlan([{...rows[0],justification:'Different synthetic text'},...rows.slice(1)])).source.setId).toBeUndefined();
    const before=await readClientClinicalContext(scope,connection);
    const changed=[rows[0],{...rows[1],justification:'Revised synthetic rationale'}];
    const input={note:{id:3030,client_id:101,agency_id:45},chart:{diagnoses:changed,diagnosisChange:{clientId:101,publish:true,revision:before.revision,baseFingerprint:diagnosisFingerprint(rows),removalReasons:{'Z63.4':'Resolved'}}},actorUserId:21};
    await expect(publishProgressDiagnosisChange({...input,confirmed:false},connection)).rejects.toMatchObject({status:422});
    expect(await diagnosisSetHistory(scope,connection)).toHaveLength(1);
    await connection.beginTransaction();
    await publishProgressDiagnosisChange({...input,confirmed:true},connection);
    await connection.commit();
    const [next,original]=await diagnosisSetHistory(scope,connection);
    expect(original.diagnoses).toEqual(rows);
    const [[used]]=await connection.execute('SELECT diagnosis_set_id FROM clinical_diagnosis_set_uses WHERE agency_id=45 AND client_id=101 AND source_ref=?',['plan:2020']);
    expect(used.diagnosis_set_id).toBe(intake.id);
    expect(next.diagnoses).toEqual(changed);
    expect(next.changes.lineage['F41.1']).toEqual(original.changes.lineage['F41.1']);
    expect(next.changes.lineage['F32.A'].added.source).toBe('signed_intake:1010');
    expect(next.changes.lineage['F32.A'].changed.source).toBe('progress_note:3030');
    expect(next.changes.removed[0]).toMatchObject({icd10Code:'Z63.4',reason:'Resolved'});
    await expect(publishProgressDiagnosisChange({...input,confirmed:true},connection)).rejects.toMatchObject({status:409});
    expect(await encounterDiagnosisSet(scope,'2001-12-01',connection)).toBeNull();
  } finally {await connection.rollback();connection.release();}
 });
});
