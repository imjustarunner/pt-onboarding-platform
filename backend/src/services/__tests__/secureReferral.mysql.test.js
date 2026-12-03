import {afterAll,beforeAll,beforeEach,describe,expect,it,vi} from 'vitest';
import mysql from 'mysql2/promise';
import crypto from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {PDFDocument} from 'pdf-lib';
const state=vi.hoisted(()=>({pool:null}));
vi.mock('../../config/database.js',()=>({default:{execute:(...args)=>state.pool.execute(...args),getConnection:()=>state.pool.getConnection()},onTableWrite:vi.fn()}));
vi.mock('../../config/clinicalDatabase.js',()=>({default:{}}));
vi.mock('../publicCareReferral.service.js',()=>({getPublicCareConfig:vi.fn()}));
vi.mock('../secureReferralDelivery.service.js',()=>({sendSecureReferralInvitation:vi.fn()}));
vi.mock('../insuranceDemographicsAutomation.service.js',()=>({syncInsuranceDemographicsForEligibility:vi.fn()}));
import {createSecureReferralService} from '../secureReferral.service.js';
import {fileSecureReferral} from '../secureReferralFiling.service.js';
import {validateSecureReferral,SECURE_REFERRAL_SITES,REFERRAL_CONSENT_VERSION} from '../secureReferralPolicy.js';
import {decryptGuardianIntake} from '../guardianIntakeEncryption.service.js';
import {scanPrivateReferralRoi} from '../privateReferralScan.service.js';
import {verifyPrivateReferralScanner} from '../privateReferralScannerReadiness.service.js';

