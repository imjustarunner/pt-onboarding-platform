import {beforeEach,describe,it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({main:vi.fn(),clinical:vi.fn(),ensure:vi.fn(),create:vi.fn(),required:false,session:null}));
vi.mock('../../config/database.js',()=>({default:{execute:m.main}}));
const tx=vi.hoisted(()=>({beginTransaction:vi.fn(),commit:vi.fn(),rollback:vi.fn(),release:vi.fn()}));
vi.mock('../../config/clinicalDatabase.js',()=>({default:{execute:m.clinical,getConnection:async()=>({...tx,execute:m.clinical})}}));
vi.mock('../clinicalNoteVersion.service.js',()=>({ensureOriginalRevision:vi.fn()}));
import {ensureOriginalRevision} from '../clinicalNoteVersion.service.js';
vi.mock('../billingEncounterClinical.service.js',()=>({ensureNoteOnlyClinicalRecord:m.ensure}));
vi.mock('../../models/clinical/ClinicalNote.model.js',()=>({default:{create:m.create,findById:async id=>({id,agency_id:2,provider_signed_at:"2026-11-03"})}}));
import {processContactNoteBillingMeta} from '../contactNoteBillability.service.js';
const input=()=>({agencyId:2,clientId:10,authorUserId:7,noteMessage:'Clinical contact information.',meta:{billing_enabled:true,billing_disposition:'submit_insurance',service_code:'H0023',minutes:15}});
beforeEach(()=>{vi.clearAllMocks();m.required=false;m.session={id:30,agency_id:2,client_id:10,metadata_json:{}};m.main.mockImplementation(async()=>[[{required:m.required?1:0}]]);m.clinical.mockImplementation(async sql=>sql.startsWith('SELECT * FROM clinical_sessions')?[[m.session]]:[{affectedRows:1}]);m.ensure.mockResolvedValue({clinicalSessionId:30});m.create.mockImplementation(async value=>({id:51,agency_id:value.agencyId,client_id:value.clientId,clinical_session_id:value.clinicalSessionId,metadata_json:value.metadataJson,note_payload:value.notePayload}));});
describe('contact-note billing cannot bypass a persisted risk requirement',()=>{
 it('uses a historical contact date without backdating its signature',async()=>{
  const request=input();request.meta.record_date='2026-11-01';const result=await processContactNoteBillingMeta(request);
  expect(result.serviceDate).toBe('2026-11-01');
  expect(m.ensure).toHaveBeenCalledWith(expect.objectContaining({serviceDate:'2026-11-01',providerUserId:7}));
  expect(m.create).toHaveBeenCalledWith(expect.objectContaining({metadataJson:expect.objectContaining({dateOfService:'2026-11-01'})}));
  const [signatureSql,signatureParams]=m.clinical.mock.calls.find(([sql])=>sql.includes('provider_signed_by_user_id'));
  expect(signatureSql).toContain('UTC_TIMESTAMP()');expect(signatureParams).toEqual([7,51,2,30]);
 });
 it('blocks an insurance contact note before changing a reused risk-latched encounter or creating a signed note',async()=>{m.required=true;await expect(processContactNoteBillingMeta(input())).rejects.toMatchObject({status:409,code:'NARRIVA_RISK_ASSESSMENT_REQUIRED'});expect(m.create).not.toHaveBeenCalled();expect(m.clinical.mock.calls.some(([sql])=>sql.startsWith('UPDATE'))).toBe(false);expect(m.main).toHaveBeenCalledWith(expect.stringContaining('MAX(risk_assessment_required)'),[2,null,null,30]);});
 it('does not let removing writer branding or changing to contact-note metadata clear the risk requirement',async()=>{m.required=true;const request=input();request.meta={...request.meta,writerMode:undefined,narrivaContext:undefined,quickSignEligible:true};await expect(processContactNoteBillingMeta(request)).rejects.toMatchObject({code:'NARRIVA_RISK_ASSESSMENT_REQUIRED'});expect(m.create).not.toHaveBeenCalled();});
 it('rechecks after note creation and propagates a newly discovered risk outside signature best-effort catches',async()=>{m.create.mockImplementation(async value=>{m.required=true;return {id:51,agency_id:value.agencyId,client_id:value.clientId,clinical_session_id:value.clinicalSessionId,metadata_json:value.metadataJson};});await expect(processContactNoteBillingMeta(input())).rejects.toMatchObject({code:'NARRIVA_RISK_ASSESSMENT_REQUIRED'});expect(m.create).toHaveBeenCalledTimes(1);expect(m.clinical.mock.calls.some(([sql])=>sql.includes('provider_signed_at'))).toBe(false);});
 it('fails closed if the server cannot read the persisted risk state',async()=>{m.main.mockRejectedValue(new Error('Risk state unavailable'));await expect(processContactNoteBillingMeta(input())).rejects.toThrow('Risk state unavailable');expect(m.create).not.toHaveBeenCalled();expect(m.clinical.mock.calls.some(([sql])=>sql.startsWith('UPDATE'))).toBe(false);});
 it('preserves existing insurance readiness and signature behavior when no risk is required',async()=>{const result=await processContactNoteBillingMeta(input());expect(result).toMatchObject({handled:true,claimReady:true,clinicalSessionId:30,clinicalNoteId:51,serviceCode:'H0023'});expect(m.main).toHaveBeenCalledTimes(2);expect(m.create).toHaveBeenCalledWith(expect.objectContaining({createdByUserId:7,notePayload:'Clinical contact information.',metadataJson:expect.objectContaining({source:'contact_chart_note',aiGenerated:false})}));expect(m.clinical).toHaveBeenCalledWith(expect.stringContaining('provider_signed_by_user_id'),[7,51,2,30]);});
 it('rolls back the signature when revision capture fails',async()=>{
   ensureOriginalRevision.mockRejectedValueOnce(new Error('Revision unavailable'));
   await expect(processContactNoteBillingMeta(input())).rejects.toThrow('Revision unavailable');
   expect(tx.rollback).toHaveBeenCalledOnce();expect(tx.commit).not.toHaveBeenCalled();
 });
 it.each(['self_pay','pro_bono'])('keeps %s behavior without creating or signing an insurance note',async disposition=>{const request=input();request.meta.billing_disposition=disposition;await expect(processContactNoteBillingMeta(request)).resolves.toMatchObject({handled:true,claimCreated:false,reason:disposition});expect(m.ensure).not.toHaveBeenCalled();expect(m.create).not.toHaveBeenCalled();});
 it('keeps billing-disabled contacts outside the clinical signature workflow',async()=>{const request=input();request.meta.billing_enabled=false;await expect(processContactNoteBillingMeta(request)).resolves.toEqual({handled:false,reason:'billing_disabled'});expect(m.ensure).not.toHaveBeenCalled();expect(m.main).not.toHaveBeenCalled();});
});

