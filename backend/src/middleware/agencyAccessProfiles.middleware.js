import { AgencyScopeDenial } from '../utils/agencyScopeDenial.js';
import User from '../models/User.model.js';
import Agency from '../models/Agency.model.js';
import pool from '../config/database.js';
import { isStaffAccount } from '../utils/staffEligibility.js';
import { applyAgencyAccess, AGENCY_ACCESS_FIELDS } from '../utils/agencyAccessPolicy.js';
import { accessProfileSchemaReady, isAccessProfileCompany, readAgencyAccess } from '../services/agencyAccessProfiles.service.js';
import { isQaAuditorIdentity } from '../utils/qaAuditorPolicy.js';

export const LEGACY_SCOPED_ACCESS_INPUTS = ['companyCardEnabled','companyCarSubmitAccess','companyCarManageAccess',
  'skillBuilderEligible','groupSupervisionEligible','hasPayrollAccess','hasBillingAccess','isMarketingContact',
  'hasCredentialingAccess','hasDepartmentAccess','isHourlyWorker','hasHiringAccess','hasOutreachAccess','hasMedicalRecordsReleaseAccess',
  'hasGamesAccess','hasProviderAccess','hasStaffAccess','hasSupervisorPrivileges','hasSkillBuilderCoordinatorAccess',
  'hasPlatformGearAccess'];

export async function rejectGlobalAgencyAccessWrites(req, res, next) {
  try {
    if (LEGACY_SCOPED_ACCESS_INPUTS.some(key => Object.hasOwn(req.body || {}, key)) && await accessProfileSchemaReady()) {
      return res.status(400).json({ error: { message: 'Use the company selector in Agency roles & permissions. A profile update cannot change access across companies.' } });
    }
    if (Object.hasOwn(req.body||{},'role') && await accessProfileSchemaReady()) {
      const target=await User.findById(Number(req.params.id),{raw:true});
      if(isStaffAccount(target) && req.body.role!==target.role && req.body.role!=='super_admin' && target.role!=='super_admin') {
        return res.status(400).json({error:{message:'Working roles are set separately for each company. Use Agency roles & permissions.'}});
      }
    }
    next();
  } catch (error) { next(error); }
}

function soleDirectAlternative(memberships, preferredId) {
  const alternatives = memberships.filter(row => Number(row.id) !== preferredId
    && ![false, 0, '0'].includes(row.is_active) && ![true, 1, '1'].includes(row.is_archived)
    && ![false, 0, '0'].includes(row.membership_is_active));
  const [row] = alternatives;
  return alternatives.length === 1 && [true, 1, '1'].includes(row.is_direct_membership)
    && isAccessProfileCompany(row.organization_type) ? row : null;
}

