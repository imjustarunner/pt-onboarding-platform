import {beforeAll,beforeEach,afterAll,describe,it,expect} from 'vitest';
import mysql from 'mysql2/promise';
import {readFile} from 'node:fs/promises';
describe.skipIf(!process.env.ROOM_MIGRATION_MYSQL_PORT)('guarded1904 schema attribution on actual MySQL8',()=>{
 let admin,db,sql,create,tail;
 const name=`codex_room1904_${process.pid}_${Date.now()}`;
 const tables=['office_events','office_standing_assignments','office_booking_plans'];
 beforeAll(async()=>{
  expect(process.env.CI).toBe('true');expect(process.env.ROOM_MIGRATION_MYSQL_PORT).toBe('33316');
  const options={host:'127.0.0.1',port:33316,user:'root',password:'',multipleStatements:true};
  admin=await mysql.createConnection(options);expect((await admin.query('SELECT VERSION() v'))[0][0].v).toMatch(/^8\.0\./);
  await admin.query(`CREATE DATABASE ${name}`);db=await mysql.createConnection({...options,database:name});
  sql=await readFile(new URL('../../../../database/release-guards/1904_office_automatic_approval_attribution.sql',import.meta.url),'utf8');
  const raw=await readFile(new URL('../../../../database/migrations/1904_office_automatic_approval_attribution.sql',import.meta.url),'utf8');expect(sql.split(raw.trim())).toHaveLength(2);
  const body=sql.split('DELIMITER $$\n')[1].split('$$\nDELIMITER ;\n');expect(body).toHaveLength(2);create=body[0];tail=body[1].trim();
 });
 beforeEach(async()=>{
  await db.query('DROP PROCEDURE IF EXISTS pt_release_office_1904_guarded');
  for(const t of [...tables,'users','migrations_log'])await db.query(`DROP TABLE IF EXISTS ${t}`);
  await db.query('CREATE TABLE users(id INT PRIMARY KEY) ENGINE=InnoDB;INSERT INTO users VALUES(41),(42)');
  for(const t of tables){await db.query(`CREATE TABLE ${t}(id INT PRIMARY KEY,created_by_user_id INT NOT NULL,FOREIGN KEY(created_by_user_id) REFERENCES users(id)) ENGINE=InnoDB`);await db.query(`INSERT INTO ${t} VALUES(1,41),(2,42)`);}
  await db.query('CREATE TABLE migrations_log(id INT AUTO_INCREMENT PRIMARY KEY,migration_name VARCHAR(255) UNIQUE,execution_time_ms INT,success BOOLEAN,error_message TEXT) ENGINE=InnoDB');
 });
 afterAll(async()=>{await db?.end();if(admin){await admin.query(`DROP DATABASE IF EXISTS ${name}`);await admin.end();}});
 const apply=async()=>{await db.query(create);try{await db.query(tail);}finally{await db.query('DROP PROCEDURE IF EXISTS pt_release_office_1904_guarded');}};
 const nullable=async()=>Number((await db.query("SELECT COUNT(*) n FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name IN ('office_events','office_standing_assignments','office_booking_plans') AND column_name='created_by_user_id' AND is_nullable='YES'"))[0][0].n);
 it('changes only nullability, preserves existing creators and foreign keys, and allows system creators',async()=>{
  await apply();expect(await nullable()).toBe(3);
  for(const t of tables){expect((await db.query(`SELECT * FROM ${t} ORDER BY id`))[0]).toEqual([{id:1,created_by_user_id:41},{id:2,created_by_user_id:42}]);await db.query(`INSERT INTO ${t} VALUES(3,NULL)`);await expect(db.query(`INSERT INTO ${t} VALUES(4,999)`)).rejects.toMatchObject({code:'ER_NO_REFERENCED_ROW_2'});}
  expect((await db.query('SELECT migration_name,success FROM migrations_log'))[0]).toEqual([{migration_name:'1904_office_automatic_approval_attribution',success:1}]);
 });
 it('is idempotent without replacing the original successful receipt or system attribution',async()=>{await apply();await db.query('INSERT INTO office_events VALUES(3,NULL)');const before=(await db.query('SELECT * FROM migrations_log'))[0];await apply();expect((await db.query('SELECT * FROM migrations_log'))[0]).toEqual(before);expect((await db.query('SELECT created_by_user_id FROM office_events WHERE id=3'))[0][0].created_by_user_id).toBeNull();});
 it('refuses an unexpected creator type before any DDL',async()=>{await db.query('DROP TABLE office_events;CREATE TABLE office_events(id INT PRIMARY KEY,created_by_user_id BIGINT NOT NULL) ENGINE=InnoDB');await expect(apply()).rejects.toThrow('column type');expect(await nullable()).toBe(0);expect((await db.query('SELECT * FROM migrations_log'))[0]).toEqual([]);});
 it('retains a failed historical receipt instead of rewriting it',async()=>{await db.query("INSERT INTO migrations_log VALUES(1,'1904_office_automatic_approval_attribution',9,0,'Original synthetic failure')");const before=(await db.query('SELECT * FROM migrations_log'))[0];await expect(apply()).rejects.toThrow('history retained');expect((await db.query('SELECT * FROM migrations_log'))[0]).toEqual(before);expect(await nullable()).toBe(0);});
 it('rejects a successful receipt whose schema is inconsistent',async()=>{await db.query("INSERT INTO migrations_log VALUES(1,'1904_office_automatic_approval_attribution',0,1,'Original synthetic receipt')");await expect(apply()).rejects.toThrow('inconsistent');expect(await nullable()).toBe(0);});
 it('fails closed while another coordinator owns the release lock',async()=>{const lock='pt_release_1904:'+name;await admin.execute('SELECT GET_LOCK(?,0)',[lock]);try{await expect(apply()).rejects.toThrow('lock is busy');expect(await nullable()).toBe(0);}finally{await admin.execute('SELECT RELEASE_LOCK(?)',[lock]);}});
});
