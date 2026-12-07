import {beforeEach,expect,it,vi} from 'vitest';
import {spawnSync} from 'node:child_process';
vi.mock('../../config/database.js',()=>({default:{execute:vi.fn()},onTableWrite:vi.fn()}));
vi.mock('../../config/clinicalDatabase.js',()=>({default:{execute:vi.fn()}}));
vi.mock('../clinicalWorkArchiveRead.service.js',()=>({visibleClinicalWork:vi.fn(async rows=>rows)}));
vi.mock('../clinicalNoteCrypto.service.js',()=>({maybeDecryptNotePayload:value=>value}));
vi.mock('../clinicalNoteVersion.service.js',()=>({getEffectiveNote:vi.fn(async({note})=>note)}));
vi.mock('../intakeSectionAmendment.service.js',()=>({readIntakeAmendments:vi.fn(async()=>({amendments:[]}))}));
import {treatmentPlanIntakeFields,loadTreatmentPlanIntakeContext} from '../treatmentPlanIntakeContext.service.js';
import {clientDirectorySearch} from '../../utils/clientDirectorySearch.js';
import {clinicalThemes} from '../treatmentPlanAiContext.service.js';
vi.mock('../../models/Agency.model.js',()=>({default:{findById:vi.fn(async()=>({slug:'itsco'}))}}));
vi.mock('../staffCareEligibility.service.js',()=>({readStaffCareEligibility:vi.fn(async()=>({credentialTier:'intern_plus'}))}));
vi.mock('../narrivaPlatformSettings.service.js',()=>({applyNarrivaWritingGuidance:vi.fn(async input=>({prompt:input.prompt+' CONFIGURED_PRACTICE_GUIDANCE'}))}));
vi.mock('../clinicalKnowledgeBase.service.js',()=>({getKnowledgeBaseContext:vi.fn(async()=> 'PROGRAMMED_PLAN_EXAMPLES')}));
import {treatmentPlanWritingGuidance} from '../treatmentPlanWritingGuidance.service.js';

const imported={id:2,status:'final',confirmed_dx_json:JSON.stringify({diagnoses:[{code:'F41.1',description:'Anxiety',justification:'Persistent worry',isPrimary:true},{code:'F43.10',description:'Trauma',justification:'Documented trauma symptoms'}]}),note_body_enc:JSON.stringify({sections:{'Presenting Problem':'Worry and trauma symptoms interfere with school.','Assessment':'Clinician reviewed intake.'}})};
it('carries presenting problem and all approved diagnoses from the finalized pasted intake',()=>{
 const fields=treatmentPlanIntakeFields(imported);
 expect(fields.presentingProblem).toBe('Worry and trauma symptoms interfere with school.');expect(fields.diagnoses.map(d=>d.icd10_code)).toEqual(['F41.1','F43.10']);expect(fields.evidence).toContain('Documented trauma symptoms');
 expect(treatmentPlanIntakeFields({...imported,status:'draft'})).toBeNull();
});
it('loads the approved imported intake within the exact client and agency',async()=>{
 const db={execute:vi.fn(async()=>[[imported]])},clinical={execute:vi.fn(async()=>[[]])};
 const result=await loadTreatmentPlanIntakeContext({agencyId:2,clientId:4},{db,clinical});
 expect(result.diagnoses).toHaveLength(2);expect(db.execute.mock.calls[0][1]).toEqual([2,4]);expect(db.execute.mock.calls[0][0]).toContain("status='final'");
});
it('uses signed intake evidence when no approved imported intake exists and honors archived-work filtering',async()=>{
 const db={execute:vi.fn(async()=>[[]])};const note={id:3,provider_signed_at:'2026-12-01',note_payload:JSON.stringify({sections:{'Presenting Problem':'Difficulty with trauma reminders.'}}),metadata_json:JSON.stringify({structuredChart:{diagnoses:[{code:'F43.10',description:'Trauma'}]}})};
 const clinical={execute:vi.fn(async()=>[[note]])};
 expect((await loadTreatmentPlanIntakeContext({agencyId:2,clientId:4},{db,clinical,visible:async rows=>rows})).presentingProblem).toContain('trauma reminders');
 expect(await loadTreatmentPlanIntakeContext({agencyId:2,clientId:4},{db,clinical,visible:async()=>[]})).toBeNull();
 expect(clinical.execute.mock.calls[0][1]).toEqual([2,4]);
});
it('recognizes the requested trauma focus while retaining privacy-safe clinical themes',()=>{
 expect(clinicalThemes('Revise goal 1 to focus on trauma recovery, grounding and boundaries.')).toContain('trauma recovery and stabilization');
 expect(clinicalThemes('Synthetic Name phone 3035551111')).toEqual([]);
});
const fixture=String.raw`
import sqlite3,json,sys
r=json.load(sys.stdin);db=sqlite3.connect(':memory:')
db.create_function('CONCAT',-1,lambda *args: ''.join(str(a or '') for a in args))
db.executescript('''CREATE TABLE clients(id INT,agency_id INT,initials TEXT,full_name TEXT,identifier_code TEXT,email TEXT,contact_phone TEXT,date_of_birth TEXT);
CREATE TABLE users(id INT,first_name TEXT,last_name TEXT,email TEXT,phone_number TEXT,personal_phone TEXT,work_phone TEXT);
CREATE TABLE client_guardians(client_id INT,guardian_user_id INT);
CREATE TABLE agencies(id INT,name TEXT);CREATE TABLE client_statuses(id INT,label TEXT);
INSERT INTO clients VALUES(1,2,'QA','Synthetic Client','12345678','client@example.test','+1 (303) 555-1234','2012-04-23'),(2,9,'QT','Other Tenant','QA2','other@example.test','3035551234','2012-04-23');
INSERT INTO users VALUES(7,'Pat','Guardian','pat@example.test','720-555-4321',NULL,NULL);INSERT INTO client_guardians VALUES(1,7),(2,7);''')
print(json.dumps([r[0] for r in db.execute('SELECT c.id FROM clients c LEFT JOIN users provider ON 1=0 LEFT JOIN agencies org ON 1=0 LEFT JOIN client_statuses cs ON 1=0 WHERE c.agency_id=2'+r['sql'],r['params'])]))
`;
it.each(['12345678','2012-04-23','4/23/2012','3035551234','(303) 555-1234','+1 303 555 1234','303.555.1234','7205554321','Pat Guardian','pat@example.test','client@example.test'])('finds by %s without returning another tenant',search=>{
 const filter=clientDirectorySearch(search);const result=spawnSync('python3',['-c',fixture],{input:JSON.stringify(filter),encoding:'utf8'});
 expect(result.stderr).toBe('');expect(result.status).toBe(0);expect(JSON.parse(result.stdout)).toEqual([1]);
});

