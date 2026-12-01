import { parseUtcDate } from '../utils/officeEventDateTime.util.js';
import { requireClientServiceKind } from './clientServiceContext.service.js';
import {requireTestingEligibility,approvedTestingCodeAssignments} from './testingEligibility.service.js';
import {requiresTestingRole,testingServiceDefinition} from '../content/testingServicePolicy.js';
import { requireClientSessionBooking } from './clientSessionBookingRollout.service.js';
import { readProviderServices } from './providerServiceOfferings.service.js';
import { RESTRICTED_CODES } from '../content/handbookCodePresentation.js';
import TenantService from '../models/TenantService.model.js';
import StaffServiceAssignment from '../models/StaffServiceAssignment.model.js';
import { resolveAgencySchedulingCatalog } from './agencySchedulingCatalog.service.js';
import { readStaffCareEligibility } from './staffCareEligibility.service.js';
import pool from '../config/database.js';
import { deriveCredentialTier, eligibleServiceCodesForTier, isServiceCodeDeniedForTier } from '../utils/clinicalServiceCodeEligibility.js';
import { filterServiceCodesForCredential, grantedServiceCodesForProvider, loadCredentialOverrides } from './billingRules.service.js';
import { resolvePolicyRuleForServiceCode, isServiceCodeEnabledForAgency } from './billingPolicy.service.js';
import { isTransitionSchedulingSelection } from './transitionSchedulingContext.service.js';

const FALLBACK_APPOINTMENT_TYPES = [
  { code: 'SESSION', label: 'Session', colorToken: 'session', sortOrder: 10 },
  { code: 'SUPERVISION', label: 'Supervision', colorToken: 'supervision', sortOrder: 20 },
  { code: 'ASSESSMENT', label: 'Assessment/Evaluation', colorToken: 'assessment', sortOrder: 30 },
  { code: 'AVAILABLE_SLOT', label: 'Available Slot', colorToken: 'available', sortOrder: 40 },
  { code: 'SCHEDULE_BLOCK', label: 'Schedule Block', colorToken: 'block', sortOrder: 50 },
  { code: 'MEETING', label: 'Meeting', colorToken: 'meeting', sortOrder: 60 },
  { code: 'EVENT', label: 'Event', colorToken: 'event', sortOrder: 70 },
  { code: 'INDIRECT_SERVICES', label: 'Indirect Services', colorToken: 'indirect', sortOrder: 80 }
];

const FALLBACK_SERVICE_CODES = [
  { code: 'H0032', label: 'Mental health service plan development', isBillable: true, defaultNoteType: 'PROGRESS_NOTE', minDurationMinutes: null },
  { code: 'H2014', label: 'Skills training and development', isBillable: true, defaultNoteType: 'PROGRESS_NOTE', minDurationMinutes: null },
  { code: 'H2022', label: 'Community psychiatric supportive treatment', isBillable: true, defaultNoteType: 'PROGRESS_NOTE', minDurationMinutes: null },
  { code: '90832', label: 'Psychotherapy, 30 minutes', isBillable: true, defaultNoteType: 'PROGRESS_NOTE', minDurationMinutes: 16 },
  { code: '90834', label: 'Psychotherapy, 45 minutes', isBillable: true, defaultNoteType: 'PROGRESS_NOTE', minDurationMinutes: 38 },
  { code: '90837', label: 'Psychotherapy, 60 minutes', isBillable: true, defaultNoteType: 'PROGRESS_NOTE', minDurationMinutes: 53 },
  { code: 'TUTORING', label: 'Tutoring Session', isBillable: true, defaultNoteType: null, minDurationMinutes: null },
  { code: 'ADMIN', label: 'Administrative/Non-billable', isBillable: false, defaultNoteType: 'ADMIN_NOTE', minDurationMinutes: null }
];

const FALLBACK_APPOINTMENT_SUBTYPES = [
  { code: 'AVAILABLE_INTAKE', appointmentTypeCode: 'AVAILABLE_SLOT', label: 'Available Intake', sortOrder: 10 },
  { code: 'AVAILABLE_SESSION', appointmentTypeCode: 'AVAILABLE_SLOT', label: 'Available Session', sortOrder: 20 },
  { code: 'PERSONAL', appointmentTypeCode: 'EVENT', label: 'Personal', sortOrder: 10 },
  { code: 'SCHEDULE_HOLD', appointmentTypeCode: 'EVENT', label: 'Schedule Hold', sortOrder: 20 },
  { code: 'GROUP_THERAPY', appointmentTypeCode: 'SESSION', label: 'Group Therapy', sortOrder: 30 },
  { code: 'TELEHEALTH', appointmentTypeCode: 'SESSION', label: 'Telehealth', sortOrder: 40 },
  { code: 'TUTORING', appointmentTypeCode: 'SESSION', label: 'Tutoring', sortOrder: 50 }
];

