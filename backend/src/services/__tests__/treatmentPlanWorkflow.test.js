import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import clinicalPool from '../../config/clinicalDatabase.js';
import pool from '../../config/database.js';
after(async () => { await Promise.all([pool.end(), clinicalPool.end()]); });
import ClinicalTreatmentPlan from '../../models/clinical/ClinicalTreatmentPlan.model.js';
import { normalizeRenewalPolicy, renewalStatus } from '../treatmentPlanRenewal.service.js';
import { suggestObjectiveScaleRewrite } from '../treatmentPlanObjectiveNormalize.service.js';
import { splitTreatmentPlanSections } from '../treatmentPlanSections.service.js';
import { buildAnonymousRenewalContext, proposeTreatmentPlanUpdate } from '../treatmentPlanUpdater.service.js';
import { fillEmptyKioskPrompts, verifiedObjectiveQuestion } from '../kioskObjectivePrompt.service.js';

test('healthcare defaults require renewal on day 90, with configurable flags, deadlines and enforcement', () => {
  const policy = normalizeRenewalPolicy({ organization_type: 'clinical' });
  assert.equal(policy.forceUpdate, true);
  assert.equal(policy.renewAfterDays, 90);
  const plan = { effective_date: new Date('2026-06-16T00:00:00Z'), updated_at: '2026-09-14' };
  assert.equal(renewalStatus(plan, policy, '2026-09-13').expired, false);
  assert.equal(renewalStatus(plan, policy, '2026-09-14').required, true);
  assert.equal(renewalStatus(plan, { ...policy, forceUpdate: false }, '2026-09-14').required, false);
  assert.equal(renewalStatus({ effective_date: '2026-09-01' }, { ...policy, renewByDate: '2026-09-14' }, '2026-09-14').required, true);
  assert.equal(renewalStatus({ effective_date: '2026-09-14' }, { ...policy, renewByDate: '2026-09-14' }, '2026-09-14').required, false);
  assert.equal(normalizeRenewalPolicy({ organization_type: 'learning' }).forceUpdate, false);
});

test('the import walkthrough accepts an HTTPS video link without embedded credentials', () => {
  const policy = url => normalizeRenewalPolicy({ feature_flags: { treatmentPlanRenewal: { importReviewVideoUrl: url } } });
  assert.equal(policy('https://example.test/video.mp4').importReviewVideoUrl, 'https://example.test/video.mp4');
  assert.equal(policy('javascript:alert(1)').importReviewVideoUrl, null);
  assert.equal(policy('https://abc:def@example.test/video.mp4').importReviewVideoUrl, null);
});

test('the imported objective rewrite proposes anchors and leaves both scores to the clinician', async () => {
  const suggestion = await suggestObjectiveScaleRewrite('Reduce anxiety before class.', { anchorsOnly: true });
  assert.equal(suggestion.objectiveText, 'Reduce anxiety before class. Measure progress on a 1–10 scale where 1 = no / infrequent anxiety and 10 = constant severe anxiety.');
  assert.equal(suggestion.scaleCurrent, undefined);
  assert.equal(suggestion.scaleTarget, undefined);
});

test('legacy combined discharge content separates without losing narrative', () => {
  const sections = splitTreatmentPlanSections({ discharge_plan: 'Presenting Problem\nOngoing concerns.\n\nPrescribed Frequency of Treatment\nWeekly\n\nDischarge Criteria/Planning\nSustained progress.' });
  assert.deepEqual(sections, { presentingProblem: 'Ongoing concerns.', prescribedFrequency: 'Weekly', dischargePlan: 'Sustained progress.' });
  assert.equal(splitTreatmentPlanSections({ presenting_problem: 'Updated concern.', discharge_plan: 'Discharge criteria remain.' }).presentingProblem, 'Updated concern.');
});

