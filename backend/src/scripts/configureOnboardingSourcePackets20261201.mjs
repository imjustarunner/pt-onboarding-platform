// Owner-approved operational setup. Requires the established database connection
// and Cloud IAM login; never assumes an application identity or issues a login.
import {execFileSync} from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import mysql from 'mysql2/promise';
import {prepareOnboardingSources,provisionOnboardingSources} from '../services/onboardingSourcePacket.service.js';
const actorId=Number(process.env.ONBOARDING_SETUP_ATTRIBUTION_ID),port=Number(process.env.ONBOARDING_SETUP_DB_PORT),bucket=process.env.PTONBOARDFILES;
if(!actorId||!port||!bucket||process.env.ONBOARDING_SETUP_APPROVED!=='ITSCO2_NLU6_20261201')throw Error('Provide the approved disabled attribution record, scoped database port and operation marker.');
const cloudPrincipal=execFileSync('gcloud',['config','get-value','account'],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
const db=await mysql.createConnection({host:'127.0.0.1',port,user:process.env.DB_USER,password:process.env.DB_PASSWORD,database:process.env.DB_NAME,timezone:'+00:00',charset:'utf8mb4_unicode_ci'});
const receipts=[];const temporary=await fs.mkdtemp(path.join(os.tmpdir(),'pt-onboarding-upload-'));
try{
 for(const id of[2,6]){
  const[[company]]=await db.execute('SELECT id,name,official_name,slug FROM agencies WHERE id=?',[id]);
  if(company?.slug!==(id===2?'itsco':'nlu'))throw Error('Company scope changed.');
  const sources=await prepareOnboardingSources(company,{benefitsSource:process.env.ONBOARDING_BENEFITS_REVIEW_SOURCE});
  const store=async spec=>{const filename=`onboarding_${id}_${spec.key}_${spec.sha256.slice(0,20)}.pdf`,file=path.join(temporary,filename);await fs.writeFile(file,spec.bytes);
   execFileSync('gcloud',['storage','cp',file,`gs://${bucket}/templates/${filename}`,'--content-type=application/pdf','--no-clobber','--quiet'],{stdio:['ignore','pipe','pipe']});await fs.unlink(file);return`templates/${filename}`;};
  const receipt=await provisionOnboardingSources({company,sources,actorUserId:actorId,requestId:`onboarding-sources-20261201-${id}`,db,store,cloudPrincipal});receipts.push(receipt);console.log(JSON.stringify(receipt));
 }
 await fs.writeFile(process.env.ONBOARDING_SETUP_RECEIPT||path.join(temporary,'receipt.json'),JSON.stringify({time:new Date().toISOString(),cloudPrincipal,applicationLoginUsed:false,emailsSent:0,existingAssignmentsChanged:0,receipts},null,2)+'\n');
}finally{await db.end();await fs.rm(temporary,{recursive:true});}
