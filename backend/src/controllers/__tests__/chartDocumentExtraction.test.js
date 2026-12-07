import { beforeEach, expect, it, vi } from 'vitest';
const m=vi.hoisted(()=>({client:vi.fn(),docs:vi.fn(),find:vi.fn(),update:vi.fn(),queue:vi.fn(),read:vi.fn(),extract:vi.fn(),encrypt:vi.fn(),decrypt:vi.fn(),list:vi.fn()}));
vi.mock('../../config/database.js',()=>({default:{execute:async()=>[[]]}}));
vi.mock('../../models/User.model.js',()=>({default:{getAgencies:async()=>[{id:2}]}}));
vi.mock('../../models/Client.model.js',()=>({default:{findById:m.client}}));
vi.mock('../../models/ClientPhiDocument.model.js',()=>({default:{}}));
vi.mock('../../models/ReferralPacketDraft.model.js',()=>({default:{}}));
vi.mock('../../models/ClientReferralOcr.model.js',()=>({default:{findById:m.find,updateById:m.update,queueChartDocument:m.queue,findByClientId:m.list}}));
vi.mock('../phiDocuments.controller.js',()=>({visibleChartOcrDocuments:m.docs}));
vi.mock('../../services/referralOcr.service.js',()=>({default:{extractText:m.extract}}));
vi.mock('../../services/storage.service.js',()=>({default:{readObject:m.read}}));
vi.mock('../../services/documentEncryption.service.js',()=>({default:{encryptBuffer:m.encrypt,decryptBuffer:m.decrypt}}));
import {requestReferralOcr,processReferralOcrRequest,listReferralOcrRequests} from '../referralOcr.controller.js';

const params={clientId:'4',requestId:'10'};
const doc={id:8,client_id:4,agency_id:2,scan_status:'clean',mime_type:'application/pdf',storage_path:'synthetic/file'};
const base={id:10,client_id:4,phi_document_id:8,expires_at:'2099-01-01',status:'queued',encryption_aad:'{"mode":"whole_document"}'};
let row;
beforeEach(()=>{
 vi.resetAllMocks();row={...base};m.client.mockResolvedValue({id:4,agency_id:2});
 m.docs.mockResolvedValue([doc]);m.find.mockImplementation(async()=>({...row}));m.list.mockImplementation(async()=>[{...row}]);
 m.queue.mockImplementation(async()=>({request:row,reused:true}));
 m.update.mockImplementation(async(_id,changes,{expectedStatus})=>{
   if(expectedStatus!==row.status)return null;
   Object.assign(row,changes);return {...row};
 });
 m.read.mockResolvedValue(Buffer.from('file'));m.extract.mockResolvedValue('[Page 1]\nPrinted content');
 m.encrypt.mockResolvedValue({encryptedBuffer:Buffer.from('opaque')});m.decrypt.mockResolvedValue(Buffer.from('Printed content'));
});
async function run(handler,route=params,body={}){
 const res={status:vi.fn().mockReturnThis(),json:vi.fn()},next=vi.fn();
 await handler({params:route,user:{id:9,role:'provider'},body},res,next);
 return {code:res.status.mock.calls[0]?.[0]||200,data:res.json.mock.calls[0]?.[0],error:next.mock.calls[0]?.[0]};
}
it('queues a scoped whole document and reuses its current request',async()=>{
 const result=await run(requestReferralOcr,params,{phiDocumentId:8,extractionMode:'whole_document'});
 expect(result.data).toMatchObject({reused:true,request:{id:10,extractionMode:'whole_document'}});
 expect(m.queue).toHaveBeenCalledWith(expect.objectContaining({agencyId:2,clientId:4,phiDocumentId:8}));
});
it('processes the chosen document once and authenticates its mode, document and request',async()=>{
 expect((await run(processReferralOcrRequest)).data.request.status).toBe('completed');
 expect(m.extract).toHaveBeenCalledWith(expect.objectContaining({wholeDocument:true}));
 expect(JSON.parse(m.encrypt.mock.calls[0][1].aad)).toEqual({type:'referral_ocr',clientId:4,requestId:10,phiDocumentId:8,mode:'whole_document'});
 await run(processReferralOcrRequest);expect(m.extract).toHaveBeenCalledOnce();
});
it('preserves a discarded result while an earlier worker finishes',async()=>{
 m.extract.mockImplementation(async()=>{row.status='cleared';return 'Earlier output';});
 const result=await run(processReferralOcrRequest);
 expect(result.data.request).toMatchObject({status:'cleared',result_text:null});
 expect(row.result_text_encrypted).toBeUndefined();
});
it('does not hydrate history outside the currently visible documents',async()=>{
 row.status='completed';row.is_encrypted=1;row.result_text_encrypted=Buffer.from('opaque');m.docs.mockResolvedValue([]);
 expect((await run(listReferralOcrRequests)).data.requests).toEqual([]);expect(m.decrypt).not.toHaveBeenCalled();
});
it('stops a processing result when the source is no longer in the authorized file list',async()=>{
 m.docs.mockResolvedValueOnce([doc]).mockResolvedValue([]);
 const result=await run(processReferralOcrRequest);expect(result.error.status).toBe(403);
 expect(m.encrypt).not.toHaveBeenCalled();expect(row.status).toBe('failed');
});
it('rejects the wrong chart before touching the source',async()=>{
 expect((await run(processReferralOcrRequest,{clientId:'7',requestId:'10'})).code).toBe(404);
 expect(m.read).not.toHaveBeenCalled();
});

it('withholds a legacy result whose stored source identifiers do not match',async()=>{
 Object.assign(row,{status:'completed',result_text_encrypted:Buffer.from('opaque'),is_encrypted:1,
   encryption_aad:JSON.stringify({type:'referral_ocr',clientId:4,requestId:10,phiDocumentId:99})});
 const {data}=await run(listReferralOcrRequests);
 expect(data.requests[0]).toMatchObject({status:'failed',result_text:null});expect(m.decrypt).not.toHaveBeenCalled();
});
