import { it, expect } from 'vitest';
import { intakePresentingProblem } from '../clinicalIntakeSource.js';
import { groupContactRows } from '../contactNoteRows.js';
import { objectiveDurationMonths } from '../treatmentPlanDuration.js';

it('seeds the presenting field only from a recognized section in an applicable clinical draft', () => {
  const draft = { serviceCode: '90791', status: 'diagnosis_pending', sections: [
    {label: 'History', body: 'Other information'}, {label: 'Presenting concern', body: ' Synthetic concern '}
  ] };
  expect(intakePresentingProblem(draft, '90791')).toBe('Synthetic concern');
  expect(intakePresentingProblem(draft, 'H0031')).toBe('');
  expect(intakePresentingProblem({...draft, status:'failed'}, '90791')).toBe('');
  expect(intakePresentingProblem({...draft, sections:[]}, '90791')).toBe('');
});
it('expands consecutive contacts with both original dates and individual records', () => {
  const rows = ['contact','contact','intake','contact'].map((kind, i) => ({kind,key:String(i),sortAt:'2026-12-0'+(8-i)}));
  expect(groupContactRows(rows)).toEqual([{kind:'contact-group',key:'group-0',count:2,newest:'2026-12-08',oldest:'2026-12-07'}, ...rows.slice(2)]);
  expect(groupContactRows(rows, new Set(['group-0'])).slice(1)).toEqual(rows);
});
it('restores the three-month duration and preserves uncertainty when a written deadline conflicts', () => {
  const effective = '2026-12-11';
  const objective = {objectiveText:'Within three months, practice a documented skill.', projectedCompletion:'2027-03-11'};
  expect(objectiveDurationMonths(objective, effective)).toBe(3);
  expect(objectiveDurationMonths({...objective, projectedCompletion:'2027-06-11'}, effective)).toBeNull();
  expect(objectiveDurationMonths({objectiveText:'Symptoms started three months ago.'}, effective)).toBeNull();
});
