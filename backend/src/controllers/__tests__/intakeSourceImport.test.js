import { beforeEach, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
const m = vi.hoisted(() => ({ chart:vi.fn(), documentAccess:vi.fn(), doc:vi.fn(), ocr:vi.fn(), decrypt:vi.fn(), log:vi.fn(), rows:[], create:vi.fn() }));
vi.mock('../../services/clientChartImport.service.js',()=>({saveChartRecord:vi.fn()}));
vi.mock('../../services/safetyPlans/access.js',()=>({staffRole:vi.fn(),clientAccess:m.chart}));
vi.mock('../phiDocuments.controller.js',()=>({canReadIntakeSourceDocument:m.documentAccess}));
vi.mock('../../models/ClientPhiDocument.model.js',()=>({default:{findById:m.doc}}));
vi.mock('../../models/ClientReferralOcr.model.js',()=>({default:{findById:m.ocr}}));
vi.mock('../../services/documentEncryption.service.js',()=>({default:{decryptBuffer:m.decrypt}}));
vi.mock('../../services/noteAidChartAudit.service.js',()=>({logNoteAidChartEvent:m.log}));
vi.mock('../../models/ClientIntakeNoteDraft.model.js',()=>({default:{listForClient:async()=>m.rows,create:m.create}}));
vi.mock('../../services/clinicalNoteCrypto.service.js',()=>({maybeEncryptNotePayload:v=>v,maybeDecryptNotePayload:v=>v}));
vi.mock('../../services/ehrHistoricalImportLock.service.js',()=>({withHistoricalImportLock:(_a,_c,_k,cb)=>cb()}));
import {intakeSourceHandler} from '../intakeSourceImport.controller.js';
import {requestLoggingMiddleware} from '../../middleware/requestLogging.middleware.js';
const source='Coverage/condition: Meridian\nDiagnosis: F99 Source description';
const args={requestId:33,documentId:12,serviceCode:'90791'};
const aad=JSON.stringify({mode:'whole_document',type:'referral_ocr',clientId:9,requestId:33,phiDocumentId:12});
let row,doc;
async function call(apply, body, {id=7,client=9}={}) {
  const res={set:vi.fn().mockReturnThis(),status:vi.fn().mockReturnThis(),json:vi.fn()}, next=vi.fn();
  await intakeSourceHandler(apply)({params:{id:client},user:{id,role:'provider'},body},res,next);
  return {data:res.json.mock.calls[0]?.[0], error:next.mock.calls[0]?.[0],res};
}
beforeEach(()=>{
 vi.clearAllMocks();m.rows.splice(0);
 row={id:33,client_id:9,phi_document_id:12,status:'completed',is_encrypted:1,result_text_encrypted:Buffer.from('cipher'),expires_at:'2099-01-01',encryption_aad:aad};
 doc={id:12,client_id:9,agency_id:2,scan_status:'clean',document_type:'client_document'};
 m.chart.mockResolvedValue({id:9,agency_id:2});m.documentAccess.mockResolvedValue(true);m.ocr.mockImplementation(async()=>row);m.doc.mockImplementation(async()=>doc);
 m.decrypt.mockImplementation(async()=>Buffer.from(source));m.create.mockImplementation(async args=>{
  const db={id:m.rows.length+1,status:args.status,service_code:args.serviceCode,session_context_enc:args.sessionContextEnc,scrubbed_input_enc:args.scrubbedInputEnc};m.rows.push(db);return db;
 });
});
it('previews, compares, imports and retries one unsigned document without chart/billing actions',async()=>{
 const preview=await call(false,args);expect(preview.error).toBeUndefined();expect(m.create).not.toHaveBeenCalled();
 expect(preview.res.set).toHaveBeenCalledWith('Cache-Control','no-store');expect(preview.data).toMatchObject({sourceDate:null,document:{documentId:12,requestId:33},diagnoses:[{code:'F99',sourceLine:2}],unresolved:[{line:1}]});
 const body={...args,fingerprint:preview.data.fingerprint,sourceReviewed:true};
 expect((await call(true,body)).data).toEqual({draftId:1,status:'draft',reused:false});
 expect((await call(true,body)).data).toEqual({draftId:1,status:'draft',reused:true});
 expect(m.create).toHaveBeenCalledTimes(1);
 const content=m.create.mock.calls[0][0];expect(content.confirmedDxJson).toBeUndefined();
 expect(JSON.parse(content.sessionContextEnc)).toMatchObject({nonBillable:true,clinicalSessionId:null,recordsImport:{importedByUserId:7,document:{documentId:12,requestId:33},sourceText:source,sourceHash:createHash('sha256').update(source).digest('hex')}});
});
it.each([
 ['different chart',()=>{row.client_id=10;}],['different agency',()=>{doc.agency_id=4;}],['wrong request',()=>{row.phi_document_id=77;}],
 ['private history',()=>{doc.document_type='private_client_medical_history';}],['unscanned',()=>{doc.scan_status='pending';}],['removed',()=>{doc.removed_at='2026-01-01';}],
 ['expired source document',()=>{doc.expires_at='2020-01-01';}],['quarantined source',()=>{doc.quarantine_path='pending/synthetic';}],
 ['family packet',()=>{doc.intake_submission_id=6;}],['draft packet',()=>{row.referral_draft_id=6;}],['expired',()=>{row.expires_at='2020-01-01';}],
 ['earlier partial extraction',()=>{row.encryption_aad=aad.replace('whole_document','legacy');}],['wiped',()=>{row.result_text_encrypted=null;}],['different AAD',()=>{row.encryption_aad=aad.replace('33','34');}],['source permission',()=>m.documentAccess.mockResolvedValue(false)]
])('refuses %s before disclosing or saving the bytes',async(_,mutate)=>{mutate();const r=await call(false,args);expect(r.error.status).toBeGreaterThanOrEqual(400);expect(m.decrypt).not.toHaveBeenCalled();expect(m.create).not.toHaveBeenCalled();});
it('rejects changed version, actor, service, text substitution, or missing deliberate review',async()=>{
 const p=(await call(false,args)).data;const apply={...args,fingerprint:p.fingerprint,sourceReviewed:true};
 for(const [body,user] of [[{...apply,sourceReviewed:false},{}],[apply,{id:8}],[{...apply,serviceCode:'H0031'},{}],[{...apply,text:'replacement'},{}]]) {
   expect((await call(true,body,user)).error.status).toBeGreaterThanOrEqual(400);
 }
 m.decrypt.mockResolvedValue(Buffer.from(source+' changed'));expect((await call(true,apply)).error.status).toBe(409);expect(m.create).not.toHaveBeenCalled();
});
it('supports pasted text through the same two-step review without using OCR or document services',async()=>{
 const body={serviceCode:'H0031',text:source};
 const {data}=await call(false,body);expect(data.document).toBeNull();
 expect((await call(true,{...body,sourceReviewed:true,fingerprint:data.fingerprint})).data.status).toBe('draft');expect(m.ocr).not.toHaveBeenCalled();
});
it.each(['import','import-preview','import-reviewed'])('keeps private content out of %s request logs',suffix=>{
 const req={path:'/api/clients/9/intake-note/'+suffix,body:{text:source}};requestLoggingMiddleware(req,{},vi.fn());expect(req.sanitizedBody).toBe('[PRIVATE CLINICAL SOURCE]');
});
