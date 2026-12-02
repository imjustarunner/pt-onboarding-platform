import pool from '../config/database.js';
import clinicalPool from '../config/clinicalDatabase.js';
import {reconcileClientMergeOperation} from '../services/clientMergeTransaction.service.js';
const id=process.argv[2];
if(!/^[a-f0-9-]{36}$/.test(id||''))throw new Error('Provide the merge operation UUID. Default is read-only; --apply finishes its recorded decision.');
const apply=process.argv.includes('--apply');
const automationActor=process.env.CLIENT_MERGE_AUTOMATION_ID || null;
if(apply && !automationActor)throw new Error('Set CLIENT_MERGE_AUTOMATION_ID to the authorized automation identity before applying a recovery decision.');
let main,clinical,exitCode=0;
try{
 main=await pool.getConnection();clinical=await clinicalPool.getConnection();
 console.log(JSON.stringify(await reconcileClientMergeOperation({journal:pool,main,clinical,id,apply,automationActor})));
}catch(error){console.error(error.code || error.message);exitCode=1;}finally{main?.release();clinical?.release();await pool.end();await clinicalPool.end();}
process.exit(exitCode);
