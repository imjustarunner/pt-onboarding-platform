import pool from '../config/database.js';
import {secureReferralService} from './secureReferral.service.js';
import {referralUuid} from './secureReferralPolicy.js';
// Called only by the IAM-authenticated private scanner job. No application identity is assumed.
export async function scanPrivateReferralRoi({id,marker},{db=pool,service=secureReferralService,scan}={}){
 if(!referralUuid(id)||!/^secure_roi_scan:\d+:[a-f0-9-]+$/.test(marker)||typeof scan!=='function')throw Error('Invalid private referral scan request.');
 const connection=await db.getConnection();let locked=false;
 try{
  const [[lock]]=await connection.execute('SELECT GET_LOCK(?,0) AS acquired',[`private-referral-scan:${id}`]);locked=Number(lock.acquired)===1;if(!locked)return {status:'skipped'};
  const [[row]]=await connection.execute("SELECT * FROM secure_referral_requests WHERE id=? AND status='roi_review'",[id]);if(!row)return {status:'skipped'};
  const value=await service.decode(row);if(value.answers.roiScanMarker!==marker||!value.answers.roiPdf)return {status:'skipped'};
  const result=await scan(Buffer.from(value.answers.roiPdf,'base64'));if(!['clean','infected','pending'].includes(result?.status))throw Error('Private scanner returned an invalid result.');
  await connection.beginTransaction();const [[current]]=await connection.execute("SELECT * FROM secure_referral_requests WHERE id=? AND status='roi_review' FOR UPDATE",[id]);
  if(!current){await connection.rollback();return {status:'skipped'};}const latest=await service.decode(current);if(latest.answers.roiScanMarker!==marker){await connection.rollback();return {status:'skipped'};}
  latest.answers.roiScan=result.status;delete latest.answers.roiScanMarker;const encoded=await service.encode(current,latest);
  await connection.execute('UPDATE secure_referral_requests SET payload_encrypted=?,encryption_metadata=? WHERE id=?',[...encoded,id]);
  await connection.execute("INSERT INTO secure_referral_events(referral_id,agency_id,actor_kind,actor_user_id,event_type) VALUES(?,?,'private_scanner',NULL,'roi_scanned')",[id,current.agency_id]);
  await connection.commit();return {status:result.status};
 }catch(error){await connection.rollback();throw error;}finally{if(locked)await connection.execute('SELECT RELEASE_LOCK(?)',[`private-referral-scan:${id}`]).catch(()=>{});connection.release();}
}
