// Synthetic pricing and no-charge checks against a disposable local MySQL socket.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import mysql from 'mysql2/promise';
process.env.SKIP_DB_CONNECT='1';
const socketPath=process.env.BILLING_TEST_MYSQL_SOCKET;
assert(socketPath && /^\/(private\/)?tmp\//.test(socketPath),'Provide a disposable local fixture socket');
const admin=await mysql.createConnection({socketPath,user:'root'});
const schema='self_pay_test_'+randomUUID().replaceAll('-','');
await admin.query('CREATE DATABASE '+schema);
const db=await mysql.createConnection({socketPath,user:'root',database:schema,multipleStatements:true});
try {
  const {effectiveClientRates,snapshotServiceTerms}=await import('../src/services/familyLedger/serviceRates.js');
  const {assertTermVisit,assertNoInsuranceClaim}=await import('../src/services/familyLedger/serviceCharges.js');
  const {clientSelfPayFunding,assertChargeableFunding}=await import('../src/services/clientSelfPayFunding.service.js');
  await db.query(`CREATE TABLE clients (id INT,agency_id INT,billing_insurance_payload JSON,paper_packet_demo_candidate_enc TEXT,source VARCHAR(30),onboarding_docs_json JSON);
    CREATE TABLE agency_medical_service_codes (agency_id INT,service_code VARCHAR(30),is_active INT);
    CREATE TABLE medical_fee_schedule_rates (id INT,owner_key VARCHAR(50),mode VARCHAR(20),record_type VARCHAR(20),scope_key VARCHAR(50),service_code VARCHAR(30),rate_cents INT,rate_unit VARCHAR(12));
    CREATE TABLE tenant_services (id INT,agency_id INT,is_active INT,service_code VARCHAR(30),price_cents INT,default_duration_minutes INT);
    CREATE TABLE self_pay_service_rates (agency_id INT,tenant_service_id INT,provider_user_id INT,rate_cents INT,rate_unit VARCHAR(12));
    CREATE TABLE client_patient_service_rates (agency_id INT,client_id INT,service_code VARCHAR(30),amount_cents INT,price_basis VARCHAR(12),revision INT);
    CREATE TABLE agency_patient_service_rates (agency_id INT,service_code VARCHAR(30),amount_cents INT,price_basis VARCHAR(12),revision INT);
    CREATE TABLE client_billing_account_events (id INT,agency_id INT,client_id INT,action VARCHAR(80),created_at DATETIME);
    INSERT INTO clients(id,agency_id) VALUES(8,2);
    INSERT INTO agency_medical_service_codes VALUES(2,'90834',1),(2,'H0032',1),(2,'90837',1);
    INSERT INTO medical_fee_schedule_rates VALUES
      (5,'agency:2','self_pay','rate','practice','90834',8500,'session'),
      (6,'agency:2','self_pay','rate','practice','H0032',12000,'hour'),
      (7,'agency:9','self_pay','rate','practice','90834',99900,'session');`);
  const rates=await effectiveClientRates(2,8,db);
  assert.equal(rates.find(r=>r.serviceCode==='90837'),undefined);
  const input=(code,r)=>({agencyId:2,clientIds:[8],serviceTerms:[{clientId:8,serviceCode:code,paymentBasis:'self_pay',rateVersion:r.rateVersion,units:1,minutes:43,effectiveFrom:'2020-01-01',effectiveThrough:'2030-12-31',evidence:'Synthetic agreed terms'}]});
  const agreed=input('90834',rates.find(r=>r.serviceCode==='90834'));
  const [visit]=await snapshotServiceTerms(agreed,db);
  assert.equal(visit.totalCents,8500);
  const [hour]=await snapshotServiceTerms(input('H0032',rates.find(r=>r.serviceCode==='H0032')),db);
  assert.equal(hour.totalCents,8600);
  const completed={agency_id:2,client_id:8,service_code:'H0032',scheduled_start_at:'2020-01-03 18:00:00',encounter_status:'completed',duration_minutes:43};
  assert.equal(assertTermVisit(hour,completed),'2020-01-03');
  assert.throws(()=>assertTermVisit(hour,{...completed,duration_minutes:60}),/duration/);
  await db.query("INSERT INTO client_patient_service_rates VALUES(2,8,'90834',4500,'visit',1)");
  await assert.rejects(snapshotServiceTerms(agreed,db),/price changed/);
  const override=(await effectiveClientRates(2,8,db)).find(r=>r.serviceCode==='90834');
  assert.equal((await snapshotServiceTerms(input('90834',override),db))[0].totalCents,4500);
  await db.query("INSERT INTO client_billing_account_events VALUES(1,2,8,'self_pay_pro_bono','2020-01-02'),(2,9,8,'self_pay_standard','2020-01-03')");
  await assert.rejects(snapshotServiceTerms(input('90834',override),db),/no client charge/);
  await assert.rejects(assertChargeableFunding(completed,db),/no client charge/);
  assert.equal((await clientSelfPayFunding(2,8,'2020-01-01',db)).proBono,false);
  await db.query("INSERT INTO client_billing_account_events VALUES(3,2,8,'self_pay_standard','2020-01-04')");
  await assert.rejects(assertChargeableFunding(completed,db),/no client charge/);
  await assertChargeableFunding({...completed,scheduled_start_at:'2020-01-05 18:00:00'},db);
  await db.query(`CREATE TABLE clinical_sessions(id INT,agency_id INT,client_id INT);
    CREATE TABLE clinical_claims(id INT,agency_id INT,client_id INT,clinical_session_id INT,is_deleted INT,claim_lifecycle VARCHAR(25));
    CREATE TABLE clinical_claim_sessions(agency_id INT,clinical_session_id INT,clinical_claim_id INT);
    INSERT INTO clinical_sessions VALUES(10,2,8),(11,2,8),(12,2,8);
    INSERT INTO clinical_claims VALUES(101,2,8,10,0,'pending'),(103,2,8,12,0,'void'),(104,9,8,12,0,'pending');
    INSERT INTO clinical_claim_sessions VALUES(2,11,101),(9,12,104)`);
  await assert.rejects(assertNoInsuranceClaim(2,10,db),/has an insurance claim/);
  await assert.rejects(assertNoInsuranceClaim(2,11,db),/has an insurance claim/);
  await assertNoInsuranceClaim(2,12,db);
  await db.query('DROP TABLE clinical_claim_sessions');
  await assert.rejects(assertNoInsuranceClaim(2,12,db),e=>e.status===503);
  console.log('PASS practice fee, tenant isolation, hourly 43-minute terms, stale override, and effective pro bono at service time');
} finally {
  await db.end();
  await admin.query('DROP DATABASE '+schema);
  await admin.end();
}
process.exit(0);
