/** Actual MySQL8 upsert semantics; disposable synthetic rows, no live records. */
import { beforeAll, beforeEach, afterAll, describe, it, expect, vi } from 'vitest';
import mysql from 'mysql2/promise';
const fixture = vi.hoisted(() => ({ pool:null, statements:0 }));
vi.mock('../../config/database.js', () => ({default:{execute:(...args)=>{fixture.statements++;return fixture.pool.execute(...args);}}}));
import HiringProfile from '../HiringProfile.model.js';
const columns=[
 'candidate_user_id INT NOT NULL UNIQUE',"stage VARCHAR(40) NOT NULL DEFAULT 'applied'",'applied_role VARCHAR(120)','source VARCHAR(120)',
 'job_description_id INT','cover_letter_text MEDIUMTEXT','references_json JSON','references_consent_json JSON',
 'references_consent_at DATETIME','job_acknowledged TINYINT NOT NULL DEFAULT 0','fluent_languages_json JSON','credential VARCHAR(255)',
 'license_number VARCHAR(120)','best_time_to_contact VARCHAR(255)','interview_availability TEXT',
 'independently_credentialed TINYINT','group_practice_insurances TEXT','willing_to_supervise TINYINT'
];
const application={candidateUserId:71,stage:'interview',appliedRole:'Synthetic QA role',source:'Synthetic application',jobDescriptionId:17,
 coverLetterText:'Synthetic letter',referencesJson:[{name:'Synthetic Referee',email:'reference@example.test'}],
 referencesConsentJson:{referenceReleaseSigned:true},referencesConsentAt:'2026-12-01 10:00:00',jobAcknowledged:true,
 fluentLanguagesJson:['English','Spanish'],credential:'Synthetic degree',licenseNumber:'QA-NOT-A-LICENSE',bestTimeToContact:'Morning',
 interviewAvailability:'Tuesday',independentlyCredentialed:false,groupPracticeInsurances:'Synthetic only',willingToSupervise:false};
describe.skipIf(!process.env.SCHEDULING_TEST_MYSQL_PORT)('hiring profile integrity on disposable MySQL8',()=>{
 let admin,pool;
 const database=`codex_hiring_integrity_${process.pid}_${Date.now()}`;
 const schema=async(size='full')=>{
  await pool.query('DROP TABLE IF EXISTS hiring_reference_requests');await pool.query('DROP TABLE IF EXISTS hiring_profiles');
  const selected=size==='minimal'?columns.slice(0,4):size==='legacy'?columns.slice(0,11).filter(c=>!c.startsWith('references_consent_')):size==='consent'?columns.slice(0,11):columns;
  await pool.query(`CREATE TABLE hiring_profiles(id INT AUTO_INCREMENT PRIMARY KEY,${selected.join(',')},updated_at DATETIME(6) DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6))`);
  await pool.query('CREATE TABLE hiring_reference_requests(id INT PRIMARY KEY,hiring_profile_id INT,agency_id INT,status VARCHAR(40),responses_json JSON)');
 };
 beforeAll(async()=>{
  const options={host:'127.0.0.1',port:Number(process.env.SCHEDULING_TEST_MYSQL_PORT),user:'root',password:'',timezone:'+00:00'};
  admin=await mysql.createConnection(options);expect((await admin.query('SELECT VERSION() v'))[0][0].v).toMatch(/^8\./);
  await admin.query(`CREATE DATABASE ${database}`);pool=mysql.createPool({...options,database,connectionLimit:6});fixture.pool=pool;
 });
 beforeEach(async()=>{await schema();fixture.statements=0;});
 afterAll(async()=>{await pool?.end();if(admin){await admin.query(`DROP DATABASE IF EXISTS ${database}`);await admin.end();}});
 const data=row=>{const {updated_at,stage,...saved}=row;return saved;};
 it.each(['interview','offer','hired','not_hired','applied'])('preserves application fields and separately saved answers on %s',async stage=>{
  const before=await HiringProfile.upsert(application);
  await pool.execute('INSERT INTO hiring_reference_requests VALUES(91,?,2,?,?)',[before.id,'completed',JSON.stringify({strengths:'Synthetic answer',questionnaireVersion:3})]);
  const [[answer]]=await pool.query('SELECT * FROM hiring_reference_requests');
  const after=await HiringProfile.upsert({candidateUserId:71,stage});
  expect(after.stage).toBe(stage);expect(data(after)).toEqual(data(before));
  expect((await pool.query('SELECT * FROM hiring_reference_requests'))[0]).toEqual([answer]);
 });
 it('does not overwrite a concurrent reference or consent revocation with a stage update',async()=>{
  await HiringProfile.upsert(application);
  await Promise.all([
   HiringProfile.upsert({candidateUserId:71,stage:'hired'}),
   HiringProfile.upsert({candidateUserId:71,referencesJson:[{name:'Replacement synthetic referee'}],referencesConsentJson:{revoked:true}})
  ]);
  const saved=await HiringProfile.findByCandidateUserId(71);
  expect(saved.stage).toBe('hired');expect(saved.references_json).toEqual([{name:'Replacement synthetic referee'}]);expect(saved.references_consent_json).toEqual({revoked:true});expect(saved.credential).toBe(application.credential);
 });
 it('preserves undefined fields while honoring explicit null, false and empty arrays',async()=>{
  const before=await HiringProfile.upsert(application);
  const saved=await HiringProfile.upsert({candidateUserId:71,stage:undefined,referencesJson:undefined,referencesConsentJson:null,coverLetterText:null,jobAcknowledged:false,fluentLanguagesJson:[],willingToSupervise:true});
  expect(saved.stage).toBe('interview');expect(saved.references_json).toEqual(before.references_json);expect(saved.references_consent_json).toBeNull();expect(saved.cover_letter_text).toBeNull();expect(saved.job_acknowledged).toBe(0);expect(saved.fluent_languages_json).toEqual([]);expect(saved.willing_to_supervise).toBe(1);
  expect((await HiringProfile.upsert({candidateUserId:71,referencesJson:[]})).references_json).toEqual([]);
 });
 it('uses defaults only for insertion and leaves an empty update harmless',async()=>{
  const before=await HiringProfile.upsert({candidateUserId:72});expect(before).toMatchObject({stage:'applied',job_acknowledged:0,references_json:null});
  expect(await HiringProfile.upsert({candidateUserId:72})).toEqual(before);
 });
 it.each(['consent','legacy','minimal'])('preserves available columns on a supported %s schema',async size=>{
  await schema(size);const before=await HiringProfile.upsert(application);const after=await HiringProfile.upsert({candidateUserId:71,stage:'hired'});
  expect(after.stage).toBe('hired');expect(data(after)).toEqual(data(before));
 });
 it('preserves an existing job when its historical null-preserving edit is used',async()=>{
  await HiringProfile.upsert(application);expect((await HiringProfile.upsert({candidateUserId:71,jobDescriptionId:null})).job_description_id).toBe(17);
 });
 it('does not disguise a missing table as an older-schema retry',async()=>{
  await pool.query('DROP TABLE hiring_profiles');fixture.statements=0;
  await expect(HiringProfile.upsert({candidateUserId:71,stage:'hired'})).rejects.toMatchObject({code:'ER_NO_SUCH_TABLE'});expect(fixture.statements).toBe(1);
 });
});
