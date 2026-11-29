import { describe, expect, it } from 'vitest';
import { attendanceYearBounds } from '../../models/ClientMedicaidAttendanceStrike.model.js';
import { isMedicaidLateCancellation } from '../medicaidAttendance.service.js';

describe('Medicaid attendance calendar rules', () => {
  it('resets on January 1 at midnight in the agency timezone', () => {
    expect(attendanceYearBounds('2027-01-01T06:59:59Z', 'America/Denver')).toEqual({
      year: 2026, start: '2026-01-01 07:00:00', end: '2027-01-01 07:00:00'
    });
    expect(attendanceYearBounds('2027-01-01T07:00:00Z', 'America/Denver').year).toBe(2027);
  });

  it('counts notice shorter than 24 hours and observes the exact cutoff', () => {
    const visit = '2026-11-28T17:00:00Z';
    expect(isMedicaidLateCancellation(visit, '2026-11-27T17:00:00Z')).toBe(false);
    expect(isMedicaidLateCancellation(visit, '2026-11-27T17:00:01Z')).toBe(true);
    expect(isMedicaidLateCancellation(visit, 'missing')).toBe(false);
  });
});
