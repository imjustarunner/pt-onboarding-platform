import {beforeEach,expect,it,vi} from 'vitest';
const m=vi.hoisted(()=>({execute:vi.fn(),authorize:vi.fn(),clinical:vi.fn(),staff:vi.fn(),doc:vi.fn(),read:vi.fn(),decrypt:vi.fn(),audit:vi.fn(),ocr:vi.fn()}));
vi.mock('../../config/database.js',()=>({default:{execute:m.execute},onTableWrite:vi.fn()}));
vi.mock('../../utils/supervisorSchoolAccess.js',()=>({isSupervisorActor:vi.fn(async()=>false),supervisorCanAccessClient:vi.fn(async()=>false)}));
vi.mock('../guardianAppointments.service.js',()=>({authorizedClient:m.authorize}));
vi.mock('../guardianClinicalAccess.service.js',()=>({requireClinicalScope:m.clinical}));
vi.mock('../clientRecordAccess.service.js',()=>({resolveClientRecordAccess:m.staff}));
vi.mock('../../models/ClientPhiDocument.model.js',()=>({default:{findById:m.doc}}));
vi.mock('../../models/PhiDocumentAuditLog.model.js',()=>({default:{create:m.audit}}));
vi.mock('../storage.service.js',()=>({default:{readObject:m.read,sanitizeFilename:s=>s}}));
vi.mock('../documentEncryption.service.js',()=>({default:{decryptPhiDocumentBuffer:m.decrypt}}));
vi.mock('../referralOcr.service.js',()=>({default:{extractText:m.ocr}}));
import {guardianVirtualJoin,guardianAppointmentJoin} from '../guardianVirtualJoin.js';
import {parseInsuranceCardText,extractInsuranceCardFieldsBestEffort} from '../insuranceCardReading.service.js';
import {recipientFileAccess,listSharedFiles,sharedFile,setFileShare,shareableFile,fileKeyHash} from '../guardianFileShares.service.js';
const client={client_id:8,agency_id:2,client_type:'clinical',permissions_json:{canViewDocs:true}};
const doc={id:3,client_id:8,agency_id:2,storage_path:'private/a.pdf',mime_type:'application/pdf',scan_status:'clean',is_encrypted:1,original_name:'Enrollment.pdf'};
beforeEach(()=>{vi.clearAllMocks();m.authorize.mockResolvedValue({...client});m.clinical.mockResolvedValue({});m.execute.mockResolvedValue([[]]);m.doc.mockResolvedValue({...doc});m.staff.mockResolvedValue({ok:true,client:{agency_id:2}});m.read.mockResolvedValue(Buffer.from('encrypted'));m.decrypt.mockResolvedValue(Buffer.from('%PDF-private'));m.audit.mockResolvedValue({});});
it('only links an active virtual appointment to a Google Meet room',()=>{const a={modality:'VIRTUAL',status:'confirmed',googleMeetLink:'https://meet.google.com/abc-defg-hij'};expect(guardianVirtualJoin(a)).toBe(a.googleMeetLink);for(const change of [{status:'canceled_by_client'},{modality:'IN_PERSON'},{googleMeetLink:'javascript:alert(1)'},{googleMeetLink:'https://meet.google.com.evil.test/room'},{googleMeetLink:'https://name@meet.google.com/room'}])expect(guardianVirtualJoin({...a,...change})).toBeNull();});
it('uses an appointment-specific destination without guessing an existing tutoring room',async()=>{
 const a={id:100,modality:'VIRTUAL',status:'confirmed',providerUserId:4,startAt:'2026-12-01T22:00:00Z',endAt:'2026-12-01T22:45:00Z'};
 const c={...client,client_type:'learning'},options={now:Date.parse('2026-12-01T22:10:00Z')};
 for(const rows of [[],[{id:7},{id:8}],[{id:7}]]){
  m.execute.mockResolvedValue([rows]);
  expect(await guardianAppointmentJoin(a,c,{execute:m.execute},options)).toBe('/tutoring-session/appointment/100?clientId=8&agencyId=2');
 }
 expect(m.execute.mock.calls.every(([query])=>!query.includes('FROM tutoring_sessions'))).toBe(true);
 expect(await guardianAppointmentJoin({...a,id:null},c,{execute:m.execute},options)).toBeNull();
});
it('keeps the tutoring join time window and guardian appointment permission enforced',async()=>{
 const a={id:100,modality:'VIRTUAL',status:'confirmed',providerUserId:4,startAt:'2026-12-01T22:00:00Z',endAt:'2026-12-01T22:45:00Z'};
 const c={...client,client_type:'learning'};
 expect(await guardianAppointmentJoin(a,c,{execute:m.execute},{now:Date.parse('2026-12-01T23:30:00Z')})).toBeNull();
 expect(await guardianAppointmentJoin(a,{...c,permissions_json:{canViewAppointments:false}},{execute:m.execute},{now:Date.parse('2026-12-01T22:10:00Z')})).toBeNull();
});
it('reads labeled card fields without treating a subscriber name as an identifier',()=>{expect(parseInsuranceCardText('Aetna\nMember ID: ABC12345\nGroup Number: GRP400\nSubscriber Name: Morgan Example\nPlan: PPO')).toEqual({insurerName:'Aetna',memberId:'ABC12345',groupNumber:'GRP400',subscriberName:'Morgan Example'});expect(parseInsuranceCardText('Subscriber: MORGAN\nMember Name: MORGAN EXAMPLE').memberId).toBe('');});
it('returns an empty OCR result when reading fails',async()=>{m.ocr.mockRejectedValue(new Error('private transport details'));expect(await extractInsuranceCardFieldsBestEffort({buffer:Buffer.from('card'),mimetype:'image/png'})).toBeNull();});
it('requires current clinical disclosure before reading file records',async()=>{m.clinical.mockRejectedValue(Object.assign(new Error('Denied'),{status:403}));await expect(listSharedFiles(9,8)).rejects.toHaveProperty('status',403);expect(m.execute).not.toHaveBeenCalled();expect(m.read).not.toHaveBeenCalled();});
it('respects document permission on learning profiles as well',async()=>{m.authorize.mockResolvedValue({...client,client_type:'learning',permissions_json:{canViewDocs:false}});await expect(recipientFileAccess(9,8)).rejects.toHaveProperty('status',403);});
it('cannot download a revoked, missing or changed file',async()=>{await expect(sharedFile(9,8,4)).rejects.toHaveProperty('status',404);m.execute.mockResolvedValue([[{...doc,file_key_hash:'old'}]]);await expect(sharedFile(9,8,4)).rejects.toHaveProperty('status',404);expect(m.read).not.toHaveBeenCalled();expect(m.execute.mock.calls[0][0]).toContain('s.revoked_at IS NULL');expect(m.execute.mock.calls[0][1]).toEqual([4,9,8,2]);});
it('decrypts and audits only the named account’s shared copy',async()=>{m.execute.mockResolvedValue([[{...doc,file_key_hash:fileKeyHash(doc)}]]);const f=await sharedFile(9,8,4);expect(f.body.toString()).toBe('%PDF-private');expect(m.decrypt).toHaveBeenCalledOnce();expect(m.audit).toHaveBeenCalledWith(expect.objectContaining({actorUserId:9,documentId:3,action:'portal_downloaded'}));});
it.each([{removed_at:new Date()},{scan_status:'pending'},{quarantine_path:'quarantine/file'},{mime_type:'text/html'},{expires_at:'2020-01-01'}])('does not share an unavailable file %j',change=>{expect(shareableFile({...doc,...change})).toBe(false);});
it('requires staff review and recipient authorization before a new share',async()=>{await expect(setFileShare({id:4,role:'provider'},3,{recipientId:9,shared:true,reviewed:false})).rejects.toHaveProperty('status',400);expect(m.execute).not.toHaveBeenCalled();m.execute.mockResolvedValue([[{id:8,user_id:4}]]);m.clinical.mockRejectedValue(Object.assign(new Error('Denied'),{status:403}));await expect(setFileShare({id:4,role:'provider'},3,{recipientId:9,shared:true,reviewed:true})).rejects.toHaveProperty('status',403);expect(m.execute.mock.calls.some(([q])=>q.startsWith('INSERT'))).toBe(false);});
it('does not permit guardians to share chart files themselves',async()=>{await expect(setFileShare({id:9,role:'client_guardian'},3,{recipientId:10,shared:true,reviewed:true})).rejects.toHaveProperty('status',403);expect(m.staff).not.toHaveBeenCalled();});
it('revocation blocks the recipient’s old direct download URL and can be explicitly restored without deleting the file',async()=>{
  let revoked=false;
  m.execute.mockImplementation(async(query,params)=>{
    if(query.startsWith('SELECT c.id FROM clients')||query.startsWith('SELECT user_id FROM user_agencies'))return [[{id:8,user_id:4}]];
    if(query.startsWith('UPDATE family_portal_file_shares SET revoked_at')){expect(params).toEqual([3,9]);revoked=true;return [{affectedRows:1}];}
    if(query.startsWith('INSERT INTO family_portal_file_shares')){expect(params.slice(0,5)).toEqual([3,8,2,9,4]);revoked=false;return [{affectedRows:1}];}
    if(query.includes('WHERE s.id=? AND s.recipient_user_id=?'))return [revoked&&Number(params[1])===9?[]:[{...doc,file_key_hash:fileKeyHash(doc)}]];
    return [[]];
  });
  expect((await sharedFile(9,8,4)).body.toString()).toBe('%PDF-private');
  await setFileShare({id:4,role:'provider'},3,{recipientId:9,shared:false});
  await expect(sharedFile(9,8,4)).rejects.toHaveProperty('status',404);
  expect(m.read).toHaveBeenCalledTimes(1);
  expect(m.audit).toHaveBeenCalledWith(expect.objectContaining({action:'portal_share_revoked',documentId:3,metadata:{recipientUserId:9}}));
  expect((await sharedFile(10,8,5)).body.toString()).toBe('%PDF-private');
  await setFileShare({id:4,role:'provider'},3,{recipientId:9,shared:true,reviewed:true});
  expect((await sharedFile(9,8,4)).body.toString()).toBe('%PDF-private');
});
