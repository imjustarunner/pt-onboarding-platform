import {it,expect} from 'vitest';
import {guardianDirectoryMatches,guardianAccountPath,guardianNotificationDelivery,scheduleGuardianDestination} from '../guardianDirectory.js';
const guardian={first_name:'Example',last_name:'Parent',email:'parent@example.test',phone:'(303) 555-0100',agencies:'Care agency',school_names:'Example School',linked_clients:[{name:'First Child'}]};
it.each(['example parent','3035550100','555-0100','First Child','example school','Care agency','parent@example.test'])('finds a guardian by %s',query=>expect(guardianDirectoryMatches(guardian,query)).toBe(true));
it('requires every search term and builds the actual guardian account link',()=>{
 expect(guardianDirectoryMatches(guardian,'Parent missing')).toBe(false);expect(guardianAccountPath(20,'itsco')).toBe('/itsco/admin/users/20');expect(guardianAccountPath(20)).toBe('/admin/users/20');
});

it('keeps saved numeric delivery preferences when reopening a guardian account', () => {
 expect(guardianNotificationDelivery({ email_enabled: 0, sms_enabled: 1 })).toEqual({ email_enabled: false, sms_enabled: true, in_app_enabled: true });
 expect(guardianNotificationDelivery({ email_enabled: true, sms_enabled: '0' }).sms_enabled).toBe(false);
 expect(guardianNotificationDelivery()).toEqual({ email_enabled: true, sms_enabled: false, in_app_enabled: true });
});

it('opens guardian account security directly for account support and preserves scoped contact for providers', () => {
  const target = { id: 55, slug: 'practice', agencyId: 7, clientId: 18 };
  expect(scheduleGuardianDestination({ ...target, role: 'support' })).toEqual({
    path: '/practice/admin/users/55', query: { agencyId: '7', tab: 'account', section: 'workspace-security' }
  });
  expect(scheduleGuardianDestination({ ...target, role: 'provider' })).toEqual({
    path: '/practice/guardian-contacts/55', query: { agencyId: '7', clientId: '18' }
  });
});
