import {expect,it} from 'vitest';
import mysql from 'mysql2/promise';
import {readFile,writeFile} from 'node:fs/promises';
import {performance} from 'node:perf_hooks';

it('bounds metadata lock waits and safely resumes an interrupted online evidence migration',async()=>{
 const socketPath=process.env.COMMUNICATIONS_MYSQL_SOCKET,port=Number(process.env.COMMUNICATIONS_MYSQL_PORT);
 if(!socketPath&&(!Number.isInteger(port)||port<1024||[3306,3307].includes(port)))throw Error('Explicit isolated MySQL fixture required');
 const options={...(socketPath?{socketPath}:{host:'127.0.0.1',port}),user:'root',password:process.env.COMMUNICATIONS_MYSQL_PASSWORD||'',multipleStatements:true};
 const admin=await mysql.createConnection(options),name=`inbox_migration_test_${process.pid}`;
 let holder,runner;
 try{
  expect((await admin.query('SELECT VERSION() AS version'))[0][0].version).toMatch(/^8\.0\./);
  await admin.query(`CREATE DATABASE ${name};CREATE TABLE ${name}.user_communications(id INT PRIMARY KEY,agency_id INT,metadata JSON);INSERT INTO ${name}.user_communications VALUES(1,10,JSON_OBJECT('threadId','fixture'))`);
  holder=await mysql.createConnection({...options,database:name});runner=await mysql.createConnection({...options,database:name});
  const migration=await readFile(new URL('../../../../database/migrations/1925_inbox_evidence_lookup_indexes.sql',import.meta.url),'utf8');
  await holder.beginTransaction();await holder.query('SELECT id FROM user_communications LIMIT 1');
  const started=performance.now();
  // Shorten only the disposable test wait; the reviewed migration uses 10s.
  await expect(runner.query(migration.replace('lock_wait_timeout=10','lock_wait_timeout=1'))).rejects.toMatchObject({code:'ER_LOCK_WAIT_TIMEOUT'});
  const lockWaitMs=performance.now()-started;expect(lockWaitMs).toBeGreaterThan(900);expect(lockWaitMs).toBeLessThan(5000);
  await holder.rollback();await runner.query(migration);await runner.query(migration);
  await runner.query("UPDATE user_communications SET metadata=JSON_OBJECT('threadId','Résumé ','internetMessageId','<É>') WHERE id=1");
  const [[row]]=await runner.query("SELECT inbox_thread_key=CRC32(WEIGHT_STRING(_utf8mb4'resume' COLLATE utf8mb4_unicode_ci)) AS thread_equal,inbox_message_key=CRC32(WEIGHT_STRING(_utf8mb4'<e>' COLLATE utf8mb4_unicode_ci)) AS message_equal FROM user_communications");
  expect(row).toEqual({thread_equal:1,message_equal:1});
  const evidence={event:'synthetic_inbox_migration_lock',lockWaitMs,boundedFailure:'ER_LOCK_WAIT_TIMEOUT',productionLockWaitSeconds:10,testLockWaitSeconds:1,retryPassed:true,idempotent:true,concurrentMetadataUpdate:true};
  if(process.env.COMMUNICATIONS_RESULTS)await writeFile(process.env.COMMUNICATIONS_RESULTS+'.migration-lock.json',JSON.stringify(evidence,null,2)+'\n');
 }finally{
  await holder?.rollback();await holder?.end();await runner?.end();await admin.query(`DROP DATABASE IF EXISTS ${name}`);await admin.end();
 }
});
