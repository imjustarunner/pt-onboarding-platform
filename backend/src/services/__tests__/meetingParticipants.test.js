import { expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ execute: vi.fn(), rate: vi.fn() }));
vi.mock('../../config/database.js', () => ({ default: { execute: mocks.execute } }));
vi.mock('../../models/PayrollSalaryPosition.model.js', () => ({ default: { findActiveForUser: async () => null } }));
vi.mock('../meetingClaimRate.service.js', () => ({ meetingClaimHourlyRate: mocks.rate }));
vi.mock('../meetingCompensationClaims.service.js', () => ({ isCompensationClaimMeeting: () => true }));
vi.mock('../scheduledTrainingCompensation.service.js', () => ({ trainingCompensationOverrides: async () => new Map() }));

import { meetingParticipantRows } from '../meetingParticipants.service.js';

it('keeps the roster and other rate previews available when one attendee needs payroll review', async () => {
  mocks.execute.mockResolvedValue([[
    { id: 1, first_name: 'Attendee needing review', role: 'provider' },
    { id: 2, first_name: 'Attendee with approved rate', role: 'provider' }
  ]]);
  mocks.rate.mockRejectedValueOnce(Object.assign(new Error('Agreement required'), { code: 'AMENDMENT_PAYROLL_REVIEW_REQUIRED' }))
    .mockResolvedValueOnce(25);
  const participants = await meetingParticipantRows({
    id: 10, agency_id: 5, provider_id: 1, kind: 'TEAM_MEETING',
    meeting_subtype: 'town_hall', start_at: '2035-01-04 17:00:00'
  }, { includeCompensation: true, resolveEmails: false });
  expect(participants.map(row => row.compensation)).toEqual([
    'Pay terms need payroll review',
    'Support Activity · $25.00/hour · recorded attendance'
  ]);
});