const DIRECT_SERVICE_APPOINTMENT_TYPES = new Set(['SESSION', 'ASSESSMENT']);
const FALLBACK_MIN_DURATION_BY_CODE = new Map(
  FALLBACK_SERVICE_CODES
    .map((row) => [String(row?.code || '').trim().toUpperCase(), Number(row?.minDurationMinutes || 0) || null])
    .filter(([code]) => !!code)
);

function normalizeCode(value) {
  return String(value || '').trim().toUpperCase() || null;
}

function normalizeModality(value) {
  const normalized = String(value || '').trim().toUpperCase();
  return ['IN_PERSON', 'TELEHEALTH'].includes(normalized) ? normalized : null;
}

async function listActiveAppointmentTypes() {
  try {
    const [rows] = await pool.execute(
      `SELECT code, label, color_token, sort_order
       FROM appointment_types
       WHERE is_active = TRUE
       ORDER BY sort_order ASC, code ASC`
    );
    return (rows || []).map((r) => ({
      code: String(r.code || '').toUpperCase(),
      label: String(r.label || '').trim(),
      colorToken: String(r.color_token || '').trim() || 'default',
      sortOrder: Number(r.sort_order || 0)
    }));
  } catch (e) {
    if (e?.code === 'ER_NO_SUCH_TABLE') return FALLBACK_APPOINTMENT_TYPES;
    throw e;
  }
}

async function listActiveAppointmentSubtypes() {
  try {
    const [rows] = await pool.execute(
      `SELECT code, appointment_type_code, label, sort_order
       FROM appointment_subtypes
       WHERE is_active = TRUE
       ORDER BY appointment_type_code ASC, sort_order ASC, code ASC`
    );
    return (rows || []).map((r) => ({
      code: String(r.code || '').toUpperCase(),
      appointmentTypeCode: String(r.appointment_type_code || '').toUpperCase(),
      label: String(r.label || '').trim(),
      sortOrder: Number(r.sort_order || 0)
    }));
  } catch (e) {
    if (e?.code === 'ER_NO_SUCH_TABLE') return FALLBACK_APPOINTMENT_SUBTYPES;
    throw e;
  }
}

// All three catalog passes use the same agency and credential tier in one booking request.
function bookingPolicyLookup(agencyId, credentialTier) {
  const rules = new Map();
  const activations = new Map();
  return {
    rule(code) {
      if (!rules.has(code)) rules.set(code, resolvePolicyRuleForServiceCode({ agencyId, serviceCode: code, credentialTier }));
      return rules.get(code);
    },
    enabled(code) {
      if (!activations.has(code)) activations.set(code, isServiceCodeEnabledForAgency({ agencyId, serviceCode: code }));
      return activations.get(code);
    }
  };
}

async function listActiveServiceCodes({ agencyId = null, policy } = {}) {
  try {
    const [rows] = await pool.execute(
      `SELECT code, label, is_billable, default_note_type, min_duration_minutes
       FROM scheduling_service_codes
       WHERE is_active = TRUE
       ORDER BY code ASC`
    );
    const mapped = (rows || []).map((r) => ({
      code: String(r.code || '').toUpperCase(),
      label: String(r.label || '').trim() || String(r.code || '').toUpperCase(),
      isBillable: Boolean(r.is_billable),
      defaultNoteType: String(r.default_note_type || '').trim() || null,
      minDurationMinutes: Number(r.min_duration_minutes || 0) || FALLBACK_MIN_DURATION_BY_CODE.get(String(r.code || '').toUpperCase()) || null
    }));
    if (!Number(agencyId || 0)) return mapped;
    const enriched = [];
    for (const row of mapped) {
      const enabled = await policy.enabled(row.code);
      if (!enabled) continue;
      const policyRule = await policy.rule(row.code);
      enriched.push({
        ...row,
        minDurationMinutes: Number(policyRule?.minMinutes || 0) || row.minDurationMinutes || null,
        maxDurationMinutes: Number(policyRule?.maxMinutes || 0) || null,
        unitMinutes: Number(policyRule?.unitMinutes || 0) || null,
        unitCalcMode: String(policyRule?.unitCalcMode || '').trim() || null,
        maxUnitsPerDay: Number(policyRule?.maxUnitsPerDay || 0) || null,
        policyProfileId: Number(policyRule?.policyProfileId || 0) || null
      });
    }
    return enriched;
  } catch (e) {
    if (e?.code === 'ER_BAD_FIELD_ERROR') {
      const [rows] = await pool.execute(
        `SELECT code, label, is_billable, default_note_type
         FROM scheduling_service_codes
         WHERE is_active = TRUE
         ORDER BY code ASC`
      );
      const mapped = (rows || []).map((r) => ({
        code: String(r.code || '').toUpperCase(),
        label: String(r.label || '').trim() || String(r.code || '').toUpperCase(),
        isBillable: Boolean(r.is_billable),
        defaultNoteType: String(r.default_note_type || '').trim() || null,
        minDurationMinutes: FALLBACK_MIN_DURATION_BY_CODE.get(String(r.code || '').toUpperCase()) || null
      }));
      if (!Number(agencyId || 0)) return mapped;
      const filtered = [];
      for (const row of mapped) {
        const enabled = await policy.enabled(row.code);
        if (enabled) filtered.push(row);
      }
      return filtered;
    }
    if (e?.code === 'ER_NO_SUCH_TABLE') return FALLBACK_SERVICE_CODES;
    throw e;
  }
}

