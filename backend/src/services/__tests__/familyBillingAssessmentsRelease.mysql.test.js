import {beforeEach,afterEach,describe,it,expect,vi} from 'vitest';
import {isolatedWorkflowMysql,recoveryMysqlEnabled} from './fixtures/isolatedWorkflowMysql.js';
const state=vi.hoisted(()=>({db:null}));
vi.mock('../../config/database.js',()=>({default:{execute:(...args)=>state.db.execute(...args),getConnection:()=>state.db.getConnection()},onTableWrite:()=>()=>{}}));
vi.mock('../../config/clinicalDatabase.js',()=>({default:{execute:async()=>[[]]}}));
import {requireBillingLink,requireBillingPartyLink,requireInsuranceLink} from '../familyBillingPolicy.service.js';
import {portalResponsibleParty,guardianResponsibleParty} from '../clientBillingAccount.service.js';
import {encryptFamilyBilling} from '../familyBillingEncryption.service.js';

describe.skipIf(!recoveryMysqlEnabled)('personal billing authorization on disposable MySQL 8',()=>{
 let fixture,priorKey;
 beforeEach(async()=>{
  priorKey=process.env.FAMILY_BILLING_ENCRYPTION_KEY_BASE64;process.env.FAMILY_BILLING_ENCRYPTION_KEY_BASE64=Buffer.alloc(32,17).toString('base64');
  fixture=await isolatedWorkflowMysql('personal_billing_release');state.db=fixture.db;
  for(const sql of [
   'CREATE TABLE clients(id INT PRIMARY KEY,agency_id INT,date_of_birth DATE,address_street TEXT,address_city TEXT,address_state TEXT,address_zip TEXT)',
   'CREATE TABLE users(id INT PRIMARY KEY,first_name TEXT,last_name TEXT,email TEXT,role VARCHAR(40),phone_number TEXT,personal_phone TEXT,work_phone TEXT,home_street_address TEXT,home_city TEXT,home_state TEXT,home_postal_code TEXT)',
   'CREATE TABLE client_guardians(client_id INT,guardian_user_id INT,relationship_type VARCHAR(30),relationship_title TEXT,access_enabled BOOL,permissions_json JSON,created_at DATETIME)',
   'CREATE TABLE client_agency_assignments(client_id INT,agency_id INT,is_active BOOL)',
   'CREATE TABLE client_portal_independence(client_id INT,status VARCHAR(30))',
   'CREATE TABLE client_support_grants(client_id INT,agency_id INT,helper_user_id INT,revoked_at DATETIME,scopes_json JSON)',
   'CREATE TABLE dependent_portal_access(user_id INT PRIMARY KEY,client_id INT,revoked_at DATETIME)',
   'CREATE TABLE client_billing_responsibility_profiles(agency_id INT,client_id INT,party_kind VARCHAR(30),responsible_user_id INT,contact_encrypted LONGTEXT,revision INT,updated_by_user_id INT,PRIMARY KEY(agency_id,client_id))',
   'CREATE TABLE client_billing_payers(agency_id INT,client_id INT,guardian_user_id INT,status VARCHAR(30))',
   'CREATE TABLE client_billing_account_events(id INT AUTO_INCREMENT PRIMARY KEY,agency_id INT,client_id INT,actor_user_id INT,action VARCHAR(80),evidence_encrypted LONGTEXT)'
  ])await state.db.query(sql);
  await state.db.query("INSERT INTO clients(id,agency_id,date_of_birth) VALUES(8,2,'2013-01-01'),(9,3,'2013-01-01')");
  await state.db.query("INSERT INTO users(id,first_name,last_name,email,role) VALUES(22,'Synthetic','Client','child@example.invalid','client'),(23,'Synthetic','Guardian','guardian@example.invalid','client_guardian'),(24,'Other','Guardian','other@example.invalid','client_guardian')");
  await state.db.query("INSERT INTO client_guardians(client_id,guardian_user_id,relationship_type,access_enabled,permissions_json) VALUES(8,22,'self',1,JSON_OBJECT()),(8,23,'guardian',1,JSON_OBJECT()),(8,24,'guardian',1,JSON_OBJECT())");
  await state.db.query('INSERT INTO dependent_portal_access(user_id,client_id) VALUES(22,8)');
 });
 afterEach(async()=>{if(fixture)await fixture.close();if(priorKey===undefined)delete process.env.FAMILY_BILLING_ENCRYPTION_KEY_BASE64;else process.env.FAMILY_BILLING_ENCRYPTION_KEY_BASE64=priorKey;});
 const view=()=>portalResponsibleParty({userId:22,agencyId:2,clientId:8});
 const select=(userId=22,selected=22)=>guardianResponsibleParty({userId,agencyId:2,clientId:8,party:{kind:'account',userId:selected},revision:0});
 async function profile(userId=23){await state.db.execute('INSERT INTO client_billing_responsibility_profiles VALUES(2,8,\'account\',?,?,1,23)',[userId,encryptFamilyBilling({fullName:'Synthetic Guardian',email:'private@example.invalid',phone:'3035550101'},'billing-responsibility:2:8')]);}
 it('allows an unassigned personal minor to choose a party without granting balance/card access first',async()=>{
  const result=await view();expect(result).toMatchObject({needsResponsibleParty:true,canEditParty:true,canManageBilling:false});
  const guardian=result.accounts.find(a=>a.id===23);expect(guardian).toMatchObject({name:'Synthetic Guardian'});expect(guardian).not.toHaveProperty('email');expect(guardian).not.toHaveProperty('phone');
  await expect(requireBillingLink(22,8,2)).rejects.toMatchObject({status:403});
 });
 it('persists a self selection and explicit audit event before allowing the responsible personal login',async()=>{
  expect(await select()).toEqual({saved:true,revision:1});expect(await requireBillingLink(22,8,2)).toMatchObject({responsible_user_id:22});
  const[[event]]=await state.db.execute('SELECT actor_user_id,action FROM client_billing_account_events');expect(event).toEqual({actor_user_id:22,action:'responsible_party_selected'});
  await expect(requireInsuranceLink(22,8,2)).rejects.toMatchObject({status:403});
 });
 it('lets the personal client select an eligible linked guardian and then redacts that guardian contact',async()=>{
  await select(22,23);const result=await view();expect(result).toMatchObject({responsibleParty:{contact:{fullName:'Synthetic Guardian'}},canEditParty:false,canManageBilling:false});
  expect(Object.keys(result.responsibleParty).sort()).toEqual(['contact','revision']);expect(Object.keys(result.responsibleParty.contact)).toEqual(['fullName']);expect(result.accounts).toHaveLength(1);
  await expect(requireBillingLink(22,8,2)).rejects.toMatchObject({status:403});await expect(requireBillingLink(23,8,2)).resolves.toMatchObject({guardian_user_id:23});
 });
 it('blocks replacing an existing responsible party and preserves its audit history on retry',async()=>{
  await select();await expect(select(22,23)).rejects.toMatchObject({status:409});const[[row]]=await state.db.execute('SELECT COUNT(*) AS n FROM client_billing_account_events');expect(row.n).toBe(1);
 });
 it('preserves an existing active payer even when no responsibility profile was saved',async()=>{
  await state.db.query("INSERT INTO client_billing_payers VALUES(2,8,23,'active')");expect(await view()).toMatchObject({needsResponsibleParty:false,canEditParty:false,canManageBilling:false});
  await expect(select()).rejects.toMatchObject({status:409});const[[row]]=await state.db.execute('SELECT COUNT(*) AS n FROM client_billing_account_events');expect(row.n).toBe(0);
 });
 it('does not allow a guardian to select another guardian account',async()=>{await expect(select(23,24)).rejects.toMatchObject({status:403});});
 it('does not treat a contact-only responsible profile as permission for a personal card',async()=>{await state.db.execute("INSERT INTO client_billing_responsibility_profiles VALUES(2,8,'other',NULL,?,1,23)",[encryptFamilyBilling({fullName:'Synthetic Contact'},'billing-responsibility:2:8')]);await expect(requireBillingLink(22,8,2)).rejects.toMatchObject({status:403});});
 it.each([
  ['revoked personal account',"UPDATE dependent_portal_access SET revoked_at=UTC_TIMESTAMP()"],
  ['disabled guardian link','UPDATE client_guardians SET access_enabled=0 WHERE guardian_user_id=22'],
  ['no-view restriction',"UPDATE client_guardians SET permissions_json=JSON_OBJECT('noView',true) WHERE guardian_user_id=22"],
  ['other-guardian restriction',"UPDATE client_guardians SET permissions_json=JSON_OBJECT('noViewOtherGuardian',true) WHERE guardian_user_id=22"],
  ['personal account bound elsewhere','UPDATE dependent_portal_access SET client_id=9']
 ])('denies party and payment access for %s',async(label,sql)=>{await profile(22);await state.db.query(sql);await expect(requireBillingPartyLink(22,8,2)).rejects.toMatchObject({status:403});await expect(requireBillingLink(22,8,2)).rejects.toMatchObject({status:403});});
 it('denies another agency and another client',async()=>{await expect(requireBillingPartyLink(22,8,3)).rejects.toMatchObject({status:403});await expect(requireBillingPartyLink(22,9,3)).rejects.toMatchObject({status:403});});
});
