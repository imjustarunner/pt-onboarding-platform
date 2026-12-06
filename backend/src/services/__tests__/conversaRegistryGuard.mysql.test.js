import {it,expect} from 'vitest';
import mysql from 'mysql2/promise';
import {readFile} from 'node:fs/promises';
import {randomBytes,createHash} from 'node:crypto';
import {splitSqlStatements} from '../../../../database/migrationSqlUtils.js';
const socketPath=process.env.CONVERSA_ATTACHMENT_MYSQL_SOCKET;
const enabled=process.env.CONVERSA_ATTACHMENT_MYSQL_TEST==='1';
it.skipIf(!enabled).each([false,true])('runs all eight read-only registry guards with optional announcement column %s',async announcement=>{
 expect(process.env.CONVERSA_ATTACHMENT_MYSQL_DISPOSABLE).toBe('isolated_synthetic_only');
 if(!socketPath?.startsWith('/tmp/conversa-candidate-mysql-'))throw Error('Explicit isolated Package01 socket required');
 const name=`conversa_guard_${process.pid}_${randomBytes(4).toString('hex')}`;
 const admin=await mysql.createConnection({socketPath,user:'root',multipleStatements:true});let db;
 try{
  await admin.query(`CREATE DATABASE ${name} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  db=await mysql.createConnection({socketPath,user:'root',database:name,multipleStatements:true});
  await db.query(`CREATE TABLE chat_threads(id INT PRIMARY KEY,message_channel VARCHAR(20));CREATE TABLE chat_messages(id INT PRIMARY KEY,thread_id INT${announcement?',announcement_id INT':''});CREATE TABLE chat_message_attachments(id INT PRIMARY KEY,message_id INT,file_path VARCHAR(512));CREATE TABLE hub_message_queue(id INT PRIMARY KEY,channel VARCHAR(20),status VARCHAR(20),payload_json JSON);
    INSERT INTO chat_threads VALUES(1,'internal');INSERT INTO chat_messages(id,thread_id) VALUES(1,1),(2,1),(3,1);
    INSERT INTO chat_message_attachments VALUES(1,1,'uploads/challenge_workouts/Synthetic.PNG'),(2,2,CONCAT('secure-messages/internal/1/8/',REPEAT('a',48),'.bin')),(3,3,'announcements/synthetic-public.png');
    INSERT INTO hub_message_queue VALUES(1,'internal','queued',JSON_OBJECT('attachments',JSON_ARRAY(JSON_OBJECT('filePath','challenge_workouts/Synthetic.PNG')))),(2,'secure','queued_secure',JSON_OBJECT('encryptedPayload','fixture'));
  `);
  if(announcement)await db.query('UPDATE chat_messages SET announcement_id=1 WHERE id=3');
  const migration=await readFile(new URL('../../../../database/migrations/1939_conversa_chat_attachment_lookup.sql',import.meta.url),'utf8');
  expect(createHash('sha256').update(migration).digest('hex')).toBe('c5eb39684054c5443f715909208d66ae654724b7f2159fd7683a83c258f82830');
  for(const statement of splitSqlStatements(migration))await db.query(statement);
  const guard=await readFile(new URL('../../../../database/release-guards/1939_conversa_registry_verify.sql',import.meta.url),'utf8');
  const statements=splitSqlStatements(guard);expect(statements).toHaveLength(8);
  await db.query('SET SESSION TRANSACTION READ ONLY');await db.beginTransaction();
  const results=[];for(const statement of statements){expect(statement.trim()).toMatch(/^(?:SELECT|WITH)\b/i);const [rows]=await db.query(statement);results.push(rows);}
  expect(Number(results[5][0].announcement_column_present)).toBe(Number(announcement));
  expect(Number(results[6][0].missing_registry_keys)).toBe(0);
  expect(Number(results[6][0].other_internal_paths_including_announcement_candidates_to_review)).toBe(1);
  expect(Number(results[6][0].incomplete_references)).toBe(0);
  expect(results[7]).toHaveLength(1);expect(Number(results[7][0].legacy_or_unrecognized_entries)).toBe(1);
  await db.rollback();
 }finally{if(db)await db.end();await admin.query(`DROP DATABASE ${name}`);await admin.end();}
},30000);
