import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ execute: vi.fn(), member: vi.fn(), hiringAccess: vi.fn() }));
vi.mock('../../config/database.js', () => ({ default: { execute: mocks.execute } }));
vi.mock('../meetingJoinPolicy.service.js', () => ({ hasActiveMeetingMembership: mocks.member }));
vi.mock('../meetingClaimRate.service.js', () => ({ canManageMeetingCompensation: actor => actor.role === 'admin' }));
vi.mock('../../models/HiringInterview.model.js', () => ({ default: { findByScheduleEventId: async () => ({ id: 18 }) } }));
vi.mock('../hiringInterviewAccess.service.js', () => ({ canAccessHiringInterview: mocks.hiringAccess }));

import { getStaffMeetingHistory, listStaffMeetingEmployees, listStaffMeetingHistory } from '../staffMeetingHistory.service.js';

const support = { id: 2, role: 'support', scopedAgencyId: 7 };
const admin = { ...support, role: 'admin' };
const team = { id: 9, host_id: 15, host_name: 'Example Host', creator_name: 'Example Scheduler', event_timezone: 'America/Denver',
  status: 'ACTIVE', start_at: '2026-12-05 18:00:00', title: 'Onboarding', kind: 'HUDDLE', meeting_subtype: 'cpa',
  meeting_settings_json: { modality: 'IN_PERSON', locationText: 'Front desk', personalEmailInviteeIds: [5] } };
const employee = { id: 15, name: 'Example Host', inactive: 1 };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.member.mockResolvedValue(true);
  mocks.hiringAccess.mockResolvedValue(false);
  mocks.execute.mockImplementation(async (sql) => {
    if (sql.includes('FROM user_agencies ua')) return [[employee]];
    if (sql.includes('FROM provider_schedule_events m') && sql.includes(' AS host_id')) return [[team]];
    if (sql.includes(' AS manual_minutes')) return [[{ user_id: 15, name: 'Example Host', total_seconds: 900, invited: 0 }]];
    if (sql.includes('FROM payroll_time_claims c')) return [[{ id: 44, user_id: 15, status: 'approved', minutes: '15', applied_amount: '22.00' }]];
    return [[]];
  });
});

describe('staff meeting history', () => {
  it('requires the effective organization role and active membership before any staff or meeting lookup', async () => {
    await expect(listStaffMeetingHistory(support, { agencyId: 8 })).rejects.toMatchObject({ status: 403 });
    await expect(listStaffMeetingEmployees({ ...admin, role: 'provider' }, { agencyId: 7 })).rejects.toMatchObject({ status: 403 });
    mocks.member.mockResolvedValue(false);
    await expect(getStaffMeetingHistory(admin, { agencyId: 7 }, 'team', 9)).rejects.toMatchObject({ status: 403 });
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it('includes historical employees of the organization and filters on invitation, attendance and manual participation', async () => {
    expect(await listStaffMeetingEmployees(support, { agencyId: 7, search: 'Example' })).toEqual({ employees: [{ ...employee, inactive: true }] });
    const result = await listStaffMeetingHistory(support, { agencyId: 7, employeeId: 15, search: 'Front desk', category: 'administrative' });
    expect(result).toMatchObject({ employee: { id: 15, inactive: true }, total: 1, meetings: [
      { id: 9, type: 'team', title: 'Onboarding', hostName: 'Example Host', scheduledBy: 'Example Scheduler', location: 'Front desk' }
    ] });
    const [sql, args] = mocks.execute.mock.calls.find(([statement]) => statement.includes('FROM provider_schedule_events m'));
    expect(args).toEqual([7, 15, 'user-15', 15, 15, 15]);
    expect(sql).toContain('invited.user_id=15');
    expect(sql).toContain('manual_meeting_log_attendees');
    expect(JSON.stringify(result)).not.toContain('personalEmail');
  });

  it('does not surface confidential interviews through either search or direct detail', async () => {
    mocks.execute.mockImplementation(async sql => sql.includes('FROM provider_schedule_events m')
      ? [[{ ...team, interview_id: 18 }]] : [[]]);
    expect(await listStaffMeetingHistory(support, { agencyId: 7 })).toMatchObject({ total: 0, meetings: [] });
    await expect(getStaffMeetingHistory(support, { agencyId: 7 }, 'team', 9)).rejects.toMatchObject({ status: 404 });
    expect(mocks.execute.mock.calls.every(([sql]) => !sql.includes('payroll_time_claims'))).toBe(true);
  });

  it.each([support, admin])('shows previously linked claims without modifying records for $role', async actor => {
    const result = await getStaffMeetingHistory(actor, { agencyId: 7 }, 'team', 9);
    expect(result.participants[0]).toMatchObject({ name: 'Example Host', role: 'Host', attended: true, attendanceMinutes: 15,
      claims: [{ id: 44, status: 'approved', minutes: 15 }] });
    const [sql, args] = mocks.execute.mock.calls.find(([statement]) => statement.includes('payroll_time_claims'));
    expect(args).toEqual([7, '9', 9]);
    expect(sql).toContain('covered_claim_id=c.id');
    expect(mocks.execute.mock.calls.every(([statement]) => /^SELECT /.test(statement))).toBe(true);
    expect(result.participants[0].claims[0].appliedAmount).toBe(actor.role === 'admin' ? '22.00' : undefined);
    expect(sql.includes('c.applied_amount')).toBe(actor.role === 'admin');
  });
});
