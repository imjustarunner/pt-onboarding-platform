import { beforeEach, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ execute: vi.fn(), clinical: vi.fn(), billing: vi.fn(), decrypt: vi.fn(), insurance: vi.fn(), signedIntake: vi.fn() }));
vi.mock('../../models/clinical/ClinicalNote.model.js', () => ({ default: { hasSignedIntakeForClient: mocks.signedIntake } }));
vi.mock('../../config/database.js', () => ({ default: { execute: mocks.execute } }));
vi.mock('../../config/clinicalDatabase.js', () => ({ default: { execute: mocks.clinical } }));
vi.mock('../billingReportIngest.service.js', () => ({ listBillingDiagnosesForClient: mocks.billing }));
vi.mock('../intakeResponsesEncryption.service.js', () => ({ decryptIntakeSubmissionRows: mocks.decrypt }));
vi.mock('../clientInsurance.service.js',()=>({readClientInsurance:mocks.insurance}));
vi.mock('../clientChartRecordRead.service.js',()=>({readChartRecord:vi.fn(async()=>({value:{parsed:{diagnoses:[{icd10Code:'R69',description:'Source concern'}]}}}))}));
vi.mock('../currentClinicalDiagnoses.service.js',async()=>{const {resolveCurrentClinicalDiagnoses}=await vi.importActual('../currentClinicalDiagnoses.service.js');return {loadCurrentClinicalDiagnoses:vi.fn(async(scope,options)=>resolveCurrentClinicalDiagnoses({chartDiagnoses:options.chartDiagnoses}))};});
import { loadClientExchangeSummary } from '../clientExchangeSummary.service.js';
beforeEach(() => { vi.clearAllMocks(); mocks.signedIntake.mockResolvedValue(false); mocks.insurance.mockResolvedValue(null); mocks.execute.mockResolvedValue([[]]); mocks.clinical.mockResolvedValue([[]]); mocks.billing.mockResolvedValue([]); });
it('uses active clinical diagnoses and latest plan over older intake', async () => {
  mocks.clinical.mockImplementation(async sql => [sql.includes('clinical_diagnoses') ? [{ icd10_code: 'F41.1', description: 'Anxiety' }] : [{ status: 'active', presenting_problem: 'Plan concern', updated_at: '2026-09-20' }]]);
  const summary = await loadClientExchangeSummary({ client: { id: 3, agency_id: 2, intake_preferences_json: { presentingConcern: 'Intake concern', submittedAt: '2026-08-01' } } });
  expect(summary).toMatchObject({ diagnoses: ['F41.1 — Anxiety'], presentingProblems: ['Plan concern'], presentingProblemSource: 'Treatment plan' });
  expect(mocks.billing).not.toHaveBeenCalled();
  expect(mocks.clinical.mock.calls.every(([, args]) => args[0] === 2 && args[1] === 3)).toBe(true);
});
it('decrypts intake before extracting concerns and keeps billing history out of current clinical diagnoses', async () => {
  mocks.execute.mockResolvedValueOnce([[{ id: 6, client_id: 3, submitted_at: '2026-09-29', payload_encrypted: 'encrypted' }]]).mockResolvedValueOnce([[{ intake_submission_id: 6, client_id: 3 }]]);
  mocks.decrypt.mockImplementation(rows => { rows[0].intake_data = { responses: { clients: [{ main_reason_for_therapy: 'Latest intake' }] } }; });
  mocks.billing.mockResolvedValue([{ code: 'F43.2' }]);
  const summary = await loadClientExchangeSummary({ client: { id: 3, agency_id: 2 } });
  expect(summary).toMatchObject({ diagnoses: [], presentingProblems: ['Latest intake'], presentingProblemSource: 'Intake' });
});
it('tolerates unprovisioned clinical tables, but surfaces database failures', async () => {
  mocks.clinical.mockRejectedValue({ code: 'ER_NO_SUCH_TABLE' });
  expect((await loadClientExchangeSummary({ client: { id: 3, agency_id: 2 } })).diagnoses).toEqual([]);
  mocks.clinical.mockRejectedValue(new Error('Connection failed'));
  await expect(loadClientExchangeSummary({ client: { id: 3, agency_id: 2 } })).rejects.toThrow('Connection failed');
});

