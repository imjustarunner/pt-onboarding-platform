import {beforeAll,beforeEach,afterAll,expect,it,vi} from 'vitest';
import {readFile} from 'node:fs/promises';
import {isolatedWorkflowMysql} from './fixtures/isolatedWorkflowMysql.js';
const state=vi.hoisted(()=>({db:null,preview:vi.fn(),caregivers:vi.fn(),enabled:true,line:true}));
vi.mock('../../config/database.js',()=>({default:{execute:vi.fn((...args)=>state.db.execute(...args))},onTableWrite:vi.fn()}));
vi.mock('../../models/User.model.js',()=>({default:{findById:async id=>(await state.db.execute('SELECT * FROM users WHERE id=?',[id]))[0][0],getAgencies:async id=>(await state.db.execute('SELECT agency_id AS id FROM user_agencies WHERE user_id=? AND is_active=1',[id]))[0]}}));
vi.mock('../../models/Client.model.js',()=>({default:{findById:async id=>(await state.db.execute('SELECT * FROM clients WHERE id=?',[id]))[0][0]}}));
vi.mock('../../models/ClientGuardian.model.js',()=>({default:{listForClient:async id=>(await state.db.execute('SELECT cg.*,g.first_name,g.last_name,g.phone,g.is_active,g.is_archived,g.status FROM client_guardians cg JOIN users g ON g.id=cg.guardian_user_id WHERE cg.client_id=?',[id]))[0]}}));
vi.mock('../../models/UserCallSettings.model.js',()=>({default:{getByUserId:async()=>({sms_outbound_enabled:state.enabled})}}));
vi.mock('../clinicalSmsLine.service.js',()=>({availableClinicalSmsLine:async()=>state.line?{agencyId:10,numberId:60}:null}));
vi.mock('../communicationRouting.service.js',()=>({resolveClientCaregivers:(...args)=>state.caregivers(...args)}));
vi.mock('../clinicalSmsSend.service.js',()=>({sendClinicalSms:(...args)=>state.preview(...args)}));
import pool from '../../config/database.js';
import {browseConfirmedSmsRecipients as browse, findConfirmedSmsRecipients as find} from '../clinicalSmsDirectory.service.js';
let fixture;
const options={userId:900,agencyId:10,numberId:60};
beforeAll(async()=>{
 fixture=await isolatedWorkflowMysql('sms_recipient_directory');state.db=fixture.db;
 expect((await state.db.query('SELECT VERSION() AS v'))[0][0].v).toMatch(/^8\.0\./);
 await state.db.query('CREATE TABLE agencies(id INT PRIMARY KEY)');
 await state.db.query("CREATE TABLE users(id INT PRIMARY KEY,first_name VARCHAR(80),last_name VARCHAR(80),role VARCHAR(40),is_active TINYINT DEFAULT 1,is_archived TINYINT DEFAULT 0,status VARCHAR(40),phone VARCHAR(30)) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci");
 await state.db.query('CREATE TABLE user_agencies(user_id INT,agency_id INT,is_active TINYINT,PRIMARY KEY(user_id,agency_id))');
 // Use the actual client foundation instead of inventing the missing archive flag.
 await state.db.query(await readFile(new URL('../../../../database/migrations/100_create_clients_table.sql',import.meta.url),'utf8'));
 await state.db.query('ALTER TABLE clients ADD full_name VARCHAR(255),ADD contact_phone VARCHAR(30),ADD compliance_archived_at TIMESTAMP NULL');
 await state.db.query('CREATE TABLE client_guardians(client_id INT,guardian_user_id INT,access_enabled TINYINT,relationship_type VARCHAR(20),relationship_title VARCHAR(40),permissions_json JSON)');
 await state.db.query('CREATE TABLE client_provider_assignments (id INT AUTO_INCREMENT PRIMARY KEY, client_id INT NOT NULL, provider_user_id INT NOT NULL, is_active BOOLEAN NOT NULL, KEY(client_id, is_active, provider_user_id))');
 await state.db.query('INSERT INTO agencies VALUES(10),(20)');
 await state.db.query("INSERT INTO users(id,first_name,last_name,role,status,phone) VALUES(900,'Synthetic','Provider','provider','ACTIVE_EMPLOYEE',NULL),(901,'Rowan','Parent','client_guardian','ACTIVE','+13035550102'),(902,'Unverified','Parent','client_guardian','ACTIVE','+13035550109')");
 await state.db.query('INSERT INTO user_agencies VALUES(900,10,1)');
 for(const [id,name,initials,status,agency,archived,phone]of[
  [1,'Alpine Child','A1','ACTIVE',10,null,'+13035550101'],[2,'Beacon Child','B2','ACTIVE',10,null,null],
  [3,'Alpine Archived','A3','ARCHIVED',10,null,'+13035550103'],[4,'Alpine Compliance','A4','ACTIVE',10,'2026-12-01 00:00:00','+13035550104'],
  [5,'Alpine Foreign','A5','ACTIVE',20,null,'+13035550105'],[6,'Alpine Restricted','A6','ACTIVE',10,null,'+13035550106'],
  [7,'Alpine Optout','A7','ACTIVE',10,null,'+13035550107'],[8,'Failure Service','F8','ACTIVE',10,null,'+13035550108'],[9,'Unverified Child','U9','ACTIVE',10,null,null]
 ])await state.db.execute("INSERT INTO clients(id,organization_id,agency_id,initials,status,submission_date,source,full_name,contact_phone,compliance_archived_at) VALUES(?,?,?,?,?,'2026-12-01','ADMIN_CREATED',?,?,?)",[id,agency,agency,initials,status,name,phone,archived]);
 await state.db.query("INSERT INTO client_guardians VALUES(2,901,1,'guardian','Parent',JSON_OBJECT()),(9,902,0,'guardian','Parent',JSON_OBJECT())");
 await state.db.query('UPDATE clients SET provider_id=900');
});
afterAll(async()=>{await fixture?.close();});
beforeEach(async()=>{
 vi.clearAllMocks();state.enabled=true;state.line=true;
 await state.db.query('UPDATE user_agencies SET is_active=1');
 state.caregivers.mockImplementation(async id=>({caregiverIds:Number(id)===6?[]:[900]}));
 state.preview.mockImplementation(async input=>{
  expect(input.preview).toBe(true);expect(input.numberId).toBe(60);
  if(input.clientId===7)throw Object.assign(new Error('Synthetic consent refusal'),{status:409});
  return {to:input.guardianUserId===901?'+13035550102':`+1303555010${input.clientId}`};
 });
});
it('reproduces the original unknown client archive column on MySQL8',async()=>{
 await expect(state.db.execute('SELECT c.id FROM clients c WHERE COALESCE(c.is_archived,0)=0')).rejects.toMatchObject({code:'ER_BAD_FIELD_ERROR'});
});
it('searches names and initials against the actual archive schema while retaining tenant, care and consent gates',async()=>{
 const result=await find({...options,query:'Alpine'});
 expect(result).toEqual([{clientId:1,guardianUserId:null,clientName:'Alpine Child',name:'Alpine Child',relationship:'Client',phoneEnding:'0101'}]);
 expect(state.preview.mock.calls.map(([arg])=>arg.clientId)).toEqual([1,7]);
 expect((await find({...options,query:'B2'}))[0]).toMatchObject({clientId:2,guardianUserId:901,relationship:'Parent',phoneEnding:'0102'});
});
it('finds a verified guardian by name across mixed legacy table collations without leaking contact details',async()=>{
 const result=await find({...options,query:'Rowan'});expect(result).toHaveLength(1);
 expect(result[0]).toMatchObject({clientId:2,guardianUserId:901,name:'Rowan Parent'});
 expect(JSON.stringify(result)).not.toContain('+1303');
});
it('keeps unverified guardians unavailable',async()=>{
 expect(await find({...options,query:'Unverified'})).toEqual([]);expect(state.preview).not.toHaveBeenCalled();
});
it('rechecks agency membership and line availability on each read',async()=>{
 expect(await find({...options,query:'Alpine'})).toHaveLength(1);
 await state.db.query('UPDATE user_agencies SET is_active=0');state.preview.mockClear();
 expect(await find({...options,query:'Alpine'})).toEqual([]);expect(state.preview).not.toHaveBeenCalled();
 await state.db.query('UPDATE user_agencies SET is_active=1');
 expect(await find({...options,numberId:61,query:'Alpine'})).toEqual([]);
 state.line=false;expect(await find({...options,query:'Alpine'})).toEqual([]);
});
it('does not query candidates when outbound SMS is disabled or the search is too short',async()=>{
 state.enabled=false;pool.execute.mockClear();expect(await find({...options,query:'Alpine'})).toEqual([]);expect(pool.execute).not.toHaveBeenCalled();
 state.enabled=true;expect(await find({...options,query:'a'})).toEqual([]);expect(pool.execute).not.toHaveBeenCalled();
});
it('binds search punctuation and never treats wildcard input as SQL',async()=>{
 expect(await find({...options,query:"x'; DROP TABLE clients; --"})).toEqual([]);
 expect((await state.db.query('SELECT COUNT(*) AS n FROM clients'))[0][0].n).toBe(9);
});
it('propagates unexpected eligibility failures and allows a fresh search instead of inventing an empty result',async()=>{
 const failure=Object.assign(new Error('Synthetic unavailable'),{status:503});state.preview.mockRejectedValueOnce(failure);
 await expect(find({...options,query:'Failure'})).rejects.toBe(failure);
 expect(await find({...options,query:'Failure'})).toHaveLength(1);
});

