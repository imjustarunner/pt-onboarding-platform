import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
vi.mock('../../config/database.js', () => ({ default: { execute: vi.fn() } }));
import { captureClinicalDraftHistory, createClinicalDraftHistoryReader, draftHistorySnapshot, restoredDraftOutput } from '../clinicalDraftHistory.service.js';
import { maybeEncryptNotePayload, maybeDecryptNotePayload } from '../clinicalNoteCrypto.service.js';
import { clinicalDraftRevision } from '../../utils/clinicalDraftRevision.js';

const draft = () => ({id:51,user_id:7,agency_id:2,client_id:10,clinical_session_id:20,office_event_id:null,
  service_code:'H0004',date_of_service:'2026-12-07',input_text:'Synthetic current narrative',output_json:JSON.stringify({sections:{A:'Synthetic facts'}}),archived_at:null});
function fixture({ row=draft(), entry=null, denied=null, enabled=true }={}) {
  const access=vi.fn(async()=>{if(denied)throw denied;});
  const database={execute:vi.fn(async(sql,args)=>{
    if(sql.startsWith('SELECT * FROM clinical_note_drafts'))return [[row].filter(Boolean)];
    if(sql.startsWith('SELECT * FROM clinical_note_draft_history'))return [[entry].filter(Boolean)];
    if(sql.startsWith('SELECT id,captured_at'))return [[]];
    if(sql.startsWith('INSERT INTO clinical_note_draft_history_reads'))return [{insertId:1}];
    throw Error(`Unexpected synthetic database statement: ${sql.slice(0,80)}`);
  })};
  return {database,access,reader:createClinicalDraftHistoryReader({database,clientAccess:access,agencyAccess:access,active:async()=>{},enabled:()=>enabled})};
}
function historyEntry(row=draft()) {
  const payload=maybeEncryptNotePayload(JSON.stringify(draftHistorySnapshot(row)));
  return {id:9,draft_id:row.id,owner_user_id:row.user_id,agency_id:row.agency_id,client_id:row.client_id,clinical_session_id:row.clinical_session_id,office_event_id:row.office_event_id,
    capture_revision:clinicalDraftRevision(row),event_type:'saved',captured_at:'2026-12-07T00:00:00.000Z',actor_kind:'user',actor_user_id:7,
    payload_encrypted:payload,payload_ciphertext_sha256:createHash('sha256').update(payload).digest('hex')};
}
beforeEach(()=>{
  vi.stubEnv('CLIENT_CHAT_ENCRYPTION_KEY_BASE64',Buffer.alloc(32,71).toString('base64'));
  vi.stubEnv('CLIENT_CHAT_ENCRYPTION_KEYS_JSON','{}');
});
afterEach(()=>vi.unstubAllEnvs());

describe('draft checkpoint encryption and capture contract',()=>{
  it('retains Unicode, blank text, and numeric-looking strings without changing their meaning',()=>{
    const row=draft();row.input_text=maybeEncryptNotePayload('');row.output_json=maybeEncryptNotePayload(JSON.stringify({sections:{A:'0',B:'false',C:'{"quoted":"text"}',D:'café 🪴'}}));
    expect(draftHistorySnapshot(row)).toMatchObject({inputText:'',output:{sections:{A:'0',B:'false',C:'{"quoted":"text"}',D:'café 🪴'}}});
  });
  it('refuses an oversized full snapshot instead of recording a truncated checkpoint',()=>{
    expect(()=>draftHistorySnapshot({...draft(),input_text:'x'.repeat(6*1024*1024)})).toThrow(/size limit/);
  });
  it('does not create history queries when activation is off',async()=>{
    const database={execute:vi.fn()},row=draft();
    expect(await captureClinicalDraftHistory(database,row,{}, {enabled:()=>false})).toBe(row);
    expect(database.execute).not.toHaveBeenCalled();
  });
  it('requires a real actor and never assigns the draft owner to an unattributed system write',async()=>{
    await expect(captureClinicalDraftHistory({execute:vi.fn()},draft(),{}, {enabled:()=>true})).rejects.toMatchObject({status:500});
    await expect(captureClinicalDraftHistory({execute:vi.fn()},draft(),{actorKind:'system'}, {enabled:()=>true})).rejects.toMatchObject({status:500});
  });
  it('does not accept a plaintext encryption stub as durable encrypted history',async()=>{
    const database={execute:vi.fn(async()=>[[]])};
    await expect(captureClinicalDraftHistory(database,draft(),{actorUserId:7},{enabled:()=>true,encrypt:value=>value})).rejects.toMatchObject({status:503});
    expect(database.execute.mock.calls.some(([sql])=>sql.startsWith('INSERT'))).toBe(false);
  });
  it('uses the persisted byte revision and retains mandatory provenance in a new checkpoint',async()=>{
    const row=draft(),database={execute:vi.fn(async sql=>sql.startsWith('INSERT')?[{insertId:17}]:[[]])};
    const result=await captureClinicalDraftHistory(database,row,{actorKind:'system',automationPrincipal:'synthetic-maintenance',eventType:'maintenance',operationId:'operation-1'},{enabled:()=>true});
    expect(result).toMatchObject({historyCheckpointId:'17',historyRevision:clinicalDraftRevision(row)});
    const [,values]=database.execute.mock.calls.find(([sql])=>sql.startsWith('INSERT'));
    expect(values).toContain('synthetic-maintenance');expect(values).toContain('operation-1');
    expect(values).not.toContain('Synthetic current narrative');
    expect(JSON.parse(maybeDecryptNotePayload(values[8])).inputText).toBe('Synthetic current narrative');
  });
});

