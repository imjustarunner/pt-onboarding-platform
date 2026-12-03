import {readFileSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import mysql from 'mysql2/promise';
import {beforeAll,afterAll,beforeEach,describe,it,expect,vi} from 'vitest';
vi.mock('../../config/database.js',()=>({default:{},onTableWrite:vi.fn()}));
vi.mock('../auricwellAgendaImport.service.js',()=>({authorizeAgendaProvider:vi.fn()}));
import {createAutomaticOfficeReservations} from '../automaticOfficeReservation.service.js';
import {createAppointmentOfficeReservations} from '../appointmentOfficeReservation.service.js';
import {createSchedulingWorkDrafts} from '../schedulingWorkDraft.service.js';
import {createSchedulingDraftReadiness} from '../schedulingDraftReadiness.service.js';
const port=Number(process.env.SCHEDULING_LINKS_DRAFTS_MYSQL_PORT);
const schema=`links_drafts_test_${process.pid}`;
(port?describe:describe.skip)('native office coverage and encrypted scheduling drafts',()=>{
 let admin,db,office,drafts,authorize,previousKey;
 beforeAll(async()=>{
  if([3306,3307].includes(port))throw new Error('Disposable local MySQL only');
  const config={host:'127.0.0.1',port,user:'root',password:'',timezone:'+00:00',dateStrings:true};
  admin=await mysql.createConnection(config);await admin.query(`CREATE DATABASE ${schema}`);db=mysql.createPool({...config,database:schema,connectionLimit:5});
  // Reconciliation deliberately ignores visits older than one day. Pin the
  // disposable server sessions to the fixture date, including newly pooled connections.
  db.on('connection',connection=>connection.query('SET timestamp=1796223600'));
  for(const sql of [
   `CREATE TABLE appointments(id INT PRIMARY KEY,agency_id INT,provider_user_id INT,start_at DATETIME,end_at DATETIME,status VARCHAR(32),modality VARCHAR(20),office_event_id INT,room_id INT,office_location_id INT,service_location_id INT,clinical_session_id INT,source VARCHAR(100) DEFAULT 'staff_grid')`,
   'CREATE TABLE office_events(id INT PRIMARY KEY,room_id INT,office_location_id INT,booked_provider_id INT,assigned_provider_id INT,start_at DATETIME,end_at DATETIME,status VARCHAR(20),slot_state VARCHAR(40),client_id INT,clinical_session_id INT,note_context_id INT,billing_context_id INT,session_context_json JSON)',
   'CREATE TABLE office_rooms(id INT PRIMARY KEY,location_id INT,is_active BOOLEAN,room_number VARCHAR(20),label VARCHAR(100))',
   'CREATE TABLE office_locations(id INT PRIMARY KEY,physical_office_location_id INT,is_active BOOLEAN,name VARCHAR(100),timezone VARCHAR(80))',
   'CREATE TABLE office_location_agencies(office_location_id INT,agency_id INT)',
   'CREATE TABLE agency_service_locations(id INT PRIMARY KEY,agency_id INT,billing_office_location_id INT,is_active BOOLEAN,place_of_service VARCHAR(2))',
   'CREATE TABLE appointment_communications(appointment_id INT,agency_id INT,direction VARCHAR(15),channel VARCHAR(15),kind VARCHAR(40),body_preview TEXT,metadata_json JSON,created_by_user_id INT)',
   readFileSync(new URL('../../../../database/migrations/1903_scheduling_work_drafts.sql',import.meta.url),'utf8')
  ])await db.query(sql);
  previousKey=process.env.CLIENT_CHAT_ENCRYPTION_KEY_BASE64;process.env.CLIENT_CHAT_ENCRYPTION_KEY_BASE64=randomBytes(32).toString('base64');
 });
 afterAll(async()=>{if(db)await db.end();if(admin){await admin.query(`DROP DATABASE IF EXISTS ${schema}`);await admin.end();}if(previousKey===undefined)delete process.env.CLIENT_CHAT_ENCRYPTION_KEY_BASE64;else process.env.CLIENT_CHAT_ENCRYPTION_KEY_BASE64=previousKey;});
 beforeEach(async()=>{
  expect((await db.query('SELECT UTC_TIMESTAMP() AS fixtureNow'))[0][0].fixtureNow).toBe('2026-12-02 15:00:00');
  for(const table of ['scheduling_work_drafts','appointment_communications','appointments','office_events','office_rooms','office_locations','office_location_agencies','agency_service_locations'])await db.query(`DELETE FROM ${table}`);
  await db.query('INSERT INTO office_locations(id,physical_office_location_id,is_active) VALUES(8,NULL,1)');await db.query('INSERT INTO office_rooms(id,location_id,is_active) VALUES(10,8,1),(11,8,1)');await db.query('INSERT INTO office_location_agencies VALUES(8,2)');
  await db.query("INSERT INTO agency_service_locations VALUES(5,2,8,1,'11')");
  await db.query("INSERT INTO appointments(id,agency_id,provider_user_id,start_at,end_at,status,modality,office_event_id,room_id,office_location_id,service_location_id,clinical_session_id) VALUES(12,2,7,'2026-12-02 16:15:00','2026-12-02 17:00:00','scheduled','IN_PERSON',NULL,NULL,NULL,5,110)");
  await db.query("INSERT INTO office_events VALUES(40,10,8,7,7,'2026-12-02 16:00:00','2026-12-02 17:00:00','BOOKED','ASSIGNED_AVAILABLE',NULL,NULL,NULL,NULL,JSON_OBJECT('agencyId',2))");
  office=createAutomaticOfficeReservations({db,materialize:async()=>{}});authorize=vi.fn(async()=>{});drafts=createSchedulingWorkDrafts({db,authorize});
 });
 const scope={agencyId:2,providerId:7,tool:'agenda'},actor={id:99,role:'admin'};
 it('links a matching room without changing the appointment, clinical session, parent reservation or creating another note',async()=>{
  expect(await office.assign(12,99)).toMatchObject({linked:true,roomId:10,officeEventId:40});
  const [[row]]=await db.query('SELECT * FROM appointments WHERE id=12');expect(row).toMatchObject({id:12,room_id:10,office_location_id:8,clinical_session_id:110,office_event_id:null,start_at:'2026-12-02 16:15:00'});
  expect((await db.query('SELECT COUNT(*) n FROM appointments'))[0][0].n).toBe(1);
  expect((await db.query('SELECT client_id FROM office_events WHERE id=40'))[0][0].client_id).toBeNull();
  const [[audit]]=await db.query('SELECT * FROM appointment_communications');expect(audit.created_by_user_id).toBe(99);expect(audit.metadata_json.officeEventIds).toEqual([40]);
  expect(await office.assign(12,99)).toMatchObject({linked:false,reason:'already_linked'});
 });
 it('uses continuous same-room coverage across adjacent hourly reservations',async()=>{
  await db.query("UPDATE appointments SET end_at='2026-12-02 17:15:00' WHERE id=12");
  expect((await office.assign(12,99)).linked).toBe(false);
  await db.query("INSERT INTO office_events SELECT 41,room_id,office_location_id,booked_provider_id,assigned_provider_id,'2026-12-02 17:00:00','2026-12-02 18:00:00',status,slot_state,client_id,clinical_session_id,note_context_id,billing_context_id,session_context_json FROM office_events WHERE id=40");
  expect((await office.assign(12,99)).linked).toBe(true);
  expect((await db.query('SELECT metadata_json FROM appointment_communications'))[0][0].metadata_json.officeEventIds).toEqual([40,41]);
 });
 it('offers and manually links adjacent reservations through the same resolver used by automatic booking',async()=>{
  await db.query("UPDATE appointments SET end_at='2026-12-02 17:15:00' WHERE id=12");
  await db.query("INSERT INTO office_events SELECT 41,room_id,office_location_id,booked_provider_id,assigned_provider_id,'2026-12-02 17:00:00','2026-12-02 18:00:00',status,slot_state,client_id,clinical_session_id,note_context_id,billing_context_id,session_context_json FROM office_events WHERE id=40");
  const access=async()=>({id:12,agencyId:2,providerUserId:7,status:'scheduled'});
  const panel=createAppointmentOfficeReservations({db,officeLinks:office,access,appointments:{listParticipants:async()=>[{clientId:41}]}});
  expect((await panel.get(actor,12)).options).toMatchObject([{id:40,eventIds:[40,41],roomId:10}]);
  expect(await panel.link(actor,12,{officeEventId:40})).toMatchObject({linkedAppointmentIds:[12],roomId:10});
  const [[saved]]=await db.query('SELECT clinical_session_id,office_event_id,room_id FROM appointments WHERE id=12');
  expect(saved).toEqual({clinical_session_id:110,office_event_id:null,room_id:10});
 });
 it('does not bridge an unreserved gap or choose between two reserved rooms',async()=>{
  await db.query("UPDATE appointments SET end_at='2026-12-02 17:30:00' WHERE id=12");
  await db.query("INSERT INTO office_events SELECT 41,room_id,office_location_id,booked_provider_id,assigned_provider_id,'2026-12-02 17:15:00','2026-12-02 18:00:00',status,slot_state,client_id,clinical_session_id,note_context_id,billing_context_id,session_context_json FROM office_events WHERE id=40");
  expect((await office.assign(12,99)).linked).toBe(false);
  await db.query("UPDATE appointments SET end_at='2026-12-02 17:00:00' WHERE id=12");
  await db.query('INSERT INTO office_events SELECT 42,11,office_location_id,booked_provider_id,assigned_provider_id,start_at,end_at,status,slot_state,client_id,clinical_session_id,note_context_id,billing_context_id,session_context_json FROM office_events WHERE id=40');
  expect(await office.assign(12,99)).toMatchObject({linked:false,reason:'multiple_reserved_rooms'});
 });
 it.each([['other provider',"UPDATE office_events SET booked_provider_id=9"],['other agency',"UPDATE office_events SET session_context_json=JSON_OBJECT('agencyId',6)"],['released',"UPDATE office_events SET status='CANCELLED'"],['vacant',"UPDATE office_events SET session_context_json=JSON_OBJECT('roomOccupancy','vacant')"],['virtual',"UPDATE appointments SET modality='TELEHEALTH'"],['school',"UPDATE agency_service_locations SET place_of_service='03'"],['occupied',"INSERT INTO appointments(id,agency_id,provider_user_id,start_at,end_at,status,modality,office_event_id,room_id,office_location_id,service_location_id,clinical_session_id) SELECT 13,agency_id,9,start_at,end_at,status,modality,NULL,10,8,service_location_id,111 FROM appointments WHERE id=12"]])('does not link %s reservations/visits',async(_name,sql)=>{
  await db.query(sql);expect((await office.assign(12,99)).linked).toBe(false);expect((await db.query('SELECT room_id FROM appointments WHERE id=12'))[0][0].room_id).toBeNull();
 });
 it('returns a resumable cursor after ten office checks and does not scan those dates again',async()=>{
  for(let id=13;id<=24;id++)await db.query(`INSERT INTO appointments(id,agency_id,provider_user_id,start_at,end_at,status,modality,service_location_id,clinical_session_id)
    SELECT ?,agency_id,provider_user_id,start_at,end_at,status,modality,service_location_id,? FROM appointments WHERE id=12`,[id,100+id]);
  const first=await office.reconcile({actor,input:{agencyId:2,providerId:7,confirm:true},authorize});
  expect(first).toMatchObject({checked:10,hasMore:true,afterId:21});
  const next=await office.reconcile({actor,input:{agencyId:2,providerId:7,confirm:true,afterId:first.afterId},authorize});
  expect(next).toMatchObject({checked:3,hasMore:false,afterId:24});
  expect(next.results.every(row=>row.id>first.afterId)).toBe(true);
 });
 it('requires actual scoped authorization before reconciling a provider',async()=>{
  const denied=vi.fn(async()=>{throw Object.assign(new Error('Denied'),{status:403});});
  await expect(office.reconcile({actor,input:{agencyId:6,providerId:7,confirm:true},authorize:denied})).rejects.toMatchObject({status:403});
  expect((await db.query('SELECT room_id FROM appointments WHERE id=12'))[0][0].room_id).toBeNull();
 });
 it('round-trips encrypted drafts across reloads and isolates actor/practice/provider/tool',async()=>{
  const draft={text:'SYNTHETIC CLIENT Z — Wednesday 9:15',rows:[{clientId:41,date:'2026-12-02'}],weekStart:'2026-11-30'};
  expect(await drafts.put(actor,{...scope,revision:0,draft})).toMatchObject({revision:1});
  expect((await drafts.get(actor,scope)).draft).toEqual(draft);
  const [[stored]]=await db.query('SELECT payload_json FROM scheduling_work_drafts');expect(JSON.stringify(stored)).not.toContain('SYNTHETIC CLIENT');
  for(const changed of [{providerId:8},{agencyId:6},{tool:'planner'}])expect((await drafts.get(actor,{...scope,...changed})).draft).toBeNull();
  expect((await drafts.get({id:100,role:'admin'},scope)).draft).toBeNull();
 });
 it('keeps the revision winner and never overwrites a draft from another window',async()=>{
  const results=await Promise.allSettled([drafts.put(actor,{...scope,revision:0,draft:{text:'first'}}),drafts.put(actor,{...scope,revision:0,draft:{text:'second'}})]);
  expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(1);expect(results.find(r=>r.status==='rejected').reason.status).toBe(409);
  expect((await drafts.get(actor,scope)).revision).toBe(1);
 });
 it('removes nested preview capabilities and confirmations from persisted review data',async()=>{
  await drafts.put(actor,{...scope,revision:0,draft:{text:'Synthetic',rows:[{clientId:41,confirm:true}],result:{createdCount:1,previewToken:'not-stored',continuationToken:'not-stored',nested:{confirmed:true,acknowledgeSameDayServices:true,keep:'retained'}}}});
  expect((await drafts.get(actor,scope)).draft).toEqual({text:'Synthetic',rows:[{clientId:41}],result:{createdCount:1,nested:{keep:'retained'}}});
 });
 it('reports only non-secret readiness for the real draft schema and configured encryption',async()=>{
  expect(await createSchedulingDraftReadiness({db})()).toEqual({migration:'1903_scheduling_work_drafts',tableReady:true,encryptionReady:true,ready:true});
 });
 it('fails readiness closed when existing encryption is unavailable',async()=>{
  expect(await createSchedulingDraftReadiness({db,configured:()=>false})()).toMatchObject({tableReady:true,encryptionReady:false,ready:false});
 });
 it('fails readiness closed for an incompatible payload column',async()=>{
  try{await db.query('ALTER TABLE scheduling_work_drafts MODIFY payload_json TEXT NULL');expect((await createSchedulingDraftReadiness({db})()).ready).toBe(false);}
  finally{await db.query('ALTER TABLE scheduling_work_drafts MODIFY payload_json JSON NULL');}
 });
 it('fails readiness closed for a missing table without exposing database errors',async()=>{
  try{await db.query('DROP TABLE scheduling_work_drafts');expect(await createSchedulingDraftReadiness({db})()).toEqual({migration:'1903_scheduling_work_drafts',tableReady:false,encryptionReady:true,ready:false});}
  finally{await db.query(readFileSync(new URL('../../../../database/migrations/1903_scheduling_work_drafts.sql',import.meta.url),'utf8'));}
 });
 it('rejects transplanted ciphertext, unsafe approvals, unavailable encryption and unauthorized access',async()=>{
  await drafts.put(actor,{...scope,revision:0,draft:{text:'synthetic'}});
  await db.query("INSERT INTO scheduling_work_drafts(actor_user_id,agency_id,provider_user_id,tool,revision,payload_json) SELECT 100,agency_id,provider_user_id,tool,revision,payload_json FROM scheduling_work_drafts WHERE actor_user_id=99");
  await expect(drafts.get({id:100},scope)).rejects.toMatchObject({status:409});
  await expect(drafts.put(actor,{...scope,revision:1,draft:{previewToken:'do-not-persist'}})).rejects.toMatchObject({status:400});
  await expect(createSchedulingWorkDrafts({db,authorize,configured:()=>false}).get(actor,scope)).rejects.toMatchObject({status:503});
  authorize.mockRejectedValue(Object.assign(new Error('Denied'),{status:403}));await expect(drafts.get(actor,scope)).rejects.toMatchObject({status:403});
 });
 it('repairs only authorized saved office sessions, safely resumes and rejects a changed target scope',async()=>{
  expect(await office.assign(12,99,{agencyId:6,providerId:7})).toMatchObject({linked:false,reason:'appointment_scope_changed'});
  await db.query("UPDATE appointments SET start_at=UTC_TIMESTAMP()+INTERVAL 1 DAY,end_at=UTC_TIMESTAMP()+INTERVAL 1 DAY+INTERVAL 45 MINUTE WHERE id=12");
  await db.query('UPDATE office_events e JOIN appointments a ON a.id=12 SET e.start_at=a.start_at,e.end_at=a.end_at');
  const auth=vi.fn(async()=>{}),input={agencyId:2,providerId:7,confirm:true};
  expect(await office.reconcile({actor,input,authorize:auth})).toMatchObject({checked:1,linked:1,hasMore:false});
  expect(auth).toHaveBeenCalledWith({actor,agencyId:2,providerId:7});
  expect(await office.reconcile({actor,input,authorize:auth})).toMatchObject({checked:0,linked:0});
 });

 it('fills an unspecified office from the sole covering provider reservation without changing billing service location',async()=>{
  await db.query('UPDATE agency_service_locations SET billing_office_location_id=NULL WHERE id=5');
  expect((await office.assign(12,99)).linked).toBe(true);
  expect((await db.query('SELECT office_location_id,service_location_id FROM appointments WHERE id=12'))[0][0]).toEqual({office_location_id:8,service_location_id:5});
 });

 it('leaves reservation selection for replacement offers with their existing approval workflow',async()=>{
  await db.query("UPDATE appointments SET source='replacement_offer:synthetic' WHERE id=12");
  expect(await office.assign(12,99)).toMatchObject({linked:false,reason:'booking_workflow_managed'});
 });

 it('rechecks coverage after generating only existing standing reservations for a future visit',async()=>{
  await db.query('DELETE FROM office_events');
  const materialize=vi.fn(async(a,actorId)=>{
   expect(a.provider_user_id).toBe(7);expect(a.agency_id).toBe(2);expect(actorId).toBe(99);
   await db.query("INSERT INTO office_events VALUES(40,10,8,7,7,'2026-12-02 16:00:00','2026-12-02 17:00:00','BOOKED','ASSIGNED_AVAILABLE',NULL,NULL,NULL,NULL,JSON_OBJECT('agencyId',2))");
  });
  const service=createAutomaticOfficeReservations({db,materialize});
  expect((await service.assign(12,99)).linked).toBe(true);expect(materialize).toHaveBeenCalledOnce();
 });

});
