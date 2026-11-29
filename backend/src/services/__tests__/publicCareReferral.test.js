import {beforeEach,describe,expect,it,vi} from 'vitest';
const m=vi.hoisted(()=>({execute:vi.fn(),connection:vi.fn(),catalog:vi.fn(),agency:vi.fn(),configured:vi.fn(),encrypt:vi.fn(),decrypt:vi.fn(),captcha:vi.fn(),fax:vi.fn(),access:vi.fn(),config:{nodeEnv:'production',recaptcha:{siteKey:'test-site',secretKey:'test-secret',minScore:0.5}}}));
vi.mock('../../config/database.js',()=>({default:{execute:m.execute,getConnection:m.connection}}));
vi.mock('../../config/config.js',()=>({default:m.config}));
vi.mock('../../models/Agency.model.js',()=>({default:{findById:m.agency}}));
vi.mock('../adaptiveIntake.service.js',()=>({getPublicCareEnrollmentCatalog:m.catalog}));
vi.mock('../documentEncryption.service.js',()=>({default:{isConfigured:m.configured,encryptBuffer:m.encrypt,decryptBuffer:m.decrypt}}));
vi.mock('../captcha.service.js',()=>({verifyRecaptchaV3:m.captcha}));
vi.mock('../faxReferralPolicy.js',()=>({faxReferralRoutes:m.fax}));
vi.mock('../faxIntake.service.js',()=>({assertInboundFaxIntakeAccess:m.access}));
import {getPublicCareConfig,submitPublicCareReferral,readPublicCareReferral,validatePublicReferral,REFERRAL_ATTESTATION_VERSION,REFERRAL_ATTESTATIONS} from '../publicCareReferral.service.js';
const id='00000000-0000-4000-8000-000000000010',key='00000000-0000-4000-8000-000000000011';
const input=()=>({referrerName:'Synthetic Referrer',referrerRole:'care_professional',referrerEmail:'referrer@example.com',personName:'Synthetic Person',service:'counseling',contactPermission:'contact_referrer_first',briefRequest:'Help finding a service.',authorityAttested:true,reviewAttested:true,attestationVersion:REFERRAL_ATTESTATION_VERSION,captchaToken:'mock-proof'});
const request=(origin='https://www.itsco.health',retryKey=key)=>({ip:'127.0.0.1',get:name=>({'origin':origin,'idempotency-key':retryKey,'user-agent':'synthetic-unit-test'})[name]});
let db;
beforeEach(()=>{
 vi.resetAllMocks();
 m.config.nodeEnv='production';m.config.recaptcha={siteKey:'test-site',secretKey:'test-secret',minScore:0.5};
 m.catalog.mockResolvedValue({agency:{id:11,name:'Synthetic Practice',slug:'itsco'},intakeServices:[{serviceType:'counseling',displayName:'Counseling'}]});
 m.agency.mockResolvedValue({id:11,slug:'itsco',is_active:1,is_archived:0,organization_type:'agency'});
 m.execute.mockImplementation(async sql=>sql.startsWith('SELECT service_type')?[[{service_type:'counseling',display_name:'Counseling'},{service_type:'evaluation',display_name:'Evaluations'}]]:[[]]);
 m.configured.mockReturnValue(true);m.fax.mockReturnValue(new Map([['+17194318895','itsco'],['+17197500350','nlu']]));
 m.captcha.mockResolvedValue({ok:true,score:0.9,action:'public_care_referral'});
 m.encrypt.mockResolvedValue({encryptedBuffer:Buffer.from('opaque-ciphertext'),encryptionKeyId:'kms-test-key',encryptionWrappedKeyB64:'mock-wrapped-key',encryptionIvB64:'mock-iv',encryptionAuthTagB64:'mock-tag',encryptionAlg:'AES-256-GCM'});
 db={execute:vi.fn(async sql=>sql.startsWith('INSERT INTO support_tickets')?[{insertId:90}]:[{}]),beginTransaction:vi.fn(),commit:vi.fn(),rollback:vi.fn(),release:vi.fn()};
 m.connection.mockResolvedValue(db);m.access.mockResolvedValue();
});
describe('public referral validation',()=>{
 it('retains only bounded referral fields and ignores forged context/actor fields',()=>{
  const result=validatePublicReferral({...input(),agencyId:999,actorId:1,created_by_user_id:1,privateNotes:'not accepted'});
  expect(result).toMatchObject({personName:'Synthetic Person',authorityAttested:true});
  expect(result).not.toHaveProperty('agencyId');expect(result).not.toHaveProperty('actorId');expect(result).not.toHaveProperty('captchaToken');expect(result).not.toHaveProperty('privateNotes');
 });
 it.each([{authorityAttested:false},{reviewAttested:'true'},{contactPermission:''},{referrerRole:'admin'},{personName:''},{briefRequest:'x'.repeat(1001)},{referrerEmail:'broken'},{referrerEmail:'',referrerPhone:''},{contactPhone:'12'},{dateOfBirth:'2026-02-31'},{dateOfBirth:'2999-01-01'}])('rejects invalid fields %j',change=>expect(()=>validatePublicReferral({...input(),...change})).toThrow());
 it('accepts a date-only DOB, callback-only referrer and unverified-contact instruction',()=>expect(validatePublicReferral({...input(),referrerEmail:'',referrerPhone:'719-555-0100',dateOfBirth:'2000-02-29'})).toMatchObject({dateOfBirth:'2000-02-29',contactPermission:'contact_referrer_first'}));
 it('requires the exact attestation version instead of silently updating an old acceptance',()=>expect(()=>validatePublicReferral({...input(),attestationVersion:'old'})).toThrow(expect.objectContaining({status:409})));
});
describe('website availability and service paths',()=>{
 it('unions actual intake paths with all published service types and exposes only its own configured fax',async()=>{
  const value=await getPublicCareConfig('itsco');
  expect(value.services).toEqual([{key:'counseling',label:'Counseling',description:'',enrollPath:'/join/itsco/counseling'},{key:'evaluation',label:'Evaluations',description:'',enrollPath:null}]);
  expect(value).toMatchObject({referralAvailable:true,fax:{number:'+17194318895',hipaaProtected:true},attestationVersion:REFERRAL_ATTESTATION_VERSION});
  expect(JSON.stringify(value)).not.toContain('test-secret');expect(value.attestations).toEqual(REFERRAL_ATTESTATIONS);
 });
 it('recognizes clinical agencies as well as coaching and learning organizations',async()=>{
  for(const organization_type of ['clinical','life_coach','learning']){m.agency.mockResolvedValue({id:11,slug:'itsco',is_active:1,organization_type});expect((await getPublicCareConfig('itsco')).agency.id).toBe(11);}
 });
 it.each(['itsco','nlu','tisi','rise','mh4kidz','kimi'])('gives %s its own catalog lookup',async slug=>{await getPublicCareConfig(slug);expect(m.catalog).toHaveBeenCalledWith(slug);});
 it('does not substitute a platform support tenant when the native agency is absent',async()=>{m.catalog.mockResolvedValue(null);expect(await getPublicCareConfig('rise')).toMatchObject({agency:null,services:[],fax:null,referralAvailable:false});expect(m.agency).not.toHaveBeenCalled();expect(m.execute).not.toHaveBeenCalled();});
 it.each([{is_active:0},{is_archived:1},{organization_type:'school'}])('does not expose inactive/archived/non-care organization %j',async change=>{m.agency.mockResolvedValue({id:11,is_active:1,organization_type:'agency',...change});expect(await getPublicCareConfig('itsco')).toMatchObject({agency:null,referralAvailable:false,fax:null});});
 it('does not expose a fax until the protected fax policy reports readiness',async()=>{m.fax.mockReturnValue(new Map());expect((await getPublicCareConfig('itsco')).fax).toBeNull();});
 it('fails closed if encryption, captcha or the new schema is unavailable',async()=>{
  m.configured.mockReturnValue(false);expect((await getPublicCareConfig('itsco')).referralAvailable).toBe(false);
  m.configured.mockReturnValue(true);m.config.recaptcha.siteKey='';expect((await getPublicCareConfig('itsco')).referralAvailable).toBe(false);
  m.config.recaptcha.siteKey='test-site';m.execute.mockImplementation(async sql=>{if(sql.includes('public_care_referrals'))throw Error('missing table');return [[]];});expect((await getPublicCareConfig('itsco')).referralAvailable).toBe(false);
 });
 it('rejects unsupported website slugs',async()=>{await expect(getPublicCareConfig('ptco')).rejects.toMatchObject({status:404});expect(m.catalog).not.toHaveBeenCalled();});
});
describe('encrypted and idempotent intake',()=>{
 it('stores encrypted answers and immutable attestation evidence with a metadata-only staff ticket',async()=>{
  const result=await submitPublicCareReferral('itsco',{...input(),agencyId:900,actorId:1},request());
  expect(result).toMatchObject({ok:true,status:'received'});expect(result).not.toHaveProperty('answers');
  const [buffer,options]=m.encrypt.mock.calls[0],encrypted=JSON.parse(buffer.toString());
  expect(encrypted).toMatchObject({answers:{personName:'Synthetic Person'},attestations:REFERRAL_ATTESTATIONS,submitterKind:'public_visitor'});
  expect(JSON.parse(options.aad)).toEqual({purpose:'public_care_referral',id:result.reference,agencyId:11,website:'itsco'});
  const insert=db.execute.mock.calls.find(([sql])=>sql.startsWith('INSERT INTO public_care_referrals'));
  expect(insert[1][1]).toBe(11);expect(insert[1][4].toString()).toBe('opaque-ciphertext');
  const ticket=db.execute.mock.calls.filter(([sql])=>sql.includes('support_tickets'));
  expect(JSON.stringify(ticket)).not.toContain('Synthetic');expect(JSON.stringify(ticket)).not.toContain('referrer@example.com');expect(ticket[0][0]).toContain("NULL,'public_care_referral'");expect(ticket[0][1]).toEqual([11,11,'itsco']);
  expect(db.commit).toHaveBeenCalledOnce();expect(db.release).toHaveBeenCalledOnce();expect(db.rollback).not.toHaveBeenCalled();
 });
 it.each(['https://nextleveluplcc.com','http://itsco.health','https://itsco.health.attacker.example','https://localhost',''])('rejects a foreign/unsecured origin %s before any storage',async origin=>{await expect(submitPublicCareReferral('itsco',input(),request(origin))).rejects.toMatchObject({status:403});expect(m.encrypt).not.toHaveBeenCalled();});
 it('rejects a service belonging to another agency',async()=>{await expect(submitPublicCareReferral('itsco',{...input(),service:'tutoring'},request())).rejects.toMatchObject({status:400});expect(m.captcha).not.toHaveBeenCalled();});
 it.each([{ok:false},{ok:true,score:0.2,action:'public_care_referral'},{ok:true,score:0.9,action:'wrong'},{ok:true,score:null,action:'public_care_referral'}])('requires a valid CAPTCHA action and score %j',async value=>{m.captcha.mockResolvedValue(value);await expect(submitPublicCareReferral('itsco',input(),request())).rejects.toMatchObject({status:400});expect(m.connection).not.toHaveBeenCalled();});
 it('rejects honeypots and absent retry keys',async()=>{await expect(submitPublicCareReferral('itsco',{...input(),websiteTrap:'bot'},request())).rejects.toMatchObject({status:400});await expect(submitPublicCareReferral('itsco',input(),request('https://itsco.health',''))).rejects.toMatchObject({status:400});expect(m.connection).not.toHaveBeenCalled();});
 it('does not create a plaintext fallback or a ticket when encryption fails',async()=>{m.encrypt.mockRejectedValue(Error('KMS unavailable'));await expect(submitPublicCareReferral('itsco',input(),request())).rejects.toThrow('KMS unavailable');expect(m.connection).not.toHaveBeenCalled();});
 it('returns no receipt and rolls back when the ticket transaction fails',async()=>{db.execute.mockRejectedValue(Error('database failure'));await expect(submitPublicCareReferral('itsco',input(),request())).rejects.toThrow('database failure');expect(db.rollback).toHaveBeenCalledOnce();expect(db.commit).not.toHaveBeenCalled();expect(db.release).toHaveBeenCalledOnce();});
 it('returns the existing receipt after an uncertain response without duplicating a ticket',async()=>{
  m.execute.mockImplementation(async sql=>sql.includes('idempotency_digest=?')?[[{id,agency_id:11,website_slug:'itsco',payload_encrypted:Buffer.from('opaque'),encryption_metadata:{}}]]:[[]]);
  m.decrypt.mockResolvedValue(Buffer.from(JSON.stringify({answers:validatePublicReferral(input())})));
  expect(await submitPublicCareReferral('itsco',input(),request())).toEqual({ok:true,reference:id,status:'received'});expect(m.connection).not.toHaveBeenCalled();
 });
 it('rejects reuse of a receipt key with changed answers',async()=>{
  m.execute.mockImplementation(async sql=>sql.includes('idempotency_digest=?')?[[{id,agency_id:11,website_slug:'itsco',payload_encrypted:Buffer.from('opaque'),encryption_metadata:{}}]]:[[]]);
  m.decrypt.mockResolvedValue(Buffer.from(JSON.stringify({answers:validatePublicReferral(input())})));
  await expect(submitPublicCareReferral('itsco',{...input(),personName:'Different Person'},request())).rejects.toMatchObject({status:409});expect(m.connection).not.toHaveBeenCalled();
 });
 it('recovers a simultaneous duplicate only after rolling back the losing transaction',async()=>{
  let lookups=0;m.execute.mockImplementation(async sql=>sql.includes('idempotency_digest=?')?(++lookups===1?[[]]:[[{id,agency_id:11,website_slug:'itsco',payload_encrypted:Buffer.from('opaque'),encryption_metadata:{}}]]):[[]]);
  db.execute.mockRejectedValue(Object.assign(Error('duplicate'),{code:'ER_DUP_ENTRY'}));m.decrypt.mockResolvedValue(Buffer.from(JSON.stringify({answers:validatePublicReferral(input())})));
  expect((await submitPublicCareReferral('itsco',input(),request())).reference).toBe(id);expect(db.rollback).toHaveBeenCalledOnce();expect(db.commit).not.toHaveBeenCalled();
 });
});
describe('private staff review',()=>{
 const row=()=>({id,agency_id:11,website_slug:'itsco',payload_encrypted:Buffer.from('opaque'),encryption_metadata:{},ticket_id:90});
 it('requires agency intake authorization before querying or decrypting a referral',async()=>{m.access.mockRejectedValue(Object.assign(Error('denied'),{safe:true,status:403}));await expect(readPublicCareReferral('itsco',id,19)).rejects.toMatchObject({status:403});expect(m.decrypt).not.toHaveBeenCalled();expect(m.execute.mock.calls.some(([sql])=>sql==='SELECT * FROM public_care_referrals WHERE id=? AND agency_id=? AND website_slug=?')).toBe(false);});
 it('scopes the record by agency AND website, then records access before returning it',async()=>{
  m.execute.mockImplementation(async sql=>sql.startsWith('SELECT * FROM public_care_referrals')?[[row()]]:[[]]);m.decrypt.mockResolvedValue(Buffer.from(JSON.stringify({answers:validatePublicReferral(input()),attestations:REFERRAL_ATTESTATIONS})));
  expect((await readPublicCareReferral('itsco',id,19)).answers.personName).toBe('Synthetic Person');
  expect(m.execute).toHaveBeenCalledWith('SELECT * FROM public_care_referrals WHERE id=? AND agency_id=? AND website_slug=?',[id,11,'itsco']);expect(m.access).toHaveBeenCalledWith(19,11);
  expect(m.execute).toHaveBeenCalledWith('INSERT INTO public_care_referral_access (referral_id,agency_id,user_id) VALUES (?,?,?)',[id,11,19]);
 });
 it('withholds decrypted data when the access audit fails',async()=>{m.execute.mockImplementation(async sql=>{if(sql.startsWith('INSERT INTO public_care_referral_access'))throw Error('audit unavailable');return sql.startsWith('SELECT * FROM public_care_referrals')?[[row()]]:[[]];});m.decrypt.mockResolvedValue(Buffer.from('{"answers":{"personName":"Synthetic"}}'));await expect(readPublicCareReferral('itsco',id,19)).rejects.toThrow('audit unavailable');});
 it('does not decrypt absent or invalid referral IDs',async()=>{await expect(readPublicCareReferral('itsco','not-a-uuid',19)).rejects.toMatchObject({status:404});await expect(readPublicCareReferral('itsco',id,19)).rejects.toMatchObject({status:404});expect(m.decrypt).not.toHaveBeenCalled();});
});
