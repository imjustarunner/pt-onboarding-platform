import {expect,it,vi} from 'vitest';
const m=vi.hoisted(()=>({main:vi.fn(),clinical:vi.fn()}));
vi.mock('../../config/database.js',()=>({default:{execute:m.main},onTableWrite:vi.fn()}));
vi.mock('../../config/clinicalDatabase.js',()=>({default:{execute:m.clinical}}));
vi.mock('../billingReportIngest.service.js',()=>({listBillingEncountersForClient:vi.fn(async()=>[])}));
vi.mock('../../utils/noteAidClientAgency.js',()=>({collectChartScope:vi.fn(async()=>({agencyIds:[2],clientIds:[5]}))}));
vi.mock('../clinicalNoteCrypto.service.js',()=>({maybeDecryptNotePayload:value=>value}));
vi.mock('../intakeSectionAmendment.service.js',()=>({readIntakeAmendments:vi.fn(async({source})=>({diagnoses:source.reviewedDiagnoses || []}))}));
import {listClientMedicalRecordRows} from '../medicalRecordList.service.js';
it('lists the actual imported intake as a nonbillable document with source date and no fabricated visit or claim',async()=>{
 m.main.mockImplementation(async sql=>sql.includes('client_intake_note_drafts')?[[{id:12,client_id:5,agency_id:2,status:'draft',service_code:'H0031',session_context_enc:JSON.stringify({source:'client_records_import',nonBillable:true}),scrubbed_input_enc:'Intake Date: 7/29/2026',created_at:'2026-11-17'}]]:sql.includes('SELECT timezone')?[[{timezone:'America/Denver'}]]:[[]]);m.clinical.mockResolvedValue([[]]);
 expect(await listClientMedicalRecordRows({agencyId:2,clientId:5})).toEqual([expect.objectContaining({record_key:'intake:12',intake_draft_id:12,source_client_id:5,service_date:'2026-07-29',created_at:'2026-11-17',non_billable:true,clinical_session_id:null,clinical_note_id:null})]);
 expect(m.main.mock.calls.find(([sql])=>sql.includes('client_intake_note_drafts'))).toEqual([expect.stringContaining("status!='failed'"),[5,2]]);expect(m.clinical.mock.calls.some(([sql])=>/INSERT|UPDATE/.test(sql))).toBe(false);
});

it('cuts off upcoming and ongoing sessions before querying the newest medical record entries', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-22T02:00:00Z'));
  try {
    m.main.mockClear();
    m.clinical.mockClear();
    m.main.mockImplementation(async sql => {
      if (sql.includes('SELECT timezone')) return [[{ timezone: 'America/Denver' }]];
      if (sql.includes('FROM appointments a')) return [[
        { id: 9, client_id: 5, agency_id: 2, provider_user_id: 8, start_at: '2026-11-22 01:30:00', end_at: '2026-11-22 02:30:00', status: 'confirmed', service_code: '90837' },
        { id: 8, client_id: 5, agency_id: 2, provider_user_id: 8, start_at: '2026-11-21 22:00:00', end_at: '2026-11-21 23:00:00', status: 'completed', service_code: '90837' }
      ]];
      return [[]];
    });
    m.clinical.mockResolvedValue([[]]);
    const rows = await listClientMedicalRecordRows({ agencyId: 2, clientId: 5, limit: 1 });
    expect(rows).toHaveLength(1);
    expect(rows[0].appointment_id).toBe(8);
    expect(m.main.mock.calls.find(([sql]) => sql.includes('FROM appointments a'))[0]).toMatch(/UTC_TIMESTAMP\(\)[\s\S]+LIMIT 1/);
    expect(m.clinical.mock.calls.find(([sql]) => sql.includes('FROM clinical_sessions cs'))[0]).toMatch(/UTC_TIMESTAMP\(\)[\s\S]+LIMIT 1/);
  } finally { vi.useRealTimers(); }
});

it('labels another provider’s exact saved workspace draft in the medical record without reading draft text',async()=>{
 m.main.mockImplementation(async(sql,args)=>{
  if(sql.includes('SELECT timezone'))return [[{timezone:'America/Denver'}]];
  if(sql.includes('FROM clinical_note_drafts')){expect(args).toContain(8);expect(sql.split('FROM clinical_note_drafts')[0]).not.toContain('output_json');return [[{id:77,user_id:8,agency_id:2,client_id:5,clinical_session_id:91}]];}
  return [[]];
 });
 m.clinical.mockImplementation(async sql=>sql.includes('FROM clinical_sessions cs')?[[{id:91,agency_id:2,client_id:5,provider_user_id:8,scheduled_start_at:'2026-11-01 15:00:00',scheduled_end_at:'2026-11-01 16:00:00',service_code:'H0004',appointment_id:12}]]:[[]]);
 const rows=await listClientMedicalRecordRows({agencyId:2,clientId:5});expect(rows).toContainEqual(expect.objectContaining({clinical_session_id:91,note_status:'draft',draft_id:77,draft_owner_user_id:8}));
});

it('gets signed clinical fields from the approved note with users in a separate database',async()=>{
 m.main.mockImplementation(async sql=>sql.includes('SELECT timezone')?[[{timezone:'America/Denver'}]]:sql.includes('FROM users')?[[{id:8,first_name:'Synthetic',last_name:'Clinician'}]]:sql.includes('FROM clinical_note_drafts')?[[{id:77,user_id:8,agency_id:2,client_id:5,clinical_session_id:91}]]:[[]]);
 m.clinical.mockImplementation(async sql=>{
   if(sql.includes('JOIN users'))throw new Error('users belongs to the application database');
   if(sql.includes('FROM clinical_notes n'))return [[{id:19,agency_id:2,client_id:5,clinical_session_id:91,provider_signed_at:'2026-12-08',provider_signed_by_user_id:8,
     metadata_json:{structuredChart:{diagnoses:[{code:'OLD'}]}},effective_revision_id:10,signed_chart:{diagnoses:[{icd10Code:'F41.1'},{icd10_code:'F43.21'}]},signed_encounter:{locationLabel:'Synthetic office',placeOfService:'11'}}]];
   if(sql.includes('FROM clinical_sessions cs'))return [[{id:91,client_id:5,agency_id:2,provider_user_id:8,scheduled_start_at:'2026-01-01 12:00:00',service_code:'90791',place_of_service:null}]];
   if(sql.includes('FROM clinical_claims'))return [[{id:3,clinical_session_id:91,agency_id:2,client_id:5,place_of_service:'10'}]];
   return [[]];
 });
 const [record]=await listClientMedicalRecordRows({agencyId:2,clientId:5});
 expect(record).toMatchObject({clinical_note_id:19,note_status:'signed',service_location_label:'Synthetic office',place_of_service:'11',diagnosis_text:'F41.1; F43.21',clinical_claim_id:3,provider_last_name:'Clinician'});
 expect(record).not.toHaveProperty('draft_id');
});