async function listEligibleServiceCodesForTier(credentialTier, agencyId, policy) {
  const tier = String(credentialTier || '').trim().toLowerCase();
  if (!tier) return [];

  try {
    const [rows] = await pool.execute(
      `SELECT s.code, s.label, s.is_billable, s.default_note_type, s.min_duration_minutes,
              e.min_duration_minutes_override
       FROM credential_service_code_eligibility e
       JOIN scheduling_service_codes s ON s.code = e.service_code
       WHERE e.credential_tier = ?
         AND e.allowed = TRUE
         AND s.is_active = TRUE
       ORDER BY s.code ASC`,
      [tier]
    );
    const mapped = (rows || []).map((r) => ({
      code: String(r.code || '').toUpperCase(),
      label: String(r.label || '').trim() || String(r.code || '').toUpperCase(),
      isBillable: Boolean(r.is_billable),
      defaultNoteType: String(r.default_note_type || '').trim() || null,
      minDurationMinutes:
        Number(r.min_duration_minutes_override || 0)
        || Number(r.min_duration_minutes || 0)
        || FALLBACK_MIN_DURATION_BY_CODE.get(String(r.code || '').toUpperCase())
        || null
    }));
    if (!Number(agencyId || 0)) return mapped;
    const enriched = [];
    for (const row of mapped) {
      const policyRule = await policy.rule(row.code);
      if (policyRule && (!policyRule.enabledForAgency || !policyRule.allowedForCredentialTier)) continue;
      enriched.push({
        ...row,
        minDurationMinutes: Number(policyRule?.minMinutes || 0) || row.minDurationMinutes || null,
        maxDurationMinutes: Number(policyRule?.maxMinutes || 0) || null,
        unitMinutes: Number(policyRule?.unitMinutes || 0) || null,
        unitCalcMode: String(policyRule?.unitCalcMode || '').trim() || null,
        maxUnitsPerDay: Number(policyRule?.maxUnitsPerDay || 0) || null,
        policyProfileId: Number(policyRule?.policyProfileId || 0) || null
      });
    }
    return enriched;
  } catch (e) {
    if (e?.code === 'ER_BAD_FIELD_ERROR') {
      try {
        const [rows] = await pool.execute(
          `SELECT s.code, s.label, s.is_billable, s.default_note_type, s.min_duration_minutes
           FROM credential_service_code_eligibility e
           JOIN scheduling_service_codes s ON s.code = e.service_code
           WHERE e.credential_tier = ?
             AND e.allowed = TRUE
             AND s.is_active = TRUE
           ORDER BY s.code ASC`,
          [tier]
        );
        const mapped = (rows || []).map((r) => ({
          code: String(r.code || '').toUpperCase(),
          label: String(r.label || '').trim() || String(r.code || '').toUpperCase(),
          isBillable: Boolean(r.is_billable),
          defaultNoteType: String(r.default_note_type || '').trim() || null,
          minDurationMinutes:
            Number(r.min_duration_minutes || 0)
            || FALLBACK_MIN_DURATION_BY_CODE.get(String(r.code || '').toUpperCase())
            || null
        }));
        if (!Number(agencyId || 0)) return mapped;
        const filtered = [];
        for (const row of mapped) {
          const policyRule = await policy.rule(row.code);
          if (policyRule && (!policyRule.enabledForAgency || !policyRule.allowedForCredentialTier)) continue;
          filtered.push({
            ...row,
            minDurationMinutes: Number(policyRule?.minMinutes || 0) || row.minDurationMinutes || null
          });
        }
        return filtered;
      } catch (inner) {
        if (inner?.code !== 'ER_BAD_FIELD_ERROR') throw inner;
      }
    }
    if (e?.code !== 'ER_NO_SUCH_TABLE') throw e;
  }

  const fallbackCodes = eligibleServiceCodesForTier(tier);
  if (fallbackCodes === null) return await listActiveServiceCodes();
  const active = await listActiveServiceCodes({ agencyId, policy });
  const allowed = new Set((fallbackCodes || []).map((c) => String(c || '').trim().toUpperCase()));
  return active.filter((s) => allowed.has(s.code));
}