const socket=process.env.PROVIDER_REFERRAL_TEST_SOCKET,syntheticKey=Buffer.alloc(32,41),staff={id:40,role:'admin',scopedAgencyId:1};
const input=()=>({referrerName:'Synthetic Professional',referrerOrganization:'Synthetic Clinic',referrerEmail:'professional@example.com',referrerPhone:'5555550101',personName:'Synthetic River',contactName:'Synthetic Guardian',contactEmail:'recipient@example.com',service:'counseling',consentPath:'request_signature',authorityAttested:true,captchaToken:'fixture'});
const request=(key=crypto.randomUUID(),origin='https://auricwell.com')=>({ip:'127.0.0.1',get:name=>({'origin':origin,'idempotency-key':key,'user-agent':'Synthetic local test'})[name]});
const encryption={async encryptBuffer(bytes,{aad}){const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',syntheticKey,iv);cipher.setAAD(Buffer.from(aad));return {encryptedBuffer:Buffer.concat([cipher.update(bytes),cipher.final()]),encryptionIvB64:iv.toString('base64'),encryptionAuthTagB64:cipher.getAuthTag().toString('base64'),encryptionKeyId:'synthetic-kms',encryptionWrappedKeyB64:'Zml4dHVyZQ==',encryptionAlg:'AES-256-GCM'};},async decryptBuffer(value){const decipher=crypto.createDecipheriv('aes-256-gcm',syntheticKey,Buffer.from(value.encryptionIvB64,'base64'));decipher.setAAD(Buffer.from(value.aad));decipher.setAuthTag(Buffer.from(value.encryptionAuthTagB64,'base64'));return Buffer.concat([decipher.update(value.encryptedBuffer),decipher.final()]);}};
it('publishes the exact requested fax numbers and collects no clinical history before permission',()=>{
 expect(SECURE_REFERRAL_SITES.nlu.fax).toBe('719-750-0350');expect(()=>validateSecureReferral({...input(),briefRequest:'Clinical history before permission'})).toThrow();expect(()=>validateSecureReferral({...input(),dateOfBirth:'2010-01-01'})).toThrow();
});
describe.skipIf(!socket)('secure referral SQL lifecycle with encrypted synthetic fixtures',()=>{
 let admin,service,send,scan,queueScan,access,objects,pdfBytes;const database=`secure_referrals_${crypto.randomBytes(5).toString('hex')}`;
 beforeAll(async()=>{
  vi.stubEnv('CLIENT_PHI_ENCRYPTION_KEY_BASE64',Buffer.alloc(32,42).toString('base64'));vi.stubEnv('GUARDIAN_INTAKE_ENCRYPTION_KEY_BASE64',Buffer.alloc(32,43).toString('base64'));
  admin=await mysql.createConnection({socketPath:socket,user:'root',multipleStatements:true});await admin.query(`CREATE DATABASE ${database}`);state.pool=mysql.createPool({socketPath:socket,user:'root',database,multipleStatements:true});
  await state.pool.query(`CREATE TABLE users(id INT PRIMARY KEY);INSERT INTO users VALUES(40);CREATE TABLE agencies(id INT PRIMARY KEY,timezone VARCHAR(80));INSERT INTO agencies VALUES(1,'America/Denver'),(2,'America/New_York');`);
  await state.pool.query(await readFile(new URL('../../../../database/migrations/100_create_clients_table.sql',import.meta.url),'utf8'));
  await state.pool.query(`ALTER TABLE clients ADD contact_phone VARCHAR(40),ADD full_name VARCHAR(255),ADD date_of_birth DATE,ADD client_type VARCHAR(32),ADD client_type_transitioned_at DATETIME,ADD client_type_transitioned_by_user_id INT,ADD demographics_phi_enc JSON,ADD onboarding_docs_json JSON,ADD email VARCHAR(254),ADD referral_date DATE;
   CREATE TABLE support_tickets(id INT AUTO_INCREMENT PRIMARY KEY,school_organization_id INT,agency_id INT,created_by_user_id INT,created_by_source_key VARCHAR(64),subject TEXT,question TEXT,status VARCHAR(32),source_channel VARCHAR(32),topic VARCHAR(32),source_website_slug VARCHAR(64));
   CREATE TABLE referral_directory_entries(id INT AUTO_INCREMENT PRIMARY KEY,agency_id INT,name VARCHAR(200),organization_name VARCHAR(200),email VARCHAR(200),phone VARCHAR(40),created_by_user_id INT,approval_status VARCHAR(32),approved_by_user_id INT,approved_at DATETIME,is_active BOOLEAN DEFAULT TRUE);
   CREATE TABLE client_phi_documents(id INT AUTO_INCREMENT PRIMARY KEY,client_id INT,agency_id INT,school_organization_id INT,storage_path VARCHAR(255),original_name VARCHAR(255),document_title VARCHAR(255),document_type VARCHAR(64),mime_type VARCHAR(80),uploaded_by_user_id INT,is_encrypted BOOLEAN,encryption_key_id VARCHAR(255),encryption_wrapped_key TEXT,encryption_iv TEXT,encryption_auth_tag TEXT,encryption_alg VARCHAR(64),scan_status VARCHAR(20));
   CREATE TABLE phi_document_audit_logs(id INT AUTO_INCREMENT PRIMARY KEY,document_id INT,client_id INT,action VARCHAR(32),actor_user_id INT,metadata JSON);
   CREATE TABLE client_status_history(id INT AUTO_INCREMENT PRIMARY KEY,client_id INT,changed_by_user_id INT,field_changed VARCHAR(80),from_value TEXT,to_value TEXT NOT NULL,note TEXT);`);
  const links=(await readFile(new URL('../../../../database/migrations/1495_fax_intake_referral_links.sql',import.meta.url),'utf8')).match(/CREATE TABLE IF NOT EXISTS client_referral_links[\s\S]*?;/)[0];await state.pool.query(links);
  await state.pool.query(await readFile(new URL('../../../../database/migrations/552_create_client_guardian_intake_profiles.sql',import.meta.url),'utf8'));
  await state.pool.query(await readFile(new URL('../../../../database/migrations/1913_secure_referral_consent.sql',import.meta.url),'utf8'));
  const pdf=await PDFDocument.create();pdf.addPage();pdfBytes=Buffer.from(await pdf.save());
 });
 beforeEach(async()=>{
  for(const table of ['secure_referral_events','secure_referral_requests','client_referral_links','client_guardian_intake_profiles','phi_document_audit_logs','client_phi_documents','client_status_history','clients','support_tickets','referral_directory_entries'])await state.pool.query(`DELETE FROM ${table}`);
  await state.pool.query("INSERT INTO referral_directory_entries(id,agency_id,name,organization_name,email,approval_status,is_public_listing) VALUES(11,1,'Existing Professional','Other Clinic','existing@example.com','approved',TRUE),(12,2,'Other Agency Referrer','Other Clinic','other@example.com','approved',TRUE)");
  send=vi.fn(async()=>({state:'sent',reference:'synthetic-transport'}));scan=vi.fn(async()=>({status:'clean'}));queueScan=vi.fn(async()=>({queued:true}));access=vi.fn(async(userId,agencyId)=>{if(userId!==40||agencyId!==1)throw Object.assign(new Error('Intake access denied'),{status:403,safe:true});});objects=new Map();
  service=createSecureReferralService({db:state.pool,encryption,careConfig:async()=>({agency:{id:1,name:'Synthetic Practice'},services:[{key:'counseling',label:'Counseling'},{key:'tutoring',label:'Learning'},{key:'coaching',label:'Coaching'}],referralAvailable:true,captcha:{siteKey:'synthetic',enterprise:false}}),captcha:async()=>({ok:true,score:.9,action:'public_care_referral'}),access,send,scan,queueScan,now:()=>new Date('2026-12-02T20:00:00Z')});
 });
 afterAll(async()=>{await state.pool?.end();if(admin){await admin.query(`DROP DATABASE ${database}`);await admin.end();}vi.unstubAllEnvs();});
 const filingDeps=()=>({db:state.pool,service,encryption,pdf:async()=>pdfBytes,storage:{getGCSBucket:async()=>({file:path=>({save:async bytes=>objects.set(path,bytes),delete:async()=>objects.delete(path)})})}});
 const fileInput=(overrides={})=>({reviewed:true,permissionReviewed:true,verifiedFullName:'Synthetic River',verifiedDateOfBirth:'2010-01-01',contactKind:'guardian',entryId:11,confirmNewClient:true,...overrides});
 it('serves only the secure-flow configuration with the owner-provided fax number after its schema is ready',async()=>{
  const settings=await service.publicConfig('nlu',request());expect(settings).toMatchObject({referralAvailable:true,site:{fax:'719-750-0350'},consentVersion:REFERRAL_CONSENT_VERSION});expect(settings.attestationVersion).toBeUndefined();expect(settings.fax).toBeUndefined();
 });
 async function signedRequest(overrides={}){const receipt=await service.submit('itsco',{...input(),...overrides},request()),token=send.mock.calls[0][0].token,document=await service.review(token,request());await service.respond({token,reviewHash:document.reviewHash,consentVersion:REFERRAL_CONSENT_VERSION,decision:'accept',signerName:'Synthetic Guardian',signerKind:'guardian',dateOfBirth:'2010-01-01',authorityConfirmed:true,electronicSignatureAccepted:true,briefRequest:'Support finding a service'},request());return {receipt,token,document};}
 async function roiRequest(){return service.submit('itsco',{...input(),consentPath:'existing_roi',roiPdf:pdfBytes.toString('base64'),briefRequest:'Limited referral request'},request());}
 it('proves private-worker encryption, handler and automation audit using only temporary synthetic rows',async()=>{
  const proof=await verifyPrivateReferralScanner({db:state.pool,service,scan:async bytes=>{expect(bytes.toString()).toBe('Synthetic referral worker readiness check');return {status:'clean'};}});
  expect(proof).toMatchObject({referralHandlerPassed:true,actualKmsRoundTripPassed:true,persistentRowsWritten:0,temporaryFixtureRetired:true});
  expect((await state.pool.query('SELECT COUNT(*) n FROM secure_referral_requests'))[0][0].n).toBe(0);expect((await state.pool.query('SELECT COUNT(*) n FROM secure_referral_events'))[0][0].n).toBe(0);
 });
 it('blocks private-worker readiness on an incomplete scan without writing persistent rows',async()=>{
  await expect(verifyPrivateReferralScanner({db:state.pool,service,scan:async()=>({status:'pending'})})).rejects.toThrow();
  expect((await state.pool.query('SELECT COUNT(*) n FROM secure_referral_events'))[0][0].n).toBe(0);
 });
 it('encrypts the minimal pending request, sends only a private token to the delivery dependency, and creates no client or intake ticket',async()=>{
  const receipt=await service.submit('itsco',input(),request());expect(receipt).toMatchObject({status:'awaiting_signature',deliveryState:'sent'});expect(receipt.token).toBeUndefined();
  const [[row]]=await state.pool.query('SELECT * FROM secure_referral_requests');expect(row.payload_encrypted.toString()).not.toContain('Synthetic River');expect(row.token_digest.length).toBe(32);
  for(const table of ['clients','support_tickets']){const [[count]]=await state.pool.query(`SELECT COUNT(*) n FROM ${table}`);expect(count.n).toBe(0);}
  expect(send.mock.calls[0][0].token).toMatch(/^[a-f0-9]{64}$/);const [[event]]=await state.pool.query('SELECT actor_kind,actor_user_id FROM secure_referral_events');expect(event).toEqual({actor_kind:'public_referrer',actor_user_id:null});
 });
 it('reuses an identical retry without a second email and rejects changed answers under the same retry key',async()=>{
  const req=request(),a=await service.submit('itsco',input(),req),b=await service.submit('itsco',input(),req);expect(a.reference).toBe(b.reference);expect(send).toHaveBeenCalledOnce();
  await expect(service.submit('itsco',{...input(),personName:'Different Child'},req)).rejects.toHaveProperty('status',409);
 });
 it('does not reveal a client decision or care status to a referrer polling their original submission',async()=>{
  const req=request(),receipt=await service.submit('itsco',input(),req),token=send.mock.calls[0][0].token,document=await service.review(token,request());
  await service.respond({token,reviewHash:document.reviewHash,consentVersion:REFERRAL_CONSENT_VERSION,decision:'decline'},request());
  const repeated=await service.submit('itsco',input(),req);expect(repeated).toMatchObject({reference:receipt.reference,status:'awaiting_signature'});expect(repeated.clientId).toBeUndefined();expect(send).toHaveBeenCalledOnce();
 });
 it('rejects untrusted origins, forged tokens, old consent text and replay without creating duplicate intake work',async()=>{
  await expect(service.submit('itsco',input(),request(crypto.randomUUID(),'https://untrusted.example'))).rejects.toHaveProperty('status',403);
  await expect(service.review('a'.repeat(64),request())).rejects.toHaveProperty('status',410);
  const {receipt,token}=await signedRequest();await expect(service.review(token,request())).rejects.toHaveProperty('status',410);
  const [[ticket]]=await state.pool.query('SELECT COUNT(*) n FROM support_tickets');expect(ticket.n).toBe(1);
  const record=await service.read(receipt.reference,staff);expect(record).toMatchObject({status:'permission_review',answers:{dateOfBirth:'2010-01-01'},signature:{signerKind:'guardian',consentVersion:REFERRAL_CONSENT_VERSION}});
 });
 it('requires the current review and explicit electronic signature, then allows decline without intake',async()=>{
  const receipt=await service.submit('itsco',input(),request()),token=send.mock.calls[0][0].token,document=await service.review(token,request());
  await expect(service.respond({token,reviewHash:'stale',consentVersion:REFERRAL_CONSENT_VERSION,decision:'accept'},request())).rejects.toHaveProperty('status',409);
  await expect(service.respond({token,reviewHash:document.reviewHash,consentVersion:REFERRAL_CONSENT_VERSION,decision:'accept',signerName:'Synthetic',dateOfBirth:'2010-01-01',signerKind:'guardian'},request())).rejects.toHaveProperty('status',400);
  await service.respond({token,reviewHash:document.reviewHash,consentVersion:REFERRAL_CONSENT_VERSION,decision:'decline'},request());expect((await service.read(receipt.reference,staff)).status).toBe('declined');
  const [[count]]=await state.pool.query('SELECT COUNT(*) n FROM support_tickets');expect(count.n).toBe(0);
 });
 it('expires an unsigned request without removing the audit evidence',async()=>{
  const receipt=await service.submit('itsco',input(),request()),token=send.mock.calls[0][0].token;await state.pool.execute('UPDATE secure_referral_requests SET expires_at=? WHERE id=?',['2026-12-01',receipt.reference]);
  await expect(service.review(token,request())).rejects.toHaveProperty('status',410);expect((await service.read(receipt.reference,staff)).reference).toBe(receipt.reference);
 });
 it('blocks a signed permission that expired before intake filing',async()=>{
  const {receipt}=await signedRequest();await state.pool.execute('UPDATE secure_referral_requests SET expires_at=? WHERE id=?',['2020-01-01',receipt.reference]);await expect(fileSecureReferral(receipt.reference,fileInput(),staff,filingDeps())).rejects.toHaveProperty('status',409);
 });
 it('holds uploaded ROI privately until local scanning and staff review, with no email or automatic client',async()=>{
  const receipt=await roiRequest();expect(receipt.status).toBe('roi_review');expect(send).not.toHaveBeenCalled();
  const record=await service.read(receipt.reference,staff);expect(record.answers.roiPdf).toBeUndefined();expect(record.answers.roiScan).toBe('pending');
  await expect(service.roi(receipt.reference,staff)).rejects.toHaveProperty('status',409);await expect(fileSecureReferral(receipt.reference,fileInput(),staff,filingDeps())).rejects.toHaveProperty('status',409);
  await service.scanRoi(receipt.reference,staff);expect(await service.roi(receipt.reference,staff)).toEqual(pdfBytes);
  const [[count]]=await state.pool.query('SELECT COUNT(*) n FROM clients');expect(count.n).toBe(0);
 });
 it('keeps an infected or incomplete ROI blocked and rejects another agency or staff identity',async()=>{
  const receipt=await roiRequest();scan.mockResolvedValue({status:'infected'});await service.scanRoi(receipt.reference,staff);await expect(service.roi(receipt.reference,staff)).rejects.toHaveProperty('status',409);
  await expect(service.read(receipt.reference,{...staff,scopedAgencyId:2})).rejects.toHaveProperty('status',403);await expect(service.read(receipt.reference,{...staff,id:41})).rejects.toHaveProperty('status',403);
 });
 it('queues only a marker for the private scanner and records its actual automation identity on completion',async()=>{
  const receipt=await roiRequest();scan.mockResolvedValue({status:'pending'});await service.scanRoi(receipt.reference,staff);expect(queueScan).toHaveBeenCalledOnce();const queued=queueScan.mock.calls[0][0];expect(Object.keys(queued).sort()).toEqual(['id','marker']);
  await service.scanRoi(receipt.reference,staff);expect(queueScan).toHaveBeenCalledOnce();
  const result=await scanPrivateReferralRoi(queued,{db:state.pool,service,scan:async bytes=>{expect(bytes).toEqual(pdfBytes);return {status:'clean'};}});expect(result.status).toBe('clean');expect((await service.read(receipt.reference,staff)).answers.roiScan).toBe('clean');
  const [[audit]]=await state.pool.query("SELECT actor_kind,actor_user_id FROM secure_referral_events WHERE event_type='roi_scanned'");expect(audit).toEqual({actor_kind:'private_scanner',actor_user_id:null});
 });
 it('creates a prospective chart, retains guardian evidence without access grants and privately tracks the referrer',async()=>{
  const {receipt}=await signedRequest(),result=await fileSecureReferral(receipt.reference,fileInput({entryId:null,createPrivateReferrer:true}),staff,filingDeps()).catch(error=>{throw error.cause||error;});
  const [[client]]=await state.pool.execute('SELECT * FROM clients WHERE id=?',[result.clientId]);expect(client).toMatchObject({status:'PENDING_REVIEW',source:'DIGITAL_FORM',client_type:'clinical',full_name:'Synthetic River',email:null});expect(client.initials.length).toBeLessThanOrEqual(10);
  const [[guardian]]=await state.pool.query('SELECT * FROM client_guardian_intake_profiles');expect(JSON.parse(decryptGuardianIntake({ciphertextB64:guardian.profile_encrypted,ivB64:guardian.encryption_iv_b64,authTagB64:guardian.encryption_auth_tag_b64,keyId:guardian.encryption_key_id})).email).toBe('recipient@example.com');
  const [[entry]]=await state.pool.execute('SELECT is_public_listing,email FROM referral_directory_entries WHERE id=?',[result.entryId]);expect(entry).toEqual({is_public_listing:0,email:'professional@example.com'});
  const [[link]]=await state.pool.query('SELECT * FROM client_referral_links');expect(link).toMatchObject({client_id:result.clientId,entry_id:result.entryId,direction:'incoming'});expect(objects.size).toBe(1);
  expect((await fileSecureReferral(receipt.reference,fileInput(),staff,filingDeps())).reused).toBe(true);
 });
 it.each([['tutoring','learning'],['coaching','basic_nonclinical'],['not_sure','basic_nonclinical']])('files %s in the correct prospective category %s',async(serviceKind,clientType)=>{
  const {receipt}=await signedRequest({service:serviceKind}),result=await fileSecureReferral(receipt.reference,fileInput(),staff,filingDeps());const [[client]]=await state.pool.execute('SELECT status,client_type FROM clients WHERE id=?',[result.clientId]);expect(client).toEqual({status:'PENDING_REVIEW',client_type:clientType});
 });
 it('blocks duplicate chart creation, then links the verified existing chart without overwriting its care',async()=>{
  const {receipt}=await signedRequest();await state.pool.query("INSERT INTO clients(id,organization_id,agency_id,initials,status,submission_date,source,full_name,date_of_birth) VALUES(21,1,1,'SynRiv','ACTIVE','2025-01-01','ADMIN_CREATED','Synthetic River','2010-01-01')");
  await expect(fileSecureReferral(receipt.reference,fileInput(),staff,filingDeps())).rejects.toHaveProperty('status',409);
  const result=await fileSecureReferral(receipt.reference,fileInput({clientId:21}),staff,filingDeps());expect(result.clientId).toBe(21);const [[client]]=await state.pool.query('SELECT status FROM clients WHERE id=21');expect(client.status).toBe('ACTIVE');
 });
 it.each([['River, Synthetic','SynRiv'],['SynRiv','SynRiv']])('blocks duplicate creation for the legacy/name variant %s with the same birth date',async(name,initials)=>{
  const {receipt}=await signedRequest();await state.pool.execute("INSERT INTO clients(organization_id,agency_id,initials,status,submission_date,source,full_name,date_of_birth) VALUES(1,1,?,'ACTIVE','2025-01-01','ADMIN_CREATED',?,'2010-01-01')",[initials,name]);
  await expect(fileSecureReferral(receipt.reference,fileInput(),staff,filingDeps())).rejects.toHaveProperty('status',409);const [[count]]=await state.pool.query('SELECT COUNT(*) n FROM clients');expect(count.n).toBe(1);
 });
 it('rolls back client, referrer and file links on a late SQL failure and removes only its uncommitted objects',async()=>{
  const {receipt}=await signedRequest();await state.pool.query("CREATE TRIGGER fail_referral_link BEFORE INSERT ON client_referral_links FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Synthetic late failure'");
  try{await expect(fileSecureReferral(receipt.reference,fileInput({createPrivateReferrer:true,entryId:null}),staff,filingDeps())).rejects.toMatchObject({status:503,cause:{message:expect.stringContaining('Synthetic late failure')}});}finally{await state.pool.query('DROP TRIGGER fail_referral_link');}
  expect(objects.size).toBe(0);const [[clients]]=await state.pool.query('SELECT COUNT(*) n FROM clients');expect(clients.n).toBe(0);expect((await service.read(receipt.reference,staff)).status).toBe('permission_review');const [[entries]]=await state.pool.query('SELECT COUNT(*) n FROM referral_directory_entries');expect(entries.n).toBe(2);
 });
 it('does not resend a transport outcome that is uncertain',async()=>{
  send.mockRejectedValue(Error('Synthetic ambiguous transport'));const receipt=await service.submit('itsco',input(),request());expect(receipt.deliveryState).toBe('unknown');await expect(service.resend(receipt.reference,staff)).rejects.toHaveProperty('status',409);expect(send).toHaveBeenCalledOnce();
 });
});
