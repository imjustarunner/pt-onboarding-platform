import { expect, it } from 'vitest';
import { treatmentPlanPathway, treatmentPlanPathways } from '../treatmentPlanPathway.js';
import { resolveTreatmentPlanAidId } from '../../config/noteAidWorkspace.js';
it('gives ITSCO providers only the main plan and bachelor facilitators the facilitator version', () => {
  for (const credentialTier of ['intern_plus','unknown']) {
    expect(treatmentPlanPathways({organizationSlug:'itsco',credentialTier}).map(p=>p.id)).toEqual(['psychotherapy_plan']);
    expect(treatmentPlanPathway({organizationSlug:'itsco',credentialTier,selected:'h0004_plan'}).id).toBe('psychotherapy_plan');
  }
  expect(treatmentPlanPathway({organizationSlug:'itsco',credentialTier:'bachelors'})).toMatchObject({id:'h0004_plan',label:'Facilitator'});
});
it('offers all three templates to NLU master-level providers including prelicensed category 3', () => {
  for(const id of ['psychotherapy_plan','h0004_plan','tpt_plan']) {
    expect(treatmentPlanPathway({organizationSlug:'nlu',credentialTier:'intern_plus',selected:id}).id).toBe(id);
    expect(treatmentPlanPathway({organizationSlug:'nlu',credentialTier:'intern_plus',sourceToolId:`note_aid_revision:42:${id}`}).id).toBe(id);
  }
  expect(treatmentPlanPathways({organizationSlug:'nlu',credentialTier:'bachelors'}).map(p=>p.id)).not.toContain('psychotherapy_plan');
});
it('selects the combined plan before applying the generic H2014 skills-plan fallback', () => {
  expect(resolveTreatmentPlanAidId({serviceCode:'H2014',categoryId:'therapy_tutoring'})).toBe('tpt_plan');
  expect(resolveTreatmentPlanAidId({serviceCode:'H2014',categoryId:'skills_group'})).toBe('skill_builders_plan');
});
