import mysql from 'mysql2/promise';
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
assert.equal(process.env.DB_NAME,'onboarding_stage');
const approval='owner-chat-20261201-transition-50-total-0900-1500-MT';
const db=await mysql.createConnection({host:process.env.DB_HOST,port:Number(process.env.DB_PORT),user:process.env.DB_USER,password:process.env.DB_PASSWORD,database:process.env.DB_NAME,connectTimeout:15000});
try{
 await db.query('SET SESSION TRANSACTION READ ONLY');
 const [rows]=await db.execute(`SELECT LOWER(a.slug) AS agency,q.state,COUNT(*) AS count,
  SUM(q.external_message_id IS NOT NULL AND q.sent_at IS NOT NULL) AS provider_receipts
  FROM portal_transition_campaign_queue q JOIN agencies a ON a.id=q.agency_id
  WHERE q.approval_reference=? AND LOWER(a.slug) IN ('itsco','nlu','nextlevelup','nextleveluplcc','next-level-up')
  GROUP BY LOWER(a.slug),q.state`,[approval]);
 const [windows]=await db.query('SELECT window_key,attempts,started_at,completed_at FROM portal_transition_campaign_windows ORDER BY window_key DESC LIMIT 6');
 const [schemaIndexes]=await db.query(`SELECT table_name,index_name,column_name,seq_in_index,sub_part
  FROM information_schema.statistics WHERE table_schema=DATABASE()
  AND table_name IN ('user_communications','communication_messages','communication_conversation_reads','communication_conversations')
  ORDER BY table_name,index_name,seq_in_index`);
 const knownStates=new Set(['waiting','pending','sending','sent','held','unknown','skipped','queued','ready','failed']);
 assert.ok(rows.every(r=>knownStates.has(r.state)&&Number.isSafeInteger(Number(r.count))));
 const proof={checkedAt:new Date().toISOString(),approvalReference:approval,readOnly:true,sessionReadOnlyEnforced:true,
  rows:rows.map(r=>({agency:r.agency,state:r.state,count:Number(r.count),providerReceipts:Number(r.provider_receipts)})),windows,schemaIndexes,
  actualProviderReceipts:rows.reduce((n,r)=>n+Number(r.provider_receipts),0),manualSends:0,mailboxDeliveryOrReadingVerified:false,recipientDataExported:false};
 writeFileSync(process.env.PORTAL_TRANSITION_STATUS_RESULT_FILE,JSON.stringify(proof,null,2)+'\n');console.log(JSON.stringify(proof));
}finally{await db.end();}
