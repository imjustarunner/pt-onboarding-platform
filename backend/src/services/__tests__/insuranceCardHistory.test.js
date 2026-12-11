import test from 'node:test';
import assert from 'node:assert/strict';
import {
  primaryPayerOnDate
} from '../../utils/primaryPayerOnDate.js';
import {
  matchConfiguredPayer
} from '../../../../frontend/src/navigation/paperInsuranceReview.js';
import {
  policyEligibilityReadiness
} from '../../utils/eligibilityIdentityInputs.js';

test('draft note payer respects the inclusive service-date bounds and unknown history', () => {
  const plan = {
    insurerName: 'Example Health',
    effectiveDate: '2026-08-01',
    terminationDate: '2026-09-30'
  };
  assert.equal(primaryPayerOnDate(plan, '2026-07-31'), null);
  assert.equal(primaryPayerOnDate(plan, '2026-08-01'), 'Example Health');
  assert.equal(primaryPayerOnDate(plan, '2026-09-30'), 'Example Health');
  assert.equal(primaryPayerOnDate(plan, '2026-10-01'), null);
  assert.equal(primaryPayerOnDate(null, '2026-07-31', 'Example Health'), 'Example Health (effective date unconfirmed)');
});

test('only a unique active directory match can select a payer without staff input', () => {
  const first = {
    id: 1,
    payerId: 'TEST1',
    name: 'Example Health',
    names: ['Example plan', 'commercial']
  };
  const second = {
    id: 2,
    payerId: 'TEST2',
    name: 'Second Health',
    names: ['Example plan']
  };
  assert.equal(matchConfiguredPayer({
    insurerName: 'commercial'
  }, [first]), null);
  assert.equal(matchConfiguredPayer({
    insurerName: 'Example plan'
  }, [first, second]), null);
  assert.equal(matchConfiguredPayer({
    insurerName: 'Example plan'
  }, [first, {
    ...second,
    active: false
  }]), first);
  assert.equal(matchConfiguredPayer({
    insurerName: 'Example plan',
    payerCatalogId: '2'
  }, [first, second]), second);
});

test('each missing identity input points to the correct policy and field', () => {
  const primary = {
    payerId: 'C',
    eligibilityPayerId: 'E',
    memberId: 'TEST',
    subscriberFirstName: 'Robin',
    subscriberLastName: 'Example',
    subscriberDob: '1980-02-02',
    relationshipToSubscriber: 'child'
  };
  const secondary = {
      ...primary,
      subscriberDob: '',
      memberId: ''
    },
    patient = {
      firstName: 'Rowan',
      lastName: 'Example',
      dateOfBirth: '2015-01-01'
    };
  const [ready, blocked] = policyEligibilityReadiness({
    primary,
    secondary,
    patient
  });
  assert.deepEqual(ready.fields, []);
  assert.deepEqual(blocked.fields.map(field => [field.slot, field.key]), [
    ['secondary', 'memberId'],
    ['secondary', 'subscriberDob']
  ]);
});