export async function scopeAgencyRequest(req) {
  if (!req.user?.id || req.user.demoMode || req.assistantIdentity || req.qaAuditorIdentity || isQaAuditorIdentity(req.user)) return;
  if (!await accessProfileSchemaReady()) return;
  const user = (req.__authSnapshot?.user && Number(req.__authSnapshot.user.id) === Number(req.user.id))
    ? req.__authSnapshot.user
    : await User.findById(req.user.id, { raw: true });
  if (!isStaffAccount(user)) return;
  // NoteWorthy uses explicit owner/employee mappings at each endpoint. An
  // employee's stable payroll identity can differ from their existing login.
  // Ignore ambient UI agency selection here; it must neither deny their own
  // statements nor confer that agency's administrative/clinical permissions.
  if(['/api/noteworthy','/api/plotline'].includes(req.baseUrl) && user.role!=='super_admin') {
    const permissions=Object.fromEntries(AGENCY_ACCESS_FIELDS.map(f=>[f.key,false]));
    req.user={...req.user,role:'provider',effectiveRole:'provider',platformRole:user.role,
      agencyId:null,scopedAgencyId:null,agencyScopeResolved:true,...permissions,agencyAccess:{role:'provider',permissions}};
    return;
  }
  const inputs = [
    ['route', req.params?.agencyId],
    ['body', req.body?.agencyId],
    ['query', req.query?.agencyId],
    ['agency_route', /\/agencies$/.test(req.baseUrl || '') ? req.params?.id : null],
    ['header', req.headers?.['x-agency-id']],
    ['principal', req.user.agencyId]
  ];
  const [inputSource, inputId] = inputs.find(([, value]) => value) || ['membership_default', req.user.agencyId];
  let scopeSource = inputSource;
  let defaultMemberships;
  let agencyId = Number(inputId);
  req.user.platformRole = user.role;
  req.user.agencyScopeResolved = true;
  // Global superadmin authority is deliberate and is never granted by an agency.
  if (user.role === 'super_admin') {
    req.user.role = 'super_admin';
    req.user.effectiveRole = 'super_admin';
    req.user.scopedAgencyId = agencyId;
    if (req.__resolvedAgency && Number(req.__resolvedAgency.id) === agencyId) {
      req.scopedAgencyFeatureFlags = req.__resolvedAgency.agency?.feature_flags || {};
    }
    return;
  }
  if (!Number.isSafeInteger(agencyId) || agencyId < 1) {
    const memberships = await User.getAgencies(user.id);
    scopeSource = 'membership_default';
    // The membership catalog can include a disabled company with an active
    // employee affiliation. Only an implicit default may choose another row.
    const preferred = memberships.find(row => row.is_default) || memberships[0];
    agencyId = Number(preferred?.id);
    if (['GET', 'HEAD'].includes(req.method) && inputs.every(([, value]) => value == null)) defaultMemberships = memberships;
  }
  if (!Number.isSafeInteger(agencyId) || agencyId < 1) {
    req.user.role = req.user.effectiveRole = 'provider';
    const permissions=Object.fromEntries(AGENCY_ACCESS_FIELDS.map(f=>[f.key,false]));
    req.user = {...req.user,...permissions,agencyAccess:{role:'provider',permissions}};
    return;
  }
  const agency = (req.__resolvedAgency && Number(req.__resolvedAgency.id) === agencyId)
    ? req.__resolvedAgency.agency
    : await Agency.findById(agencyId);
  req.scopedAgencyFeatureFlags=agency?.feature_flags || {};
  if (String(agency?.organization_type).toLowerCase() === 'affiliation') {
    req.user.role = req.user.effectiveRole || 'member';
    const permissions=Object.fromEntries(AGENCY_ACCESS_FIELDS.map(f=>[f.key,false]));
    req.user = {...req.user,...permissions,agencyAccess:{role:req.user.role,permissions}};
    return;
  }
  if (String(agency?.organization_type).toLowerCase() === 'school') {
    const [parents] = await pool.execute('SELECT agency_id FROM organization_affiliations WHERE organization_id=? AND COALESCE(is_active,1)=1 ORDER BY id',[agencyId]);
    const memberships = await User.getAgencies(user.id);
    const available = parents.map(p=>Number(p.agency_id)).filter(parent=>memberships.some(m=>Number(m.id)===parent));
    const selected = Number(req.headers?.['x-agency-id']);
    scopeSource = 'school_parent';
    agencyId = available.includes(selected) ? selected : available[0];
    if (!agencyId) throw Object.assign(new Error('An active company affiliation is required for this school.'),{status:403,code:'AGENCY_ACCESS_REQUIRED'});
  }
  let denialReason;
  const options = { onPolicyDenial(reason) { denialReason = reason; } };
  let access = await readAgencyAccess(user.id, agencyId, pool, options);
  // Trust the current policy query over the cached catalog. Retry only a read
  // with no explicit target and one direct alternative after a disabled company.
  if (!access && denialReason === 'company_inactive' && scopeSource === 'membership_default' && defaultMemberships) {
    const alternative = soleDirectAlternative(defaultMemberships, agencyId);
    if (alternative) {
      const agency = await Agency.findById(alternative.id);
      if (isAccessProfileCompany(agency?.organization_type)) {
        denialReason = undefined;
        access = await readAgencyAccess(user.id, alternative.id, pool, { ...options, requireDirectMembership: true });
        agencyId = Number(alternative.id);
        req.scopedAgencyFeatureFlags = agency?.feature_flags || {};
      }
    }
  }
  if (!access && denialReason) throw new AgencyScopeDenial(denialReason, scopeSource);
  if (!access) throw Object.assign(new Error('You do not have active access to this company.'), { status: 403, code: 'AGENCY_ACCESS_REQUIRED' });
  if (access.financialAccessOnly && !access.permissions.has_billing_access) throw Object.assign(new Error('Billing access is turned off for this company.'), {status:403,code:'AGENCY_ACCESS_REQUIRED'});
  if (access.legacyAccessOnly && !Object.values(access.permissions).some(Boolean)) throw Object.assign(new Error('Access is turned off for this company.'),{status:403,code:'AGENCY_ACCESS_REQUIRED'});
  req.user = { ...applyAgencyAccess({ ...req.user, role: user.role }, access),
    effectiveRole: access.role, agencyId, scopedAgencyId: agencyId };
}