export async function getSchedulingBookingMetadata({ userRole, providerCredentialText, agencyId = null, providerId = null, businessType = null, tenantServiceId = null }) {
  const careEligibility = await readStaffCareEligibility(providerId, agencyId);
  const credentialTier = providerId ? careEligibility.credentialTier : deriveCredentialTier({ userRole, providerCredentialText });
  const policy = bookingPolicyLookup(agencyId, credentialTier);
  const [appointmentTypes, appointmentSubtypes, allServiceCodes, eligibleForTier] = await Promise.all([
    listActiveAppointmentTypes(),
    listActiveAppointmentSubtypes(),
    listActiveServiceCodes({ agencyId, policy }),
    careEligibility.canProvideCare ? listEligibleServiceCodesForTier(credentialTier, agencyId, policy) : []
  ]);
  const eligibleServiceCodes = eligibleForTier.filter(row => !isServiceCodeDeniedForTier(credentialTier, row.code));

  const catalog = await resolveAgencySchedulingCatalog({ agencyId, credentialTier, allServiceCodes, eligibleServiceCodes, policyLookup: policy });
  const credentialOverrides = await loadCredentialOverrides('CO');
  const grantedServiceCodes = providerId ? await grantedServiceCodesForProvider(agencyId, providerId) : [];
  let visibleServiceCodes = careEligibility.canProvideCare?filterServiceCodesForCredential(catalog.eligibleServiceCodes, credentialTier, credentialOverrides, grantedServiceCodes):[];
  if (agencyId && visibleServiceCodes.some(row => RESTRICTED_CODES.includes(row.code))) {
    const [[agency]] = await pool.execute('SELECT slug, portal_url FROM agencies WHERE id = ?', [agencyId]);
    if ([agency?.slug, agency?.portal_url].some(value => String(value || '').trim().toLowerCase() === 'itsco')) {
      // Skill Builders has a separate booking flow. H0025 and H2032 are currently unapproved.
      visibleServiceCodes = visibleServiceCodes.filter(({ code }) => !RESTRICTED_CODES.includes(code)
        || (!['H2014', 'H0025', 'H2032'].includes(code) && grantedServiceCodes.includes(code)));
    }
  }
  // Academic tutoring uses its configured service and active tutoring role,
  // without inventing a clinical credential or a medical service-code grant.
  const tutoringEligible=businessType==='tutoring'&&(careEligibility.canProvideTutoring||careEligibility.canProvideCare);
  if (tutoringEligible && !visibleServiceCodes.some(row=>row.code==='TUTORING')) {
    const offered = await readProviderServices(providerId,agencyId);
    if ((offered.careEligibility.canProvideCare||offered.careEligibility.canProvideTutoring) && offered.services.some(row=>row.serviceType==='tutoring'&&row.offered)) {
      const services = (await TenantService.listForAgency(agencyId,{includeInactive:false}))
        .filter(row=>row.businessType==='tutoring'&&row.serviceCode==='TUTORING'&&row.isActive!==false&&(!tenantServiceId||Number(row.id)===Number(tenantServiceId)));
      if (services.length===1) visibleServiceCodes.push({code:'TUTORING',label:services[0].name,
        tenantServiceId:services[0].id,isBillable:false,defaultNoteType:null,minDurationMinutes:null,defaultDurationMinutes:services[0].defaultDurationMinutes||null});
    }
  }
  if(providerId && visibleServiceCodes.some(row=>requiresTestingRole(row.code))) {
    try {
      await requireTestingEligibility({agencyId,userId:providerId,serviceCodes:visibleServiceCodes.map(row=>row.code),checkCodeAssignments:false});
      const allowed=new Set(await approvedTestingCodeAssignments(agencyId,providerId));
      visibleServiceCodes=visibleServiceCodes.filter(row=>{const definition=testingServiceDefinition(row.code);return !requiresTestingRole(row.code)||allowed.has(definition.baseCode||definition.code);});
    }
    catch(error) { if(error.status!==403)throw error;visibleServiceCodes=visibleServiceCodes.filter(row=>!requiresTestingRole(row.code)); }
  }
  if (providerId && agencyId && visibleServiceCodes.length) {
    const assigned = await StaffServiceAssignment.listServiceIdsForUser(agencyId, providerId);
    if (assigned.length) {
      const services = await TenantService.listForAgency(agencyId);
      visibleServiceCodes = visibleServiceCodes.filter(row => {
        const matching = services.filter(service => service.serviceCode === row.code);
        return !matching.length || matching.some(service => service.isActive && assigned.includes(Number(service.id)));
      });
    }
  }
  return {
    credentialTier,
    careEligibility,
    appointmentTypes,
    appointmentSubtypes,
    allServiceCodes: catalog.allServiceCodes,
    eligibleServiceCodes: careEligibility.canProvideCare || tutoringEligible ? visibleServiceCodes : []
  };
}