it('pages a provider’s own caseload before limiting results and preserves the agency-wide staff view', async () => {
 const ids = Array.from({length:28}, (_, i) => 100+i);
 try {
  await state.db.query(
   'INSERT INTO clients(id,organization_id,agency_id,initials,status,submission_date,source,full_name,contact_phone,provider_id) VALUES ?',
   [ids.map(id=>[id,10,10,'QA','ACTIVE','2026-12-01','ADMIN_CREATED','Synthetic roster '+id,'+13035550190',900])]
  );
  await state.db.query('INSERT INTO client_provider_assignments(client_id,provider_user_id,is_active) VALUES ?',
   [ids.filter(id=>id!==127).map(id=>[id,901,1])]);
  // 126 has a secondary active assignment; 127 uses the legacy referral column.
  await state.db.query('INSERT INTO client_provider_assignments(client_id,provider_user_id,is_active) VALUES(126,900,1),(127,901,0)');
  state.caregivers.mockImplementation(async id=>({caregiverIds:id>=126?[900]:[901]}));
  const search={...options,query:'Synthetic roster'};
  expect((await browse(search)).recipients.map(r=>r.clientId)).toEqual([126,127]);
  expect((await find(search)).map(r=>r.clientId)).toEqual([126,127]);
  await state.db.query("UPDATE users SET role='support' WHERE id=900");
  const first=await browse(search);
  expect(first.recipients).toHaveLength(25);
  expect((await browse({...search,cursor:first.nextCursor})).recipients.map(r=>r.clientId)).toEqual([125,126,127]);
 } finally {
  await state.db.query("UPDATE users SET role='provider' WHERE id=900");
  await state.db.query('DELETE FROM client_provider_assignments WHERE client_id BETWEEN 100 AND 127');
  await state.db.query('DELETE FROM clients WHERE id BETWEEN 100 AND 127');
 }
});
