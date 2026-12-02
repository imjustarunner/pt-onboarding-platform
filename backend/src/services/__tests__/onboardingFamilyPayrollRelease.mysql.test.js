import {beforeAll,beforeEach,afterAll,it,expect,vi} from 'vitest';
import mysql from 'mysql2/promise';
import {readFile} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
vi.mock('../../config/database.js',()=>({default:{},onTableWrite:vi.fn()}));
import {saveAdjustmentsWithBonusNotice} from '../payrollBonusNotifications.service.js';
const schema='codex_onboarding_payroll_'+randomBytes(5).toString('hex');
const tables=['payroll_bonus_notifications','portal_transition_campaign_queue','portal_transition_campaign_windows','portal_transition_text_links','migrations_log','payroll_adjustments','payroll_periods','user_agencies'];
const names=['1908_payroll_bonus_notifications','1909_portal_transition_campaign'];
let admin,db,create,tail,originals;
beforeAll(async()=>{
 expect(process.env.ONBOARDING_PAYROLL_MYSQL_PORT).toBe('33326');
 const options={host:'127.0.0.1',port:33326,user:'root',password:'',multipleStatements:true};
 admin=await mysql.createConnection(options);expect((await admin.query('SELECT VERSION() v'))[0][0].v).toMatch(/^8\.0\./);
 await admin.query(`CREATE DATABASE ${schema} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
 db=mysql.createPool({...options,database:schema,connectionLimit:5});
 const sql=await readFile(new URL('../../../../database/release-guards/1908_1909_onboarding_campaign.sql',import.meta.url),'utf8');
 originals=await Promise.all(names.map(n=>readFile(new URL(`../../../../database/migrations/${n}.sql`,import.meta.url),'utf8')));
 for(const source of originals)expect(sql.split(source.trim())).toHaveLength(2);
 const parts=sql.split('DELIMITER $$\n')[1].split('$$\nDELIMITER ;\n');expect(parts).toHaveLength(2);[create,tail]=parts;
});
beforeEach(async()=>{
 await db.query('DROP PROCEDURE IF EXISTS pt_release_onboarding_1908_1909');
 for(const table of tables)await db.query(`DROP TABLE IF EXISTS ${table}`);
 await db.query('CREATE TABLE migrations_log(id INT AUTO_INCREMENT PRIMARY KEY,migration_name VARCHAR(255),executed_at DATETIME DEFAULT CURRENT_TIMESTAMP,execution_time_ms INT,success BOOLEAN,error_message TEXT) ENGINE=InnoDB');
});
afterAll(async()=>{await db?.end();if(admin){await admin.query(`DROP DATABASE IF EXISTS ${schema}`);await admin.end();}});
async function apply(){await db.query(create);try{await db.query(tail);}finally{await db.query('DROP PROCEDURE IF EXISTS pt_release_onboarding_1908_1909');}}
const receipts=async()=>(await db.query('SELECT * FROM migrations_log ORDER BY id'))[0];
it('creates the four empty tables and canonical migration receipts without enrolling or awarding',async()=>{
 await apply();expect((await receipts()).map(r=>r.migration_name)).toEqual(names);
 for(const table of tables.slice(0,4))expect((await db.query(`SELECT COUNT(*) n FROM ${table}`))[0][0].n).toBe(0);
});
it('retains existing events and receipts when the guarded release is repeated',async()=>{
 await apply();await db.query("INSERT INTO portal_transition_campaign_windows(window_key,cutoff_id,approval_reference) VALUES('2026-12-01:09',1,'synthetic-approval')");
 const before=await receipts();await apply();expect(await receipts()).toEqual(before);
 expect((await db.query('SELECT COUNT(*) n FROM portal_transition_campaign_windows'))[0][0].n).toBe(1);
});
it('recovers a partially created exact schema without duplicating history',async()=>{
 await db.query(originals[0]);await apply();expect(await receipts()).toHaveLength(2);
});
it('rejects an incompatible existing table before creating other tables or receipts',async()=>{
 await db.query('CREATE TABLE payroll_bonus_notifications(id INT PRIMARY KEY)');
 await expect(apply()).rejects.toThrow('shape mismatch');expect(await receipts()).toEqual([]);
 expect((await db.query("SELECT COUNT(*) n FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='portal_transition_campaign_queue'"))[0][0].n).toBe(0);
});
it.each(['failed','duplicate','collision','missing-schema'])('preserves and rejects %s historical evidence',async kind=>{
 if(kind==='collision')await db.execute('INSERT INTO migrations_log(migration_name,success) VALUES(?,1)',['1908_unrelated']);
 else {
  await db.execute('INSERT INTO migrations_log(migration_name,success) VALUES(?,?)',[names[0],kind==='failed'?0:1]);
  if(kind==='duplicate')await db.execute('INSERT INTO migrations_log(migration_name,success) VALUES(?,1)',[names[0]]);
 }
 const before=await receipts();await expect(apply()).rejects.toThrow();expect(await receipts()).toEqual(before);
});
it('serializes migration execution across connections',async()=>{
 const lock='pt_release_1908_1909:'+(await admin.execute('SELECT LEFT(SHA2(?,256),32) n',[schema]))[0][0].n;
 await admin.execute('SELECT GET_LOCK(?,0)',[lock]);try{await expect(apply()).rejects.toThrow('lock is busy');expect(await receipts()).toEqual([]);}finally{await admin.execute('SELECT RELEASE_LOCK(?)',[lock]);}
});
const input=(extra={})=>({agencyId:2,payrollPeriodId:3,userId:7,updatedByUserId:9,bonusAmount:20,...extra});
const bonus={previousAmount:0,reason:'Synthetic recognition',awardedBy:'Synthetic team'};
async function payroll(){
 await apply();await db.query("CREATE TABLE payroll_periods(id INT PRIMARY KEY,agency_id INT,status VARCHAR(30)); CREATE TABLE user_agencies(agency_id INT,user_id INT,PRIMARY KEY(agency_id,user_id)); CREATE TABLE payroll_adjustments(payroll_period_id INT,user_id INT,bonus_amount DECIMAL(12,2),PRIMARY KEY(payroll_period_id,user_id)); INSERT INTO payroll_periods VALUES(3,2,'staged'); INSERT INTO user_agencies VALUES(2,7)");
}
const save=async(row,connection)=>connection.execute('INSERT INTO payroll_adjustments VALUES(?,?,?) ON DUPLICATE KEY UPDATE bonus_amount=VALUES(bonus_amount)',[row.payrollPeriodId,row.userId,row.bonusAmount]);
it('commits the MySQL award event atomically and deduplicates concurrent identical saves',async()=>{
 await payroll();const results=await Promise.all([1,2].map(()=>saveAdjustmentsWithBonusNotice(input(),bonus,{db,save})));
 expect(results.filter(r=>r.notificationId)).toHaveLength(1);
 const [events]=await db.query('SELECT actor_user_id,awarded_by,amount FROM payroll_bonus_notifications');
 expect(events).toEqual([{actor_user_id:9,awarded_by:'Synthetic team',amount:'20.00'}]);
});
it('rolls back the adjustment when durable event insertion fails',async()=>{
 await payroll();await db.query("CREATE TRIGGER reject_bonus BEFORE INSERT ON payroll_bonus_notifications FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Synthetic durable failure'");
 try{await expect(saveAdjustmentsWithBonusNotice(input(),bonus,{db,save})).rejects.toThrow('Synthetic durable failure');expect((await db.query('SELECT COUNT(*) n FROM payroll_adjustments'))[0][0].n).toBe(0);}finally{await db.query('DROP TRIGGER reject_bonus');}
});
it('rejects stale, cross-practice and finalized changes without an additional event',async()=>{
 await payroll();await saveAdjustmentsWithBonusNotice(input(),bonus,{db,save});
 await expect(saveAdjustmentsWithBonusNotice(input({bonusAmount:25}),bonus,{db,save})).rejects.toHaveProperty('code','BONUS_CHANGED');
 await expect(saveAdjustmentsWithBonusNotice(input({agencyId:6}),bonus,{db,save})).rejects.toHaveProperty('code','PAYROLL_PERIOD_NOT_FOUND');
 await db.query("UPDATE payroll_periods SET status='finalized'");
 await expect(saveAdjustmentsWithBonusNotice(input({bonusAmount:25}),{...bonus,previousAmount:20},{db,save})).rejects.toHaveProperty('code','PAYROLL_PERIOD_LOCKED');
 expect((await db.query('SELECT COUNT(*) n FROM payroll_bonus_notifications'))[0][0].n).toBe(1);
});