it('uses the configured plan-writing guidance and reference examples for updater requests',async()=>{
 const guidance=await treatmentPlanWritingGuidance({agencyId:2,userId:7});
 expect(guidance).toContain('CONFIGURED_PRACTICE_GUIDANCE');expect(guidance).toContain('PROGRAMMED_PLAN_EXAMPLES');expect(guidance.length).toBeGreaterThan(200);
});

it('selects the latest approved intake and excludes additional assessments and restricted notes',async()=>{
 const db={execute:vi.fn(async()=>[[{...imported,finalized_at:'2026-11-01'}]])};
 const signed={id:5,provider_signed_at:'2026-12-01',note_payload:JSON.stringify({sections:{'Presenting Problem':'More recent approved intake.'}})};
 const clinical={execute:vi.fn(async()=>[[signed]])};
 expect((await loadTreatmentPlanIntakeContext({agencyId:2,clientId:4},{db,clinical})).sourceIntakeNoteId).toBe(5);
 for(const metadata of [{assessmentContext:{assessmentKind:'additional'}},{restricted:true},{privatePsychotherapyNote:true}]){
  clinical.execute.mockResolvedValue([[{...signed,metadata_json:JSON.stringify(metadata)}]]);
  expect((await loadTreatmentPlanIntakeContext({agencyId:2,clientId:4},{db,clinical})).sourceImportedIntakeId).toBe(2);
 }
});
it('retains the explicitly approved primary diagnosis when it appears after another diagnosis',()=>{
 const fields=treatmentPlanIntakeFields({...imported,confirmed_dx_json:JSON.stringify({diagnoses:[{code:'F41.1'},{code:'F43.10',isPrimary:true}]})});
 expect(fields.diagnoses.map(row=>row.is_primary)).toEqual([0,1]);
});

it('uses the approved diagnosis amendment time independently of the original intake service date',()=>{
 const fields=treatmentPlanIntakeFields({id:7,provider_signed_at:'2026-11-01',clinical_version_number:2,clinical_version_signatures:[{signedAt:'2026-12-06T16:00:00Z'}],metadata_json:{dateOfService:'2026-11-01',structuredChart:{diagnoses:[{code:'F41.1',justification:'Amended rationale'}]}},note_payload:'{}'},{signed:true});expect(fields.diagnosisDocumentedAt).toBe('2026-12-06T16:00:00Z');expect(fields.diagnosisApprovedAt).toBe('2026-12-06T16:00:00Z');
});
