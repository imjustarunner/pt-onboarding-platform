import { expect, it, vi } from 'vitest';
vi.mock('../../config/database.js', () => ({ default: { execute: vi.fn() }, onTableWrite: vi.fn() }));
vi.mock('../../services/meetingClaimRate.service.js', () => ({ meetingClaimHourlyRate: vi.fn(async () => 30), getMeetingClaimRateOverride: vi.fn() }));
import { computeDefaultAppliedAmountForTimeClaim } from '../payroll.controller.js';
import { meetingClaimHourlyRate } from '../../services/meetingClaimRate.service.js';
it('pays 40 recorded minutes at the assigned rate rather than rounding them to 0.67 hours', async () => {
  const claim = { claim_type: 'indirect_time', credits_hours: 0.67, payload: { source: 'payroll_external_meeting', totalMinutes: 40, serviceCode: 'Admin Time' } };
  expect(await computeDefaultAppliedAmountForTimeClaim({ claim, rateCard: {}, approveCreditsHours: 0.67 })).toBe(20);
  meetingClaimHourlyRate.mockResolvedValueOnce(null);
  expect(await computeDefaultAppliedAmountForTimeClaim({ claim, rateCard: { indirect_rate: 99 } })).toBeNull();
});