export async function validateSchedulingSelection({
  clientIds = [],
  enforceSessionRollout = false,
  actorUserId = null,
  agencyId = null,
  providerId = null,
  userRole,
  providerCredentialText,
  appointmentTypeCode,
  appointmentSubtypeCode,
  serviceCode,
  tenantServiceId = null,
  modality,
  scheduledStartAt = null,
  scheduledEndAt = null
}) {
  const normalizedAppointmentTypeCode = normalizeCode(appointmentTypeCode);
  const normalizedAppointmentSubtypeCode = normalizeCode(appointmentSubtypeCode);
  const normalizedServiceCode = normalizeCode(serviceCode);
  const transitionScheduling=isTransitionSchedulingSelection({actorUserId,agencyId,providerId,tenantServiceId,serviceCode:normalizedServiceCode});
  if(transitionScheduling) {
    const service=await TenantService.findById(tenantServiceId,agencyId);
    if(!service?.isActive || !service.isStaffBookable || !service.allowsIndividual || normalizeCode(service.serviceCode)!==normalizedServiceCode)
      throw Object.assign(new Error('Choose an active individual service configured for this practice.'),{status:400,code:'TRANSITION_SERVICE_UNAVAILABLE'});
  }
  if (enforceSessionRollout && DIRECT_SERVICE_APPOINTMENT_TYPES.has(normalizedAppointmentTypeCode)) {
    if (normalizedServiceCode === 'TUTORING') await requireClientSessionBooking(agencyId, providerId, undefined, {businessType:'tutoring'});
    else await requireClientSessionBooking(agencyId, providerId, undefined, { actorUserId });
  }
  await requireTestingEligibility({agencyId,userId:providerId,serviceCodes:[normalizedServiceCode],serviceDate:scheduledStartAt});
  if (DIRECT_SERVICE_APPOINTMENT_TYPES.has(normalizedAppointmentTypeCode)) await requireClientServiceKind({ agencyId, providerId, clientIds,
    serviceKind: normalizedServiceCode === 'TUTORING' ? 'tutoring' : 'counseling' });
  const normalizedModality = normalizeModality(modality);

  const metadata = await getSchedulingBookingMetadata({ userRole, providerCredentialText, agencyId, providerId,
    businessType:normalizedServiceCode==='TUTORING'?'tutoring':null,tenantServiceId });
  if(transitionScheduling && !(normalizedServiceCode==='TUTORING'
    ? metadata.careEligibility?.canProvideTutoring || metadata.careEligibility?.canProvideCare : metadata.careEligibility?.canProvideCare))
    throw Object.assign(new Error('Client care is not enabled for the selected provider in this practice.'),{status:403,code:'CARE_PROVIDER_ASSIGNMENT_REQUIRED'});
  const typeCodes = new Set((metadata.appointmentTypes || []).map((t) => t.code));
  const subtypeRows = metadata.appointmentSubtypes || [];

  if (normalizedAppointmentTypeCode && !typeCodes.has(normalizedAppointmentTypeCode)) {
    const err = new Error(`Unsupported appointmentTypeCode: ${normalizedAppointmentTypeCode}`);
    err.status = 400;
    throw err;
  }

  if (normalizedAppointmentSubtypeCode) {
    const subtype = subtypeRows.find((s) => s.code === normalizedAppointmentSubtypeCode);
    if (!subtype) {
      const err = new Error(`Unsupported appointmentSubtypeCode: ${normalizedAppointmentSubtypeCode}`);
      err.status = 400;
      throw err;
    }
    if (normalizedAppointmentTypeCode && subtype.appointmentTypeCode !== normalizedAppointmentTypeCode) {
      const err = new Error('appointmentSubtypeCode does not belong to appointmentTypeCode');
      err.status = 400;
      throw err;
    }
  }

  if (normalizedAppointmentTypeCode && DIRECT_SERVICE_APPOINTMENT_TYPES.has(normalizedAppointmentTypeCode) && !normalizedServiceCode) {
    const err = new Error('serviceCode is required for direct-service appointment types');
    err.status = 400;
    throw err;
  }

  if (normalizedServiceCode) {
    const policyRule = Number(agencyId || 0)
      ? await resolvePolicyRuleForServiceCode({
        agencyId,
        serviceCode: normalizedServiceCode,
        credentialTier: metadata.credentialTier
      })
      : null;
    if (policyRule && !policyRule.enabledForAgency) {
      const err = new Error(`${normalizedServiceCode} is disabled for this agency`);
      err.status = 400;
      err.code = 'SERVICE_CODE_DISABLED_BY_AGENCY';
      throw err;
    }
    if (!transitionScheduling && policyRule && !policyRule.allowedForCredentialTier) {
      const err = new Error(`The selected provider’s ${metadata.careEligibility?.hcbsCategory ? `HCBS Category ${metadata.careEligibility.hcbsCategory}` : 'care classification'} is not enabled for service code ${normalizedServiceCode}. Review the provider’s care classification and agency service-code policy.`);
      err.status = 403;
      err.code = 'SERVICE_CODE_NOT_ALLOWED';
      throw err;
    }

    const allowedSet = new Set((metadata.eligibleServiceCodes || []).map((c) => c.code));
    if (!transitionScheduling && !allowedSet.has(normalizedServiceCode)) {
      const err = new Error(`Service code ${normalizedServiceCode} is not enabled for the selected provider’s care classification or service assignments. Review the provider’s HCBS category and assigned services.`);
      err.status = 403;
      err.code = 'SERVICE_CODE_NOT_ALLOWED';
      throw err;
    }

    const durationRule = (metadata.eligibleServiceCodes || []).find((row) => row.code === normalizedServiceCode) || null;
    const minDurationMinutes =
      Number(policyRule?.minMinutes || 0)
      || Number(durationRule?.minDurationMinutes || 0)
      || FALLBACK_MIN_DURATION_BY_CODE.get(normalizedServiceCode)
      || null;
    const maxDurationMinutes = Number(policyRule?.maxMinutes || 0) || Number(durationRule?.maxDurationMinutes || 0) || null;
    if ((minDurationMinutes || maxDurationMinutes) && scheduledStartAt && scheduledEndAt) {
      const start = parseUtcDate(scheduledStartAt);
      const end = parseUtcDate(scheduledEndAt);
      if (start && end) {
        const minutes = Math.round((end.getTime() - start.getTime()) / 60000);
        if (minDurationMinutes && minutes < minDurationMinutes) {
          const err = new Error(
            `${normalizedServiceCode} requires at least ${minDurationMinutes} minutes; received ${minutes} minutes`
          );
          err.status = 400;
          err.code = 'SERVICE_CODE_MIN_DURATION';
          err.meta = { serviceCode: normalizedServiceCode, minimumMinutes: minDurationMinutes, providedMinutes: minutes };
          throw err;
        }
        if (maxDurationMinutes && minutes > maxDurationMinutes) {
          const err = new Error(
            `${normalizedServiceCode} allows at most ${maxDurationMinutes} minutes; received ${minutes} minutes`
          );
          err.status = 400;
          err.code = 'SERVICE_CODE_MAX_DURATION';
          err.meta = { serviceCode: normalizedServiceCode, maximumMinutes: maxDurationMinutes, providedMinutes: minutes };
          throw err;
        }
      }
    }
  }

  return {
    appointmentTypeCode: normalizedAppointmentTypeCode,
    appointmentSubtypeCode: normalizedAppointmentSubtypeCode,
    serviceCode: normalizedServiceCode,
    modality: normalizedModality,
    credentialTier: metadata.credentialTier
  };
}
