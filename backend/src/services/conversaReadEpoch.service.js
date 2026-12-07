import pool from '../config/database.js';
import { readMessageId } from './conversaReadState.service.js';

const MAX_EPOCH = 18446744073709551615n;
const fail = (message, status = 400, code = 'CONVERSA_READ_EPOCH_INVALID') => Object.assign(new Error(message), {status,code});
export function readEpochValue(value) {
  if ((typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'bigint')
    || (typeof value === 'number' && !Number.isSafeInteger(value)) || !/^\d+$/.test(String(value))) {
    throw fail('A valid read-state version is required.');
  }
  const epoch=BigInt(value);
  if(epoch<0n || epoch>MAX_EPOCH)throw fail('A valid read-state version is required.');
  return epoch.toString();
}

/** Older cached readers must not turn a body position into an unversioned
 * passive acknowledgment. ID-less explicit legacy Mark read remains supported. */
export function requireBodyReceiptEpoch(body, fields = ['lastReadMessageId']) {
  if(fields.some(field=>Object.hasOwn(body||{},field)) && body?.observedReadEpoch===undefined) {
    throw fail('Refresh the app before updating read status for a displayed message.',409,'CONVERSA_READER_REFRESH_REQUIRED');
  }
}

/** Capture before fetching a body; a later manual unread invalidates this ack. */
export async function captureReadEpoch(userId, database = pool) {
  const uid=readMessageId(userId);
  const [[row]]=await database.execute('SELECT CAST(epoch AS CHAR) AS epoch FROM conversa_user_read_epochs WHERE user_id=?',[uid]);
  return row ? readEpochValue(row.epoch) : '0';
}

// Always own the transaction. Callbacks must use this connection for every
// read-state write; accepting an already-active outer transaction would permit
// an accidental nested commit and break the command-ordering guarantee.
async function inReadTransaction(database, work) {
  if(typeof database?.getConnection!=='function')throw fail('Read-state ordering requires a transaction connection provider.',500,'CONVERSA_READ_TRANSACTION_REQUIRED');
  const connection=await database.getConnection();
  let started=false;
  try {
    await connection.beginTransaction();started=true;
    const result=await work(connection);
    await connection.commit();started=false;
    return result;
  } catch(error) {
    if(started)await connection.rollback();
    throw error;
  } finally {connection.release();}
}

async function lockEpoch(connection,userId) {
  // The row exists before locking, including the first read/unread race.
  await connection.execute(`INSERT INTO conversa_user_read_epochs(user_id,epoch)
    VALUES (?,0) ON DUPLICATE KEY UPDATE user_id=VALUES(user_id)`,[userId]);
  const [[row]]=await connection.execute('SELECT CAST(epoch AS CHAR) AS epoch FROM conversa_user_read_epochs WHERE user_id=? FOR UPDATE',[userId]);
  if(!row)throw fail('Read-state version could not be established.',503,'CONVERSA_READ_STATE_UNAVAILABLE');
  return readEpochValue(row.epoch);
}

/** A missing version is reserved for a deliberate legacy Mark read command.
 * Updated passive/body acknowledgments must always supply their captured epoch.
 * The version orders personal commands; it is never an authorization token.
 */
export async function withReadEpoch(userId, expectedEpoch, work, database = pool) {
  const uid=readMessageId(userId),expected=expectedEpoch===undefined?null:readEpochValue(expectedEpoch);
  if(typeof work!=='function')throw fail('A read-state operation is required.',500);
  return inReadTransaction(database,async connection=>{
    const epoch=await lockEpoch(connection,uid);
    if(expected!==null && expected!==epoch)return {applied:false,stale:true,readEpoch:epoch};
    const value=await work(connection,epoch);
    return {applied:true,readEpoch:epoch,value};
  });
}

/** Serialize a deliberate Mark unread and its state changes as one command. */
export async function markUnreadEpoch(userId, work, database = pool) {
  const uid=readMessageId(userId);
  if(typeof work!=='function')throw fail('A read-state operation is required.',500);
  return inReadTransaction(database,async connection=>{
    const epoch=await lockEpoch(connection,uid);
    if(BigInt(epoch)===MAX_EPOCH)throw fail('Read-state version needs maintenance.',503,'CONVERSA_READ_STATE_UNAVAILABLE');
    const next=(BigInt(epoch)+1n).toString();
    const [changed]=await connection.execute(`UPDATE conversa_user_read_epochs SET epoch=epoch+1,updated_at=CURRENT_TIMESTAMP
      WHERE user_id=? AND epoch=?`,[uid,epoch]);
    if(changed.affectedRows!==1)throw fail('Read-state version changed during the operation.',409,'CONVERSA_READ_STATE_CHANGED');
    const value=await work(connection,next);
    return {applied:true,readEpoch:next,value};
  });
}
