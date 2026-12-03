import test from 'node:test';
import assert from 'node:assert/strict';
import {
  pickAuthoritativeTreatmentPlan,
  presentingProblemFromPlan,
  resolvePrimaryDiagnosisForChart,
  isNoteAidPlanImport
} from '../treatmentPlanPrecedence.service.js';

test('pickAuthoritativeTreatmentPlan prefers note_aid_plan_import over intake draft', () => {
  const plans = [
    { id: 2, title: 'Intake Treatment Plan — 90791', source_tool_id: 'clinical_90791_intake_plan' },
    { id: 1, title: 'Imported Treatment Plan', source_tool_id: 'note_aid_plan_import' }
  ];
  const picked = pickAuthoritativeTreatmentPlan(plans);
  assert.equal(picked.id, 1);
  assert.equal(isNoteAidPlanImport(picked), true);
});

test('a reviewed intake-generated plan takes precedence over an older imported plan', () => {
  const generated = { id: 12, status: 'active', title: 'Intake-generated Treatment Plan', source_tool_id: 'note_aid_intake_generated' };
  const imported = { id: 11, status: 'active', source_tool_id: 'note_aid_plan_import' };
  assert.equal(pickAuthoritativeTreatmentPlan([generated, imported]).id, 12);
  assert.equal(pickAuthoritativeTreatmentPlan([{ ...generated, status: 'draft' }, imported]).id, 11);
});

test('pickAuthoritativeTreatmentPlan returns null when only intake auto-drafts exist', () => {
  const plans = [
    { id: 2, title: 'Intake Treatment Plan — 90791', source_tool_id: 'clinical_90791_intake_plan' }
  ];
  const picked = pickAuthoritativeTreatmentPlan(plans);
  assert.equal(picked, null);
});

test('pickAuthoritativeTreatmentPlan skips packet bootstrap drafts', () => {
  const plans = [
    {
      id: 9,
      title: 'Treatment Plan Draft',
      status: 'draft',
      source_tool_id: 'intake_packet_bootstrap'
    },
    { id: 3, title: 'Imported Treatment Plan', source_tool_id: 'note_aid_plan_import' }
  ];
  const picked = pickAuthoritativeTreatmentPlan(plans);
  assert.equal(picked.id, 3);
});

test('pickAuthoritativeTreatmentPlan returns null when only bootstrap draft exists', () => {
  const plans = [
    {
      id: 9,
      title: 'Treatment Plan Draft',
      status: 'draft',
      source_tool_id: 'intake_packet_bootstrap'
    }
  ];
  assert.equal(pickAuthoritativeTreatmentPlan(plans), null);
});

test('resolvePrimaryDiagnosisForChart uses plan primary + justification', () => {
  const diagnoses = [
    { id: 10, icd10_code: 'F41.1', is_primary: 1, is_active: 1, justification: 'From intake' },
    { id: 11, icd10_code: 'F41.8', is_primary: 0, is_active: 1, justification: null }
  ];
  const plan = {
    primary_diagnosis_id: 11,
    diagnostic_justification: 'From treatment plan'
  };
  const primary = resolvePrimaryDiagnosisForChart({ diagnoses, plan });
  assert.equal(primary.id, 11);
  assert.equal(primary.justification, 'From treatment plan');
  assert.equal(primary.is_primary, 1);
});

test('presentingProblemFromPlan reads discharge_plan block', () => {
  const plan = {
    discharge_plan: 'Presenting Problem\nAnxiety at school.\n\nPrescribed Frequency of Treatment\nWeekly'
  };
  assert.match(presentingProblemFromPlan(plan), /Anxiety at school/);
});

test('the latest signed assessment takes precedence over the earlier plan diagnosis and rationale', () => {
  const diagnoses = [
    { id: 1, icd10_code: 'F41.9', justification: 'Earlier plan.', is_active: 1, is_primary: 0 },
    { id: 2, icd10_code: 'F41.1', justification: 'New clinical assessment.', is_active: 1, is_primary: 1, documentation_date: '2026-12-03' }
  ];
  assert.equal(resolvePrimaryDiagnosisForChart({ diagnoses, plan: { primary_diagnosis_id: 1, diagnostic_justification: 'Earlier plan.' } }), diagnoses[1]);
});
