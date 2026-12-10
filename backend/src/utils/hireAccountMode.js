const enabled = value => [true, 1, '1'].includes(value);
const selectionStages = new Set(['PENDING_SETUP', 'PREHIRE_OPEN', 'PREHIRE_REVIEW', 'ONBOARDING']);

export function hireAccountModeForUser(agency, user = {}) {
  if (enabled(user.login_is_group_email)) return 'group_password';
  let flags = agency?.feature_flags || {};
  if (typeof flags === 'string') {
    try { flags = JSON.parse(flags); } catch { flags = {}; }
  }
  const mode = String(flags.hireAccountMode || '').trim().toLowerCase();
  if (mode !== 'group_on_selection') return mode || null;
  // A mixed organization can opt new selections in without reclassifying a
  // manually configured account or a previously reserved address.
  const domain = String(flags.workspaceEmailDomain || '').trim().toLowerCase().replace(/^@/, '');
  const established = String(user.work_email || '').trim() || enabled(user.sso_password_override)
    || [user.email, user.username].some(address => domain && String(address || '').trim().toLowerCase().endsWith('@' + domain));
  return domain && !established && selectionStages.has(user.status) ? 'group_password' : null;
}

export const hireModeRequiresPortalPassword = mode => ['group_password','app_only'].includes(mode);
