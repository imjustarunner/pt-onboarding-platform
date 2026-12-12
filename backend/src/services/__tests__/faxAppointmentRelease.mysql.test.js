import {beforeAll,afterAll,it,expect,vi} from 'vitest';
import mysql from 'mysql2/promise';
const state=vi.hoisted(()=>({db:null}));
vi.mock('../../config/clinicalDatabase.js',()=>({default:{execute:(...args)=>state.db.execute(...args)}}));
vi.mock('../appointmentPresentation.service.js',()=>({resolveAppointmentPresentation:async()=>({attendanceStatus:'completed'})}));
import {ticketActivitySql,ticketQueueOrderSql} from '../../utils/supportTicketQueueSort.js';
import {applyAppointmentCalendarLocks} from '../appointmentCalendarLocks.service.js';
import {assertAppointmentCanMove} from '../appointmentScheduleSync.service.js';
import {appointmentBookingHistory} from '../appointmentBookingHistory.service.js';
const enabled=process.env.FAX_APPOINTMENT_RELEASE_MYSQL_TEST==='1';
const schema=`fax_appointment_release_${process.pid}_${Date.now()}`;
let admin;
beforeAll(async()=>{
 if(!enabled)return;
 expect(process.env.CI).toBe('true');expect(process.env.DB_HOST).toBe('127.0.0.1');expect(process.env.DB_PORT).toBe('33316');
 const options={host:'127.0.0.1',port:33316,user:'root',password:'',dateStrings:true,timezone:'Z'};
 admin=await mysql.createConnection(options);await admin.query(`CREATE DATABASE ${schema}`);
 state.db=await mysql.createConnection({...options,database:schema});
 for(const sql of [
  'CREATE TABLE agencies(id INT PRIMARY KEY,name VARCHAR(80))',
  'CREATE TABLE support_tickets(id INT PRIMARY KEY,agency_id INT,school_organization_id INT,claimed_by_user_id INT,status VARCHAR(20),priority VARCHAR(20),created_at DATETIME,updated_at DATETIME)',
  'CREATE TABLE support_ticket_messages(id INT PRIMARY KEY,ticket_id INT,created_at DATETIME)',
  'CREATE TABLE clinical_sessions(id INT PRIMARY KEY,agency_id INT,appointment_id INT)',
  'CREATE TABLE clinical_notes(id INT PRIMARY KEY,clinical_session_id INT,note_type VARCHAR(64) NULL,is_deleted INT DEFAULT 0,provider_signed_at DATETIME)',
  'CREATE TABLE users(id INT PRIMARY KEY,first_name VARCHAR(50),last_name VARCHAR(50))',
  'CREATE TABLE user_activity_log(id INT PRIMARY KEY,agency_id INT,user_id INT,created_at DATETIME,action_type VARCHAR(80),metadata JSON)',
  "INSERT INTO agencies VALUES(2,'QA school B'),(9,'QA school A')",
  "INSERT INTO clinical_sessions VALUES(1,2,17),(2,9,18),(3,2,19)",
  "INSERT INTO clinical_notes(id,clinical_session_id,is_deleted,provider_signed_at) VALUES(1,1,0,'2027-01-01'),(2,2,1,'2027-01-01'),(3,3,0,NULL)",
  "INSERT INTO users VALUES(7,'Synthetic','Staff'),(8,'Synthetic','Updater')",
  `INSERT INTO user_activity_log VALUES(1,2,7,'2027-01-01','appointment_created',JSON_OBJECT('appointmentId',17,'before',JSON_OBJECT('startAt','original','privateNarrative','exclude'),'after',JSON_OBJECT('startAt','corrected','privateNarrative','exclude'))),(2,9,8,'2027-01-02','appointment_updated',JSON_OBJECT('appointmentId',17,'patch',JSON_OBJECT('roomId',99)))`
 ])await state.db.query(sql);
 for(let id=1;id<=95;id++)await state.db.execute("INSERT INTO support_tickets VALUES(?,2,2,?,'open',?,DATE_ADD('2027-01-01',INTERVAL ? MINUTE),NULL)",[id,id%2?7:8,id===3?'high':'low',id===2?1:id]);
 await state.db.query("INSERT INTO support_tickets VALUES(96,9,9,7,'open','high','2035-01-01',NULL)");
 await state.db.query("INSERT INTO support_ticket_messages VALUES(1,1,'2034-01-01'),(2,96,'2036-01-01')");
},30000);
afterAll(async()=>{if(state.db)await state.db.end();if(admin){await admin.query(`DROP DATABASE ${schema}`);await admin.end();}});
async function queue(sort,extra='',params=[]){
 const [rows]=await state.db.execute(`SELECT t.id,${ticketActivitySql} AS last_activity_at FROM support_tickets t LEFT JOIN agencies s ON s.id=t.school_organization_id WHERE t.agency_id=? ${extra} ORDER BY ${ticketQueueOrderSql(sort,true)} LIMIT 80`,[2,...params]);return rows;
}
it.skipIf(!enabled)('orders all stored tickets before the80 row limit and keeps a newer unrelated tenant out',async()=>{
 const rows=await queue('newest');expect(rows).toHaveLength(80);expect(rows[0].id).toBe(95);expect(rows.at(-1).id).toBe(16);expect(rows.some(r=>r.id===96)).toBe(false);
});
it.skipIf(!enabled)('activity promotes an old ticket by its real message time without crossing tenant scope',async()=>{
 const rows=await queue('activity');expect(rows[0].id).toBe(1);expect(rows[1].id).toBe(95);expect(rows.some(r=>r.id===96)).toBe(false);
});
it.skipIf(!enabled)('oldest received uses deterministic ID order for equal timestamps',async()=>{
 const rows=await queue('oldest');expect(rows.slice(0,2).map(r=>r.id)).toEqual([1,2]);
});
it.skipIf(!enabled)('keeps My tickets scoped and rejects raw sort SQL while retaining stored ticket data',async()=>{
 const rows=await queue('newest','AND t.claimed_by_user_id=?',[7]);expect(rows).toHaveLength(48);expect(rows.every(r=>r.id%2===1)).toBe(true);
 const injected='t.created_at; DROP TABLE support_tickets';expect(ticketQueueOrderSql(injected,true)).not.toContain('DROP');await queue(injected);
 expect((await state.db.query('SELECT COUNT(*) AS n FROM support_tickets'))[0][0].n).toBe(96);
});
it.skipIf(!enabled)('calendar locks use actual nondeleted signatures and preserve agency boundaries',async()=>{
 const groups={a:[{appointmentId:17,agencyId:2,canEdit:true},{appointmentId:17,agencyId:9,canEdit:true},{appointmentId:18,agencyId:9,canEdit:true},{appointmentId:19,agencyId:2,canEdit:true}]};
 const result=await applyAppointmentCalendarLocks(groups,state.db);expect(result.a[0]).toMatchObject({hasSignedNote:true,canEdit:false,canReschedule:false,draggable:false});expect(result.a.slice(1).every(r=>r.canEdit)).toBe(true);expect(groups.a[0].canEdit).toBe(true);
});
it.skipIf(!enabled)('backend checks real signatures with no cached session ID while allowing unsigned past clinical correction',async()=>{
 await expect(assertAppointmentCanMove({id:17,status:'completed',businessType:'clinical'})).rejects.toMatchObject({status:409});
 await expect(assertAppointmentCanMove({id:19,status:'completed',businessType:'clinical'})).resolves.toBeUndefined();
 await expect(assertAppointmentCanMove({id:19,status:'voided',businessType:'clinical'})).rejects.toMatchObject({status:409});
 await expect(assertAppointmentCanMove({id:19,status:'completed',businessType:'learning'})).rejects.toMatchObject({status:409});
});
it.skipIf(!enabled)('booking history reads only the authorized tenant and whitelisted changes without rewriting evidence',async()=>{
 const [before]=await state.db.query('SELECT * FROM user_activity_log ORDER BY id');const result=await appointmentBookingHistory({id:17,agencyId:2,createdByUserId:7,updatedByUserId:8,source:'synthetic'},state.db);
 expect(result.history).toHaveLength(1);expect(result.booking).toMatchObject({createdByName:'Synthetic Staff',updatedByName:'Synthetic Updater'});expect(result.history[0]).toMatchObject({actorUserId:7,before:{startAt:'original'},after:{startAt:'corrected'}});expect(JSON.stringify(result)).not.toContain('privateNarrative');expect((await state.db.query('SELECT * FROM user_activity_log ORDER BY id'))[0]).toEqual(before);
});
