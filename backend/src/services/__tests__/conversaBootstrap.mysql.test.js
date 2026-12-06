import {expect,it,vi} from 'vitest';
import mysql from 'mysql2/promise';import {randomBytes,createHash} from 'node:crypto';import {readFile} from 'node:fs/promises';
import {bootstrapConversaRegistry} from '../../../../scripts/release/conversa-attachment-bootstrap.mjs';
import {splitSqlStatements} from '../../../../database/migrationSqlUtils.js';
import {heldHubAttachmentExclusion} from '../../utils/conversaAttachmentMaintenance.js';
const enabled=process.env.CONVERSA_ATTACHMENT_MYSQL_TEST==='1';
it.skipIf(!enabled)('fences cascading removals, recovers partial DDL and preserves accepted intake and uncertain queues',async()=>{
 expect(process.env.CONVERSA_ATTACHMENT_MYSQL_DISPOSABLE).toBe('isolated_synthetic_only');
 const socketPath=process.env.CONVERSA_ATTACHMENT_MYSQL_SOCKET;if(!socketPath?.startsWith('/tmp/conversa-candidate-mysql-'))throw Error('Isolated fixture required');
 const name=`conversa_bootstrap_${process.pid}_${randomBytes(4).toString('hex')}`;
 const admin=await mysql.createConnection({socketPath,user:'root',multipleStatements:true});let db,writer;
 try{
  await admin.query(`CREATE DATABASE ${name}`);db=await mysql.createConnection({socketPath,user:'root',database:name,multipleStatements:true});writer=await mysql.createConnection({socketPath,user:'root',database:name});
  await db.query(`CREATE TABLE agencies(id INT PRIMARY KEY);CREATE TABLE users(id INT PRIMARY KEY);CREATE TABLE chat_threads(id INT PRIMARY KEY,agency_id INT,FOREIGN KEY(agency_id) REFERENCES agencies(id) ON DELETE CASCADE);CREATE TABLE chat_messages(id INT PRIMARY KEY,thread_id INT,sender_user_id INT,parent_message_id INT,FOREIGN KEY(thread_id) REFERENCES chat_threads(id) ON DELETE CASCADE,FOREIGN KEY(sender_user_id) REFERENCES users(id) ON DELETE CASCADE,FOREIGN KEY(parent_message_id) REFERENCES chat_messages(id) ON DELETE CASCADE);CREATE TABLE chat_message_attachments(id INT PRIMARY KEY,message_id INT,file_path VARCHAR(512),FOREIGN KEY(message_id) REFERENCES chat_messages(id) ON DELETE CASCADE);CREATE TABLE migrations_log(migration_name VARCHAR(255),execution_time_ms INT,success BOOLEAN,error_message TEXT);CREATE TABLE hub_message_queue(id INT PRIMARY KEY,channel VARCHAR(20),status VARCHAR(20),payload_json JSON,user_id INT DEFAULT 1);INSERT INTO agencies VALUES(1);INSERT INTO users VALUES(1);INSERT INTO chat_threads VALUES(1,1);INSERT INTO chat_messages VALUES(1,1,1,NULL),(2,1,1,1);INSERT INTO chat_message_attachments VALUES(1,2,'uploads/challenge_workouts/Synthetic.PNG');INSERT INTO hub_message_queue(id,channel,status,payload_json) VALUES(1,'internal','queued',JSON_OBJECT('attachments',JSON_ARRAY(JSON_OBJECT('filePath','challenge_workouts/Synthetic.PNG')))),(2,'sms','queued',NULL),(3,'secure','queued_secure',JSON_OBJECT('encryptedPayload','opaque')),(4,'internal','sending',JSON_OBJECT('attachments',JSON_ARRAY(1))),(5,'internal','queued',JSON_OBJECT('attachments',JSON_ARRAY())),(6,'internal','queued',JSON_OBJECT('attachments',JSON_OBJECT('bad','shape')));`);
  const source=await readFile(new URL('../../../../database/migrations/1939_conversa_chat_attachment_lookup.sql',import.meta.url),'utf8');
  const options={statements:splitSqlStatements(source),sourceSha256:createHash('sha256').update(source).digest('hex'),hash:v=>createHash('sha256').update(v).digest('hex')};
  await expect(bootstrapConversaRegistry(db,{...options,afterStep:async step=>{if(step==='fenced'){
   for(const table of ['agencies','users','chat_threads','chat_messages','chat_message_attachments'])await expect(writer.query(`DELETE FROM ${table} WHERE id=1`)).rejects.toMatchObject({sqlState:'45000'});
   await expect(writer.query("UPDATE chat_message_attachments SET file_path='challenge_workouts/Changed.PNG' WHERE id=1")).rejects.toMatchObject({sqlState:'45000'});
   await writer.query('INSERT INTO chat_messages VALUES(3,1,1,NULL)');await writer.query("INSERT INTO chat_message_attachments VALUES(2,3,'challenge_workouts/Accepted.PNG')");
  }if(step==='insert')throw Error('injected connection loss after permanent insert capture');}})).rejects.toThrow(/injected/);
  const [[fences]]=await writer.query("SELECT COUNT(*) AS n FROM information_schema.triggers WHERE trigger_schema=DATABASE() AND TRIGGER_NAME LIKE 'conversa_bootstrap_hold%'");expect(Number(fences.n)).toBe(6);
  await expect(writer.query('DELETE FROM agencies WHERE id=1')).rejects.toMatchObject({sqlState:'45000'});
  // Accepted events remain readable despite a failed migration. No retry sends.
  const [[accepted]]=await writer.query('SELECT COUNT(*) AS n FROM chat_messages WHERE id=3');expect(Number(accepted.n)).toBe(1);
  const receipt=await bootstrapConversaRegistry(db,options);expect(receipt.ready).toBe(true);expect(receipt.coverage.missing).toBe(0);
  const [[remainingFences]]=await writer.query("SELECT COUNT(*) AS n FROM information_schema.triggers WHERE trigger_schema=DATABASE() AND TRIGGER_NAME LIKE 'conversa_bootstrap_hold%'");expect(Number(remainingFences.n)).toBe(0);
  await writer.query('DELETE FROM agencies WHERE id=1');
  const [keys]=await writer.query('SELECT object_key FROM communication_private_chat_objects ORDER BY object_key');expect(keys.map(r=>r.object_key.toString())).toEqual(['challenge_workouts/Accepted.PNG','challenge_workouts/Synthetic.PNG']);
  vi.stubEnv('CONVERSA_ATTACHMENT_ROLLOUT_HOLD','true');
  const [eligible]=await writer.query(`SELECT id FROM hub_message_queue WHERE status IN('queued','queued_secure') ${heldHubAttachmentExclusion()} ORDER BY id LIMIT 3`);expect(eligible.map(r=>r.id)).toEqual([2,3,5]);
  vi.stubEnv('CONVERSA_ATTACHMENT_ROLLOUT_HOLD','false');
  const [normal]=await writer.query(`SELECT id FROM hub_message_queue WHERE status IN('queued','queued_secure') ${heldHubAttachmentExclusion()} ORDER BY id`);expect(normal.map(r=>r.id)).toEqual([2,3,5]);
  await writer.query("INSERT INTO hub_message_queue(id,channel,status,payload_json) VALUES(7,'internal','queued',JSON_OBJECT('threadId',1,'attachments',JSON_ARRAY(JSON_OBJECT('filePath',CONCAT('secure-messages/internal/1/1/',REPEAT('a',48),'.bin'))))),(8,'internal','queued',JSON_OBJECT('threadId',1,'attachments',JSON_ARRAY(JSON_OBJECT('filePath',CONCAT('secure-messages/internal/1/2/',REPEAT('b',48),'.bin')))))");
  const [valid]=await writer.query(`SELECT id FROM hub_message_queue WHERE status IN('queued','queued_secure') ${heldHubAttachmentExclusion()} ORDER BY id`);expect(valid.map(r=>r.id)).toEqual([2,3,5,7]);
  vi.stubEnv('CONVERSA_ATTACHMENT_ROLLOUT_HOLD','true');
  const [held]=await writer.query(`SELECT id FROM hub_message_queue WHERE status IN('queued','queued_secure') ${heldHubAttachmentExclusion()} ORDER BY id`);expect(held.map(r=>r.id)).toEqual([2,3,5]);
  const [queue]=await writer.query('SELECT id,status FROM hub_message_queue ORDER BY id');expect(queue.map(r=>r.status)).toEqual(['queued','queued','queued_secure','sending','queued','queued','queued','queued']);
 }finally{vi.unstubAllEnvs();if(writer)await writer.end();if(db)await db.end();await admin.query(`DROP DATABASE ${name}`);await admin.end();}
},30000);
