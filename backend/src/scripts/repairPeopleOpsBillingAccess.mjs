import dotenv from 'dotenv';
import mysql from 'mysql2/promise';
import {repairPeopleOpsBillingAccess,STAFF_ACCESS_REPAIR_REQUEST} from '../services/scopedPeopleOpsBillingRepair.service.js';
const apply=process.argv.includes('--apply');
if(apply&&!process.argv.includes(`--request-id=${STAFF_ACCESS_REPAIR_REQUEST}`))throw new Error('Apply requires the exact owner-approved operation ID.');
dotenv.config({path:process.env.STAFF_ACCESS_ENV_FILE||new URL('../../.env',import.meta.url),quiet:true});
if(!process.env.DB_USER||!process.env.DB_PASSWORD||!process.env.DB_NAME)throw new Error('An established operational database connection is required.');
let db;
try {
 db=await mysql.createConnection({host:process.env.DB_HOST||'127.0.0.1',port:Number(process.env.DB_PORT||3307),user:process.env.DB_USER,password:process.env.DB_PASSWORD,database:process.env.DB_NAME,timezone:'+00:00',connectTimeout:5000,charset:'utf8mb4_unicode_ci'});
 console.log(JSON.stringify(await repairPeopleOpsBillingAccess({db,apply}),null,2));
}catch(error){console.error(JSON.stringify({status:apply?'review_operation_audit_before_retry':'check_failed',requestId:STAFF_ACCESS_REPAIR_REQUEST,reason:error.message}));process.exitCode=1;}
finally {if(db)await db.end();}