describe('contact finalization respects the actual service-change journal',()=>{
 it('does not change or finalize a reused encounter whose service is pending synchronization',async()=>{m.session.metadata_json={serviceCodeChangePending:{changeId:42,from:'H0004',to:'H2011'}};await expect(processContactNoteBillingMeta(input())).rejects.toMatchObject({status:409,code:'CLINICAL_SERVICE_CHANGE_PENDING'});expect(m.create).not.toHaveBeenCalled();expect(m.clinical.mock.calls.some(([sql])=>sql.startsWith('UPDATE'))).toBe(false);});
 it('rechecks the current encounter immediately before signing when the journal changes during note creation',async()=>{const create=m.create.getMockImplementation();m.create.mockImplementation(async data=>{const note=await create(data);m.session.metadata_json=JSON.stringify({serviceCodeChangePending:{changeId:43}});return note;});await expect(processContactNoteBillingMeta(input())).rejects.toMatchObject({code:'CLINICAL_SERVICE_CHANGE_PENDING'});expect(m.clinical.mock.calls.some(([sql])=>sql.includes('provider_signed_at'))).toBe(false);});
 it('allows the existing contact signature path after the service change has been repaired',async()=>{m.session.metadata_json={serviceCodeChangePending:null};await expect(processContactNoteBillingMeta(input())).resolves.toMatchObject({handled:true,claimReady:true});});
});
