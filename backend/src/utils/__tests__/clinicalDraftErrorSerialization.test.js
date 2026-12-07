import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {describe,expect,it,vi} from 'vitest';
import {publicErrorMessage} from '../publicErrorMessage.js';
import {safeFamilySharingErrorDetails} from '../safeFamilySharingErrorDetails.js';
import {assertClinicalDraftRevision,clinicalDraftConflict,clinicalDraftRevision} from '../clinicalDraftRevision.js';

// Execute the actual production error middleware without importing server.js,
// which also starts application listeners, queues and database maintenance.
const source=readFileSync(new URL('../../server.js',import.meta.url),'utf8');
const start=source.indexOf('// Error handling middleware');
const end=source.indexOf('// 404 handler',start);
if(start<0 || end<start)throw new Error('Production error middleware could not be isolated for this HTTP contract test.');
let middleware;
vm.runInNewContext(source.slice(start,end),{
  app:{use:handler=>{middleware=handler;}},config:{nodeEnv:'production'},
  publicErrorMessage,safeFamilySharingErrorDetails,NOTICE_REQUIRED:'TEST_SIGN_IN_NOTICE_REQUIRED',
  console:{error:()=>{},warn:()=>{}}
});
const thrown=fn=>{try{fn();}catch(error){return error;}throw new Error('Expected a conflict');};
describe('production clinical draft error responses',()=>{
  it.each([
    ['CLINICAL_DRAFT_CONFLICT',409,()=>clinicalDraftConflict()],
    ['CLINICAL_DRAFT_REVISION_REQUIRED',428,()=>thrown(()=>assertClinicalDraftRevision({id:51},null))],
    ['CLINICAL_DRAFT_NOT_EDITABLE',409,()=>{const row={id:51,archived_at:'2026-11-16'};return thrown(()=>assertClinicalDraftRevision(row,clinicalDraftRevision(row)));}],
    ['CLINICAL_WORK_ARCHIVED',409,()=>Object.assign(new Error('This test session is archived.'),{status:409,code:'CLINICAL_WORK_ARCHIVED'})]
  ])('serializes %s so the browser can stop retries while keeping private state out',async(code,status,make)=>{
    const error=Object.assign(make(),{quiet:true,privateDraft:'SYNTHETIC_PRIVATE_SOURCE',expectedRevision:'do-not-echo-in-error'});
    const res={headersSent:false,status:vi.fn().mockReturnThis(),json:vi.fn(),removeHeader:vi.fn(),setHeader:vi.fn()};
    const next=vi.fn();await middleware(error,{path:'/api/clinical-notes/drafts/51'},res,next);
    expect(res.status).toHaveBeenCalledWith(status);expect(res.json).toHaveBeenCalledWith({error:{code,message:error.message}});
    expect(JSON.stringify(res.json.mock.calls[0][0])).not.toContain('SYNTHETIC_PRIVATE_SOURCE');expect(next).not.toHaveBeenCalled();
  });
  it('continues withholding unrecognized internal codes in production',async()=>{
    const res={headersSent:false,status:vi.fn().mockReturnThis(),json:vi.fn(),removeHeader:vi.fn(),setHeader:vi.fn()};
    await middleware({status:409,code:'UNRECOGNIZED_INTERNAL_DETAIL',message:'The request could not be completed.',quiet:true},{path:'/api/clinical-notes/drafts/51'},res,vi.fn());
    expect(res.json.mock.calls[0][0].error).not.toHaveProperty('code');
  });
  it.each([
    ['CLINICAL_DRAFT_HISTORY_UNAVAILABLE',503],['CLINICAL_DRAFT_HISTORY_DISABLED',409],
    ['CLINICAL_DRAFT_HISTORY_SCOPE',404],['CLINICAL_DRAFT_HISTORY_TEXT',422],
    ['CLINICAL_DRAFT_HISTORY_CHANGED',409],['CLINICAL_DRAFT_HISTORY_LEGACY_SCOPE',409],
    ['CLINICAL_RECOVERY_UNAVAILABLE',503],['CLINICAL_RECOVERY_KEY_UNAVAILABLE',503],
    ['CLINICAL_RECOVERY_INVALID',400],['CLINICAL_RECOVERY_SCOPE_CHANGED',403],
    ['CLINICAL_RECOVERY_NOT_EDITABLE',409],['CLINICAL_RECOVERY_TOO_LARGE',413]
  ])('preserves the actionable %s recovery code without returning ciphertext or clinical text',async(code,status)=>{
    const res={headersSent:false,status:vi.fn().mockReturnThis(),json:vi.fn(),removeHeader:vi.fn(),setHeader:vi.fn()};
    const message='Your recovery copy was retained. Review this draft before continuing.';
    await middleware({status,code,message,quiet:true,envelope:{ciphertext:'SYNTHETIC_CIPHERTEXT'},snapshot:{inputText:'SYNTHETIC_PRIVATE_TEXT'}},
      {path:'/api/clinical-notes/recovery/unlock'},res,vi.fn());
    expect(res.status).toHaveBeenCalledWith(status);expect(res.json).toHaveBeenCalledWith({error:{code,message}});
  });
});
