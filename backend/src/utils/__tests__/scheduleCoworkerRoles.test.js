import { describe, expect, it } from 'vitest';
import {
  isScheduleCoworkerRole,
  isMeetingAttendeeEligible,
  scheduleCoworkerRoleSqlClause,
  scheduleCoworkerRoleSqlParams
} from '../scheduleCoworkerRoles.js';

describe('scheduleCoworkerRoles', () => {
  it('excludes guardians, school staff, clients, and kiosk accounts', () => {
    expect(isScheduleCoworkerRole(null)).toBe(false);
    expect(isScheduleCoworkerRole('provider')).toBe(true);
    expect(isScheduleCoworkerRole('staff')).toBe(true);
    expect(isScheduleCoworkerRole('admin')).toBe(true);
    expect(isScheduleCoworkerRole('super_admin')).toBe(true);
    expect(isScheduleCoworkerRole('superadmin')).toBe(true);
    expect(isScheduleCoworkerRole('school_staff')).toBe(false);
    expect(isScheduleCoworkerRole('client_guardian')).toBe(false);
    expect(isScheduleCoworkerRole('guardian')).toBe(false);
    expect(isScheduleCoworkerRole('client')).toBe(false);
    expect(isScheduleCoworkerRole('kiosk')).toBe(false);
  });

  it('allows platform superadmin attendees when host is superadmin', () => {
    expect(isMeetingAttendeeEligible({
      attendeeRow: { role: 'super_admin', in_agency: 0 },
      agencyId: 12,
      actorRole: 'super_admin',
      hostRole: 'super_admin'
    })).toBe(true);
    expect(isMeetingAttendeeEligible({
      attendeeRow: { role: 'provider', in_agency: 0 },
      agencyId: 12,
      actorRole: 'super_admin',
      hostRole: 'super_admin'
    })).toBe(false);
  });

  it('rejects private family profiles even if accidentally linked to an agency',()=>{
    expect(isMeetingAttendeeEligible({attendeeRow:{role:'provider',email:'family-id@members.invalid',in_agency:1},agencyId:2,actorRole:'super_admin'})).toBe(false);
    expect(isMeetingAttendeeEligible({attendeeRow:{role:null,in_agency:1},agencyId:2,actorRole:'super_admin'})).toBe(false);
  });

  it('builds SQL clause and params for excluded roles', () => {
    const clause = scheduleCoworkerRoleSqlClause('u.role');
    expect(clause).toContain('NOT IN');
    expect(scheduleCoworkerRoleSqlParams()).toContain('school_staff');
    expect(scheduleCoworkerRoleSqlParams()).toContain('client_guardian');
  });
});

it('lets an authorized CPA or mentor explicitly invite a platform operator without elevating anyone',()=>{
 for(const actorRole of ['clinical_practice_assistant','provider_plus'])expect(isMeetingAttendeeEligible({attendeeRow:{role:'super_admin',in_agency:0},agencyId:2,actorRole,hostRole:actorRole})).toBe(true);
 expect(isMeetingAttendeeEligible({attendeeRow:{role:'provider',in_agency:0},agencyId:2,actorRole:'clinical_practice_assistant'})).toBe(false);
 for(const patch of [{is_active:0},{is_archived:1},{is_demo:1},{status:'TERMINATED'}])expect(isMeetingAttendeeEligible({attendeeRow:{role:'super_admin',in_agency:0,...patch},agencyId:2,actorRole:'clinical_practice_assistant'})).toBe(false);
});
