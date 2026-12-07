import mysql from 'mysql2/promise';
import {randomUUID} from 'node:crypto';
import {beforeAll,afterAll,describe,expect,it,vi} from 'vitest';
const state = vi.hoisted(()=>({pool:null}));
vi.mock('../../config/database.js',()=>({default:{
  execute:(...args)=>state.pool.execute(...args),getConnection:()=>state.pool.getConnection()
}}));
import Ocr from '../ClientReferralOcr.model.js';
import {scanChartUpload} from '../../services/chartUploadScan.service.js';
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
  it('scans only an ordinary chart upload and keeps a newer lease, a quarantine and a removed file intact',async()=>{
    await state.pool.execute('ALTER TABLE client_phi_documents ADD scan_result TEXT, ADD scanned_at DATETIME, ADD quarantine_path VARCHAR(200), ADD storage_path VARCHAR(200), ADD is_encrypted BOOL DEFAULT 0, ADD expires_at DATETIME, ADD uploaded_by_user_id INT, ADD school_organization_id INT, ADD mime_type VARCHAR(80)');
    await state.pool.execute("INSERT INTO client_phi_documents(id,client_id,agency_id,storage_path,uploaded_by_user_id,school_organization_id,mime_type) VALUES (10,4,2,'phi-documents/3/4/file.pdf',9,3,'application/pdf')");
    const row=async()=> (await state.pool.execute('SELECT * FROM client_phi_documents WHERE id=10'))[0][0];
    const deps={db:state.pool,clients:{findById:async()=>({agency_id:2})},documents:{findById:row},storage:{readObject:vi.fn(async()=>Buffer.from('synthetic'))},scan:vi.fn(async()=>({status:'clean'}))};
    const scope={clientId:4,documentId:10};
    expect(await scanChartUpload({...scope,clientId:5},deps)).toEqual({status:'skipped'});
    expect(deps.storage.readObject).not.toHaveBeenCalled();
    deps.scan.mockImplementationOnce(async()=>{await state.pool.execute("UPDATE client_phi_documents SET scan_result='new-lease' WHERE id=10");return {status:'clean'};});
    expect(await scanChartUpload(scope,deps)).toEqual({status:'skipped'});
    deps.scan.mockResolvedValueOnce({status:'infected'});
    expect(await scanChartUpload({...scope,marker:'new-lease'},deps)).toEqual({status:'infected'});
    expect((await row()).quarantine_path).toBe('phi-documents/3/4/file.pdf');
    expect(await scanChartUpload(scope,deps)).toEqual({status:'skipped'});
    await state.pool.execute("UPDATE client_phi_documents SET quarantine_path=NULL,scan_status=NULL WHERE id=10");
    expect(await scanChartUpload(scope,deps)).toEqual({status:'clean'});
    await state.pool.execute("UPDATE client_phi_documents SET scan_status='pending',removed_at=NOW() WHERE id=10");
    expect(await scanChartUpload(scope,deps)).toEqual({status:'skipped'});
  });

});
