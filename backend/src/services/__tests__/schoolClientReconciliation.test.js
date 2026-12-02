import {beforeEach,expect,it,vi} from 'vitest';
vi.mock('../../config/database.js',()=>({default:{}}));
import {buildSchoolReconciliation,applySchoolUpdateRecords,schoolReconciliationSnapshot,atomicSchoolClinicalConnection} from '../schoolClientReconciliation.service.js';
const records=()=>[
 {id:1,agency_id:4,organization_id:8,client_type:'school',full_name:'SamRiv',initials:'SamRiv',date_of_birth:null,created_at:'2025-01-01',submission_date:'2025-01-01',status:'ACTIVE',client_status_id:12,provider_id:40,service_day:'Tuesday',roi_expires_at:'2025-01-01',onboarding_docs_json:{recordsImport:{status:'pending'},paperProcessing:{documentId:77}},demographics_phi_enc:null,updated_by_user_id:null},
 {id:2,agency_id:4,organization_id:8,client_type:'school',full_name:'Samuel Rivera',initials:'Sam Riv',date_of_birth:'2016-07-16',created_at:'2026-11-27',submission_date:'2026-11-27',status:'ACTIVE',client_status_id:13,provider_id:null,service_day:null,roi_expires_at:'2030-01-01',onboarding_docs_json:{recordsImport:{status:'complete',revision:3}},demographics_phi_enc:{fixture:true},updated_by_user_id:null}
];
it.each([1,2])('preserves older school care and richer completed updates regardless of keeper %s',keepId=>{
 const plan=buildSchoolReconciliation(records(),keepId);expect(plan.care.id).toBe(1);expect(plan.updates.id).toBe(2);
 expect(plan.patch).toMatchObject({client_status_id:12,provider_id:40,service_day:'Tuesday',roi_expires_at:'2025-01-01',full_name:'Samuel Rivera',date_of_birth:'2016-07-16'});
});
it('does not confuse a recently edited older school record with the newer import',()=>{
 const rows=records();rows[0].updated_at='2026-12-02';rows[1].updated_at='2026-11-27';
 expect(buildSchoolReconciliation(rows,1).updates.id).toBe(2);
});
it.each(['agency','birthDate','legalName','missingKeep'])('rejects an unsafe %s reconciliation',kind=>{
 const rows=records();if(kind==='agency')rows[1].agency_id=5;if(kind==='birthDate')rows[0].date_of_birth='2016-07-17';if(kind==='legalName')rows[0].full_name='Samira Rivers';
 expect(()=>buildSchoolReconciliation(rows,kind==='missingKeep'?3:1)).toThrow();
});
it('keeps original school consents and preserves completed import state instead of combining consent grants',async()=>{
 const plan=buildSchoolReconciliation(records(),1),db={execute:vi.fn(async()=>[[]])};
 await applySchoolUpdateRecords(db,plan,{actorUserId:9});
 const [sql,params]=db.execute.mock.calls.find(([sql])=>sql.startsWith('UPDATE clients'));
 const names=[...sql.matchAll(/([a-z_]+)=\?/g)].map(match=>match[1]);const saved=Object.fromEntries(names.map((name,i)=>[name,params[i]]));
 const docs=JSON.parse(saved.onboarding_docs_json);expect(docs.recordsImport).toEqual({status:'complete',revision:3});expect(docs.paperProcessing).toEqual({documentId:77});
 expect(saved.roi_expires_at).toBe('2025-01-01');expect(saved.client_status_id).toBe(12);
});
it('binds the review token to assignment and imported-record changes and excludes unrelated agency records',async()=>{
 const plan=buildSchoolReconciliation(records(),1);let row=[];
 const db={execute:vi.fn(async sql=>[sql.includes('FROM client_provider_assignments')?row:[]])};
 const first=await schoolReconciliationSnapshot(db,plan);row=[{id:1,client_id:1,provider_user_id:40,service_day:'Tuesday'}];
 expect((await schoolReconciliationSnapshot(db,plan)).token).not.toBe(first.token);
 db.execute.mockImplementation(async sql=>[sql.includes('FROM client_service_enrollments')?[{agency_id:99}]:[]]);
 await expect(schoolReconciliationSnapshot(db,plan)).rejects.toHaveProperty('status',409);
});
it('executes clinical writes through the main transaction with the verified clinical schema',async()=>{
 const main={execute:vi.fn(async()=>[[{server_uuid:'local-server',database_name:'main_fixture'}]])};
 const clinical={execute:vi.fn(async()=>[[{server_uuid:'local-server',database_name:'care_fixture'}]])};
 const atomic=await atomicSchoolClinicalConnection(main,clinical);await atomic.execute('UPDATE clinical_treatment_plans SET client_id=? WHERE client_id=?',[1,2]);
 expect(main.execute).toHaveBeenCalledWith('UPDATE `care_fixture`.clinical_treatment_plans SET client_id=? WHERE client_id=?',[1,2]);
});
it('refuses a two-server merge instead of risking a partially committed client',async()=>{
 const main={execute:vi.fn(async()=>[[{server_uuid:'server-a',database_name:'main'}]])};
 const clinical={execute:vi.fn(async()=>[[{server_uuid:'server-b',database_name:'care'}]])};
 await expect(atomicSchoolClinicalConnection(main,clinical)).rejects.toHaveProperty('status',409);
});

it('prefers completed legal-name update work over a recently edited initials-only chart and permits a reviewed source override',()=>{
 const rows=records();rows[0].onboarding_docs_json.recordsImport={status:'complete'};rows[0].demographics_phi_enc={fixture:true};rows[0].updated_at='2026-12-02';rows[1].updated_at='2026-11-27';
 expect(buildSchoolReconciliation(rows,1).updates.id).toBe(2);expect(buildSchoolReconciliation(rows,1,{updateSourceId:1}).updates.id).toBe(1);
 expect(()=>buildSchoolReconciliation(rows,1,{updateSourceId:99})).toThrow();
});

it('preserves original school chronology when a combined chart is reconciled with a third duplicate',()=>{
 const rows=records();const combined={...rows[1],submission_date:'2025-01-01',client_status_id:12,provider_id:40,
  onboarding_docs_json:{...rows[1].onboarding_docs_json,schoolCareOrigin:{clientId:1,submissionDate:'2025-01-01',createdAt:'2025-01-01'}}};
 const third={...rows[0],id:3,submission_date:'2025-06-01',created_at:'2025-06-01',client_status_id:13};
 expect(buildSchoolReconciliation([combined,third],combined.id).care.client_status_id).toBe(12);
});
