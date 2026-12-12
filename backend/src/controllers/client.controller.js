import { chartRecordDate } from '../utils/chartRecordDate.js';
import { clientDirectoryProviderScope } from '../utils/clientDirectoryProviderScope.js';
import { projectClientPscFields } from '../utils/clinicalPscProjection.js';
import { buildPaperPacketClinicalSections } from '../utils/paperPacketClinicalProjection.js';
import { screeningSourceFields } from '../services/h0002SourceEvidence.js';
import { terminationWorkflowContext, initiateClientTermination, terminationStaff, readTerminationWorkflowNote, readCompletedTerminationNote } from '../services/clientTerminationWorkflow.service.js';
import { supervisorCanAccessClient } from '../utils/supervisorSchoolAccess.js';
import { canReadClientCareContext } from '../services/clientCareReadAccess.service.js';
import { isRealInactiveClient } from '../utils/clientInactivePolicy.js';
import {withClientSchedulingLock} from '../services/clientSchedulingGuard.service.js';
import { canMarkClientInactive, isClosureStatus, clientClosureReview, validateClientClosureReview, queueClientClosureNote } from '../services/clientClosureReview.service.js';
import { attachCaseloadIdentities } from '../services/clientChartIdentity.service.js';
import { clientServiceKindsForAgency } from '../services/clientServiceCatalog.service.js';
import { isOfficeRootOrganization, supportsAgencyOfficeClients } from '../utils/clientOfficeOrganization.js';
import { supportsDirectorySort } from '../utils/clientDirectoryPage.js';
import { generatedClientInitials } from '../../../frontend/src/navigation/clientInitials.js';
import { attachRosterServiceContexts } from '../services/clientServiceContext.service.js';
import {filterClientDemos} from '../utils/clientDemoFilter.js';
import { generateUniqueSixDigitClientCode } from '../utils/clientCode.js';
import { readableIntakeKey, readableIntakeValue, flattenIntakeFields } from '../utils/intakeResponsePresentation.js';
import { clientSummaryTone } from '../utils/clientSummaryTone.js';
import { attachParentContactCounts } from '../services/parentContactCounts.service.js';
import { cardUrlKey } from '../services/insuranceCards/policy.js';
import { validateFaxFields } from '../services/faxExtraction.service.js';
import { createClientFromFax, getFaxDraft } from '../services/faxIntake.service.js';
import { readClientInsurance } from '../services/clientInsurance.service.js';
import { requireClientAccountSupport } from '../services/clientAccountSupportAccess.service.js';
import { decodeInsuranceProfile } from '../models/GuardianInsuranceProfile.model.js';
import { auditBilling } from '../services/familyBillingPolicy.service.js';
import Client from '../models/Client.model.js';
import ClientStatusHistory from '../models/ClientStatusHistory.model.js';
import ClientNotes from '../models/ClientNotes.model.js';
import ClientGuardian from '../models/ClientGuardian.model.js';
import ClientGuardianIntakeProfile from '../models/ClientGuardianIntakeProfile.model.js';
import ClientSchoolStaffRoiAccess from '../models/ClientSchoolStaffRoiAccess.model.js';
import User from '../models/User.model.js';
import Agency from '../models/Agency.model.js';
import OrganizationAffiliation from '../models/OrganizationAffiliation.model.js';
import AgencySchool from '../models/AgencySchool.model.js';
import pool from '../config/database.js';
import { explicitRecordedSex } from '../utils/clientCareSummary.js';
import StorageService from '../services/storage.service.js';
import DocumentEncryptionService from '../services/documentEncryption.service.js';
import { adjustProviderSlots, clientStatusConsumesProviderSlot } from '../services/providerSlots.service.js';
import { enqueueD11ComplianceEnsure } from '../services/d11Compliance.service.js';
import { notifyClientBecameCurrent, notifyClientChecklistUpdated, notifyPaperworkReceived, notifyClientTerminated } from '../services/clientNotifications.service.js';
import { createClientOnboardingTaskForProvider } from '../services/clientOnboardingTask.service.js';
import { logAuditEvent } from '../services/auditEvent.service.js';
import { logClientAccess } from '../services/clientAccessLog.service.js';
import {
  providerHasAssignedClientAccess as providerHasAssignedClientAccessSvc,
  resolveClientRecordAccess
} from '../services/clientRecordAccess.service.js';
import Notification from '../models/Notification.model.js';
import NotificationDispatcherService from '../services/notificationDispatcher.service.js';
import { findProviderAssignmentId, notifyAssigneeClientAlert, saveClientAlert } from '../services/clientAlerts.service.js';
import { readClientAlertText } from '../utils/clientAlertText.js';
import crypto from 'crypto';
import { getClientStatusIdByKey } from '../utils/clientStatusCatalog.js';
import {requireRecordsCurrentStatus} from '../services/clientRecordsStatus.service.js';
import {normalizeAdministrativeSex} from '../services/demographicsImport.service.js';
import { isSkillsClientFlag } from '../utils/skillsClientFlag.js';
import { bumpGradeCanonical, normalizeGradeForSave } from '../utils/clientGrade.js';
import { syncClientGradeFromIntakeIfMissing } from '../utils/intakeGrade.util.js';
import {
  decryptIntakePayload,
  decryptIntakeSubmissionRows,
  isIntakeResponsesEncryptionConfigured
} from '../services/intakeResponsesEncryption.service.js';
import {
  listSwitchTargetEvents,
  switchClientEventRegistration
} from '../services/companyEventRegistrationSwitch.service.js';
import AgencyIntakeFieldTemplate from '../models/AgencyIntakeFieldTemplate.model.js';
import IntakeSubmission from '../models/IntakeSubmission.model.js';
import { normalizeContinuationServicesPayload } from '../utils/fallReadiness.js';
import { applyFallContinuationSideEffects } from '../services/fallContinuation.service.js';
import { addClientToSchoolYear } from '../services/clientSchoolYear.service.js';
import { stampClientTerminationSchoolYear } from '../services/clientTerminationSchoolYear.service.js';
import { clientTerminationDetails, listClientTerminationProviders } from '../services/clientTerminationDetails.service.js';
import { enrollmentFollowupContext, enrollmentFollowupPreview, sendEnrollmentFollowup } from '../services/enrollmentFollowup.service.js';
import { reopenEnrollment } from '../services/enrollmentFollowupReply.service.js';
import { findNameDuplicateGroups } from '../services/clientNameDuplicate.service.js';
import { clientDuplicateReviewAgencies } from '../services/clientChartIdentity.service.js';
import { nameMatchKey, parseFullName } from '../utils/clientNameDuplicate.js';
import {
  complianceArchiveClient,
  complianceArchiveGuardian,
  getBulkClientsDeletePreview,
  getClientDeletePreview,
  permanentDeleteDevFillClient
} from '../services/devFill.service.js';
import { supervisorCanAccessClientInOrg } from '../utils/supervisorSchoolAccess.js';
import {
  attachRenewalFlagsToClients,
  computeRenewalFlagsForClients,
  filterClientsByRenewalFlag
} from '../services/clientRenewalFlags.service.js';
import * as ClientRenewal from '../services/clientRenewal.service.js';
import {
  promoteNoteAidClientAfterSetup,
  backfillNoteAidProviderAssignments
} from '../services/noteAidClientLifecycle.service.js';

const INSURANCE_CARD_SLOTS = new Set(['primary_front', 'primary_back', 'secondary_front', 'secondary_back']);

function inferImageContentTypeFromKey(key) {
  const k = String(key || '').toLowerCase();
  if (k.endsWith('.png')) return 'image/png';
  if (k.endsWith('.webp')) return 'image/webp';
  if (k.endsWith('.gif')) return 'image/gif';
  if (k.endsWith('.svg')) return 'image/svg+xml';
  // default jpg/jpeg
  return 'image/jpeg';
}

function parseGcsPathToKey(gsPath) {
  const raw = String(gsPath || '').trim();
  if (!raw.startsWith('gs://')) return null;
  const without = raw.substring('gs://'.length);
  const firstSlash = without.indexOf('/');
  if (firstSlash === -1) return null;
  const key = without.substring(firstSlash + 1).replace(/^\//, '');
  return key || null;
}

/**
 * GET /api/clients/:id/insurance-card?slot=primary_front|primary_back|secondary_front|secondary_back
 * Returns the insurance card image for the most recent intake submission where it was provided.
 * This is authenticated (admin/support/provider roles) and decrypts the object if it was stored encrypted in GCS metadata.
 */
import { isCardReviewer } from '../services/insuranceCards/scope.js';
import { requireBillingStaff as requireCardBillingStaff } from '../services/familyLedger/policy.js';
export const getClientInsuranceCard = async (req, res, next) => {
  try {
    const clientId = parseInt(req.params.id, 10);
    if (!clientId) return res.status(400).json({ error: { message: 'Invalid client id' } });

    const slot = String(req.query.slot || '').trim().toLowerCase();
    const listing = req.query.view === 'documents';
    if (!listing && !INSURANCE_CARD_SLOTS.has(slot)) {
      return res.status(400).json({ error: { message: 'Invalid slot (expected primary_front, primary_back, secondary_front, secondary_back)' } });
    }

    const userRole = String(req.user?.role || '').toLowerCase();
    if (!await isCardReviewer(req.user)) {
      return res.status(403).json({ error: { message: 'Access denied' } });
    }

    const access = await ensureAgencyAccessToClient({ userId: req.user.id, role: userRole, clientId });
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });

    const [clientRows] = await pool.execute('SELECT agency_id FROM clients WHERE id = ?', [clientId]);
    const agencyId = Number(clientRows[0]?.agency_id);
    await requireCardBillingStaff(req.user, agencyId);
    if (userRole === 'support') await requireClientAccountSupport(req.user, clientId, agencyId);
    if (listing) {
      const [profiles] = await pool.execute(
        'SELECT p.* FROM guardian_insurance_profiles p WHERE p.agency_id=? AND (p.client_id=? OR EXISTS (SELECT 1 FROM guardian_insurance_clients g WHERE g.profile_id=p.id AND g.agency_id=p.agency_id AND g.client_id=?)) ORDER BY p.id',
        [agencyId, clientId, clientId]
      );
      const documents = [];
      for (const row of profiles) {
        const profile = decodeInsuranceProfile(row);
        for (const side of INSURANCE_CARD_SLOTS) {
          if (profile?.[cardUrlKey(side)] || profile?.[side + '_url']) documents.push({ profileId: row.id, slot: side });
        }
      }
      await logClientAccess(req, clientId, 'view_insurance_card_list');
      return res.set('Cache-Control', 'no-store').json({ documents });
    }
    const coverage = await readClientInsurance(clientId, agencyId);
    const profileId = Number(req.query.profileId || coverage?.profileId || 0);
    if (!profileId) return res.status(404).json({ error: { message: 'No assigned insurance card evidence for this client' } });
    const [profiles] = await pool.execute('SELECT DISTINCT p.* FROM guardian_insurance_profiles p LEFT JOIN guardian_insurance_clients gic ON gic.profile_id=p.id AND gic.agency_id=p.agency_id WHERE p.id=? AND p.agency_id=? AND (p.client_id=? OR gic.client_id=?)', [profileId, agencyId, clientId, clientId]);
    const profile = decodeInsuranceProfile(profiles[0]);
    const gsPath = profile?.[cardUrlKey(slot)] || profile?.[`${slot}_url`];
    const bucket = await StorageService.getGCSBucket();
    const expectedPrefix = `gs://${bucket?.name}/intake-insurance/${profile?.intake_submission_id}/`;
    if (!bucket || !((profile?.intake_submission_id && String(gsPath || '').startsWith(expectedPrefix)) || String(gsPath || '').startsWith(`gs://${bucket.name}/insurance-cards/${agencyId}/${profile?.id}/`))) return res.status(404).json({ error: { message: 'No insurance card on file for this slot' } });
    const key = parseGcsPathToKey(gsPath);
    if (!key || key.includes('..')) return res.status(404).json({ error: { message: 'Invalid insurance evidence reference' } });
    const file = bucket.file(key);
    const [exists] = await file.exists();
    if (!exists) return res.status(404).json({ error: { message: 'Insurance card file not found' } });

    const [buffer] = await file.download();
    const [metadata] = await file.getMetadata();
    const custom = metadata?.metadata || {};

    let outBuffer = buffer;
    const isEncrypted = String(custom?.isEncrypted || custom?.is_encrypted || '') === '1';
    if (isEncrypted) {
      outBuffer = await DocumentEncryptionService.decryptBuffer({
        encryptedBuffer: buffer,
        encryptionKeyId: custom?.encryptionKeyId || custom?.encryption_key_id || null,
        encryptionWrappedKeyB64: custom?.encryptionWrappedKey || custom?.encryption_wrapped_key || null,
        encryptionIvB64: custom?.encryptionIv || custom?.encryption_iv || null,
        encryptionAuthTagB64: custom?.encryptionAuthTag || custom?.encryption_auth_tag || null,
        aad: custom?.encryptionAad || custom?.encryption_aad || undefined
      });
    }

    const contentType = ['image/jpeg','image/png','application/pdf'].includes(custom.originalMimeType) ? custom.originalMimeType : inferImageContentTypeFromKey(key);
    await auditBilling({ agencyId, userId: req.user.id, clientId, action:'staff_view_insurance_card', objectId:profile.id });
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Disposition', `inline; filename=\"insurance-${slot}${key.includes('.') ? key.substring(key.lastIndexOf('.')) : ''}\"`);
    res.send(outBuffer);
  } catch (e) {
    next(e);
  }
};

function normalizeSixDigitClientCode(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const digits = raw.replace(/[^\d]/g, '');
  if (digits.length !== 6) return '';
  return digits;
}

/**
 * Build a guardian-intake-profile-shaped object from the linked
 * `client_guardians` row(s) on this client. Used as a fallback when the
 * encrypted `client_guardian_intake_profiles` row is missing or can't be
 * decrypted — without this, the "Guardian (latest intake)" panel on the
 * Overview tab stays empty even though a guardian is plainly linked to
 * the client, which confuses admins and hides useful contact info.
 *
 * We prefer the most-recently-linked guardian (matches the intent of
 * "latest intake") and return null when no guardian is linked yet.
 */
async function buildGuardianProfileFallbackFromLinked(clientId) {
  try {
    const guardians = await ClientGuardian.listForClient(clientId);
    const primary = guardians.find(guardian => !guardian.permissions_json?.relationshipRevoked);
    if (!primary) return null;
    const [uRows] = await pool.execute(
      `SELECT id, first_name, last_name, email, phone_number, personal_phone, work_phone, date_of_birth
         FROM users WHERE id = ? LIMIT 1`,
      [Number(primary.guardian_user_id || 0)]
    );
    const u = uRows?.[0] || null;
    const firstName = String(u?.first_name || primary?.first_name || '').trim() || null;
    const lastName = String(u?.last_name || primary?.last_name || '').trim() || null;
    const phone = String(
      u?.phone_number || u?.personal_phone || u?.work_phone || ''
    ).trim() || null;
    const email = String(u?.email || primary?.email || '').trim().toLowerCase() || null;
    const relationship = String(primary?.relationship_type === 'self' ? 'Self' : primary?.relationship_title || 'Guardian').trim() || null;
    const dob = u?.date_of_birth
      ? String(u.date_of_birth).slice(0, 10)
      : null;
    const fullName = [firstName, lastName].filter(Boolean).join(' ').trim() || null;
    const anyField = [firstName, lastName, email, phone, relationship, dob].some(
      (v) => String(v || '').trim()
    );
    if (!anyField) return null;
    return {
      firstName,
      lastName,
      fullName,
      email,
      phone,
      relationship,
      dateOfBirth: dob,
      primaryLanguage: null,
      source: 'linked_guardian_fallback',
      updated_at: null
    };
  } catch {
    return null;
  }
}

/**
 * Merge a fallback guardian profile (built from the linked client_guardians
 * user) into an intake-encrypted guardian profile, filling in ONLY the fields
 * the intake row left blank. Without this, an intake row with `email` set but
 * no `firstName`/`phone` would mask the linked guardian's name and number,
 * leaving the Overview panel stuck on "-" for those rows.
 *
 * Returns the merged object, or the fallback if `intake` is null, or null if
 * neither has anything useful.
 */
function mergeGuardianIntakeWithFallback(intake, fallback) {
  if (!intake && !fallback) return null;
  if (!intake) return fallback;
  if (!fallback) return intake;
  const pick = (a, b) => {
    const av = String(a ?? '').trim();
    if (av) return a;
    const bv = String(b ?? '').trim();
    return bv ? b : (a ?? b ?? null);
  };
  const merged = {
    ...intake,
    firstName: pick(intake.firstName, fallback.firstName),
    lastName: pick(intake.lastName, fallback.lastName),
    fullName: pick(intake.fullName, fallback.fullName),
    email: pick(intake.email, fallback.email),
    phone: pick(intake.phone, fallback.phone),
    relationship: pick(intake.relationship, fallback.relationship),
    dateOfBirth: pick(intake.dateOfBirth, fallback.dateOfBirth),
    primaryLanguage: pick(intake.primaryLanguage, fallback.primaryLanguage)
  };
  // If the merged result is recomputable as a fullName, refresh it from the
  // possibly-just-filled first/last so the panel header reads cleanly.
  const computedFullName = [merged.firstName, merged.lastName]
    .filter((v) => String(v || '').trim())
    .join(' ')
    .trim();
  if (computedFullName) merged.fullName = computedFullName;
  return merged;
}

/**
 * Returns true when an intake-shaped guardian profile object lacks every
 * identifying field we expect to render on the Overview panel. An intake row
 * that exists but is essentially empty (e.g. only `primaryLanguage` set) was
 * still being treated as "good enough" by the previous null-check, which kept
 * the panel showing "-" for everything.
 */
function guardianIntakeProfileMissingIdentity(profile) {
  if (!profile || typeof profile !== 'object') return true;
  const hasAny = ['firstName', 'lastName', 'fullName', 'email', 'phone', 'relationship', 'dateOfBirth']
    .some((k) => String(profile[k] ?? '').trim());
  return !hasAny;
}

/**
 * Strip identifying name fields from a client (or array of clients) when the
 * caller is a school_staff user. School portals must always render initials
 * or code, never legal names. Always returns a NEW object/array — never
 * mutates the input.
 */
function redactClientNamesForRole(input, role) {
  const isSchoolStaff = String(role || '').toLowerCase() === 'school_staff';
  if (!isSchoolStaff) return input;
  if (input == null) return input;
  if (Array.isArray(input)) {
    return input.map((row) => redactClientNamesForRole(row, role));
  }
  if (typeof input !== 'object') return input;
  const copy = { ...input };
  if ('full_name' in copy) copy.full_name = null;
  if ('first_name' in copy) copy.first_name = null;
  if ('last_name' in copy) copy.last_name = null;
  return copy;
}

const CLIENT_TYPE_ORDER = ['basic_nonclinical', 'school', 'learning', 'clinical'];

function normalizeClientType(value, fallback = 'basic_nonclinical') {
  const normalized = String(value || '').trim().toLowerCase();
  if (CLIENT_TYPE_ORDER.includes(normalized)) return normalized;
  return fallback;
}

function resolveEffectiveClientTypeForRules(client) {
  const explicit = normalizeClientType(client?.client_type, '');
  if (explicit) return explicit;
  const orgType = String(client?.organization_type || '').trim().toLowerCase();
  if (orgType === 'school') return 'school';
  if (orgType === 'learning') return 'learning';
  if (orgType === 'program' || orgType === 'clinical') return 'clinical';
  return 'basic_nonclinical';
}

function isValidSchoolInitials(value) {
  const cleaned = String(value || '').trim().toUpperCase();
  return /^[A-Z]{6}$/.test(cleaned);
}

function getClientTypeTransitionError({ fromType, toType, role }) {
  const fromIndex = CLIENT_TYPE_ORDER.indexOf(fromType);
  const toIndex = CLIENT_TYPE_ORDER.indexOf(toType);
  if (fromIndex < 0 || toIndex < 0) {
    return 'Invalid client type. Allowed values: school, learning, clinical.';
  }
  if (toIndex < fromIndex && !['admin','support','super_admin'].includes(String(role || '').toLowerCase())) {
    return 'Client type cannot be downgraded.';
  }
  return null;
}

async function providerHasAssignedClientAccess({ userId, clientId, client = null }) {
  return providerHasAssignedClientAccessSvc({ userId, clientId, client });
}

async function ensureAssignedProviderClientAccess({ userId, role, clientId, client = null }) {
  const roleNorm = String(role || '').toLowerCase();
  if (roleNorm !== 'provider' && roleNorm !== 'provider_plus') {
    return { ok: true };
  }

  const allowed = await providerHasAssignedClientAccess({ userId, clientId, client });
  if (!allowed) {
    return {
      ok: false,
      status: 403,
      message: 'Assigned provider access is required for this client'
    };
  }
  return { ok: true };
}

/** Roles that may edit the school compliance checklist (aligned with terminateClient + UI copy). */
async function resolveComplianceChecklistEditorAccess({ userId, userRole, client }) {
  const roleNorm = String(userRole || '').toLowerCase();
  const normalizedRole = roleNorm === 'clinician' ? 'provider' : roleNorm;

  if (normalizedRole === 'super_admin') {
    return { allowed: true, isAssignedClinician: false, isSupervisor: false };
  }

  const isAgencyStaffRole = ['admin', 'support', 'staff', 'clinical_practice_assistant'].includes(normalizedRole);
  if (isAgencyStaffRole) {
    return { allowed: true, isAssignedClinician: false, isSupervisor: false };
  }

  const clinicianRoles = ['provider', 'provider_plus', 'intern', 'intern_plus'];
  if (clinicianRoles.includes(normalizedRole)) {
    const isAssignedClinician = await providerHasAssignedClientAccess({
      userId,
      clientId: client?.id,
      client
    });
    if (isAssignedClinician) {
      return { allowed: true, isAssignedClinician: true, isSupervisor: false };
    }
  }

  if (normalizedRole === 'supervisor') {
    const clientId = parseInt(client?.id, 10);
    const orgId = parseInt(client?.organization_id, 10);
    const agencyId = parseInt(client?.agency_id, 10);
    let isSupervisor = false;
    if (clientId && orgId) {
      isSupervisor = await supervisorCanAccessClientInOrg({ supervisorUserId: userId, clientId, orgId });
    }
    if (!isSupervisor && clientId && agencyId) {
      isSupervisor = await supervisorCanAccessClientInOrg({ supervisorUserId: userId, clientId, orgId: agencyId });
    }
    if (isSupervisor) {
      return { allowed: true, isAssignedClinician: false, isSupervisor: true };
    }
  }

  return { allowed: false, isAssignedClinician: false, isSupervisor: false };
}

async function getAgencyEnabledClientTypes(agencyId) {
  const parsedAgencyId = parseInt(agencyId, 10);
  const out = new Set();
  if (!parsedAgencyId) {
    return out;
  }

  try {
    const orgs = await OrganizationAffiliation.listActiveOrganizationsForAgency(parsedAgencyId);
    for (const org of orgs || []) {
      const t = String(org?.organization_type || '').trim().toLowerCase();
      if (t === 'school') out.add('school');
      if (t === 'learning') {
        out.add('learning');
        out.add('clinical');
      }
      if (t === 'clinical' || t === 'program') out.add('clinical');
    }
  } catch {
    // ignore
  }

  // Portal variant gates non-clinical client type availability.
  // "employee" portal agencies and individual practitioner tenants (life_coach / consultant)
  // use basic_nonclinical clients.
  try {
    const agency = await Agency.findById(parsedAgencyId);
    const agencyOrgType = String(agency?.organization_type || agency?.organizationType || '')
      .trim()
      .toLowerCase();
    if (agencyOrgType === 'life_coach' || agencyOrgType === 'consultant') {
      out.add('basic_nonclinical');
    }
    let featureFlags = agency?.feature_flags ?? agency?.featureFlags ?? null;
    if (typeof featureFlags === 'string' && featureFlags.trim()) {
      try { featureFlags = JSON.parse(featureFlags); } catch { featureFlags = null; }
    }
    const portalVariant = String(featureFlags?.portalVariant || 'healthcare_provider').trim().toLowerCase();
    if (portalVariant === 'employee') out.add('basic_nonclinical');
    if (supportsAgencyOfficeClients(agency)) out.add('clinical');
  } catch {
    // ignore
  }

  return out;
}



/**
 * Get all clients (agency view)
 * GET /api/clients
 */
async function getSkillBuilderEligibilityForUser(userId) {
  try {
    const [rows] = await pool.execute(`SELECT skill_builder_eligible FROM users WHERE id = ? LIMIT 1`, [userId]);
    const v = rows?.[0]?.skill_builder_eligible;
    return v === true || v === 1 || v === '1';
  } catch (e) {
    if (e?.code === 'ER_BAD_FIELD_ERROR') return false;
    throw e;
  }
}

async function attachRosterAssignmentAudit(rows) {
  if (!rows.length) return rows;
  try {
    const ids=rows.filter(row=>!Number(row.assigned_service_id)).map(row=>Number(row.id));
    if (!ids.length) return rows;
    const [assignments]=await pool.execute(`SELECT h.client_id,h.changed_at AS assigned_at,
      CONCAT_WS(' ',u.first_name,u.last_name) AS assigned_by_name
      FROM client_status_history h JOIN clients c ON c.id=h.client_id
      LEFT JOIN users u ON u.id=h.changed_by_user_id
      WHERE h.client_id IN (${ids.map(()=>'?').join(',')}) AND h.field_changed='provider_id'
        AND h.id=(SELECT MAX(latest.id) FROM client_status_history latest WHERE latest.client_id=h.client_id AND latest.field_changed='provider_id')
        AND h.to_value=CAST(c.provider_id AS CHAR)`,ids);
    const byId=new Map(assignments.map(row=>[Number(row.client_id),row]));
    return rows.map(row=>({...row,...(byId.get(Number(row.id))||{})}));
  } catch(error) {if(error.code!=='ER_NO_SUCH_TABLE')throw error;return rows;}
}

export const getClients = async (req, res, next) => {
  try {
    const { status, organization_id, search, client_status_id, paperwork_status_id, insurance_type_id, skills, agency_id, client_type } = req.query;
    const { ownCaseload, providerId: provider_id } = clientDirectoryProviderScope(req.user, req.query);
    const clientStatusKeyRaw = String(req.query.client_status_key || req.query.clientStatusKey || '').trim().toLowerCase();
    // agency_ids: comma-separated list of agency IDs for platform-mode filtered queries (super_admin only).
    const agencyIdsParam = req.query.agency_ids
      ? String(req.query.agency_ids).split(',').map((s) => parseInt(s.trim(), 10)).filter((n) => Number.isFinite(n) && n > 0)
      : null;
    const pageParam = Number.parseInt(String(req.query.page || ''), 10);
    const perPageParam = Number.parseInt(String(req.query.per_page || req.query.page_size || ''), 10);
    const paginateRequested =
      String(req.query.paginate || '').toLowerCase() === 'true' ||
      String(req.query.paginate || '') === '1' ||
      Number.isFinite(pageParam) ||
      Number.isFinite(perPageParam);
    const skillBuildersOnly =
      String(req.query.skillBuildersOnly || req.query.skill_builders_only || '').toLowerCase() === 'true' ||
      String(req.query.skillBuildersOnly || req.query.skill_builders_only || '') === '1';
    const includeArchived =
      String(req.query.includeArchived || '').toLowerCase() === 'true' || String(req.query.includeArchived || '') === '1';
    const includeInactive = !req.clientDirectoryMode && isBackofficeRole(req.user.role)
      && ['1', 'true'].includes(String(req.query.includeInactive || '').toLowerCase());
    const hideInactive = !req.clientDirectoryMode && String(req.query.includeInactive || '').toLowerCase() === 'false';
    const includeComplianceArchived =
      String(req.query.includeComplianceArchived || req.query.include_compliance_archived || '').toLowerCase() === 'true'
      || String(req.query.includeComplianceArchived || req.query.include_compliance_archived || '') === '1';
    const devFillFilterRaw = String(req.query.dev_fill || req.query.devFill || req.query.created_via_dev_fill || '').trim().toLowerCase();
    const createdViaDevFill =
      devFillFilterRaw === 'true' || devFillFilterRaw === '1' || devFillFilterRaw === 'only'
        ? true
        : devFillFilterRaw === 'false' || devFillFilterRaw === '0' || devFillFilterRaw === 'exclude'
          ? false
          : undefined;
    const userId = req.user.id;
    const userRole = req.user.role;

    // Get user's agencies for filtering
    let agencyIds = [];
    if (ownCaseload) {
      const memberships = await User.getAgencies(userId);
      agencyIds = [...new Set(memberships
        .filter(agency => !['school', 'program'].includes(String(agency.organization_type || 'agency').toLowerCase())
          && ![false, 0, '0'].includes(agency.is_active) && Number(agency.is_archived) !== 1)
        .map(agency => Number(agency.id)).filter(id => id > 0))];
    } else if (userRole === 'super_admin') {
      // Super admin can see all clients
      // Get all agencies
      // Scope selection needs IDs, not the full agency/theme/icon directory.
      const [allAgencies] = await pool.execute('SELECT id FROM agencies WHERE COALESCE(is_archived,0)=0');
      agencyIds = allAgencies.map(a => a.id);
    } else {
      // Regular users: filter by their assigned agencies
      const userAgencies = await User.getAgencies(userId);
      agencyIds = userAgencies.map(a => a.id);
    }

    if (agencyIds.length === 0) {
      return res.json([]);
    }

    // Optional: scope to a single agency for performance (used by Admin Client Management).
    const requestedAgencyId = agency_id ? parseInt(agency_id, 10) : null;
    if (ownCaseload) {
      if (requestedAgencyId) agencyIds = agencyIds.filter(id => id === requestedAgencyId);
      if (!agencyIds.length) return res.json([]);
    } else if (requestedAgencyId) {
      if (userRole === 'super_admin') {
        agencyIds = [requestedAgencyId];
      } else if (agencyIds.includes(requestedAgencyId)) {
        agencyIds = [requestedAgencyId];
      }
    } else if (agencyIdsParam && agencyIdsParam.length > 0 && userRole === 'super_admin') {
      // Platform mode with hidden-tenant filter: restrict to the visible agency subset.
      agencyIds = agencyIdsParam;
    }

    // Build query options
    const options = {
      includeSensitive: true, // Agency view includes all fields
      clientDirectoryMode:req.clientDirectoryMode,
      includeInactive,
      hideInactive,
      previousProviderId:req.clientDirectoryMode==='inactive'?Number(req.query.previous_provider_id)||null:null,
      directoryAssignments: !ownCaseload,
      includeLearningAssignments: Boolean(provider_id) && req.query.learningRoster === '1' && req.query.includeServiceContext === '1',
      directoryProviderAgencyId: agencyIds.length === 1 ? agencyIds[0] : null,
      status,
      organization_id: organization_id ? parseInt(organization_id) : undefined,
      provider_id: provider_id ? (['provider','provider_plus'].includes(String(userRole).toLowerCase()) ? userId : parseInt(provider_id)) : undefined,
      search,
      client_status_id: client_status_id ? parseInt(client_status_id, 10) : undefined,
      paperwork_status_id: paperwork_status_id ? parseInt(paperwork_status_id, 10) : undefined,
      insurance_type_id: insurance_type_id ? parseInt(insurance_type_id, 10) : undefined,
      skills: skills === undefined ? undefined : (String(skills).toLowerCase() === 'true' || String(skills) === '1'),
      client_type: client_type || undefined,
      created_via_dev_fill: createdViaDevFill,
      exclude_compliance_archived: !includeComplianceArchived
    };

    // Page IDs in SQL before hydrating charts or computing per-client needs.
    // Specialized provider/renewal/referral views retain their reconciliation path.
    if (paginateRequested && isBackofficeRole(userRole) && !skillBuildersOnly && !provider_id
      && !req.query.referral_entry_id && !req.query.renewalFlag && !req.query.renewal_flag
      && !['true','1'].includes(String(req.query.includeGuardians || req.query.include_guardians || '').toLowerCase())
      && String(req.query.includeServiceContext || '')!=='1'
      && supportsDirectorySort(String(req.query.sort || req.query.sort_by || ''))) {
      const result=await Client.findAll({...options,agency_ids:agencyIds,includeArchived,clientStatusKey:clientStatusKeyRaw,demo:String(req.query.demo || '').toLowerCase(),directoryPage:{page:pageParam,perPage:perPageParam,sort:String(req.query.sort || req.query.sort_by || ''),order:String(req.query.order || req.query.sort_order || 'desc'),summaryTone:String(req.query.summary_tone || '')}});
      if(req.clientDirectoryMode==='inactive'){const {attachPreviousClientProviders}=await import('../services/clientPreviousProviders.service.js');result.items=await attachPreviousClientProviders(result.items);}
      try {result.items=attachRenewalFlagsToClients(result.items,await computeRenewalFlagsForClients(result.items));}
      catch(e){console.warn('[getClients] page renewal flags failed',e?.code || 'unknown');}
      result.items=await attachRosterAssignmentAudit(redactClientNamesForRole(result.items,userRole));
      return res.json(result);
    }

    // Get clients for all user's agencies
    let allClients = ownCaseload
      ? await Client.findAll({ ...options, agency_ids: agencyIds, providerAgencyIds: agencyIds })
      : [];
    for (const agencyId of ownCaseload ? [] : agencyIds) {
      const agencyOptions = { ...options };
      if (!agencyOptions.client_status_id && clientStatusKeyRaw) {
        try {
          const resolvedId = await getClientStatusIdByKey({ agencyId, statusKey: clientStatusKeyRaw });
          if (resolvedId) agencyOptions.client_status_id = Number(resolvedId);
          else {
            // No matching status for this agency — skip rather than returning unfiltered
            continue;
          }
        } catch {
          continue;
        }
      }
      const clients = await Client.findByAgencyId(agencyId, agencyOptions);
      allClients = allClients.concat(clients);
    }

    // Remove duplicates (in case a client appears in multiple agencies - shouldn't happen but safety)
    let uniqueClients = Array.from(
      new Map(allClients.map(c => [c.id, c])).values()
    );

    // Attach tenant display name for multi-tenant pickers (Documentation Hub, etc.)
    try {
      if (agencyIds.length) {
        const ph = agencyIds.map(() => '?').join(',');
        const [aRows] = await pool.execute(
          `SELECT id, name FROM agencies WHERE id IN (${ph})`,
          agencyIds
        );
        const agencyNameById = new Map(
          (aRows || []).map((a) => [Number(a.id), a.name || null])
        );
        uniqueClients = uniqueClients.map((c) => ({
          ...c,
          agency_name: c.agency_name || agencyNameById.get(Number(c.agency_id)) || null
        }));
      }
    } catch (e) {
      console.warn('[getClients] agency_name enrichment failed', e?.message || e);
    }

    // The model includes primary and active service assignments. Merge legacy school assignments too.
    let providerScopedClients = uniqueClients;
    const filterProviderId = provider_id ? parseInt(provider_id, 10) : null;
    const roleNorm = String(userRole || '').toLowerCase();

    const mergeCpaAssignedClients = async (scopedProviderUserId) => {
      const byId = new Map((uniqueClients || []).map((c) => [parseInt(c.id, 10), c]));
      const visibleClientIds = new Set(
        (uniqueClients || [])
          .map((c) => parseInt(c.id, 10))
      );

      try {
        const placeholders = agencyIds.map(() => '?').join(',');
        const [assignmentRows] = await pool.execute(
          `SELECT DISTINCT cpa.client_id
           FROM client_provider_assignments cpa
           JOIN clients c ON c.id = cpa.client_id
           WHERE cpa.provider_user_id = ?
             AND cpa.is_active = TRUE
             AND c.agency_id IN (${placeholders})`,
          [scopedProviderUserId, ...agencyIds]
        );
        for (const row of assignmentRows || []) {
          const id = parseInt(row?.client_id, 10);
          if (id) visibleClientIds.add(id);
        }
      } catch {
        // Older DBs may not have client_provider_assignments; legacy provider_id filter still applies.
      }

      const missingIds = [...visibleClientIds].filter((id) => id && !byId.has(id));
      if (missingIds.length) {
        const agencyNameById = new Map(
          (uniqueClients || [])
            .filter((c) => c?.agency_id != null)
            .map((c) => [Number(c.agency_id), c.agency_name || null])
        );
        try {
          if (agencyIds.length && !agencyNameById.size) {
            const ph = agencyIds.map(() => '?').join(',');
            const [aRows] = await pool.execute(
              `SELECT id, name FROM agencies WHERE id IN (${ph})`,
              agencyIds
            );
            for (const a of aRows || []) {
              agencyNameById.set(Number(a.id), a.name || null);
            }
          }
        } catch {
          // ignore enrichment failure
        }

        const fetched = await Promise.all(
          missingIds.map((id) => Client.findById(id, { includeSensitive: true }).catch(() => null))
        );
        const agencyIdSet = new Set(agencyIds.map((id) => Number(id)));
        for (const client of fetched) {
          if (!client?.id) continue;
          if (!agencyIdSet.has(Number(client.agency_id))) continue;
          byId.set(parseInt(client.id, 10), {
            ...client,
            agency_name: client.agency_name || agencyNameById.get(Number(client.agency_id)) || null
          });
        }
      }

      return [...visibleClientIds]
        .map((id) => byId.get(id))
        .filter(Boolean);
    };

    if (filterProviderId && ['provider','provider_plus'].includes(roleNorm)) {
      providerScopedClients = await mergeCpaAssignedClients(userId);
    } else if (
      filterProviderId &&
      ['admin', 'super_admin', 'support', 'staff'].includes(roleNorm)
    ) {
      providerScopedClients = await mergeCpaAssignedClients(filterProviderId);
    }

    if (
      skillBuildersOnly &&
      String(userRole || '').toLowerCase() === 'provider' &&
      (await getSkillBuilderEligibilityForUser(userId))
    ) {
      const sbIds = new Set();
      try {
        for (const agencyId of agencyIds) {
          const [rows] = await pool.execute(
            `SELECT DISTINCT sgc.client_id
             FROM skills_group_clients sgc
             INNER JOIN skills_group_providers sgp ON sgp.skills_group_id = sgc.skills_group_id AND sgp.provider_user_id = ?
             INNER JOIN skills_groups sg ON sg.id = sgc.skills_group_id AND sg.agency_id = ?`,
            [userId, agencyId]
          );
          for (const row of rows || []) {
            const id = parseInt(row?.client_id, 10);
            if (id) sbIds.add(id);
          }
        }
      } catch (e) {
        if (e?.code !== 'ER_NO_SUCH_TABLE') throw e;
      }
      providerScopedClients = (providerScopedClients || []).filter((c) => sbIds.has(parseInt(c?.id, 10)));
    }

    // Default behavior: archived clients should not appear in the main client list.
    // They are managed via Settings -> Archive, or by explicitly requesting status=ARCHIVED/includeArchived=true.
    const statusNorm = String(status || '').toUpperCase();
    const filtered =
      includeArchived || statusNorm === 'ARCHIVED'
        ? providerScopedClients
        : providerScopedClients.filter(c => {
          const inactive = isRealInactiveClient(c);
          return (includeInactive && inactive && !c.compliance_archived_at)
            || (String(c?.status || '').toUpperCase() !== 'ARCHIVED' && (!hideInactive || !inactive));
        });
    // PII gating: strip full/first/last names for school_staff regardless of agency scope.
    let out = redactClientNamesForRole(filtered, userRole);

    // Optional: attach linked guardian summaries for directory UIs (User Manager Clients persona).
    const includeGuardians =
      String(req.query.includeGuardians || req.query.include_guardians || '').toLowerCase() === 'true' ||
      String(req.query.includeGuardians || req.query.include_guardians || '') === '1';
    if (includeGuardians && Array.isArray(out) && out.length) {
      try {
        const ids = out.map((c) => Number(c?.id)).filter((n) => Number.isFinite(n) && n > 0);
        if (ids.length) {
          const placeholders = ids.map(() => '?').join(',');
          const [gRows] = await pool.execute(
            `SELECT
               cg.client_id,
               cg.guardian_user_id,
               u.first_name,
               u.last_name,
               u.email
             FROM client_guardians cg
             JOIN users u ON u.id = cg.guardian_user_id
             WHERE cg.client_id IN (${placeholders})
               AND (cg.access_enabled = 1 OR cg.access_enabled IS NULL)
             ORDER BY u.last_name ASC, u.first_name ASC`,
            ids
          );
          const byClient = new Map();
          for (const row of gRows || []) {
            const cid = Number(row.client_id);
            if (!byClient.has(cid)) byClient.set(cid, []);
            const name = `${row.first_name || ''} ${row.last_name || ''}`.trim() || row.email || `User ${row.guardian_user_id}`;
            byClient.get(cid).push({
              id: Number(row.guardian_user_id),
              name,
              email: row.email || null
            });
          }
          out = out.map((c) => ({
            ...c,
            linked_guardians: byClient.get(Number(c.id)) || [],
            linked_guardians_count: (byClient.get(Number(c.id)) || []).length
          }));
        }
      } catch (e) {
        if (e?.code !== 'ER_NO_SUCH_TABLE') console.warn('[getClients] includeGuardians failed', e?.message || e);
      }
    }

    if (req.query.referral_entry_id) {
      const [referrals] = await pool.execute(`SELECT client_id FROM client_referral_links
        WHERE entry_id = ? AND direction = ?`, [Number(req.query.referral_entry_id) || 0,
        req.query.referral_direction === 'outgoing' ? 'outgoing' : 'incoming']);
      const linkedIds = new Set(referrals.map(row => Number(row.client_id)));
      out = out.filter(client => linkedIds.has(Number(client.id)));
    }

    const shouldPaginate = paginateRequested;

    const SORT_FIELD_MAP = {
      initials: (c) => String(c.initials || c.full_name || '').toLowerCase(),
      full_name: (c) => String(c.full_name || c.initials || '').toLowerCase(),
      agency_name: (c) => String(c.agency_name || '').toLowerCase(),
      organization_name: (c) => String(c.organization_name || '').toLowerCase(),
      client_status_label: (c) => String(c.client_status_label || c.client_status_key || '').toLowerCase(),
      provider_name: (c) => String(c.provider_name || '').toLowerCase(),
      insurance_type_label: (c) => String(c.insurance_type_label || '').toLowerCase(),
      submission_date: (c) => {
        const d = c.submission_date ? new Date(c.submission_date) : null;
        return d && !Number.isNaN(d.getTime()) ? d.getTime() : 0;
      },
      last_activity_at: (c) => {
        const d = c.last_activity_at ? new Date(c.last_activity_at) : null;
        return d && !Number.isNaN(d.getTime()) ? d.getTime() : 0;
      },
      terminated_at: (c) => Date.parse(c.terminated_at) || 0,
      previous_provider: (c) => String(c.termination_last_provider_name || c.provider_name || '').toLowerCase(),
      district_name: (c) => String(c.district_name || '').toLowerCase()
    };
    const sortRaw = String(req.query.sort || req.query.sort_by || '').trim();
    const orderRaw = String(req.query.order || req.query.sort_order || 'desc').trim().toLowerCase();
    const sortFn = SORT_FIELD_MAP[sortRaw] || null;
    const sortAsc = orderRaw === 'asc';
    if (sortFn) {
      out.sort((a, b) => {
        const av = sortFn(a);
        const bv = sortFn(b);
        if (av === bv) return Number(b.id || 0) - Number(a.id || 0);
        if (av > bv) return sortAsc ? 1 : -1;
        return sortAsc ? -1 : 1;
      });
    }

    const renewalRole = String(userRole || '').toLowerCase();
    const canSeeRenewalFlags = ['super_admin', 'admin', 'support', 'staff'].includes(renewalRole);
    const renewalFlagFilter = String(req.query.renewalFlag || req.query.renewal_flag || '').trim();
    if (canSeeRenewalFlags && !ownCaseload && Array.isArray(out) && out.length) {
      try {
        const flagsById = await computeRenewalFlagsForClients(out);
        out = attachRenewalFlagsToClients(out, flagsById);
        if (renewalFlagFilter) {
          out = filterClientsByRenewalFlag(out, renewalFlagFilter);
        }
      } catch (e) {
        console.warn('[getClients] renewalFlags failed', e?.message || e);
      }
    }

    out=filterClientDemos(out,String(req.query.demo || '').toLowerCase());
    if (isBackofficeRole(req.user.role) && !ownCaseload) out=await attachRosterAssignmentAudit(out);
    if(req.clientDirectoryMode==='inactive'){const {attachPreviousClientProviders}=await import('../services/clientPreviousProviders.service.js');out=await attachPreviousClientProviders(out);}

    if (String(req.query.includeServiceContext || '') === '1') {
      out = await attachRosterServiceContexts(out, { agencyIds, providerId: options.provider_id || null });
      if (options.provider_id) out = await attachCaseloadIdentities(out);
      if (options.includeLearningAssignments) out = out.map(client => {
        if (client.roster_clinical_assignment === undefined || Number(client.roster_clinical_assignment) === 1) return client;
        const { id, initials, full_name, identifier_code, agency_id, agency_name, caseload_identity, status, service_contexts } = client;
        return { id, initials, full_name, identifier_code, agency_id, agency_name, caseload_identity, status,
          service_contexts: service_contexts.filter(service => service.service_kind === 'tutoring'), learning_roster_only: true };
      });
    }

    const summaryTone = String(req.query.summary_tone || '');
    const summaryRows = out;
    if (['completed','pending','attention'].includes(summaryTone)) out = out.filter(row => clientSummaryTone(row) === summaryTone);
    if (!shouldPaginate) {
      return res.json(out);
    }

    const perPage = Number.isFinite(perPageParam) ? Math.min(Math.max(perPageParam, 1), 200) : 50;
    const page = Number.isFinite(pageParam) ? Math.max(pageParam, 1) : 1;
    const total = Array.isArray(out) ? out.length : 0;
    const start = (page - 1) * perPage;
    const end = start + perPage;
    const items = (out || []).slice(start, end);

    let completed = 0;
    let pending = 0;
    let attention = 0;
    for (const c of summaryRows || []) {
      const tone = clientSummaryTone(c);
      if (tone === 'completed') completed += 1;
      else if (tone === 'pending') pending += 1;
      else if (tone === 'attention') attention += 1;
    }

    return res.json({
      items,
      total,
      page,
      per_page: perPage,
      summary: {
        total: summaryRows.length,
        completed,
        pending,
        attention,
        packetReview: summaryRows.filter(c => c.renewalFlags?.paperPacketRoiSetup || c.renewalFlags?.paperPacketVisionReview).length
      }
    });
  } catch (error) {
    console.error('Get clients error:', error);
    next(error);
  }
};

/**
 * Get clients assigned to a user (supervisor viewing supervisee's caseload).
 * GET /api/clients/for-user/:userId?agencyId=
 * Requires supervisor access to the user in the given agency.
 */
export const getClientsForUser = async (req, res, next) => {
  try {
    const userId = parseInt(req.params.userId, 10);
    const agencyId = req.query.agencyId ? parseInt(req.query.agencyId, 10) : null;
    if (!userId || !Number.isFinite(userId)) {
      return res.status(400).json({ error: { message: 'userId is required' } });
    }
    if (!agencyId || !Number.isFinite(agencyId)) {
      return res.status(400).json({ error: { message: 'agencyId is required' } });
    }
    const requesterId = req.user?.id;
    if (!requesterId) return res.status(401).json({ error: { message: 'Not authenticated' } });

    if (requesterId === userId) {
      // Own clients: use normal getClients with provider_id (handled by getClients with user's agencies)
      req.query.provider_id = userId;
      req.query.agency_id = agencyId;
      return await getClients(req, res, next);
    }

    const hasAccess = await User.supervisorHasAccess(requesterId, userId, agencyId);
    if (!hasAccess) {
      return res.status(403).json({ error: { message: 'You can only view clients for your assigned supervisees.' } });
    }

    const clients = await Client.findByAgencyId(agencyId, { provider_id: userId });
    const includeArchived = String(req.query.includeArchived || '').toLowerCase() === 'true';
    const out = includeArchived
      ? clients
      : (clients || []).filter((c) => String(c?.status || '').toUpperCase() !== 'ARCHIVED');
    const [assignments] = await pool.execute(`SELECT ca.client_id, MIN(ca.created_at) AS assigned_at
      FROM client_provider_assignments ca JOIN clients c ON c.id = ca.client_id
      WHERE c.agency_id = ? AND ca.provider_user_id = ? AND ca.is_active = 1
      GROUP BY ca.client_id`, [agencyId, userId]);
    const assignedDates = new Map(assignments.map(row => [Number(row.client_id), row.assigned_at]));
    res.json(out.map(client => ({ ...client,
      assigned_at: client.provider_assigned_at || assignedDates.get(Number(client.id)) || null
    })));
  } catch (error) {
    console.error('Get clients for user error:', error);
    next(error);
  }
};

/**
 * Get archived clients (agency view)
 * GET /api/clients/archived
 */
export const getArchivedClients = async (req, res, next) => {
  try {
    // Force archived-only view; reuse the same access rules as getClients.
    req.query.status = 'ARCHIVED';
    req.query.includeArchived = 'true';
    req.clientDirectoryMode='archive';
    return await getClients(req, res, next);
  } catch (e) {
    next(e);
  }
};

export const getInactiveClients=async(req,res,next)=>{
  if(!isBackofficeRole(req.user.role))return res.status(403).json({error:{message:'Backoffice access required.'}});
  req.clientDirectoryMode='inactive';req.query.includeArchived='true';delete req.query.status;
  return getClients(req,res,next);
};

export const getInactiveClientProviderOptions=async(req,res,next)=>{
 try{
  if(!isBackofficeRole(req.user.role))return res.status(403).json({error:{message:'Backoffice access required.'}});
  let allowed;
  if(req.user.role==='super_admin'){const [rows]=await pool.execute('SELECT id FROM agencies WHERE COALESCE(is_archived,0)=0');allowed=rows.map(r=>Number(r.id));}
  else allowed=(await User.getAgencies(req.user.id)).filter(a=>![false,0,'0'].includes(a.is_active)).map(a=>Number(a.id));
  const requested=String(req.query.agency_id||req.query.agency_ids||'').split(',').map(Number).filter(Boolean);
  const ids=String(req.query.agency_id||req.query.agency_ids||'').trim()?allowed.filter(id=>requested.includes(id)):allowed;
  if(!ids.length)return res.json([]);
  const {previousProviderOptionsForAgencies}=await import('../services/clientPreviousProviders.service.js');
  res.json(await previousProviderOptionsForAgencies(ids));
 }catch(error){next(error);}
};

const canReviewNameDuplicates = (role) => {
  const r = String(role || '').toLowerCase();
  return ['admin', 'super_admin', 'support', 'staff'].includes(r);
};

/**
 * Internal first+last name duplicate review.
 * GET /api/clients/name-duplicates?agencyId=&organizationId=&includeArchived=
 */
export const getClientNameDuplicates = async (req, res, next) => {
  try {
    if (!canReviewNameDuplicates(req.user?.role)) {
      return res.status(403).json({
        error: { message: 'Name duplicate review is available to internal staff only.' }
      });
    }

    const requestedAgency = req.query.agencyId ?? req.query.agency_id;
    const requestedAgencyId = requestedAgency == null || requestedAgency === '' ? null : Number(requestedAgency);
    const organizationId = parseInt(String(req.query.organizationId || req.query.organization_id || ''), 10);
    const includeArchived =
      req.query.includeArchived == null || String(req.query.includeArchived).toLowerCase() === 'true'
      || String(req.query.includeArchived || '') === '1';

    const agencies = await clientDuplicateReviewAgencies(req.user);
    const allowedAgencyIds = agencies.map(agency => agency.id);
    if (requestedAgencyId !== null && (!Number.isSafeInteger(requestedAgencyId) || requestedAgencyId < 1)) {
      return res.status(400).json({ error: { message: 'Choose a valid agency.' } });
    }
    if (requestedAgencyId !== null && !allowedAgencyIds.includes(requestedAgencyId)) {
      return res.status(403).json({ error: { message: 'You do not have access to this agency.' } });
    }

    const result = await findNameDuplicateGroups({
      agencyId: requestedAgencyId,
      agencyIds: allowedAgencyIds,
      organizationId: Number.isFinite(organizationId) && organizationId > 0 ? organizationId : null,
      includeArchived
    });
    return res.json({ ...result, agencies });
  } catch (e) {
    next(e);
  }
};

/**
 * Get client by ID
 * GET /api/clients/:id
 */
const enrichClientGradeFromIntakeIfMissing = async (client) => {
  if (!client?.id || String(client.grade || '').trim()) return client;
  try {
    const synced = await syncClientGradeFromIntakeIfMissing(client.id);
    if (synced) client.grade = synced;
  } catch (e) {
    console.warn('[getClientById] grade intake sync failed', {
      clientId: client.id,
      message: e?.message || String(e || '')
    });
  }
  return client;
};

/** Flag + redact ciphertext so Documentation Hub can detect "on file" without shipping PHI envelope. */
async function attachDemographicsOnFileFlag(client) {
  if (!client) return client;
  try {
    const { clientHasDemographicsOnFile } = await import('../services/demographicsImport.service.js');
    const onFile = clientHasDemographicsOnFile(client);
    client.demographics_on_file = onFile;
    if (client.demographics_phi_enc) {
      client.demographics_phi_enc = { encrypted: true };
    }
    if (client.paper_packet_demo_candidate_enc) {
      client.paper_packet_demo_on_file = true;
      delete client.paper_packet_demo_candidate_enc;
    }
  } catch {
    client.demographics_on_file = !!(client.demographics_phi_enc || client.date_of_birth);
  }
  return client;
}

const RECORDED_SEX_KEYS = ['client_sex', 'child_sex', 'sex', 'client_gender', 'child_gender', 'gender'];

/** Read-only: show a sex answer recorded at intake when the client row has none. Never writes clients.gender. */
async function attachRecordedIntakeSex(client) {
  if (!client?.id || explicitRecordedSex(client.gender)) return client;
  try {
    const [rows] = await pool.execute(
      `SELECT DISTINCT s.id, s.intake_data, s.submitted_at,
              s.payload_encrypted, s.payload_iv_b64, s.payload_auth_tag_b64, s.payload_key_id
       FROM intake_submissions s
       LEFT JOIN intake_submission_clients isc ON isc.intake_submission_id = s.id
       WHERE (s.client_id = ? OR isc.client_id = ?)
       ORDER BY s.submitted_at DESC, s.id DESC
       LIMIT 1`,
      [client.id, client.id]
    );
    decryptIntakeSubmissionRows(rows);
    const sub = rows?.[0];
    if (!sub) return client;
    const submissionData = parseIntakeData(sub.intake_data);
    const [iscRows] = await pool.execute(
      'SELECT client_id FROM intake_submission_clients WHERE intake_submission_id = ? ORDER BY id ASC',
      [sub.id]
    );
    const ids = (iscRows || []).map((r) => Number(r.client_id));
    // In a multi-child packet only this child's own answers apply.
    if (ids.length > 1 && !ids.includes(Number(client.id))) return client;
    const clientResponses = pickClientResponseForId({ submissionData, clientIdsForSubmission: ids, targetClientId: client.id });
    const bag = ids.length > 1 ? { ...clientResponses } : { ...getSubmissionBag(submissionData), ...clientResponses };
    for (const key of RECORDED_SEX_KEYS) {
      const found = explicitRecordedSex(bag[key]);
      if (found) {
        client.recorded_sex = found;
        client.recorded_sex_source = 'intake';
        break;
      }
    }
  } catch (error) {
    console.warn('[getClientById] recorded intake sex unavailable', { clientId: client.id, message: error?.message || String(error || '') });
  }
  return client;
}

export const getClientById = async (req, res, next) => {
  try {
    const { id } = req.params;
    const userId = req.user.id;
    const userRole = req.user.role;

    const client = await Client.findById(id, { includeSensitive: true });
    if (!client) {
      return res.status(404).json({ error: { message: 'Client not found' } });
    }

    // Permission check: Verify user has access to this client
    // Super admin: Full access
    const roleNorm = String(userRole || '').toLowerCase();
    if (userRole === 'super_admin') {
      try {
        const guardianIntake = await ClientGuardianIntakeProfile.findByClientId(client.id);
        if (guardianIntake) client.guardian_intake_profile = guardianIntake;
      } catch (gipErr) {
        // Log instead of silently swallowing: an unreadable encrypted row
        // (e.g. missing GUARDIAN_INTAKE_ENCRYPTION_KEY_BASE64) caused the
        // "Guardian (latest intake)" Overview panel to stay empty with no
        // diagnostic. Fallback below still tries linked guardian data.
        console.warn('[getClientById] guardian_intake_profile load failed', {
          clientId: client.id,
          message: gipErr?.message || String(gipErr || '')
        });
      }
      // Always try to enrich from the linked guardian user — an intake row
      // can be present but "essentially empty" (only primaryLanguage set,
      // for example), which previously bypassed the fallback and left the
      // Overview panel stuck on "-" for every identifying field.
      if (guardianIntakeProfileMissingIdentity(client.guardian_intake_profile)) {
        const fallback = await buildGuardianProfileFallbackFromLinked(client.id);
        if (fallback) {
          client.guardian_intake_profile = mergeGuardianIntakeWithFallback(
            client.guardian_intake_profile,
            fallback
          );
        }
      }
      logClientAccess(req, client.id, 'view_client').catch(() => {});
      await enrichClientGradeFromIntakeIfMissing(client);
      const insuranceBackfilled = await backfillClientInsuranceFromIntake(client.id);
      if (insuranceBackfilled) {
        const refreshed = await Client.findById(client.id, { includeSensitive: true });
        if (refreshed) Object.assign(client, refreshed);
      }
      await attachDemographicsOnFileFlag(client);
      await attachRecordedIntakeSex(client);
      await attachParentContactCounts([client]);
      return res.json(client);
    }

    const access = await resolveClientRecordAccess({
      userId,
      role: userRole,
      clientId: client.id,
      client
    });
    if (!access.ok) {
      return res.status(access.status).json({ error: { message: access.message } });
    }

    // Get user's organizations (for restricted school-staff view below)
    const userAgencies = await User.getAgencies(userId);
    const hasAgencyAccess = !!access.hasAgencyAccess;
    const agencyIdNum = Number(client.agency_id) || 0;
    const orgIdNum = Number(client.organization_id) || 0;
    const membershipHasAgency =
      hasAgencyAccess ||
      (userAgencies || []).some((a) => Number(a.id) === agencyIdNum);

    // If user is accessing via a non-agency organization (school/program/learning), return restricted view
    const userOrganization = (userAgencies || []).find((org) => Number(org.id) === orgIdNum);
    const isNonAgencyOrgStaff =
      userOrganization &&
      String(userOrganization.organization_type || 'agency').toLowerCase() !== 'agency' &&
      !membershipHasAgency &&
      !access.isAssignedClinician;

    if (String(userRole || '').toLowerCase() === 'school_staff' || (isNonAgencyOrgStaff && !hasAgencyAccess)) {
      if (String(userRole || '').toLowerCase() === 'school_staff') {
        const canAccessClient = await ClientSchoolStaffRoiAccess.schoolStaffHasActiveRoiAccess({
          clientId: client.id,
          schoolOrganizationId: client.organization_id,
          schoolStaffUserId: userId,
          allowExpiredOverview: true,
          allowNoRoiInterface: true
        });
        if (!canAccessClient) {
          return res.status(403).json({
            error: { message: 'ROI access required to view this client' }
          });
        }
      }

      await attachParentContactCounts([client]);
      // Return restricted view (exclude sensitive fields)
      const restrictedClient = {
        id: client.id,
        initials: client.initials,
        status: client.status,
        provider_name: client.provider_name,
        submission_date: client.submission_date,
        document_status: client.document_status,
        organization_name: client.organization_name,
        organization_slug: client.organization_slug,
        skills: isSkillsClientFlag(client.skills),

        parent_contact_attempt_count: client.parent_contact_attempt_count,
        // Compliance checklist fields (non-clinical / operational)
        parents_contacted_at: client.parents_contacted_at || null,
        parents_contacted_successful:
          client.parents_contacted_successful === null || client.parents_contacted_successful === undefined
            ? null
            : !!client.parents_contacted_successful,
        intake_at: client.intake_at || null,
        first_service_at: client.first_service_at || null,
        checklist_updated_at: client.checklist_updated_at || null,
        checklist_updated_by_name: client.checklist_updated_by_name || null
      };
      logClientAccess(req, client.id, 'view_client_restricted').catch(() => {});
      return res.json(restrictedClient);
    }

    // Agency user: Return full client data
    // Best-effort: attach checklist audit name if present.
    try {
      if (client?.checklist_updated_by_user_id) {
        const u = await User.findById(client.checklist_updated_by_user_id);
        if (u?.first_name || u?.last_name) {
          client.checklist_updated_by_name = `${u.first_name || ''} ${u.last_name || ''}`.trim();
        }
      }
    } catch {
      // ignore
    }

    if (roleNorm !== 'school_staff') {
      try {
        const guardianIntake = await ClientGuardianIntakeProfile.findByClientId(client.id);
        if (guardianIntake) client.guardian_intake_profile = guardianIntake;
      } catch (gipErr) {
        console.warn('[getClientById] guardian_intake_profile load failed', {
          clientId: client.id,
          message: gipErr?.message || String(gipErr || '')
        });
      }
      // Always merge the linked-guardian fallback into whatever the intake
      // row gave us so partially-populated intakes (e.g. only email present)
      // still get name + phone + relationship from the linked user record.
      if (guardianIntakeProfileMissingIdentity(client.guardian_intake_profile)) {
        const fallback = await buildGuardianProfileFallbackFromLinked(client.id);
        if (fallback) {
          client.guardian_intake_profile = mergeGuardianIntakeWithFallback(
            client.guardian_intake_profile,
            fallback
          );
        }
      }
    }
    logClientAccess(req, client.id, 'view_client').catch(() => {});
    await enrichClientGradeFromIntakeIfMissing(client);
    const insuranceBackfilled = await backfillClientInsuranceFromIntake(client.id);
    if (insuranceBackfilled) {
      const refreshed = await Client.findById(client.id, { includeSensitive: true });
      if (refreshed) Object.assign(client, refreshed);
    }
    await attachDemographicsOnFileFlag(client);
    await attachRecordedIntakeSex(client);
    // PII gating: strip full/first/last names for school_staff even when they
    // happen to also have agency access (defense-in-depth).
    await attachParentContactCounts([client]);
    res.json(redactClientNamesForRole(client, userRole));
  } catch (error) {
    console.error('Get client by ID error:', error);
    next(error);
  }
};

/**
 * Create new client
 * POST /api/clients
 */
export const createClient = async (req, res, next) => {
  try {
    if (req.body?.faxIntake) {
      const fields = validateFaxFields(req.body.faxIntake.fields);
      req.body.full_name = fields.client_full_name;
    }
    if (!req.body.initials && req.body.full_name) req.body.initials=generatedClientInitials(req.body.full_name);
    const {
      organization_id,
      agency_id,
      provider_id,
      initials,
      identifier_code,
      client_status_id,
      school_year,
      grade,
      submission_date,
      document_status = 'NONE',
      source = 'ADMIN_CREATED',
      referral_date,
      insurance_type_id,
      paperwork_delivery_method_id,
      doc_date,
      full_name,
      contact_phone,
      guardian_portal_enabled,
      client_type,
      primary_client_language,
      primary_parent_language,
      skills
    } = req.body;
    const forceCreate = req.body?.forceCreate === true || req.body?.force_create === true;
    const sourceNorm = String(source || '').trim().toUpperCase();

    const userId = req.user.id;
    const userRole = req.user.role;

    // Permission check: agency-side only (admin/staff/support/provider with provider access), or super_admin
    const { hasProviderAccess } = await import('../utils/accessControl.js');
    const roleNorm = String(userRole || '').toLowerCase();
    const isAgencyStaffRole = roleNorm === 'admin' || roleNorm === 'staff' || roleNorm === 'support';
    if (!hasProviderAccess(req.user) && !isAgencyStaffRole && userRole !== 'super_admin') {
      return res.status(403).json({ 
        error: { message: 'You do not have permission to create clients' } 
      });
    }

    if (req.body?.faxIntake?.draftId) {
      const draft = await getFaxDraft(req.body.faxIntake.draftId, userId);
      if (draft.client_id) {
        const access = await resolveClientRecordAccess({ userId, role: userRole, clientId: draft.client_id });
        if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });
        return res.json(access.client);
      }
    }

    // Validate required fields
    if (!organization_id || !initials || !submission_date) {
      return res.status(400).json({ 
        error: { message: 'Missing required fields: organization_id, initials, submission_date' } 
      });
    }

    const parsedOrganizationIdRaw = parseInt(organization_id, 10);
    if (!parsedOrganizationIdRaw) {
      return res.status(400).json({ error: { message: 'organization_id must be a valid integer' } });
    }
    let parsedOrganizationId = parsedOrganizationIdRaw;

    // Resolve agency_id (must be a root tenant). Prefer explicit agency_id, but fall back to the org affiliation.
    let parsedAgencyId = agency_id ? parseInt(agency_id, 10) : null;
    if (!parsedAgencyId) {
      // Try org->agency affiliation
      parsedAgencyId = await OrganizationAffiliation.getActiveAgencyIdForOrganization(parsedOrganizationId);
      // Legacy fallback for school links (if org affiliations are not yet migrated)
      if (!parsedAgencyId) {
        parsedAgencyId = await AgencySchool.getActiveAgencyIdForSchool(parsedOrganizationId);
      }
    }
    // Solo practitioner: organization_id IS the tenant root
    if (!parsedAgencyId) {
      const orgPeek = await Agency.findById(parsedOrganizationId);
      const peekType = String(orgPeek?.organization_type || '').toLowerCase();
      if (peekType === 'life_coach' || peekType === 'consultant') {
        parsedAgencyId = parsedOrganizationId;
      }
    }
    if (!parsedAgencyId) {
      return res.status(400).json({
        error: { message: 'Unable to resolve agency_id for organization_id. Please select an organization that is affiliated with an agency.' }
      });
    }

    // Verify user has access to the agency
    if (userRole !== 'super_admin') {
      const userAgencies = await User.getAgencies(userId);
      const userAgencyIds = userAgencies.map(a => Number(a.id));
      if (!userAgencyIds.includes(Number(parsedAgencyId))) {
        return res.status(403).json({ 
          error: { message: 'You do not have access to this agency' } 
        });
      }
    }

    // Verify agency exists and is a root tenant type
    const agencyOrg = await Agency.findById(parsedAgencyId);
    if (!agencyOrg) {
      return res.status(404).json({
        error: { message: 'Agency not found' }
      });
    }
    const agencyOrgType = (agencyOrg.organization_type || 'agency').toLowerCase();
    const rootTenantTypes = ['agency', 'life_coach', 'consultant'];
    if (!rootTenantTypes.includes(agencyOrgType)) {
      return res.status(400).json({
        error: { message: 'agency_id must refer to a root tenant organization (agency, life_coach, or consultant)' }
      });
    }

    // Documentation Hub / admin create may still send tenant root as organization_id — resolve to clinical/program child.
    const peekOrgForResolve = await Agency.findById(parsedOrganizationId);
    const peekTypeForResolve = String(peekOrgForResolve?.organization_type || '').toLowerCase();
    const intakeOrgTypes = ['school', 'program', 'learning', 'clinical', 'life_coach', 'consultant'];
    const requestedOfficeRoot=isOfficeRootOrganization({agencyId:parsedAgencyId,organizationId:parsedOrganizationId,organizationType:peekTypeForResolve,clientType:client_type});
    if (req.body?.recordsImport !== true && !requestedOfficeRoot && (!peekOrgForResolve || peekTypeForResolve === 'agency' || !intakeOrgTypes.includes(peekTypeForResolve))) {
      const { resolveOrganizationIdForPublicBooking } = await import('../services/publicIntakeClient.service.js');
      const sourceNorm = String(source || '').trim().toUpperCase();
      const serviceType =
        String(req.body?.serviceType || req.body?.service_type || '').trim().toLowerCase()
        || (sourceNorm === 'NOTE_AID_MINIMAL' || sourceNorm === 'EHR_PATIENT_LIST' ? 'counseling' : '');
      const resolvedOrgId = await resolveOrganizationIdForPublicBooking({
        agencyId: parsedAgencyId,
        organizationIdHint: parsedOrganizationId,
        serviceType: serviceType || null
      });
      if (resolvedOrgId) {
        parsedOrganizationId = resolvedOrgId;
      }
    }

    // Verify organization exists (child affiliation OR practitioner root self)
    const organization = await Agency.findById(parsedOrganizationId);
    if (!organization) {
      return res.status(404).json({ 
        error: { message: 'Organization not found' } 
      });
    }

    const orgType = organization.organization_type || 'agency';
    const normalizedOrgType = String(orgType).toLowerCase();
    if (req.body?.recordsImport === true && (String(client_type).toLowerCase() === 'school' || normalizedOrgType === 'school')
        && (normalizedOrgType !== 'school' || String(client_type).toLowerCase() !== 'school'
          || req.body.schoolSelectionConfirmed !== true || Number(organization.is_active) !== 1 || Number(organization.is_archived) === 1)) {
      return res.status(400).json({ error: { message: 'Choose and confirm the school for this client.' } });
    }
    const allowedOrgTypes = ['school', 'program', 'learning', 'clinical', 'life_coach', 'consultant'];
    const officeRoot=isOfficeRootOrganization({agencyId:parsedAgencyId,organizationId:parsedOrganizationId,organizationType:normalizedOrgType,clientType:client_type});
    if (!officeRoot && !allowedOrgTypes.includes(normalizedOrgType)) {
      return res.status(400).json({ 
        error: { message: `Clients must be associated with an organization of type: ${allowedOrgTypes.join(', ')}` } 
      });
    }

    let resolvedClientType = normalizeClientType(
      client_type,
      (normalizedOrgType === 'school')
        ? 'school'
        : (normalizedOrgType === 'learning')
        ? 'learning'
        : (normalizedOrgType === 'clinical' || normalizedOrgType === 'program')
          ? 'clinical'
          : 'basic_nonclinical'
    );
    const enabledTypes = await getAgencyEnabledClientTypes(parsedAgencyId);
    if (officeRoot && resolvedClientType === 'learning' && (await clientServiceKindsForAgency(parsedAgencyId)).includes('tutoring')) enabledTypes.add('learning');
    // Creating on a specific program org always permits that chart class.
    if (normalizedOrgType === 'clinical' || normalizedOrgType === 'program') {
      enabledTypes.add('clinical');
    }
    if (normalizedOrgType === 'school') {
      enabledTypes.add('school');
    }
    if (normalizedOrgType === 'learning') {
      enabledTypes.add('learning');
      enabledTypes.add('clinical');
    }
    if (normalizedOrgType === 'life_coach' || normalizedOrgType === 'consultant') {
      enabledTypes.add('basic_nonclinical');
    }
    if (!enabledTypes.has(resolvedClientType)) {
      return res.status(400).json({
        error: {
          message: `client_type "${resolvedClientType}" is not enabled for this agency. Enabled types: ${Array.from(enabledTypes).join(', ')}`
        }
      });
    }

    if (!CLIENT_TYPE_ORDER.includes(resolvedClientType)) {
      return res.status(400).json({ error: { message: 'Invalid client_type. Allowed: basic_nonclinical, school, learning, clinical.' } });
    }

    // Verify organization is linked to the agency (enforces nested/associated rule).
    // Practitioner roots may use themselves as organization_id (no affiliation row required).
    const isPractitionerSelfOrg =
      (normalizedOrgType === 'life_coach' || normalizedOrgType === 'consultant') &&
      parsedOrganizationId === parsedAgencyId;
    let isLinked = isPractitionerSelfOrg || officeRoot;
    if (!isLinked) {
      try {
        const orgs = await OrganizationAffiliation.listActiveOrganizationsForAgency(parsedAgencyId);
        isLinked = (orgs || []).some((o) => parseInt(o?.id, 10) === parsedOrganizationId);
      } catch {
        isLinked = false;
      }
    }
    if (!isLinked) {
      try {
        const AgencySchool = (await import('../models/AgencySchool.model.js')).default;
        const links = await AgencySchool.listByAgency(parsedAgencyId, { includeInactive: false });
        isLinked = (links || []).some((l) => parseInt(l?.school_organization_id, 10) === parsedOrganizationId);
      } catch {
        // ignore
      }
    }
    if (!isLinked) {
      return res.status(400).json({
        error: { message: 'Selected organization is not linked to this agency' }
      });
    }

    const warnings = [];
    let warningMeta = null;

    // Exact match-key (agency + org + initials): block create when ONLY archived
    // matches exist unless forceCreate is set. Mixed/active matches stay warnings.
    // IMPORTANT: preserve user-entered casing in storage/display, but use uppercase for matching/dedup checks.
    const initialsForSave = String(initials || '').trim();
    const normalizedInitials = initialsForSave.replace(/\s+/g,'').toUpperCase();
    if (resolvedClientType === 'school' && !isValidSchoolInitials(normalizedInitials) && initialsForSave !== generatedClientInitials(full_name)) {
      return res.status(400).json({
        error: { message: 'School clients require exactly 6 initials (first 3 + last 3 letters).' }
      });
    }
    // EHR imports resolve an existing chart explicitly before calling create.
    // Initials cannot establish identity, and forceCreate must not bypass that review.
    // Keep this lookup outside best-effort duplicate checks: failure must block creation.
    if (sourceNorm === 'EHR_PATIENT_LIST') {
      const [existingRows] = await pool.execute(
        `SELECT id
         FROM clients
         WHERE agency_id = ?
           AND UPPER(REPLACE(COALESCE(initials, ''), ' ', '')) = ?
         ORDER BY id ASC
         LIMIT 1`,
        [parsedAgencyId, normalizedInitials.replace(/\s+/g, '')]
      );
      if (existingRows.length) {
        return res.status(409).json({
          error: {
            code: 'EHR_CLIENT_MATCH_REVIEW_REQUIRED',
            message: `An existing chart (#${existingRows[0].id}) has these initials. Review its name and date of birth, then assign the matching existing client explicitly. No client was created or assigned.`
          }
        });
      }
    }
    try {
      const [matchKeyRows] = await pool.execute(
        `SELECT
           c.id AS client_id,
           c.status AS client_status_workflow,
           c.client_status_id AS client_status_id,
           cs.label AS client_status_label,
           cs.status_key AS client_status_key,
           c.organization_id,
           org.name AS organization_name,
           org.slug AS organization_slug,
           c.provider_id,
           CONCAT(p.first_name, ' ', p.last_name) AS provider_name,
           c.agency_id,
           a.name AS agency_name
         FROM clients c
         LEFT JOIN agencies org ON c.organization_id = org.id
         LEFT JOIN agencies a ON c.agency_id = a.id
         LEFT JOIN users p ON c.provider_id = p.id
         LEFT JOIN client_statuses cs ON c.client_status_id = cs.id
         WHERE c.agency_id = ?
           AND c.organization_id = ?
           AND UPPER(REPLACE(c.initials, ' ', '')) = ?
         ORDER BY c.id DESC
         LIMIT 20`,
        [parsedAgencyId, parsedOrganizationId, normalizedInitials]
      );
      const matchKeyMatches = (matchKeyRows || []).map((r) => ({
        clientId: Number(r.client_id),
        workflowStatus: r.client_status_workflow || null,
        clientStatusId: r.client_status_id || null,
        clientStatusLabel: r.client_status_label || null,
        clientStatusKey: r.client_status_key || null,
        organizationId: r.organization_id || null,
        organizationName: r.organization_name || null,
        organizationSlug: r.organization_slug || null,
        providerId: r.provider_id || null,
        providerName: r.provider_name || null,
        agencyId: r.agency_id || null,
        agencyName: r.agency_name || null
      }));
      if (matchKeyMatches.length > 0) {
        const activeMatch = matchKeyMatches.find((m) => String(m.workflowStatus || '').toUpperCase() !== 'ARCHIVED');
        const archivedOnly = !activeMatch;
        if (archivedOnly && !forceCreate) {
          const errorMeta = {
            matches: matchKeyMatches,
            canUnarchive: true,
            code: 'ARCHIVED_MATCH'
          };
          return res.status(409).json({
            error: {
              message: `A client with initials "${normalizedInitials}" already exists at this school but is archived. Unarchive it instead of creating a duplicate.`,
              errorMeta
            },
            errorMeta
          });
        }
        warnings.push(
          `A client with initials "${normalizedInitials}" already exists at this school (clientId ${matchKeyMatches[0].clientId}).`
        );
        if (archivedOnly) {
          warningMeta = { matches: matchKeyMatches, canUnarchive: true, code: 'ARCHIVED_MATCH' };
        } else if (!warningMeta) {
          const archived = matchKeyMatches.find((m) => String(m.workflowStatus || '').toUpperCase() === 'ARCHIVED');
          warningMeta = { matches: matchKeyMatches, canUnarchive: !!archived };
        }
      }
    } catch {
      // ignore (best-effort)
    }

    // Duplicate detection (entire DB) by initials (user-facing identifier).
    // This is a warning only (we still allow creating a new client).
    if (normalizedInitials) {
      const [dupes] = await pool.execute(
        `SELECT
           c.id AS client_id,
           c.status AS client_status_workflow,
           c.client_status_id AS client_status_id,
           cs.label AS client_status_label,
           cs.status_key AS client_status_key,
           c.organization_id,
           org.name AS organization_name,
           org.slug AS organization_slug,
           c.provider_id,
           CONCAT(p.first_name, ' ', p.last_name) AS provider_name,
           c.agency_id,
           a.name AS agency_name
         FROM clients c
         LEFT JOIN agencies org ON c.organization_id = org.id
         LEFT JOIN agencies a ON c.agency_id = a.id
         LEFT JOIN users p ON c.provider_id = p.id
         LEFT JOIN client_statuses cs ON c.client_status_id = cs.id
         WHERE UPPER(REPLACE(c.initials, ' ', '')) = ?
         ORDER BY c.id DESC
         LIMIT 10`,
        [normalizedInitials]
      );
      const matches = (dupes || []).map((r) => ({
        clientId: Number(r.client_id),
        workflowStatus: r.client_status_workflow || null,
        clientStatusId: r.client_status_id || null,
        clientStatusLabel: r.client_status_label || null,
        clientStatusKey: r.client_status_key || null,
        organizationId: r.organization_id || null,
        organizationName: r.organization_name || null,
        organizationSlug: r.organization_slug || null,
        providerId: r.provider_id || null,
        providerName: r.provider_name || null,
        agencyId: r.agency_id || null,
        agencyName: r.agency_name || null
      }));
      if (matches.length > 0) {
        const nonArchived = matches.find((m) => String(m.workflowStatus || '').toUpperCase() !== 'ARCHIVED');
        const archived = matches.find((m) => String(m.workflowStatus || '').toUpperCase() === 'ARCHIVED');
        warningMeta = { matches, canUnarchive: !!archived };
        if (nonArchived) warnings.push(`A client with initials "${normalizedInitials}" already exists (active). Please review duplicates.`);
        if (archived) warnings.push(`A client with initials "${normalizedInitials}" exists but is archived. You may want to restore it instead of creating a duplicate.`);
      }
    }

    const parsedName = parseFullName(full_name);
    if (parsedName) {
      try {
        const [nameRows] = await pool.execute(
          `SELECT id, full_name, initials, status
           FROM clients
           WHERE agency_id = ?
             AND organization_id = ?
             AND full_name IS NOT NULL
             AND TRIM(full_name) <> ''
           LIMIT 500`,
          [parsedAgencyId, parsedOrganizationId]
        );
        const wanted = nameMatchKey(full_name);
        const nameMatches = (nameRows || []).filter((row) => nameMatchKey(row.full_name) === wanted);
        if (nameMatches.length) {
          const ids = nameMatches.map((row) => row.id).join(', ');
          warnings.push(
            `A client with the same first and last name already exists at this school (clientId ${ids}). Please review duplicates.`
          );
        }
      } catch {
        // best-effort
      }
    }

    // Identifier code: a stable 6-digit client code. Not editable once set.
    const providedCode = normalizeSixDigitClientCode(identifier_code);
    let clientIdentifierCode = providedCode;
    if (clientIdentifierCode) {
      const [dupes] = await pool.execute(
        `SELECT id FROM clients WHERE agency_id = ? AND identifier_code = ? LIMIT 1`,
        [parsedAgencyId, clientIdentifierCode]
      );
      if (dupes?.[0]?.id) {
        return res.status(409).json({
          error: { message: `Client code "${clientIdentifierCode}" already exists in this agency.` }
        });
      }
    } else {
      clientIdentifierCode = await generateUniqueSixDigitClientCode({ agencyId: parsedAgencyId });
    }

    // Create client
    // Auto-archive for terminal client statuses (Dead/Terminated).
    const recordsImport = req.body?.recordsImport === true;
    let workflowStatus = recordsImport ? 'ACTIVE' : 'PENDING_REVIEW';
    try {
      const csId = !recordsImport && client_status_id ? parseInt(client_status_id, 10) : null;
      if (csId) {
        const [rows] = await pool.execute(
          `SELECT status_key, label FROM client_statuses WHERE id = ? LIMIT 1`,
          [csId]
        );
        const key = String(rows?.[0]?.status_key || '').toLowerCase();
        const lbl = String(rows?.[0]?.label || '').toLowerCase();
        if (key === 'dead' || key === 'terminated' || lbl.includes('dead') || lbl.includes('terminated')) {
          workflowStatus = 'ARCHIVED';
        }
      }
    } catch {
      // best-effort only
    }

    // Provider-created contacts should always be owned by that provider.
    // Documentation Hub todo / minimal create: assign the creating user so the caseload
    // is owned by whoever imported or created the client.
    // Agency staff/admin can still set provider_id explicitly.
    let resolvedProviderId = null;
    const roleNorm2 = String(userRole || '').toLowerCase();
    if (recordsImport && resolvedClientType === 'school') {
      if (provider_id != null && provider_id !== '') {
        return res.status(400).json({ error: { message: 'Save the school chart before assigning its provider.' } });
      }
    } else if (roleNorm2 === 'provider') {
      resolvedProviderId = userId;
    } else if (provider_id !== undefined && provider_id !== null && provider_id !== '') {
      const parsedProviderId = parseInt(provider_id, 10);
      if (!parsedProviderId) {
        return res.status(400).json({ error: { message: 'provider_id must be a valid integer when provided' } });
      }
      const provider = await User.findById(parsedProviderId);
      if (!provider) {
        return res.status(404).json({ error: { message: 'Provider not found' } });
      }
      const providerAgencies = await User.getAgencies(parsedProviderId);
      const inAgency = (providerAgencies || []).some((a) => parseInt(a?.id, 10) === parsedAgencyId);
      if (!inAgency) {
        return res.status(400).json({ error: { message: 'Selected provider is not assigned to this agency' } });
      }
      resolvedProviderId = parsedProviderId;
    } else if ((sourceNorm === 'NOTE_AID_MINIMAL' || sourceNorm === 'EHR_PATIENT_LIST') && userId) {
      resolvedProviderId = userId;
    }

    if (resolvedProviderId && ['clinical','school'].includes(resolvedClientType)) {
      const {requireAssignmentService} = await import('../services/providerServiceOfferings.service.js');
      await requireAssignmentService(parsedAgencyId,resolvedProviderId,'counseling');
    }

    // New school/office clients with no explicit status default to Received (legacy: packet).
    let resolvedClientStatusId = client_status_id ? parseInt(client_status_id, 10) : null;
    if (recordsImport) resolvedClientStatusId = (await requireRecordsCurrentStatus(parsedAgencyId)).id;
    else if (!resolvedClientStatusId) {
      try {
        let defaultStatusId = await getClientStatusIdByKey({
          agencyId: parsedAgencyId,
          statusKey: 'received'
        });
        if (!defaultStatusId) {
          defaultStatusId = await getClientStatusIdByKey({
            agencyId: parsedAgencyId,
            statusKey: 'packet'
          });
        }
        if (defaultStatusId) resolvedClientStatusId = Number(defaultStatusId);
      } catch {
        // best-effort
      }
    }

    const clientCreatePayload = {
      organization_id: parsedOrganizationId,
      agency_id: parsedAgencyId,
      provider_id: resolvedClientType === 'learning' ? null : resolvedProviderId,
      ...(resolvedClientType === 'learning' && resolvedProviderId ? {learning_provider_user_id:resolvedProviderId} : {}),
      initials: initialsForSave,
      full_name: full_name ? String(full_name).trim() : null,
      contact_phone: contact_phone ? String(contact_phone).trim() : null,
      guardian_portal_enabled: guardian_portal_enabled ? 1 : 0,
      client_type: resolvedClientType,
      identifier_code: clientIdentifierCode,
      // "status" is treated as internal workflow/archive flag; new clients are not archived.
      status: workflowStatus,
      submission_date,
      document_status,
      source,
      created_by_user_id: userId,
      client_status_id: resolvedClientStatusId,
      ...(recordsImport ? {gender:normalizeAdministrativeSex(req.body.gender || req.body.administrativeSex),date_of_birth:req.body.date_of_birth || null,
        onboarding_docs_json:JSON.stringify({recordsContactClassification:['dependent','independent'].includes(req.body.recordsContactClassification)?req.body.recordsContactClassification:undefined,recordsImport:{status:'pending',revision:0,sections:[],startedAt:new Date().toISOString(),startedByUserId:userId}})} : {}),
      insurance_type_id: insurance_type_id ? parseInt(insurance_type_id, 10) : null,
      school_year: resolvedClientType === 'school'
        ? (normalizeSchoolYearLabel(school_year) || computeEnrollmentSchoolYearNow())
        : null,
      grade: normalizeGradeForSave(grade),
      doc_date: doc_date ? String(doc_date).slice(0, 10) : null,

      // New intake fields (optional)
      referral_date: referral_date || null,
      paperwork_delivery_method_id: paperwork_delivery_method_id || null,
      primary_client_language: primary_client_language ? String(primary_client_language).trim() : null,
      primary_parent_language: primary_parent_language ? String(primary_parent_language).trim() : null,
      skills: resolvedClientType === 'school'
        ? (skills === undefined || skills === null ? undefined : !!skills)
        : false
    };

    // Preserve legacy Documentation Hub reuse; EHR imports require explicit identity review above.
    if (
      !forceCreate
      && normalizedInitials
      && sourceNorm === 'NOTE_AID_MINIMAL'
    ) {
      try {
        const [existingRows] = await pool.execute(
          `SELECT *
           FROM clients
           WHERE agency_id = ?
             AND UPPER(REPLACE(COALESCE(initials, ''), ' ', '')) = ?
             AND UPPER(COALESCE(status, '')) <> 'ARCHIVED'
           ORDER BY id ASC
           LIMIT 20`,
          [parsedAgencyId, normalizedInitials.replace(/\s+/g, '')]
        );
        if ((existingRows || []).length) {
          const scored = [...existingRows].sort((a, b) => {
            const score = (c) => {
              let s = 0;
              if (c.date_of_birth) s += 8;
              if (c.contact_phone) s += 4;
              if (c.email) s += 3;
              if (c.demographics_phi_enc) s += 6;
              if (String(c.full_name || '').includes(' ')) s += 2;
              const id = Number(c.id || 0) || 0;
              if (id > 0) s += Math.max(0, 1000000 - id) / 1000000;
              return s;
            };
            return score(b) - score(a);
          });
          const reused = scored[0];
          if (reused?.id) {
            if (resolvedProviderId && !reused.provider_id && resolvedClientType !== 'learning' && reused.client_type !== 'learning') {
              try {
                await Client.update(reused.id, { provider_id: resolvedProviderId }, userId);
                reused.provider_id = resolvedProviderId;
              } catch {
                // best-effort
              }
            }
            logClientAccess(req, reused.id, 'client_reused_note_aid').catch(() => {});
            return res.status(200).json({
              ...(warnings.length ? { warnings, warningMeta } : {}),
              ...reused,
              client: reused,
              reused: true
            });
          }
        }
      } catch (reuseErr) {
        console.warn('[createClient] Documentation Hub reuse check failed:', reuseErr?.message || reuseErr);
      }
    }

    const client = req.body?.faxIntake
      ? await createClientFromFax({ payload: clientCreatePayload, fax: req.body.faxIntake, userId })
      : await Client.create(clientCreatePayload);

    // Seed multi-agency affiliation table so access control works immediately.
    // Best-effort only: table may not exist in older environments.
    try {
      const dbName2 = process.env.DB_NAME || 'onboarding_stage';
      const [t2] = await pool.execute(
        "SELECT TABLE_NAME FROM information_schema.tables WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'client_agency_assignments' LIMIT 1",
        [dbName2]
      );
      const hasAgencyAffiliationsTable = (t2 || []).length > 0;
      if (hasAgencyAffiliationsTable) {
        await pool.execute(
          `INSERT INTO client_agency_assignments (client_id, agency_id, is_primary, is_active)
           VALUES (?, ?, TRUE, TRUE)
           ON DUPLICATE KEY UPDATE is_primary = TRUE, is_active = TRUE`,
          [client.id, parsedAgencyId]
        );
      }
    } catch {
      // ignore (older DBs)
    }

    // Seed multi-org affiliation table so the primary org appears in the Affiliations UI immediately.
    // Best-effort only: table may not exist in older environments.
    try {
      const dbName2 = process.env.DB_NAME || 'onboarding_stage';
      const [t2] = await pool.execute(
        "SELECT TABLE_NAME FROM information_schema.tables WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'client_organization_assignments' LIMIT 1",
        [dbName2]
      );
      const hasAffiliationsTable = (t2 || []).length > 0;
      if (hasAffiliationsTable) {
        await pool.execute(
          `INSERT INTO client_organization_assignments (client_id, organization_id, is_primary, is_active)
           VALUES (?, ?, TRUE, TRUE)
           ON DUPLICATE KEY UPDATE is_primary = TRUE, is_active = TRUE`,
          [client.id, parsedOrganizationId]
        );
      }
    } catch {
      // ignore (older DBs)
    }

    try {
      const { setClientDefaultFromSchool } = await import('../services/officeBillingSites.service.js');
      await setClientDefaultFromSchool({ agencyId: parsedAgencyId, clientId: client.id, schoolOrganizationId: parsedOrganizationId, actorUserId: userId });
    } catch {
      // A missing billing location must not block creating the client.
    }

    // Seed per-client document status checklist (best-effort; migration may not be applied yet).
    try {
      const dbName = process.env.DB_NAME || 'onboarding_stage';
      const [t] = await pool.execute(
        "SELECT TABLE_NAME FROM information_schema.tables WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'client_paperwork_items' LIMIT 1",
        [dbName]
      );
      const hasChecklistTable = (t || []).length > 0;
      if (hasChecklistTable) {
        // For this agency, seed all paperwork statuses except 'completed' as needed.
        const [statusRows] = await pool.execute(
          `SELECT id, status_key, label
           FROM paperwork_statuses
           WHERE agency_id = ?
           ORDER BY label ASC`,
          [parsedAgencyId]
        );
        const toSeed = (statusRows || []).filter((s) => String(s.status_key || '').toLowerCase() !== 'completed');
        for (const s of toSeed) {
          try {
            await pool.execute(
              `INSERT INTO client_paperwork_items (client_id, paperwork_status_id, is_needed, received_at, received_by_user_id)
               VALUES (?, ?, 1, NULL, NULL)
               ON DUPLICATE KEY UPDATE client_id = client_id`,
              [client.id, s.id]
            );
          } catch {
            // ignore individual failures
          }
        }
      }
    } catch {
      // ignore (older DBs)
    }

    // Log initial creation to history
    await ClientStatusHistory.create({
      client_id: client.id,
      changed_by_user_id: userId,
      field_changed: 'created',
      from_value: null,
      to_value: JSON.stringify({ status: workflowStatus, client_status_id: resolvedClientStatusId, source }),
      note: 'Client created'
    });

    logClientAccess(req, client.id, 'client_created').catch(() => {});
    res.status(201).json(warnings.length ? { ...client, warnings, warningMeta } : client);
  } catch (error) {
    if (req.body?.faxIntake) return res.status(error.safe ? error.status : 503).json({ error: { message: error.safe ? error.message : 'Fax intake could not be completed. Retry to check its saved status.' } });
    console.error('Create client error:', error);
    next(error);
  }
};

/**
 * Set a client identifier code (6-digit, permanent once set)
 * PUT /api/clients/:id/identifier-code
 * body: { identifier_code }
 */
export const setClientIdentifierCode = async (req, res, next) => {
  try {
    const clientId = parseInt(req.params.id, 10);
    if (!clientId) return res.status(400).json({ error: { message: 'Invalid client id' } });

    const userId = req.user?.id;
    const roleNorm = String(req.user?.role || '').toLowerCase();
    const canManage = ['super_admin', 'admin', 'support', 'staff', 'supervisor'].includes(roleNorm);
    if (!canManage) return res.status(403).json({ error: { message: 'Access denied' } });

    const access = await ensureAgencyAccessToClient({ userId, role: roleNorm, clientId });
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });

    const code = normalizeSixDigitClientCode(req.body?.identifier_code);
    if (!code) return res.status(400).json({ error: { message: 'identifier_code must be a 6-digit number' } });

    // Only allow setting when missing/invalid.
    const current = String(access.client?.identifier_code || '').trim();
    if (current && /^\d{6}$/.test(current)) {
      return res.status(409).json({ error: { message: 'Client code is already set' } });
    }

    // Ensure uniqueness within agency.
    const [dupes] = await pool.execute(
      `SELECT id FROM clients WHERE agency_id = ? AND identifier_code = ? LIMIT 1`,
      [parseInt(access.client.agency_id, 10), code]
    );
    if (dupes?.[0]?.id) {
      return res.status(409).json({ error: { message: `Client code "${code}" already exists in this agency.` } });
    }

    await pool.execute(
      `UPDATE clients
       SET identifier_code = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ?
         AND (identifier_code IS NULL OR identifier_code = '' OR identifier_code NOT REGEXP '^[0-9]{6}$')`,
      [code, clientId]
    );

    const refreshed = await Client.findById(clientId, { includeSensitive: true });
    return res.json({ client: refreshed });
  } catch (e) {
    next(e);
  }
};

/**
 * Generate a client identifier code (6-digit, permanent once set)
 * POST /api/clients/:id/identifier-code/generate
 */
export const generateClientIdentifierCode = async (req, res, next) => {
  try {
    const clientId = parseInt(req.params.id, 10);
    if (!clientId) return res.status(400).json({ error: { message: 'Invalid client id' } });

    const userId = req.user?.id;
    const roleNorm = String(req.user?.role || '').toLowerCase();
    const canManage = ['super_admin', 'admin', 'support', 'staff', 'supervisor'].includes(roleNorm);
    if (!canManage) return res.status(403).json({ error: { message: 'Access denied' } });

    const access = await ensureAgencyAccessToClient({ userId, role: roleNorm, clientId });
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });

    const current = String(access.client?.identifier_code || '').trim();
    if (current && /^\d{6}$/.test(current)) {
      const refreshed = await Client.findById(clientId, { includeSensitive: true });
      return res.json({ client: refreshed });
    }

    const agencyId = parseInt(access.client.agency_id, 10);
    const code = await generateUniqueSixDigitClientCode({ agencyId });
    await pool.execute(
      `UPDATE clients
       SET identifier_code = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ?
         AND (identifier_code IS NULL OR identifier_code = '' OR identifier_code NOT REGEXP '^[0-9]{6}$')`,
      [code, clientId]
    );

    const refreshed = await Client.findById(clientId, { includeSensitive: true });
    return res.json({ client: refreshed });
  } catch (e) {
    next(e);
  }
};

/**
 * Get per-client Document Status checklist (Needed/Received).
 * GET /api/clients/:id/document-status
 */
export const getClientDocumentStatus = async (req, res, next) => {
  try {
    const clientId = parseInt(req.params.id, 10);
    if (!clientId) return res.status(400).json({ error: { message: 'Invalid client id' } });

    const userId = req.user.id;
    const userRole = req.user.role;

    const client = await Client.findById(clientId, { includeSensitive: true });
    if (!client) return res.status(404).json({ error: { message: 'Client not found' } });

    // Only agency-side access (admin/staff/support/provider via agency); no school-only access.
    if (userRole !== 'super_admin') {
      const userOrgs = await User.getAgencies(userId);
      const ids = (userOrgs || []).map((o) => o.id);
      const hasAgencyAccess = ids.includes(client.agency_id);
      if (!hasAgencyAccess) {
        return res.status(403).json({ error: { message: 'You do not have access to this client' } });
      }
    }

    const providerAccess = await ensureAssignedProviderClientAccess({
      userId,
      role: userRole,
      clientId,
      client
    });
    if (!providerAccess.ok) {
      return res.status(providerAccess.status).json({ error: { message: providerAccess.message } });
    }

    // Best-effort: table may not exist yet.
    const dbName = process.env.DB_NAME || 'onboarding_stage';
    const [t] = await pool.execute(
      "SELECT TABLE_NAME FROM information_schema.tables WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'client_paperwork_items' LIMIT 1",
      [dbName]
    );
    const hasChecklistTable = (t || []).length > 0;
    if (!hasChecklistTable) {
      return res.json({ clientId, agencyId: client.agency_id, items: [], summary: { neededCount: null, statusLabel: client.paperwork_status_label || '—' } });
    }

    // Load agency paperwork statuses (fixed set defined by BULK_CLIENT_UPLOAD.md).
    const keys = ['completed', 're_auth', 'new_insurance', 'insurance_payment_auth', 'emailed_packet', 'roi', 'renewal', 'new_docs', 'disclosure_consent', 'balance'];
    const placeholders = keys.map(() => '?').join(',');
    const [statusRows] = await pool.execute(
      `SELECT id, status_key, label
       FROM paperwork_statuses
       WHERE agency_id = ?
         AND LOWER(status_key) IN (${placeholders})`,
      [client.agency_id, ...keys]
    );
    const statusByKey = new Map((statusRows || []).map((s) => [String(s.status_key || '').toLowerCase(), s]));

    // Seed rows if missing (all non-completed items default to needed).
    for (const k of keys) {
      const row = statusByKey.get(k);
      if (!row) continue;
      if (k === 'completed') continue;
      await pool.execute(
        `INSERT INTO client_paperwork_items (client_id, paperwork_status_id, is_needed, received_at, received_by_user_id)
         VALUES (?, ?, 1, NULL, NULL)
         ON DUPLICATE KEY UPDATE client_id = client_id`,
        [clientId, row.id]
      );
    }

    const orderBy = keys.map(() => '?').join(',');
    const [itemRows] = await pool.execute(
      `SELECT cpi.paperwork_status_id, cpi.is_needed, cpi.received_at, cpi.received_by_user_id,
              ps.status_key, ps.label
       FROM client_paperwork_items cpi
       INNER JOIN paperwork_statuses ps ON ps.id = cpi.paperwork_status_id
       WHERE cpi.client_id = ?
         AND ps.agency_id = ?
         AND LOWER(ps.status_key) IN (${placeholders})
       ORDER BY FIELD(LOWER(ps.status_key), ${orderBy})`,
      [clientId, client.agency_id, ...keys, ...keys]
    );

    const items = (itemRows || []).map((r) => ({
      paperwork_status_id: r.paperwork_status_id,
      status_key: r.status_key,
      label: r.label,
      is_needed: !!r.is_needed,
      received_at: r.received_at || null,
      received_by_user_id: r.received_by_user_id || null
    }));

    const neededCount = items.filter((x) => x.status_key !== 'completed' && x.is_needed).length;
    res.json({
      clientId,
      agencyId: client.agency_id,
      items: [
        {
          paperwork_status_id: statusByKey.get('completed')?.id || null,
          status_key: 'completed',
          label: statusByKey.get('completed')?.label || 'Completed',
          is_needed: false,
          received_at: null,
          received_by_user_id: null,
          is_completed: neededCount === 0
        },
        ...items.filter((x) => x.status_key !== 'completed')
      ],
      summary: {
        neededCount,
        statusLabel: neededCount === 0 ? (statusByKey.get('completed')?.label || 'Completed') : (neededCount > 1 ? 'Multiple Needed' : `${items.find((x) => x.status_key !== 'completed' && x.is_needed)?.label || 'Needed'} Needed`)
      }
    });
  } catch (e) {
    next(e);
  }
};

/**
 * Update Document Status checklist items (Needed/Received).
 * PUT /api/clients/:id/document-status
 * body: { updates: [{ paperwork_status_id, is_needed }] } OR { paperwork_status_id, is_needed }
 */
export const updateClientDocumentStatus = async (req, res, next) => {
  let connection;
  try {
    const clientId = parseInt(req.params.id, 10);
    if (!clientId) return res.status(400).json({ error: { message: 'Invalid client id' } });

    const userId = req.user.id;
    const roleNorm = String(req.user.role || '').toLowerCase();
    const canEdit = ['super_admin', 'admin', 'support', 'staff'].includes(roleNorm);
    if (!canEdit) return res.status(403).json({ error: { message: 'You do not have permission to update document status' } });

    const client = await Client.findById(clientId, { includeSensitive: true });
    if (!client) return res.status(404).json({ error: { message: 'Client not found' } });

    // Agency access check (non-super-admin)
    if (roleNorm !== 'super_admin') {
      const userOrgs = await User.getAgencies(userId);
      const ids = (userOrgs || []).map((o) => o.id);
      const hasAgencyAccess = ids.includes(client.agency_id);
      if (!hasAgencyAccess) {
        return res.status(403).json({ error: { message: 'You do not have access to this client' } });
      }
    }

    const dbName = process.env.DB_NAME || 'onboarding_stage';
    const [t] = await pool.execute(
      "SELECT TABLE_NAME FROM information_schema.tables WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'client_paperwork_items' LIMIT 1",
      [dbName]
    );
    const hasChecklistTable = (t || []).length > 0;
    if (!hasChecklistTable) {
      return res.status(400).json({ error: { message: 'Document status checklist is not available yet (missing migration).' } });
    }

    const rawUpdates = Array.isArray(req.body?.updates) ? req.body.updates : [req.body];
    const updates = (rawUpdates || [])
      .map((u) => ({
        paperworkStatusId: u?.paperwork_status_id ? parseInt(String(u.paperwork_status_id), 10) : null,
        isNeeded: u?.is_needed === undefined ? null : !!u.is_needed
      }))
      .filter((u) => u.paperworkStatusId && u.isNeeded !== null);
    if (!updates.length) return res.status(400).json({ error: { message: 'No updates provided' } });

    connection = await pool.getConnection();
    await connection.beginTransaction();

    // Validate statuses belong to agency and are not 'completed' (completed is computed).
    for (const u of updates) {
      const [rows] = await connection.execute(
        `SELECT id, status_key, label
         FROM paperwork_statuses
         WHERE id = ? AND agency_id = ?
         LIMIT 1`,
        [u.paperworkStatusId, client.agency_id]
      );
      const s = rows?.[0] || null;
      if (!s) {
        await connection.rollback();
        return res.status(400).json({ error: { message: 'Invalid paperwork_status_id for this agency' } });
      }
      if (String(s.status_key || '').toLowerCase() === 'completed') {
        // Ignore attempts to toggle completed directly.
        continue;
      }

      await connection.execute(
        `INSERT INTO client_paperwork_items (client_id, paperwork_status_id, is_needed, received_at, received_by_user_id)
         VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           is_needed = VALUES(is_needed),
           received_at = VALUES(received_at),
           received_by_user_id = VALUES(received_by_user_id)`,
        [
          clientId,
          u.paperworkStatusId,
          u.isNeeded ? 1 : 0,
          u.isNeeded ? null : new Date(),
          u.isNeeded ? null : userId
        ]
      );

      // Audit trail: record a dated entry when something is marked received (needed -> received).
      if (!u.isNeeded) {
        const effectiveDate = new Date().toISOString().split('T')[0];
        await connection.execute(
          `INSERT INTO client_paperwork_history
            (client_id, paperwork_status_id, paperwork_delivery_method_id, effective_date, roi_expires_at, note, changed_by_user_id)
           VALUES (?, ?, NULL, ?, NULL, ?, ?)`,
          [clientId, u.paperworkStatusId, effectiveDate, 'Marked received via Document Status checklist', userId]
        );
      }
    }

    // Recompute summary + update clients.paperwork_status_id for reporting/search.
    const [neededRows] = await connection.execute(
      `SELECT COUNT(*) AS cnt,
              MIN(paperwork_status_id) AS single_id
       FROM client_paperwork_items
       WHERE client_id = ?
         AND is_needed = 1`,
      [clientId]
    );
    const neededCount = parseInt(String(neededRows?.[0]?.cnt ?? 0), 10) || 0;
    const singleId = neededRows?.[0]?.single_id ? parseInt(String(neededRows[0].single_id), 10) : null;

    let nextPaperworkStatusId = null;
    let markReceivedAt = null;
    if (neededCount === 0) {
      const [completedRows] = await connection.execute(
        `SELECT id FROM paperwork_statuses WHERE agency_id = ? AND LOWER(status_key) = 'completed' LIMIT 1`,
        [client.agency_id]
      );
      nextPaperworkStatusId = completedRows?.[0]?.id ? parseInt(String(completedRows[0].id), 10) : null;
      markReceivedAt = new Date();
    } else if (neededCount === 1 && singleId) {
      nextPaperworkStatusId = singleId;
    } else {
      nextPaperworkStatusId = null;
    }

    await connection.execute(
      `UPDATE clients
       SET paperwork_status_id = ?,
           paperwork_received_at = CASE WHEN ? IS NULL THEN paperwork_received_at ELSE COALESCE(paperwork_received_at, ?) END,
           updated_by_user_id = ?,
           last_activity_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [nextPaperworkStatusId, markReceivedAt, markReceivedAt, userId, clientId]
    );

    await connection.commit();

    logClientAccess(req, clientId, 'document_status_updated').catch(() => {});

    const updatedClient = await Client.findById(clientId, { includeSensitive: true });
    res.json({ ok: true, client: updatedClient, summary: { neededCount } });
  } catch (e) {
    try {
      if (connection) await connection.rollback();
    } catch {
      // ignore
    }
    next(e);
  } finally {
    try {
      if (connection) connection.release();
    } catch {
      // ignore
    }
  }
};

function normalizeSchoolYearLabel(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  // Accept YYYY-YYYY
  const m = s.match(/^(\d{4})\s*-\s*(\d{4})$/);
  if (m) return `${m[1]}-${m[2]}`;
  // Accept YYYY/YYYY
  const m2 = s.match(/^(\d{4})\s*\/\s*(\d{4})$/);
  if (m2) return `${m2[1]}-${m2[2]}`;
  // Tolerate "2025 2026" / en-dash dirty labels
  const m3 = s.match(/^(\d{4})\s*[–—\s]\s*(\d{4})$/);
  if (m3) return `${m3[1]}-${m3[2]}`;
  // Tolerate "2026-27" short range
  const mShort = s.match(/^(\d{4})\s*[-/–—]\s*(\d{2})$/);
  if (mShort) return `${mShort[1]}-${mShort[1].slice(0, 2)}${mShort[2]}`;
  // Normalize bare 4-digit year (e.g. "2026") to "2026-2027"
  const mSingle = s.match(/^(\d{4})$/);
  if (mSingle) {
    const start = parseInt(mSingle[1], 10);
    return `${start}-${start + 1}`;
  }
  return s;
}

function computeEnrollmentSchoolYearNow(now = new Date()) {
  const y = now.getFullYear();
  const m = now.getMonth() + 1;
  return m >= 6 ? `${y}-${y + 1}` : `${y - 1}-${y}`;
}

function computeNextSchoolYearLabel(fromLabel = null) {
  const lbl = normalizeSchoolYearLabel(fromLabel);
  const m = lbl ? lbl.match(/^(\d{4})-(\d{4})$/) : null;
  if (m) {
    const a = parseInt(m[1], 10);
    const b = parseInt(m[2], 10);
    if (Number.isFinite(a) && Number.isFinite(b) && b === a + 1) {
      return `${a + 1}-${b + 1}`;
    }
  }
  // Default: infer current school year by date (Jul+ => year-year+1 else year-1-year)
  const now = new Date();
  const y = now.getFullYear();
  const mth = now.getMonth() + 1;
  const start = mth >= 7 ? y : y - 1;
  return `${start + 1}-${start + 2}`;
}

function bumpGrade(raw) {
  return bumpGradeCanonical(raw);
}

/**
 * Bulk create (+ optional send) Client Renewal hubs.
 * POST /api/clients/bulk/renewals
 * body: { clientIds, send?, useRecommended?, options?, agencyId? }
 */
export const bulkCreateClientRenewals = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const roleNorm = String(req.user.role || '').toLowerCase();
    const canManage = ['super_admin', 'admin', 'support', 'staff'].includes(roleNorm);
    if (!canManage) {
      return res.status(403).json({ error: { message: 'Backoffice access required' } });
    }

    const ids = Array.isArray(req.body?.clientIds) ? req.body.clientIds : [];
    const clientIds = [...new Set(ids.map((x) => parseInt(x, 10)).filter((n) => Number.isFinite(n) && n > 0))];
    if (!clientIds.length) {
      return res.status(400).json({ error: { message: 'clientIds is required' } });
    }
    if (clientIds.length > 50) {
      return res.status(400).json({ error: { message: 'Maximum 50 clients per bulk renewal push' } });
    }

    const send = req.body?.send === true || req.body?.send === 'true' || req.body?.send === 1;
    const useRecommended = req.body?.useRecommended !== false && req.body?.useRecommended !== 'false';
    const bodyOptions = req.body?.options && typeof req.body.options === 'object' ? req.body.options : {};

    let allowedAgencyIds = null;
    if (roleNorm !== 'super_admin') {
      const userAgencies = await User.getAgencies(userId);
      allowedAgencyIds = new Set((userAgencies || []).map((a) => Number(a?.id)).filter(Boolean));
    }

    const placeholders = clientIds.map(() => '?').join(',');
    const [rows] = await pool.execute(
      `SELECT c.id, c.agency_id, c.organization_id, c.school_year, c.roi_expires_at,
              c.needs_full_packet_renewal, c.status, c.client_type,
              c.paper_packet_staff_roi_pending,
              org.organization_type, org.name AS organization_name
       FROM clients c
       LEFT JOIN agencies org ON org.id = c.organization_id
       WHERE c.id IN (${placeholders})`,
      clientIds
    );
    const byId = new Map((rows || []).map((r) => [Number(r.id), r]));
    const flagsById = await computeRenewalFlagsForClients(rows || []);

    const results = [];
    for (const clientId of clientIds) {
      const client = byId.get(clientId);
      if (!client) {
        results.push({ clientId, ok: false, error: 'not_found' });
        continue;
      }
      if (String(client.status || '').toUpperCase() === 'ARCHIVED') {
        results.push({ clientId, ok: false, error: 'archived' });
        continue;
      }
      if (allowedAgencyIds && !allowedAgencyIds.has(Number(client.agency_id))) {
        results.push({ clientId, ok: false, error: 'no_access' });
        continue;
      }

      const flags = flagsById.get(clientId);
      let options;
      if (useRecommended && flags?.recommended) {
        options = {
          verifyContact: !!flags.recommended.verifyContact,
          smartRoi: !!flags.recommended.smartRoi,
          smartDisclosure: !!flags.recommended.smartDisclosure,
          fullPacket: !!flags.recommended.fullPacket,
          packetMode: flags.recommended.packetMode || 'school'
        };
      } else {
        options = {
          verifyContact: bodyOptions.verifyContact ?? bodyOptions.option_verify_contact ?? true,
          smartRoi: bodyOptions.smartRoi ?? bodyOptions.option_smart_roi ?? false,
          smartDisclosure: bodyOptions.smartDisclosure ?? bodyOptions.option_smart_disclosure ?? false,
          fullPacket: bodyOptions.fullPacket ?? bodyOptions.option_full_packet ?? false,
          packetMode: bodyOptions.packetMode || bodyOptions.packet_mode || 'school'
        };
      }

      if (!options.verifyContact && !options.smartRoi && !options.smartDisclosure && !options.fullPacket) {
        options.verifyContact = true;
        options.smartRoi = true;
      }

      try {
        const agencyId = Number(req.body?.agencyId || client.agency_id || 0);
        let renewal = await ClientRenewal.createRenewal({
          agencyId,
          clientId,
          options,
          actorUserId: userId
        });
        if (send) {
          renewal = await ClientRenewal.sendRenewal(renewal.id, { actorUserId: userId });
        } else {
          renewal = await ClientRenewal.ensureRenewalStepLinks(renewal.id, { actorUserId: userId });
        }
        results.push({
          clientId,
          ok: true,
          renewalId: renewal?.id || null,
          publicToken: renewal?.public_token || null,
          status: renewal?.status || null,
          options,
          renewalFlags: flags || null
        });
      } catch (e) {
        results.push({
          clientId,
          ok: false,
          error: e?.message || 'renewal_failed'
        });
      }
    }

    const okCount = results.filter((r) => r.ok).length;
    res.status(200).json({
      ok: true,
      sent: send,
      count: results.length,
      successCount: okCount,
      failureCount: results.length - okCount,
      results
    });
  } catch (e) {
    next(e);
  }
};

/**
 * Bulk ADD clients to a school year (does not switch/replace clients.school_year).
 * Prior year stays on the client; target year is added via client_school_years.
 * POST /api/clients/bulk/promote-school-year
 * body: { clientIds: number[], toSchoolYear?: string, resetDocs?: boolean, switchPrimary?: boolean }
 */
export const bulkPromoteSchoolYear = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const userRole = req.user.role;
    const roleNorm = String(userRole || '').toLowerCase();
    const canManage = roleNorm === 'super_admin' || roleNorm === 'admin' || roleNorm === 'support' || roleNorm === 'staff';
    if (!canManage) {
      return res.status(403).json({ error: { message: 'Only admin/staff can add clients to a school year' } });
    }

    const ids = Array.isArray(req.body?.clientIds) ? req.body.clientIds : [];
    const clientIds = ids.map((x) => parseInt(x, 10)).filter((n) => Number.isFinite(n) && n > 0);
    if (!clientIds.length) return res.status(400).json({ error: { message: 'clientIds is required' } });

    const toSchoolYear = normalizeSchoolYearLabel(req.body?.toSchoolYear || null);
    const resetDocs = req.body?.resetDocs === undefined ? true : !!req.body.resetDocs;
    const resetPaperworkStatusKey = String(req.body?.paperworkStatusKey || 'new_docs').trim().toLowerCase();
    // Escape hatch only — default is add (not switch).
    const switchPrimary = req.body?.switchPrimary === true || req.body?.switchPrimary === 'true';

    const placeholders = clientIds.map(() => '?').join(',');
    const [rows] = await pool.execute(
      `SELECT id, agency_id, school_year, grade, status
       FROM clients
       WHERE id IN (${placeholders})`,
      clientIds
    );

    let allowedAgencyIds = null;
    if (roleNorm !== 'super_admin') {
      const userAgencies = await User.getAgencies(userId);
      allowedAgencyIds = new Set((userAgencies || []).map((a) => Number(a?.id)).filter(Boolean));
    }

    const updated = [];
    const skipped = [];
    const newDocsPaperworkStatusIdByAgencyId = new Map();
    for (const r of rows || []) {
      const id = Number(r.id);
      if (!id) continue;
      if (allowedAgencyIds && !allowedAgencyIds.has(Number(r.agency_id))) {
        skipped.push({ id, reason: 'no_access' });
        continue;
      }
      if (String(r.status || '').toUpperCase() === 'ARCHIVED') {
        skipped.push({ id, reason: 'archived' });
        continue;
      }

      const nextYear = toSchoolYear || computeNextSchoolYearLabel(r.school_year || null);
      let added;
      try {
        added = await addClientToSchoolYear({
          clientId: id,
          agencyId: r.agency_id,
          fromSchoolYear: r.school_year,
          toSchoolYear: nextYear,
          currentGrade: r.grade,
          bumpGrade: true,
          source: 'bulk_add',
          actorUserId: userId
        });
      } catch (addErr) {
        skipped.push({ id, reason: addErr?.message || 'add_failed' });
        continue;
      }

      const patch = {};
      if (switchPrimary) {
        patch.school_year = nextYear;
        if (added?.grade != null) patch.grade = added.grade;
      }

      if (resetDocs) {
        const agencyId = Number(r.agency_id);
        if (agencyId) {
          if (!newDocsPaperworkStatusIdByAgencyId.has(agencyId)) {
            try {
              const [ps] = await pool.execute(
                `SELECT id
                 FROM paperwork_statuses
                 WHERE agency_id = ?
                   AND LOWER(status_key) = ?
                 LIMIT 1`,
                [agencyId, resetPaperworkStatusKey]
              );
              newDocsPaperworkStatusIdByAgencyId.set(agencyId, ps?.[0]?.id || null);
            } catch {
              newDocsPaperworkStatusIdByAgencyId.set(agencyId, null);
            }
          }
          const psId = newDocsPaperworkStatusIdByAgencyId.get(agencyId);
          if (psId) patch.paperwork_status_id = psId;
        }
        patch.paperwork_received_at = null;
        patch.paperwork_delivery_method_id = null;
        patch.doc_date = null;
        patch.roi_expires_at = null;
        patch.document_status = 'NONE';
      }

      if (Object.keys(patch).length) {
        await Client.update(id, patch, userId);
      }
      updated.push({
        id,
        school_year: r.school_year || null,
        added_school_year: nextYear,
        membership_grade: added?.grade ?? null,
        switched_primary: !!switchPrimary
      });
    }

    res.json({
      success: true,
      mode: switchPrimary ? 'switch_primary' : 'add_membership',
      updated,
      skipped,
      requested: clientIds.length,
      found: (rows || []).length
    });
  } catch (e) {
    next(e);
  }
};

/**
 * Rollover all clients in a scope to next school year.
 * POST /api/clients/bulk/rollover-school-year
 * body: { organizationId?: number, agencyId?: number, toSchoolYear?: string, confirm?: boolean, resetDocs?: boolean }
 */
export const rolloverSchoolYear = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const userRole = req.user.role;
    const roleNorm = String(userRole || '').toLowerCase();
    const canManage = roleNorm === 'super_admin' || roleNorm === 'admin' || roleNorm === 'support' || roleNorm === 'staff';
    if (!canManage) {
      return res.status(403).json({ error: { message: 'Only admin/staff can rollover clients' } });
    }

    const organizationId = req.body?.organizationId ? parseInt(req.body.organizationId, 10) : null;
    const agencyIdFromBody = req.body?.agencyId ? parseInt(req.body.agencyId, 10) : null;
    const toSchoolYear = normalizeSchoolYearLabel(req.body?.toSchoolYear || null);
    const resetDocs = req.body?.resetDocs === undefined ? true : !!req.body.resetDocs;
    const keepSchoolYear = req.body?.keepSchoolYear === true || req.body?.keepSchoolYear === 'true';
    const paperworkStatusKey = String(req.body?.paperworkStatusKey || 'new_docs').trim().toLowerCase();
    const confirm = !!req.body?.confirm;
    if (keepSchoolYear && !resetDocs) {
      return res.status(400).json({ error: { message: 'keepSchoolYear requires resetDocs=true' } });
    }

    // Access check: non-super_admin must have the agency in their org list.
    let allowedAgencyIds = null;
    if (roleNorm !== 'super_admin') {
      const userAgencies = await User.getAgencies(userId);
      allowedAgencyIds = new Set((userAgencies || []).map((a) => Number(a?.id)).filter(Boolean));
    }

    // Determine agency scope if provided; otherwise infer from org if possible.
    const scopedAgencyId = agencyIdFromBody || null;
    if (scopedAgencyId && allowedAgencyIds && !allowedAgencyIds.has(scopedAgencyId)) {
      return res.status(403).json({ error: { message: 'You do not have access to this agency' } });
    }

    // Preview eligible rows.
    const where = [];
    const vals = [];
    where.push(`status <> 'ARCHIVED'`);
    if (organizationId) {
      where.push('organization_id = ?');
      vals.push(organizationId);
    }
    if (scopedAgencyId) {
      where.push('agency_id = ?');
      vals.push(scopedAgencyId);
    } else if (allowedAgencyIds) {
      const ids = Array.from(allowedAgencyIds);
      if (ids.length) {
        where.push(`agency_id IN (${ids.map(() => '?').join(',')})`);
        vals.push(...ids);
      }
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const [cntRows] = await pool.execute(`SELECT COUNT(*) AS cnt FROM clients ${whereSql}`, vals);
    const cnt = Number(cntRows?.[0]?.cnt || 0);
    if (!confirm) {
      return res.json({
        dryRun: true,
        willUpdate: cnt,
        organizationId,
        agencyId: scopedAgencyId,
        toSchoolYear: keepSchoolYear ? '(docs only — no year add)' : (toSchoolYear || '(computed per client)'),
        mode: keepSchoolYear ? 'reset_docs' : 'add_membership',
        resetDocs,
        keepSchoolYear
      });
    }

    // Fetch ids (we reuse the existing bulkPromoteSchoolYear logic by chunking).
    const [idRows] = await pool.execute(`SELECT id FROM clients ${whereSql}`, vals);
    const idsToUpdate = (idRows || []).map((r) => Number(r.id)).filter(Boolean);
    const updated = [];
    const skipped = [];
    const chunkSize = 500;
    for (let i = 0; i < idsToUpdate.length; i += chunkSize) {
      const chunk = idsToUpdate.slice(i, i + chunkSize);
      // eslint-disable-next-line no-await-in-loop
      const resp = await new Promise((resolve, reject) => {
        // call handler directly without HTTP roundtrip
        // emulate req/res by calling underlying logic: easiest is to call bulkPromoteSchoolYear via function,
        // but it expects req/res; so we duplicate by invoking internal helper through a synthetic request.
        resolve({ chunk });
      });
      // We can't reuse without refactor; do per-client updates by calling Client.update via existing logic:
      // We'll do it simply here.
      // eslint-disable-next-line no-await-in-loop
      const placeholders = chunk.map(() => '?').join(',');
      // eslint-disable-next-line no-await-in-loop
      const [rows] = await pool.execute(
        `SELECT id, agency_id, school_year, grade, status FROM clients WHERE id IN (${placeholders})`,
        chunk
      );
      const newDocsPaperworkStatusIdByAgencyId = new Map();
      for (const r of rows || []) {
        const id = Number(r.id);
        if (!id) continue;
        const nextYear = toSchoolYear || computeNextSchoolYearLabel(r.school_year || null);
        // Default: ADD membership for next year; do not switch clients.school_year.
        // keepSchoolYear=true means reset-docs-only (no membership add).
        if (!keepSchoolYear) {
          try {
            await addClientToSchoolYear({
              clientId: id,
              agencyId: r.agency_id,
              fromSchoolYear: r.school_year,
              toSchoolYear: nextYear,
              currentGrade: r.grade,
              bumpGrade: true,
              source: 'rollover_add',
              actorUserId: userId
            });
          } catch (addErr) {
            skipped.push({ id, reason: addErr?.message || 'add_failed' });
            continue;
          }
        }
        const patch = {};
        if (resetDocs) {
          const aId = Number(r.agency_id);
          if (aId) {
            if (!newDocsPaperworkStatusIdByAgencyId.has(aId)) {
              try {
                const [ps] = await pool.execute(
                  `SELECT id FROM paperwork_statuses WHERE agency_id = ? AND LOWER(status_key) = ? LIMIT 1`,
                  [aId, paperworkStatusKey]
                );
                newDocsPaperworkStatusIdByAgencyId.set(aId, ps?.[0]?.id || null);
              } catch {
                newDocsPaperworkStatusIdByAgencyId.set(aId, null);
              }
            }
            const psId = newDocsPaperworkStatusIdByAgencyId.get(aId);
            if (psId) patch.paperwork_status_id = psId;
          }
          patch.paperwork_received_at = null;
          patch.paperwork_delivery_method_id = null;
          patch.doc_date = null;
          patch.roi_expires_at = null;
          patch.document_status = 'NONE';
        }
        if (Object.keys(patch).length) {
          await Client.update(id, patch, userId);
        }
        updated.push({
          id,
          school_year: r.school_year || null,
          added_school_year: keepSchoolYear ? null : nextYear
        });
      }
    }

    res.json({ success: true, updatedCount: updated.length, willUpdate: cnt, organizationId, agencyId: scopedAgencyId });
  } catch (e) {
    next(e);
  }
};

/**
 * Unarchive client (optionally update affiliation/provider)
 * POST /api/clients/:id/unarchive
 */
export const unarchiveClient = async (req, res, next) => {
  try {
    const { id } = req.params;
    const userId = req.user.id;
    const userRole = req.user.role;
    const clientId = parseInt(id, 10);

    // Permission: only admin/staff/support/super_admin can unarchive.
    const roleNorm = String(userRole || '').toLowerCase();
    const canUnarchive = roleNorm === 'super_admin' || roleNorm === 'admin' || roleNorm === 'support' || roleNorm === 'staff';
    if (!canUnarchive) {
      return res.status(403).json({ error: { message: 'Only admin/staff can unarchive clients' } });
    }

    const access = await ensureAgencyAccessToClient({ userId, role: roleNorm, clientId });
    if (!access.ok) {
      return res.status(access.status || 403).json({ error: { message: access.message || 'Access denied' } });
    }
    const currentClient = access.client;
    if (!currentClient) return res.status(404).json({ error: { message: 'Client not found' } });

    const isArchived = String(currentClient.status || '').toUpperCase() === 'ARCHIVED';
    if (!isArchived) {
      return res.status(400).json({ error: { message: 'Client is not archived' } });
    }

    const nextOrgId = req.body?.organization_id ? parseInt(req.body.organization_id, 10) : null;
    const nextProviderId = req.body?.provider_id === null ? null : (req.body?.provider_id ? parseInt(req.body.provider_id, 10) : undefined);

    return await withClientSchedulingLock([clientId], async () => {
      const [mergedSources] = await pool.execute(`SELECT to_value FROM client_status_history
        WHERE client_id=? AND field_changed='merged_into_client' ORDER BY id DESC LIMIT 1`, [clientId]);
      if (mergedSources.length) {
        return res.status(409).json({ error: { message: `This chart has already been merged. Open combined chart #${mergedSources[0].to_value}.` } });
      }

      // Unarchive + optional reassignment. Status stays PENDING_REVIEW for staff review.
      await Client.updateStatus(id, 'PENDING_REVIEW', userId, 'Unarchived');
      const postUnarchivePatch = { needs_full_packet_renewal: 1 };
      if (nextOrgId) postUnarchivePatch.organization_id = nextOrgId;
      if (nextProviderId !== undefined) postUnarchivePatch.provider_id = nextProviderId;
      await Client.update(id, postUnarchivePatch, userId);

      logClientAccess(req, clientId, 'client_unarchived').catch(() => {});
      const updated = await Client.findById(id, { includeSensitive: true });
      res.json(updated);
    });
  } catch (e) {
    next(e);
  }
};

async function clientForTermination(req, {allowTransitionHistory=false} = {}) {
    const { id } = req.params;
    const userId = req.user.id;
    const userRole = req.user.role;

    const currentClient = await Client.findById(id, { includeSensitive: true });
    if (!currentClient) throw Object.assign(new Error('Client not found'), { status: 404 });

    // Permission: support staff (admin/support/staff) OR provider assigned to this client
    const roleNorm = String(userRole || '').toLowerCase();
    const isSupportStaff = ['super_admin', 'admin', 'support', 'staff', 'clinical_practice_assistant'].includes(roleNorm);
    let isAssignedProvider = false;
    if (['provider', 'provider_plus', 'intern', 'intern_plus','supervisor'].includes(roleNorm)) {
      try {
        const [rows] = await pool.execute(
          `SELECT 1 FROM client_provider_assignments
           WHERE client_id = ? AND provider_user_id = ? AND is_active = TRUE LIMIT 1`,
          [parseInt(id, 10), userId]
        );
        isAssignedProvider = !!rows?.[0];
        if (!isAssignedProvider) {
          isAssignedProvider = await providerHasAssignedClientAccess({userId,clientId:id,client:currentClient});
        }
      } catch (e) {
        const msg = String(e?.message || '');
        if (!msg.includes("doesn't exist") && !msg.includes('ER_NO_SUCH_TABLE')) throw e;
        isAssignedProvider = parseInt(currentClient.provider_id || 0, 10) === parseInt(userId, 10);
      }
    }

    if (!isSupportStaff && !isAssignedProvider && allowTransitionHistory && ['provider','provider_plus','intern','intern_plus','supervisor'].includes(roleNorm)) {
      const [work]=await pool.execute("SELECT id FROM client_termination_workflows WHERE client_id=? AND agency_id=? AND provider_user_id=? UNION SELECT id FROM note_aid_work_queue_items WHERE client_id=? AND agency_id=? AND user_id=? AND note_kind='termination' LIMIT 1",[currentClient.id,currentClient.agency_id,userId,currentClient.id,currentClient.agency_id,userId]);
      isAssignedProvider=work.length>0;
    }
    if (!isSupportStaff && !isAssignedProvider) {
      throw Object.assign(new Error('Only support staff or the assigned provider can terminate a client.'), { status: 403 });
    }

    if (userRole !== 'super_admin') {
      const userAgencies = await User.getAgencies(userId);
      const userAgencyIds = (userAgencies || []).map((a) => a.id);
      if (!userAgencyIds.includes(currentClient.agency_id)) {
        throw Object.assign(new Error('You do not have access to this client'), { status: 403 });
      }
    }
    return currentClient;
}

export const getClientTerminationWorkflow = async (req,res,next) => {
  try {
    const client=await clientForTermination(req,{allowTransitionHistory:true});
    const context=await terminationWorkflowContext(client);
    logClientAccess(req,client.id,'view_termination_workflow').catch(()=>{});
    res.json({...context,canManageOthers:terminationStaff(req.user)});
  } catch(error) {
    if(error.status)return res.status(error.status).json({error:{message:error.message}});
    next(error);
  }
};
export const getClientTerminationWorkflowNote = async (req,res,next) => {
  try {
    const client=await clientForTermination(req,{allowTransitionHistory:true});
    const note=req.params.noteId
      ? await readCompletedTerminationNote({clientId:client.id,agencyId:client.agency_id,noteId:Number(req.params.noteId)})
      : await readTerminationWorkflowNote({clientId:client.id,agencyId:client.agency_id,workflowId:Number(req.params.workflowId)});
    logClientAccess(req,client.id,'view_termination_note').catch(()=>{});
    res.json(note);
  } catch(error) {
    if(error.status)return res.status(error.status).json({error:{message:error.message}});
    next(error);
  }
};
export const postClientTerminationWorkflow = async (req,res,next) => {
  try {
    const client=await clientForTermination(req,{allowTransitionHistory:true});
    const result=await initiateClientTermination({client,actor:req.user,input:req.body||{}});
    const updated=await Client.findById(client.id);
    const fields=['id','agency_id','organization_id','status','client_status_id','client_status_key','client_status_label','provider_id','provider_name','provider_ids','provider_day_pairs','service_day','updated_at'];
    logClientAccess(req,client.id,'client_provider_transition').catch(()=>{});
    res.json({...result,client:Object.fromEntries(fields.map(key=>[key,updated?.[key]??null]))});
  } catch(error) {
    if(error.status)return res.status(error.status).json({error:{message:error.message}});
    next(error);
  }
};

export const getClientClosureReview = async (req,res,next) => {
  try { const client=await clientForTermination(req); res.json({...await clientClosureReview(client),canMarkInactive:canMarkClientInactive(req.user.role)}); }
  catch(error) { if(error.status)return res.status(error.status).json({error:{message:error.message}});next(error); }
};

export const getClientTerminationProviders = async (req, res, next) => {
  try {
    const client = await clientForTermination(req);
    res.json({ providers: await listClientTerminationProviders(client) });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: { message: error.message } });
    next(error);
  }
};

export const getEnrollmentFollowup = async (req, res, next) => {
  try {
    const client = await clientForTermination(req);
    const context = await enrollmentFollowupContext(client);
    const { brand, senderIdentityId, ...publicContext } = context;
    const [[pending]] = await pool.execute("SELECT request_key,payload_json,state FROM client_enrollment_followups WHERE client_id=? AND state IN ('sending','sent','delivery_unknown','held') ORDER BY id DESC LIMIT 1", [client.id]);
    res.json({ ...publicContext, pendingFollowup: pending ? { requestKey: pending.request_key, state: pending.state, reviewed: typeof pending.payload_json === 'string' ? JSON.parse(pending.payload_json) : pending.payload_json } : null });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: { message: error.message } });
    next(error);
  }
};

export const previewEnrollmentFollowup = async (req, res, next) => {
  try {
    const client = await clientForTermination(req);
    const context = await enrollmentFollowupContext(client);
    res.json({ html: enrollmentFollowupPreview(context, req.body?.text), from: context.from, replyTo: context.replyTo });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: { message: error.message } });
    next(error);
  }
};

export const postEnrollmentFollowup = async (req, res, next) => {
  try {
    const client = await clientForTermination(req);
    if(!canMarkClientInactive(req.user.role))return res.status(403).json({error:{message:'Only administrators and support can change enrollment to inactive.'}});
    if(req.body?.disposition!=='waitlist'){const review=await validateClientClosureReview(req.body,client);req.body={...req.body,termination_note_required:review.termination_note_required,termination_note_not_required_reason:review.termination_note_not_required_reason,closureExistingNoteId:review.terminationNote?.id || null};}
    res.json(await sendEnrollmentFollowup({ client, actorUserId: req.user.id, body: req.body }));
  } catch (error) {
    if (error.status || error.followupSent) return res.status(error.status || 503).json({ error: { message: error.followupSent ? 'The email was sent. The status change still needs to finish. Retry this same action without editing the email; it will not be sent again.' : error.message, followupSent: !!error.followupSent, deliveryReview: !!error.deliveryReview } });
    next(error);
  }
};

export const reopenClientEnrollment = async (req, res, next) => {
  try {
    const client = await clientForTermination(req);
    const role = String(req.user.role).toLowerCase();
    if (!['super_admin', 'admin', 'support', 'staff', 'clinical_practice_assistant'].includes(role)) return res.status(403).json({ error: { message: 'Support staff access is required to reopen enrollment.' } });
    res.json(await reopenEnrollment({ clientId: client.id, agencyId: client.agency_id, actorUserId: req.user.id }));
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: { message: error.message } });
    next(error);
  }
};

export const reactivateClient = async(req,res,next)=>{
  try{
    if(!isBackofficeRole(req.user.role))return res.status(403).json({error:{message:'Support staff access is required to reactivate a client.'}});
    const client=await clientForTermination(req);
    const requestId=String(req.body?.requestId||'');
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId))return res.status(400).json({error:{message:'Refresh this action and try again.'}});
    const reason=String(req.body?.reason||'').trim();
    if(!reason||reason.length>1000)return res.status(400).json({error:{message:'Enter a reason for reactivating this client, within 1,000 characters.'}});
    const {reactivateClientForActivity}=await import('../services/clientReactivation.service.js');
    const result=await reactivateClientForActivity({clientId:client.id,agencyId:client.agency_id,trigger:'staff_reactivation',sourceId:`staff:${requestId}`,actorUserId:req.user.id,reason});
    const savedKey=String(client.client_status_key || '').toLowerCase();
    if (!result.reactivated && (String(client.status).toUpperCase()!=='ACTIVE' || client.compliance_archived_at
        || ['inactive','terminated','archived','dead','deceased'].includes(savedKey))) {
      return res.status(409).json({error:{message:result.reason==='activity_already_applied'
        ? 'This earlier reactivation was already processed. The client is inactive again; refresh and review a new action.'
        : 'Only real inactive client records can be reactivated. Retained demo or archived records require a separate review.'}});
    }
    res.json({...result,client:{
      id:client.id, agency_id:client.agency_id,
      status:result.status || client.status,
      client_status_id:result.clientStatusId ?? client.client_status_id,
      client_status_key:result.statusKey || client.client_status_key,
      client_status_label:result.statusLabel || (result.reactivated ? null : client.client_status_label),
      ...(result.reactivated ? {terminated_at:null, terminated_by_user_id:null} : {})
    }});
  }catch(error){if(error.status)return res.status(error.status).json({error:{message:error.message}});next(error);}
};

/** Terminate a client with optional reason, historical provider and effective date. */
export const terminateClient = (req,res,next) => closeClient(req,res,next,'terminate');
export const markClientInactive = (req,res,next) => closeClient(req,res,next,'inactive');
const closeClient = async (req, res, next, action) => {
  try {
    const { id } = req.params;
    const userId = req.user.id;
    if(action==='inactive' && !canMarkClientInactive(req.user.role)) return res.status(403).json({error:{message:'Only administrators and support can mark a client inactive. Providers must use Terminate client.'}});
    const currentClient = await clientForTermination(req);
    const review = await validateClientClosureReview(req.body,currentClient);
    const details = await clientTerminationDetails(req.body, currentClient);

    const terminatedStatusId = await getClientStatusIdByKey({
      agencyId: currentClient.agency_id,
      statusKey: action==='inactive' ? 'inactive' : 'terminated'
    });
    if (!terminatedStatusId) {
      return res.status(400).json({
        error: { message: 'Terminated status is not configured for this agency. Contact an administrator.' }
      });
    }

    const terminationReason = details.termination_reason;
    // Close active assignments atomically. The legacy workflow flag remains compatible with inactive roster queries.
    let updated;
    const {terminationJobId}=await withClientSchedulingLock([Number(id)],async()=>{
    const connection=await pool.getConnection();
    let terminationJobId;
    try {
      await connection.beginTransaction();
      const [[locked]]=await connection.execute('SELECT * FROM clients WHERE id=? AND agency_id=? FOR UPDATE',[id,currentClient.agency_id]);
      if(!locked)throw Object.assign(new Error('Client not found'),{status:404});
      await validateClientClosureReview(req.body,{...currentClient,...locked});
      await queueClientClosureNote(connection,{client:currentClient,actorUserId:userId,providerId:Number(req.body.termination_note_provider_id) || null,review});
      const saved = await Client.update(id, {
      client_status_id: terminatedStatusId,
      termination_note_required:review.termination_note_required,
      termination_note_not_required_reason:review.termination_note_not_required_reason,
      ...details,
      ...(currentClient.enrollment_followup_id ? { enrollment_followup_id: null } : {}),
      terminated_at: new Date(),
      terminated_by_user_id: userId,
      roi_expires_at: null
    }, userId, {executor:connection,hydrate:false});
      terminationJobId=saved?.terminationJobId;
      await connection.commit();
    } catch(error) { await connection.rollback();throw error; } finally {connection.release();}
    return {terminationJobId};
    });
    if(terminationJobId) { try {await (await import('../services/clientScheduleTermination.service.js')).processClientScheduleTermination(terminationJobId);} catch { /* Durable cleanup retries. */ } }
    updated=await Client.findById(id);

    await stampClientTerminationSchoolYear({
      clientId: id,
      agencyId: currentClient.agency_id,
      actorUserId: userId,
      effectiveDate: details.termination_effective_date
    }).catch(() => {});

    await ClientStatusHistory.create({
      client_id: parseInt(id, 10),
      changed_by_user_id: userId,
      field_changed: 'client_status_id',
      from_value: currentClient.client_status_id ? String(currentClient.client_status_id) : null,
      to_value: String(terminatedStatusId),
      note: [
        `Action: ${action==='inactive' ? 'Marked inactive' : 'Terminated; marked inactive'}`,
        `Termination note: ${review.terminationNote ? 'Already completed' : review.termination_note_required ? 'Required; queued for provider' : 'Not required: '+review.termination_note_not_required_reason}`,
        `Reason: ${terminationReason || 'Not recorded'}`,
        `Last provider: ${details.termination_last_provider_name || 'Not recorded'}`,
        `Termination date: ${details.termination_effective_date || 'Not recorded'}`
      ].join('\n')
    }).catch(() => {});

    // Roster closure, provider assignment history and slot reconciliation now
    // commit with Client.update. A cleanup failure cannot silently leave an
    // Active client or assigned provider behind after a successful termination.

    notifyClientTerminated({
      agencyId: currentClient.agency_id,
      schoolOrganizationId: currentClient.organization_id,
      clientId: parseInt(id, 10),
      clientNameOrIdentifier: updated.identifier_code || updated.full_name || updated.initials,
      terminationReason,
      closureKind:action,
      actorUserId: userId,
      providerUserId: currentClient.provider_id ? parseInt(currentClient.provider_id, 10) : null
    }).catch(() => {});

    logClientAccess(req, id, action==='inactive' ? 'client_marked_inactive' : 'client_terminated').catch(() => {});
    res.json(updated);
  } catch (e) {
    if (e.status) return res.status(e.status).json({ error: { message: e.message } });
    next(e);
  }
};

/**
 * Update client
 * PUT /api/clients/:id
 */
export const updateClient = async (req, res, next) => {
  try {
    if (['termination_note_required','termination_note_not_required_reason','terminated_at','terminated_by_user_id','termination_effective_date', 'termination_last_provider_id', 'termination_last_provider_name', 'enrollment_followup_id', 'enrollment_reopened_at', 'enrollment_reopened_source'].some(field => req.body?.[field] !== undefined)) {
      return res.status(400).json({ error: { message: 'Use the termination action to record termination details.' } });
    }
    const { id } = req.params;
    const userId = req.user.id;
    const userRole = req.user.role;

    if (['ARCHIVED','INACTIVE'].includes(String(req.body?.status || '').toUpperCase())) return res.status(canMarkClientInactive(userRole)?400:403).json({error:{message:'Use the reviewed Mark inactive action at the bottom of the client profile.'}});
    // Get current client
    const currentClient = await Client.findById(id);
    if (!currentClient) {
      return res.status(404).json({ error: { message: 'Client not found' } });
    }

    // Permission check
    if (userRole !== 'super_admin') {
      const userAgencies = await User.getAgencies(userId);
      const userAgencyIds = userAgencies.map(a => a.id);
      if (!userAgencyIds.includes(currentClient.agency_id)) {
        return res.status(403).json({ 
          error: { message: 'You do not have access to this client' } 
        });
      }
    }

    // School staff (role) cannot update clients (read-only). Admins/support/super_admin can.
    const roleLower = String(userRole || '').toLowerCase();
    if (roleLower === 'school_staff') {
      return res.status(403).json({
        error: { message: 'School staff cannot update clients' }
      });
    }

    if ((req.body.client_status_id !== undefined || req.body.status !== undefined) && !isBackofficeRole(userRole)) {
      return res.status(403).json({ error: { message: 'Backoffice access is required to change client status.' } });
    }

    const currentClientType = normalizeClientType(currentClient.client_type, 'basic_nonclinical');
    const requestedClientTypeRaw =
      req.body?.client_type === undefined || req.body?.client_type === null
        ? null
        : String(req.body.client_type).trim().toLowerCase();
    const requestedClientType = requestedClientTypeRaw ? normalizeClientType(requestedClientTypeRaw, '') : null;
    if (requestedClientTypeRaw && !CLIENT_TYPE_ORDER.includes(requestedClientType)) {
      return res.status(400).json({ error: { message: 'Invalid client_type. Allowed: basic_nonclinical, school, learning, clinical.' } });
    }
    if (requestedClientType && requestedClientType !== currentClientType) {
      const enabledTypes = await getAgencyEnabledClientTypes(currentClient.agency_id);
      if (!enabledTypes.has(requestedClientType)) {
        return res.status(400).json({
          error: {
            message: `client_type "${requestedClientType}" is not enabled for this agency. Enabled types: ${Array.from(enabledTypes).join(', ')}`
          }
        });
      }
      const transitionError = getClientTypeTransitionError({
        fromType: currentClientType,
        toType: requestedClientType, role: userRole
      });
      if (transitionError) {
        return res.status(400).json({ error: { message: transitionError } });
      }
      req.body.client_type_transitioned_at = new Date();
      req.body.client_type_transitioned_by_user_id = userId;
    }

    // Client identifier code (6-digit, permanent):
    // Use the existing update endpoint so the UI doesn't depend on a brand-new route.
    // - If missing/invalid: allow setting to a provided 6-digit code, or generating a new one.
    // - If already set: do not allow editing.
    const wantsGenerateCode =
      req.body?.generate_identifier_code === true ||
      String(req.body?.generate_identifier_code || '').toLowerCase() === 'true';
    const providedCode = normalizeSixDigitClientCode(req.body?.identifier_code);
    const currentCode = String(currentClient.identifier_code || '').trim();
    const currentCodeValid = /^\d{6}$/.test(currentCode);

    if (!currentCodeValid && (wantsGenerateCode || providedCode)) {
      const agencyId = parseInt(currentClient.agency_id, 10);
      const codeToSet = providedCode || (await generateUniqueSixDigitClientCode({ agencyId }));

      // Uniqueness within agency
      const [dupes] = await pool.execute(
        `SELECT id FROM clients WHERE agency_id = ? AND identifier_code = ? LIMIT 1`,
        [agencyId, codeToSet]
      );
      if (dupes?.[0]?.id) {
        return res.status(409).json({ error: { message: `Client code "${codeToSet}" already exists in this agency.` } });
      }

      // Set it in stone (only if still missing/invalid at write time)
      await pool.execute(
        `UPDATE clients
         SET identifier_code = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ?
           AND (identifier_code IS NULL OR identifier_code = '' OR identifier_code NOT REGEXP '^[0-9]{6}$')`,
        [codeToSet, parseInt(id, 10)]
      );
    }

    // If changing the client's primary organization (school/program/learning/clinical), validate the target org up front.
    // IMPORTANT: School Portal rosters are assignment-driven (client_organization_assignments), so we also
    // sync that table below when this field changes.
    const requestedOrgIdRaw = req.body?.organization_id;
    const requestedOrgId =
      requestedOrgIdRaw === null || requestedOrgIdRaw === '' || requestedOrgIdRaw === undefined
        ? null
        : parseInt(String(requestedOrgIdRaw), 10);
    const curOrgId = currentClient.organization_id ? parseInt(String(currentClient.organization_id), 10) : null;
    const wantsOrgChange = Number.isFinite(requestedOrgId) && requestedOrgId > 0 && requestedOrgId !== curOrgId;
    if (wantsOrgChange) {
      const org = await Agency.findById(requestedOrgId);
      if (!org) {
        return res.status(400).json({ error: { message: 'Selected organization not found' } });
      }
      const t = String(org.organization_type || 'agency').toLowerCase();
      if (!['school', 'program', 'learning', 'clinical', 'life_coach', 'consultant'].includes(t)) {
        return res.status(400).json({ error: { message: 'Clients can only be assigned to a school/program/learning/clinical/life_coach/consultant organization' } });
      }
      // Practitioner self-org: organization_id equals agency_id — always allowed.
      const isSelfPractitioner =
        (t === 'life_coach' || t === 'consultant') &&
        requestedOrgId === parseInt(currentClient.agency_id, 10);
      // Ensure org is linked to the client's agency for non-super-admins.
      if (!isSelfPractitioner && String(userRole || '').toLowerCase() !== 'super_admin') {
        const connection = await pool.getConnection();
        try {
          const linked = await isOrgLinkedToAgency({
            connection,
            agencyId: parseInt(currentClient.agency_id, 10),
            organizationId: requestedOrgId
          });
          if (!linked) {
            return res.status(400).json({ error: { message: 'Selected organization is not linked to this agency' } });
          }
        } finally {
          connection.release();
        }
      }
    }

    // When moving to terminated status: require termination_reason and set termination metadata
    if (req.body.client_status_id !== undefined && req.body.client_status_id !== null && req.body.client_status_id !== '') {
      const requestedStatusId = parseInt(req.body.client_status_id, 10);
      const [statusRows] = await pool.execute(
        `SELECT id, status_key, label FROM client_statuses WHERE agency_id = ?`,
        [currentClient.agency_id]
      );
      const newStatusRow = (statusRows || []).find((r) => parseInt(r?.id, 10) === requestedStatusId) || null;
      if (!newStatusRow) return res.status(400).json({error:{message:'Choose a status configured for this client’s agency.'}});
      const { clientStatusApplies } = await import('../../../frontend/src/utils/clientCareStatus.js');
      if (!clientStatusApplies(newStatusRow, currentClient)) {
        return res.status(400).json({ error: { message: 'Choose a status for this client’s care setting.' } });
      }
      const newKey = String(newStatusRow?.status_key || '').toLowerCase();
      const newLabel = String(newStatusRow?.label || '').toLowerCase();
      if(isClosureStatus(newStatusRow) && requestedStatusId!==Number(currentClient.client_status_id)) return res.status(400).json({error:{message:'Use Terminate client or Mark inactive at the bottom of the profile to review documentation and confirm.'}});
      const currentStatusId = parseInt(currentClient.client_status_id || 0, 10);
      const fallPendingKeys = new Set([
        'confirmation_pending',
        'unable_to_reach',
        'other_transfer',
        'continuation_unknown',
        'returning'
      ]);
      if (
        fallPendingKeys.has(newKey)
        && requestedStatusId !== currentStatusId
        && String(currentClient.client_type || '').toLowerCase() === 'school'
      ) {
        try {
          const { clientHasWeekdayAssignment, clientHasProvider } = await import(
            '../services/clientLifecycleStatus.service.js'
          );
          const { needsFallReassignmentClearance } = await import('../utils/fallReadiness.js');
          const { computeCurrentSchoolYearLabel } = await import('../utils/schoolYear.js');
          const hasWeekday = await clientHasWeekdayAssignment(parseInt(id, 10));
          const hasProvider = await clientHasProvider(parseInt(id, 10), currentClient);
          if (hasWeekday && hasProvider) {
            const year = computeCurrentSchoolYearLabel();
            const [dispRows] = await pool.execute(
              `SELECT fall_outcome, fall_completed_at, fall_remove_from_assignment, agency_cleared_at, agency_clearance_json
               FROM client_year_dispositions WHERE client_id = ? AND school_year = ? LIMIT 1`,
              [parseInt(id, 10), year]
            );
            const stillNeedsFallReassignment = needsFallReassignmentClearance({
              client: currentClient,
              disposition: dispRows?.[0] || null
            });
            if (!stillNeedsFallReassignment) {
              return res.status(409).json({error:{message:'This school assignment has already cleared the fall confirmation step. Its status was kept.'}});
            }
          }
        } catch {
          // best-effort only
        }
      }
      const isTerminated = newKey === 'terminated' || newLabel.includes('terminated');
      if (isTerminated) {
        const reason = String(req.body.termination_reason || '').trim();
        if (!reason) {
          return res.status(400).json({
            error: { message: 'A termination reason (comment) is required when moving a client to Terminated status.' }
          });
        }
        req.body.termination_reason = reason.slice(0, 2000);
        req.body.terminated_at = new Date();
        req.body.terminated_by_user_id = userId;
      }
      const isWaitlist = newKey === 'waitlist' || newLabel.includes('waitlist');
      const alreadyWaitlist = Number(currentClient.client_status_id) === requestedStatusId;
      if (isWaitlist && !alreadyWaitlist) {
        const wlReason = String(req.body.waitlist_reason || req.body.waitlistReason || '').trim();
        if (!wlReason) {
          return res.status(400).json({
            error: { message: 'A waitlist reason is required when moving a client to Waitlist status.' }
          });
        }
        const trimmedWlReason = wlReason.slice(0, 2000);
        req.body._resolvedWaitlistReason = trimmedWlReason;
        let intakeBag = {};
        try {
          intakeBag = typeof currentClient.agency_intake_json === 'string'
            ? JSON.parse(currentClient.agency_intake_json || '{}')
            : (currentClient.agency_intake_json || {});
        } catch {
          intakeBag = {};
        }
        req.body.agency_intake_json = JSON.stringify({
          ...intakeBag,
          waitlisted: true,
          waitlistReason: trimmedWlReason
        });
      }
    }

    // A later staff status decision supersedes reopening from older outreach.
    if (req.body.client_status_id !== undefined && currentClient.enrollment_followup_id) req.body.enrollment_followup_id = null;
    // Update client
    let updatedClient = await Client.update(id, req.body, userId);

    if (req.body.terminated_at && req.body.termination_reason) {
      await stampClientTerminationSchoolYear({
        clientId: id,
        agencyId: currentClient.agency_id,
        actorUserId: userId
      }).catch(() => {});
    }

    // Keep multi-org assignments in sync when the primary organization is changed via the client profile.
    // Without this, the profile can show the "new" school (clients.organization_id) while the School Portal
    // roster still shows the client under the "old" school (client_organization_assignments).
    if (wantsOrgChange) {
      try {
        const { setClientDefaultFromSchool } = await import('../services/officeBillingSites.service.js');
        await setClientDefaultFromSchool({
          agencyId: currentClient.agency_id,
          clientId: parseInt(String(id), 10),
          schoolOrganizationId: updatedClient.organization_id,
          actorUserId: userId
        });
      } catch {
        // Billing location follows the school when the location tables are available.
      }
      const clientId = parseInt(String(id), 10);
      const newOrgId = updatedClient.organization_id ? parseInt(String(updatedClient.organization_id), 10) : null;
      const oldOrgId = curOrgId;
      if (clientId && newOrgId && oldOrgId) {
        const dbName = process.env.DB_NAME || 'onboarding_stage';
        const hasTable = async (tableName) => {
          try {
            const [t] = await pool.execute(
              "SELECT TABLE_NAME FROM information_schema.tables WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? LIMIT 1",
              [dbName, tableName]
            );
            return (t || []).length > 0;
          } catch {
            return false;
          }
        };

        const hasAffTable = await hasTable('client_organization_assignments');
        const hasProviderAssignmentsTable = await hasTable('client_provider_assignments');

        if (hasAffTable || hasProviderAssignmentsTable) {
          const conn = await pool.getConnection();
          try {
            await conn.beginTransaction();

            // Move primary affiliation from old org -> new org.
            if (hasAffTable) {
              await conn.execute(
                `INSERT INTO client_organization_assignments (client_id, organization_id, is_active, is_primary)
                 VALUES (?, ?, FALSE, FALSE)
                 ON DUPLICATE KEY UPDATE is_active = FALSE, is_primary = FALSE, updated_at = CURRENT_TIMESTAMP`,
                [clientId, oldOrgId]
              );
              await conn.execute(
                `INSERT INTO client_organization_assignments (client_id, organization_id, is_primary, is_active)
                 VALUES (?, ?, TRUE, TRUE)
                 ON DUPLICATE KEY UPDATE is_active = TRUE, is_primary = TRUE`,
                [clientId, newOrgId]
              );
              // Ensure only one primary.
              await conn.execute(
                `UPDATE client_organization_assignments
                 SET is_primary = CASE WHEN organization_id = ? THEN TRUE ELSE FALSE END
                 WHERE client_id = ?`,
                [newOrgId, clientId]
              );
            }

            // Deactivate provider assignments tied to the old org (if present) and refund slots.
            if (hasProviderAssignmentsTable) {
              try {
                const [assignRows] = await conn.execute(
                  `SELECT id, provider_user_id, service_day
                   FROM client_provider_assignments
                   WHERE client_id = ? AND organization_id = ? AND is_active = TRUE
                   FOR UPDATE`,
                  [clientId, oldOrgId]
                );
                for (const a of assignRows || []) {
                  if (a?.provider_user_id && a?.service_day) {
                    // eslint-disable-next-line no-await-in-loop
                    await adjustProviderSlots(conn, {
                      providerUserId: a.provider_user_id,
                      schoolId: oldOrgId,
                      dayOfWeek: a.service_day,
                      delta: +1
                    });
                  }
                  // eslint-disable-next-line no-await-in-loop
                  await conn.execute(
                    `UPDATE client_provider_assignments
                     SET is_active = FALSE, updated_by_user_id = ?, updated_at = CURRENT_TIMESTAMP
                     WHERE id = ?`,
                    [userId, a.id]
                  );
                }
              } catch (e) {
                const msg = String(e?.message || '');
                const missing =
                  msg.includes("doesn't exist") ||
                  msg.includes('ER_NO_SUCH_TABLE') ||
                  msg.includes('Unknown column') ||
                  msg.includes('ER_BAD_FIELD_ERROR');
                if (!missing) throw e;
              }
            }

            await conn.commit();
          } catch {
            try { await conn.rollback(); } catch { /* ignore */ }
          } finally {
            conn.release();
          }
        }
      }
    }

    // If client_status_id changes:
    // - auto-archive for Dead/Terminated
    // - adjust provider slots only when status is "current"
    // This keeps availability aligned with "current" as the capacity-driving status.
    if (req.body.client_status_id !== undefined) {
      try {
        const agencyId = currentClient.agency_id;
        const [statusRows] = await pool.execute(
          `SELECT id, status_key, label FROM client_statuses WHERE agency_id = ?`,
          [agencyId]
        );
        const currentStatusId = (statusRows || []).find((r) => String(r?.status_key || '').toLowerCase() === 'current')?.id || null;
        const newStatusRow = (statusRows || []).find((r) => parseInt(r?.id, 10) === parseInt(updatedClient.client_status_id || 0, 10)) || null;
        const newKey = String(newStatusRow?.status_key || '').toLowerCase();
        const newLabel = String(newStatusRow?.label || '').toLowerCase();
        const rosterTerminationHandled = newKey === 'terminated' || newLabel.includes('terminated');
        const shouldArchive = rosterTerminationHandled || newKey === 'dead' || newLabel.includes('dead');

        // Waitlist tracking: if a client enters waitlist and doesn't have a start date yet,
        // set waitlist_started_at so we can compute days + rank in school rosters.
        // (Best-effort: column may not exist until migration 298.)
        if (newKey === 'waitlist') {
          try {
            await pool.execute(
              `UPDATE clients
               SET waitlist_started_at = COALESCE(waitlist_started_at, CURDATE())
               WHERE id = ?`,
              [parseInt(id, 10)]
            );
            // Keep updatedClient in sync for immediate response.
            updatedClient = await Client.findById(id);
          } catch {
            // ignore
          }
        }

        const oldWorkflowArchived = String(currentClient.status || '').toUpperCase() === 'ARCHIVED';
        const newWorkflowArchived = shouldArchive || String(updatedClient.status || '').toUpperCase() === 'ARCHIVED';

        const oldProviderId = currentClient.provider_id ? parseInt(currentClient.provider_id, 10) : null;
        const oldDay = currentClient.service_day ? String(currentClient.service_day) : null;
        const oldOrgId = currentClient.organization_id ? parseInt(currentClient.organization_id, 10) : null;

        const newProviderId = updatedClient.provider_id ? parseInt(updatedClient.provider_id, 10) : null;
        const newDay = updatedClient.service_day ? String(updatedClient.service_day) : null;
        const newOrgId = updatedClient.organization_id ? parseInt(updatedClient.organization_id, 10) : null;

        const oldWasCurrent = !!(currentStatusId && parseInt(currentClient.client_status_id || 0, 10) === parseInt(currentStatusId, 10));
        const newIsCurrent = !!(currentStatusId && parseInt(updatedClient.client_status_id || 0, 10) === parseInt(currentStatusId, 10));

        const oldConsumesSlot = !!(oldWasCurrent && !oldWorkflowArchived && oldProviderId && oldDay && oldOrgId);
        const newConsumesSlot = !!(newIsCurrent && !newWorkflowArchived && newProviderId && newDay && newOrgId);

        const assignmentSame =
          oldProviderId &&
          oldDay &&
          oldOrgId &&
          newProviderId &&
          newDay &&
          newOrgId &&
          oldProviderId === newProviderId &&
          oldDay === newDay &&
          oldOrgId === newOrgId;

        if (!rosterTerminationHandled && currentStatusId && (oldConsumesSlot || newConsumesSlot) && (!assignmentSame || oldConsumesSlot !== newConsumesSlot)) {
          const conn = await pool.getConnection();
          try {
            await conn.beginTransaction();

            if (oldConsumesSlot && (!newConsumesSlot || !assignmentSame)) {
              await adjustProviderSlots(conn, { providerUserId: oldProviderId, schoolId: oldOrgId, dayOfWeek: oldDay, delta: +1 });
            }

            if (newConsumesSlot && (!oldConsumesSlot || !assignmentSame)) {
              const take = await adjustProviderSlots(conn, {
                providerUserId: newProviderId,
                schoolId: newOrgId,
                dayOfWeek: newDay,
                delta: -1
              });
              if (!take.ok) {
                // Best-effort: do not block the update if capacity cannot be adjusted.
              }
            }

            await conn.commit();
          } catch {
            try { await conn.rollback(); } catch { /* ignore */ }
          } finally {
            conn.release();
          }
        }

        // Auto-archive after adjusting capacity (so we can release slots as needed).
        if (shouldArchive && String(updatedClient.status || '').toUpperCase() !== 'ARCHIVED') {
          try {
            updatedClient = await Client.update(id, { status: 'ARCHIVED' }, userId);
          } catch {
            // best-effort
          }
        }

        // Log client_status_id change to history (including termination reason when applicable)
        const oldStatusId = currentClient.client_status_id ? parseInt(currentClient.client_status_id, 10) : null;
        const newStatusId = parseInt(updatedClient.client_status_id || 0, 10);
        if (oldStatusId !== newStatusId) {
          const resolvedWaitlistReason = String(req.body._resolvedWaitlistReason || req.body.waitlist_reason || req.body.waitlistReason || '').trim() || null;
          const termNote = (newKey === 'terminated' || newLabel.includes('terminated'))
            ? (String(req.body.termination_reason || updatedClient.termination_reason || '').trim() || 'Terminated')
            : ((newKey === 'waitlist' || newLabel.includes('waitlist')) && resolvedWaitlistReason)
              ? `Waitlisted: ${resolvedWaitlistReason.slice(0, 500)}`
              : null;
          const statusChange=await ClientStatusHistory.create({
            client_id: parseInt(id, 10),
            changed_by_user_id: userId,
            field_changed: 'client_status_id',
            from_value: oldStatusId ? String(oldStatusId) : null,
            to_value: newStatusId ? String(newStatusId) : null,
            note: termNote
          }).catch(() => {});
          const {queueSchoolClientStatusEmails}=await import('../services/schoolClientStatusEmail.service.js');
          await queueSchoolClientStatusEmails(pool,{clientId:parseInt(id,10),actorUserId:userId,statusChangeId:statusChange?.id || null,waitlistReason:resolvedWaitlistReason});
        }

        if (!oldWasCurrent && newIsCurrent && newProviderId) {
          try {
            const OfficeAcceptance = await import('../services/officeClientAcceptance.service.js');
            if (OfficeAcceptance.isOfficeClientType(updatedClient.client_type)) {
              await OfficeAcceptance.recordMarkedCurrent({
                clientId: parseInt(id, 10),
                providerUserId: newProviderId,
              });
            }
          } catch (e) {
            console.warn('[updateClient] office acceptance current stamp failed:', e?.message || e);
          }
        }

        // When transitioning to terminated: auto-remove provider assignment, notify
        if (newKey === 'terminated' || newLabel.includes('terminated')) {
          const terminationReason = updatedClient.termination_reason || req.body.termination_reason || '';
          const providerUserIdForNotify = updatedClient.provider_id ? parseInt(updatedClient.provider_id, 10) : null;

          // Refund slots for any assignments not already refunded by the status-change block above, then deactivate
          try {
            const conn = await pool.getConnection();
            try {
              await conn.beginTransaction();
              const [assignRows] = await conn.execute(
                `SELECT id, organization_id, provider_user_id, service_day
                 FROM client_provider_assignments WHERE client_id = ? AND is_active = TRUE`,
                [parseInt(id, 10)]
              );
              const alreadyRefunded = oldProviderId && oldOrgId && oldDay;
              for (const a of assignRows || []) {
                const sameAsLegacy = alreadyRefunded && a.provider_user_id === oldProviderId && a.organization_id === oldOrgId && a.service_day === oldDay;
                if (!sameAsLegacy && a?.provider_user_id && a?.service_day && a?.organization_id) {
                  await adjustProviderSlots(conn, {
                    providerUserId: a.provider_user_id,
                    schoolId: a.organization_id,
                    dayOfWeek: a.service_day,
                    delta: +1
                  });
                }
                await conn.execute(
                  `UPDATE client_provider_assignments SET is_active = FALSE, updated_by_user_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
                  [userId, a.id]
                );
              }
              await conn.execute(
                `UPDATE clients
                 SET provider_id = NULL,
                     service_day = NULL,
                     roi_expires_at = NULL,
                     updated_by_user_id = ?
                 WHERE id = ?`,
                [userId, parseInt(id, 10)]
              );
              await conn.commit();
              updatedClient = await Client.findById(id);
            } catch (e) {
              try { await conn.rollback(); } catch { /* ignore */ }
            } finally {
              conn.release();
            }
          } catch {
            /* best-effort */
          }

          notifyClientTerminated({
            agencyId: currentClient.agency_id,
            schoolOrganizationId: updatedClient.organization_id || currentClient.organization_id,
            clientId: parseInt(id, 10),
            clientNameOrIdentifier: updatedClient.identifier_code || updatedClient.full_name || updatedClient.initials,
            terminationReason: String(terminationReason).trim(),
            actorUserId: userId,
            providerUserId: providerUserIdForNotify
          }).catch(() => {});
        }
      } catch {
        // best-effort: never block the update if slot adjustment fails
      }
    }

    // If paperwork status is set to "Completed" and paperwork_received_at isn't set, set it automatically.
    if (req.body.paperwork_status_id !== undefined) {
      try {
        const statusId = req.body.paperwork_status_id ? parseInt(req.body.paperwork_status_id, 10) : null;
        if (statusId) {
          const [rows] = await pool.execute(`SELECT status_key FROM paperwork_statuses WHERE id = ? LIMIT 1`, [statusId]);
          const isCompleted = String(rows[0]?.status_key || '').toLowerCase() === 'completed';
          if (isCompleted && !updatedClient.paperwork_received_at) {
            updatedClient = await Client.update(id, { paperwork_received_at: new Date() }, userId);
          }
        }
      } catch {
        // Best-effort only
      }
    }

    // Log changes to history (for status and provider changes, use specific methods)
    // For other fields, log here
    const changedFields = Object.keys(req.body).filter(key => 
      ['organization_id', 'agency_id', 'initials', 'submission_date', 'document_status', 'source', 'client_type'].includes(key)
    );

    for (const field of changedFields) {
      await ClientStatusHistory.create({
        client_id: id,
        changed_by_user_id: userId,
        field_changed: field,
        from_value: currentClient[field]?.toString() || null,
        to_value: req.body[field]?.toString() || null,
        note: `Updated ${field}`
      });
    }

    // Notifications: paperwork received
    try {
      const wasReceived = !!currentClient.paperwork_received_at;
      const nowReceived = !!updatedClient.paperwork_received_at;
      if (!wasReceived && nowReceived) {
        await notifyPaperworkReceived({
          agencyId: updatedClient.agency_id,
          schoolOrganizationId: updatedClient.organization_id,
          clientId: updatedClient.id,
          clientNameOrIdentifier: updatedClient.identifier_code || updatedClient.full_name || updatedClient.initials
        });
      }
    } catch {
      // ignore
    }

    const auditFields = ['client_status_id','status','full_name','initials','date_of_birth','gender','preferred_language','primary_parent_language','address_street','address_apt','address_city','address_state','address_zip','contact_phone','email','race','grade','agency_id','organization_id','client_type','source','submission_date','referral_date','insurance_type_id','paperwork_status_id','provider_id'];
    const updatedFields = auditFields.filter(field => Object.hasOwn(req.body, field)
      && String(currentClient[field] ?? '') !== String(updatedClient[field] ?? ''));
    await Promise.all((updatedFields.length ? updatedFields.map(field => 'client_updated_' + field) : ['client_updated'])
      .map(action => logClientAccess(req, id, action)));
    res.json(updatedClient);
  } catch (error) {
    console.error('Update client error:', error);
    next(error);
  }
};

/**
 * Graduate client type in sequence (school -> learning -> clinical)
 * POST /api/clients/:id/client-type
 */
export const graduateClientType = async (req, res, next) => {
  try {
    const clientId = parseInt(req.params.id, 10);
    if (!clientId) return res.status(400).json({ error: { message: 'Invalid client id' } });

    const role = String(req.user?.role || '').toLowerCase();
    if (!isBackofficeRole(role)) {
      return res.status(403).json({ error: { message: 'Only admin/staff/support/super_admin can graduate client types' } });
    }
    const superAdminOverrideDowngrade =
      role === 'super_admin' &&
      (
        req.body?.allow_downgrade_override === true
        || String(req.body?.allow_downgrade_override || '').toLowerCase() === 'true'
      );

    const targetClientType = normalizeClientType(req.body?.client_type, '');
    if (!CLIENT_TYPE_ORDER.includes(targetClientType)) {
      return res.status(400).json({ error: { message: 'Invalid client_type. Allowed: basic_nonclinical, school, learning, clinical.' } });
    }

    const access = await ensureAgencyAccessToClient({ userId: req.user.id, role: req.user.role, clientId });
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });

    const currentClient = access.client;
    const currentType = normalizeClientType(currentClient?.client_type, 'basic_nonclinical');
    const enabledTypes = await getAgencyEnabledClientTypes(currentClient?.agency_id);
    if (!enabledTypes.has(targetClientType)) {
      return res.status(400).json({
        error: {
          message: `client_type "${targetClientType}" is not enabled for this agency. Enabled types: ${Array.from(enabledTypes).join(', ')}`
        }
      });
    }
    const transitionError = getClientTypeTransitionError({ fromType: currentType, toType: targetClientType, role });
    const isDowngradeError = transitionError === 'Client type cannot be downgraded.';
    if (transitionError && !(superAdminOverrideDowngrade && isDowngradeError)) {
      return res.status(400).json({ error: { message: transitionError } });
    }
    if (targetClientType === currentType) {
      return res.json({ client: currentClient });
    }

    const reason = String(req.body?.reason || '').trim().slice(0, 500) || null;
    const historyNote = (() => {
      if (reason) return reason;
      if (superAdminOverrideDowngrade && CLIENT_TYPE_ORDER.indexOf(targetClientType) < CLIENT_TYPE_ORDER.indexOf(currentType)) {
        return `Super admin override: changed client type from ${currentType} to ${targetClientType}`;
      }
      return `Changed client type from ${currentType} to ${targetClientType}`;
    })();
    const updated = await Client.update(
      clientId,
      {
        client_type: targetClientType,
        client_type_transitioned_at: new Date(),
        client_type_transitioned_by_user_id: req.user.id
      },
      req.user.id
    );
    await ClientStatusHistory.create({
      client_id: clientId,
      changed_by_user_id: req.user.id,
      field_changed: 'client_type',
      from_value: currentType,
      to_value: targetClientType,
      note: historyNote
    });
    res.json({ client: updated });
  } catch (error) {
    next(error);
  }
};

/**
 * Update client status
 * PUT /api/clients/:id/status
 */
export const updateClientStatus = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { status, note } = req.body;
    const userId = req.user.id;
    const userRole = req.user.role;

    // Get current client
    const currentClient = await Client.findById(id);
    if (!currentClient) {
      return res.status(404).json({ error: { message: 'Client not found' } });
    }

    // Permission check
    if (userRole !== 'super_admin') {
      const userAgencies = await User.getAgencies(userId);
      const userAgencyIds = userAgencies.map(a => a.id);
      if (!userAgencyIds.includes(currentClient.agency_id)) {
        return res.status(403).json({ 
          error: { message: 'You do not have access to this client' } 
        });
      }
    }

    if (!isBackofficeRole(userRole)) {
      return res.status(403).json({ error: { message: 'Backoffice access is required to change client status.' } });
    }

    // Validate status
    const validStatuses = ['PENDING_REVIEW', 'ACTIVE', 'ON_HOLD', 'DECLINED', 'ARCHIVED', 'PACKET', 'SCREENER', 'RETURNING'];
    if (!validStatuses.includes(status)) {
      return res.status(400).json({ 
        error: { message: `Invalid status. Must be one of: ${validStatuses.join(', ')}` } 
      });
    }

    if (['ARCHIVED','INACTIVE'].includes(String(status || '').toUpperCase())) return res.status(canMarkClientInactive(userRole)?400:403).json({error:{message:'Use the reviewed Mark inactive action at the bottom of the client profile.'}});

    // Archive permission: only admin/staff/support/super_admin may archive.
    const roleNorm = String(userRole || '').toLowerCase();
    const canArchive = roleNorm === 'super_admin' || roleNorm === 'admin' || roleNorm === 'support' || roleNorm === 'staff';
    if (String(status || '').toUpperCase() === 'ARCHIVED' && !canArchive) {
      return res.status(403).json({ error: { message: 'Only admin/staff can archive clients' } });
    }

    // Update status with history logging
    const updatedClient = await Client.updateStatus(id, status, userId, note);

    // Best-effort: sync client_status_id to match workflow status
    try {
      const statusKeyMap = {
        PACKET: 'packet',
        SCREENER: 'screener',
        RETURNING: 'returning',
        PENDING_REVIEW: 'pending',
        ACTIVE: 'current',
        ON_HOLD: 'waitlist',
        DECLINED: 'declined',
        ARCHIVED: 'archived'
      };
      const statusKey = statusKeyMap[String(status || '').toUpperCase()] || null;
      if (statusKey && currentClient?.agency_id) {
        const csId = await getClientStatusIdByKey({
          agencyId: currentClient.agency_id,
          statusKey
        });
        if (csId) {
          await Client.update(id, { client_status_id: csId }, userId);
          if(Number(currentClient.client_status_id)!==Number(csId)){
            const statusChange=await ClientStatusHistory.create({client_id:parseInt(id,10),changed_by_user_id:userId,
              field_changed:'client_status_id',from_value:currentClient.client_status_id?String(currentClient.client_status_id):null,to_value:String(csId),note:note || 'Workflow status changed'});
            const {queueSchoolClientStatusEmails}=await import('../services/schoolClientStatusEmail.service.js');
            await queueSchoolClientStatusEmails(pool,{clientId:parseInt(id,10),actorUserId:userId,statusChangeId:statusChange?.id || null});
          }
        }
      }
    } catch {
      // best-effort only
    }

    logClientAccess(req, id, 'client_status_changed').catch(() => {});
    res.json(updatedClient);
  } catch (error) {
    console.error('Update client status error:', error);
    next(error);
  }
};

/**
 * Promote a Documentation Hub minimal client to current/active after chart setup completes.
 * POST /api/clients/:id/note-aid-setup-complete
 */
export const postNoteAidSetupComplete = async (req, res, next) => {
  try {
    const clientId = parseInt(req.params.id, 10);
    if (!clientId) return res.status(400).json({ error: { message: 'Invalid client id' } });

    const currentClient = await Client.findById(clientId);
    if (!currentClient) return res.status(404).json({ error: { message: 'Client not found' } });

    const userId = req.user.id;
    const userRole = String(req.user.role || '').toLowerCase();
    if (userRole !== 'super_admin') {
      const userAgencies = await User.getAgencies(userId);
      const userAgencyIds = (userAgencies || []).map((a) => a.id);
      if (!userAgencyIds.includes(currentClient.agency_id)) {
        return res.status(403).json({ error: { message: 'You do not have access to this client' } });
      }
    }

    const result = await promoteNoteAidClientAfterSetup({
      clientId,
      actorUserId: userId
    });
    logClientAccess(req, clientId, 'note_aid_setup_complete').catch(() => {});
    const client = await Client.findById(clientId);
    res.json({ ...result, client });
  } catch (error) {
    if (error?.status) {
      return res.status(error.status).json({ error: { message: error.message } });
    }
    console.error('Documentation Hub setup complete error:', error);
    next(error);
  }
};

/**
 * Claim unassigned Documentation Hub minimal clients (provider_id = created_by_user_id).
 * POST /api/clients/note-aid/claim-unassigned
 * Body/query: agencyId (optional), allCreators (admin/staff — default true for those roles)
 */
export const postNoteAidClaimUnassigned = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const userRole = String(req.user.role || '').toLowerCase();
    const agencyIdRaw = req.body?.agencyId ?? req.query?.agencyId ?? null;
    const agencyId = agencyIdRaw != null && agencyIdRaw !== '' ? Number(agencyIdRaw) : null;

    const canClaimAll =
      userRole === 'super_admin' ||
      userRole === 'admin' ||
      userRole === 'staff' ||
      userRole === 'support';
    const allCreators =
      canClaimAll &&
      (req.body?.allCreators === true ||
        req.body?.allCreators === '1' ||
        req.query?.allCreators === '1' ||
        req.body?.allCreators == null);

    if (userRole !== 'super_admin' && agencyId) {
      const userAgencies = await User.getAgencies(userId);
      const userAgencyIds = (userAgencies || []).map((a) => Number(a.id));
      if (!userAgencyIds.includes(Number(agencyId))) {
        return res.status(403).json({ error: { message: 'You do not have access to this agency' } });
      }
    }

    // Providers: only their own creates. Admins: agency-wide (or scoped) to each creator.
    if (!agencyId && userRole !== 'super_admin' && canClaimAll) {
      const userAgencies = await User.getAgencies(userId);
      const ids = (userAgencies || []).map((a) => Number(a.id)).filter(Boolean);
      let total = 0;
      const clients = [];
      for (const aid of ids) {
        const part = await backfillNoteAidProviderAssignments({
          agencyId: aid,
          actorUserId: userId,
          onlyMine: !allCreators
        });
        total += part.count || 0;
        clients.push(...(part.clients || []));
      }
      return res.json({ count: total, clients });
    }

    const result = await backfillNoteAidProviderAssignments({
      agencyId: agencyId || null,
      actorUserId: userId,
      onlyMine: !canClaimAll || !allCreators
    });
    res.json(result);
  } catch (error) {
    console.error('Documentation Hub claim unassigned error:', error);
    next(error);
  }
};

/**
 * Update client compliance checklist (operational)
 * PUT /api/clients/:id/compliance-checklist
 */
export const updateClientComplianceChecklist = async (req, res, next) => {
  try {
    const { id } = req.params;
    const clientId = parseInt(id, 10);
    if (!clientId) return res.status(400).json({ error: { message: 'Invalid client id' } });

    const userId = req.user.id;
    const userRole = req.user.role;

    const currentClient = await Client.findById(clientId, { includeSensitive: true });
    if (!currentClient) return res.status(404).json({ error: { message: 'Client not found' } });
    if (resolveEffectiveClientTypeForRules(currentClient) !== 'school') {
      return res.status(400).json({ error: { message: 'Compliance checklist is only available for school clients' } });
    }

    const checklistAccess = await resolveComplianceChecklistEditorAccess({
      userId,
      userRole,
      client: currentClient
    });
    if (!checklistAccess.allowed) {
      return res.status(403).json({ error: { message: 'You do not have permission to update this checklist' } });
    }

    // Validate user has access to the agency/org (unless super admin).
    if (userRole !== 'super_admin') {
      const userOrgs = await User.getAgencies(userId);
      const ids = (userOrgs || []).map((o) => o.id);
      const hasAgencyAccess = ids.includes(currentClient.agency_id);
      const hasOrgAccess = ids.includes(currentClient.organization_id);
      if (
        !hasAgencyAccess &&
        !hasOrgAccess &&
        !checklistAccess.isAssignedClinician &&
        !checklistAccess.isSupervisor
      ) {
        return res.status(403).json({ error: { message: 'Access denied' } });
      }
    }

    const parseDate = (v) => {
      if (v === null || v === undefined || v === '') return null;
      const s = String(v).trim();
      // Expect YYYY-MM-DD from <input type="date">
      if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
      return s;
    };

    const todayStr = (() => {
      const now = new Date();
      const yyyy = String(now.getFullYear());
      const mm = String(now.getMonth() + 1).padStart(2, '0');
      const dd = String(now.getDate()).padStart(2, '0');
      return `${yyyy}-${mm}-${dd}`;
    })();

    const parentsContactedAtProvided =
      req.body?.parentsContactedAt !== undefined &&
      req.body?.parentsContactedAt !== null &&
      String(req.body.parentsContactedAt).trim() !== '';
    const intakeAtProvided =
      req.body?.intakeAt !== undefined &&
      req.body?.intakeAt !== null &&
      String(req.body.intakeAt).trim() !== '';
    const firstServiceAtProvided =
      req.body?.firstServiceAt !== undefined &&
      req.body?.firstServiceAt !== null &&
      String(req.body.firstServiceAt).trim() !== '';
    const parentsContactedSuccessfulProvided =
      req.body?.parentsContactedSuccessful !== undefined &&
      req.body?.parentsContactedSuccessful !== null &&
      String(req.body.parentsContactedSuccessful).trim() !== '';
    const continuationServicesProvided = req.body?.continuationServices !== undefined;

    const parentsContactedAt = parseDate(req.body?.parentsContactedAt);
    const intakeAt = req.body?.intakeAt !== undefined ? parseDate(req.body.intakeAt) : undefined;
    const firstServiceAt = parseDate(req.body?.firstServiceAt);
    const pcs = req.body?.parentsContactedSuccessful;
    const parentsContactedSuccessful =
      pcs === null || pcs === undefined || pcs === ''
        ? null
        : (pcs === true || pcs === 'true' || pcs === 1 || pcs === '1');
    let continuationServices;
    try {
      continuationServices = normalizeContinuationServicesPayload(req.body?.continuationServices);
    } catch (validationError) {
      return res.status(400).json({ error: { message: validationError.message || 'Invalid Continuation of Services response' } });
    }

    // School portal sends only parentsContactedAt, parentsContactedSuccessful, firstServiceAt (no intakeAt).
    // Only update intake_at when explicitly provided so we preserve it from admin/other flows.
    const updateParts = [
      'parents_contacted_at = IF(?, ?, parents_contacted_at)',
      'parents_contacted_successful = IF(?, ?, parents_contacted_successful)',
      'first_service_at = IF(?, ?, first_service_at)',
      'checklist_updated_by_user_id = ?',
      'checklist_updated_at = CURRENT_TIMESTAMP'
    ];
    const updateValues = [
      req.body?.parentsContactedAt !== undefined, parentsContactedAt,
      req.body?.parentsContactedSuccessful !== undefined,
      parentsContactedSuccessful === null ? null : (parentsContactedSuccessful ? 1 : 0),
      req.body?.firstServiceAt !== undefined, firstServiceAt,
      userId
    ];
    if (intakeAtProvided) {
      updateParts.push('intake_at = ?');
      updateValues.push(intakeAt);
    }
    const baseUpdateParts = [...updateParts];
    const baseUpdateValues = [...updateValues];
    const hasContinuationField = continuationServices !== undefined;
    if (hasContinuationField) {
      updateParts.push('continuation_services_json = ?');
      updateValues.push(continuationServices === null ? null : JSON.stringify(continuationServices));
    }
    try {
      await pool.execute(
        `UPDATE clients SET ${updateParts.join(', ')} WHERE id = ?`,
        [...updateValues, clientId]
      );
    } catch (updateErr) {
      const msg = String(updateErr?.message || '');
      const isUnknownColumn =
        updateErr?.code === 'ER_BAD_FIELD_ERROR' ||
        msg.includes('Unknown column') ||
        msg.includes('continuation_services_json');
      if (!hasContinuationField || !isUnknownColumn) throw updateErr;
      // Column not migrated yet — retry without it so the rest of the checklist still saves.
      await pool.execute(
        `UPDATE clients SET ${baseUpdateParts.join(', ')} WHERE id = ?`,
        [...baseUpdateValues, clientId]
      );
    }

    // History entry (lightweight)
    try {
      await pool.execute(
        `INSERT INTO client_status_history (client_id, changed_by_user_id, field_changed, from_value, to_value, note)
         VALUES (?, ?, 'compliance_checklist', ?, ?, ?)`,
        [
          clientId,
          userId,
          null,
          JSON.stringify({ parentsContactedAt, parentsContactedSuccessful, intakeAt, firstServiceAt, continuationServices }),
          'Updated compliance checklist'
        ]
      );
    } catch {
      // ignore
    }

    if (continuationServices && typeof continuationServices === 'object') {
      try {
        await applyFallContinuationSideEffects({
          clientId,
          continuation: continuationServices,
          actorUserId: userId,
          schoolOrganizationId: currentClient.organization_id
        });
      } catch (sideErr) {
        console.error('[updateClientComplianceChecklist] fall continuation side effects failed', sideErr?.message || sideErr);
      }
    }

    // An explicitly recorded service this year uses the same confirmation path
    // for new and returning clients. Last year's dates never confirm this year.
    const { confirmChecklistServices } = await import('../services/clientServiceConfirmation.service.js');
    const lifecycleResult = await confirmChecklistServices({
      client: currentClient, firstServiceAt, actorUserId: userId
    });
    const currentStatusId = lifecycleResult?.statusId || null;

    const updated = await Client.findById(clientId, { includeSensitive: true });
    // Notifications: checklist updates for assigned providers (even if already current)
    try {
      const updatedStatusId = updated?.client_status_id ? parseInt(updated.client_status_id, 10) : null;
      const workflowStatus = String(updated?.status || '').toUpperCase();
      const isCurrentAfter = (currentStatusId && updatedStatusId === currentStatusId) || workflowStatus === 'ACTIVE';
      const checklistFieldsProvided =
        parentsContactedAtProvided ||
        parentsContactedSuccessfulProvided ||
        intakeAtProvided ||
        firstServiceAtProvided ||
        continuationServicesProvided;
      const checklistDatesPassed =
        (intakeAtProvided && intakeAt && intakeAt <= todayStr) ||
        (firstServiceAtProvided && firstServiceAt && firstServiceAt <= todayStr);
      if (checklistFieldsProvided && updated?.provider_id && (isCurrentAfter || checklistDatesPassed)) {
        notifyClientChecklistUpdated({
          agencyId: updated.agency_id,
          schoolOrganizationId: updated.organization_id,
          clientId: updated.id,
          providerUserId: updated.provider_id,
          clientNameOrIdentifier: updated.identifier_code || updated.full_name || updated.initials,
          serviceDay: updated.service_day || null,
          intakeAt: intakeAtProvided ? intakeAt : null,
          firstServiceAt: firstServiceAtProvided ? firstServiceAt : null,
          parentsContactedAt: parentsContactedAtProvided ? parentsContactedAt : null,
          parentsContactedSuccessful: parentsContactedSuccessfulProvided ? parentsContactedSuccessful : null,
          actorUserId: userId
        }).catch(() => {});
      }
    } catch {
      // ignore
    }

    logClientAccess(req, clientId, 'compliance_checklist_updated').catch(() => {});

    // Attach audit name for display (best-effort)
    let updatedByName = null;
    if (updated?.checklist_updated_by_user_id) {
      try {
        const u = await User.findById(updated.checklist_updated_by_user_id);
        if (u?.first_name || u?.last_name) updatedByName = `${u.first_name || ''} ${u.last_name || ''}`.trim();
      } catch {
        updatedByName = null;
      }
    }

    res.json({ ...updated, checklist_updated_by_name: updatedByName, serviceConfirmation: lifecycleResult });
  } catch (e) {
    next(e);
  }
};

/**
 * Assign provider to client
 * PUT /api/clients/:id/provider
 */
export const assignProvider = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { provider_id, service_day, note } = req.body;
    const alertInput = readClientAlertText(req.body);
    if (!alertInput.ok) return res.status(400).json({ error: { message: alertInput.error } });
    const userId = req.user.id;
    const userRole = req.user.role;

    // Permission check: agency-side admin/staff/support/super_admin can assign providers.
    // Providers may assign themselves (e.g. Documentation Hub todo import claiming an unassigned chart).
    const roleNorm = String(userRole || '').toLowerCase();
    const providerIdPreview = provider_id === null || provider_id === '' || provider_id === undefined
      ? null
      : parseInt(provider_id, 10);
    const canAssign =
      roleNorm === 'super_admin'
      || roleNorm === 'admin'
      || roleNorm === 'support'
      || roleNorm === 'staff'
      || (roleNorm === 'provider' && providerIdPreview === parseInt(userId, 10));
    if (!canAssign) {
      return res.status(403).json({ 
        error: { message: 'Only admin/staff can assign providers' } 
      });
    }

    const normalizedDay = service_day ? String(service_day).trim() : null;
    const allowedDays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
    if (normalizedDay && !allowedDays.includes(normalizedDay)) {
      return res.status(400).json({ error: { message: `Invalid service_day. Must be one of: ${allowedDays.join(', ')}` } });
    }

    const providerId = provider_id === null || provider_id === '' || provider_id === undefined ? null : parseInt(provider_id, 10);

    // Verify provider exists if provided
    if (providerId !== null) {
      const provider = await User.findById(providerId);
      if (!provider) {
        return res.status(404).json({ error: { message: 'Provider not found' } });
      }
    }

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();

      const [clientRows] = await connection.execute(
        `SELECT id, agency_id, provider_id, organization_id, service_day, client_status_id, client_type, status
         FROM clients
         WHERE id = ?
         LIMIT 1
         FOR UPDATE`,
        [parseInt(id, 10)]
      );
      const currentClient = clientRows[0];
      if (!currentClient) {
        await connection.rollback();
        return res.status(404).json({ error: { message: 'Client not found' } });
      }

      // Verify user has access to client's agency
      if (userRole !== 'super_admin') {
        const userAgencies = await User.getAgencies(userId);
        const userAgencyIds = userAgencies.map(a => a.id);
        if (!userAgencyIds.includes(currentClient.agency_id)) {
          await connection.rollback();
          return res.status(403).json({ error: { message: 'You do not have access to this client' } });
        }
      }

      const oldProviderId = currentClient.provider_id ? parseInt(currentClient.provider_id, 10) : null;
      const oldDay = currentClient.service_day ? String(currentClient.service_day) : null;
      if (providerId && providerId !== oldProviderId) {
        const { assertAssignableProvider } = await import('../services/clientAssignmentScope.service.js');
        await assertAssignableProvider({ clientId: id, providerUserId: providerId, agencyId:currentClient.agency_id }, connection);
        if (currentClient.client_type === 'learning') {
          throw Object.assign(new Error('Assign the provider to their service in Assignments.'),{status:409});
        }
        if (['clinical','school'].includes(currentClient.client_type)) {
          const {requireAssignmentService} = await import('../services/providerServiceOfferings.service.js');
          await requireAssignmentService(currentClient.agency_id,providerId,'counseling',connection);
        }
        const { assertNewProviderCoverageAdmission } = await import('../services/clientCoverageAdmission.service.js');
        await assertNewProviderCoverageAdmission(id, providerId, { db: connection });
      }
      const schoolId = parseInt(currentClient.organization_id, 10);
      const workflowArchived = String(currentClient.status || '').toUpperCase() === 'ARCHIVED';
      const [curStatusRows] = await connection.execute(
        `SELECT id FROM client_statuses WHERE agency_id = ? AND status_key = 'current' LIMIT 1`,
        [currentClient.agency_id]
      );
      const currentStatusId = curStatusRows?.[0]?.id || null;
      const clientStatusId = currentClient.client_status_id ? parseInt(currentClient.client_status_id, 10) : null;
      const oldConsumesSlot = !!(currentStatusId && clientStatusId === currentStatusId && oldProviderId && oldDay && !workflowArchived);

      // If changing provider while client has a day, require a day to be provided for slot safety.
      if (providerId !== null && oldDay && providerId !== oldProviderId && !normalizedDay) {
        await connection.rollback();
        return res.status(400).json({
          error: { message: 'service_day is required when changing provider for a client that already has a day assigned' }
        });
      }

      // Determine target day: provided value, or keep existing if not provided.
      const targetDay = normalizedDay !== null ? normalizedDay : oldDay;

      // Day must not be explicitly set without a provider
      if (normalizedDay && !providerId) {
        await connection.rollback();
        return res.status(400).json({ error: { message: 'Cannot assign a day without a provider' } });
      }

      // Slot adjustments only apply to CURRENT client status.
      const newConsumesSlot = !!(currentStatusId && clientStatusId === currentStatusId && providerId && targetDay && !workflowArchived);
      const sameAssignment = providerId === oldProviderId && targetDay === oldDay;

      if (oldConsumesSlot && (!sameAssignment || !newConsumesSlot)) {
        await adjustProviderSlots(connection, { providerUserId: oldProviderId, schoolId, dayOfWeek: oldDay, delta: +1 });
      }

      if (newConsumesSlot && (!sameAssignment || !oldConsumesSlot)) {
        let take = await adjustProviderSlots(connection, {
          providerUserId: providerId,
          schoolId,
          dayOfWeek: targetDay,
          delta: -1
        });
        if (!take.ok && String(take.reason || '').toLowerCase().includes('not scheduled')) {
          // Best-effort: auto-create a default schedule entry (08:00–15:00, 7 slots) then retry.
          // Also ensure the provider is affiliated to the school organization for portal/profile visibility.
          try {
            await connection.execute(
              `INSERT INTO user_agencies (user_id, agency_id)
               VALUES (?, ?)
               ON DUPLICATE KEY UPDATE user_id = user_id`,
              [providerId, schoolId]
            );
          } catch {
            // ignore (best-effort)
          }

          let currentCount = 0;
          if (currentStatusId) {
            try {
              const [cntRows] = await connection.execute(
                `SELECT COUNT(*) AS cnt
                 FROM client_provider_assignments cpa
                 JOIN clients c ON c.id = cpa.client_id
                 WHERE c.agency_id = ?
                   AND cpa.organization_id = ?
                   AND cpa.provider_user_id = ?
                   AND cpa.service_day = ?
                   AND cpa.is_active = TRUE
                   AND c.status <> 'ARCHIVED'
                   AND c.client_status_id = ?`,
                [currentClient.agency_id, schoolId, providerId, targetDay, currentStatusId]
              );
              currentCount = parseInt(String(cntRows?.[0]?.cnt ?? 0), 10) || 0;
            } catch (e) {
              const msg = String(e?.message || '');
              const missing = msg.includes("doesn't exist") || msg.includes('ER_NO_SUCH_TABLE');
              if (!missing) throw e;
              const [cntRows] = await connection.execute(
                `SELECT COUNT(*) AS cnt
                 FROM clients
                 WHERE agency_id = ?
                   AND organization_id = ?
                   AND provider_id = ?
                   AND service_day = ?
                   AND status <> 'ARCHIVED'
                   AND client_status_id = ?`,
                [currentClient.agency_id, schoolId, providerId, targetDay, currentStatusId]
              );
              currentCount = parseInt(String(cntRows?.[0]?.cnt ?? 0), 10) || 0;
            }
          }

          const slotsTotal = 7;
          const slotsAvailable = Math.max(0, slotsTotal - currentCount);
          await connection.execute(
            `INSERT INTO provider_school_assignments
              (provider_user_id, school_organization_id, day_of_week, slots_total, slots_available, start_time, end_time, is_active)
             VALUES (?, ?, ?, ?, ?, '08:00:00', '15:00:00', TRUE)
             ON DUPLICATE KEY UPDATE is_active = TRUE`,
            [providerId, schoolId, targetDay, slotsTotal, slotsAvailable]
          );
          enqueueD11ComplianceEnsure(providerId, {
            schoolOrganizationId: schoolId,
            actorUserId: req.user?.id,
          });
          take = await adjustProviderSlots(connection, {
            providerUserId: providerId,
            schoolId,
            dayOfWeek: targetDay,
            delta: -1
          });
        }
        if (!take.ok) {
          await connection.rollback();
          return res.status(400).json({ error: { message: take.reason } });
        }
      }

      // If provider cleared, clear day too.
      const finalProviderId = providerId;
      const finalDay = finalProviderId ? targetDay : null;
      const newConsumesSlotFinal = !!(currentStatusId && clientStatusId === currentStatusId && finalProviderId && finalDay);

      await connection.execute(
        `UPDATE clients
         SET provider_id = ?, service_day = ?, updated_by_user_id = ?, last_activity_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [finalProviderId, finalDay, userId, parseInt(id, 10)]
      );

      {
        const { afterLegacyProviderFieldsChanged } = await import(
          '../services/clientProviderAssignmentSync.service.js'
        );
        await afterLegacyProviderFieldsChanged(connection, {
          clientId: parseInt(id, 10),
          userId,
          providerUserId: finalProviderId,
          serviceDay: finalDay,
          isPrimary: true
        });
      }

      // History entries
      if (oldProviderId !== finalProviderId) {
        await connection.execute(
          `INSERT INTO client_status_history (client_id, changed_by_user_id, field_changed, from_value, to_value, note)
           VALUES (?, ?, 'provider_id', ?, ?, ?)`,
          [parseInt(id, 10), userId, oldProviderId ? String(oldProviderId) : null, finalProviderId ? String(finalProviderId) : null, note || null]
        );
        try {
          const OfficeAcceptance = await import('../services/officeClientAcceptance.service.js');
          await OfficeAcceptance.recordProviderAssignmentChange({
            connection,
            clientId: parseInt(id, 10),
            agencyId: currentClient.agency_id,
            clientType: currentClient.client_type,
            oldProviderUserId: oldProviderId,
            newProviderUserId: finalProviderId,
            actingUserId: userId,
          });
        } catch (e) {
          console.warn('[assignProvider] office acceptance tracking failed:', e?.message || e);
        }
      }
      if (oldDay !== finalDay) {
        await connection.execute(
          `INSERT INTO client_status_history (client_id, changed_by_user_id, field_changed, from_value, to_value, note)
           VALUES (?, ?, 'service_day', ?, ?, ?)`,
          [parseInt(id, 10), userId, oldDay || null, finalDay || null, note || null]
        );
      }

      if (alertInput.text && finalProviderId) {
        const assignmentId = await findProviderAssignmentId(connection, {
          clientId: parseInt(id, 10),
          organizationId: schoolId || null,
          providerUserId: finalProviderId,
          serviceDay: finalDay
        });
        await saveClientAlert(connection, {
          clientId: parseInt(id, 10),
          body: alertInput.text,
          createdByUserId: userId,
          assignmentId
        });
      }

      await connection.commit();

      // Soft Schedule day on assign → Scheduled; provider-only → reconcile Ready to Schedule when intake done.
      try {
        if (String(currentClient.client_type || '').toLowerCase() === 'school') {
          if (finalDay) {
            const { markClientScheduledFromPlacement } = await import('../services/clientLifecycleStatus.service.js');
            await markClientScheduledFromPlacement({ clientId: parseInt(id, 10), actorUserId: userId });
          } else if (finalProviderId) {
            const { reconcileSchoolClientStatus } = await import('../services/clientLifecycleStatus.service.js');
            await reconcileSchoolClientStatus({
              clientId: parseInt(id, 10),
              actorUserId: userId,
              note: 'Reconcile after provider assignment'
            });
          }
        }
      } catch (e) {
        console.warn('[assignProvider] lifecycle reconcile failed:', e?.message || e);
      }

      const updatedClient = await Client.findById(id);
      if (alertInput.text && finalProviderId) {
        try {
          await notifyAssigneeClientAlert({
            providerUserId: finalProviderId,
            clientId: updatedClient.id,
            clientName: updatedClient.full_name || updatedClient.initials,
            placeName: updatedClient.organization_name || updatedClient.school_name || '',
            serviceDay: updatedClient.service_day || null,
            agencyId: updatedClient.agency_id,
            actorUserId: userId,
            clientAlert: alertInput.text
          });
        } catch (e) {
          console.warn('[assignProvider] client alert notice failed:', e?.message || e);
        }
      }
      // Notifications: client is current and newly assigned a provider/day (slot-consuming)
      if (!oldConsumesSlot && newConsumesSlotFinal) {
        notifyClientBecameCurrent({
          agencyId: updatedClient.agency_id,
          schoolOrganizationId: updatedClient.organization_id,
          clientId: updatedClient.id,
          providerUserId: finalProviderId,
          clientNameOrIdentifier: updatedClient.identifier_code || updatedClient.full_name || updatedClient.initials,
          serviceDay: updatedClient.service_day || null,
          actorUserId: userId
        }).catch(() => {});
      }
      if (finalProviderId && oldProviderId !== finalProviderId) {
        try {
          const { syncDisclosureRequiredForProviderAssign } = await import('../services/smartDisclosure.service.js');
          await syncDisclosureRequiredForProviderAssign({
            clientId: parseInt(id, 10),
            providerUserId: finalProviderId
          });
        } catch {
          // best-effort
        }
      }
      res.json(updatedClient);
    } catch (error) {
      try { await connection.rollback(); } catch { /* ignore */ }
      throw error;
    } finally {
      connection.release();
    }
  } catch (error) {
    console.error('Assign provider error:', error);
    next(error);
  }
};

/**
 * Delete all bulk-imported clients for a given agency (leaves organizations/schools intact).
 * DELETE /api/clients/bulk-import?agencyId=123&confirm=true
 */
export const deleteBulkImportedClients = async (req, res, next) => {
  try {
    const userRole = req.user.role;
    if (!['super_admin', 'admin'].includes(userRole)) {
      return res.status(403).json({ error: { message: 'Only admins can delete bulk-imported clients' } });
    }

    const agencyId = parseInt(req.query.agencyId, 10);
    if (!agencyId) return res.status(400).json({ error: { message: 'agencyId is required' } });

    const confirm = String(req.query.confirm || '').toLowerCase() === 'true';
    if (!confirm) {
      const [rows] = await pool.execute(
        `SELECT COUNT(*) as cnt FROM clients WHERE agency_id = ? AND source = 'BULK_IMPORT'`,
        [agencyId]
      );
      return res.json({
        dryRun: true,
        agencyId,
        willDeleteClients: rows[0]?.cnt || 0,
        note: "Pass confirm=true to actually delete. This deletes clients only (schools/providers are not deleted)."
      });
    }

    const [result] = await pool.execute(
      `DELETE FROM clients WHERE agency_id = ? AND source = 'BULK_IMPORT'`,
      [agencyId]
    );

    res.json({
      success: true,
      agencyId,
      deletedClients: result.affectedRows || 0
    });
  } catch (e) {
    next(e);
  }
};

/**
 * Preview affiliated records before deleting a client.
 * GET /api/clients/:id/delete-preview
 */
export const getClientDeletePreviewHandler = async (req, res, next) => {
  try {
    const clientId = parseInt(req.params.id, 10);
    if (!clientId) return res.status(400).json({ error: { message: 'Invalid client id' } });

    const access = await ensureAgencyAccessToClient({ userId: req.user?.id, role: req.user?.role, clientId });
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });

    const preview = await getClientDeletePreview(clientId);
    if (!preview) return res.status(404).json({ error: { message: 'Client not found' } });
    res.json(preview);
  } catch (e) {
    next(e);
  }
};

/**
 * Bulk delete preview for clients.
 * POST /api/clients/bulk/delete-preview
 */
export const getBulkClientsDeletePreviewHandler = async (req, res, next) => {
  try {
    const rawIds = Array.isArray(req.body?.clientIds) ? req.body.clientIds : [];
    const clientIds = rawIds.map((id) => parseInt(id, 10)).filter((id) => Number.isFinite(id) && id > 0);
    if (!clientIds.length) {
      return res.status(400).json({ error: { message: 'No valid client IDs provided' } });
    }
    const preview = await getBulkClientsDeletePreview(clientIds);
    res.json(preview);
  } catch (e) {
    next(e);
  }
};

/**
 * Permanently delete Dev Fill clients (bulk).
 * POST /api/clients/bulk/delete-dev-fill
 */
export const bulkDeleteDevFillClients = async (req, res, next) => {
  try {
    const roleNorm = String(req.user?.role || '').toLowerCase();
    if (roleNorm !== 'admin' && roleNorm !== 'super_admin') {
      return res.status(403).json({ error: { message: 'Admin access required' } });
    }

    const rawIds = Array.isArray(req.body?.clientIds) ? req.body.clientIds : [];
    const clientIds = rawIds.map((id) => parseInt(id, 10)).filter((id) => Number.isFinite(id) && id > 0);
    if (!clientIds.length) {
      return res.status(400).json({ error: { message: 'No valid client IDs provided' } });
    }

    const deleteRelated = req.body?.deleteRelated === true || req.body?.confirmCascade === true;
    const preview = await getBulkClientsDeletePreview(clientIds);
    if (preview.requiresConfirmation && !deleteRelated) {
      return res.status(409).json({
        error: {
          message: 'Selected clients have affiliated guardians or related clients. Confirm to delete all related Dev Fill records.',
          code: 'AFFILIATED_DELETE_CONFIRMATION_REQUIRED',
          preview
        }
      });
    }

    const results = [];
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      for (const clientId of clientIds) {
        try {
          const access = await ensureAgencyAccessToClient({ userId: req.user?.id, role: req.user?.role, clientId });
          if (!access.ok) {
            results.push({ id: clientId, ok: false, error: access.message });
            continue;
          }
          const [rows] = await conn.execute(
            `SELECT id, created_via_dev_fill, compliance_archived_at FROM clients WHERE id = ? LIMIT 1`,
            [clientId]
          );
          const row = rows?.[0];
          if (!row) {
            results.push({ id: clientId, ok: false, error: 'Not found' });
            continue;
          }
          if (row.compliance_archived_at) {
            results.push({ id: clientId, ok: false, error: 'Compliance-archived clients cannot be permanently deleted' });
            continue;
          }
          if (Number(row.created_via_dev_fill) !== 1) {
            results.push({ id: clientId, ok: false, error: 'Only Dev Fill clients can be permanently deleted via this action' });
            continue;
          }
          if (deleteRelated) {
            const guardians = await getClientDeletePreview(clientId);
            for (const g of guardians?.guardians || []) {
              if (g.createdViaDevFill) {
                await conn.execute('DELETE FROM client_guardians WHERE guardian_user_id = ?', [g.id]);
                await conn.execute('DELETE FROM user_agencies WHERE user_id = ?', [g.id]);
                await conn.execute(
                  `DELETE FROM users WHERE id = ? AND role = 'client_guardian' AND created_via_dev_fill = 1`,
                  [g.id]
                );
              }
            }
          }
          const deleted = await permanentDeleteDevFillClient(conn, clientId);
          results.push({ id: clientId, ok: deleted, error: deleted ? null : 'Delete failed' });
        } catch (err) {
          results.push({ id: clientId, ok: false, error: err?.message || 'Unknown error' });
        }
      }
      await conn.commit();
    } catch (e) {
      try { await conn.rollback(); } catch { /* ignore */ }
      throw e;
    } finally {
      conn.release();
    }

    const allOk = results.every((r) => r.ok);
    res.status(allOk ? 200 : 207).json({ ok: allOk, results });
  } catch (e) {
    next(e);
  }
};

/**
 * Delete or permanently remove a client.
 * Dev Fill clients may be permanently deleted; real clients are compliance-archived.
 * DELETE /api/clients/:id
 */
export const deleteClient = async (req, res, next) => {
  try {
    const clientId = parseInt(req.params.id, 10);
    if (!clientId) return res.status(400).json({ error: { message: 'Invalid client id' } });

    const userId = req.user?.id;
    const role = req.user?.role;
    const roleNorm = String(role || '').toLowerCase();
    if (roleNorm !== 'admin' && roleNorm !== 'super_admin') {
      return res.status(403).json({ error: { message: 'Admin access required' } });
    }

    const access = await ensureAgencyAccessToClient({ userId, role, clientId });
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });

    const confirmCascade = req.query.confirmCascade === 'true' || req.body?.confirmCascade === true || req.body?.deleteRelated === true;
    const preview = await getClientDeletePreview(clientId);
    if (!preview) return res.status(404).json({ error: { message: 'Client not found' } });

    if (preview.client.complianceArchived) {
      return res.status(409).json({ error: { message: 'Compliance-archived clients cannot be permanently deleted.' } });
    }

    if (preview.requiresConfirmation && !confirmCascade) {
      return res.status(409).json({
        error: {
          message: 'This client has affiliated guardians or related clients. Confirm to delete or archive all related records.',
          code: 'AFFILIATED_DELETE_CONFIRMATION_REQUIRED',
          preview
        }
      });
    }

    if (preview.client.createdViaDevFill) {
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        if (confirmCascade) {
          for (const g of preview.guardians || []) {
            if (g.createdViaDevFill) {
              await conn.execute('DELETE FROM client_guardians WHERE guardian_user_id = ?', [g.id]);
              await conn.execute('DELETE FROM user_agencies WHERE user_id = ?', [g.id]);
              await conn.execute(
                `DELETE FROM users WHERE id = ? AND role = 'client_guardian' AND created_via_dev_fill = 1`,
                [g.id]
              );
            }
          }
          for (const c of preview.relatedClients || []) {
            if (c.createdViaDevFill && c.id !== clientId) {
              await permanentDeleteDevFillClient(conn, c.id);
            }
          }
        }
        const deleted = await permanentDeleteDevFillClient(conn, clientId);
        await conn.commit();
        return res.json({ ok: true, deleted, mode: 'permanent_dev_fill' });
      } catch (e) {
        try { await conn.rollback(); } catch { /* ignore */ }
        throw e;
      } finally {
        conn.release();
      }
    }

    if (confirmCascade) {
      for (const g of preview.guardians || []) {
        if (!g.complianceArchived && !g.createdViaDevFill) {
          await complianceArchiveGuardian({ guardianUserId: g.id, actorUserId: userId });
        }
      }
      for (const c of preview.relatedClients || []) {
        if (!c.complianceArchived && !c.createdViaDevFill && c.id !== clientId) {
          await complianceArchiveClient({ clientId: c.id, actorUserId: userId });
        }
      }
    }

    await complianceArchiveClient({
      clientId,
      actorUserId: userId,
      note: confirmCascade ? 'Compliance archive with affiliated records' : 'Compliance archive (deleted)'
    });
    res.json({ ok: true, deleted: false, mode: 'compliance_archive' });
  } catch (e) {
    next(e);
  }
};

/**
 * Get client status history
 * GET /api/clients/:id/history
 */
export const getClientHistory = async (req, res, next) => {
  try {
    const { id } = req.params;
    const userId = req.user.id;
    const userRole = req.user.role;

    // Get current client
    const currentClient = await Client.findById(id);
    if (!currentClient) {
      return res.status(404).json({ error: { message: 'Client not found' } });
    }

    // Permission check
    if (userRole !== 'super_admin') {
      const userAgencies = await User.getAgencies(userId);
      const userAgencyIds = userAgencies.map(a => a.id);
      const userOrganizationIds = userAgencies.map(a => a.id);
      
      const hasAgencyAccess = userAgencyIds.includes(currentClient.agency_id);
      const hasSchoolAccess = userOrganizationIds.includes(currentClient.organization_id);

      if (!hasAgencyAccess && !hasSchoolAccess) {
        return res.status(403).json({ 
          error: { message: 'You do not have access to this client' } 
        });
      }
    }

    const providerAccess = await ensureAssignedProviderClientAccess({
      userId,
      role: userRole,
      clientId: id,
      client: currentClient
    });
    if (!providerAccess.ok) {
      return res.status(providerAccess.status).json({ error: { message: providerAccess.message } });
    }

    const history = await ClientStatusHistory.findByClientId(id);
    res.json(history);
  } catch (error) {
    console.error('Get client history error:', error);
    next(error);
  }
};

const parseYmdDateOrNull = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const s = String(v).trim();
  // Expect YYYY-MM-DD from <input type="date">
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  return s;
};

/**
 * Get client paperwork/document status history (agency-only)
 * GET /api/clients/:id/paperwork-history
 */
export const getClientPaperworkHistory = async (req, res, next) => {
  try {
    const clientId = parseInt(req.params.id, 10);
    if (!clientId) return res.status(400).json({ error: { message: 'Invalid client id' } });

    const userId = req.user.id;
    const userRole = req.user.role;

    const client = await Client.findById(clientId, { includeSensitive: true });
    if (!client) return res.status(404).json({ error: { message: 'Client not found' } });

    // Only agency-side access (admin/staff/support/provider via agency); no school-only access.
    if (userRole !== 'super_admin') {
      const userOrgs = await User.getAgencies(userId);
      const ids = (userOrgs || []).map((o) => o.id);
      const hasAgencyAccess = ids.includes(client.agency_id);
      if (!hasAgencyAccess) {
        return res.status(403).json({ error: { message: 'You do not have access to this client' } });
      }
    }

    const providerAccess = await ensureAssignedProviderClientAccess({
      userId,
      role: userRole,
      clientId,
      client
    });
    if (!providerAccess.ok) {
      return res.status(providerAccess.status).json({ error: { message: providerAccess.message } });
    }

    // Best-effort: table may not exist yet in older environments.
    try {
      const [rows] = await pool.execute(
        `SELECT h.*,
                ps.label AS paperwork_status_label,
                ps.status_key AS paperwork_status_key,
                pdm.label AS paperwork_delivery_method_label,
                pdm.method_key AS paperwork_delivery_method_key,
                CONCAT(u.first_name, ' ', u.last_name) AS changed_by_name
         FROM client_paperwork_history h
         LEFT JOIN paperwork_statuses ps ON ps.id = h.paperwork_status_id
         LEFT JOIN paperwork_delivery_methods pdm ON pdm.id = h.paperwork_delivery_method_id
         LEFT JOIN users u ON u.id = h.changed_by_user_id
         WHERE h.client_id = ?
         ORDER BY h.effective_date DESC, h.id DESC
         LIMIT 500`,
        [clientId]
      );
      return res.json(rows || []);
    } catch (e) {
      const msg = String(e?.message || '');
      const missing = msg.includes("doesn't exist") || msg.includes('ER_NO_SUCH_TABLE');
      if (missing) return res.json([]);
      throw e;
    }
  } catch (e) {
    next(e);
  }
};

/**
 * Create a dated paperwork/document status entry (updates current client fields too).
 * POST /api/clients/:id/paperwork-history
 * body: { paperwork_status_id, paperwork_delivery_method_id?, effective_date, note? }
 */
export const createClientPaperworkHistory = async (req, res, next) => {
  try {
    const clientId = parseInt(req.params.id, 10);
    if (!clientId) return res.status(400).json({ error: { message: 'Invalid client id' } });

    const userId = req.user.id;
    const roleNorm = String(req.user.role || '').toLowerCase();
    const canWrite = roleNorm === 'super_admin' || roleNorm === 'admin' || roleNorm === 'support' || roleNorm === 'staff';
    if (!canWrite) {
      return res.status(403).json({ error: { message: 'Only admin/staff can update document status history' } });
    }

    const paperworkStatusIdRaw = req.body?.paperwork_status_id;
    const paperworkStatusId = paperworkStatusIdRaw === null || paperworkStatusIdRaw === '' || paperworkStatusIdRaw === undefined
      ? null
      : parseInt(paperworkStatusIdRaw, 10);
    if (!paperworkStatusId) {
      return res.status(400).json({ error: { message: 'paperwork_status_id is required' } });
    }

    const deliveryIdRaw = req.body?.paperwork_delivery_method_id;
    const paperworkDeliveryMethodId =
      deliveryIdRaw === null || deliveryIdRaw === '' || deliveryIdRaw === undefined ? null : parseInt(deliveryIdRaw, 10);

    const effectiveDate = parseYmdDateOrNull(req.body?.effective_date);
    if (!effectiveDate) {
      return res.status(400).json({ error: { message: 'effective_date is required (YYYY-MM-DD)' } });
    }

    const note = req.body?.note ? String(req.body.note).trim() : null;
    const roiExpiresAt = parseYmdDateOrNull(req.body?.roi_expires_at);

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();

      const [clientRows] = await connection.execute(
        `SELECT id, agency_id, organization_id, paperwork_status_id, paperwork_delivery_method_id, doc_date, paperwork_received_at
         FROM clients
         WHERE id = ?
         LIMIT 1
         FOR UPDATE`,
        [clientId]
      );
      const currentClient = clientRows?.[0] || null;
      if (!currentClient) {
        await connection.rollback();
        return res.status(404).json({ error: { message: 'Client not found' } });
      }

      // Access: must have agency access (unless super_admin).
      if (roleNorm !== 'super_admin') {
        const userOrgs = await User.getAgencies(userId);
        const ids = (userOrgs || []).map((o) => o.id);
        const hasAgencyAccess = ids.includes(currentClient.agency_id);
        if (!hasAgencyAccess) {
          await connection.rollback();
          return res.status(403).json({ error: { message: 'You do not have access to this client' } });
        }
      }

      // Validate paperwork status belongs to the client's agency.
      const [statusRows] = await connection.execute(
        `SELECT id, status_key FROM paperwork_statuses WHERE id = ? AND agency_id = ? LIMIT 1`,
        [paperworkStatusId, currentClient.agency_id]
      );
      const statusRow = statusRows?.[0] || null;
      if (!statusRow) {
        await connection.rollback();
        return res.status(400).json({ error: { message: 'Invalid paperwork_status_id for this client' } });
      }
      const statusKey = String(statusRow.status_key || '').toLowerCase();

      // ROI expiration: required when status is ROI.
      let nextRoiExpiresAt = null;
      if (statusKey === 'roi') {
        if (!roiExpiresAt) {
          await connection.rollback();
          return res.status(400).json({ error: { message: 'roi_expires_at is required when paperwork status is ROI (YYYY-MM-DD)' } });
        }
        nextRoiExpiresAt = roiExpiresAt;
      }

      // Validate delivery method belongs to the client's school/org, if provided.
      if (paperworkDeliveryMethodId) {
        const [deliveryRows] = await connection.execute(
          `SELECT id FROM paperwork_delivery_methods WHERE id = ? AND school_organization_id = ? LIMIT 1`,
          [paperworkDeliveryMethodId, currentClient.organization_id]
        );
        if (!deliveryRows?.[0]?.id) {
          await connection.rollback();
          return res.status(400).json({ error: { message: 'Invalid paperwork_delivery_method_id for this school' } });
        }
      }

      // Insert history row.
      await connection.execute(
        `INSERT INTO client_paperwork_history
          (client_id, paperwork_status_id, paperwork_delivery_method_id, effective_date, roi_expires_at, note, changed_by_user_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [clientId, paperworkStatusId, paperworkDeliveryMethodId, effectiveDate, nextRoiExpiresAt, note, userId]
      );

      // Update current fields on clients.
      const completed = statusKey === 'completed';
      const nextReceivedAt = completed && !currentClient.paperwork_received_at ? effectiveDate : undefined;

      // NOTE: doc_date is treated as "effective date of current paperwork status".
      const updates = [
        `paperwork_status_id = ?`,
        `paperwork_delivery_method_id = ?`,
        `doc_date = ?`,
        `roi_expires_at = ?`,
        `updated_by_user_id = ?`,
        `last_activity_at = CURRENT_TIMESTAMP`
      ];
      const values = [paperworkStatusId, paperworkDeliveryMethodId, effectiveDate, nextRoiExpiresAt, userId];
      if (nextReceivedAt !== undefined) {
        updates.push(`paperwork_received_at = ?`);
        values.push(nextReceivedAt);
      }
      values.push(clientId);

      await connection.execute(
        `UPDATE clients SET ${updates.join(', ')} WHERE id = ?`,
        values
      );

      if (statusKey === 'roi') {
        try {
          await connection.execute(
            `INSERT INTO client_paperwork_items
              (client_id, paperwork_status_id, is_needed, received_at, received_by_user_id)
             VALUES (?, ?, TRUE, NULL, NULL)
             ON DUPLICATE KEY UPDATE
               is_needed = VALUES(is_needed),
               received_at = VALUES(received_at),
               received_by_user_id = VALUES(received_by_user_id)`,
            [clientId, paperworkStatusId]
          );
        } catch (e) {
          const msg = String(e?.message || '');
          const missing = msg.includes("doesn't exist") || msg.includes('ER_NO_SUCH_TABLE');
          if (!missing) throw e;
        }
      }

      await connection.commit();

      // Return the latest client snapshot + history (best-effort).
      const updatedClient = await Client.findById(clientId, { includeSensitive: true });
      res.status(201).json({ ok: true, client: updatedClient });
    } catch (e) {
      try { await connection.rollback(); } catch { /* ignore */ }
      throw e;
    } finally {
      connection.release();
    }
  } catch (e) {
    next(e);
  }
};

/**
 * Get client notes
 * GET /api/clients/:id/notes
 */
export const getClientNotes = async (req, res, next) => {
  try {
    const { id } = req.params;
    const userId = req.user.id;
    const userRole = req.user.role;
    const roleNorm = String(userRole || '').toLowerCase();
    const isGuardian = roleNorm === 'client_guardian';
    let canViewInternalNotes = ['super_admin', 'admin', 'support', 'staff'].includes(roleNorm);

    // Get current client
    const currentClient = await Client.findById(id);
    if (!currentClient) {
      return res.status(404).json({ error: { message: 'Client not found' } });
    }

    if (roleNorm === 'school_staff' && !(await ClientSchoolStaffRoiAccess.schoolStaffHasActiveRoiAccess({
      clientId: currentClient.id,
      schoolOrganizationId: currentClient.organization_id,
      schoolStaffUserId: userId
    }))) {
      return res.status(403).json({ error: { message: 'Current ROI access required for client notes' } });
    }

    // Permission check
    let hasAgencyAccess = false;
    if (isGuardian) {
      const linkedClients = await ClientGuardian.listClientsForGuardian({ guardianUserId: userId });
      const linked = (linkedClients || []).some((entry) => Number(entry?.client_id) === Number(id));
      if (!linked) {
        return res.status(403).json({
          error: { message: 'Access denied. You are not linked to this client.' }
        });
      }
    } else if (userRole !== 'super_admin') {
      const access = await resolveClientRecordAccess({
        userId,
        role: userRole,
        clientId: id,
        client: currentClient
      });
      if (!access.ok) {
        return res.status(access.status).json({ error: { message: access.message } });
      }
      hasAgencyAccess = !!access.hasAgencyAccess || !!access.isAssignedClinician;
    } else {
      hasAgencyAccess = true;
    }

    const {canAccessHubClient}=await import('../services/hubPeopleAccess.service.js');
    const canViewContactEvents = !isGuardian
      && roleNorm !== 'school_staff'
      && await canAccessHubClient({userId,clientId:Number(id),agencyId:currentClient.agency_id});
    // Get notes (filtered by permission). Contact notes stay off the school and family views.
    const notes = await ClientNotes.findByClientId(id, {
      hasAgencyAccess: userRole === 'super_admin' ? true : hasAgencyAccess,
      canViewInternalNotes, canViewContactEvents
    });
    const visible = (notes || []).filter((note) => {
      if ((isGuardian || roleNorm === 'school_staff') && note?.is_internal_only) return false;
      if (isGuardian && String(note?.category || '').toLowerCase() === 'comment') return false;
      return true;
    });
    logClientAccess(req, parseInt(id, 10), 'view_client_notes').catch(() => {});
    res.json(visible);
  } catch (error) {
    console.error('Get client notes error:', error);
    next(error);
  }
};

/**
 * Get client admin note (single internal note shown on Overview).
 * GET /api/clients/:id/admin-note
 */
export const getClientAdminNote = async (req, res, next) => {
  try {
    const clientId = parseInt(req.params.id, 10);
    if (!clientId) return res.status(400).json({ error: { message: 'Invalid client id' } });

    const userId = req.user?.id;
    const roleNorm = String(req.user?.role || '').toLowerCase();
    const canViewInternalNotes = ['super_admin', 'admin', 'support', 'staff', 'supervisor'].includes(roleNorm);
    if (!canViewInternalNotes) {
      return res.status(403).json({ error: { message: 'Access denied' } });
    }

    const currentClient = await Client.findById(clientId);
    if (!currentClient) return res.status(404).json({ error: { message: 'Client not found' } });

    // Agency access (super admin can always view)
    let hasAgencyAccess = roleNorm === 'super_admin';
    if (!hasAgencyAccess) {
      const orgs = await User.getAgencies(userId);
      const ids = (orgs || []).map((o) => o.id);
      hasAgencyAccess = ids.includes(currentClient.agency_id);
      if (!hasAgencyAccess) return res.status(403).json({ error: { message: 'You do not have access to this client' } });
    }

    const notes = await ClientNotes.findByClientId(clientId, { hasAgencyAccess: true, canViewInternalNotes: true });
    const adminNote =
      (notes || []).find((n) => n && n.is_internal_only && String(n.category || '').toLowerCase() === 'administrative') ||
      (notes || []).find((n) => n && n.is_internal_only) ||
      null;

    res.json({ note: adminNote ? { id: adminNote.id, message: adminNote.message, updated_at: adminNote.updated_at, created_at: adminNote.created_at } : null });
  } catch (e) {
    next(e);
  }
};

/**
 * Upsert client admin note (single internal note shown on Overview).
 * PUT /api/clients/:id/admin-note
 * body: { message }
 */
export const upsertClientAdminNote = async (req, res, next) => {
  try {
    const clientId = parseInt(req.params.id, 10);
    if (!clientId) return res.status(400).json({ error: { message: 'Invalid client id' } });

    const message = String(req.body?.message || '').trim();
    if (!message) return res.status(400).json({ error: { message: 'Message is required' } });

    const userId = req.user?.id;
    const roleNorm = String(req.user?.role || '').toLowerCase();
    const canViewInternalNotes = ['super_admin', 'admin', 'support', 'staff', 'supervisor'].includes(roleNorm);
    if (!canViewInternalNotes) return res.status(403).json({ error: { message: 'Access denied' } });

    const currentClient = await Client.findById(clientId);
    if (!currentClient) return res.status(404).json({ error: { message: 'Client not found' } });

    if (roleNorm !== 'super_admin') {
      const orgs = await User.getAgencies(userId);
      const ids = (orgs || []).map((o) => o.id);
      const hasAgencyAccess = ids.includes(currentClient.agency_id);
      if (!hasAgencyAccess) return res.status(403).json({ error: { message: 'You do not have access to this client' } });
    }

    const notes = await ClientNotes.findByClientId(clientId, { hasAgencyAccess: true, canViewInternalNotes: true });
    const existing =
      (notes || []).find((n) => n && n.is_internal_only && String(n.category || '').toLowerCase() === 'administrative') ||
      (notes || []).find((n) => n && n.is_internal_only) ||
      null;

    let saved = null;
    if (existing?.id) {
      try {
        saved = await ClientNotes.update(existing.id, { message }, userId, roleNorm);
      } catch (e) {
        return res.status(403).json({ error: { message: e?.message || 'Unable to update admin note' } });
      }
    } else {
      saved = await ClientNotes.create(
        { client_id: clientId, author_id: userId, message, is_internal_only: true, category: 'administrative', urgency: 'low' },
        { hasAgencyAccess: true, canViewInternalNotes: true }
      );
    }

    logClientAccess(req, clientId, 'client_admin_note_updated').catch(() => {});
    res.status(201).json({ note: saved });
  } catch (e) {
    next(e);
  }
};

/**
 * Create client note
 * POST /api/clients/:id/notes
 */
export const createClientNote = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { message, is_internal_only = false, category = 'general', urgency = 'low' } = req.body;
    const userId = req.user.id;
    const userRole = req.user.role;
    const roleNorm = String(userRole || '').toLowerCase();
    if (roleNorm === 'client_guardian') {
      return res.status(403).json({ error: { message: 'Guardians cannot create client notes' } });
    }
    let canViewInternalNotes = ['super_admin', 'admin', 'support', 'staff'].includes(roleNorm);

    // Get current client
    const currentClient = await Client.findById(id);
    if (!currentClient) {
      return res.status(404).json({ error: { message: 'Client not found' } });
    }

    if (roleNorm === 'school_staff' && !(await ClientSchoolStaffRoiAccess.schoolStaffHasActiveRoiAccess({
      clientId: currentClient.id,
      schoolOrganizationId: currentClient.organization_id,
      schoolStaffUserId: userId
    }))) {
      return res.status(403).json({ error: { message: 'Current ROI access required for client notes' } });
    }

    // Permission check
    let hasAgencyAccess = false;
    if (userRole !== 'super_admin') {
      const userAgencies = await User.getAgencies(userId);
      const userAgencyIds = userAgencies.map(a => a.id);
      const userOrganizationIds = userAgencies.map(a => a.id);
      
      hasAgencyAccess = userAgencyIds.includes(currentClient.agency_id);
      const hasSchoolAccess = userOrganizationIds.includes(currentClient.organization_id);

      if (!hasAgencyAccess && !hasSchoolAccess) {
        return res.status(403).json({ 
          error: { message: 'You do not have access to this client' } 
        });
      }
    }

    const providerAccess = await ensureAssignedProviderClientAccess({
      userId,
      role: userRole,
      clientId: id,
      client: currentClient
    });
    if (!providerAccess.ok) {
      return res.status(providerAccess.status).json({ error: { message: providerAccess.message } });
    }

    const careNoteCategory={contact:'contact',misc:'general',consultation:'clinical'}[req.body?.meta?.note_form];
    if(careNoteCategory===String(category).toLowerCase() && ['provider','provider_plus','intern','intern_plus','supervisor','clinical_practice_assistant'].includes(roleNorm)
      && await canReadClientCareContext({userId,role:userRole,client:currentClient})) {canViewInternalNotes=true;hasAgencyAccess=true;}

    // Validate message
    if (!message || !message.trim()) {
      return res.status(400).json({ 
        error: { message: 'Message is required' } 
      });
    }

    const recordDate = chartRecordDate(req.body.record_date);
    // Create note (with permission validation in model)
    const note = await ClientNotes.create({
      client_id: id,
      author_id: userId,
      message: message.trim(),
      is_internal_only,
      category,
      urgency,
      record_date: recordDate
    }, {
      hasAgencyAccess: userRole === 'super_admin' ? true : hasAgencyAccess,
      canViewInternalNotes
    });
    logClientAccess(req, parseInt(id, 10), 'create_client_note').catch(() => {});

    let contactBilling = null;
    const meta = req.body?.meta && typeof req.body.meta === 'object' ? { ...req.body.meta, record_date: recordDate } : null;
    if (String(category || '').toLowerCase() === 'contact' && meta?.billing_enabled) {
      try {
        const { processContactNoteBillingMeta } = await import('../services/contactNoteBillability.service.js');
        contactBilling = await processContactNoteBillingMeta({
          agencyId: currentClient.agency_id,
          clientId: parseInt(id, 10),
          authorUserId: userId,
          noteMessage: message.trim(),
          meta
        });
        if (contactBilling?.claimReady && contactBilling.clinicalSessionId && contactBilling.clinicalNoteId) {
          try {
            const ClinicalClaim = (await import('../models/clinical/ClinicalClaim.model.js')).default;
            const [existing] = await (await import('../config/clinicalDatabase.js')).default.execute(
              `SELECT id FROM clinical_claims
               WHERE clinical_session_id = ? AND clinical_note_id = ?
                 AND UPPER(COALESCE(claim_status,'')) NOT IN ('VOID','CANCELLED','CANCELED')
                 AND COALESCE(is_deleted,0)=0
               LIMIT 1`,
              [contactBilling.clinicalSessionId, contactBilling.clinicalNoteId]
            );
            if (!existing?.[0]?.id) {
              const claim = await ClinicalClaim.create({
                clinicalSessionId: contactBilling.clinicalSessionId,
                agencyId: currentClient.agency_id,
                clientId: parseInt(id, 10),
                claimNumber: null,
                claimStatus: 'PENDING',
                amountCents: 0,
                currencyCode: 'USD',
                claimPayload: JSON.stringify({
                  source: 'contact_chart_note',
                  lines: [{
                    procedureCode: contactBilling.serviceCode || 'H0023',
                    units: 1,
                    chargeCents: 0
                  }]
                }),
                metadataJson: {
                  createdVia: 'contactNoteBillability',
                  contactClientNoteId: note?.id || null
                },
                createdByUserId: userId
              });
              try {
                const clinicalPool = (await import('../config/clinicalDatabase.js')).default;
                let placeOfService = null;
                try {
                  const { applyBillingClaimOverrides } = await import('../services/applyBillingClaimOverrides.service.js');
                  const ov = await applyBillingClaimOverrides({
                    agencyId: currentClient.agency_id,
                    clientId: parseInt(id, 10),
                    placeOfService: null
                  });
                  placeOfService = ov?.placeOfService || null;
                } catch { /* optional */ }
                await clinicalPool.execute(
                  `UPDATE clinical_claims SET
                     clinical_note_id = ?,
                     place_of_service = ?,
                     date_of_service = ?,
                     claim_lifecycle = 'draft'
                   WHERE id = ?`,
                  [contactBilling.clinicalNoteId, placeOfService, contactBilling.serviceDate, claim.id]
                );
                await clinicalPool.execute(
                  `INSERT INTO clinical_claim_lines
                   (clinical_claim_id, line_number, procedure_code, units, charge_cents, diagnosis_pointers, clinical_note_id, service_date)
                   VALUES (?, 1, ?, 1, 0, '1', ?, ?)`,
                  [claim.id, contactBilling.serviceCode || 'H0023', contactBilling.clinicalNoteId, contactBilling.serviceDate]
                );
              } catch (lineErr) {
                console.warn('[createClientNote] contact claim lines skipped', lineErr?.message || lineErr);
              }
              contactBilling.claimId = claim.id;
              contactBilling.claimCreated = true;
            } else {
              contactBilling.claimId = existing[0].id;
              contactBilling.claimCreated = false;
              contactBilling.alreadyExists = true;
            }
          } catch (claimErr) {
            console.warn('[createClientNote] contact claim draft failed', claimErr?.message || claimErr);
            contactBilling.claimError = claimErr?.message || String(claimErr);
          }
        }
      } catch (contactErr) {
        console.warn('[createClientNote] contact billing hook failed', contactErr?.message || contactErr);
      }
    }

    // Notify support staff (and assigned provider) about new note
    try {
      const { createNotificationAndDispatch } = await import('../services/notificationDispatcher.service.js');
      const pool = (await import('../config/database.js')).default;

      // Support staff in agency
      const [supportRows] = await pool.execute(
        `SELECT DISTINCT u.id
         FROM users u
         JOIN user_agencies ua ON u.id = ua.user_id
         WHERE ua.agency_id = ?
         AND u.role = 'support'
         AND (u.is_archived = FALSE OR u.is_archived IS NULL)`,
        [currentClient.agency_id]
      );
      const supportIds = supportRows.map((r) => r.id).filter((uid) => uid !== userId);

      const recipients = new Set(supportIds);
      // Do not notify providers for internal-only notes (they cannot view them).
      if (!is_internal_only && currentClient.provider_id && currentClient.provider_id !== userId) {
        recipients.add(currentClient.provider_id);
      }

      for (const rid of recipients) {
        await createNotificationAndDispatch(
          {
            type: 'client_note',
            severity: 'info',
            title: `Client update (${currentClient.initials})`,
            message: `New ${String(category || 'general').replace(/_/g, ' ')} note posted.`,
            userId: rid,
            agencyId: currentClient.agency_id,
            relatedEntityType: 'client',
            relatedEntityId: parseInt(id),
            actorUserId: userId
          },
          { context: { severity: 'info' } }
        );
      }
    } catch {
      // best-effort; do not block note creation
    }

    res.status(201).json(contactBilling ? { ...note, contactBilling } : note);
  } catch (error) {
    console.error('Create client note error:', error);
    if (error.message.includes('internal notes')) {
      return res.status(403).json({ error: { message: error.message } });
    }
    next(error);
  }
};

/**
 * Get client daily notes
 * GET /api/clients/:id/daily-notes
 * - note_date: all notes for that date (multi-author, with author_initials). Staff + guardians (read-only for linked clients).
 * - startDate/endDate: date range. Staff only.
 */
export const getClientDailyNotes = async (req, res, next) => {
  try {
    const clientId = parseInt(req.params.id, 10);
    if (!clientId) return res.status(400).json({ error: { message: 'Invalid client id' } });

    const currentClient = await Client.findById(clientId);
    if (!currentClient) return res.status(404).json({ error: { message: 'Client not found' } });

    const role = String(req.user?.role || '').toLowerCase();
    const isGuardian = role === 'client_guardian';

    if (isGuardian) {
      const ClientGuardian = (await import('../models/ClientGuardian.model.js')).default;
      const clients = await ClientGuardian.listClientsForGuardian({ guardianUserId: req.user.id });
      const linked = (clients || []).some((c) => Number(c?.client_id) === clientId);
      if (!linked) return res.status(403).json({ error: { message: 'Access denied. You are not linked to this client.' } });
    } else {
      const access = await ensureAgencyAccessToClient({ userId: req.user.id, role: req.user.role, clientId });
      if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });
    }

    const ClientDailyNote = (await import('../models/ClientDailyNote.model.js')).default;
    const { programId, startDate, endDate, note_date } = req.query;

    if (note_date) {
      const dateStr = String(note_date).slice(0, 10);
      const notes = await ClientDailyNote.findByClientAndDate(clientId, dateStr, {
        programId: programId ? parseInt(programId, 10) : null
      });
      return res.json({ note_date: dateStr, notes: notes || [], client_initials: currentClient?.initials || null });
    }

    if (isGuardian) return res.status(400).json({ error: { message: 'note_date is required for guardian access' } });

    const notes = await ClientDailyNote.findByClient(clientId, {
      programId: programId ? parseInt(programId, 10) : null,
      startDate: startDate || null,
      endDate: endDate || null
    });
    const withInitials = (notes || []).map((n) => {
      const fn = String(n?.author_first_name || '').trim();
      const ln = String(n?.author_last_name || '').trim();
      const initials = fn && ln ? `${fn[0]}${ln[0]}`.toUpperCase() : (fn ? fn[0] : ln ? ln[0] : '?').toUpperCase();
      return { ...n, author_initials: initials || '?' };
    });
    res.json(withInitials);
  } catch (e) {
    next(e);
  }
};

/**
 * Upsert client daily note
 * POST /api/clients/:id/daily-notes
 * Staff only. Guardians are read-only for daily notes.
 */
export const upsertClientDailyNote = async (req, res, next) => {
  try {
    const role = String(req.user?.role || '').toLowerCase();
    if (role === 'client_guardian') return res.status(403).json({ error: { message: 'Guardians cannot add daily notes' } });

    const clientId = parseInt(req.params.id, 10);
    if (!clientId) return res.status(400).json({ error: { message: 'Invalid client id' } });

    const currentClient = await Client.findById(clientId);
    if (!currentClient) return res.status(404).json({ error: { message: 'Client not found' } });

    const access = await ensureAgencyAccessToClient({ userId: req.user.id, role: req.user.role, clientId });
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });

    const { noteDate, message, programId } = req.body;
    if (!noteDate) return res.status(400).json({ error: { message: 'noteDate is required' } });

    const ClientDailyNote = (await import('../models/ClientDailyNote.model.js')).default;
    const note = await ClientDailyNote.upsert({
      clientId,
      authorId: req.user.id,
      programId: programId ? parseInt(programId, 10) : null,
      noteDate: String(noteDate).slice(0, 10),
      message: message.trim()
    });
    res.json(note);
  } catch (e) {
    next(e);
  }
};

/**
 * Log a client profile view (best-effort).
 * POST /api/clients/:id/log-view
 */
export const logClientProfileView = async (req, res, next) => {
  try {
    const clientId = parseInt(req.params.id, 10);
    if (!clientId) return res.status(400).json({ error: { message: 'Invalid client id' } });
    logClientAccess(req, clientId, 'profile_viewed').catch(() => {});
    res.status(204).end();
  } catch (e) {
    next(e);
  }
};

// Heuristic patterns for identifying clinical vs. demographic vs. administrative fields.
// These allow backfilling data from legacy submissions that predate the new step types.
const DEMO_KEY_PATTERN = /address|street|apt|city|state|zip|postal|gender|sex|ethnic|race|language|dob|birth|born/i;
const DEMO_LABEL_PATTERN = /address|street|apartment|city|state|zip|postal|gender|sex|ethnicity|race|language|date of birth|birthdate|born/i;
const DEMO_SKIP_LABEL_PATTERN = /guardian|parent|emergency|pickup|insurance|subscriber|school|grade|employer/i;

const CLINICAL_SKIP_LABEL_PATTERN = /insurance|member id|policy|subscriber|payer|medicaid|medicare|coverage|group|plan|billing|ssn|social security|address|street|city|state|zip|postal|phone|email|contact|relationship|guardian first|guardian last|client first|client last|full name|middle name|date of birth|birthdate|dob|grade|school|legal right|custodian|sms|text message|communication preference|apartment|apt/i;
const CLINICAL_SKIP_KEY_PATTERN = /legal|custodian|sms|text|communication|apartment|address|phone|email|relationship|client_first|client_last|guardian_first|guardian_last|first_name|last_name|firstname|lastname|dob|birth|grade|school|insurance|zip|city|state|street|postal/i;

// ── Explicit intake key maps ───────────────────────────────────────────────
// Keys match the exact field keys used in all intake form configurations.

const CLIENT_INTAKE_DEMO_KEYS = [
  ['client_first',  'First Name'],
  ['client_last',   'Last Name'],
  ['client_dob',    'Date of Birth'],
  ['client_sex',    'Sex / Gender'],
  ['client_grade',  'Grade'],
  ['client_street', 'Street Address'],
  ['client_apt',    'Apt / Unit'],
  ['client_city',   'City'],
  ['client_state',  'State'],
  ['client_zip',    'Zip Code'],
];

const GUARDIAN_INTAKE_KEYS = [
  ['guardian_address',    'Guardian Street Address'],
  ['guardian_apt',        'Guardian Apt / Unit'],
  ['guardian_city',       'Guardian City'],
  ['guardian_state',      'Guardian State'],
  ['guardian_zip',        'Guardian Zip Code'],
  ['guardian_email_pref', 'Guardian Email'],
  ['guardian_phone_pref', 'Guardian Phone'],
  ['emergency_contact',   'Emergency Contact'],
  ['additional_guardian', 'Additional Guardian'],
];

const TRAUMA_INTAKE_KEYS = [
  ['physical_abuse',      'Physical Abuse'],
  ['physical_when',       'Physical Abuse – When'],
  ['physical_followup',   'Physical Abuse – Details'],
  ['neglect',             'Neglect'],
  ['neglect_when',        'Neglect – When'],
  // Allow for a typo variant in older submissions
  ['neglect_additional',  'Neglect – Details'],
  ['neglect_additioanl',  'Neglect – Details (legacy)'],
  ['emotional_abuse',     'Emotional Abuse'],
  ['mental_when',         'Emotional Abuse – When'],
  ['mental_additional',   'Emotional Abuse – Details'],
];

const GOALS_INTAKE_KEYS = [
  ['gain',    'Goals / What They Hope to Gain from Counseling'],
  ['helpful', 'What Has Been Helpful'],
];

const ADDITIONAL_INTAKE_KEYS = [
  ['anything',  'Anything Else to Know'],
  ['allergies', 'Allergies / Medical Notes'],
];

// All explicitly-handled clinical keys — exclude from the generic catch-all.
const EXPLICIT_CLINICAL_KEYS = new Set([
  ...TRAUMA_INTAKE_KEYS.map(([k]) => k),
  ...GOALS_INTAKE_KEYS.map(([k]) => k),
  ...ADDITIONAL_INTAKE_KEYS.map(([k]) => k),
]);

// All explicitly-handled demographic keys — exclude from generic demo scan.
const EXPLICIT_DEMO_KEYS = new Set([
  ...CLIENT_INTAKE_DEMO_KEYS.map(([k]) => k),
  ...GUARDIAN_INTAKE_KEYS.map(([k]) => k),
]);

const hasVal = (v) => v !== null && v !== undefined && String(v).trim() !== '';
const normalizeLabel = (s) => String(s || '').trim();

/**
 * Tolerant parser for `intake_submissions.intake_data`. Depending on the
 * mysql2 driver mode the column comes back either as a JSON string or as an
 * already-parsed object. Calling `JSON.parse` on the latter throws, which
 * silently zeroed out the demographics/clinical extractors and made every
 * tab look empty even when the data was present. Always go through this.
 */
const parseIntakeData = (raw) => {
  if (raw === null || raw === undefined) return {};
  if (typeof raw === 'object') return raw;
  if (typeof raw !== 'string') return {};
  const trimmed = raw.trim();
  if (!trimmed) return {};
  try { return JSON.parse(trimmed); } catch { return {}; }
};

/**
 * Backward-compatible category inference for fields that don't carry an
 * explicit `category` (older intake_links saved before Phase 3). Returns
 * one of: 'demographic' | 'clinical' | 'consent' | 'profile' | 'guardian' | 'other'.
 *
 * Order of precedence: explicit category → step type → scope → key/label sniff.
 */
const inferCategory = (field, step = null) => {
  if (field?.category) return field.category;
  const stepType = String(step?.type || '').toLowerCase();
  if (stepType === 'demographics') return 'demographic';
  if (stepType === 'clinical_questions') return 'clinical';
  if (stepType === 'document') return 'consent';
  const scope = String(field?.scope || '').toLowerCase();
  if (scope === 'clinical') return 'clinical';
  if (scope === 'guardian') return 'guardian';
  if (scope === 'profile') return 'profile';
  const key = String(field?.key || '');
  const label = String(field?.label || '');
  if (/^psc[_-]?\d/i.test(key)) return 'clinical';
  const haystack = `${key} ${label}`.toLowerCase();
  if (/(dob|birth|gender|sex|ethnicity|race|address|street|apt|zip|city|state|grade|school|phone|email)/.test(haystack)) {
    return 'demographic';
  }
  if (/(guardian|parent|emergency contact|additional contact)/.test(haystack)) return 'guardian';
  return 'other';
};

/**
 * Build a (key → effectiveCategory) map for a list of intake_fields, using
 * the matching step from intake_steps (if available) for the `inferCategory`
 * fallback. This ensures legacy forms still route correctly.
 */
const buildEffectiveCategoryMap = (intakeFields = [], intakeSteps = []) => {
  const stepByFieldKey = new Map();
  for (const step of (Array.isArray(intakeSteps) ? intakeSteps : [])) {
    for (const f of (step?.fields || [])) {
      if (f?.key) stepByFieldKey.set(String(f.key), step);
    }
  }
  const out = new Map();
  for (const f of (Array.isArray(intakeFields) ? intakeFields : [])) {
    if (!f?.key) continue;
    out.set(String(f.key), inferCategory(f, stepByFieldKey.get(String(f.key)) || null));
  }
  return out;
};

/**
 * Extract all labeled fields from a submission, returning { key, label, value } for each non-empty answer.
 * Uses the link's intake_fields as the label source; also falls back to key as label.
 *
 * `scopedClientResponses` (optional): when provided, used as the per-client
 * response bag instead of `responses.clients[0]`. This is what makes the
 * helper safe to use for the second/third child on a multi-child submission.
 */
const extractLabeledFieldsFromSubmission = (submissionData, intakeFields = [], scopedClientResponses = null) => {
  const labelMap = new Map();
  for (const f of intakeFields) {
    if (f?.key) labelMap.set(String(f.key), { label: f.label || f.key, scope: f.scope || 'submission' });
  }

  const submissionBag = getSubmissionBag(submissionData);
  const guardianBag = getGuardianBag(submissionData);
  const clientsArr = getClientsArray(submissionData);

  const clientBag = scopedClientResponses && typeof scopedClientResponses === 'object'
    ? scopedClientResponses
    : (clientsArr[0] || {});

  const allResponses = {
    ...guardianBag,
    ...submissionBag,
    ...clientBag
  };

  // Internal/plumbing keys that never belong in the Additional Intake Responses
  // card — they're either structured payloads the UI can't flatten sensibly
  // (would render as "[object Object]") or transient per-step pickers the
  // parent won't want to see as a labeled answer.
  const SKIP_KEYS = new Set([
    'clinicalResponses',
    'demographicsInfo',
    'insuranceInfo',
    'communicationPreferences',
    'registrationSelections',
    'registrationSelectionsByStep',
    'registrationSelectionIdsByStep',
    'registrationParticipantByStep',
    'registrationHasAccount',
    'registrationClientMatch',
    'registration_has_account',
    'registration_client_match',
    'guardianWaiverIntake',
    'paymentInfo'
  ]);

  const isPlainObjectLike = (v) => {
    if (v == null) return false;
    if (Array.isArray(v)) return true;
    if (typeof v === 'object') return true;
    return false;
  };

  const result = [];
  for (const [key, value] of Object.entries(allResponses)) {
    if (SKIP_KEYS.has(key)) continue;
    if (!hasVal(value)) continue;
    // Complex values always stringify to "[object Object]" in the UI. We don't
    // want those polluting the Additional Intake Responses card.
    if (isPlainObjectLike(value)) continue;
    const meta = labelMap.get(key);
    result.push({
      key,
      label: normalizeLabel(meta?.label || key),
      scope: meta?.scope || 'submission',
      value: String(value).trim()
    });
  }
  return result;
};

/**
 * Tolerant PSC-17 key matcher. Accepts `psc_1` … `psc_17`, `psc-1`, `PSC1`,
 * `psc01`, etc. Returns the 1-based item number, or 0 if not a PSC key.
 */
const matchPscKey = (key) => {
  const m = String(key || '').match(/^psc[_-]?0*(\d{1,2})$/i);
  if (!m) return 0;
  const n = parseInt(m[1], 10);
  return n >= 1 && n <= 17 ? n : 0;
};

/**
 * Shape-tolerant readers. Depending on which intake flow wrote the row,
 * `intake_data` has appeared in two shapes historically:
 *
 *   A. Nested (canonical): { responses: { submission, clients[], guardian } }
 *   B. Flat (returned by some finalize paths):
 *        { submission, clients[], guardian }            (no `responses` wrapper)
 *
 * These helpers merge both into a single view so downstream extraction never
 * silently misses answers because of a structural mismatch. When both shapes
 * carry the same key the nested (A) copy wins, since that was the primary
 * write path during the transition.
 */
const getSubmissionBag = (submissionData) => {
  const nested = submissionData?.responses?.submission;
  const flat = submissionData?.submission;
  const base = (flat && typeof flat === 'object' && !Array.isArray(flat)) ? { ...flat } : {};
  if (nested && typeof nested === 'object' && !Array.isArray(nested)) Object.assign(base, nested);
  return base;
};

/**
 * When intake stored insurance only in encrypted intake_data (flat or nested),
 * copy primary carrier fields onto clients.* so Account → Documents & Insurance
 * and glance pills can show them. Never overwrites non-empty client columns.
 */
// Insurance migration is explicit and encrypted; reading a client must never
// copy one submission’s policy to every sibling or assign it to the first guardian.
const backfillClientInsuranceFromIntake = async () => false;
const getGuardianBag = (submissionData) => {
  const nested = submissionData?.responses?.guardian;
  const flat = submissionData?.guardian;
  const base = (flat && typeof flat === 'object' && !Array.isArray(flat)) ? { ...flat } : {};
  if (nested && typeof nested === 'object' && !Array.isArray(nested)) Object.assign(base, nested);
  return base;
};
const getClientsArray = (submissionData) => {
  const nested = submissionData?.responses?.clients;
  if (Array.isArray(nested) && nested.length) return nested;
  const flat = submissionData?.clients;
  if (Array.isArray(flat) && flat.length) return flat;
  return [];
};

/**
 * Find the responses object on a submission that corresponds to a given
 * client id. Falls back to the first client when no explicit match is found.
 * Submissions store an array `responses.clients[*]` whose order matches the
 * `intake_submission_clients` rows for the same submission. Reads tolerantly
 * from both the canonical nested shape and the flat shape (see shape notes
 * on `getSubmissionBag`).
 */
const pickClientResponseForId = ({ submissionData, clientIdsForSubmission, targetClientId }) => {
  const clients = getClientsArray(submissionData);
  if (!clients.length) return {};
  const ids = Array.isArray(clientIdsForSubmission) ? clientIdsForSubmission : [];
  const idx = ids.findIndex((cid) => parseInt(cid, 10) === parseInt(targetClientId, 10));
  if (idx >= 0 && clients[idx]) return clients[idx] || {};
  return clients[0] || {};
};

/**
 * Build a flat "all responses" object from a submission, scoped to the target
 * client. Order is guardian < submission < this client's per-child responses,
 * so per-child wins on conflicts.
 */
const buildScopedResponseBag = ({ submissionData, clientResponses }) => ({
  ...getGuardianBag(submissionData),
  ...getSubmissionBag(submissionData),
  ...(clientResponses || {})
});

/**
 * Score how clinical-rich a submission is, so we can prefer the submission
 * with the most usable clinical signal (instead of just "latest"). Used to
 * recover from cases where the latest submission was a thin re-submit.
 */
const countClinicalSignals = ({ submissionData, clientResponses, intakeFields }) => {
  const responses = buildScopedResponseBag({ submissionData, clientResponses });
  let count = 0;
  // PSC variants — scan all responses + submission + this client's bag.
  for (const key of Object.keys(responses || {})) {
    if (matchPscKey(key) && hasVal(responses[key])) count += 1;
  }
  // clinicalResponses bucket — check BOTH shapes (nested .responses.submission
  // and flat .submission), plus stash the bag under the top-level intake_data
  // envelope for defensive resilience.
  const submissionBag = getSubmissionBag(submissionData);
  const clinicalResponses = (submissionBag && typeof submissionBag.clinicalResponses === 'object'
    ? submissionBag.clinicalResponses
    : null)
    || (submissionData?.clinicalResponses && typeof submissionData.clinicalResponses === 'object'
      ? submissionData.clinicalResponses
      : {});
  for (const v of Object.values(clinicalResponses || {})) {
    if (hasVal(v)) count += 1;
  }
  // scope=clinical or category=clinical fields (use inferCategory for legacy)
  const scopedFields = (Array.isArray(intakeFields) ? intakeFields : []).filter(
    (f) => f?.key && (f.scope === 'clinical' || inferCategory(f) === 'clinical')
  );
  for (const f of scopedFields) {
    if (hasVal(responses[f.key])) count += 1;
  }
  // explicit clinical buckets
  for (const [k] of TRAUMA_INTAKE_KEYS) if (hasVal(responses[k])) count += 1;
  for (const [k] of GOALS_INTAKE_KEYS) if (hasVal(responses[k])) count += 1;
  for (const [k] of ADDITIONAL_INTAKE_KEYS) if (hasVal(responses[k])) count += 1;
  return count;
};

const TRAUMA_TEMPLATE_KEYS = TRAUMA_INTAKE_KEYS.filter(([key]) => key !== 'neglect_additioanl');

const CLINICAL_QUESTIONS_SECTION_TITLE = 'Clinical Questions';

async function loadAgencyClinicalFieldDefs(agencyId) {
  const fieldsByKey = new Map();
  const aid = parseInt(agencyId, 10);
  if (!aid) return fieldsByKey;

  const addField = (field, sectionTitle = CLINICAL_QUESTIONS_SECTION_TITLE) => {
    const key = String(field?.key || '').trim();
    if (!key || fieldsByKey.has(key)) return;
    fieldsByKey.set(key, {
      key,
      label: String(field?.label || key).trim() || key,
      type: String(field?.type || 'text').trim() || 'text',
      sectionTitle
    });
  };

  try {
    for (const templateType of ['clinical', 'clinical_template']) {
      const templates = await AgencyIntakeFieldTemplate.listByAgency(aid, templateType);
      for (const tmpl of templates || []) {
        if (tmpl?.is_active === false || tmpl?.is_active === 0) continue;
        const sectionTitle = String(tmpl?.name || CLINICAL_QUESTIONS_SECTION_TITLE).trim() || CLINICAL_QUESTIONS_SECTION_TITLE;
        for (const field of (tmpl?.fields_json || [])) addField(field, sectionTitle);
      }
    }
  } catch {
    // best-effort
  }

  try {
    const [linkRows] = await pool.execute(
      `SELECT intake_steps, intake_fields
       FROM intake_links
       WHERE organization_id = ? AND is_active = 1
       ORDER BY updated_at DESC, id DESC
       LIMIT 25`,
      [aid]
    );
    for (const row of linkRows || []) {
      let steps = [];
      let intakeFields = [];
      try { steps = JSON.parse(row.intake_steps || '[]') || []; } catch { steps = []; }
      try { intakeFields = JSON.parse(row.intake_fields || '[]') || []; } catch { intakeFields = []; }
      for (const step of steps) {
        if (String(step?.type || '').toLowerCase() !== 'clinical_questions') continue;
        const sectionTitle = String(step?.label || CLINICAL_QUESTIONS_SECTION_TITLE).trim() || CLINICAL_QUESTIONS_SECTION_TITLE;
        for (const field of (step?.fields || [])) addField(field, sectionTitle);
      }
      for (const field of intakeFields) {
        const scope = String(field?.scope || '').toLowerCase();
        const category = String(field?.category || inferCategory(field)).toLowerCase();
        if (scope === 'clinical' || category === 'clinical') {
          addField(field, CLINICAL_QUESTIONS_SECTION_TITLE);
        }
      }
    }
  } catch {
    // best-effort
  }

  return fieldsByKey;
}

function buildStandardClinicalTemplateSections() {
  return [
    {
      title: 'Trauma / Abuse History',
      fields: TRAUMA_TEMPLATE_KEYS.map(([key, label]) => ({ key, label, value: '' }))
    },
    {
      title: 'Counseling Goals',
      fields: GOALS_INTAKE_KEYS.map(([key, label]) => ({ key, label, value: '' }))
    },
    {
      title: 'Additional Notes & Medical',
      fields: ADDITIONAL_INTAKE_KEYS.map(([key, label]) => ({ key, label, value: '' }))
    }
  ];
}

function mergeClinicalSectionsWithTemplate({ sections, templateFieldDefs, includeStandardSections = true }) {
  const valueByKey = new Map();
  for (const section of sections || []) {
    for (const field of (section?.fields || [])) {
      if (field?.key && hasVal(field.value)) valueByKey.set(String(field.key), String(field.value).trim());
    }
  }

  const resultSections = (sections || []).map((section) => ({
    ...section,
    fields: (section?.fields || []).map((field) => ({
      ...field,
      value: hasVal(field?.value) ? String(field.value).trim() : (valueByKey.get(String(field.key)) || '')
    }))
  }));
  const sectionByTitle = new Map(resultSections.map((section) => [section.title, section]));

  if (includeStandardSections) {
    for (const templateSection of buildStandardClinicalTemplateSections()) {
      const existing = sectionByTitle.get(templateSection.title);
      if (existing) {
        const existingKeys = new Set((existing.fields || []).map((f) => f.key));
        for (const field of templateSection.fields) {
          if (existingKeys.has(field.key)) continue;
          existing.fields.push({
            ...field,
            value: valueByKey.get(field.key) || ''
          });
        }
      } else {
        const mergedSection = {
          title: templateSection.title,
          fields: templateSection.fields.map((field) => ({
            ...field,
            value: valueByKey.get(field.key) || ''
          }))
        };
        resultSections.push(mergedSection);
        sectionByTitle.set(mergedSection.title, mergedSection);
      }
    }
  }

  const templateFields = Array.from((templateFieldDefs || new Map()).values()).map((def) => ({
    key: def.key,
    label: def.label,
    type: def.type,
    value: valueByKey.get(def.key) || ''
  }));

  if (templateFields.length) {
    const grouped = new Map();
    for (const def of (templateFieldDefs || new Map()).values()) {
      const title = def.sectionTitle || CLINICAL_QUESTIONS_SECTION_TITLE;
      if (!grouped.has(title)) grouped.set(title, []);
      grouped.get(title).push({
        key: def.key,
        label: def.label,
        type: def.type,
        value: valueByKey.get(def.key) || ''
      });
    }
    for (const [title, fields] of grouped.entries()) {
      const existing = sectionByTitle.get(title);
      if (existing) {
        const existingKeys = new Set((existing.fields || []).map((f) => f.key));
        for (const field of fields) {
          if (existingKeys.has(field.key)) continue;
          existing.fields.push(field);
        }
      } else {
        const mergedSection = { title, fields };
        resultSections.unshift(mergedSection);
        sectionByTitle.set(title, mergedSection);
      }
    }
  }

  return resultSections.filter((section) => section.sourceReviewRequired === true || (section.fields || []).length > 0);
}

function isClinicalLikeClientType(clientType) {
  const t = String(clientType || '').toLowerCase();
  return t === 'clinical' || t === 'learning' || t === 'school';
}

function canEditClinicalResponsesRole(userRole) {
  return ['super_admin', 'admin', 'support', 'staff'].includes(String(userRole || '').toLowerCase());
}

const EXPLICIT_SUBMISSION_CLINICAL_KEYS = new Set([
  ...TRAUMA_INTAKE_KEYS.map(([key]) => key),
  ...GOALS_INTAKE_KEYS.map(([key]) => key),
  ...ADDITIONAL_INTAKE_KEYS.map(([key]) => key)
]);

function applyClinicalUpdatesToIntakeData(intakeData, updates = {}) {
  const data = parseIntakeData(intakeData);
  const next = (data && typeof data === 'object') ? { ...data } : {};
  if (!next.responses || typeof next.responses !== 'object') next.responses = {};

  const submission = {
    ...(next.responses.submission && typeof next.responses.submission === 'object' ? next.responses.submission : {})
  };
  const clinicalResponses = {
    ...(submission.clinicalResponses && typeof submission.clinicalResponses === 'object' ? submission.clinicalResponses : {})
  };

  for (const [rawKey, rawValue] of Object.entries(updates || {})) {
    const key = String(rawKey || '').trim();
    if (!key) continue;
    const value = rawValue === null || rawValue === undefined ? '' : String(rawValue);
    if (EXPLICIT_SUBMISSION_CLINICAL_KEYS.has(key) || /^psc[_-]?\d/i.test(key)) {
      submission[key] = value;
    } else {
      clinicalResponses[key] = value;
    }
  }
  submission.clinicalResponses = clinicalResponses;
  next.responses.submission = submission;

  const clients = Array.isArray(next.responses.clients) ? [...next.responses.clients] : [];
  if (!clients.length) clients.push({});
  const clientBag = { ...(clients[0] && typeof clients[0] === 'object' ? clients[0] : {}) };
  for (const [rawKey, rawValue] of Object.entries(updates || {})) {
    const key = String(rawKey || '').trim();
    if (!key) continue;
    clientBag[key] = rawValue === null || rawValue === undefined ? '' : String(rawValue);
  }
  clients[0] = clientBag;
  next.responses.clients = clients;

  return next;
}

async function findLatestSubmissionIdForClient(clientId) {
  const [rows] = await pool.execute(
    `SELECT DISTINCT s.id
     FROM intake_submissions s
     LEFT JOIN intake_submission_clients isc ON isc.intake_submission_id = s.id
     WHERE (s.client_id = ? OR isc.client_id = ?)
     ORDER BY s.submitted_at DESC, s.id DESC
     LIMIT 1`,
    [clientId, clientId]
  );
  return rows?.[0]?.id ? parseInt(rows[0].id, 10) : null;
}

async function resolveIntakeLinkIdForAgency(agencyId) {
  const aid = parseInt(agencyId, 10);
  if (!aid) return null;
  const [rows] = await pool.execute(
    `SELECT id
     FROM intake_links
     WHERE organization_id = ? AND is_active = 1
     ORDER BY updated_at DESC, id DESC
     LIMIT 1`,
    [aid]
  );
  return rows?.[0]?.id ? parseInt(rows[0].id, 10) : null;
}

/**
 * Get clinical responses from the client's intake submission(s).
 *
 * Strategy (resilient to multi-child submissions and naming variants):
 *   1. Find every intake_submission this client touches (either via
 *      `intake_submissions.client_id` OR `intake_submission_clients.client_id`).
 *   2. For each candidate submission, score the clinical signal scoped to
 *      THIS client's per-child responses bag.
 *   3. Pick the highest-scoring submission, breaking ties with submitted_at DESC.
 *   4. Render: clinical_questions, scope=clinical/category=clinical fields,
 *      tolerant PSC, trauma, goals, additional, then generic catch-all.
 *
 * GET /api/clients/:id/clinical-responses
 *   ?debug=1  (super_admin only) → include diagnostic info
 */
export const getClientClinicalResponses = async (req, res, next) => {
  try {
    const clientId = parseInt(req.params.id, 10);
    if (!clientId) return res.status(400).json({ error: { message: 'Invalid client id' } });

    const userRole = String(req.user?.role || '').toLowerCase();
    const allowedRoles = ['super_admin', 'admin', 'support', 'provider', 'provider_plus'];
    if (!allowedRoles.includes(userRole)) {
      return res.status(403).json({ error: { message: 'Access denied' } });
    }

    const access = await ensureAgencyAccessToClient({ userId: req.user.id, role: userRole, clientId });
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });

    const clientEffectiveType = resolveEffectiveClientTypeForRules(access.client);
    const templateMode = isClinicalLikeClientType(clientEffectiveType);
    const clinicalEditable = templateMode && canEditClinicalResponsesRole(userRole);

    const debug = userRole === 'super_admin' && String(req.query?.debug || '') === '1';
    const debugInfo = debug
      ? { candidateSubmissions: [], chosen: null, siblingSubmissionsOnSameLinks: [] }
      : null;

    // Fetch every submission this client appears on, either as the primary
    // client_id on intake_submissions or via intake_submission_clients. We
    // intentionally include status='draft' rows so a partially-saved intake
    // still surfaces clinical signal.
    let submRows = [];
    // Stash the *pre-decrypt* encrypted-column snapshot per submission id so
    // the super-admin debug can independently report decryption outcomes.
    // (decryptIntakeSubmissionRows mutates rows in place — once it runs, we
    // can't tell "decrypt failed" apart from "decrypt succeeded but the
    // envelope was empty" without re-attempting it.)
    const encryptedSnapshotById = new Map();
    try {
      [submRows] = await pool.execute(
        `SELECT DISTINCT s.id, s.client_id, s.intake_data, s.intake_link_id, s.submitted_at, s.status,
                s.payload_encrypted, s.payload_iv_b64, s.payload_auth_tag_b64, s.payload_key_id
         FROM intake_submissions s
         LEFT JOIN intake_submission_clients isc ON isc.intake_submission_id = s.id
         WHERE (s.client_id = ? OR isc.client_id = ?)
         ORDER BY s.submitted_at DESC, s.id DESC`,
        [clientId, clientId]
      );
      // Detect "blob present + no read key" BEFORE we decrypt, so the response
      // can tell the UI to render a 'key missing' state instead of the
      // misleading 'no answers on file' state.
      const keyConfigured = isIntakeResponsesEncryptionConfigured();
      const hasAnyEncryptedRow = submRows.some((r) => !!r.payload_encrypted);
      const encryptionKeyMissing = hasAnyEncryptedRow && !keyConfigured;

      if (debug) {
        for (const r of submRows) {
          encryptedSnapshotById.set(r.id, {
            ciphertextLen: Buffer.isBuffer(r.payload_encrypted)
              ? r.payload_encrypted.length
              : (r.payload_encrypted ? String(r.payload_encrypted).length : 0),
            ivB64: r.payload_iv_b64 || null,
            authTagB64: r.payload_auth_tag_b64 || null,
            keyId: r.payload_key_id || null,
            intakeDataPreDecryptType: r.intake_data === null
              ? 'null'
              : (typeof r.intake_data),
            intakeDataPreDecryptLen: typeof r.intake_data === 'string'
              ? r.intake_data.length
              : null
          });
        }
        debugInfo.encryptionKeyConfigured = keyConfigured;
        debugInfo.encryptionKeyMissing = encryptionKeyMissing;
      }
      decryptIntakeSubmissionRows(submRows);

      // Stash for use below when we build the response envelope.
      req._clinicalEncryptionKeyMissing = encryptionKeyMissing;
    } catch (tableErr) {
      if (String(tableErr?.message || '').includes("doesn't exist") || tableErr?.errno === 1146) {
        return res.json({ sections: [], capturedAt: null, ...(debug ? { _debug: debugInfo } : {}) });
      }
      throw tableErr;
    }

    let paperClinicalSections = [];
    let paperCapturedAt = null;
    try {
      const rawDocs = access.client?.onboarding_docs_json;
      const parsedDocs = typeof rawDocs === 'string' ? JSON.parse(rawDocs || '{}') : (rawDocs || {});
      const paperClinical = parsedDocs?.paperProcessing?.clinicalData || null;
      if (paperClinical) {
        paperClinicalSections = buildPaperPacketClinicalSections(paperClinical);
        paperCapturedAt = paperClinical.updatedAt || parsedDocs?.paperProcessing?.processedAt || null;
      }
    } catch { /* ignore malformed onboarding_docs_json */ }

    if (!submRows.length) {
      let sections = [...paperClinicalSections];
      if (templateMode) {
        const templateFieldDefs = await loadAgencyClinicalFieldDefs(access.client?.agency_id);
        sections = mergeClinicalSectionsWithTemplate({
          sections,
          templateFieldDefs,
          includeStandardSections: true
        });
      }
      return res.json({
        sections,
        capturedAt: paperCapturedAt,
        encryptionKeyMissing: !!req._clinicalEncryptionKeyMissing,
        templateMode,
        editable: clinicalEditable,
        ...(debug ? { _debug: debugInfo } : {})
      });
    }

    // Cache: link_id → { intakeFields, formConfig, categoryMap }
    const linkCache = new Map();
    const loadLink = async (linkId) => {
      if (!linkId) return { intakeFields: [], pscSourceFields: [], formConfig: { intakeSteps: [] }, categoryMap: new Map() };
      if (linkCache.has(linkId)) return linkCache.get(linkId);
      let intakeFields = [];
      let pscSourceFields = [];
      let formConfig = { intakeSteps: [] };
      try {
        const [linkRows] = await pool.execute(
          `SELECT intake_fields, intake_steps, scope_type, form_type, inherits_school_master, inherits_office_master, master_channel, custom_messages FROM intake_links WHERE id = ? LIMIT 1`,
          [linkId]
        );
        if (linkRows.length) {
          try {
            const rawSteps = JSON.parse(linkRows[0].intake_steps || '[]');
            formConfig = { intakeSteps: Array.isArray(rawSteps) ? rawSteps : [] };
          } catch { /* ignore */ }
          try {
            const raw = JSON.parse(linkRows[0].intake_fields || '[]');
            intakeFields = Array.isArray(raw) ? raw : [];
          } catch { /* ignore */ }
          pscSourceFields = screeningSourceFields(linkRows[0]);
        }
      } catch { /* ignore */ }
      const categoryMap = buildEffectiveCategoryMap(intakeFields, formConfig.intakeSteps);
      const out = { intakeFields, pscSourceFields, formConfig, categoryMap };
      linkCache.set(linkId, out);
      return out;
    };

    // For each candidate submission, score it scoped to THIS client.
    let best = null;
    for (const row of submRows) {
      const submissionData = parseIntakeData(row.intake_data);

      // Resolve the per-child client_id ordering for this submission.
      let clientIdsForSubmission = [];
      try {
        const [iscRows] = await pool.execute(
          `SELECT client_id FROM intake_submission_clients WHERE intake_submission_id = ? ORDER BY id ASC`,
          [row.id]
        );
        clientIdsForSubmission = (iscRows || []).map((r) => r?.client_id);
      } catch { /* table may not exist on older DBs */ }

      const clientResponses = pickClientResponseForId({
        submissionData,
        clientIdsForSubmission,
        targetClientId: clientId
      });
      const { intakeFields } = await loadLink(row.intake_link_id);
      const score = countClinicalSignals({ submissionData, clientResponses, intakeFields });

      if (debug) {
        // Deeper shape diagnostics so we can tell *where* the answers live
        // (or don't) when a completed packet has no clinical signal. We only
        // emit KEYS (never values) because intake_data is PHI.
        const rawIntake = submissionData && typeof submissionData === 'object' ? submissionData : {};
        const intakeTopLevelKeys = Object.keys(rawIntake).slice(0, 40);
        const responsesWrapper = rawIntake.responses && typeof rawIntake.responses === 'object'
          ? rawIntake.responses
          : null;
        const responsesKeys = responsesWrapper ? Object.keys(responsesWrapper).slice(0, 40) : [];
        const nestedClientsArr = Array.isArray(responsesWrapper?.clients) ? responsesWrapper.clients : [];
        const flatClientsArr = Array.isArray(rawIntake.clients) ? rawIntake.clients : [];
        const perClientKeyCounts = [
          ...nestedClientsArr.map((c, i) => ({
            shape: 'responses.clients',
            index: i,
            keyCount: c && typeof c === 'object' ? Object.keys(c).length : 0,
            keys: c && typeof c === 'object' ? Object.keys(c).slice(0, 40) : []
          })),
          ...flatClientsArr.map((c, i) => ({
            shape: 'clients (flat)',
            index: i,
            keyCount: c && typeof c === 'object' ? Object.keys(c).length : 0,
            keys: c && typeof c === 'object' ? Object.keys(c).slice(0, 40) : []
          }))
        ];
        // Merged (shape-tolerant) bags — this is what the reader actually
        // sees, so the debug matches the real extraction.
        const mergedSubmissionBag = getSubmissionBag(submissionData);
        const mergedGuardianBag = getGuardianBag(submissionData);
        const hasEncryptedPayload = !!(row.payload_encrypted || row.payload_iv_b64 || row.payload_auth_tag_b64);
        const intakeDataIsEmpty = !responsesWrapper
          && intakeTopLevelKeys.length === 0;

        // ─── Independent decrypt attempt (PHI-safe) ──────────────────────────
        // Tells us definitively whether the encrypted blob decrypts at all,
        // and what the decrypted envelope's *shape* is. We never include the
        // decrypted values themselves — only the envelope's key list and the
        // shape (object/null/array/string) of intakeData.
        const snap = encryptedSnapshotById.get(row.id) || {};
        const decryptDiag = {
          encryptionKeyConfigured: isIntakeResponsesEncryptionConfigured(),
          ciphertextLen: snap.ciphertextLen ?? null,
          payloadKeyId: snap.keyId ?? null,
          intakeDataPreDecryptType: snap.intakeDataPreDecryptType ?? null,
          intakeDataPreDecryptLen: snap.intakeDataPreDecryptLen ?? null,
          attempted: false,
          succeeded: null,
          error: null,
          envelopeKeys: [],
          intakeDataShape: null,
          intakeDataKeys: []
        };
        if (snap.ciphertextLen && snap.ivB64 && snap.authTagB64) {
          decryptDiag.attempted = true;
          if (!isIntakeResponsesEncryptionConfigured()) {
            decryptDiag.succeeded = false;
            decryptDiag.error = 'INTAKE_RESPONSES_ENCRYPTION_KEY not configured at read time';
          } else {
            try {
              const env = decryptIntakePayload({
                ciphertext: row.payload_encrypted,
                ivB64: snap.ivB64,
                authTagB64: snap.authTagB64,
                keyId: snap.keyId
              });
              decryptDiag.succeeded = true;
              decryptDiag.envelopeKeys = env && typeof env === 'object' ? Object.keys(env) : [];
              const id = env?.intakeData;
              if (id == null) decryptDiag.intakeDataShape = 'null';
              else if (Array.isArray(id)) decryptDiag.intakeDataShape = `array(len=${id.length})`;
              else if (typeof id === 'object') {
                decryptDiag.intakeDataShape = 'object';
                decryptDiag.intakeDataKeys = Object.keys(id).slice(0, 60);
              } else decryptDiag.intakeDataShape = typeof id;
            } catch (e) {
              decryptDiag.succeeded = false;
              decryptDiag.error = e?.message || String(e);
            }
          }
        }

        debugInfo.candidateSubmissions.push({
          submission_id: row.id,
          status: row.status,
          submitted_at: row.submitted_at,
          intake_link_id: row.intake_link_id,
          clientIdsForSubmission,
          chosenClientIndex: clientIdsForSubmission.findIndex(
            (cid) => parseInt(cid, 10) === parseInt(clientId, 10)
          ),
          clinicalSignalCount: score,
          // Shape of the raw intake_data envelope (post-decrypt)
          intakeDataIsEmpty,
          intakeTopLevelKeys,
          responsesKeys,
          nestedResponsesClientsLength: nestedClientsArr.length,
          flatClientsLength: flatClientsArr.length,
          perClientKeyCounts,
          // Merged/tolerant view (what the reader actually uses)
          mergedSubmissionBagKeyCount: Object.keys(mergedSubmissionBag).length,
          mergedGuardianBagKeyCount: Object.keys(mergedGuardianBag).length,
          hasClinicalResponsesBag: !!(mergedSubmissionBag.clinicalResponses
            && typeof mergedSubmissionBag.clinicalResponses === 'object'
            && Object.keys(mergedSubmissionBag.clinicalResponses).length),
          clinicalResponsesKeys: (mergedSubmissionBag.clinicalResponses && typeof mergedSubmissionBag.clinicalResponses === 'object')
            ? Object.keys(mergedSubmissionBag.clinicalResponses).slice(0, 40)
            : [],
          topLevelKeys: Object.keys(mergedSubmissionBag).slice(0, 60),
          clientKeys: Object.keys(clientResponses || {}).slice(0, 60),
          pscKeysFound: [
            ...Object.keys(clientResponses || {}).filter((k) => matchPscKey(k)),
            ...Object.keys(mergedSubmissionBag).filter((k) => matchPscKey(k)),
            ...Object.keys(mergedGuardianBag).filter((k) => matchPscKey(k)),
            ...Object.keys(rawIntake).filter((k) => matchPscKey(k))
          ],
          // Envelope hints for the "did we even store answers?" question
          hasEncryptedPayload,
          intakeDataRawType: row.intake_data === null
            ? 'null'
            : (typeof row.intake_data),
          // Decryption outcome — distinguishes "decrypt failed" from
          // "decrypt succeeded but envelope was empty".
          decrypt: decryptDiag
        });
      }

      if (!best || score > best.score) {
        best = { row, submissionData, clientResponses, clientIdsForSubmission, intakeFields, formConfig: (await loadLink(row.intake_link_id)).formConfig, score };
      }
    }

    // Fall back to the most recent submission if nothing scored.
    if (!best) {
      const row = submRows[0];
      const submissionData = parseIntakeData(row.intake_data);
      const link = await loadLink(row.intake_link_id);
      best = {
        row,
        submissionData,
        clientResponses: pickClientResponseForId({
          submissionData,
          clientIdsForSubmission: [],
          targetClientId: clientId
        }),
        clientIdsForSubmission: [],
        intakeFields: link.intakeFields,
        formConfig: link.formConfig,
        score: 0
      };
    }

    if (debug) {
      debugInfo.chosen = {
        submission_id: best.row.id,
        clinicalSignalCount: best.score,
        intake_link_id: best.row.intake_link_id
      };

      // Sibling scan: do any OTHER submissions on the same intake link(s)
      // contain populated answers? If yes, the data may have landed on a
      // sibling row rather than the one we're looking at, which is the
      // tell-tale of a finalize handoff that wrote intake_data to the wrong
      // submission id (e.g. multi-child re-entry).
      try {
        const linkIds = [...new Set(submRows.map((r) => r.intake_link_id).filter(Boolean))];
        if (linkIds.length) {
          const placeholders = linkIds.map(() => '?').join(',');
          const ourIds = new Set(submRows.map((r) => r.id));
          const [siblingRows] = await pool.execute(
            `SELECT s.id, s.intake_link_id, s.client_id, s.status, s.submitted_at,
                    s.payload_encrypted, s.payload_iv_b64, s.payload_auth_tag_b64, s.payload_key_id,
                    s.intake_data
               FROM intake_submissions s
              WHERE s.intake_link_id IN (${placeholders})
              ORDER BY s.submitted_at DESC, s.id DESC
              LIMIT 25`,
            linkIds
          );
          decryptIntakeSubmissionRows(siblingRows);
          for (const sr of siblingRows) {
            if (ourIds.has(sr.id)) continue;
            const sd = parseIntakeData(sr.intake_data);
            const sBag = getSubmissionBag(sd);
            const gBag = getGuardianBag(sd);
            const cArr = getClientsArray(sd);
            const sibPayloadLen = Buffer.isBuffer(sr.payload_encrypted)
              ? sr.payload_encrypted.length
              : (sr.payload_encrypted ? String(sr.payload_encrypted).length : 0);
            debugInfo.siblingSubmissionsOnSameLinks.push({
              submission_id: sr.id,
              intake_link_id: sr.intake_link_id,
              client_id: sr.client_id,
              status: sr.status,
              submitted_at: sr.submitted_at,
              hasEncryptedPayload: !!sr.payload_encrypted,
              ciphertextLen: sibPayloadLen,
              submissionBagKeyCount: Object.keys(sBag).length,
              guardianBagKeyCount: Object.keys(gBag).length,
              clientsLength: cArr.length,
              perClientKeyCounts: cArr.map((c, i) => ({
                index: i,
                keyCount: c && typeof c === 'object' ? Object.keys(c).length : 0
              })),
              topLevelKeys: Object.keys(sBag).slice(0, 60),
              clinicalResponseKeys: (sBag.clinicalResponses && typeof sBag.clinicalResponses === 'object')
                ? Object.keys(sBag.clinicalResponses).slice(0, 40)
                : []
            });
          }
        }
      } catch (siblingErr) {
        debugInfo.siblingSubmissionsOnSameLinks.push({
          error: siblingErr?.message || String(siblingErr)
        });
      }
    }

    const { row: sub, submissionData, clientResponses, intakeFields, formConfig } = best;
    let sections = [];

    // ── 1. New-style clinical_questions step data ───────────────────────────
    // Read tolerantly from BOTH the nested `responses.submission` and the flat
    // top-level `submission` bag (some finalize paths have shipped the flat
    // shape). As a further fallback, honor a top-level `clinicalResponses`
    // bag directly on the intake_data envelope.
    const chosenSubmissionBag = getSubmissionBag(submissionData);
    const clinicalResponses = (chosenSubmissionBag && typeof chosenSubmissionBag.clinicalResponses === 'object'
      ? chosenSubmissionBag.clinicalResponses
      : null)
      || (submissionData?.clinicalResponses && typeof submissionData.clinicalResponses === 'object'
        ? submissionData.clinicalResponses
        : {});
    const newClinicalFields = [];
    if (Object.keys(clinicalResponses).length) {
      const clinicalLabelMap = new Map();
      const steps = Array.isArray(formConfig.intakeSteps) ? formConfig.intakeSteps : [];
      for (const step of steps) {
        if (step.type !== 'clinical_questions') continue;
        for (const field of (step.fields || [])) {
          if (field.key) clinicalLabelMap.set(field.key, field.label || field.key);
        }
      }
      for (const [key, value] of Object.entries(clinicalResponses)) {
        if (matchPscKey(key) || !hasVal(value)) continue;
        newClinicalFields.push({ key, label: clinicalLabelMap.get(key) || key, value: String(value) });
      }
    }
    if (newClinicalFields.length) {
      sections.push({ title: 'Clinical Questions', fields: newClinicalFields });
    }

    // ── 2. Any field whose effective category is "clinical" ─────────────────
    // This is the Phase 3 routing path: a question explicitly tagged
    // category=clinical (or whose inferred category resolves to clinical)
    // surfaces here regardless of which step it lives in.
    const { categoryMap } = await loadLink(sub.intake_link_id);
    const clinicalFieldsByCategory = intakeFields.filter(
      (f) => f?.key && categoryMap.get(String(f.key)) === 'clinical'
    );
    const legacyScopedResults = [];
    const allSub = buildScopedResponseBag({ submissionData, clientResponses });
    for (const f of clinicalFieldsByCategory) {
      if (matchPscKey(f.key)) continue;
      const value = allSub[f.key];
      if (!hasVal(value)) continue;
      // Skip if already covered by clinical_questions step bucket above.
      if (newClinicalFields.some((n) => n.key === f.key)) continue;
      legacyScopedResults.push({ key: f.key, label: f.label || f.key, value: String(value).trim() });
    }
    if (legacyScopedResults.length) {
      sections.push({ title: 'Clinical Enrollment Fields', fields: legacyScopedResults });
    }

    // ── 3. PSC-17 evidence linked to this client ──────────────────────────
    const pscProjection = projectClientPscFields({
      data: submissionData,
      clientIdsForSubmission: best.clientIdsForSubmission,
      targetClientId: clientId,
      primaryClientId: sub.client_id,
      sourceFields: (await loadLink(sub.intake_link_id)).pscSourceFields
    });
    const pscFields = pscProjection.fields;
    if (pscFields.length || pscProjection.sourceReviewRequired) {
      sections.push({ title: 'PSC-17 Behavioral Assessment', ...pscProjection });
    }

    // ── 4. Explicit: trauma / abuse history ─────────────────────────────────
    const traumaFields = [];
    for (const [key, label] of TRAUMA_INTAKE_KEYS) {
      const raw = allSub[key];
      if (!hasVal(raw)) continue;
      traumaFields.push({ key, label, value: String(raw).trim() });
    }
    if (traumaFields.length) {
      sections.push({ title: 'Trauma / Abuse History', fields: traumaFields });
    }

    // ── 5. Explicit: counseling goals ───────────────────────────────────────
    const goalsFields = [];
    for (const [key, label] of GOALS_INTAKE_KEYS) {
      const raw = allSub[key];
      if (!hasVal(raw)) continue;
      goalsFields.push({ key, label, value: String(raw).trim() });
    }
    if (goalsFields.length) {
      sections.push({ title: 'Counseling Goals', fields: goalsFields });
    }

    // ── 6. Explicit: additional / medical notes ──────────────────────────────
    const additionalFields = [];
    for (const [key, label] of ADDITIONAL_INTAKE_KEYS) {
      const raw = allSub[key];
      if (!hasVal(raw)) continue;
      additionalFields.push({ key, label, value: String(raw).trim() });
    }
    if (additionalFields.length) {
      sections.push({ title: 'Additional Notes & Medical', fields: additionalFields });
    }

    // ── 7. Legacy: all other submission/client fields that look clinical ─────
    const seenKeys = new Set([
      ...newClinicalFields.map((f) => f.key),
      ...legacyScopedResults.map((f) => f.key),
      ...pscFields.map((f) => f.key),
      ...traumaFields.map((f) => f.key),
      ...goalsFields.map((f) => f.key),
      ...additionalFields.map((f) => f.key),
      ...EXPLICIT_CLINICAL_KEYS,
    ]);
    const allLabeled = extractLabeledFieldsFromSubmission(submissionData, intakeFields, clientResponses);
    const generalClinicalFields = allLabeled.filter(({ key, label, value }) => {
      if (seenKeys.has(key)) return false;
      if (matchPscKey(key)) return false; // already captured
      if (EXPLICIT_DEMO_KEYS.has(key)) return false;
      if (DEMO_KEY_PATTERN.test(key)) return false;
      if (DEMO_LABEL_PATTERN.test(label) && !DEMO_SKIP_LABEL_PATTERN.test(label)) return false;
      if (CLINICAL_SKIP_KEY_PATTERN.test(key)) return false;
      if (CLINICAL_SKIP_LABEL_PATTERN.test(label)) return false;
      return hasVal(value);
    });
    if (generalClinicalFields.length) {
      sections.push({
        title: 'Additional Enrollment Responses',
        fields: generalClinicalFields.map(({ key, label, value }) => ({ key, label, value }))
      });
    }

    // ── 8. Intake insurance info (guardian-entered) ─────────────────────────
    // Private insurance fields and card photo paths are restricted to
    // designated insurance-card reviewers with billing access for the client's
    // practice; assigned clinicians still receive all clinical enrollment
    // sections above.
    const insuranceInfo = chosenSubmissionBag?.insuranceInfo && typeof chosenSubmissionBag.insuranceInfo === 'object'
      ? chosenSubmissionBag.insuranceInfo
      : null;
    let canViewPrivateInsurance = false;
    if (insuranceInfo && await isCardReviewer(req.user)) {
      try {
        await requireCardBillingStaff(req.user, Number(access.client?.agency_id));
        canViewPrivateInsurance = true;
      } catch (err) {
        if (err?.status !== 403) throw err;
      }
    }
    if (canViewPrivateInsurance) {
      const pri = insuranceInfo.primary && typeof insuranceInfo.primary === 'object' ? insuranceInfo.primary : null;
      const sec = insuranceInfo.secondary && typeof insuranceInfo.secondary === 'object' ? insuranceInfo.secondary : null;
      const isMedicaidPrimary = !!insuranceInfo.primaryIsMedicaid;
      const fields = [];
      const pushIf = (key, label, value) => {
        if (!hasVal(value)) return;
        fields.push({ key, label, value: String(value).trim() });
      };

      pushIf('insurance__noPrimaryCardAvailable', 'Insurance card on file', insuranceInfo.noPrimaryCardAvailable ? 'No' : 'Yes');

      if (pri) {
        pushIf('insurance__primary_insurerName', 'Primary carrier', pri.insurerName);
        pushIf('insurance__primary_subscriberName', 'Primary subscriber name', pri.subscriberName);
        pushIf('insurance__primary_memberId', 'Primary member ID', pri.memberId);
        if (!isMedicaidPrimary) {
          pushIf('insurance__primary_groupNumber', 'Primary group number', pri.groupNumber);
          pushIf('insurance__primary_patientSuffix', 'Primary patient suffix', pri.patientSuffix);
        }
      }
      if (sec) {
        pushIf('insurance__secondary_insurerName', 'Secondary carrier', sec.insurerName);
        pushIf('insurance__secondary_subscriberName', 'Secondary subscriber name', sec.subscriberName);
        pushIf('insurance__secondary_memberId', 'Secondary member ID', sec.memberId);
        pushIf('insurance__secondary_groupNumber', 'Secondary group number', sec.groupNumber);
      }

      // Per-client Medicaid ID (when families have multiple dependents)
      const medicaidByClient = Array.isArray(insuranceInfo.medicaidByClient) ? insuranceInfo.medicaidByClient : [];
      const thisClientMedicaid = medicaidByClient.find((mc) => Number(mc?.clientId) === Number(clientId))
        || medicaidByClient.find((mc) => String(mc?.client_id || '') === String(clientId));
      if (thisClientMedicaid) {
        pushIf('insurance__medicaid_memberId', 'Medicaid member ID (this client)', thisClientMedicaid.memberId);
      }

      // Card photo URLs (stored as gs:// paths from intake upload)
      pushIf('insurance__primary_front_url', 'Primary card (front)', insuranceInfo.primary_front_url);
      pushIf('insurance__primary_back_url', 'Primary card (back)', insuranceInfo.primary_back_url);
      pushIf('insurance__secondary_front_url', 'Secondary card (front)', insuranceInfo.secondary_front_url);
      pushIf('insurance__secondary_back_url', 'Secondary card (back)', insuranceInfo.secondary_back_url);

      if (fields.length) {
        sections.push({ title: 'Insurance Information', fields });
      }
    }

    if (templateMode) {
      const templateFieldDefs = await loadAgencyClinicalFieldDefs(access.client?.agency_id);
      sections = mergeClinicalSectionsWithTemplate({
        sections,
        templateFieldDefs,
        includeStandardSections: true
      });
    }

    res.json({
      sections,
      capturedAt: sub.submitted_at || null,
      // Signal to the UI that there IS stored data, but the backend can't
      // decrypt it because the PHI encryption key is not configured in this
      // environment. Lets the empty-state say "key missing — contact ops"
      // instead of the misleading "no answers on file yet".
      encryptionKeyMissing: !!req._clinicalEncryptionKeyMissing,
      templateMode,
      editable: clinicalEditable,
      ...(debug ? { _debug: debugInfo } : {})
    });
  } catch (e) {
    next(e);
  }
};

/**
 * Upsert admin-entered clinical profile fields for clinical/learning clients.
 * PUT /api/clients/:id/clinical-responses
 */
export const updateClientClinicalResponses = async (req, res, next) => {
  try {
    const clientId = parseInt(req.params.id, 10);
    if (!clientId) return res.status(400).json({ error: { message: 'Invalid client id' } });

    const userRole = String(req.user?.role || '').toLowerCase();
    if (!canEditClinicalResponsesRole(userRole)) {
      return res.status(403).json({ error: { message: 'Access denied' } });
    }

    const access = await ensureAgencyAccessToClient({ userId: req.user.id, role: userRole, clientId });
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });

    const clientEffectiveType = resolveEffectiveClientTypeForRules(access.client);
    if (!isClinicalLikeClientType(clientEffectiveType)) {
      return res.status(400).json({ error: { message: 'Clinical responses can only be edited for clinical or learning clients.' } });
    }

    const updates = req.body?.responses && typeof req.body.responses === 'object'
      ? req.body.responses
      : null;
    if (!updates || !Object.keys(updates).length) {
      return res.status(400).json({ error: { message: 'responses object is required' } });
    }

    let submissionId = await findLatestSubmissionIdForClient(clientId);
    if (!submissionId) {
      const intakeLinkId = await resolveIntakeLinkIdForAgency(access.client?.agency_id);
      if (!intakeLinkId) {
        return res.status(400).json({
          error: { message: 'No active intake link is configured for this agency. Create an intake link before saving clinical profile data.' }
        });
      }
      const created = await IntakeSubmission.create({
        intakeLinkId,
        status: 'admin_profile',
        clientId,
        intakeData: applyClinicalUpdatesToIntakeData({}, updates),
        submittedAt: new Date(),
        ipAddress: req.ip || null,
        userAgent: String(req.headers['user-agent'] || '').slice(0, 512) || null
      });
      submissionId = created?.id || null;
    } else {
      const existing = await IntakeSubmission.findById(submissionId);
      const nextIntakeData = applyClinicalUpdatesToIntakeData(existing?.intake_data, updates);
      await IntakeSubmission.updateById(submissionId, {
        intake_data: nextIntakeData,
        submitted_at: existing?.submitted_at || new Date()
      });
    }

    if (!submissionId) {
      return res.status(500).json({ error: { message: 'Failed to save clinical responses' } });
    }

    await ClientStatusHistory.create({
      client_id: clientId,
      changed_by_user_id: req.user.id,
      field_changed: 'clinical_responses',
      from_value: null,
      to_value: 'updated',
      note: String(req.body?.reason || 'Admin updated clinical profile fields').slice(0, 500)
    }).catch(() => {});

    logClientAccess(req, clientId, 'update_clinical_responses').catch(() => {});

    req.params.id = String(clientId);
    return getClientClinicalResponses(req, res, next);
  } catch (e) {
    next(e);
  }
};

// Map of common intake-key aliases → canonical "logical key" for de-duplication
// across the profile (clients table) and intake responses. Keys here are the
// intake-side keys; values are the canonical key (typically the clients-table
// column name). When two fields hash to the same logical key we mark all but
// the first as `duplicateOf`.
const DEMO_LOGICAL_KEY_MAP = {
  // identity
  full_name: 'full_name', fullName: 'full_name',
  client_full_name: 'full_name', clientFullName: 'full_name',
  initials: 'initials', client_initials: 'initials',
  identifier_code: 'identifier_code', client_code: 'identifier_code',

  // dob
  date_of_birth: 'date_of_birth', dob: 'date_of_birth',
  client_dob: 'date_of_birth', dateOfBirth: 'date_of_birth',

  // sex/gender
  gender: 'gender', sex: 'gender',
  client_sex: 'gender', client_gender: 'gender',

  // ethnicity / language
  ethnicity: 'ethnicity', race: 'ethnicity',
  preferred_language: 'preferred_language', preferredLanguage: 'preferred_language',
  primary_language: 'primary_client_language', primaryLanguage: 'primary_client_language',
  primary_client_language: 'primary_client_language',
  primary_parent_language: 'primary_parent_language',

  // phone / email
  contact_phone: 'contact_phone', phone: 'contact_phone',
  client_phone: 'contact_phone', cellPhone: 'contact_phone',
  email: 'client_email', client_email: 'client_email',

  // address
  address_street: 'address_street', addressStreet: 'address_street',
  street: 'address_street', client_street: 'address_street',
  address_apt: 'address_apt', addressApt: 'address_apt',
  apt: 'address_apt', client_apt: 'address_apt',
  address_city: 'address_city', addressCity: 'address_city', client_city: 'address_city',
  address_state: 'address_state', addressState: 'address_state', client_state: 'address_state',
  address_zip: 'address_zip', addressZip: 'address_zip', client_zip: 'address_zip',

  // school / grade
  grade: 'grade', client_grade: 'grade',
  school: 'school',
};

const logicalDemoKey = (key) => {
  const k = String(key || '');
  return DEMO_LOGICAL_KEY_MAP[k] || k;
};

/**
 * Get demographic profile data for a client.
 *
 * Returns a structured response that lets the UI render Profile, Client (intake),
 * Guardian (intake), and Address sub-sections. Every field is tagged with:
 *   - source: 'profile' | 'intake_demographics' | 'intake_client' | 'intake_guardian'
 *   - category: 'demographic' | 'guardian' | 'profile' | 'other'
 *   - logicalKey: canonical key used for de-duplication
 *   - duplicateOf: key from a higher-priority source if this is a dup
 *
 * Backward compatibility: legacy callers still receive `profileFields` and
 * `intakeDemoFields` flat arrays.
 *
 * GET /api/clients/:id/demographics
 *   ?debug=1  (super_admin only) → include diagnostics
 */
export const getClientDemographics = async (req, res, next) => {
  try {
    const clientId = parseInt(req.params.id, 10);
    if (!clientId) return res.status(400).json({ error: { message: 'Invalid client id' } });

    const userRole = String(req.user?.role || '').toLowerCase();
    const allowedRoles = ['super_admin', 'admin', 'support', 'staff', 'provider', 'provider_plus'];
    if (!allowedRoles.includes(userRole)) {
      return res.status(403).json({ error: { message: 'Access denied' } });
    }

    const access = await ensureAgencyAccessToClient({ userId: req.user.id, role: userRole, clientId });
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });

    const debug = userRole === 'super_admin' && String(req.query?.debug || '') === '1';

    const formatDateOnly = (value) => {
      if (!value) return '';
      try {
        // mysql2 can return DATE columns as JS Date objects depending on config.
        if (value instanceof Date) {
          const t = value.getTime();
          if (!Number.isFinite(t)) return '';
          const y = value.getFullYear();
          const m = String(value.getMonth() + 1).padStart(2, '0');
          const d = String(value.getDate()).padStart(2, '0');
          return `${y}-${m}-${d}`;
        }
      } catch {
        // fall through
      }
      const raw = String(value || '').trim();
      const m = raw.match(/^(\d{4}-\d{2}-\d{2})/);
      if (m) return m[1];
      // Last-resort: preserve legacy behaviour but avoid weekday truncation.
      // If this is a non-ISO string, keep it as-is.
      return raw;
    };

    // ── 1. Known demographics columns from clients table ────────────────────
    let clientRow = {};
    try {
      const [clientRows] = await pool.execute(
        `SELECT full_name, initials, identifier_code,
                date_of_birth, gender, address_street, address_apt, address_city,
                address_state, address_zip, ethnicity, preferred_language,
                primary_client_language, primary_parent_language,
                contact_phone, submission_date, source
         FROM clients WHERE id = ? LIMIT 1`,
        [clientId]
      );
      clientRow = clientRows[0] || {};
    } catch (colErr) {
      try {
        const [clientRows] = await pool.execute(
          `SELECT full_name, initials, identifier_code, date_of_birth, gender,
                  primary_client_language, primary_parent_language,
                  contact_phone, submission_date, source
           FROM clients WHERE id = ? LIMIT 1`,
          [clientId]
        );
        clientRow = clientRows[0] || {};
      } catch { clientRow = {}; }
    }

    // Build profile-source fields (highest priority for de-duplication)
    const PROFILE_SECTION_BY_KEY = {
      full_name: 'Identity', initials: 'Identity', identifier_code: 'Identity',
      date_of_birth: 'Identity', gender: 'Identity', ethnicity: 'Identity',
      preferred_language: 'Languages', primary_client_language: 'Languages',
      primary_parent_language: 'Languages',
      contact_phone: 'Address & Contact',
      address_street: 'Address & Contact', address_apt: 'Address & Contact',
      address_city: 'Address & Contact', address_state: 'Address & Contact',
      address_zip: 'Address & Contact',
      submission_date: 'Administrative', source: 'Administrative',
    };

    const tagField = (f) => ({
      ...f,
      source: f.source || 'profile',
      category: f.category || 'demographic',
      section: f.section || PROFILE_SECTION_BY_KEY[f.key] || 'Other',
      logicalKey: logicalDemoKey(f.key)
    });

    const profileFields = [
      { key: 'full_name',               label: 'Full Name',             value: clientRow.full_name || '' },
      { key: 'initials',                label: 'Initials',              value: clientRow.initials || '' },
      { key: 'identifier_code',         label: 'Client Code',           value: clientRow.identifier_code || '' },
      { key: 'date_of_birth',           label: 'Date of Birth',         value: formatDateOnly(clientRow.date_of_birth) },
      { key: 'gender',                  label: 'Sex',                   value: clientRow.gender || '' },
      { key: 'ethnicity',               label: 'Race / Ethnicity',      value: clientRow.ethnicity || '' },
      { key: 'preferred_language',      label: 'Preferred Language',    value: clientRow.preferred_language || '' },
      { key: 'primary_client_language', label: 'Client Primary Language', value: clientRow.primary_client_language || '' },
      { key: 'primary_parent_language', label: 'Guardian Primary Language', value: clientRow.primary_parent_language || '' },
      { key: 'contact_phone',           label: 'Phone',                 value: clientRow.contact_phone || '' },
      { key: 'address_street',          label: 'Street Address',        value: clientRow.address_street || '' },
      { key: 'address_apt',             label: 'Apt / Unit',            value: clientRow.address_apt || '' },
      { key: 'address_city',            label: 'City',                  value: clientRow.address_city || '' },
      { key: 'address_state',           label: 'State',                 value: clientRow.address_state || '' },
      { key: 'address_zip',             label: 'Zip Code',              value: clientRow.address_zip || '' },
      { key: 'submission_date',         label: 'Submission Date',       value: formatDateOnly(clientRow.submission_date) },
      { key: 'source',                  label: 'Source',                value: clientRow.source || '' },
    ].filter((f) => hasVal(f.value)).map(tagField);

    // ── 2. Find candidate intake submission scoped to THIS client ──────────
    // Same multi-child-aware lookup as clinical-responses: include submissions
    // where this client appears via intake_submission_clients.
    let submRows = [];
    try {
      [submRows] = await pool.execute(
        `SELECT DISTINCT s.id, s.intake_data, s.intake_link_id, s.submitted_at,
                s.payload_encrypted, s.payload_iv_b64, s.payload_auth_tag_b64, s.payload_key_id
         FROM intake_submissions s
         LEFT JOIN intake_submission_clients isc ON isc.intake_submission_id = s.id
         WHERE (s.client_id = ? OR isc.client_id = ?)
         ORDER BY s.submitted_at DESC, s.id DESC
         LIMIT 5`,
        [clientId, clientId]
      );
      decryptIntakeSubmissionRows(submRows);
    } catch (tableErr) {
      if (String(tableErr?.message || '').includes("doesn't exist") || tableErr?.errno === 1146) {
        submRows = [];
      } else { throw tableErr; }
    }

    let intakeFields = [];
    let capturedAt = null;
    const intakeDemoFields = [];
    const intakeGuardianFields = [];
    const debugInfo = debug ? { walked: [] } : null;

    if (submRows.length) {
      // Pick the most recent submission as canonical (matches prior behavior).
      const sub = submRows[0];
      capturedAt = sub.submitted_at || null;
      const submissionData = parseIntakeData(sub.intake_data);

      // Resolve per-child responses and field metadata (labels, scope, category).
      let clientIdsForSubmission = [];
      try {
        const [iscRows] = await pool.execute(
          `SELECT client_id FROM intake_submission_clients WHERE intake_submission_id = ? ORDER BY id ASC`,
          [sub.id]
        );
        clientIdsForSubmission = (iscRows || []).map((r) => r?.client_id);
      } catch { /* older DB */ }

      const clientResponses = pickClientResponseForId({
        submissionData,
        clientIdsForSubmission,
        targetClientId: clientId
      });

      let intakeStepsForLink = [];
      if (sub.intake_link_id) {
        const [linkRows] = await pool.execute(
          `SELECT intake_fields, intake_steps FROM intake_links WHERE id = ? LIMIT 1`,
          [sub.intake_link_id]
        );
        if (linkRows.length) {
          try { intakeFields = JSON.parse(linkRows[0].intake_fields || '[]') || []; } catch { /* ignore */ }
          try { intakeStepsForLink = JSON.parse(linkRows[0].intake_steps || '[]') || []; } catch { /* ignore */ }
        }
      }

      const categoryMap = buildEffectiveCategoryMap(intakeFields, intakeStepsForLink);
      const fieldMetaByKey = new Map();
      for (const f of intakeFields) {
        if (f?.key) {
          fieldMetaByKey.set(String(f.key), {
            label: f.label || f.key,
            scope: f.scope || 'submission',
            category: categoryMap.get(String(f.key)) || null,
            section: f.section || null
          });
        }
      }

      // Helpers
      const considerField = ({ key, value, source, defaultLabel, defaultSection, defaultCategory, bag }) => {
        if (!hasVal(value)) return;
        if (bag.some((f) => f.key === key)) return;
        const meta = fieldMetaByKey.get(String(key));
        const label = meta?.label || defaultLabel || key;
        const section = meta?.section || defaultSection;
        const explicitCategory = meta?.category || defaultCategory;
        bag.push(tagField({
          key,
          label,
          value: String(value).trim(),
          source,
          section,
          category: explicitCategory || 'demographic',
        }));
      };

      // 2a. New-style demographicsInfo namespace (full walker, not fixed map)
      // Read tolerantly from both nested (responses.submission) and flat
      // (top-level submission) shapes so flat-shape submissions aren't skipped.
      const demoSubmissionBag = getSubmissionBag(submissionData);
      const di = demoSubmissionBag?.demographicsInfo;
      if (di && typeof di === 'object') {
        const KNOWN_DI_LABELS = {
          firstName: 'First Name', lastName: 'Last Name', fullName: 'Full Name',
          dob: 'Date of Birth', gender: 'Gender', ethnicity: 'Race / Ethnicity',
          preferredLanguage: 'Preferred Language', primaryLanguage: 'Primary Language',
          phone: 'Phone', email: 'Email',
          addressStreet: 'Street Address', addressApt: 'Apt / Unit',
          addressCity: 'City', addressState: 'State', addressZip: 'Zip Code',
          grade: 'Grade', school: 'School', referralSource: 'Referral Source',
          guardianName: 'Guardian Name', guardianPhone: 'Guardian Phone',
          guardianEmail: 'Guardian Email', guardianRelationship: 'Guardian Relationship',
        };
        for (const [k, v] of Object.entries(di)) {
          const isGuardianish = /^guardian/i.test(k) || k === 'emergencyContact';
          considerField({
            key: k,
            value: v,
            source: 'intake_demographics',
            defaultLabel: `${KNOWN_DI_LABELS[k] || k} (intake)`,
            defaultSection: isGuardianish ? 'Guardian (intake)' : 'Client (intake)',
            defaultCategory: isGuardianish ? 'guardian' : 'demographic',
            bag: isGuardianish ? intakeGuardianFields : intakeDemoFields
          });
        }
      }

      // 2b. Per-child responses bag (client_first, client_dob, etc., plus PSC etc. — but we only keep demographic-shaped here)
      for (const [key, value] of Object.entries(clientResponses || {})) {
        if (!hasVal(value)) continue;
        if (typeof value === 'object') continue; // skip nested blocks
        const meta = fieldMetaByKey.get(String(key));
        const explicitCategory = meta?.category;
        const isExplicitClientDemo = EXPLICIT_DEMO_KEYS.has(key) && !key.startsWith('guardian_');
        const looksDemoByKey = DEMO_KEY_PATTERN.test(key);
        const looksDemoByLabel = meta?.label && DEMO_LABEL_PATTERN.test(meta.label) && !DEMO_SKIP_LABEL_PATTERN.test(meta.label);
        if (explicitCategory === 'demographic' || isExplicitClientDemo || looksDemoByKey || looksDemoByLabel) {
          considerField({
            key,
            value,
            source: 'intake_client',
            defaultLabel: meta?.label || key,
            defaultSection: 'Client (intake)',
            defaultCategory: 'demographic',
            bag: intakeDemoFields
          });
        }
      }

      // 2c. Guardian responses bag (anything in responses.guardian or flat top-level guardian + explicit guardian keys at any layer)
      const guardianBag = getGuardianBag(submissionData);
      const submissionBag = demoSubmissionBag;
      const considerGuardianBag = (bag) => {
        for (const [key, value] of Object.entries(bag || {})) {
          if (!hasVal(value)) continue;
          if (typeof value === 'object') continue;
          const meta = fieldMetaByKey.get(String(key));
          const explicitCategory = meta?.category;
          const isExplicitGuardian = key.startsWith('guardian_') || key === 'emergency_contact' || key === 'additional_guardian';
          const looksGuardianByLabel = meta?.label && /guardian|emergency contact|additional contact/i.test(meta.label);
          if (explicitCategory === 'guardian' || isExplicitGuardian || looksGuardianByLabel) {
            considerField({
              key,
              value,
              source: 'intake_guardian',
              defaultLabel: meta?.label || key,
              defaultSection: 'Guardian (intake)',
              defaultCategory: 'guardian',
              bag: intakeGuardianFields
            });
          }
        }
      };
      considerGuardianBag(guardianBag);
      considerGuardianBag(submissionBag);

      // 2d. Walk the submission top-level for any field tagged `category: 'demographic'`
      // (Phase 3 forward-compat: forms that explicitly mark a question as demographic
      // should land here regardless of step type.)
      for (const [key, value] of Object.entries(submissionBag || {})) {
        if (!hasVal(value) || typeof value === 'object') continue;
        const meta = fieldMetaByKey.get(String(key));
        if (!meta || meta.category !== 'demographic') continue;
        if (intakeDemoFields.some((f) => f.key === key)) continue;
        considerField({
          key,
          value,
          source: 'intake_demographics',
          defaultLabel: meta.label,
          defaultSection: meta.section || 'Client (intake)',
          defaultCategory: 'demographic',
          bag: intakeDemoFields
        });
      }

      if (debug) {
        debugInfo.walked.push({
          submission_id: sub.id,
          intake_link_id: sub.intake_link_id,
          clientIdsForSubmission,
          chosenClientIndex: clientIdsForSubmission.findIndex(
            (cid) => parseInt(cid, 10) === parseInt(clientId, 10)
          ),
          demographicsInfoKeys: Object.keys(di || {}),
          submissionTopLevelKeys: Object.keys(submissionBag || {}).slice(0, 80),
          guardianKeys: Object.keys(guardianBag || {}).slice(0, 40),
          clientKeys: Object.keys(clientResponses || {}).slice(0, 80)
        });
      }
    }

    // ── 3b. Intake communication / consent answers → Communications tab (not Guardian card)
    const INTAKE_COMM_PREF_GUARDIAN_KEYS = new Set([
      'consent', 'doc_request', 'document_request', 'documentrequest',
      'guardian_email_pref', 'guardian_phone_pref', 'communications_consent',
      'sms_opt_in', 'sms_optin', 'email_opt_in', 'email_optin', 'text_opt_in', 'marketing_opt_in'
    ]);
    const intakeValueLooksLikeChannelPreferenceAnswer = (val) => {
      const s = String(val ?? '').trim().toLowerCase();
      if (!s) return false;
      if (['yes', 'no', 'all', 'maybe', 'example'].includes(s)) return true;
      if (s === 'scheduling_only' || s === 'scheduling only' || s === 'schedulingonly') return true;
      if (['yes_full', 'yes_restricted', 'yes_partial', 'yes_limited'].includes(s)) return true;
      if (/^yes_/.test(s) || /^no_/.test(s)) return true;
      return false;
    };
    const isGuardianIntakeCommunicationPreferenceRow = (f) => {
      if (!f || typeof f !== 'object') return false;
      const key = String(f.key || '').toLowerCase();
      const label = String(f.label || '');
      if (INTAKE_COMM_PREF_GUARDIAN_KEYS.has(key)) return true;
      if (/\b(doc request|document request|communication preference)\b/i.test(label)) return true;
      if ((key === 'email' || key === 'phone' || key === 'sms') && intakeValueLooksLikeChannelPreferenceAnswer(f.value)) {
        return true;
      }
      return false;
    };

    const intakeCommunicationPreferenceFields = [];
    if (submRows.length) {
      const sub0 = submRows[0];
      const submissionDataComm = parseIntakeData(sub0.intake_data);
      const bag0 = getSubmissionBag(submissionDataComm);
      const cp = bag0?.communicationPreferences;
      if (cp && typeof cp === 'object') {
        const addCp = (key, label, val) => {
          if (val == null || val === '') return;
          const strVal = typeof val === 'string' ? val.trim() : String(val);
          if (!strVal) return;
          intakeCommunicationPreferenceFields.push(tagField({
            key: `intake_comm__${key}`,
            label,
            value: strVal,
            source: 'intake_communication_preferences',
            category: 'communication',
            section: 'Intake communication preferences'
          }));
        };
        addCp('emailPreference', 'Email (program messages)', cp.emailPreference);
        addCp('routineCalls', 'Routine phone calls', cp.noRoutineCalls === true ? 'No routine calls — use other contact options' : null);
        addCp('automaticEmail', 'Automatic emails', cp.noAutomaticEmail === true ? 'No automatic email — requested login/recovery remains available' : null);
        addCp('alternativeContactInstructions', 'Safe contact instructions', cp.alternativeContactInstructions);
        addCp('smsPreference', 'SMS / text messages', cp.smsPreference);
        addCp('providerTextingOptIn', 'Provider / care-team texting', cp.providerTextingOptIn);
        addCp('programUpdatesOptIn', 'Program updates', cp.programUpdatesOptIn);
        addCp('internalWorkforceOptIn', 'Workforce notifications', cp.internalWorkforceOptIn);
      }
      const seenCpEmail = intakeCommunicationPreferenceFields.some((f) => String(f.key) === 'intake_comm__emailPreference');
      const seenCpSms = intakeCommunicationPreferenceFields.some((f) => String(f.key) === 'intake_comm__smsPreference');
      for (const f of intakeGuardianFields) {
        if (!isGuardianIntakeCommunicationPreferenceRow(f)) continue;
        const lk = String(f.key || '').toLowerCase();
        if (seenCpEmail && lk === 'email') continue;
        if (seenCpSms && lk === 'phone') continue;
        intakeCommunicationPreferenceFields.push({
          ...f,
          section: 'Intake communication preferences'
        });
      }
    }

    const intakeGuardianFieldsForApi = intakeGuardianFields.filter((f) => !isGuardianIntakeCommunicationPreferenceRow(f));

    // ── 4. Server-side de-duplication ───────────────────────────────────────
    // Profile beats intake_demographics beats intake_client beats intake_guardian.
    const SOURCE_PRIORITY = { profile: 4, intake_demographics: 3, intake_client: 2, intake_guardian: 1 };
    const allFields = [...profileFields, ...intakeDemoFields, ...intakeGuardianFieldsForApi];
    // Sort stable by descending priority so the first occurrence per logicalKey wins.
    const seenLogical = new Map(); // logicalKey -> winning {source, key}
    allFields
      .slice()
      .sort((a, b) => (SOURCE_PRIORITY[b.source] || 0) - (SOURCE_PRIORITY[a.source] || 0))
      .forEach((f) => {
        const lk = f.logicalKey || f.key;
        if (!seenLogical.has(lk)) {
          seenLogical.set(lk, { source: f.source, key: f.key });
        } else {
          const winner = seenLogical.get(lk);
          // Mark this field as a duplicate of the winning one.
          f.duplicateOf = winner.source;
          f.duplicateOfKey = winner.key;
        }
      });

    res.json({
      // Backward compatibility (existing UI keeps working):
      profileFields,
      intakeDemoFields: [...intakeDemoFields, ...intakeGuardianFieldsForApi],
      // New, structured payload:
      sections: [
        { id: 'profile', title: 'Profile', source: 'profile', fields: profileFields },
        { id: 'client_intake', title: 'Client (intake)', source: 'intake_client', fields: [
          ...intakeDemoFields.filter((f) => f.source === 'intake_demographics' || f.source === 'intake_client')
        ] },
        { id: 'guardian_intake', title: 'Guardian (intake)', source: 'intake_guardian', fields: intakeGuardianFieldsForApi },
      ],
      capturedAt,
      // Guardian / submission communication choices (also shown on client Communications tab)
      intakeCommunicationPreferences: {
        capturedAt,
        fields: intakeCommunicationPreferenceFields
      },
      ...(debug ? { _debug: debugInfo } : {})
    });
  } catch (e) {
    next(e);
  }
};

/** Parse supplied demographics before a client exists; no records are read or persisted. */
export const previewNewClientDemographics = async (req, res, next) => {
  try {
    if (!['super_admin', 'admin', 'support', 'staff', 'provider', 'provider_plus'].includes(String(req.user?.role || '').toLowerCase())) {
      return res.status(403).json({ error: { message: 'Access denied' } });
    }
    const { parseDemographicsPaste } = await import('../services/demographicsImport.service.js');
    res.json({ parsed: parseDemographicsPaste(req.body?.text || '') });
  } catch (error) { next(error); }
};

export const parseClientDemographicsImport = async (req, res, next) => {
  try {
    const clientId = parseInt(req.params.id, 10);
    if (!clientId) return res.status(400).json({ error: { message: 'Invalid client id' } });
    const userRole = String(req.user?.role || '').toLowerCase();
    const allowedRoles = ['super_admin', 'admin', 'support', 'staff', 'provider', 'provider_plus'];
    if (!allowedRoles.includes(userRole)) {
      return res.status(403).json({ error: { message: 'Access denied' } });
    }
    const access = await ensureAgencyAccessToClient({ userId: req.user.id, role: userRole, clientId });
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });

    const { parseDemographicsPaste } = await import('../services/demographicsImport.service.js');
    const parsed = parseDemographicsPaste(req.body?.text || '');
    if (req.body?.reviewContact === true) {
      const { requireClientChartImportAccess } = await import('../services/clientChartImportAccess.service.js');
      const scope = await requireClientChartImportAccess(req.user, clientId, req.get?.('X-Agency-Id') || null);
      const [[currentContact]] = await pool.execute('SELECT email, contact_phone AS contactPhone FROM clients WHERE id=? AND agency_id=?', [scope.clientId, scope.agencyId]);
      return res.set('Cache-Control', 'no-store').json({ parsed, currentContact: currentContact || {} });
    }
    return res.json({ parsed });
  } catch (e) {
    next(e);
  }
};

/**
 * Import reviewed demographics — encrypt envelope + update operational fields.
 * POST /api/clients/:id/demographics/import
 * Never used by note-generation AI payloads.
 */
export const importClientDemographics = async (req, res, next) => {
  try {
    const clientId = parseInt(req.params.id, 10);
    if (!clientId) return res.status(400).json({ error: { message: 'Invalid client id' } });
    const userRole = String(req.user?.role || '').toLowerCase();
    const allowedRoles = ['super_admin', 'admin', 'support', 'staff', 'provider', 'provider_plus'];
    if (!allowedRoles.includes(userRole)) {
      return res.status(403).json({ error: { message: 'Access denied' } });
    }
    const access = await ensureAgencyAccessToClient({ userId: req.user.id, role: userRole, clientId });
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });

    const {
      demographicsToClientPatch,
      applyGuardianContactOwnership,
      encryptDemographicsPayload,
      decryptDemographicsPayload,
      isDemographicsEncryptionConfigured,
      demographicsImportHasContent,
      clientHasDemographicsOnFile
    } = await import('../services/demographicsImport.service.js');

    const demo = req.body?.demographics || req.body || {};
    const parsed = {
      fullName: demo.fullName || demo.full_name || null,
      dateOfBirth: demo.dateOfBirth || demo.date_of_birth || null,
      addressStreet: demo.addressStreet || demo.address_street || null,
      addressLine2: demo.addressLine2 || demo.address_apt || null,
      addressCity: demo.addressCity || demo.address_city || null,
      addressState: demo.addressState || demo.address_state || null,
      addressZip: demo.addressZip || demo.address_zip || null,
      timezone: demo.timezone || null,
      contactPhone: demo.contactPhone || demo.contact_phone || null,
      textMessagesOk:
        demo.textMessagesOk === true || demo.textMessagesOk === false
          ? demo.textMessagesOk
          : null,
      email: demo.email || null,
      appointmentReminderType:
        demo.appointmentReminderType || demo.appointment_reminder_type || null,
      administrativeSex: demo.administrativeSex || demo.gender || null,
      preferredLanguage: demo.preferredLanguage || demo.preferred_language || null,
      grade: demo.grade || null
    };

    if (!demographicsImportHasContent(parsed)) {
      return res.status(400).json({
        error: {
          message:
            'No demographics values to import. Paste Legal Name, Date of Birth, and contact fields (not labels only), then review before saving.'
        }
      });
    }

    const classification = req.body?.recordsContactClassification;
    if (classification !== undefined && (!['dependent','independent'].includes(classification) ||
        ((parsed.email || parsed.contactPhone) && (req.body?.contactOwnerConfirmed !== true || !['client','guardian'].includes(req.body?.contactOwner))))) {
      return res.status(400).json({ error:{ message:'Confirm who owns the phone and email in Patient info before importing.' } });
    }
    const patch = demographicsToClientPatch(parsed);
    if (classification) patch.recordsContactClassification = classification;
    const merging = req.body?.mergeExisting === true;
    const current = merging || req.body?.contactOwner === 'guardian'
      ? await Client.findById(clientId, { includeSensitive: true }) : null;
    if (req.body?.contactOwner === 'client' && (parsed.contactPhone || parsed.email || !merging)) parsed.contactOwner = 'client';
    if (req.body?.contactOwner === 'guardian' && (parsed.contactPhone || parsed.email || !merging)) {
      applyGuardianContactOwnership(parsed, patch, current);
    }
    if (isDemographicsEncryptionConfigured()) {
      // Store as object for JSON columns (mysql2 serializes); avoid double-encoded strings.
      let demographics = parsed;
      if (merging && current?.demographics_phi_enc) {
        const saved = decryptDemographicsPayload(current.demographics_phi_enc);
        const supplied = Object.fromEntries(Object.entries(parsed).filter(([,value]) => value != null && value !== ''));
        demographics = { ...saved, ...supplied };
        if (parsed.contactOwner === 'guardian') {
          if (Object.hasOwn(patch, 'contact_phone')) demographics.contactPhone = patch.contact_phone;
          if (Object.hasOwn(patch, 'email')) demographics.email = patch.email;
          if (demographics.contactPhone == null && demographics.email == null) {
            demographics.appointmentReminderType = null;
            demographics.textMessagesOk = null;
          }
        } else if (parsed.contactOwner === 'client') {
          delete demographics.sourceContact;
        }
      }
      patch.demographics_phi_enc = encryptDemographicsPayload(demographics);
    } else {
      // Still persist operational fields; envelope skipped when no key configured
      console.warn('[importClientDemographics] encryption key not configured; storing operational fields only');
    }

    const updated = await Client.update(clientId, patch, req.user.id);
    // Avoid returning encryption envelope to clients unnecessarily
    if (updated && updated.demographics_phi_enc) {
      updated.demographics_phi_enc = { encrypted: true };
    }
    if (updated?.paper_packet_demo_candidate_enc) {
      updated.paper_packet_demo_on_file = true;
      delete updated.paper_packet_demo_candidate_enc;
    }
    if (updated) {
      updated.demographics_on_file = clientHasDemographicsOnFile(updated) || true;
    }
    return res.json({ client: updated, imported: Object.keys(patch) });
  } catch (e) {
    next(e);
  }
};

/**
 * Get client access log (admin/support/staff)
 * GET /api/clients/:id/access-log
 */
export const getClientAccessLog = async (req, res, next) => {
  try {
    const clientId = parseInt(req.params.id, 10);
    if (!clientId) return res.status(400).json({ error: { message: 'Invalid client id' } });

    const userRole = String(req.user?.role || '').toLowerCase();
    if (!['super_admin', 'admin', 'support', 'staff'].includes(userRole)) {
      return res.status(403).json({ error: { message: 'Access denied' } });
    }

    const access = await ensureAgencyAccessToClient({ userId: req.user.id, role: userRole, clientId });
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });

    const [rows] = await pool.execute(
      `SELECT l.*,
              u.first_name AS user_first_name,
              u.last_name AS user_last_name,
              u.email AS user_email
       FROM client_access_logs l
       LEFT JOIN users u ON u.id = l.user_id
       WHERE l.client_id = ?
       ORDER BY l.created_at DESC
       LIMIT 200`,
      [clientId]
    );

    res.json(rows || []);
  } catch (e) {
    next(e);
  }
};

/**
 * Mark client notes as read for the current user (per-client thread).
 * POST /api/clients/:id/notes/read
 */
export const markClientNotesRead = async (req, res, next) => {
  try {
    const clientId = parseInt(req.params.id, 10);
    if (!clientId) return res.status(400).json({ error: { message: 'Invalid client id' } });

    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ error: { message: 'Not authenticated' } });

    // Permission check: reuse the same access rule as notes fetch.
    const currentClient = await Client.findById(clientId);
    if (!currentClient) return res.status(404).json({ error: { message: 'Client not found' } });

    if (req.user.role !== 'super_admin') {
      const userAgencies = await User.getAgencies(userId);
      const userOrgIds = (userAgencies || []).map(a => a.id);
      const hasAgencyAccess = userOrgIds.includes(currentClient.agency_id);
      const hasSchoolAccess = userOrgIds.includes(currentClient.organization_id);
      if (String(req.user.role || '').toLowerCase() === 'school_staff') {
        const canAccessClient = await ClientSchoolStaffRoiAccess.schoolStaffHasActiveRoiAccess({
          clientId,
          schoolOrganizationId: currentClient.organization_id,
          schoolStaffUserId: userId
        });
        if (!canAccessClient) {
          return res.status(403).json({ error: { message: 'ROI access required to mark notes as read' } });
        }
      }
      if (!hasAgencyAccess && !hasSchoolAccess) {
        return res.status(403).json({ error: { message: 'You do not have access to this client' } });
      }
    }

    const providerAccess = await ensureAssignedProviderClientAccess({
      userId,
      role: req.user.role,
      clientId,
      client: currentClient
    });
    if (!providerAccess.ok) {
      return res.status(providerAccess.status).json({ error: { message: providerAccess.message } });
    }

    // Best-effort insert/update; table may not exist yet in older environments.
    try {
      await pool.execute(
        `INSERT INTO client_note_reads (client_id, user_id, last_read_at)
         VALUES (?, ?, CURRENT_TIMESTAMP)
         ON DUPLICATE KEY UPDATE last_read_at = CURRENT_TIMESTAMP`,
        [clientId, userId]
      );
    } catch (e) {
      const msg = String(e?.message || '');
      const missing = msg.includes("doesn't exist") || msg.includes('ER_NO_SUCH_TABLE');
      if (!missing) throw e;
    }

    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
};

const isBackofficeRole = (role) => {
  const r = String(role || '').toLowerCase();
  return r === 'super_admin' || r === 'admin' || r === 'support' || r === 'staff';
};

async function ensureAgencyAccessToClient({ userId, role, clientId }) {
  const access = await resolveClientRecordAccess({ userId, role, clientId });
  if (!access.ok) {
    return { ok: false, status: access.status, message: access.message, client: access.client };
  }
  return { ok: true, client: access.client };
}

async function isOrgLinkedToAgency({ connection, agencyId, organizationId }) {
  // Prefer organization_affiliations; fall back to legacy agency_schools.
  const [rows] = await connection.execute(
    `SELECT id
     FROM organization_affiliations
     WHERE agency_id = ? AND organization_id = ? AND is_active = TRUE
     LIMIT 1`,
    [agencyId, organizationId]
  );
  if (rows?.[0]?.id) return true;
  try {
    const [legacy] = await connection.execute(
      `SELECT id
       FROM agency_schools
       WHERE agency_id = ? AND school_organization_id = ? AND (is_active = TRUE OR is_active IS NULL)
       LIMIT 1`,
      [agencyId, organizationId]
    );
    return !!legacy?.[0]?.id;
  } catch (e) {
    const msg = String(e?.message || '');
    const missing = msg.includes("doesn't exist") || msg.includes('ER_NO_SUCH_TABLE');
    if (missing) return false;
    throw e;
  }
}

/**
 * List client affiliations (multi-org)
 * GET /api/clients/:id/affiliations
 */
export const listClientAffiliations = async (req, res, next) => {
  try {
    const clientId = parseInt(req.params.id, 10);
    if (!clientId) return res.status(400).json({ error: { message: 'Invalid client id' } });

    const userId = req.user.id;
    const role = req.user.role;
    let careReadClient;
    if (!isBackofficeRole(role)) {
      const client = await Client.findById(clientId);
      if (!await canReadClientCareContext({ userId, role, client })) return res.status(403).json({ error: { message: 'Assigned clinician or supervisor access is required.' } });
      careReadClient = client;
    }

    const access = careReadClient ? { ok: true, client: careReadClient } : await ensureAgencyAccessToClient({ userId, role, clientId });
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });

    try {
      const [rows] = await pool.execute(
        `SELECT coa.organization_id,
                coa.is_primary,
                coa.is_active,
                org.name AS organization_name,
                org.slug AS organization_slug,
                org.organization_type
         FROM client_organization_assignments coa
         JOIN agencies org ON org.id = coa.organization_id
         WHERE coa.client_id = ?
           AND coa.is_active = TRUE
         ORDER BY coa.is_primary DESC, org.name ASC`,
        [clientId]
      );
      return res.json(rows || []);
    } catch (e) {
      const msg = String(e?.message || '');
      const missing = msg.includes("doesn't exist") || msg.includes('ER_NO_SUCH_TABLE');
      if (!missing) throw e;
      // Fallback: legacy single org
      const c = access.client;
      return res.json(
        c?.organization_id
          ? [
              {
                organization_id: c.organization_id,
                is_primary: true,
                is_active: true,
                organization_name: c.organization_name || null,
                organization_slug: c.organization_slug || null,
                organization_type: null
              }
            ]
          : []
      );
    }
  } catch (e) {
    next(e);
  }
};

/**
 * List client agency affiliations (multi-agency)
 * GET /api/clients/:id/agency-affiliations
 */
export const listClientAgencyAffiliations = async (req, res, next) => {
  try {
    const clientId = parseInt(req.params.id, 10);
    if (!clientId) return res.status(400).json({ error: { message: 'Invalid client id' } });

    const userId = req.user.id;
    const role = req.user.role;
    let careReadClient;
    if (!isBackofficeRole(role)) {
      const client = await Client.findById(clientId);
      if (!await canReadClientCareContext({ userId, role, client })) return res.status(403).json({ error: { message: 'Assigned clinician or supervisor access is required.' } });
      careReadClient = client;
    }

    const access = careReadClient ? { ok: true, client: careReadClient } : await ensureAgencyAccessToClient({ userId, role, clientId });
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });

    // Best-effort: table may not exist yet; booking-default columns land in migration 1324.
    try {
      let rows;
      try {
        const [r] = await pool.execute(
          `SELECT ca.agency_id,
                  ca.is_primary,
                  ca.is_active,
                  ca.default_office_location_id,
                  ca.default_place_of_service,
                  ca.default_service_location_id,
                  a.name AS agency_name,
                  a.organization_type AS agency_organization_type
           FROM client_agency_assignments ca
           LEFT JOIN agencies a ON a.id = ca.agency_id
           WHERE ca.client_id = ?
             AND ca.is_active = TRUE
             AND LOWER(TRIM(COALESCE(a.organization_type, 'agency'))) = 'agency'
           ORDER BY ca.is_primary DESC, a.name ASC`,
          [clientId]
        );
        rows = r;
      } catch (colErr) {
        const m = String(colErr?.message || '');
        if (!m.includes('Unknown column')) throw colErr;
        const [r] = await pool.execute(
          `SELECT ca.agency_id,
                  ca.is_primary,
                  ca.is_active,
                  a.name AS agency_name,
                  a.organization_type AS agency_organization_type
           FROM client_agency_assignments ca
           LEFT JOIN agencies a ON a.id = ca.agency_id
           WHERE ca.client_id = ?
             AND ca.is_active = TRUE
             AND LOWER(TRIM(COALESCE(a.organization_type, 'agency'))) = 'agency'
           ORDER BY ca.is_primary DESC, a.name ASC`,
          [clientId]
        );
        rows = r;
      }
      return res.json((rows || []).map(row => {
        if (Number(row.agency_id) !== Number(access.client?.agency_id)) return row;
        // Older office edits only saved clients.*; show those chart defaults until
        // the next explicit save synchronizes the membership as well.
        return {
          ...row,
          default_office_location_id: row.default_office_location_id ?? access.client.default_office_location_id ?? null,
          default_place_of_service: row.default_place_of_service ?? access.client.default_place_of_service ?? null,
          default_service_location_id: row.default_service_location_id ?? access.client.default_service_location_id ?? null
        };
      }));
    } catch (e) {
      const msg = String(e?.message || '');
      const missing = msg.includes("doesn't exist") || msg.includes('ER_NO_SUCH_TABLE');
      if (!missing) throw e;
      const c = access.client;
      return res.json(
        c?.agency_id
          ? [{ agency_id: c.agency_id, is_primary: true, is_active: true, agency_name: c.agency_name || null }]
          : []
      );
    }
  } catch (e) {
    next(e);
  }
};

/**
 * Add/update a client agency affiliation (and optionally set primary / booking defaults)
 * POST /api/clients/:id/agency-affiliations
 * body: { agency_id, is_primary?, default_office_location_id?, default_place_of_service?, default_service_location_id? }
 */
export const upsertClientAgencyAffiliation = async (req, res, next) => {
  try {
    const clientId = parseInt(req.params.id, 10);
    if (!clientId) return res.status(400).json({ error: { message: 'Invalid client id' } });
    const agencyId = parseInt(req.body?.agency_id, 10);
    if (!agencyId) return res.status(400).json({ error: { message: 'agency_id is required' } });
    const makePrimary = req.body?.is_primary === true || req.body?.is_primary === 'true' || req.body?.is_primary === 1 || req.body?.is_primary === '1';
    const hasOfficeDefault = Object.prototype.hasOwnProperty.call(req.body || {}, 'default_office_location_id');
    const hasPosDefault = Object.prototype.hasOwnProperty.call(req.body || {}, 'default_place_of_service');
    const hasServiceLocDefault = Object.prototype.hasOwnProperty.call(req.body || {}, 'default_service_location_id');
    const defaultOfficeLocationId = hasOfficeDefault
      ? (req.body.default_office_location_id == null || req.body.default_office_location_id === ''
        ? null
        : parseInt(req.body.default_office_location_id, 10) || null)
      : undefined;
    const defaultPlaceOfService = hasPosDefault
      ? (req.body.default_place_of_service == null || req.body.default_place_of_service === ''
        ? null
        : String(req.body.default_place_of_service).trim() || null)
      : undefined;
    const defaultServiceLocationId = hasServiceLocDefault
      ? (req.body.default_service_location_id == null || req.body.default_service_location_id === ''
        ? null
        : parseInt(req.body.default_service_location_id, 10) || null)
      : undefined;

    const userId = req.user.id;
    const role = req.user.role;
    if (!isBackofficeRole(role)) return res.status(403).json({ error: { message: 'Admin access required' } });

    const access = await ensureAgencyAccessToClient({ userId, role, clientId });
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });

    const targetAgency = await Agency.findById(agencyId);
    if (!targetAgency) return res.status(404).json({ error: { message: 'Agency not found' } });
    if (String(targetAgency.organization_type || 'agency').toLowerCase() !== 'agency') {
      return res.status(400).json({
        error: { message: 'Agency memberships must use agency organizations (not schools, programs, or clinical orgs)' }
      });
    }

    // Ensure the user has access to the target tenant unless super_admin.
    // Admins may add a client to any other tenant they administer (e.g. ITSCO → NLU).
    if (String(role || '').toLowerCase() !== 'super_admin') {
      const orgs = await User.getAgencies(userId);
      const has = (orgs || []).some(
        (o) =>
          Number(o?.id) === Number(agencyId) &&
          String(o?.organization_type || 'agency').toLowerCase() === 'agency'
      );
      if (!has) return res.status(403).json({ error: { message: 'You do not have access to this agency' } });
    }

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();

      // Best-effort: table may not exist yet. If missing, fall back to updating clients.agency_id only.
      let tableExists = true;
      try {
        await connection.execute(`SELECT 1 FROM client_agency_assignments LIMIT 1`);
      } catch (e) {
        const msg = String(e?.message || '');
        const missing = msg.includes("doesn't exist") || msg.includes('ER_NO_SUCH_TABLE');
        if (missing) tableExists = false;
        else throw e;
      }

      if (tableExists) {
        await connection.execute(
          `INSERT INTO client_agency_assignments (client_id, agency_id, is_primary, is_active)
           VALUES (?, ?, ?, TRUE)
           ON DUPLICATE KEY UPDATE is_active = TRUE, is_primary = GREATEST(is_primary, VALUES(is_primary))`,
          [clientId, agencyId, makePrimary ? 1 : 0]
        );
        if (makePrimary) {
          await connection.execute(
            `UPDATE client_agency_assignments
             SET is_primary = CASE WHEN agency_id = ? THEN TRUE ELSE FALSE END
             WHERE client_id = ?`,
            [agencyId, clientId]
          );
        }

        if (hasOfficeDefault || hasPosDefault || hasServiceLocDefault) {
          try {
            const sets = [];
            const params = [];
            if (hasOfficeDefault) {
              sets.push('default_office_location_id = ?');
              params.push(defaultOfficeLocationId);
            }
            if (hasPosDefault) {
              sets.push('default_place_of_service = ?');
              params.push(defaultPlaceOfService);
            }
            if (hasServiceLocDefault) {
              sets.push('default_service_location_id = ?');
              params.push(defaultServiceLocationId);
            }
            if (sets.length) {
              params.push(clientId, agencyId);
              await connection.execute(
                `UPDATE client_agency_assignments SET ${sets.join(', ')} WHERE client_id = ? AND agency_id = ?`,
                params
              );
            }
          } catch (colErr) {
            const m = String(colErr?.message || '');
            if (!m.includes('Unknown column')) throw colErr;
          }
        }
      }

      if (makePrimary) {
        // Switching primary agency changes agency-scoped fields; reset to avoid cross-agency foreign keys.
        await connection.execute(
          `UPDATE clients
           SET agency_id = ?,
               client_status_id = NULL,
               paperwork_status_id = NULL,
               insurance_type_id = NULL,
               updated_by_user_id = ?,
               last_activity_at = CURRENT_TIMESTAMP
           WHERE id = ?`,
          [agencyId, userId, clientId]
        );

        // A chart switch must use the selected agency’s defaults, never the old agency’s office.
        try {
          const { bookingDefaultsForChartAgency } = await import('../services/clientAssignmentScope.service.js');
          const defaults = await bookingDefaultsForChartAgency({
            clientId, agencyId, previousClient: access.client,
            explicitDefaults: {
              default_office_location_id: defaultOfficeLocationId,
              default_place_of_service: defaultPlaceOfService,
              default_service_location_id: defaultServiceLocationId
            }
          }, connection);
          await connection.execute(
            `UPDATE clients SET default_office_location_id = ?, default_place_of_service = ?, default_service_location_id = ? WHERE id = ?`,
            [defaults.default_office_location_id, defaults.default_place_of_service, defaults.default_service_location_id, clientId]
          );
        } catch (colErr) {
          const m = String(colErr?.message || '');
          if (!m.includes('Unknown column')) throw colErr;
        }
      } else if (hasOfficeDefault || hasPosDefault || hasServiceLocDefault) {
        // If this membership is already primary, keep clients.* booking defaults aligned.
        try {
          const [pri] = await connection.execute(
            `SELECT is_primary FROM client_agency_assignments
             WHERE client_id = ? AND agency_id = ? AND is_active = TRUE LIMIT 1`,
            [clientId, agencyId]
          );
          const isPri = pri?.[0]?.is_primary === 1 || pri?.[0]?.is_primary === true
            || Number(access.client?.agency_id) === Number(agencyId);
          if (isPri) {
            const sets = [];
            const params = [];
            if (hasOfficeDefault) {
              sets.push('default_office_location_id = ?');
              params.push(defaultOfficeLocationId);
            }
            if (hasPosDefault) {
              sets.push('default_place_of_service = ?');
              params.push(defaultPlaceOfService);
            }
            if (hasServiceLocDefault) {
              sets.push('default_service_location_id = ?');
              params.push(defaultServiceLocationId);
            }
            if (sets.length) {
              params.push(clientId);
              await connection.execute(`UPDATE clients SET ${sets.join(', ')} WHERE id = ?`, params);
            }
          }
        } catch (colErr) {
          const m = String(colErr?.message || '');
          if (!m.includes('Unknown column') && !m.includes("doesn't exist")) throw colErr;
        }
      }

      await connection.commit();
    } catch (e) {
      try { await connection.rollback(); } catch { /* ignore */ }
      throw e;
    } finally {
      connection.release();
    }

    const updated = await Client.findById(clientId, { includeSensitive: true });
    res.json({ ok: true, client: updated });
  } catch (e) {
    next(e);
  }
};

/**
 * Archive or permanently remove a client agency affiliation.
 * DELETE /api/clients/:id/agency-affiliations/:agencyId
 * - Admin / support / staff: soft-archive only (is_active = false)
 * - Super admin: soft-archive by default; pass ?hard=1 to permanently delete the membership row
 */
export const removeClientAgencyAffiliation = async (req, res, next) => {
  try {
    const clientId = parseInt(req.params.id, 10);
    const agencyId = parseInt(req.params.agencyId, 10);
    if (!clientId || !agencyId) return res.status(400).json({ error: { message: 'Invalid ids' } });

    const userId = req.user.id;
    const role = String(req.user.role || '').toLowerCase();
    if (!isBackofficeRole(role)) return res.status(403).json({ error: { message: 'Admin access required' } });

    const access = await ensureAgencyAccessToClient({ userId, role, clientId });
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });

    const hard =
      role === 'super_admin' &&
      (req.query?.hard === '1' ||
        req.query?.hard === 'true' ||
        req.body?.hard === true ||
        req.body?.hard === '1' ||
        req.body?.hard === 1);

    if (hard === false && role !== 'super_admin' && !['admin', 'support', 'staff'].includes(role)) {
      return res.status(403).json({ error: { message: 'Not allowed' } });
    }

    // Best-effort: table may not exist yet.
    try {
      const [rows] = await pool.execute(
        `SELECT agency_id, is_primary
         FROM client_agency_assignments
         WHERE client_id = ? AND agency_id = ?
         LIMIT 1`,
        [clientId, agencyId]
      );
      const row = rows?.[0] || null;
      if (!row) return res.json({ ok: true, archived: false, removed: false });
      if (row.is_primary === 1 || row.is_primary === true) {
        return res.status(400).json({
          error: { message: 'Cannot archive or remove the primary tenant. Switch chart context to another tenant first.' }
        });
      }

      if (hard) {
        await pool.execute(
          `DELETE FROM client_agency_assignments WHERE client_id = ? AND agency_id = ?`,
          [clientId, agencyId]
        );
        return res.json({ ok: true, archived: false, removed: true });
      }

      await pool.execute(
        `UPDATE client_agency_assignments
         SET is_active = FALSE
         WHERE client_id = ? AND agency_id = ?`,
        [clientId, agencyId]
      );
      return res.json({ ok: true, archived: true, removed: false });
    } catch (e) {
      const msg = String(e?.message || '');
      const missing = msg.includes("doesn't exist") || msg.includes('ER_NO_SUCH_TABLE');
      if (!missing) throw e;
      // No-op if table missing.
    }

    res.json({ ok: true, archived: false, removed: false });
  } catch (e) {
    next(e);
  }
};

/**
 * Add/update a client affiliation
 * POST /api/clients/:id/affiliations
 * body: { organization_id, is_primary?, agency_id? }
 * agency_id scopes the org link check to a specific tenant membership (multi-tenant clients).
 */
export const upsertClientAffiliation = async (req, res, next) => {
  try {
    const clientId = parseInt(req.params.id, 10);
    if (!clientId) return res.status(400).json({ error: { message: 'Invalid client id' } });
    const orgId = parseInt(req.body?.organization_id, 10);
    if (!orgId) return res.status(400).json({ error: { message: 'organization_id is required' } });
    const makePrimary = req.body?.is_primary === true || req.body?.is_primary === 'true' || req.body?.is_primary === 1 || req.body?.is_primary === '1';
    const scopedAgencyId = req.body?.agency_id != null && req.body?.agency_id !== ''
      ? parseInt(req.body.agency_id, 10)
      : null;

    const userId = req.user.id;
    const role = req.user.role;
    if (!isBackofficeRole(role)) return res.status(403).json({ error: { message: 'Admin access required' } });

    const access = await ensureAgencyAccessToClient({ userId, role, clientId });
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const client = access.client;

      // Ensure the org exists and is a child org type
      const org = await Agency.findById(orgId);
      if (!org) {
        await connection.rollback();
        return res.status(404).json({ error: { message: 'Organization not found' } });
      }
      const t = String(org.organization_type || 'agency').toLowerCase();
      if (!['school', 'program', 'learning', 'clinical'].includes(t)) {
        await connection.rollback();
        return res.status(400).json({ error: { message: 'Affiliations must be school/program/learning/clinical organizations' } });
      }

      // Resolve which tenant(s) may own this affiliation.
      let candidateAgencyIds = [];
      if (scopedAgencyId) {
        candidateAgencyIds = [scopedAgencyId];
      } else {
        try {
          const [mem] = await connection.execute(
            `SELECT agency_id FROM client_agency_assignments
             WHERE client_id = ? AND is_active = TRUE`,
            [clientId]
          );
          candidateAgencyIds = (mem || []).map((r) => Number(r.agency_id)).filter(Boolean);
        } catch {
          candidateAgencyIds = [];
        }
        if (!candidateAgencyIds.length && client?.agency_id) {
          candidateAgencyIds = [Number(client.agency_id)];
        }
      }

      // Ensure client has membership in scoped tenant when provided.
      if (scopedAgencyId && String(role || '').toLowerCase() !== 'super_admin') {
        const hasMembership = candidateAgencyIds.includes(Number(scopedAgencyId))
          || Number(client?.agency_id) === Number(scopedAgencyId);
        if (!hasMembership) {
          // Allow if membership row exists (candidate list) — re-check membership table
          const [chk] = await connection.execute(
            `SELECT 1 FROM client_agency_assignments
             WHERE client_id = ? AND agency_id = ? AND is_active = TRUE LIMIT 1`,
            [clientId, scopedAgencyId]
          ).catch(() => [[]]);
          if (!chk?.length && Number(client?.agency_id) !== Number(scopedAgencyId)) {
            await connection.rollback();
            return res.status(400).json({ error: { message: 'Client is not a member of the selected tenant' } });
          }
        }
      }

      let linked = false;
      for (const aid of candidateAgencyIds) {
        // eslint-disable-next-line no-await-in-loop
        linked = await isOrgLinkedToAgency({ connection, agencyId: aid, organizationId: orgId });
        if (linked) break;
      }
      if (!linked && String(role || '').toLowerCase() !== 'super_admin') {
        await connection.rollback();
        return res.status(400).json({ error: { message: 'Selected organization is not linked to this tenant' } });
      }

      // Upsert affiliation
      await connection.execute(
        `INSERT INTO client_organization_assignments (client_id, organization_id, is_primary, is_active)
         VALUES (?, ?, ?, TRUE)
         ON DUPLICATE KEY UPDATE is_active = TRUE, is_primary = GREATEST(is_primary, VALUES(is_primary))`,
        [clientId, orgId, makePrimary ? 1 : 0]
      );

      if (makePrimary) {
        // Ensure only one primary and keep legacy primary org column in sync.
        await connection.execute(
          `UPDATE client_organization_assignments
           SET is_primary = CASE WHEN organization_id = ? THEN TRUE ELSE FALSE END
           WHERE client_id = ?`,
          [orgId, clientId]
        );
        await connection.execute(`UPDATE clients SET organization_id = ?, updated_by_user_id = ? WHERE id = ?`, [orgId, userId, clientId]);
      }

      await connection.commit();
      // Return updated list
      const [rows] = await pool.execute(
        `SELECT coa.organization_id,
                coa.is_primary,
                coa.is_active,
                org.name AS organization_name,
                org.slug AS organization_slug,
                org.organization_type
         FROM client_organization_assignments coa
         JOIN agencies org ON org.id = coa.organization_id
         WHERE coa.client_id = ?
           AND coa.is_active = TRUE
         ORDER BY coa.is_primary DESC, org.name ASC`,
        [clientId]
      );
      res.status(201).json(rows || []);
    } catch (e) {
      try { await connection.rollback(); } catch { /* ignore */ }
      throw e;
    } finally {
      connection.release();
    }
  } catch (e) {
    next(e);
  }
};

/**
 * Remove a client affiliation (also deactivates provider assignments for that org and refunds slots).
 * DELETE /api/clients/:id/affiliations/:organizationId
 */
export const removeClientAffiliation = async (req, res, next) => {
  try {
    const clientId = parseInt(req.params.id, 10);
    const orgId = parseInt(req.params.organizationId, 10);
    if (!clientId || !orgId) return res.status(400).json({ error: { message: 'Invalid ids' } });

    const userId = req.user.id;
    const role = req.user.role;
    if (!isBackofficeRole(role)) return res.status(403).json({ error: { message: 'Admin access required' } });

    const access = await ensureAgencyAccessToClient({ userId, role, clientId });
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });

    if (req.query.removeProgram === 'true') {
      const agencyId = Number(req.get('X-Agency-Id'));
      if (!Number.isSafeInteger(agencyId) || agencyId !== Number(access.client.agency_id)) {
        return res.status(400).json({error:{message:'Open the program from this client’s agency.'}});
      }
      const { removeClientProgram } = await import('../services/clientProgramRemoval.service.js');
      const result = await removeClientProgram({clientId,agencyId,organizationId:orgId,actorUserId:userId});
      await logAuditEvent(req,{actionType:'client_program_affiliation_removed',agencyId,targetType:'client',targetId:clientId,
        metadata:{organizationId:orgId,servicesRetained:result.servicesRetained || 0}});
      return res.json(result);
    }

    const importAgencyId = Number(req.query?.importAgencyId || 0);
    const replacementSchoolId = Number(req.query?.replacementSchoolId || 0);
    if (req.query?.importAgencyId != null && (!Number.isSafeInteger(importAgencyId) || importAgencyId < 1
        || Number(req.get('X-Agency-Id')) !== importAgencyId
        || Number(access.client.agency_id) !== importAgencyId
        || !Number.isSafeInteger(replacementSchoolId) || replacementSchoolId < 0 || replacementSchoolId === orgId)) {
      return res.status(400).json({ error: { message: 'Choose a replacement school in this client’s agency.' } });
    }

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();

      const [[chart]] = await connection.execute(
        `SELECT c.agency_id,c.organization_id,c.provider_id,
           (SELECT s.status_key FROM client_statuses s WHERE s.id=c.client_status_id) AS status_key
         FROM clients c WHERE c.id=? FOR UPDATE`, [clientId]
      );
      if (importAgencyId && (Number(chart?.agency_id) !== importAgencyId
        || !await isOrgLinkedToAgency({ connection, agencyId: importAgencyId, organizationId: orgId })
        || (await Agency.findById(orgId))?.organization_type !== 'school')) {
        await connection.rollback();
        return res.status(404).json({ error: { message: 'School affiliation is unavailable for this client.' } });
      }
      // The import can replace the school and remove the old affiliation in one transaction.
      const [primaryRows] = await connection.execute(
        `SELECT is_primary, is_active FROM client_organization_assignments WHERE client_id = ? AND organization_id = ? LIMIT 1 FOR UPDATE`,
        [clientId, orgId]
      );
      const isPrimary = Number(primaryRows?.[0]?.is_primary) === 1 || Number(chart?.organization_id) === orgId;
      if (!importAgencyId && primaryRows?.[0]?.is_primary) {
        await connection.rollback();
        return res.status(400).json({ error: { message: 'Cannot remove the primary affiliation. Set a different primary first.' } });
      }

      if (importAgencyId && !isPrimary && !Number(primaryRows?.[0]?.is_active)) {
        await connection.commit();
        return res.json({ ok: true, organizationId: Number(chart.organization_id) || null });
      }

      let nextOrganizationId = Number(chart?.organization_id) || null;
      if (importAgencyId && isPrimary) {
        if (replacementSchoolId) {
          const [[replacement]] = await connection.execute(
            `SELECT a.id FROM client_organization_assignments coa JOIN agencies a ON a.id=coa.organization_id
             WHERE coa.client_id=? AND coa.organization_id=? AND coa.is_active=1
               AND a.organization_type='school' AND a.is_active=1 AND COALESCE(a.is_archived,0)=0`,
            [clientId, replacementSchoolId]
          );
          if (!replacement || !await isOrgLinkedToAgency({connection, agencyId: importAgencyId, organizationId: replacementSchoolId})) {
            await connection.rollback();
            return res.status(400).json({ error: { message: 'Choose a school already linked to this chart in this agency.' } });
          }
        }
        nextOrganizationId = replacementSchoolId || importAgencyId;
        await connection.execute(
          'UPDATE client_organization_assignments SET is_primary=(is_active=1 AND organization_id=?) WHERE client_id=? AND (is_primary=1 OR organization_id=?)',
          [nextOrganizationId, clientId, nextOrganizationId]
        );
      }

      // Refund slots for all active provider assignments in this org and deactivate them.
      let removedCurrentProvider = false;
      try {
        const [assignRows] = await connection.execute(
          `SELECT id, provider_user_id, service_day
           FROM client_provider_assignments
           WHERE client_id = ? AND organization_id = ? AND is_active = TRUE
           FOR UPDATE`,
          [clientId, orgId]
        );
        removedCurrentProvider = assignRows.some(row => Number(row.provider_user_id) === Number(chart?.provider_id));
        for (const a of assignRows) {
          if (a?.provider_user_id && a?.service_day && (!importAgencyId || clientStatusConsumesProviderSlot(chart.status_key))) {
            // eslint-disable-next-line no-await-in-loop
            await adjustProviderSlots(connection, { providerUserId: a.provider_user_id, schoolId: orgId, dayOfWeek: a.service_day, delta: +1 });
          }
          // eslint-disable-next-line no-await-in-loop
          await connection.execute(
            `UPDATE client_provider_assignments SET is_active = FALSE, is_primary = FALSE, updated_by_user_id = ? WHERE id = ?`,
            [userId, a.id]
          );
        }
      } catch (e) {
        const msg = String(e?.message || '');
        const missing = msg.includes("doesn't exist") || msg.includes('ER_NO_SUCH_TABLE');
        if (!missing) throw e;
      }

      // Deactivate affiliation
      await connection.execute(
        `UPDATE client_organization_assignments
         SET is_active = FALSE, is_primary = FALSE, updated_at = CURRENT_TIMESTAMP
         WHERE client_id = ? AND organization_id = ?`,
        [clientId, orgId]
      );

      if (importAgencyId && (isPrimary || removedCurrentProvider)) {
        const [[provider]] = nextOrganizationId && nextOrganizationId !== importAgencyId ? await connection.execute(
          `SELECT a.provider_user_id,a.service_day FROM client_provider_assignments a
            JOIN users u ON u.id=a.provider_user_id AND u.is_active=1 AND COALESCE(u.is_archived,0)=0 AND u.terminated_at IS NULL
            WHERE a.client_id=? AND a.organization_id=? AND a.is_active=1
            ORDER BY a.is_primary DESC,a.id LIMIT 1`, [clientId, nextOrganizationId]
        ) : [[]];
        await connection.execute(
          "UPDATE clients SET organization_id=?,provider_id=?,service_day=?,client_type=IF(client_type='school' AND ?,'clinical',client_type),updated_by_user_id=? WHERE id=? AND agency_id=?",
          [nextOrganizationId, provider?.provider_user_id || null, provider?.service_day || null, nextOrganizationId === importAgencyId, userId, clientId, importAgencyId]
        );
      }

      if (importAgencyId) {
        // Clear defaults tied to the removed school while preserving explicit office settings.
        for (const table of ['clients', 'client_agency_assignments']) {
          const clientColumn = table === 'clients' ? 'id' : 'client_id';
          await connection.execute(
            `UPDATE ${table} c LEFT JOIN agency_service_locations l ON l.id=c.default_service_location_id
             SET c.default_place_of_service=CASE WHEN c.default_place_of_service='03' THEN NULL ELSE c.default_place_of_service END,
                 c.default_service_location_id=NULL
             WHERE c.${clientColumn}=? AND c.agency_id=?
               AND (l.school_organization_id=? OR (? AND c.default_place_of_service='03' AND l.id IS NULL))`,
            [clientId, importAgencyId, orgId, isPrimary]
          );
        }
        await connection.execute(
          `UPDATE client_service_enrollments SET is_active=0,service_status='discontinued',ended_at=UTC_TIMESTAMP(),updated_by_user_id=?
           WHERE client_id=? AND agency_id=? AND organization_id=? AND is_active=1`,
          [userId, clientId, importAgencyId, orgId]
        );
        await connection.execute(
          "UPDATE school_client_status_email_states SET state_hash='' WHERE client_id=? AND school_organization_id=?",
          [clientId, orgId]
        );
        await connection.execute(
          "UPDATE school_client_status_emails SET delivery_status='obsolete' WHERE client_id=? AND school_organization_id=? AND delivery_status='pending'",
          [clientId, orgId]
        );
        await connection.execute(
          `INSERT INTO client_status_history (client_id,changed_by_user_id,field_changed,from_value,to_value,note)
           VALUES (?,?,'school_affiliation',?,?,?)`,
          [clientId, userId, String(orgId), isPrimary && replacementSchoolId ? String(replacementSchoolId) : 'removed',
            'Removed a school affiliation.']
        );
      }

      await connection.commit();
      if (importAgencyId) {
        await logAuditEvent(req, { actionType: 'client_import_school_affiliation_removed', agencyId: importAgencyId,
          targetType: 'client', targetId: clientId, metadata: { organizationId: orgId, replacementSchoolId: replacementSchoolId || null } });
      }
      res.json(importAgencyId ? { ok: true, organizationId: nextOrganizationId } : { ok: true });
    } catch (e) {
      try { await connection.rollback(); } catch { /* ignore */ }
      throw e;
    } finally {
      connection.release();
    }
  } catch (e) {
    next(e);
  }
};

/**
 * List provider assignments for a client (optionally scoped to an org).
 * GET /api/clients/:id/provider-assignments?organizationId=123
 */
export const listClientProviderAssignments = async (req, res, next) => {
  try {
    const clientId = parseInt(req.params.id, 10);
    if (!clientId) return res.status(400).json({ error: { message: 'Invalid client id' } });
    const orgId = req.query?.organizationId ? parseInt(req.query.organizationId, 10) : null;

    const userId = req.user.id;
    const role = req.user.role;
    if (!isBackofficeRole(role)) return res.status(403).json({ error: { message: 'Admin access required' } });

    const access = await ensureAgencyAccessToClient({ userId, role, clientId });
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });

    const where = ['cpa.client_id = ?', 'cpa.is_active = TRUE'];
    const vals = [clientId];
    if (orgId) {
      where.push('cpa.organization_id = ?');
      vals.push(orgId);
    }

    try {
      const [rows] = await pool.execute(
        `SELECT cpa.id,
                cpa.client_id,
                cpa.organization_id,
                org.name AS organization_name,
                org.slug AS organization_slug,
                org.organization_type,
                cpa.provider_user_id,
                u.first_name AS provider_first_name,
                u.last_name AS provider_last_name,
                cpa.service_day,
                cpa.is_primary,
                cpa.created_at,
                cpa.updated_at
         FROM client_provider_assignments cpa
         JOIN agencies org ON org.id = cpa.organization_id
         JOIN users u ON u.id = cpa.provider_user_id
         WHERE ${where.join(' AND ')}
         ORDER BY org.name ASC, u.last_name ASC, u.first_name ASC`,
        vals
      );
      const deduped = [];
      const seenNullDay = new Set();
      for (const row of rows || []) {
        if (row.service_day == null) {
          const key = `${row.organization_id}:${row.provider_user_id}`;
          if (seenNullDay.has(key)) continue;
          seenNullDay.add(key);
        }
        deduped.push(row);
      }
      return res.json(deduped);
    } catch (e) {
      const msg = String(e?.message || '');
      const missingTable = msg.includes("doesn't exist") || msg.includes('ER_NO_SUCH_TABLE');
      if (missingTable) return res.json([]);
      const missingIsPrimary = msg.includes('Unknown column') && msg.includes('cpa.is_primary');
      if (!missingIsPrimary) throw e;

      // Backward-compatible DB: no cpa.is_primary column yet.
      const [rows] = await pool.execute(
        `SELECT cpa.id,
                cpa.client_id,
                cpa.organization_id,
                org.name AS organization_name,
                org.slug AS organization_slug,
                org.organization_type,
                cpa.provider_user_id,
                u.first_name AS provider_first_name,
                u.last_name AS provider_last_name,
                cpa.service_day,
                cpa.created_at,
                cpa.updated_at
         FROM client_provider_assignments cpa
         JOIN agencies org ON org.id = cpa.organization_id
         JOIN users u ON u.id = cpa.provider_user_id
         WHERE ${where.join(' AND ')}
         ORDER BY org.name ASC, u.last_name ASC, u.first_name ASC`,
        vals
      );
      const deduped = [];
      const seenNullDay = new Set();
      for (const row of rows || []) {
        if (row.service_day == null) {
          const key = `${row.organization_id}:${row.provider_user_id}`;
          if (seenNullDay.has(key)) continue;
          seenNullDay.add(key);
        }
        deduped.push({ ...row, is_primary: false });
      }
      return res.json(deduped);
    }
  } catch (e) {
    next(e);
  }
};

/**
 * List client event assignments (Skill Builders groups/events).
 * GET /api/clients/:id/event-assignments
 */
export const listClientEventAssignments = async (req, res, next) => {
  try {
    const clientId = parseInt(req.params.id, 10);
    if (!clientId) return res.status(400).json({ error: { message: 'Invalid client id' } });

    const userId = req.user.id;
    const role = req.user.role;
    if (!isBackofficeRole(role)) return res.status(403).json({ error: { message: 'Admin access required' } });

    const access = await ensureAgencyAccessToClient({ userId, role, clientId });
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });
    const agencyId = parseInt(access.client?.agency_id, 10);
    if (!agencyId) return res.json([]);

    try {
      // The client can be enrolled in an event via two different tables depending
      // on how the event was configured:
      //   • skills_group_clients — Skill Builders "skills group" scaffolding
      //     (an event backed by a skills_groups row).
      //   • company_event_clients — plain program/agency events enrolled directly
      //     (e.g. registration intake links that splice the client straight into
      //     the company_event without ever creating a skills_groups row).
      // Historically this endpoint only read the first path, which is why a
      // client who registered for a plain program event (see "Twain Test Demo"
      // in ITSCO) appeared with "No event assignments found" despite showing up
      // on the event's Participants tab. Union both sources here and de-dupe on
      // company_event_id so a single event never shows twice.
      const [sgRows] = await pool.execute(
        `SELECT 'skills_group' AS source,
                sgc.skills_group_id,
                sgc.active_for_providers,
                sg.name AS skills_group_name,
                sg.start_date AS group_start_date,
                sg.end_date AS group_end_date,
                sg.organization_id,
                org.name AS organization_name,
                org.organization_type,
                ce.id AS company_event_id,
                ce.title AS company_event_title,
                ce.starts_at AS company_event_starts_at,
                ce.ends_at AS company_event_ends_at
         FROM skills_group_clients sgc
         INNER JOIN skills_groups sg
           ON sg.id = sgc.skills_group_id
          AND sg.agency_id = ?
         LEFT JOIN agencies org ON org.id = sg.organization_id
         LEFT JOIN company_events ce ON ce.id = sg.company_event_id
         WHERE sgc.client_id = ?
         ORDER BY COALESCE(ce.starts_at, sg.start_date) DESC, sg.id DESC`,
        [agencyId, clientId]
      );

      let cecRows = [];
      try {
        const [rows] = await pool.execute(
          `SELECT 'company_event' AS source,
                  NULL AS skills_group_id,
                  NULL AS active_for_providers,
                  NULL AS skills_group_name,
                  NULL AS group_start_date,
                  NULL AS group_end_date,
                  ce.organization_id,
                  org.name AS organization_name,
                  org.organization_type,
                  ce.id AS company_event_id,
                  ce.title AS company_event_title,
                  ce.starts_at AS company_event_starts_at,
                  ce.ends_at AS company_event_ends_at
           FROM company_event_clients cec
           INNER JOIN company_events ce
             ON ce.id = cec.company_event_id
            AND ce.agency_id = ?
           LEFT JOIN agencies org ON org.id = ce.organization_id
           WHERE cec.client_id = ?
             AND cec.agency_id = ?
             AND (cec.is_active = TRUE OR cec.is_active IS NULL)
           ORDER BY ce.starts_at DESC, ce.id DESC`,
          [agencyId, clientId, agencyId]
        );
        cecRows = rows || [];
      } catch (cecErr) {
        // Older installs may not have company_event_clients yet; fall through with just
        // the skills_group path so this endpoint never 500s over a missing table.
        const msg = String(cecErr?.message || '');
        if (!(msg.includes("doesn't exist") || msg.includes('ER_NO_SUCH_TABLE'))) {
          console.warn('[listClientEventAssignments] company_event_clients read failed', {
            clientId, agencyId, message: cecErr?.message
          });
        }
      }

      const now = Date.now();
      const parseTimeMs = (value) => {
        if (!value) return null;
        const t = new Date(value).getTime();
        return Number.isFinite(t) ? t : null;
      };

      const seenEventIds = new Set();
      const merged = [];
      // Skills-group rows win over plain company-event rows when an event is
      // served by both (skills_groups carries provider activation + program
      // scaffolding the UI also shows).
      for (const row of sgRows || []) {
        const ceId = Number(row.company_event_id || 0) || null;
        if (ceId) seenEventIds.add(ceId);
        merged.push(row);
      }
      for (const row of cecRows) {
        const ceId = Number(row.company_event_id || 0) || null;
        if (ceId && seenEventIds.has(ceId)) continue;
        merged.push(row);
        if (ceId) seenEventIds.add(ceId);
      }

      return res.json(merged.map((row) => {
        const startsAt = row.company_event_starts_at || row.group_start_date || null;
        const endsAt = row.company_event_ends_at || row.group_end_date || null;
        const startMs = parseTimeMs(startsAt);
        const endMs = parseTimeMs(endsAt);
        let timeframe = 'upcoming';
        if (endMs !== null && endMs < now) timeframe = 'past';
        else if (startMs !== null && startMs <= now && (endMs === null || endMs >= now)) timeframe = 'current';
        return {
          source: row.source || null,
          skills_group_id: Number(row.skills_group_id || 0) || null,
          skills_group_name: row.skills_group_name || null,
          active_for_providers: row.active_for_providers === 1 || row.active_for_providers === true,
          company_event_id: Number(row.company_event_id || 0) || null,
          company_event_title: row.company_event_title || null,
          starts_at: startsAt,
          ends_at: endsAt,
          timeframe,
          organization_id: Number(row.organization_id || 0) || null,
          organization_name: row.organization_name || null,
          organization_type: row.organization_type || null
        };
      }));
    } catch (e) {
      const msg = String(e?.message || '');
      const missing = msg.includes("doesn't exist") || msg.includes('ER_NO_SUCH_TABLE');
      if (missing) return res.json([]);
      throw e;
    }
  } catch (e) {
    next(e);
  }
};

/**
 * GET /api/clients/:id/event-registration-switch-options?fromCompanyEventId=&agencyId=
 */
export const listClientEventRegistrationSwitchOptions = async (req, res, next) => {
  try {
    const clientId = parseInt(req.params.id, 10);
    if (!clientId) return res.status(400).json({ error: { message: 'Invalid client id' } });

    const userId = req.user.id;
    const role = req.user.role;
    if (!isBackofficeRole(role)) return res.status(403).json({ error: { message: 'Admin access required' } });

    const access = await ensureAgencyAccessToClient({ userId, role, clientId });
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });

    const agencyId = parseInt(req.query?.agencyId, 10) || parseInt(access.client?.agency_id, 10);
    const fromCompanyEventId = parseInt(req.query?.fromCompanyEventId, 10);
    if (!agencyId || !fromCompanyEventId) {
      return res.status(400).json({ error: { message: 'agencyId and fromCompanyEventId are required' } });
    }

    const result = await listSwitchTargetEvents({ agencyId, fromEventId: fromCompanyEventId });
    if (!result.ok) {
      return res.status(result.error === 'Source event not found' ? 404 : 400).json({ error: { message: result.error } });
    }
    res.json(result);
  } catch (e) {
    next(e);
  }
};

/**
 * POST /api/clients/:id/switch-event-registration
 * body: { agencyId, fromCompanyEventId, toCompanyEventId, preserveWorkflow? }
 */
export const switchClientEventRegistrationHandler = async (req, res, next) => {
  try {
    const clientId = parseInt(req.params.id, 10);
    if (!clientId) return res.status(400).json({ error: { message: 'Invalid client id' } });

    const userId = req.user.id;
    const role = req.user.role;
    if (!isBackofficeRole(role)) return res.status(403).json({ error: { message: 'Admin access required' } });

    const access = await ensureAgencyAccessToClient({ userId, role, clientId });
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });

    const agencyId = parseInt(req.body?.agencyId, 10) || parseInt(access.client?.agency_id, 10);
    const fromCompanyEventId = parseInt(req.body?.fromCompanyEventId, 10);
    const toCompanyEventId = parseInt(req.body?.toCompanyEventId, 10);
    const preserveWorkflow = req.body?.preserveWorkflow !== false && req.body?.preserveWorkflow !== 0;

    if (!agencyId || !fromCompanyEventId || !toCompanyEventId) {
      return res.status(400).json({
        error: { message: 'agencyId, fromCompanyEventId, and toCompanyEventId are required' }
      });
    }

    const result = await switchClientEventRegistration({
      agencyId,
      clientId,
      fromEventId: fromCompanyEventId,
      toEventId: toCompanyEventId,
      actorUserId: userId,
      preserveWorkflow
    });

    if (!result.ok) {
      const status =
        result.error === 'Source event not found' || result.error === 'Target event not found'
          ? 404
          : 400;
      return res.status(status).json({ error: { message: result.error } });
    }

    res.json(result);
  } catch (e) {
    next(e);
  }
};

/**
 * Upsert a provider assignment for a client+org (slot-accounted).
 * POST /api/clients/:id/provider-assignments
 * body: { organization_id, provider_user_id, service_day }
 */
export const upsertClientProviderAssignment = async (req, res, next) => {
  try {
    const clientId = parseInt(req.params.id, 10);
    if (!clientId) return res.status(400).json({ error: { message: 'Invalid client id' } });
    const orgId = parseInt(req.body?.organization_id, 10);
    const providerUserId = parseInt(req.body?.provider_user_id, 10);
    const rawDay = req.body?.service_day ? String(req.body.service_day).trim() : '';
    const requestedPrimary = req.body?.is_primary === true || req.body?.is_primary === 1 || req.body?.is_primary === '1';
    // Note: client_provider_assignments.service_day is an ENUM of weekdays (NULL allowed).
    // We support "Unknown" in the API as a UI convenience, but store it as NULL.
    const allowedDays = ['Unknown', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
    if (!orgId || !providerUserId || !rawDay || !allowedDays.includes(rawDay)) {
      return res.status(400).json({ error: { message: 'organization_id, provider_user_id, and valid service_day are required (Unknown or weekday)' } });
    }
    const serviceDay = rawDay === 'Unknown' ? null : rawDay;
    const alertInput = readClientAlertText(req.body);
    if (!alertInput.ok) return res.status(400).json({ error: { message: alertInput.error } });

    const userId = req.user.id;
    const role = req.user.role;
    if (!isBackofficeRole(role)) return res.status(403).json({ error: { message: 'Admin access required' } });

    const access = await ensureAgencyAccessToClient({ userId, role, clientId });
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const client = access.client;
      let clientStatusKey = String(client?.client_status_key || '').toLowerCase();
      if (!clientStatusKey) {
        const [statusRows] = await connection.execute(
          `SELECT cs.status_key FROM clients c
           LEFT JOIN client_statuses cs ON cs.id = c.client_status_id WHERE c.id = ? LIMIT 1`,
          [clientId]
        );
        clientStatusKey = String(statusRows?.[0]?.status_key || '').toLowerCase();
      }
      let slotConsumingClient = clientStatusConsumesProviderSlot(clientStatusKey);

      // Serialize roster assignment changes with affiliation removal.
      await connection.execute('SELECT id FROM clients WHERE id = ? FOR UPDATE', [clientId]);
      // Ensure client is affiliated to this org
      const [affRows] = await connection.execute(
        `SELECT is_active FROM client_organization_assignments WHERE client_id = ? AND organization_id = ? LIMIT 1`,
        [clientId, orgId]
      );
      if (!affRows?.[0]?.is_active) {
        await connection.rollback();
        return res.status(400).json({ error: { message: 'Client is not affiliated to the selected organization' } });
      }

      const { assertAssignableProvider } = await import('../services/clientAssignmentScope.service.js');
      await assertAssignableProvider({ clientId, providerUserId }, connection);

      const allowOverCapacityReq =
        req.body?.allow_over_capacity === true || req.body?.allow_over_capacity === 1 || req.body?.allow_over_capacity === '1';

      // Serialize retries, and include inactive rows: the unique key survives termination.
      const [assignmentRows] = await connection.execute(
        `SELECT id, is_active, is_primary, service_day
         FROM client_provider_assignments
         WHERE client_id = ? AND organization_id = ? AND provider_user_id = ?
         FOR UPDATE`,
        [clientId, orgId, providerUserId]
      );
      const activeList = (assignmentRows || []).filter(row => Number(row.is_active) === 1);
      if (!activeList.length) {
        const { assertNewProviderCoverageAdmission } = await import('../services/clientCoverageAdmission.service.js');
        await assertNewProviderCoverageAdmission(clientId, providerUserId, { db: connection });
        const {reactivateClientForActivity}=await import('../services/clientReactivation.service.js');
        const {randomUUID}=await import('node:crypto');
        const reopened=await reactivateClientForActivity({clientId,agencyId:client.agency_id,trigger:'provider_assignment',sourceId:`provider:${providerUserId}:${randomUUID()}`,actorUserId:userId},{executor:connection});
        if(reopened.reactivated)slotConsumingClient=clientStatusConsumesProviderSlot(reopened.statusKey);
      }
      const existingSameDay =
        [...activeList, ...(assignmentRows || [])].find((r) => (r.service_day == null && serviceDay == null) || String(r.service_day || '') === String(serviceDay || '')) ||
        null;

      const [siblingRows] = await connection.execute(
        `SELECT COUNT(*) AS cnt
         FROM client_provider_assignments
         WHERE client_id = ? AND organization_id = ? AND provider_user_id = ?
           AND is_active = TRUE
           AND NOT (service_day <=> ?)`,
        [clientId, orgId, providerUserId, serviceDay]
      );
      const siblingCount = Number(siblingRows?.[0]?.cnt || 0);

      const singleActive = activeList.length === 1 ? activeList[0] : null;
      const moveSingleDayRow =
        !!singleActive &&
        !!serviceDay &&
        String(singleActive.service_day || '') !== String(serviceDay || '') &&
        !activeList.some((r) => String(r.service_day || '') === String(serviceDay || ''));

      const wasActive = existingSameDay ? (existingSameDay.is_active === 1 || existingSameDay.is_active === true) : false;
      const oldDaySameRow = existingSameDay?.service_day ? String(existingSameDay.service_day) : null;
      const oldConsumesSlot = wasActive && oldDaySameRow && slotConsumingClient;
      const newConsumesSlot = !!serviceDay && slotConsumingClient;

      const allowNegativeSlot =
        allowOverCapacityReq || (!!serviceDay && !existingSameDay && siblingCount > 0 && !moveSingleDayRow);

      // Refund + take when moving the only active row from one weekday to another.
      if (moveSingleDayRow && serviceDay) {
        const fromDay = String(singleActive.service_day || '');
        if (slotConsumingClient && fromDay) await adjustProviderSlots(connection, { providerUserId, schoolId: orgId, dayOfWeek: fromDay, delta: +1 });
        const take = slotConsumingClient ? await adjustProviderSlots(connection, {
          providerUserId,
          schoolId: orgId,
          dayOfWeek: serviceDay,
          delta: -1,
          allowNegative: allowNegativeSlot
        }) : { ok: true };
        if (!take.ok) {
          await connection.rollback();
          return res.status(400).json({ error: { message: take.reason } });
        }
        if (existingSameDay) {
          // Moving back to a prior day restores its row, rather than colliding with it.
          await connection.execute(
            `UPDATE client_provider_assignments SET is_active = FALSE, is_primary = FALSE,
             updated_by_user_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
            [userId, singleActive.id]
          );
        }
        if (requestedPrimary || singleActive.is_primary) {
          await connection.execute('UPDATE client_provider_assignments SET is_primary = FALSE WHERE client_id = ?', [clientId]);
        }
        await connection.execute(
          `UPDATE client_provider_assignments
           SET service_day = ?, is_active = TRUE, updated_by_user_id = ?, updated_at = CURRENT_TIMESTAMP${requestedPrimary || singleActive.is_primary ? ', is_primary = TRUE' : ''}
           WHERE id = ?`,
          [serviceDay, userId, existingSameDay?.id || singleActive.id]
        );
      } else {
        // Refund if reactivating/updating the same row and weekday changes (should not happen when keyed by day, kept for safety)
        if (existingSameDay && oldConsumesSlot && oldDaySameRow !== serviceDay) {
          await adjustProviderSlots(connection, { providerUserId, schoolId: orgId, dayOfWeek: oldDaySameRow, delta: +1 });
        }

        if (newConsumesSlot && (!existingSameDay || !wasActive || (oldDaySameRow !== serviceDay && !moveSingleDayRow))) {
          const needTake =
            !existingSameDay || !wasActive || (existingSameDay && oldDaySameRow !== serviceDay && !oldConsumesSlot);
          if (needTake) {
            const take = await adjustProviderSlots(connection, {
              providerUserId,
              schoolId: orgId,
              dayOfWeek: serviceDay,
              delta: -1,
              allowNegative: allowNegativeSlot
            });
            if (!take.ok) {
              await connection.rollback();
              return res.status(400).json({ error: { message: take.reason } });
            }
          }
        }

        if (requestedPrimary) {
          try {
            await connection.execute(
              `UPDATE client_provider_assignments
               SET is_primary = FALSE, updated_by_user_id = ?, updated_at = CURRENT_TIMESTAMP
               WHERE client_id = ?`,
              [userId, clientId]
            );
          } catch {
            // ignore (older DBs may not have column yet)
          }
        }

        if (!moveSingleDayRow) {
          if (!existingSameDay) {
            await connection.execute(
              `INSERT INTO client_provider_assignments
                (client_id, organization_id, provider_user_id, service_day, is_active, created_by_user_id, updated_by_user_id${requestedPrimary ? ', is_primary' : ''})
               VALUES (?, ?, ?, ?, TRUE, ?, ?${requestedPrimary ? ', TRUE' : ''})`,
              [clientId, orgId, providerUserId, serviceDay, userId, userId]
            );
          } else {
            await connection.execute(
              `UPDATE client_provider_assignments
               SET service_day = ?, is_active = TRUE, updated_by_user_id = ?, updated_at = CURRENT_TIMESTAMP${requestedPrimary ? ', is_primary = TRUE' : ''}
               WHERE id = ?`,
              [serviceDay, userId, existingSameDay.id]
            );
          }
        }
      }

      const shouldNotifyAssignment =
        newConsumesSlot && (!existingSameDay || !wasActive || (moveSingleDayRow && String(singleActive?.service_day || '') !== String(serviceDay || '')));

      const { afterScopedProviderAssignmentChanged } = await import(
        '../services/clientProviderAssignmentSync.service.js'
      );
      await afterScopedProviderAssignmentChanged(connection, {
        clientId,
        userId,
        forceLegacy: requestedPrimary,
        assignmentSchoolId: orgId
      });

      let savedAlertText = '';
      if (alertInput.text) {
        const assignmentId = await findProviderAssignmentId(connection, {
          clientId,
          organizationId: orgId,
          providerUserId,
          serviceDay
        });
        const saved = await saveClientAlert(connection, {
          clientId,
          body: alertInput.text,
          createdByUserId: userId,
          assignmentId
        });
        if (saved) savedAlertText = alertInput.text;
      }

      await connection.commit();

      // Best-effort: in-app notify assigned provider. Email follows after 24h if unread.
      if (shouldNotifyAssignment && providerUserId) {
        try {
          const org = await Agency.findById(orgId);
          const clientName = [client?.first_name, client?.last_name].filter(Boolean).join(' ').trim()
            || client?.full_name
            || `Client #${clientId}`;
          const orgName = org?.name || `Org #${orgId}`;
          const dayLabel = serviceDay ? ` (${serviceDay})` : '';
          const title = 'New client assigned';
          const message = `${clientName} was assigned to you at ${orgName}${dayLabel}.`;

          const notification = await Notification.create({
            type: 'client_assigned',
            severity: 'warning',
            title,
            message,
            audienceJson: {
              schoolName: orgName,
              serviceDay: serviceDay || null,
              deferEmailFollowup: true,
              ...(savedAlertText ? { clientAlert: savedAlertText } : {})
            },
            userId: providerUserId,
            agencyId: client?.agency_id || null,
            relatedEntityType: 'client',
            relatedEntityId: clientId,
            actorUserId: userId
          });

          // In-app / SMS dispatch only — email is deferred 24h if unread.
          await NotificationDispatcherService.dispatchForNotification(notification, {
            context: { severity: 'warning' }
          }).catch(() => {});
        } catch {
          // best effort; do not block assignment
        }

        // Create onboarding task with subtasks so provider must engage and complete
        createClientOnboardingTaskForProvider({
          providerUserId,
          clientId,
          clientLabel: [client?.first_name, client?.last_name].filter(Boolean).join(' ').trim()
            || client?.full_name
            || `Client #${clientId}`,
          serviceDay,
          assignedByUserId: userId
        }).catch(() => {});
      }

      try {
        const { syncDisclosureRequiredForProviderAssign } = await import('../services/smartDisclosure.service.js');
        await syncDisclosureRequiredForProviderAssign({ clientId, providerUserId });
      } catch {
        // best-effort
      }

      res.status(201).json({ ok: true });
    } catch (e) {
      try { await connection.rollback(); } catch { /* ignore */ }
      throw e;
    } finally {
      connection.release();
    }
  } catch (e) {
    next(e);
  }
};

/**
 * Remove a provider assignment (slot refund).
 * DELETE /api/clients/:id/provider-assignments/:assignmentId
 */
export const removeClientProviderAssignment = async (req, res, next) => {
  try {
    const clientId = parseInt(req.params.id, 10);
    const assignmentId = parseInt(req.params.assignmentId, 10);
    if (!clientId || !assignmentId) return res.status(400).json({ error: { message: 'Invalid ids' } });

    const userId = req.user.id;
    const role = req.user.role;
    if (!isBackofficeRole(role)) return res.status(403).json({ error: { message: 'Admin access required' } });

    const access = await ensureAgencyAccessToClient({ userId, role, clientId });
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();

      const [rows] = await connection.execute(
        `SELECT id, client_id, organization_id, provider_user_id, service_day, is_active
         FROM client_provider_assignments
         WHERE id = ? AND client_id = ?
         LIMIT 1
         FOR UPDATE`,
        [assignmentId, clientId]
      );
      const a = rows?.[0] || null;
      if (!a) {
        await connection.rollback();
        return res.status(404).json({ error: { message: 'Assignment not found' } });
      }
      const active = a.is_active === 1 || a.is_active === true;
      if (active && a.provider_user_id && a.service_day) {
        await adjustProviderSlots(connection, { providerUserId: a.provider_user_id, schoolId: a.organization_id, dayOfWeek: a.service_day, delta: +1 });
      }
      await connection.execute(
        `UPDATE client_provider_assignments
         SET is_active = FALSE, updated_by_user_id = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [userId, assignmentId]
      );

      const { afterScopedProviderAssignmentChanged } = await import(
        '../services/clientProviderAssignmentSync.service.js'
      );
      await afterScopedProviderAssignmentChanged(connection, {
        clientId,
        userId,
        forceLegacy: true
      });

      await connection.commit();
      res.json({ ok: true });
    } catch (e) {
      try { await connection.rollback(); } catch { /* ignore */ }
      throw e;
    } finally {
      connection.release();
    }
  } catch (e) {
    next(e);
  }
};