const privatePlan = { id: 982345, client_id: 783456, presenting_problem: 'SyntheticName at 123 Test Street', diagnoses: [{ description: 'SyntheticName' }], goals: [{ goal_text: 'SyntheticName', objectives: [{ id: 77881, objective_text: 'SyntheticName improves communication with spouse at ExampleCorp.', scale_current: 7, scale_target: 3, interventions: ['Role play'] }] }] };
const privateNote = { note_payload: JSON.stringify({ sections: { Subjective: 'SyntheticName reports unchanged communication with spouse; private@example.test, DOB 1982-12-10.', Objective: 'Observed practicing communication. 303-555-0199. 123 Test Street.' } }) };
test('renewal context contains only predefined themes, anonymous references and scales across the full chronology', () => {
  const context = buildAnonymousRenewalContext({ currentPlan: privatePlan, notes: Array(35).fill(privateNote), ratings: [{ objective_id: 77881, scale_value: 7 }, { objective_id: 77881, scale_value: 7 }], providerNarrative: 'Call SyntheticName at 303-555-0199 about communication.' });
  assert.equal(context.sessions.length, 35);
  assert.deepEqual(context.objectives[0].ratings, [7, 7]);
  assert.ok(context.sessions[0].subjective.languageCues.includes('mentions lack of change'));
  assert.ok(context.sessions[0].objective.themes.includes('communication'));
  const serialized = JSON.stringify(context);
  for (const text of ['SyntheticName', 'ExampleCorp', 'private@example.test', '1982', '303', '123', '77881', '982345', '783456']) assert.ok(!serialized.includes(text), text);
});

test('AI renewal request preserves local plan and attaches reviewable recommendations for every objective', async (t) => {
  t.mock.method(clinicalPool, 'execute', async (sql) => sql.includes('FROM clinical_notes') ? [[privateNote]] : [[{ objective_id: 77881, scale_value: 7 }]]);
  const result = await proposeTreatmentPlanUpdate({ agencyId: 9, clientId: 783456, currentPlan: privatePlan, providerNarrative: 'SyntheticName', generate: async ({ prompt }) => {
    assert.ok(!prompt.includes('SyntheticName'));
    assert.ok(!prompt.includes('77881'));
    assert.ok(prompt.includes('mentions lack of change'));
    assert.ok(prompt.includes('TREATMENT-PLAN TIMEFRAME GUIDANCE'));
    assert.ok(prompt.includes('preserve the existing deadline'));
    return { text: JSON.stringify({ recommendation: 'Review barriers and consider practicing communication in session.', suggestedObjective: 'Practice communication strategies.', interventions: ['Communication rehearsal'] }) };
  } });
  assert.equal(result.proposed.goals[0].objectives[0].objectiveText, privatePlan.goals[0].objectives[0].objective_text);
  assert.equal(result.proposed.goals[0].objectives[0].scaleCurrent, 7);
  assert.match(result.proposed.goals[0].objectives[0].renewalRecommendation, /Review barriers/);
  assert.deepEqual(result.proposed.goals[0].objectives[0].interventions, ['Role play']);
});

test('renewal returns an actionable upstream failure and never mutates the saved source', async t => {
 t.mock.method(clinicalPool,'execute',async()=>[[]]);
 const source=structuredClone(privatePlan);
 await assert.rejects(proposeTreatmentPlanUpdate({agencyId:9,clientId:783456,currentPlan:source,generate:async()=>{throw new Error('Synthetic upstream error');}}),error=>error.status===502 && /saved draft is unchanged/.test(error.message));
 assert.deepEqual(source,privatePlan);
});

test('edited plan frequency wins over the old database and combined discharge fields', () => {
 const result=splitTreatmentPlanSections({prescribedFrequency:'Twice per week',prescribed_frequency:'Weekly',discharge_plan:'Prescribed Frequency\nWeekly\n\nDischarge Criteria / Planning\nSustained progress.'});
 assert.equal(result.prescribedFrequency,'Twice per week');
 assert.equal(result.dischargePlan,'Sustained progress.');
});

test('question generation excludes source text and identifiers, and questions require separate verification', async () => {
  const [question] = await fillEmptyKioskPrompts({ clientName: 'SyntheticName', objectives: privatePlan.goals[0].objectives, generate: async ({ prompt }) => {
    for (const secret of ['SyntheticName', 'ExampleCorp', '77881']) assert.ok(!prompt.includes(secret));
    return { text: '{"items":[{"ref":"1","client":"How would you rate your communication with your partner on a scale of 1–10?","other":"How would you rate the client’s communication on a scale of 1–10?"}]}' };
  } });
  assert.match(question.kiosk_prompt, /^How would you rate/);
  assert.equal(verifiedObjectiveQuestion(question), '');
  const verified = { ...question, kiosk_prompt_verified_at: '2026-09-14', kiosk_prompt_verified_by: 3 };
  assert.equal(verifiedObjectiveQuestion(verified), question.kiosk_prompt);
  assert.equal(verifiedObjectiveQuestion(verified, true), '');
});

