import {beforeAll,afterAll,beforeEach,expect,it,vi} from 'vitest';
import mysql from 'mysql2/promise';
const m=vi.hoisted(()=>({db:null}));
vi.mock('../../config/database.js',()=>({default:{execute:(...args)=>m.db.execute(...args)},onTableWrite:vi.fn()}));
vi.mock('../../models/SupervisorAssignment.model.js',()=>({default:{findBySupervisor:async()=>[{supervisee_id:9}]}}));
import {supervisorCanAccessClient} from '../supervisorSchoolAccess.js';
const database='pm_supervisor_read_test',client={id:5,agency_id:2,organization_id:null};
beforeAll(async()=>{
 const socket=process.env.EARLY_RETEST_MYSQL_SOCKET;
 if(!/^\/private\/tmp\/pt-early-retest-mysql-\d{8}\/mysql\.sock$/.test(socket||''))throw new Error('Use the disposable local fixture socket.');
 m.db=await mysql.createConnection({socketPath:socket,user:'root',multipleStatements:true});
 await m.db.query(`CREATE DATABASE ${database}`);await m.db.changeUser({database});
 await m.db.query(`CREATE TABLE clients(id INT PRIMARY KEY,agency_id INT,organization_id INT NULL,provider_id INT NULL);
 CREATE TABLE client_provider_assignments(client_id INT,organization_id INT NULL,provider_user_id INT,is_active TINYINT);
 CREATE TABLE client_service_enrollments(client_id INT,agency_id INT,provider_user_id INT,is_active TINYINT,service_status VARCHAR(32),service_kind VARCHAR(32));
 CREATE TABLE user_agencies(user_id INT,agency_id INT,is_active TINYINT);
 CREATE TABLE client_agency_assignments(client_id INT,agency_id INT,is_active TINYINT);`);
});
afterAll(async()=>{if(m.db){await m.db.query(`DROP DATABASE IF EXISTS ${database}`);await m.db.end();}});
beforeEach(async()=>{
 for(const table of ['clients','client_provider_assignments','client_service_enrollments','user_agencies','client_agency_assignments'])await m.db.query(`DELETE FROM ${table}`);
 await m.db.execute('INSERT INTO clients VALUES (5,2,NULL,NULL)');await m.db.execute('INSERT INTO user_agencies VALUES(9,2,1)');
});
const read=()=>supervisorCanAccessClient({supervisorUserId:8,client});
it('reads an office client through an active supervisee assignment without a school organization',async()=>{
 await m.db.execute('INSERT INTO client_provider_assignments VALUES(5,NULL,9,1)');expect(await read()).toBe(true);
});
it('reads an active agency counseling service assignment',async()=>{
 await m.db.execute("INSERT INTO client_service_enrollments VALUES(5,2,9,1,'active','counseling')");expect(await read()).toBe(true);
});
it.each([
 [2,0,'active','counseling'],[2,1,'discontinued','counseling'],[2,1,'active','tutoring'],[6,1,'active','counseling']
])('denies an inactive, wrong-service or foreign-agency enrollment (%s,%s,%s,%s)',async(agency,active,status,kind)=>{
 await m.db.execute('INSERT INTO client_service_enrollments VALUES(5,?,9,?,?,?)',[agency,active,status,kind]);expect(await read()).toBe(false);
});
it('denies a counseling service after provider membership is revoked',async()=>{
 await m.db.execute("INSERT INTO client_service_enrollments VALUES(5,2,9,1,'active','counseling')");
 await m.db.execute('UPDATE user_agencies SET is_active=0');expect(await read()).toBe(false);
});
it('denies an inactive or unrelated provider assignment',async()=>{
 await m.db.execute('INSERT INTO client_provider_assignments VALUES(5,NULL,9,0),(5,NULL,10,1),(5,99,9,1)');expect(await read()).toBe(false);
});
