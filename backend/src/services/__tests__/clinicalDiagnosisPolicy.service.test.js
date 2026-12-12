import {beforeEach,it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({primary:vi.fn(),clinical:vi.fn(),insurance:vi.fn(),rules:vi.fn()}));
vi.mock('../clinicalNoteCrypto.service.js',()=>({maybeEncryptNotePayload:value=>`encrypted:${value}`,maybeDecryptNotePayload:value=>String(value).replace(/^encrypted:/,'')}));
vi.mock('../../config/database.js',()=>({default:{execute:m.primary}}));
vi.mock('../../config/clinicalDatabase.js',()=>({default:{execute:m.clinical}}));
vi.mock('../clientInsurance.service.js',()=>({readClientInsurance:m.insurance}));
vi.mock('../billingPayerRules.service.js',async original=>({...await original(),loadBillingPayerRules:m.rules}));
vi.mock('../currentClinicalDiagnoses.service.js',()=>({loadCurrentClinicalDiagnoses:vi.fn(async()=>({diagnoses:(await m.clinical('SELECT * FROM clinical_diagnoses'))[0],source:{kind:'chart'},excluded:[]}))}));
import {assertClientDiagnosisPolicy,evaluateClientDiagnosisPolicy,saveDiagnosisReview,saveSupervisorDiagnosisPermission,validateDiagnosisWrite} from '../clinicalDiagnosisPolicy.service.js';
let diagnoses,review,credential,documents,assignment;
beforeEach(()=>{
 vi.resetAllMocks();m.insurance.mockResolvedValue({primary:{programType:'medicaid'}});m.rules.mockResolvedValue({payerPrograms:[]});diagnoses=[{id:4,icd10_code:'F41.1',description:'Generalized anxiety disorder',justification:'Source-supported symptoms and functional impairment.',is_primary:1,created_at:'2026-11-01'}];review=null;credential='MA, LPC';documents=[{id:7}];assignment={id:1,credential:'MA, LPC'};
 m.clinical.mockImplementation(async sql=>{if(sql.startsWith('INSERT'))return[{insertId:22}];if(sql.includes('clinical_diagnosis_reviews'))return[review?[review]:[]];if(sql.includes('clinical_diagnoses'))return[diagnoses];if(sql.includes('clinical_supervisor_diagnosis_permissions'))return[[]];throw Error('Unexpected clinical query');});
 m.primary.mockImplementation(async sql=>{if(sql.includes('client_phi_documents'))return[documents];if(sql.includes('supervisor_assignments')&&sql.includes('JOIN users'))return[assignment?[assignment]:[]];if(sql.includes('supervisor_assignments'))return[[]];if(sql.includes('FROM users'))return[[{id:9,role:'provider',credential}]];if(sql.includes('FROM clients'))return[[{id:3,agency_id:2,date_of_birth:'2010-11-04'}]];if(sql.includes('FROM agencies'))return[[{feature_flags:{}}]];throw Error('Unexpected primary query');});
});

