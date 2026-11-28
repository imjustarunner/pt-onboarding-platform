// Synthetic-only SQL fixture; cloud encryption, CAPTCHA and directory reads are controlled.
import { beforeAll, afterAll, expect, it, vi } from 'vitest';
import mysql from 'mysql2/promise';
import crypto from 'node:crypto';
import { readFile } from 'node:fs/promises';
if (process.env.PUBLIC_CARE_MYSQL_TEST !== 'local-disposable') throw new Error('Use a disposable MySQL on 127.0.0.1:33347.');
Object.assign(process.env, { SKIP_DB_CONNECT:'1', SKIP_CLINICAL_DB_CONNECT:'1', DB_HOST:'127.0.0.1', DB_PORT:'33347', DB_NAME:'public_care_test', DB_USER:'public_care_test', DB_PASSWORD:'synthetic-public-care-only' });
const fixture=vi.hoisted(()=>({pool:null,configured:true,captcha:{ok:true,score:0.9,action:'public_care_referral'}}));
vi.mock('../../config/config.js',()=>({default:{nodeEnv:'production',recaptcha:{siteKey:'synthetic',secretKey:'synthetic',minScore:0.5}}}));
vi.mock('../../models/Agency.model.js',()=>({default:{findById:async id=>{const [[row]]=await fixture.pool.execute('SELECT * FROM agencies WHERE id=?',[id]);return row;}}}));
vi.mock('../adaptiveIntake.service.js',()=>({getPublicCareEnrollmentCatalog:async slug=>{
 const [[agency]]=await fixture.pool.execute('SELECT * FROM agencies WHERE slug=? AND is_active=1',[slug]);
 return agency?{agency,intakeServices:[{serviceType:'counseling',displayName:'Counseling'}]}:null;
}}));
vi.mock('../documentEncryption.service.js',()=>({default:{isConfigured:()=>fixture.configured,
 encryptBuffer:async(buffer,{aad})=>{const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',Buffer.alloc(32,9),iv);cipher.setAAD(Buffer.from(aad));return {encryptedBuffer:Buffer.concat([cipher.update(buffer),cipher.final()]),iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64')};},
 decryptBuffer:async({encryptedBuffer,iv,tag,aad})=>{const cipher=crypto.createDecipheriv('aes-256-gcm',Buffer.alloc(32,9),Buffer.from(iv,'base64'));cipher.setAAD(Buffer.from(aad));cipher.setAuthTag(Buffer.from(tag,'base64'));return Buffer.concat([cipher.update(encryptedBuffer),cipher.final()]);}
}}));
vi.mock('../captcha.service.js',()=>({verifyRecaptchaV3:async()=>fixture.captcha}));
vi.mock('../faxReferralPolicy.js',()=>({faxReferralRoutes:()=>new Map()}));
vi.mock('../faxIntake.service.js',()=>({assertInboundFaxIntakeAccess:async(userId,agencyId)=>{
 const [[grant]]=await fixture.pool.execute('SELECT user_id FROM user_agencies WHERE user_id=? AND agency_id=?',[userId,agencyId]);
 if(!grant)throw Object.assign(new Error('Synthetic agency access denied'),{status:403});
}}));
let admin,service;
const migration=()=>readFile(new URL('../../../../database/migrations/1887_public_care_referrals.sql',import.meta.url),'utf8');
const payload=()=>({referrerName:'Synthetic Referrer',referrerRole:'self',referrerEmail:'synthetic@example.invalid',personName:'Synthetic Person',service:'counseling',contactPermission:'contact_referrer_first',authorityAttested:true,reviewAttested:true,attestationVersion:'2026-11-28',captchaToken:'synthetic'});
const request=(key,slug='itsco')=>({get:name=>({'idempotency-key':key,origin:slug==='nlu'?'https://nextleveluplcc.com':'https://www.itsco.health','user-agent':'Synthetic release test'})[name]});
async function reset(){await admin.query('DELETE FROM public_care_referral_access;DELETE FROM public_care_referrals;DELETE FROM support_tickets');}
beforeAll(async()=>{
 admin=await mysql.createConnection({host:'127.0.0.1',port:33347,user:'root',password:'',multipleStatements:true});
 await admin.query("CREATE DATABASE public_care_test CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;CREATE USER 'public_care_test'@'localhost' IDENTIFIED BY 'synthetic-public-care-only';GRANT ALL ON public_care_test.* TO 'public_care_test'@'localhost';USE public_care_test");
 await admin.query(`CREATE TABLE agencies(id INT PRIMARY KEY,name VARCHAR(100),slug VARCHAR(64),is_active BOOLEAN,is_archived BOOLEAN,organization_type VARCHAR(40));
 CREATE TABLE users(id INT PRIMARY KEY);CREATE TABLE user_agencies(user_id INT,agency_id INT);
 CREATE TABLE agency_public_service_types(agency_id INT,service_type VARCHAR(40),display_name VARCHAR(80),intro_blurb TEXT,is_enabled BOOLEAN,sort_order INT);
 CREATE TABLE support_tickets(id INT AUTO_INCREMENT PRIMARY KEY,school_organization_id INT,agency_id INT,created_by_user_id INT NULL,created_by_source_key VARCHAR(64),subject VARCHAR(255),question TEXT,status VARCHAR(24),source_channel VARCHAR(24),topic VARCHAR(40),source_website_slug VARCHAR(80));
 INSERT INTO agencies VALUES(11,'Synthetic ITSCO','itsco',1,0,'agency'),(12,'Synthetic NLU','nlu',1,0,'agency');
 INSERT INTO users VALUES(7),(8);INSERT INTO user_agencies VALUES(7,11),(8,12);
 INSERT INTO agency_public_service_types VALUES(11,'counseling','Counseling','',1,1),(12,'counseling','Counseling','',1,1);`);
 await admin.query(await migration());
 fixture.pool=(await import('../../config/database.js')).default;
 service=await import('../publicCareReferral.service.js');
});
afterAll(async()=>{if(fixture.pool)await fixture.pool.end();if(admin){await admin.query("DROP DATABASE IF EXISTS public_care_test;DROP USER IF EXISTS 'public_care_test'@'localhost'");await admin.end();}});
it('applies the actual migration twice and preserves four foreign keys',async()=>{
 await admin.query(await migration());const [[row]]=await admin.query("SELECT COUNT(*) n FROM information_schema.key_column_usage WHERE table_schema=DATABASE() AND table_name IN ('public_care_referrals','public_care_referral_access') AND referenced_table_name IS NOT NULL");expect(row.n).toBe(4);
});
it('concurrent identical submissions produce one encrypted referral and one metadata-only ticket',async()=>{
 await reset();const key=crypto.randomUUID();const receipts=await Promise.all(Array.from({length:6},()=>service.submitPublicCareReferral('itsco',payload(),request(key))));
 expect(new Set(receipts.map(r=>r.reference)).size).toBe(1);const [[row]]=await admin.query('SELECT COUNT(*) n FROM public_care_referrals');expect(row.n).toBe(1);
 const [[ticket]]=await admin.query('SELECT * FROM support_tickets');expect(ticket.created_by_user_id).toBeNull();expect(ticket.created_by_source_key).toBe('public_care_referral');expect(JSON.stringify(ticket)).not.toContain('Synthetic');
 const [[stored]]=await admin.query('SELECT payload_encrypted FROM public_care_referrals');expect(stored.payload_encrypted.toString()).not.toContain('Synthetic Person');
 await expect(service.submitPublicCareReferral('itsco',{...payload(),personName:'Different answers'},request(key))).rejects.toMatchObject({status:409});
});
it('a failed ticket write rolls back the referral without returning a receipt',async()=>{
 await reset();await admin.query("CREATE TRIGGER reject_synthetic_ticket BEFORE INSERT ON support_tickets FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='synthetic ticket failure'");
 try{await expect(service.submitPublicCareReferral('itsco',payload(),request(crypto.randomUUID()))).rejects.toThrow('synthetic ticket failure');}finally{await admin.query('DROP TRIGGER reject_synthetic_ticket');}
 const [[row]]=await admin.query('SELECT COUNT(*) n FROM public_care_referrals');expect(row.n).toBe(0);
});
it('retry keys are agency-scoped and cannot authorize a cross-agency private read',async()=>{
 await reset();const key=crypto.randomUUID(),a=await service.submitPublicCareReferral('itsco',payload(),request(key)),b=await service.submitPublicCareReferral('nlu',payload(),request(key,'nlu'));
 expect(a.reference).not.toBe(b.reference);await expect(service.readPublicCareReferral('nlu',b.reference,7)).rejects.toMatchObject({status:403});await expect(service.readPublicCareReferral('itsco',b.reference,7)).rejects.toMatchObject({status:404});
 const [[row]]=await admin.query('SELECT COUNT(*) n FROM public_care_referral_access');expect(row.n).toBe(0);
});
it('private reads append audit rows; an audit failure withholds the decrypted response',async()=>{
 await reset();const receipt=await service.submitPublicCareReferral('itsco',payload(),request(crypto.randomUUID()));
 for(let n=0;n<2;n++)expect((await service.readPublicCareReferral('itsco',receipt.reference,7)).answers.personName).toBe('Synthetic Person');
 await admin.query("CREATE TRIGGER reject_synthetic_audit BEFORE INSERT ON public_care_referral_access FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='synthetic audit failure'");
 try{await expect(service.readPublicCareReferral('itsco',receipt.reference,7)).rejects.toThrow('synthetic audit failure');}finally{await admin.query('DROP TRIGGER reject_synthetic_audit');}
 const [[row]]=await admin.query('SELECT COUNT(*) n FROM public_care_referral_access');expect(row.n).toBe(2);
});
it('changing the encrypted row agency binding prevents decryption',async()=>{
 await reset();const receipt=await service.submitPublicCareReferral('itsco',payload(),request(crypto.randomUUID()));await admin.execute("UPDATE public_care_referrals SET agency_id=12,website_slug='nlu' WHERE id=?",[receipt.reference]);
 await expect(service.readPublicCareReferral('nlu',receipt.reference,8)).rejects.toThrow();const [[row]]=await admin.query('SELECT COUNT(*) n FROM public_care_referral_access');expect(row.n).toBe(0);
});
it('missing encryption, failed CAPTCHA and missing schema fail closed',async()=>{
 await reset();fixture.configured=false;expect((await service.getPublicCareConfig('itsco')).referralAvailable).toBe(false);
 await expect(service.submitPublicCareReferral('itsco',payload(),request(crypto.randomUUID()))).rejects.toMatchObject({status:503});fixture.configured=true;
 fixture.captcha={ok:false};await expect(service.submitPublicCareReferral('itsco',payload(),request(crypto.randomUUID()))).rejects.toMatchObject({status:400});fixture.captcha={ok:true,score:0.9,action:'public_care_referral'};
 await admin.query('RENAME TABLE public_care_referrals TO synthetic_unavailable_referrals');try{expect((await service.getPublicCareConfig('itsco')).referralAvailable).toBe(false);}finally{await admin.query('RENAME TABLE synthetic_unavailable_referrals TO public_care_referrals');}
 const [[row]]=await admin.query('SELECT COUNT(*) n FROM public_care_referrals');expect(row.n).toBe(0);
});
