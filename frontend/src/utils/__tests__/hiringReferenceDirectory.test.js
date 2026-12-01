import { describe, it, expect } from 'vitest';
import { hiringReferenceDirectory } from '../hiringReferenceDirectory';
describe('reference history directory', () => {
  it('keeps a completed reference discoverable when the application list was erased', () => {
    expect(hiringReferenceDirectory([], [{id: 47, reference_index: 2, status: 'completed', reference_name: 'QA Referee', reference_email: 'qa@example.test'}]))
      .toMatchObject([{index: 2, historyOnly: true, name: 'QA Referee', email: 'qa@example.test', phone: ''}]);
  });
  it('uses the saved contact snapshot and supports a phone completion without an online request', () => {
    const rows = hiringReferenceDirectory([], [{id: 48, reference_index: 1, referenceContact: {referenceName: 'Snapshot Name', referenceEmail: 'snapshot@example.test', referencePhone: 'QA PHONE'}}], [{id: 12, reference_index: 0, outcome: 'completed', responses_json: {referenceName: 'Phone Referee'}}]);
    expect(rows.map(r => [r.index, r.name, r.historyOnly])).toEqual([[0, 'Phone Referee', true], [1, 'Snapshot Name', true]]);
    expect(rows[1].email).toBe('snapshot@example.test');
  });
  it('never overwrites a current contact with a historical identity or mutates input records', () => {
    const current = Object.freeze([{name: 'Current', email: 'current@example.test'}]);
    const request = Object.freeze({id: 47, reference_index: 0, reference_name: 'Historical', reference_email: 'old@example.test'});
    const result = hiringReferenceDirectory(current, [request]);
    expect(result).toMatchObject([{name: 'Current', email: 'current@example.test', index: 0, historyOnly: false, requests: []}, {name: 'Historical', index: 0, historyOnly: true, requests: [request]}]);
  });
  it('keeps sparse indices, deduplicates multiple requests and ignores invalid indices', () => {
    expect(hiringReferenceDirectory([], [{id: 2, reference_index: '5', reference_name: 'Latest', reference_email: 'same@example.test'}, {id: 1, reference_index: 5, reference_name: 'Old', reference_email: 'same@example.test'}, ...[-1, null, '', undefined, 'bad'].map(reference_index => ({reference_index}))]))
      .toMatchObject([{index: 5, historyOnly: true, name: 'Latest', email: 'same@example.test', phone: ''}]);
  });
});