it('includes the newest finalized imported intake in latest-source selection', async () => {
  mocks.execute.mockImplementation(async sql => [sql.includes('client_intake_note_drafts') ? [{ status: 'final', note_sections_json_enc: JSON.stringify([{ key: 'Presenting Problem', body: 'New imported concern' }]), finalized_at: '2026-09-30' }] : []]);
  mocks.clinical.mockImplementation(async sql => [sql.includes('clinical_treatment_plans') ? [{ status: 'active', presenting_problem: 'Older plan', updated_at: '2026-09-20' }] : []]);
  const summary = await loadClientExchangeSummary({ client: { id: 3, agency_id: 2 } });
  expect(summary).toMatchObject({ presentingProblems: ['New imported concern'], presentingProblemSource: 'Intake' });
});
it('includes only explicitly imported pending intakes and labels review status', async () => {
  mocks.execute.mockImplementation(async sql => [sql.includes('client_intake_note_drafts') ? [
    { status: 'diagnosis_pending', session_context_enc: JSON.stringify({ source: 'client_creation_record_import' }), note_sections_json_enc: JSON.stringify([{ key: 'Presenting Problem', body: 'Imported concern' }]), updated_at: '2026-09-29' },
    { status: 'diagnosis_pending', note_sections_json_enc: JSON.stringify([{ key: 'Presenting Problem', body: 'Unreviewed generated content' }]), updated_at: '2026-09-30' }
  ] : []]);
  const summary = await loadClientExchangeSummary({ client: { id: 3, agency_id: 2 } });
  expect(summary).toMatchObject({ presentingProblems: ['Imported concern'], presentingProblemSource: 'Intake (review pending)' });
});
it('includes persisted scheduling preferences in the summary used for one-click posting', async () => {
  const schedule = { days: ['Wednesday'], periods: ['after_school'], windows: [{ day: 'Wednesday', start: '15:30', end: '17:00' }], timezone: 'America/Denver' };
  const summary = await loadClientExchangeSummary({ client: { id: 3, agency_id: 2, intake_preferences_json: JSON.stringify({ exchangeSchedule: schedule }) } });
  expect(summary.preferences.schedule).toEqual(schedule);
});
it('uses a minimal provider referral until newer clinical records are available', async () => {
  const summary = await loadClientExchangeSummary({ client: { id: 3, agency_id: 2, gender: 'female', intake_preferences_json: { exchangeReferral: { age: 9, diagnoses: 'F41.1', presentingProblem: 'Worry' }, preferredProviderGender: 'female' } } });
  expect(summary).toMatchObject({ demographics: { ageBand: '9', gender: 'female' }, diagnoses: [], presentingProblems: ['Worry'], presentingProblemSource: 'Referral', preferences: { providerGender: 'female' } });
});
it('carries enrollment location and scheduling answers into an exchange listing', async () => {
  const summary = await loadClientExchangeSummary({ client: { id: 3, agency_id: 2, intake_preferences_json: {
    serviceLocation: 'Denver', preferredModality: 'IN_PERSON', preferredDays: ['Tuesday'], preferredTimes: ['Evening'], preferredTimeZone: 'America/Denver', preferredSchedulingNotes: 'After work'
  } } });
  expect(summary.preferences).toMatchObject({ serviceLocation: 'Denver', modality: 'in_person', schedule: { days: ['Tuesday'], periods: ['evening'], timezone: 'America/Denver', notes: 'After work' } });
});
it('preserves explicit clears instead of falling back to older enrollment or referral answers', async () => {
  const summary = await loadClientExchangeSummary({ client: { id: 3, agency_id: 2, intake_preferences_json: {
    preferred_service_location: null, providerQualification: null, exchangeSchedule: null,
    preferredDays: ['Tuesday'], exchangeReferral: {serviceLocation:'Denver',providerQualification:'independent'}
  } } });
  expect(summary.preferences).toMatchObject({ serviceLocation:null, providerQualification:null, schedule:{days:[],periods:[],windows:[]} });
});

it('uses the recorded payer instead of treating Commercial / Other as a missing plan',async()=>{mocks.insurance.mockResolvedValue({primary:{insurerName:'Cigna',memberId:'PRIVATE'}});const summary=await loadClientExchangeSummary({client:{id:3,agency_id:2,insurance_type_label:'Commercial / Other'}});expect(summary.preferences.insurance).toBe('Cigna');expect(JSON.stringify(summary)).not.toContain('PRIVATE');});

