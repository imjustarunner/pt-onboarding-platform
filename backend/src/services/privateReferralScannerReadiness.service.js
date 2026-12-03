import {randomUUID,randomBytes} from 'node:crypto';
import assert from 'node:assert/strict';
import pool from '../config/database.js';
import {secureReferralService} from './secureReferral.service.js';
import {scanPrivateReferralRoi} from './privateReferralScan.service.js';

// Runs only in the existing IAM-authenticated worker. Synthetic bytes remain in
// connection-local temporary tables; no application actor or client is created.
export async function verifyPrivateReferralScanner({db=pool,service=secureReferralService,scan}={}){
 assert.equal(typeof scan,'function');const connection=await db.getConnection();
 const suffix=randomBytes(8).toString('hex'),requests='tmp_referral_requests_'+suffix,events='tmp_referral_events_'+suffix;
 const id=randomUUID(),marker='secure_roi_scan:'+Date.now()+':'+randomUUID(),row={id,agency_id:2147483647,website_slug:'synthetic'};
 const bytes=Buffer.from('Synthetic referral worker readiness check');let madeRequests=false,madeEvents=false;
 try{
  // Verify actual persistent-table permissions with zero matched/inserted rows.
  await connection.execute('SELECT id,payload_encrypted,encryption_metadata,status FROM secure_referral_requests LIMIT 0');
  const [updated]=await connection.execute('UPDATE secure_referral_requests SET status=status WHERE 1=0');assert.equal(updated.affectedRows,0);
  const [inserted]=await connection.execute("INSERT INTO secure_referral_events(referral_id,agency_id,actor_kind,actor_user_id,event_type) SELECT id,agency_id,'private_scanner',NULL,'roi_scanned' FROM secure_referral_requests WHERE 1=0");assert.equal(inserted.affectedRows,0);
  await connection.query(`CREATE TEMPORARY TABLE ${requests} LIKE secure_referral_requests`);madeRequests=true;
  await connection.query(`CREATE TEMPORARY TABLE ${events} LIKE secure_referral_events`);madeEvents=true;
  const encoded=await service.encode(row,{answers:{roiPdf:bytes.toString('base64'),roiScanMarker:marker,roiScan:'pending'}});
  await connection.execute(`INSERT INTO ${requests}(id,agency_id,website_slug,status,payload_encrypted,encryption_metadata,idempotency_digest,expires_at) VALUES(?,?,'synthetic','roi_review',?,?,?,DATE_ADD(NOW(),INTERVAL 1 HOUR))`,[id,row.agency_id,...encoded,randomBytes(32)]);
  const adapter={getConnection:async()=>({
   execute:(sql,args)=>connection.execute(sql.replace(/\bsecure_referral_requests\b/g,requests).replace(/\bsecure_referral_events\b/g,events),args),
   beginTransaction:()=>connection.beginTransaction(),commit:()=>connection.commit(),rollback:()=>connection.rollback(),release:()=>{}
  })};
  const result=await scanPrivateReferralRoi({id,marker},{db:adapter,service,scan:async value=>{assert.ok(value.equals(bytes));return scan(value);}});assert.equal(result.status,'clean');
  const [[saved]]=await connection.execute(`SELECT * FROM ${requests} WHERE id=?`,[id]);const decoded=await service.decode(saved);assert.equal(decoded.answers.roiScan,'clean');assert.equal(decoded.answers.roiScanMarker,undefined);
  const [[audit]]=await connection.execute(`SELECT actor_kind,actor_user_id,event_type FROM ${events}`);assert.deepEqual(audit,{actor_kind:'private_scanner',actor_user_id:null,event_type:'roi_scanned'});
  return {referralHandlerPassed:true,actualKmsRoundTripPassed:true,actualClamAvPassed:true,automationAttributionPassed:true,persistentRowsWritten:0,temporaryFixtureRetired:true};
 }finally{
  await connection.rollback().catch(()=>{});
  try{if(madeEvents)await connection.query(`DROP TEMPORARY TABLE ${events}`);if(madeRequests)await connection.query(`DROP TEMPORARY TABLE ${requests}`);}finally{connection.release();}
 }
}
