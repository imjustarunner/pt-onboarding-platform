import { expect, it } from 'vitest';
import { hireAccountModeForUser } from '../hireAccountMode.js';

const agency = { feature_flags: { workspaceEmailDomain: 'tenant.test', hireAccountMode: 'group_on_selection' } };
const candidate = { status: 'PREHIRE_OPEN', email: 'personal@example.test' };

it.each(['PENDING_SETUP', 'PREHIRE_OPEN', 'PREHIRE_REVIEW', 'ONBOARDING'])('provisions an unselected address at %s only when the employer opted in', status => {
  expect(hireAccountModeForUser(agency, { ...candidate, status })).toBe('group_password');
  expect(hireAccountModeForUser({ feature_flags: { workspaceEmailDomain: 'tenant.test' } }, { ...candidate, status })).toBeNull();
});

it.each([{ work_email: 'reserved@tenant.test' }, { email: 'manual@tenant.test' }, { username: 'manual@tenant.test' }, { sso_password_override: 1 }, { status: 'ACTIVE_EMPLOYEE' }])('preserves an established identity %o', override => {
  expect(hireAccountModeForUser(agency, { ...candidate, ...override })).toBeNull();
});

it('preserves established group logins and explicit app-only settings', () => {
  expect(hireAccountModeForUser({}, { login_is_group_email: 1 })).toBe('group_password');
  expect(hireAccountModeForUser({ feature_flags: { hireAccountMode: 'app_only' } }, candidate)).toBe('app_only');
  expect(hireAccountModeForUser({ feature_flags: { hireAccountMode: 'group_on_selection' } }, candidate)).toBeNull();
});
