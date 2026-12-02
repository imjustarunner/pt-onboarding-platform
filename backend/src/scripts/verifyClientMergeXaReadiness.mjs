import mysql from 'mysql2/promise';
import {randomUUID,createHash} from 'node:crypto';
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';

// Operational readiness probe: no application records, application identity,
// existing journal rows, grants or credentials are created or changed.
assert.equal(process.env.CLIENT_MERGE_XA_PROBE_APPROVAL,'owner-release-20261202');
assert.equal(process.env.DB_NAME,'onboarding_stage');
assert.equal(process.env.CLINICAL_DB_NAME,'onboarding_stage_clinical');
const run=randomUUID(), table='release_xa_probe_'+run.replaceAll('-','');
const actor='codex-release-coordinator:clinical-xa-readiness';
const result={run,table,automationActor:actor,startedAt:new Date().toISOString(),passed:false,
  applicationRecordsReadOrWritten:0,applicationIdentityUsed:false,grantsChanged:0,planes:[],checks:[]};
const planes=[['main',process.env.DB_NAME,process.env.DB_USER,process.env.DB_PASSWORD],
 ['clinical',process.env.CLINICAL_DB_NAME,process.env.CLINICAL_DB_USER||process.env.DB_USER,process.env.CLINICAL_DB_PASSWORD||process.env.DB_PASSWORD]]
 .map(([name,database,user,password])=>({name,config:{host:process.env.DB_HOST,port:Number(process.env.DB_PORT),database,user,password,connectTimeout:15000},created:false}));
const branches=[];
let stage='connect', unresolved=false;
const connect=p=>mysql.createConnection(p.config);
const query=(c,sql,args)=>c.query({sql,values:args,timeout:12000});
const xa=(c,verb,xid)=>{assert.match(xid,/^rel-xa:[a-f0-9-]{36}:[a-z]+:[a-z]+$/);assert.ok(Buffer.byteLength(xid)<=64);return query(c,`XA ${verb} '${xid}'`);};
const recovered=async(p,xid)=>{const [rows]=await query(p.observer,'XA RECOVER');return rows.some(r=>Buffer.from(r.data).toString()===xid);};
const count=async(p,label)=>Number((await query(p.observer,`SELECT COUNT(*) AS n FROM \`${table}\` WHERE test_id=?`,[label]))[0][0].n);
try {
 for(const p of planes){
  p.observer=await connect(p);
  const [[identity]]=await query(p.observer,'SELECT CURRENT_USER() AS actor,DATABASE() AS db,VERSION() AS version');
  assert.equal(identity.db,p.config.database);
  result.planes.push({name:p.name,database:identity.db,authenticatedIdentitySha256:createHash('sha256').update(identity.actor).digest('hex'),mysqlVersion:identity.version,credentialProvenance:'Same protected CI database credential inputs used by deploy-backend.yml; normal authentication only'});
  stage=p.name+':create-fixture';
  await query(p.observer,`CREATE TABLE \`${table}\` (test_id VARCHAR(32) PRIMARY KEY,automation_actor VARCHAR(100) NOT NULL) ENGINE=InnoDB`);p.created=true;
 }
 for(const label of ['commit','rollback','recovery']){
  const active=[];
  for(const p of planes){
   stage=p.name+':'+label+':prepare';
   const connection=await connect(p),xid=`rel-xa:${run}:${p.name}:${label}`;
   const b={plane:p,connection,xid,state:'new'};branches.push(b);active.push(b);
   await xa(connection,'START',xid);b.state='started';
   await query(connection,`INSERT INTO \`${table}\` (test_id,automation_actor) VALUES (?,?)`,[label,actor]);
   await xa(connection,'END',xid);b.state='ended';
   await xa(connection,'PREPARE',xid);b.state='prepared';
   assert.equal(await count(p,label),0);
   assert.equal(await recovered(p,xid),true);
  }
  for(const b of active){
   stage=b.plane.name+':'+label+':resolve';
   if(label==='recovery'){
    await b.connection.end();b.connection=null;
    assert.equal(await recovered(b.plane,b.xid),true);
    const recovery=await connect(b.plane);
    try{await xa(recovery,'COMMIT',b.xid);b.state='resolved';}finally{await recovery.end();}
   }else{await xa(b.connection,label==='rollback'?'ROLLBACK':'COMMIT',b.xid);b.state='resolved';}
   assert.equal(await count(b.plane,label),label==='rollback'?0:1);
   assert.equal(await recovered(b.plane,b.xid),false);
  }
  result.checks.push({case:label,bothPlanesPrepared:true,preparedRowsInvisible:true,ownBranchesDiscoverable:true,
   resolvedAsExpected:true,freshConnectionRecovery:label==='recovery'});
 }
 result.passed=true;
}catch(error){
 result.failedStage=stage;result.errorCode=/^[A-Z0-9_]+$/.test(error.code||'')?error.code:'PROBE_ASSERTION_OR_TRANSPORT_FAILED';
 result.errno=Number.isInteger(error.errno)?error.errno:null;
 process.exitCode=1;
}finally{
 for(const b of branches){
  try{
   if(['started','ended','prepared'].includes(b.state)){
    const c=b.connection||await connect(b.plane);
    try{if(b.state==='started')await xa(c,'END',b.xid);await xa(c,'ROLLBACK',b.xid);b.state='resolved';}
    finally{if(c!==b.connection)await c.end();}
   }
  }catch{unresolved=true;}
  if(b.connection)await b.connection.end().catch(()=>{});
 }
 for(const p of planes){
  if(p.created&&!unresolved){try{await query(p.observer,`DROP TABLE \`${table}\``);p.created=false;}catch{unresolved=true;}}
  if(p.observer)await p.observer.end().catch(()=>{});
 }
 result.completedAt=new Date().toISOString();result.syntheticTablesRetired=planes.every(p=>!p.created);
 result.ownPreparedBranchesRetired=branches.every(b=>['new','resolved'].includes(b.state));
 result.passed=result.passed&&result.syntheticTablesRetired&&result.ownPreparedBranchesRetired;
 if(!result.passed)process.exitCode=1;
 if(!result.ownPreparedBranchesRetired)result.unresolvedSyntheticBranchIds=branches.filter(b=>!['new','resolved'].includes(b.state)).map(b=>b.xid);
 writeFileSync(process.env.CLIENT_MERGE_XA_RESULT_FILE,JSON.stringify(result,null,2)+'\n');
 console.log(JSON.stringify(result));
}
