import {describe,expect,it} from 'vitest';
import {assertClinicalDraftRevision,clinicalDraftRevision,CLINICAL_DRAFT_SNAPSHOT_COLUMNS} from '../clinicalDraftRevision.js';

const row=()=>({id:51,user_id:7,agency_id:2,client_id:10,office_event_id:null,clinical_session_id:20,service_code:'H0004',program_id:null,date_of_service:new Date('2026-11-15T00:00:00Z'),initials:null,input_text:'sealed original narrative',output_json:'sealed original sections',archived_at:null,updated_at:new Date('2026-11-15T12:00:00Z')});

describe('opaque draft revision',()=>{
  it('roundtrips only a current owned persisted snapshot',()=>{
    const draft=row(),token=clinicalDraftRevision(draft);
    expect(token).toMatch(/^[a-f0-9]{64}$/);
    expect(token).not.toContain('narrative');
    expect(()=>assertClinicalDraftRevision({...draft},token)).not.toThrow();
    expect(clinicalDraftRevision({...draft,id:'51',user_id:'7'})).toBe(token);
  });
  it.each(['id','user_id',...CLINICAL_DRAFT_SNAPSHOT_COLUMNS])('detects a changed %s even within one timestamp second',column=>{
    const original=row(),changed={...original,[column]:column==='archived_at'?new Date('2026-11-15T12:00:00Z'):'different persisted value'};
    expect(clinicalDraftRevision(changed)).not.toBe(clinicalDraftRevision(original));
  });
  it('distinguishes null, empty, case and byte changes without decrypting clinical content',()=>{
    const draft=row();
    expect(clinicalDraftRevision({...draft,initials:''})).not.toBe(clinicalDraftRevision(draft));
    expect(clinicalDraftRevision({...draft,input_text:draft.input_text.toUpperCase()})).not.toBe(clinicalDraftRevision(draft));
    expect(clinicalDraftRevision({...draft,input_text:draft.input_text+' '})).not.toBe(clinicalDraftRevision(draft));
  });
  it.each([undefined,null,''])('fails closed for a legacy client without a revision (%s)',expected=>{
    expect(()=>assertClinicalDraftRevision(row(),expected)).toThrow(expect.objectContaining({status:428,code:'CLINICAL_DRAFT_REVISION_REQUIRED'}));
  });
  it('rejects replay after a lost save response and preserves the latest draft',()=>{
    const original=row(),token=clinicalDraftRevision(original),saved={...original,input_text:'sealed newer narrative'};
    expect(()=>assertClinicalDraftRevision(saved,token)).toThrow(expect.objectContaining({status:409,code:'CLINICAL_DRAFT_CONFLICT'}));
    expect(saved.input_text).toBe('sealed newer narrative');
  });
  it('refuses even a current archived draft',()=>{
    const archived={...row(),archived_at:new Date('2026-11-15T12:00:00Z')};
    expect(()=>assertClinicalDraftRevision(archived,clinicalDraftRevision(archived))).toThrow(expect.objectContaining({status:409,code:'CLINICAL_DRAFT_NOT_EDITABLE'}));
  });
});