test('editing a question atomically revokes its verification', async (t) => {
  let query;
  t.mock.method(clinicalPool, 'execute', async (sql, params) => { query = { sql, params }; return [{ affectedRows: 1 }]; });
  await ClinicalTreatmentPlan.updateObjectiveKioskPrompts(88, { kioskPrompt: 'Revised question?' });
  assert.match(query.sql, /kiosk_prompt_verified_at = NULL/);
  assert.match(query.sql, /kiosk_prompt_verified_by = NULL/);
  assert.deepEqual(query.params, ['Revised question?', 88]);
  assert.doesNotMatch(query.sql, /kiosk_prompt_other_verified_at = NULL/);
});
test('renewal suggests a missing focus from the last five signed sessions with verified local evidence references', async t => {
  const notes = Array.from({ length: 6 }, (_, i) => ({ id: 100 + i, provider_signed_at: `2026-11-${10 + i}`, note_payload: JSON.stringify({ sections: { Subjective: i ? 'PrivateSyntheticName describes anxiety before presentations.' : 'PrivateSyntheticName described low mood.', Interventions: i ? 'Anxiety coping rehearsal.' : 'Supportive discussion.' } }) }));
  t.mock.method(clinicalPool, 'execute', async sql => sql.includes('FROM clinical_notes') ? [notes] : [[]]);
  let count = 0;
  const currentPlan = { goals: [{ goal_text: 'Communication', objectives: [{ id: 900, objective_text: 'Practice communication', scale_start: 2, scale_target: 8 }] }] };
  const result = await proposeTreatmentPlanUpdate({ agencyId: 4, clientId: 50, currentPlan, generate: async options => {
    assert.equal(options.model, 'gemini-4-hydrogen'); assert.equal(options.vertexOnly, true); assert.equal(options.allowModelFallback, false);
    assert.ok(!options.prompt.includes('PrivateSyntheticName')); count++;
    return { text: JSON.stringify(count === 1 ? { recommendation: 'Review communication practice.' } : { suggestions: [{ theme: 'anxiety management', suggestedGoal: 'Consider improving management of presentation anxiety.', suggestedObjective: 'Practice a provider-selected anxiety coping strategy.', rationale: 'Anxiety was mentioned in recent sessions.', sessionRefs: ['session_2', 'session_4', 'invented_ref'] }] }) };
  } });
  assert.equal(count, 2); assert.equal(result.recentSessionsConsidered, 5);
  assert.equal(result.newFocusSuggestions.length, 1);
  assert.deepEqual(result.newFocusSuggestions[0].evidence.map(item => item.clinicalNoteId), [101, 103]);
  assert.equal(result.proposed.effectiveDate, null);
  assert.equal(result.newFocusSuggestions[0].requiresProviderReview, true);
});

test('renewal uses configured writer guidance and approved intake themes without sending intake identifiers',async t=>{
 t.mock.method(clinicalPool,'execute',async()=>[[]]);
 let checked=false;
 await proposeTreatmentPlanUpdate({agencyId:4,clientId:50,currentPlan:{goals:[{objectives:[{id:900,objective_text:'Practice coping',scale_start:2,scale_target:8}]}]},
  writingGuidance:'CONFIGURED_WRITER_REQUIREMENTS',intakeEvidence:'PrivateSyntheticName reported trauma reminders and sleep disruption.',generate:async options=>{
   assert.ok(options.prompt.includes('CONFIGURED_WRITER_REQUIREMENTS'));
   assert.ok(options.prompt.includes('trauma recovery and stabilization'));
   assert.ok(!options.prompt.includes('PrivateSyntheticName'));checked=true;
   return {text:JSON.stringify({recommendation:'Review grounding practice.'})};
  }});
 assert.ok(checked);
});
