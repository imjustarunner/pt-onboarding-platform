import test from 'node:test';
import assert from 'node:assert/strict';
import { h0002ClientCode,isEligibleSchoolIntakeInsuranceCategory,resolveSchoolIntakeInsuranceCategory } from '../schoolIntakeReviewTask.service.js';

test('h0002ClientCode uses three letters of first and last name', () => {
  assert.equal(h0002ClientCode('Michael', 'Mendez'), 'MICMEN');
  assert.equal(h0002ClientCode('Brody', 'Robbins'), 'BROROB');
  assert.equal(h0002ClientCode('Al', 'Li'), 'ALXLIX');
});

test('does not create screening work for unknown or non-Medicaid coverage',()=>{
 assert.equal(isEligibleSchoolIntakeInsuranceCategory('medicaid'),true);
 for(const category of ['unknown','other','commercial','medicare','tricare']) assert.equal(isEligibleSchoolIntakeInsuranceCategory(category),false);
 assert.equal(resolveSchoolIntakeInsuranceCategory({client:{insurance_type_key:'commercial'},intakeData:{submission:{registrationPayerType:'medicaid'}}}),'other');
});
