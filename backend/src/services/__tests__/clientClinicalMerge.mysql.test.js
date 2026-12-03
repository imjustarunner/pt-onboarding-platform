import {beforeAll,afterAll,beforeEach,it,expect,describe} from 'vitest';
import mysql from 'mysql2/promise';
import {readFileSync} from 'node:fs';
import {mergeClinicalInventory,moveClinicalMergeRecords,preserveMergeProviders,mainMergeInventory,moveMainClientRecords,preserveMergeAgencyAssignments,preserveMergeServices} from '../clientClinicalMerge.service.js';
import {beginClientMergeTransaction,reconcileClientMergeOperation} from '../clientMergeTransaction.service.js';
const socket=process.env.NARRIVA_MYSQL_SOCKET;
const suite=socket?describe:describe.skip;
suite('clinical merge data-plane integrity',()=>{
 let admin,main,clinical;
 beforeAll(async()=>{
  admin=await mysql.createConnection({socketPath:socket,user:'root',multipleStatements:true});
  await admin.query('CREATE DATABASE IF NOT EXISTS client_merge_main_test;CREATE DATABASE IF NOT EXISTS client_merge_clinical_test');
  main=mysql.createPool({socketPath:socket,user:'root',database:'client_merge_main_test',multipleStatements:true,connectionLimit:6});
  clinical=mysql.createPool({socketPath:socket,user:'root',database:'client_merge_clinical_test',multipleStatements:true,connectionLimit:6});
  await main.query(readFileSync(new URL('../../../../database/migrations/1910_client_merge_operations.sql',import.meta.url),'utf8'));
  await main.query('CREATE TABLE IF NOT EXISTS clients(id INT PRIMARY KEY,organization_id INT,provider_id INT,service_day VARCHAR(20));CREATE TABLE IF NOT EXISTS client_provider_assignments(id INT AUTO_INCREMENT PRIMARY KEY,client_id INT,organization_id INT,provider_user_id INT,service_day VARCHAR(20),is_active BOOL,is_primary BOOL,created_by_user_id INT,updated_by_user_id INT,UNIQUE KEY uq_assignment(client_id,organization_id,provider_user_id,service_day));');
  await main.query("CREATE TABLE IF NOT EXISTS appointments(id INT PRIMARY KEY,learning_context_json JSON);CREATE TABLE IF NOT EXISTS client_service_enrollments(id INT PRIMARY KEY,client_id INT,agency_id INT,service_kind VARCHAR(30),provider_user_id INT,organization_id INT,label VARCHAR(100),is_active BOOL,UNIQUE KEY service_key(client_id,agency_id,service_kind,provider_user_id,organization_id));CREATE TABLE IF NOT EXISTS client_agency_assignments(client_id INT,agency_id INT,is_primary BOOL,is_active BOOL,PRIMARY KEY(client_id,agency_id));CREATE TABLE IF NOT EXISTS clinical_note_drafts(id INT PRIMARY KEY,client_id INT,input_text VARCHAR(200));");
  await clinical.query('CREATE TABLE IF NOT EXISTS clinical_treatment_plans(id INT PRIMARY KEY,client_id INT,agency_id INT,status VARCHAR(20),created_at DATETIME,updated_at DATETIME,created_by_user_id INT NULL,title VARCHAR(255) NULL);CREATE TABLE IF NOT EXISTS clinical_documents(id INT PRIMARY KEY,client_id INT,signed_file VARCHAR(100));CREATE TABLE IF NOT EXISTS clinical_form_records(id INT PRIMARY KEY,client_id INT,content VARCHAR(100));');
 });
 afterAll(async()=>{await main?.end();await clinical?.end();await admin?.end();});
 beforeEach(async()=>{
  await main.query("DELETE FROM appointments;DELETE FROM client_service_enrollments;DELETE FROM client_agency_assignments;DELETE FROM clinical_note_drafts;DELETE FROM client_merge_operations;DELETE FROM client_provider_assignments;DELETE FROM clients;INSERT INTO clients VALUES(1,10,21,'Monday'),(2,11,22,'Tuesday')");
  await clinical.query("DELETE FROM clinical_treatment_plans;DELETE FROM clinical_documents;DELETE FROM clinical_form_records;INSERT INTO clinical_treatment_plans(id,client_id,agency_id,status,created_at,updated_at) VALUES(1,1,2,'active','2026-10-01',NULL),(2,2,2,'active','2026-11-01',NULL),(3,1,2,'draft','2026-12-02',NULL);INSERT INTO clinical_documents VALUES(1,2,'unchanged-signed.pdf');INSERT INTO clinical_form_records VALUES(1,2,'private safety plan')");
 });
 async function begin(){const a=await main.getConnection(),b=await clinical.getConnection();const t=await beginClientMergeTransaction({journal:main,main:a,clinical:b,keepId:1,sourceIds:[2],actorUserId:9,manifest:{synthetic:true}});return {a,b,t,close:async()=>{await t.rollback();await t.release();a.release();b.release();}};}
 it('merges every clinical document and form, keeps the latest active plan, and retains both affiliated providers',async()=>{
  const {a,b,t,close}=await begin();try{
   const inventory=await mergeClinicalInventory(b,[1,2],{lock:true});expect(inventory.currentPlan.id).toBe(2);
   await preserveMergeProviders(a,1,[2],9);await moveClinicalMergeRecords(b,1,[2],inventory);await t.commit();
   const [plans]=await clinical.query('SELECT id,client_id,status FROM clinical_treatment_plans ORDER BY id');expect(plans).toEqual([{id:1,client_id:1,status:'superseded'},{id:2,client_id:1,status:'active'},{id:3,client_id:1,status:'draft'}]);
   const [[doc]]=await clinical.query('SELECT * FROM clinical_documents');expect(doc).toMatchObject({client_id:1,signed_file:'unchanged-signed.pdf'});
   const [[form]]=await clinical.query('SELECT * FROM clinical_form_records');expect(form).toMatchObject({client_id:1,content:'private safety plan'});
   const [providers]=await main.query('SELECT client_id,organization_id,provider_user_id FROM client_provider_assignments ORDER BY organization_id');expect(providers).toEqual([{client_id:1,organization_id:10,provider_user_id:21},{client_id:1,organization_id:11,provider_user_id:22}]);
  }finally{await close();}
 });
 it('retains service contexts, deduplicates identical agency access and preserves a saved note draft',async()=>{
  await main.query("INSERT INTO client_service_enrollments VALUES(1,1,2,'counseling',21,10,'Counseling',1),(2,2,2,'counseling',22,11,'Counseling',1);INSERT INTO client_agency_assignments VALUES(1,2,1,1),(2,2,1,1);INSERT INTO clinical_note_drafts VALUES(1,2,'authored clinical narrative')");
  const {a,t,close}=await begin();try{
   const inventory=await mainMergeInventory(a,[1,2],{lock:true});expect(inventory.find(row=>row.table==='clinical_note_drafts').counts).toEqual([{clientId:1,count:0},{clientId:2,count:1}]);
   await preserveMergeAgencyAssignments(a,1,2);await preserveMergeServices(a,1,2);await moveMainClientRecords(a,1,2,inventory);await t.commit();
   expect((await main.query('SELECT client_id FROM client_service_enrollments ORDER BY id'))[0]).toEqual([{client_id:1},{client_id:1}]);
   expect((await main.query('SELECT input_text,client_id FROM clinical_note_drafts'))[0][0]).toMatchObject({input_text:'authored clinical narrative',client_id:1});
   expect((await main.query('SELECT * FROM client_agency_assignments WHERE client_id=1'))[0]).toHaveLength(1);
  }finally{await close();}
 });
 it('rejects conflicting service policies without changing either enrollment',async()=>{
  await main.query("INSERT INTO client_service_enrollments VALUES(1,1,2,'counseling',21,10,'Counseling',1),(2,2,2,'counseling',21,10,'Counseling',0)");
  const {a,t,close}=await begin();try{await expect(preserveMergeServices(a,1,2)).rejects.toMatchObject({status:409});await t.rollback();expect((await main.query('SELECT client_id FROM client_service_enrollments ORDER BY id'))[0]).toEqual([{client_id:1},{client_id:2}]);}finally{await close();}
 });
 it('rolls both data planes back when a transfer fails before the commit decision',async()=>{
  const {a,b,t,close}=await begin();try{await a.query('UPDATE clients SET provider_id=99 WHERE id=1');await b.query('UPDATE clinical_documents SET client_id=1');await t.rollback();
   expect((await main.query('SELECT provider_id FROM clients WHERE id=1'))[0][0].provider_id).toBe(21);
   expect((await clinical.query('SELECT client_id FROM clinical_documents'))[0][0].client_id).toBe(2);
  }finally{await close();}
 });
 it('recovers prepared branches after an interrupted commit and never reruns clinical transfers',async()=>{
  const a=await main.getConnection(),b=await clinical.getConnection();let interrupt=true;
  const interrupted={execute:(...args)=>a.execute(...args),query:(sql,...args)=>{if(interrupt&&sql.startsWith('XA COMMIT')){interrupt=false;throw new Error('synthetic commit interruption');}return a.query(sql,...args);}};
  const t=await beginClientMergeTransaction({journal:main,main:interrupted,clinical:b,keepId:1,sourceIds:[2],actorUserId:9,manifest:{synthetic:true}});
  try{await a.query('UPDATE clients SET provider_id=99 WHERE id=1');await b.query('UPDATE clinical_documents SET client_id=1');await expect(t.commit()).rejects.toThrow('interruption');
   await expect(t.rollback()).rejects.toMatchObject({code:'CLIENT_MERGE_RECONCILIATION_REQUIRED'});
   expect(await reconcileClientMergeOperation({journal:main,main:a,clinical:b,id:t.id})).toMatchObject({decision:'COMMIT',applied:false});
   await reconcileClientMergeOperation({journal:main,main:a,clinical:b,id:t.id,apply:true});
   expect((await main.query('SELECT provider_id FROM clients WHERE id=1'))[0][0].provider_id).toBe(99);
   expect((await clinical.query('SELECT client_id FROM clinical_documents'))[0][0].client_id).toBe(1);
  }finally{await t.release();a.release();b.release();}
 });
});
