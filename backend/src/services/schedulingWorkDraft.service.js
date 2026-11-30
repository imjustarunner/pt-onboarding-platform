import pool from '../config/database.js';
import {authorizeAgendaProvider} from './auricwellAgendaImport.service.js';
import {encryptChatText,decryptChatText,isChatEncryptionConfigured} from './chatEncryption.service.js';
import {schedulingDraftPayload} from '../utils/schedulingDraftPayload.js';
const fail=(status,message)=>Object.assign(new Error(message),{status});
const keys={agenda:['text','rows','weekStart','untilDate','scheduleMode','timeZone','defaults','result'],planner:['date','drafts','requestedDays','result']};
export function createSchedulingWorkDrafts({db=pool,authorize=authorizeAgendaProvider,encrypt=encryptChatText,decrypt=decryptChatText,configured=isChatEncryptionConfigured}={}) {
 async function scope(actor,input) {
  const agencyId=Number(input.agencyId),providerId=Number(input.providerId),tool=input.tool;
  if(!Object.hasOwn(keys,tool))throw fail(400,'Choose a scheduling tool.');
  await authorize({actor,agencyId,providerId,planner:tool==='planner'});
  if(!configured())throw fail(503,'Encrypted draft storage is unavailable. Keep this page open until saving is restored.');
  return {actorId:Number(actor.id),agencyId,providerId,tool};
 }
 const params=c=>[c.actorId,c.agencyId,c.providerId,c.tool];
 function open(c,row) {
  if(!row?.payload_json)return null;
  const decoded=JSON.parse(decrypt(typeof row.payload_json==='string'?JSON.parse(row.payload_json):row.payload_json));
  if(['actorId','agencyId','providerId','tool'].some(key=>decoded[key]!==c[key]) || decoded.revision!==Number(row.revision))throw fail(409,'This draft does not match the selected scheduling workspace.');
  return decoded.draft;
 }
 async function get(actor,input) {
  const c=await scope(actor,input);
  const [[row]]=await db.execute('SELECT revision,payload_json,updated_at FROM scheduling_work_drafts WHERE actor_user_id=? AND agency_id=? AND provider_user_id=? AND tool=?',params(c));
  return {revision:Number(row?.revision||0),draft:open(c,row),updatedAt:row?.updated_at||null};
 }
 async function put(actor,input) {
  const c=await scope(actor,input);
  if(!Number.isSafeInteger(input.revision)||input.revision<0)throw fail(400,'Load this draft before saving.');
  if(input.draft!==null && (!input.draft||typeof input.draft!=='object'||Array.isArray(input.draft)||Object.keys(input.draft).some(key=>!keys[c.tool].includes(key))))throw fail(400,'The draft contains unsupported scheduling fields.');
  const serialized=JSON.stringify(input.draft);
  if(Buffer.byteLength(serialized)>1000000)throw fail(400,'This draft is too large. Split it into smaller schedules.');
  const conn=await db.getConnection();
  try {
   await conn.beginTransaction();
   await conn.execute('INSERT IGNORE INTO scheduling_work_drafts(actor_user_id,agency_id,provider_user_id,tool) VALUES(?,?,?,?)',params(c));
   const [[row]]=await conn.execute('SELECT revision FROM scheduling_work_drafts WHERE actor_user_id=? AND agency_id=? AND provider_user_id=? AND tool=? FOR UPDATE',params(c));
   if(Number(row.revision)!==input.revision)throw fail(409,'This draft changed in another window. Your work is still on this screen; reload the saved draft before replacing it.');
   const revision=input.revision+1;
   const sealed=input.draft===null?null:JSON.stringify(encrypt(JSON.stringify({...c,revision,draft:schedulingDraftPayload(input.draft)})));
   await conn.execute('UPDATE scheduling_work_drafts SET revision=?,payload_json=? WHERE actor_user_id=? AND agency_id=? AND provider_user_id=? AND tool=?',[revision,sealed,...params(c)]);
   await conn.commit();return {revision,saved:true};
  }catch(error){await conn.rollback();throw error;}finally{conn.release();}
 }
 return {get,put};
}
export const schedulingWorkDrafts=createSchedulingWorkDrafts();
