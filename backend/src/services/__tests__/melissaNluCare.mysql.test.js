import mysql from 'mysql2/promise';
import {readFileSync} from 'node:fs';
import {beforeAll,beforeEach,afterAll,describe,it,expect,vi} from 'vitest';
vi.mock('../../config/database.js',()=>({default:{}}));
import {staffCareEligibility} from '../staffCareEligibility.service.js';
import {eligibleProviderServices} from '../../utils/providerServiceOfferings.js';
const port=Number(process.env.MELISSA_NLU_TEST_MYSQL_PORT);
const migration=readFileSync(new URL('../../../../database/migrations/1902_melissa_nlu_clinical_and_learning.sql',import.meta.url),'utf8');
const schema=`melissa_nlu_test_${process.pid}`;
(port?describe:describe.skip)('native NLU-only dual service correction',()=>{
 let db;
 const profile={keep:'preserve',serviceOfferingsByAgency:{'2':['coaching'],'6':['tutoring']},availabilityByAgency:{'2':{seesClients:false},'6':{seesClients:false,acceptingNewClients:false,virtual:true}}};
 beforeAll(async()=>{
  if([3306,3307].includes(port))throw new Error('Disposable local MySQL only');
  db=await mysql.createConnection({host:'127.0.0.1',port,user:'root',password:'',multipleStatements:true});
  await db.query(`CREATE DATABASE ${schema}`);await db.query(`USE ${schema}`);
  await db.query(`CREATE TABLE users(id INT PRIMARY KEY,first_name VARCHAR(80),last_name VARCHAR(80),role VARCHAR(30),status VARCHAR(30),is_active BOOLEAN,is_archived BOOLEAN,is_demo BOOLEAN);
    CREATE TABLE agencies(id INT PRIMARY KEY,slug VARCHAR(60),feature_flags JSON);
    CREATE TABLE user_agencies(user_id INT,agency_id INT,is_active BOOLEAN,agency_role VARCHAR(60),PRIMARY KEY(user_id,agency_id));
    CREATE TABLE provider_public_profiles(user_id INT PRIMARY KEY,public_details_json JSON);`);
 });
 afterAll(async()=>{if(db){await db.query(`DROP DATABASE IF EXISTS ${schema}`);await db.end();}});
 beforeEach(async()=>{
  await db.query('DELETE FROM provider_public_profiles; DELETE FROM user_agencies; DELETE FROM users; DELETE FROM agencies');
  await db.query("INSERT INTO users VALUES(71,'Melissa','Mendez','staff','ACTIVE_EMPLOYEE',1,0,0),(72,'Other','Provider','provider','ACTIVE',1,0,0); INSERT INTO agencies VALUES(2,'itsco',JSON_OBJECT('keep',1)),(6,'nextlevelup',JSON_OBJECT('keep',2)); INSERT INTO user_agencies VALUES(71,2,1,'admin'),(71,6,1,'tutor'),(72,6,1,'provider');");
  await db.execute('INSERT INTO provider_public_profiles VALUES(71,?)',[JSON.stringify(profile)]);
 });
 const get=async()=>{const [[row]]=await db.query('SELECT public_details_json FROM provider_public_profiles WHERE user_id=71');return row.public_details_json;};
 it('enables Clinical and Learning for NLU while preserving other agencies, intake choices and global role',async()=>{
  await db.query(migration);const changed=await get();
  expect(changed.serviceOfferingsByAgency['6']).toEqual(['counseling','tutoring']);
  expect(changed.availabilityByAgency['6']).toEqual({seesClients:true,acceptingNewClients:false,virtual:true});
  expect(changed.serviceOfferingsByAgency['2']).toEqual(profile.serviceOfferingsByAgency['2']);expect(changed.keep).toBe('preserve');
  expect((await db.query('SELECT agency_role FROM user_agencies WHERE user_id=71 AND agency_id=2'))[0][0].agency_role).toBe('admin');
  const [[person]]=await db.query('SELECT role,status,is_active,is_archived FROM users WHERE id=71');expect(person.role).toBe('staff');
  const care=staffCareEligibility({...person,agency_role:'provider',membership_active:1,credential:'LPC',public_details_json:changed},6);
  expect(eligibleProviderServices({...person,agency_role:'provider',public_details_json:changed},6,[{service_type:'counseling'},{service_type:'tutoring'}],[],care).map(s=>[s.serviceType,s.offered,s.onlineScheduling])).toEqual([['counseling',true,false],['tutoring',true,false]]);
 });
 it('keeps clinical qualification checks rather than inventing a credential',async()=>{
  await db.query(migration);const changed=await get();
  const person={role:'staff',status:'ACTIVE_EMPLOYEE',agency_role:'provider',is_active:1,membership_active:1,public_details_json:changed};
  const care=staffCareEligibility(person,6);
  expect(eligibleProviderServices(person,6,[{service_type:'counseling'},{service_type:'tutoring'}],[],care).find(s=>s.serviceType==='counseling').offered).toBe(false);
 });
 it('records scoped before-images and is idempotent without resetting later choices',async()=>{
  await db.query(migration);const [[row]]=await db.query('SELECT feature_flags FROM agencies WHERE id=6');
  expect(row.feature_flags).toMatchObject({keep:2,providerCareCorrections:{melissa20261130:{actorType:'schema_migration',userId:71,previousAgencyRole:'tutor',previousServiceOfferings:['tutoring'],previousSeesClients:false}}});
  await db.query("UPDATE user_agencies SET agency_role='supervisor' WHERE user_id=71 AND agency_id=6");await db.query(migration);
  expect((await db.query('SELECT agency_role FROM user_agencies WHERE user_id=71 AND agency_id=6'))[0][0].agency_role).toBe('supervisor');
 });
 it.each(['inactive','duplicate','wrong agency','no membership'])('does not modify an ambiguous or out-of-scope identity: %s',async mode=>{
  if(mode==='inactive')await db.query('UPDATE users SET is_active=0 WHERE id=71');
  if(mode==='duplicate')await db.query("UPDATE users SET first_name='Melissa',last_name='Mendez' WHERE id=72");
  if(mode==='wrong agency')await db.query("UPDATE agencies SET slug='different' WHERE id=6");
  if(mode==='no membership')await db.query('DELETE FROM user_agencies WHERE user_id=71 AND agency_id=6');
  await db.query(migration);expect(await get()).toEqual(profile);
 });
});
