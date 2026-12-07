import mysql from 'mysql2/promise';
import {randomUUID} from 'node:crypto';
import {beforeAll,afterAll,describe,expect,it,vi} from 'vitest';
const state = vi.hoisted(()=>({pool:null}));
vi.mock('../../config/database.js',()=>({default:{
  execute:(...args)=>state.pool.execute(...args),getConnection:()=>state.pool.getConnection()
}}));
import Ocr from '../ClientReferralOcr.model.js';
const url=process.env.AURICWELL_PACKAGE05_MYSQL_URL;
describe.skipIf(!url)('chart document queue on disposable MySQL',()=>{
  let admin,schema;
  beforeAll(async()=>{
    const target=new URL(url);
    if(target.protocol!=='mysql:' || !['127.0.0.1','localhost','[::1]'].includes(target.hostname) || !['','/'].includes(target.pathname)) {
      throw Error('Use a dedicated loopback MySQL test server without a database path.');
    }
    const options={host:target.hostname.replace(/^\[|\]$/g,''),port:Number(target.port||3306),user:decodeURIComponent(target.username),password:decodeURIComponent(target.password)};
    schema='p05_synthetic_'+randomUUID().replaceAll('-','');admin=await mysql.createConnection(options);
    await admin.query('CREATE DATABASE '+schema);
    state.pool=mysql.createPool({...options,database:schema,connectionLimit:4,timezone:'Z'});
    await state.pool.execute('CREATE TABLE client_phi_documents (id INT PRIMARY KEY,client_id INT,agency_id INT,removed_at DATETIME NULL,scan_status VARCHAR(32)) ENGINE=InnoDB');
    await state.pool.execute(`CREATE TABLE client_referral_ocr_requests (id INT AUTO_INCREMENT PRIMARY KEY,client_id INT,phi_document_id INT,referral_draft_id INT,requested_by_user_id INT,status VARCHAR(32),expires_at DATETIME,encryption_aad TEXT,result_text_encrypted BLOB, INDEX source_id(phi_document_id)) ENGINE=InnoDB`);
    await state.pool.execute("INSERT INTO client_phi_documents VALUES (8,4,2,NULL,'clean'),(9,4,2,NULL,'clean')");
  });
  afterAll(async()=>{try{await state.pool?.end();if(admin&&schema)await admin.query('DROP DATABASE '+schema);}finally{await admin?.end();}});
  const args={clientId:4,agencyId:2,phiDocumentId:8,requestedByUserId:9,expiresAt:new Date('2035-01-01')};
  it('concurrent tabs share one request and a different document gets an independent request',async()=>{
    const [a,b,c]=await Promise.all([Ocr.queueChartDocument(args),Ocr.queueChartDocument(args),Ocr.queueChartDocument({...args,phiDocumentId:9})]);
    expect(a.request.id).toBe(b.request.id);expect(a.reused).not.toBe(b.reused);expect(c.request.id).not.toBe(a.request.id);
    // An older frontend can queue its packet-style extraction between two chart clicks.
    await Ocr.create({clientId:4,phiDocumentId:8,requestedByUserId:9,expiresAt:args.expiresAt});
    expect((await Ocr.queueChartDocument(args)).request.id).toBe(a.request.id);
    const claims=await Promise.all([0,1].map(()=>Ocr.updateById(a.request.id,{status:'processing'},{expectedStatus:'queued'})));
    expect(claims.filter(Boolean)).toHaveLength(1);
    await Ocr.updateById(a.request.id,{status:'cleared'});
    expect(await Ocr.updateById(a.request.id,{status:'completed'},{expectedStatus:'processing'})).toBeNull();
    expect((await Ocr.queueChartDocument(args)).request.id).not.toBe(a.request.id);
  });
});