it('uses a prepared matching concern without changing or publishing the source intake narrative',async()=>{
 const client={id:3,agency_id:2,full_name:'Jamie Example',intake_preferences_json:{presentingConcern:'Private intake narrative',exchangeMatchingConcern:'Stress management',exchangeMatchingConcernUpdatedAt:'2026-11-03T07:00:00Z',exchangeSchedule:{days:['Tuesday'],periods:['afternoon'],notes:'After work'},exchangeMatchingScheduleNotes:'After work'}};
 const summary=await loadClientExchangeSummary({client});
 expect(summary.presentingProblems).toEqual(['Stress management']);expect(summary.presentingProblemSource).toBe('Matching concern');expect(summary.preferences.sharedMatchingConcern).toBe('Stress management');expect(summary.preferences.sharedSchedulingNotes).toBe('After work');
 expect(client.intake_preferences_json.presentingConcern).toBe('Private intake narrative');expect(JSON.stringify(summary)).not.toContain('Private intake narrative');
});

it('shows new records-import concerns and suggested diagnoses without converting them to confirmed billing diagnoses',async()=>{
 mocks.execute.mockImplementation(async sql=>[sql.includes('client_intake_note_drafts')?[{status:'draft',session_context_enc:JSON.stringify({source:'client_records_import'}),note_sections_json_enc:JSON.stringify([{key:'presentingProblem',body:'Imported concern'}]),suggested_dx_json:JSON.stringify({diagnoses:[{code:'R69',description:'Source concern'}]}),created_at:'2026-11-17'}]:[]]);
 const summary=await loadClientExchangeSummary({client:{id:3,agency_id:2}});expect(summary).toMatchObject({presentingProblems:['Imported concern'],diagnoses:[],importedDiagnoses:['R69 — Source concern']});
});

it('clears a duplicate imported diagnosis after intake confirmation while keeping intake and plan work visible', async () => {
  mocks.execute.mockImplementation(async sql => [sql.includes('client_intake_note_drafts') ? [{
    status:'ready',diagnosis_action:'confirmed',session_context_enc:JSON.stringify({source:'client_records_import'}),
    suggested_dx_json:JSON.stringify({code:'R69',description:'Source concern'}),
    confirmed_dx_json:JSON.stringify({code:'R69',description:'Source concern'})
  }] : []]);
  mocks.clinical.mockImplementation(async sql => [sql.includes('clinical_treatment_plans')
    ? [{id:10,status:'draft',source_tool_id:'client_records_import:sample'}] : []]);
  const summary = await loadClientExchangeSummary({client:{id:3,agency_id:2}});
  expect(summary).toMatchObject({intakeReviewStatus:'draft',treatmentPlanOnFile:true,treatmentPlanReviewPending:true,importedDiagnoses:[],diagnoses:[]});
});

it('uses a delivery record to clear the share task while family acknowledgement is pending', async () => {
  mocks.clinical.mockImplementation(async sql => [sql.includes('clinical_treatment_plans') ? [{id:11,status:'active',client_ack_status:'awaiting_portal'}] : []]);
  mocks.execute.mockImplementation(async sql => [sql.includes('treatment_plan_ack_links') ? [{present:1}] : []]);
  const summary = await loadClientExchangeSummary({client:{id:3,agency_id:2},includePlanSharing:true});
  expect(summary).toMatchObject({treatmentPlanOnFile:true,treatmentPlanShared:true});
  expect(mocks.execute).toHaveBeenCalledWith(expect.stringContaining('dashboard_visible=1'), [2,3,11]);
});

it('recognizes a signed Note Workspace intake in the care summary', async () => {
  mocks.signedIntake.mockResolvedValue(true);
  const summary = await loadClientExchangeSummary({ client: { id: 3, agency_id: 2 } });
  expect(summary.intakeReviewStatus).toBe('complete');
  expect(mocks.signedIntake).toHaveBeenCalledWith({ agencyId: 2, clientId: 3 }, { careVisible: true });
});

it('keeps the signed intake complete when an older imported draft is pending', async () => {
  mocks.signedIntake.mockResolvedValue(true);
  mocks.execute.mockImplementation(async sql => [sql.includes('client_intake_note_drafts') ? [{
    status: 'draft', session_context_enc: JSON.stringify({ source: 'client_records_import' })
  }] : []]);
  expect((await loadClientExchangeSummary({ client: { id: 3, agency_id: 2 } })).intakeReviewStatus).toBe('complete');
});