describe('current authorization and protected history reads',()=>{
  it('checks current clinical access even when saved-version capture is disabled',async()=>{
    const f=fixture({enabled:false});
    expect(await f.reader.list({draftId:51,user:{id:7}})).toMatchObject({enabled:false,items:[]});
    expect(f.access).toHaveBeenCalledWith({id:7},2,10);
    expect(f.database.execute.mock.calls.some(([sql])=>sql.includes('FROM clinical_note_draft_history'))).toBe(false);
  });
  it('refuses deleted and archived draft histories',async()=>{
    for(const row of [null,{...draft(),archived_at:'2026-12-07'}])await expect(fixture({row}).reader.list({draftId:51,user:{id:7}})).rejects.toMatchObject({status:404});
  });
  it('reauthorizes each request and honors a newly revoked client assignment',async()=>{
    const f=fixture({denied:Object.assign(Error('Assignment revoked'),{status:403})});
    await expect(f.reader.detail({draftId:51,historyId:9,user:{id:7}})).rejects.toMatchObject({status:403});
    expect(f.database.execute.mock.calls).toHaveLength(1);
  });
  it('constrains lookup by current owner, agency, client, and encounter',async()=>{
    const f=fixture({entry:historyEntry()});
    const detail=await f.reader.detail({draftId:51,historyId:9,user:{id:7}});
    const [sql,values]=f.database.execute.mock.calls.find(([sql])=>sql.startsWith('SELECT * FROM clinical_note_draft_history'));
    expect(sql).toContain('owner_user_id <=> ?');expect(sql).toContain('clinical_session_id <=> ?');
    expect(values).toEqual([9,51,7,2,10,20,null]);
    expect(detail.text).toEqual({inputText:'Synthetic current narrative',sections:{A:'Synthetic facts'}});
    expect(detail).not.toHaveProperty('outputJson');
    expect(f.database.execute.mock.calls.at(-1)[0]).toContain('history_reads');
  });
  it('fails before revealing text if durable history-read evidence cannot be written',async()=>{
    const f=fixture({entry:historyEntry()});const execute=f.database.execute.getMockImplementation();
    f.database.execute.mockImplementation(async(sql,...rest)=>{if(sql.startsWith('INSERT'))throw Error('audit storage failure');return execute(sql,...rest);});
    await expect(f.reader.detail({draftId:51,historyId:9,user:{id:7}})).rejects.toMatchObject({status:503});
  });
  it('rejects altered ciphertext before attempting to decode it',async()=>{
    const entry=historyEntry();entry.payload_encrypted+=' ';
    await expect(fixture({entry}).reader.detail({draftId:51,historyId:9,user:{id:7}})).rejects.toMatchObject({status:503});
  });
  it('rejects a snapshot with protected identity different from its row indexes',async()=>{
    const entry=historyEntry({...draft(),client_id:11});
    await expect(fixture({entry}).reader.detail({draftId:51,historyId:9,user:{id:7}})).rejects.toMatchObject({status:503});
  });
  it('withholds decrypted text when current scope changes during the read',async()=>{
    const f=fixture({entry:historyEntry()}),execute=f.database.execute.getMockImplementation();let reads=0;
    f.database.execute.mockImplementation(async(sql,...args)=>{
      if(sql.startsWith('SELECT * FROM clinical_note_drafts') && ++reads===2)return [[{...draft(),client_id:11}]];
      return execute(sql,...args);
    });
    await expect(f.reader.detail({draftId:51,historyId:9,user:{id:7}})).rejects.toMatchObject({status:409,code:'CLINICAL_DRAFT_HISTORY_CHANGED'});
    expect(f.database.execute.mock.calls.some(([sql])=>sql.startsWith('INSERT'))).toBe(false);
  });
  it('rejects plaintext history even when its stored checksum matches',async()=>{
    const entry=historyEntry();entry.payload_encrypted=JSON.stringify(draftHistorySnapshot(draft()));entry.payload_ciphertext_sha256=createHash('sha256').update(entry.payload_encrypted).digest('hex');
    await expect(fixture({entry}).reader.detail({draftId:51,historyId:9,user:{id:7}})).rejects.toMatchObject({status:503});
  });
  it('never grants history to a guessed record ID or invalid page cursor',async()=>{
    const f=fixture();
    await expect(f.reader.detail({draftId:51,historyId:99,user:{id:7}})).rejects.toMatchObject({status:404});
    await expect(f.reader.list({draftId:51,cursor:'1 OR 1=1',user:{id:7}})).rejects.toMatchObject({status:400});
  });
});

