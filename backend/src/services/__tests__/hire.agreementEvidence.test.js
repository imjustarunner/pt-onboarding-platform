import {beforeEach,describe,it,expect,vi} from 'vitest';
import {PDFDocument} from 'pdf-lib';
vi.mock('../../config/database.js',()=>({default:{}}));
vi.mock('../storage.service.js',()=>({default:{}}));
vi.mock('../hiringWorkspace.service.js',()=>({hiringWorkspaceCompanies:vi.fn()}));
vi.mock('../guardianIntakeEncryption.service.js',()=>({encryptGuardianIntake:vi.fn()}));
import {recordHireAgreementEvidence,signedAgreementChoices,readAgreementEvidence} from '../hireAgreementEvidence.service.js';
let db,d,input,state,user,choices,duplicate,stored;
beforeEach(async()=>{
 const pdf=await PDFDocument.create();pdf.addPage();
 input={actorUserId:3,agencyId:2,userId:7,reviewed:true,note:'Reviewed signed copy from previous system',signedDate:'2026-11-30',file:{buffer:Buffer.from(await pdf.save()),mimetype:'application/pdf',originalname:'agreement.pdf'}};
 user={id:7,role:'provider',status:'PENDING_SETUP',is_active:1,is_archived:0};choices=[];duplicate=false;stored={agencyId:2};
 state={agency:{id:2},workflow:{steps:{pre_hire:[{key:'agreement',required:true,complete:false},{key:'profile',required:true,complete:false},{key:'work-email',required:true,complete:false}]}},journey:{}};
 db={getConnection:vi.fn(async()=>db),beginTransaction:vi.fn(),commit:vi.fn(),rollback:vi.fn(),release:vi.fn(),execute:vi.fn(async(sql)=>{
 if(sql.includes('JOIN user_agencies'))return [[{role:'provider',is_assistant_account:0}]];
 if(sql.includes('FROM signed_documents'))return [choices];
 if(sql.includes('FROM user_admin_docs'))return [[{note_text:JSON.stringify(stored),storage_path:'admin_docs/protected.pdf'}]];
 if(sql.includes('FOR UPDATE')&&sql.includes('FROM users'))return [[user]];
 if(sql.includes('SELECT first_name'))return [[{first_name:'QA',last_name:'Recruiter'}]];
 if(sql.includes('SELECT step_key'))return [duplicate?[{step_key:'staff-override:agreement'}]:[]];
 if(sql.includes('INSERT INTO user_admin_docs'))return [{insertId:99}];return [[]];})};
 d={db,companies:vi.fn(async()=>[{id:2}]),state:vi.fn(async()=>state),encrypt:v=>({encrypted:v}),saveFile:vi.fn(async()=>({relativePath:'admin_docs/protected.pdf'})),deleteFile:vi.fn(),readFile:vi.fn(async()=>Buffer.from('private PDF'))};
});
describe('signed agreement evidence',()=>{
 it('stores a reviewed PDF and satisfies only the agreement without creating a signature or activating the user',async()=>{
  expect(await recordHireAgreementEvidence(input,d)).toMatchObject({ok:true,signatureCreated:false,evidence:{source:'externally_signed',documentId:99}});
  const writes=db.execute.mock.calls.filter(([sql])=>sql.includes('INSERT INTO hire_portal_submissions'));
  expect(writes).toHaveLength(1);expect(writes[0][1][1]).toBe('staff-override:agreement');
  expect(JSON.parse(JSON.parse(writes[0][1][2]).encrypted)).toMatchObject({type:'staff_pre_hire_override',actorUserId:3,evidence:{documentId:99}});
  expect(db.execute.mock.calls.some(([sql])=>/INSERT INTO signed_documents|UPDATE users|UPDATE tasks|DELETE/.test(sql))).toBe(false);expect(db.commit).toHaveBeenCalledOnce();
 });
 it.each(['client','guardian','school_staff','assistant'])('rejects a %s account even if it has a legacy pre-hire status',async role=>{user.role=role;await expect(recordHireAgreementEvidence(input,d)).rejects.toMatchObject({status:409});expect(d.saveFile).not.toHaveBeenCalled();});
 it('rejects revoked hiring access and mismatched company context before upload',async()=>{d.companies.mockResolvedValue([]);await expect(recordHireAgreementEvidence(input,d)).rejects.toMatchObject({status:403});d.companies.mockResolvedValue([{id:2}]);await expect(recordHireAgreementEvidence({...input,companyId:6},d)).rejects.toMatchObject({status:403});expect(db.getConnection).not.toHaveBeenCalled();});
 it.each(['2026-02-31','2026-99-01','9999-12-31','not-a-date'])('rejects an invalid signing date %s with an actionable error',async signedDate=>{await expect(recordHireAgreementEvidence({...input,signedDate},d)).rejects.toMatchObject({status:400});expect(d.saveFile).not.toHaveBeenCalled();});
 it('requires a real readable PDF and explicit staff review',async()=>{await expect(recordHireAgreementEvidence({...input,reviewed:false},d)).rejects.toMatchObject({status:400});await expect(recordHireAgreementEvidence({...input,file:{...input.file,buffer:Buffer.from('%PDF-invalid')}},d)).rejects.toMatchObject({status:400});});
 it('retains previously recorded evidence and cleans an uncommitted upload',async()=>{duplicate=true;await expect(recordHireAgreementEvidence(input,d)).rejects.toMatchObject({status:409});expect(db.rollback).toHaveBeenCalled();expect(d.deleteFile).toHaveBeenCalledWith('admin_docs/protected.pdf');expect(db.commit).not.toHaveBeenCalled();});
 it('does not accept a closed journey or change active employee records',async()=>{state.journey.prehireCompletedAt='2026-11-29';await expect(recordHireAgreementEvidence(input,d)).rejects.toMatchObject({status:409});state.journey={};user.status='ACTIVE_EMPLOYEE';await expect(recordHireAgreementEvidence(input,d)).rejects.toMatchObject({status:409});expect(d.saveFile).not.toHaveBeenCalled();});
 it('offers only employment agreements with the required saved countersignature',async()=>{choices=[{id:1,metadata:{employmentContract:true},audit_trail:{adminCountersign:{signedAt:'2026-11-30'}}},{id:2,metadata:{employmentContract:true},audit_trail:{}},{id:3,metadata:{},audit_trail:{adminCountersign:{signedAt:'2026-11-30'}}}];expect(await signedAgreementChoices(input,d)).toEqual([{id:1}]);expect(db.execute.mock.calls.find(([sql])=>sql.includes('FROM signed_documents'))[1]).toEqual([7,7,2]);});
 it('links an already signed agreement without creating another file or signature',async()=>{choices=[{id:42,title:'Executed employment agreement',metadata:{employmentContract:true},audit_trail:{adminCountersign:{signedAt:'2026-11-30'}}}];expect(await recordHireAgreementEvidence({...input,file:undefined,signedDocumentId:42},d)).toMatchObject({evidence:{source:'signed_in_app',signedDocumentId:42},signatureCreated:false});expect(d.saveFile).not.toHaveBeenCalled();});
 it('requires exact candidate and company ownership for a private evidence read and audits success',async()=>{await expect(readAgreementEvidence({...input,documentId:99},d)).resolves.toEqual(Buffer.from('private PDF'));expect(db.execute.mock.calls.some(([sql])=>sql.includes('prehire_agreement_evidence_viewed'))).toBe(true);stored.agencyId=6;await expect(readAgreementEvidence({...input,documentId:99},d)).rejects.toMatchObject({status:404});expect(d.readFile).toHaveBeenCalledOnce();});
});