it.each([
 {role:'intern'}, {role:'intern_plus'}, {role:'provider',agency_role:'intern'},
 {role:'provider',title:'Clinical Intern'}, {role:'provider',employment_type:'internship'}
])('uses the clinical intern classification for a BA clinician: %j',async identity=>{
 const original=m.primary.getMockImplementation();
 let actor={id:9,credential:'BA',...identity};
 m.primary.mockImplementation((sql,...args)=>sql.includes('FROM users')?Promise.resolve([[actor]]):original(sql,...args));
 const args={agencyId:2,clientId:3,providerUserId:9,serviceCode:'90834',diagnoses:[{code:'F41.1',justification:'Reviewed symptoms and clinical impairment.'}]};
 const internResult=await evaluateClientDiagnosisPolicy(args);
 await expect(validateDiagnosisWrite({agencyId:2,clientId:3,createdByUserId:9,icd10Code:'F41.1',justification:'Reviewed evidence.'})).resolves.toBeUndefined();
 actor={id:9,role:'provider',credential:'MA, Unlicensed Masters'};
 expect(internResult).toEqual(await evaluateClientDiagnosisPolicy(args));
 expect(internResult.blockers.join(' ')).not.toContain('require a verified diagnosing clinician');
});
it('evaluates frozen per-diagnosis justification rather than accepting a mutable chart replacement',async()=>{const result=await evaluateClientDiagnosisPolicy({agencyId:2,clientId:3,providerUserId:9,serviceCode:'90834',dateOfService:'2026-11-03',diagnosisCodes:['F41.1'],diagnoses:[{code:'F41.1',justification:''}]});expect(result.ready).toBe(false);expect(result.blockers.join(' ')).toContain('separate clinical justification');});
it('recognizes outside-document evidence attached to the same diagnosis',async()=>{diagnoses=[{...diagnoses[0],icd10_code:'F90.2'}];review={id:11,diagnosis_id:4,evidence_document_ids_json:'[7]',reviewed_at:'2026-11-03'};const result=await evaluateClientDiagnosisPolicy({agencyId:2,clientId:3,providerUserId:9,serviceCode:'90791',dateOfService:'2026-11-03',diagnosisCodes:['F90.2']});expect(result.ready).toBe(true);});
it('does not require a disorder or manufacture one for H0002 screening',async()=>{expect(await evaluateClientDiagnosisPolicy({agencyId:2,clientId:3,serviceCode:'H0002',diagnosisCodes:['R69']})).toMatchObject({ready:true});expect(m.primary).not.toHaveBeenCalled();expect(m.clinical).not.toHaveBeenCalled();});
it('rejects documentation IDs belonging to another client before persisting a review',async()=>{documents=[];await expect(saveDiagnosisReview({agencyId:2,clientId:3,diagnosisId:4,actorUserId:9,input:{reason:'Review supporting evidence',evidenceDocumentIds:[88]}})).rejects.toMatchObject({status:400});expect(m.clinical.mock.calls.some(([sql])=>sql.startsWith('INSERT'))).toBe(false);});
it('does not allow an unlicensed author to attest a qualified clinician evaluation',async()=>{credential='BA';await expect(saveDiagnosisReview({agencyId:2,clientId:3,diagnosisId:4,actorUserId:9,input:{reason:'Review supporting evidence',evaluationNote:'Documented evaluation'}})).rejects.toMatchObject({status:403});});
it('appends evidence with review author and reason, preserving prior signed context',async()=>{await saveDiagnosisReview({agencyId:2,clientId:3,diagnosisId:4,actorUserId:9,input:{reason:'Reviewed source medical records',evidenceDocumentIds:[7]}});expect(m.clinical).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO clinical_diagnosis_reviews'),expect.arrayContaining(['encrypted:Reviewed source medical records',9]));expect(m.clinical.mock.calls.some(([sql])=>/UPDATE clinical_notes|DELETE/.test(sql))).toBe(false);});
it('requires the actual assigned licensed supervisor for non-F authorization',async()=>{assignment=null;await expect(saveSupervisorDiagnosisPermission({agencyId:2,providerUserId:5,actorUserId:9,input:{allowNonFPrimary:true,reason:'Approved covered contextual codes'}})).rejects.toMatchObject({status:403});});
it('does not misclassify an unlicensed bachelor as an intern authorized for F codes',async()=>{credential='Unlicensed bachelor\'s level';await expect(validateDiagnosisWrite({agencyId:2,clientId:3,createdByUserId:9,icd10Code:'F41.1',justification:'Evidence'})).rejects.toMatchObject({status:403});});

it('preserves the original qualified evaluator when a later reviewer records follow-up',async()=>{review={id:11,diagnosis_id:4,evaluation_note:'Earlier qualified evaluation',qualified_evaluator_user_id:77,evaluation_authored_at:'2026-10-01',reviewed_at:'2026-10-01'};credential='BA';await saveDiagnosisReview({agencyId:2,clientId:3,diagnosisId:4,actorUserId:9,input:{reason:'Reviewed existing evaluation; no new diagnosis'}});const insert=m.clinical.mock.calls.find(([sql])=>sql.startsWith('INSERT'));expect(insert[1].slice(4,7)).toEqual(['encrypted:Earlier qualified evaluation',77,'2026-10-01']);expect(insert[1].at(-1)).toBe(9);});
it('rejects future precipitating event months',async()=>{await expect(saveDiagnosisReview({agencyId:2,clientId:3,diagnosisId:4,actorUserId:9,input:{reason:'Review',stressorEventMonth:'2099-01'}})).rejects.toMatchObject({status:400});});

it('encrypts newly documented evaluation and review reasons before persistence',async()=>{await saveDiagnosisReview({agencyId:2,clientId:3,diagnosisId:4,actorUserId:9,input:{reason:'Reviewed synthetic symptoms.',evaluationNote:'Source-supported synthetic assessment.'}});const [,values]=m.clinical.mock.calls.find(([sql])=>sql.startsWith('INSERT'));expect(values[4]).toBe('encrypted:Source-supported synthetic assessment.');expect(values[8]).toBe('encrypted:Reviewed synthetic symptoms.');});

it('does not bypass bachelor F-code checks for an H0002 with an explicit frozen diagnosis',async()=>{credential='BA';const result=await evaluateClientDiagnosisPolicy({agencyId:2,clientId:3,providerUserId:9,serviceCode:'H0002',note:{metadata_json:{structuredChart:{diagnoses:[{code:'F41.1',justification:'Reviewed synthetic evidence.'}]}}}});expect(result.ready).toBe(false);expect(result.blockers.join(' ')).toContain('require a verified diagnosing clinician');});
it('does not impose an unrelated chart diagnosis on a pure H0002 R69 screening',async()=>{credential='BA';diagnoses=[{...diagnoses[0],icd10_code:'F41.1'}];const result=await evaluateClientDiagnosisPolicy({agencyId:2,clientId:3,providerUserId:9,serviceCode:'H0002',note:{metadata_json:{structuredChart:{diagnoses:[{code:'R69'}]}}}});expect(result.ready).toBe(true);expect(m.clinical).not.toHaveBeenCalled();});

it('still checks an explicit frozen F diagnosis when an H0002 claim supplies R69',async()=>{credential='BA';const result=await evaluateClientDiagnosisPolicy({agencyId:2,clientId:3,providerUserId:9,serviceCode:'H0002',diagnosisCodes:['R69'],note:{metadata_json:{structuredChart:{diagnoses:[{code:'F41.1',justification:'Reviewed synthetic evidence.'}]}}}});expect(result.ready).toBe(false);expect(result.blockers.join(' ')).toContain('require a verified diagnosing clinician');});

it('rejects malformed evidence document input without a write',async()=>{await expect(saveDiagnosisReview({agencyId:2,clientId:3,diagnosisId:4,actorUserId:9,input:{reason:'Review',evidenceDocumentIds:'7'}})).rejects.toMatchObject({status:400});expect(m.clinical.mock.calls.some(([sql])=>sql.startsWith('INSERT'))).toBe(false);});

it.each(['diagnosisCodes','diagnosis_codes'])('checks explicit H0002 %s metadata without a structured diagnosis object',async field=>{credential='BA';const result=await evaluateClientDiagnosisPolicy({agencyId:2,clientId:3,providerUserId:9,serviceCode:'H0002',note:{metadata_json:{[field]:['F41.1']}}});expect(result.ready).toBe(false);expect(result.blockers.join(' ')).toContain('require a verified diagnosing clinician');expect(result.blockers.join(' ')).toContain('separate clinical justification');});
it('does not borrow a later chart justification to cure an immutable signed snapshot',async()=>{const result=await evaluateClientDiagnosisPolicy({agencyId:2,clientId:3,providerUserId:9,serviceCode:'90834',diagnosisCodes:['F41.1'],note:{clinical_version_id:12,diagnostic_justification:null,metadata_json:{}}});expect(result.ready).toBe(false);expect(result.blockers.join(' ')).toContain('separate clinical justification');});
it('retains an actual frozen legacy primary rationale while requiring frozen secondary rationale',async()=>{const args={agencyId:2,clientId:3,providerUserId:9,serviceCode:'90834',diagnosisCodes:['F41.1'],note:{clinical_version_id:12,diagnostic_justification:'Signed original rationale.',metadata_json:{}}};expect((await evaluateClientDiagnosisPolicy(args)).ready).toBe(true);const result=await evaluateClientDiagnosisPolicy({...args,diagnosisCodes:['F41.1','Z63.4']});expect(result.blockers).toContain('Z63.4: a separate clinical justification is required.');});

it('accepts a verified event month from the unsigned intake and rejects a month after the encounter',async()=>{
 const dateOfService='2026-11-04';
 const diagnosis={code:'F43.22',justification:'Synthetic evidence of clinically relevant impairment.'};
 const args={agencyId:2,clientId:3,providerUserId:9,serviceCode:'90791',dateOfService};
 const evaluate=stressorEventMonth=>evaluateClientDiagnosisPolicy({...args,diagnoses:[{...diagnosis,stressorEventMonth}]});
 expect(await evaluate('2026-09')).toMatchObject({ready:true});
 expect(await evaluate('2026-12')).toMatchObject({ready:false,alerts:[expect.objectContaining({code:'adjustment_event_month_required'})]});
});


it.each([null,1,0])('uses explicit supervisor restriction %s for an unlicensed master’s Medicaid note',async permission=>{
 credential='MA, Unlicensed Masters';
 diagnoses=[{...diagnoses[0],icd10_code:'R45.82'}];
 const clinical=m.clinical.getMockImplementation(),primary=m.primary.getMockImplementation();
 m.clinical.mockImplementation((sql,...args)=>sql.includes('clinical_supervisor_diagnosis_permissions')?Promise.resolve([permission===null?[]:[{allow_non_f_primary:permission}]]):clinical(sql,...args));
 m.primary.mockImplementation((sql,...args)=>sql.includes('supervisor_assignments')?Promise.resolve([[{supervisor_id:80}]]):primary(sql,...args));
 const args={agencyId:2,clientId:3,providerUserId:9,serviceCode:'H0004',dateOfService:'2026-12-06',progressSignature:true};
 const result=await evaluateClientDiagnosisPolicy(args);
 expect(result.ready).toBe(permission!==0);
 if(permission===0) await expect(assertClientDiagnosisPolicy(args)).rejects.toMatchObject({status:409,code:'DIAGNOSIS_REVIEW_REQUIRED',issues:[expect.objectContaining({field:'supervisorPermission',icd10Code:'R45.82'})]});
 expect(result.blockers.join(' ')).not.toContain("bachelor's-level");
});
it.each([{primary:{programType:'commercial'}},{primary:{programType:'medicaid',terminationDate:'2026-11-30'}},{primary:{programType:'medicaid',effectiveDate:'2027-01-01'}},null])('requires current confirmed Medicaid coverage for a non-F primary: %j',async insurance=>{
 diagnoses=[{...diagnoses[0],icd10_code:'R45.82'}];
 m.insurance.mockResolvedValue(insurance);
 const result=await evaluateClientDiagnosisPolicy({agencyId:2,clientId:3,providerUserId:9,serviceCode:'H0004',dateOfService:'2026-12-06'});
 expect(result.issues).toContainEqual(expect.objectContaining({code:'diagnosis_non_f_medicaid_only'}));
});

it.each(['90791','H0031'])('binds unknown-month acknowledgment to the reviewed %s diagnoses',async serviceCode=>{
  const args={agencyId:2,clientId:3,providerUserId:9,serviceCode,dateOfService:'2026-12-09'};
  const diagnosis={code:'F43.22',justification:'Synthetic evidence of impairment.'};
  const evaluate=(row,codes,extra={})=>evaluateClientDiagnosisPolicy({...args,...extra,diagnoses:[row],intakeAcknowledgedCodes:codes});
  expect((await evaluate(diagnosis,[])).ready).toBe(false);
  expect(await evaluate(diagnosis,['F43.22'])).toMatchObject({ready:true,acknowledgedCodes:['F43.22']});
  expect((await evaluate({...diagnosis,stressorEventMonth:'2026-11'},[])).ready).toBe(true);
  for(const row of [{...diagnosis,stressorEventMonth:'2027-01'},{...diagnosis,stressorEventMonth:'unknown'}]){
    await expect(evaluate(row,['F43.22'])).rejects.toMatchObject({status:409});
  }
  await expect(evaluate(diagnosis,['F43.21'])).rejects.toMatchObject({status:409});
  expect((await evaluate({...diagnosis,justification:''},['F43.22'])).ready).toBe(false);
  expect((await evaluate(diagnosis,['F43.22'],{serviceCode:'90837'})).ready).toBe(false);
});