describe('text-only restoration boundaries',()=>{
  it('keeps current chart/context metadata and discards generation/review authority',()=>{
    const current={sections:{A:'New text'},meta:{clinicalSessionId:20,structuredChart:{diagnoses:['current']},generationReceipt:'must-clear',reviewToken:'must-clear',quickSignApproved:true,sectionOverrides:{A:'Old override'},narrivaPreflight:{reviewId:9,sourceHash:'old'},draftApprovalToken:'old',narrivaReview:{approved:true}}};
    const output=restoredDraftOutput(current,{sections:{A:'Chosen historical text'},meta:{clinicalSessionId:99,structuredChart:{diagnoses:['old']},generationReceipt:'forged'}});
    expect(output).toEqual({sections:{A:'Chosen historical text'},meta:{clinicalSessionId:20,structuredChart:{diagnoses:['current']}}});
    expect(current.meta.generationReceipt).toBe('must-clear');
  });
  it.each([null,[],{A:{signature:'forged'}},{A:5}])('refuses non-text restoration sections %#',sections=>{
    expect(()=>restoredDraftOutput({}, {sections})).toThrow(/section text/);
  });
  it('restores authored guided answers while retaining current context and clearing confirmations',()=>{
    const current={meta:{smartNotes:{startTime:'09:00',endTime:'10:00',participantsMode:'Client Only',startConfirmed:true,planAccepted:true,goalProgress:{current:{rating:'Some Progress'}}}}};
    const result=restoredDraftOutput(current,{sections:{},smartNotes:{sessionFocus:'Recovered answer',interventionUse:['Practiced'],riskDetails:'Authored draft answer'}},{allowGuided:true});
    expect(result.meta.smartNotes).toEqual({...current.meta.smartNotes,sessionFocus:'Recovered answer',interventionUse:['Practiced'],riskDetails:'Authored draft answer',startConfirmed:false,endConfirmed:false,participantsConfirmed:false,planAccepted:false});
  });
  it.each([{startTime:'old time'},{goalProgress:{old:{rating:'Improved'}}},{planAccepted:true},{sessionFocus:{signature:'no'}},{interventionUse:['valid',5]},{mse:{unknownDomain:'no'}}])('rejects out-of-contract guided recovery fields %#',smartNotes=>{
    expect(()=>restoredDraftOutput({}, {sections:{},smartNotes},{allowGuided:true})).toThrow(/recorded Smart Notes answers/);
  });
  it('keeps historical saved-version copying limited to narrative and sections',()=>{
    expect(()=>restoredDraftOutput({}, {sections:{},smartNotes:{sessionFocus:'Source answer'}})).toThrow(/narrative and section text/);
  });
});
