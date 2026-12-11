import { savedEnrollmentRevision, savedEnrollmentProblems, deferSavedEnrollmentAnswers } from '../services/savedSchoolEnrollmentReview.service.js';
import { staffEnrollmentAcceptance, staffAcceptanceMetadata } from '../services/staffEnrollmentAcceptanceContext.js';
import { enrollmentClinicalSource } from '../utils/enrollmentClinicalSource.js';
import { projectClientPscFields } from '../utils/clinicalPscProjection.js';
import { linkVerifiedPortalEnrollment } from '../services/clientChartIdentity.service.js';
import { missingOfficeCareReason } from '../../../frontend/src/navigation/officeEnrollmentRequirements.js';
import { INTAKE_INSURANCE_PHOTO_FIELDS } from '../constants/intakeInsurancePhotos.js';
import { enrollmentGuardianAccess } from '../utils/enrollmentGuardianAccess.js';
import { completedGuardianAccess } from '../services/enrollmentGuardianAccess.service.js';
import { validateTutoringIntakeSubmission } from '../services/learningIntakeSteps.js';
import { isBridgeIntake, isTutoringIntake, isValidEnrollmentEmail } from '../../../frontend/src/navigation/tutoringEnrollmentPolicy.js';
import {assertQaStripeTestMode,qaStripeCollectionState} from '../services/qaStripePaymentGuard.service.js';
import { readClientInsurance } from '../services/clientInsurance.service.js';
import { assertIntakeCardCollectionAllowed } from '../utils/intakeCardCollectionPolicy.js';
import { validateIntakePacketEditions } from '../utils/intakePacketEditions.js';
import { enrollmentSignerIdentity } from '../utils/enrollmentSignerIdentity.js';
import { isSchoolRoiDocument } from '../utils/schoolRoiDocument.js';
import { assertGuardianRoiSigner } from '../services/schoolRoiGuardianConsent.service.js';
import { assertInvitedEnrollmentChildren } from '../services/coGuardianEnrollmentRoster.js';
import { withOfficeReferralSource } from '../utils/officeReferralSource.js';
import { extractInsuranceCardFieldsBestEffort } from '../services/insuranceCardReading.service.js';
import ProviderAvailabilityService from '../services/providerAvailability.service.js';
import { validateQaIntakeGuardian } from '../services/qaIntakeIdentity.service.js';
import { schoolRoiSignedTimestamp } from '../utils/schoolRoiCalendarDate.js';
import { requiresPublicApplicationCaptcha, isLocalCaptchaDevelopmentRequest } from '../services/publicApplicationCaptcha.service.js';
import { clientEmailLabel } from '../services/clientPortalEmailContent.js';
import { intakePortalForClients, clientPortalInviteUrl } from '../services/clientPortalContext.service.js';
import { parsePscScore, scorePsc17, formatPsc17 } from '../services/h0002ScreeningRules.js';
import { safeEnrollmentPortalUrl } from '../utils/enrollmentPortalAccess.js';
import { missingInsuranceCards } from '../utils/insuranceCardRequirements.js';
import { enrollmentPortalAccess } from '../services/enrollmentPortalAccess.service.js';
import {FOCUS_GROUPS,validateMatchingPreferences} from '../../../frontend/src/navigation/providerFocus.js';
import { intakeCommunicationDisclosure, ensureEnrollmentCommunicationStep, validateAndStampIntakeCommunications } from '../services/intakeCommunicationChoices.service.js';
import { sendSchoolRoiEmail, schoolRoiDelivery } from '../services/schoolRoiEmail.service.js';
import { signedPacketTemplate, validateRequiredSharedSignatures, childDocumentValues, validateMultiChildSigning, validateSharedSigningCaptures, sameSigningChildren, areAllIntakePacketsReady, intakeChildRoster } from '../utils/multiChildIntake.js';
import { buildSharedIntakeDocuments } from '../services/sharedIntakeDocuments.service.js';
import { sendPacketCompletionNotification, readPacketCompletionDelivery } from '../services/packetCompletionNotification.service.js';
import {allowsProviderPreference,stripIneligibleProviderPreference} from '../utils/intakeProviderPreference.js';
import { validateEnrollmentProviderSelection, recordEnrollmentProviderSelection } from '../services/enrollmentProviderSelection.service.js';
import { hiringCommunicationContext, validateHiringChoice, saveHiringChoice } from '../services/hiringCommunication.service.js';
import { applicationSnapshot, enrichApplicationRecord, issueApplicationReceiptToken, appendApplicationJobDescription } from '../services/jobApplicationRecord.service.js';
import learningReflections from '../../../frontend/src/navigation/learningReflection.js';
import {prepareLearningPacket} from '../services/learningEnrollment.service.js';
import { attachEnrollmentOpeningPreference } from '../services/enrollmentOpeningPreference.service.js';
import { validateIntakeBilling } from '../services/intakeBillingValidation.service.js';
import { matchesIntakeSession } from '../middleware/intakeBillingSession.middleware.js';
import { createFamilyCardSetup, completeFamilyCardSetup } from '../services/familyCardSetup.service.js';
import { BILLING_TERMS, BILLING_TERMS_VERSION } from '../services/familyBillingPolicy.service.js';
import { insuranceForIntakeClient, applySubmittedClientInsurance } from '../services/clientInsurance.service.js';
import { hasMedicaidCoverage } from '../utils/insurancePaymentPolicy.js';
import { validationResult } from 'express-validator';
import crypto from 'crypto';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import IntakeLink from '../models/IntakeLink.model.js';
import IntakeSubmission from '../models/IntakeSubmission.model.js';
import IntakeSubmissionDocument from '../models/IntakeSubmissionDocument.model.js';
import IntakeSubmissionClient from '../models/IntakeSubmissionClient.model.js';
import DocumentTemplate from '../models/DocumentTemplate.model.js';
import ClientSchoolRoiSigningLink from '../models/ClientSchoolRoiSigningLink.model.js';
import PublicIntakeSigningService from '../services/publicIntakeSigning.service.js';
import { buildRegistrationTicketPdf } from '../services/registrationTicketPdf.service.js';
import DocumentSigningService from '../services/documentSigning.service.js';
import PublicIntakeClientService, { deriveInitials } from '../services/publicIntakeClient.service.js';
import { assertCoachingIntakeResponses, isDocumentFreeCoachingInquiry } from '../utils/coachingIntakeValidation.js';
import { notifyCoachingInquiry } from '../services/coachingInquiry.service.js';
import { isOfficeEarlyAccountProvisionLink } from '../utils/officeIntakeLink.js';
import * as CoGuardianInvite from '../services/coGuardianInvite.service.js';
import { resolveIntakeLegalFromTheme } from '../content/intakeLegalCopy.js';
import { resolveOfficeCommunicationsFromTheme } from '../content/officeCommunicationsCopy.js';
import {
  agencyReturningGuardianAutoMatchEnabled,
  tryReturningGuardianAutoMatch
} from '../services/publicIntakeReturningMatch.service.js';
import { fetchRegistrationCatalogItems } from '../services/registrationCatalog.service.js';
import { enrollClientsInCompanyEvent } from '../services/skillBuildersIntakeEnrollment.service.js';
import applyClientRoiCompletion from '../services/clientRoiCompletion.service.js';
import applyClientIntakeCompletion, { getDefaultIntakeFulfilledKeys } from '../services/clientIntakeCompletion.service.js';
import { maybeCreateSchoolIntakeReviewTask } from '../services/schoolIntakeReviewTask.service.js';
import { generateIntakeSummaryPdf } from '../services/intakeSummaryPdf.service.js';
import { brandedIntakeSummarySpec, resolvePacketBrandChrome } from '../services/packetBrandChrome.service.js';
import { buildCompletedIntakeRecord } from '../services/completedIntakeRecord.service.js';
import { buildReferenceReleasePdfBuffer } from '../services/referenceReleasePdf.service.js';
import { applicationReferenceConsent } from '../utils/applicationReferenceConsent.js';
import { getClientIpAddress } from '../utils/ipAddress.util.js';
import { resolveRequestedMasterLanguage } from '../utils/schoolIntakeMasterLanguage.js';
import ClientPhiDocument from '../models/ClientPhiDocument.model.js';
import { attachSignedPdfToClient } from '../services/phiDocumentAttachment.service.js';
import Client from '../models/Client.model.js';
import StorageService from '../services/storage.service.js';
import { compressPdfBuffer } from '../services/pdfCompression.service.js';
import DocumentEncryptionService from '../services/documentEncryption.service.js';
import ReferralOcrService from '../services/referralOcr.service.js';
import EmailService from '../services/email.service.js';
import EmailTemplate from '../models/EmailTemplate.model.js';
import Agency from '../models/Agency.model.js';
import AgencySchool from '../models/AgencySchool.model.js';
import AgencySchoolIntakeMaster, {
  shouldKeepLegacyPacketDocument
} from '../models/AgencySchoolIntakeMaster.model.js';
import AgencyOfficeIntakeMaster from '../models/AgencyOfficeIntakeMaster.model.js';
import AgencyChannelIntakeMaster from '../models/AgencyChannelIntakeMaster.model.js';
import AgencyBusinessType from '../models/AgencyBusinessType.model.js';
import ClientSignedSchoolPacket from '../models/ClientSignedSchoolPacket.model.js';
import SchoolPacketTemplate from '../models/SchoolPacketTemplate.model.js';
import OrganizationAffiliation from '../models/OrganizationAffiliation.model.js';
import User from '../models/User.model.js';
import ClientGuardian from '../models/ClientGuardian.model.js';
import ClientGuardianIntakeProfile from '../models/ClientGuardianIntakeProfile.model.js';
import HiringJobDescription from '../models/HiringJobDescription.model.js';
import GuardianInsuranceProfile from '../models/GuardianInsuranceProfile.model.js';
import GuardianPaymentCard from '../models/GuardianPaymentCard.model.js';
import QuickBooksPaymentsService from '../services/quickbooksPayments.service.js';
import StripePaymentsService, { isStripeConfigured, getStripePublishableKey } from '../services/stripePayments.service.js';
import { normalizeGradeForSave } from '../utils/clientGrade.js';
import { extractGradeFromIntakeData } from '../utils/intakeGrade.util.js';
import { getIntakePdfStrings } from '../services/intakeLocaleLabels.js';
import {
  resolveIntakeFieldLabel,
  resolveIntakeFormLocale
} from '../utils/intakeFieldLabels.js';
import { matchesShowIf, mergeShowIfValues, isClinicalSafetyPositive, isRelationshipIpvPositive, childAgeFlags } from '../utils/intakeShowIf.js';
import { sanitizeCareersPageJson } from '../utils/careersPageSanitize.js';
import {assertPlotlineCareersPublished} from '../services/plotlineCompanyPolicy.service.js';
import {
  parseJobDescriptionSections,
  jobDescriptionSectionsHaveContent
} from '../utils/jobDescriptionSectionsSanitize.js';
import {
  buildPublicFormBranding,
  requestBaseUrl
} from '../services/publicFormBranding.service.js';
import { hydrateOfficeQuestionnaireSteps } from '../utils/officeQuestionnaireSteps.js';
import { linkLooksLikeOfficeIntake, isNonClientIntakeFormType, isCoachingIntakeLink } from '../utils/officeIntakeLink.js';
import {
  applyReminderConsent,
  purgeByDeletionToken,
  REMINDER_DECLINE_TTL_MS
} from '../services/intakeUnfinishedReminder.service.js';
import { resolveOrCreateJobApplicantUser } from '../services/jobApplicantUser.service.js';
import { buildGad7Fields, buildPhqAFields, buildPsc17Fields, buildStandardQuestionnaireFields } from '../data/validatedClinicalScreens.en.js';

/** Fetch the Stripe Connect account ID for an agency (null if not connected). */
async function getAgencyStripeConnectAccountId(agencyId) {
  if (!agencyId) return null;
  const [rows] = await pool.execute(
    `SELECT stripe_connect_account_id, stripe_connect_status
     FROM agency_billing_accounts WHERE agency_id = ? LIMIT 1`,
    [agencyId]
  );
  const row = rows[0];
  // Only return the account if it's fully active (charges_enabled)
  if (row?.stripe_connect_status === 'active' && row?.stripe_connect_account_id) {
    return row.stripe_connect_account_id;
  }
  return null;
}
import HiringProfile from '../models/HiringProfile.model.js';
import HiringResumeParse from '../models/HiringResumeParse.model.js';
import { extractResumeTextFromUpload } from '../services/resumeTextExtraction.service.js';
import LearningProgramClass from '../models/LearningProgramClass.model.js';
import ProgramStaffAssignment from '../models/ProgramStaffAssignment.model.js';
import ProgramShiftSignup from '../models/ProgramShiftSignup.model.js';
import config from '../config/config.js';
import pool from '../config/database.js';
import { assertPortalEnrollmentIdentity, enrollmentAccountRole, enrollmentRelationship } from '../utils/portalEnrollmentBinding.js';
import { persistSubmissionRoster, restoreSubmissionRoster, submittedChildCount, submissionArtifactsComplete } from '../services/enrollmentSubmissionRoster.service.js';
import { verifyRecaptchaV3 } from '../services/captcha.service.js';
import ActivityLogService from '../services/activityLog.service.js';
import Notification from '../models/Notification.model.js';
import { notifyNewPacketUploaded, notifyCompanyEventRegistrationSubmitted, notifyClinicalSafetyAlert } from '../services/clientNotifications.service.js';
import EmailSenderIdentity from '../models/EmailSenderIdentity.model.js';
import { sendEmailFromIdentity, logSkippedOrFailedEmail } from '../services/unifiedEmail/unifiedEmailSender.service.js';
import { logAuditEvent } from '../services/auditEvent.service.js';
import { resolveIssuedRoiConsentSigner, assertIssuedRoiSessionBinding } from '../services/issuedRoiGuardian.service.js';
import { resolveDevFillContext } from '../services/devFill.service.js';
import {
  buildJobDescriptionAttachmentForEmail,
  buildPublicJobDescriptionUrl,
  getPublicJobDescriptionPayload,
  peopleOperationsFromDisplayName
} from '../services/publicJobDescription.service.js';
import { resolveJobApplicationSenderIdentity } from '../services/hiringReferenceIdentity.service.js';
import {
  pickPreferredSenderIdentity,
  resolvePreferredSenderIdentityForAgency,
  resolvePreferredSenderIdentityForSchoolThenAgency
} from '../services/emailSenderIdentityResolver.service.js';
import {
  applySmartSchoolRoiAccessDecisions,
  buildSmartSchoolRoiContext,
  buildSmartSchoolRoiHtml,
  isSmartSchoolRoiForm,
  normalizeSmartSchoolRoiResponse,
  validateSmartSchoolRoiResponse
} from '../services/smartSchoolRoi.service.js';
import {
  buildSchoolRoiAnswersText,
  buildSchoolRoiClinicalText
} from '../services/schoolRoiChartText.service.js';
import {
  buildSmartDisclosureContext,
  buildSmartDisclosureHtml,
  hasProgrammedDisclosureStep,
  isSmartDisclosureForm,
  normalizeSmartDisclosureResponse,
  persistDisclosureAcknowledgement,
  validateSmartDisclosureResponse
} from '../services/smartDisclosure.service.js';
import { listOfficeIntakeProviders, scopeLearningIntakeProviders } from '../services/officeIntakeProviders.service.js';
import {
  buildPublicPasswordlessLoginUrl,
  buildPublicPortalLoginUrl
} from '../utils/publicPortalUrl.js';
import {
  PACKET_SECTION_KEYS,
  buildPacketSectionContext,
  hasProgrammedPacketSectionStep,
  persistPacketSectionAcknowledgement,
  sectionTitle
} from '../services/schoolPacketSections.service.js';
import { persistIntakeGuardianWaiversFromFinalize } from '../services/guardianWaivers.service.js';
import {isClientUpdatePacket,resolveClientUpdatePacketBinding,assertClientUpdateSubmissionContext} from '../services/clientUpdate.service.js';
import {assertAssignedSmartDisclosureEvidence} from '../utils/assignedSmartDisclosure.js';
import { persistIntakeClinicianSummaries } from '../services/intakeClinicianSummary.service.js';
import { scheduleIntakePacketBootstraps } from '../services/intakePacketBootstrap.service.js';

async function resolveIntakeDevFillOptions(req, link, submissionId = null) {
  let agencyId = Number(link?.agency_id || 0) || null;
  if (!agencyId && link?.organization_id) {
    agencyId =
      (await OrganizationAffiliation.getActiveAgencyIdForOrganization(link.organization_id))
      || (await AgencySchool.getActiveAgencyIdForSchool(link.organization_id))
      || Number(link.organization_id)
      || null;
  }
  const devFillContext = await resolveDevFillContext({
    req,
    agencyId,
    payload: req.body || {}
  });
  return {
    devFillContext,
    intakeSubmissionId: submissionId ? Number(submissionId) : null
  };
}

function buildPacketSectionSignedHtml({ sectionContext, response, signedAt, timeZone = 'America/Denver' }) {
  // The selected language/audience determines the canonical server edition.
  // Never render client-supplied HTML or silently attach a newer edition to an
  // acknowledgment captured before the document changed.
  if ((response?.contentHash && response.contentHash !== sectionContext?.contentHash)
    || (response?.packetVersion && String(response.packetVersion) !== String(sectionContext?.packetVersion))) {
    const error = new Error(sectionContext?.locale === 'es'
      ? 'Este acuerdo ha cambiado. Vuelva a revisarlo y firmarlo antes de continuar.'
      : 'This agreement has changed. Please review and sign it again before continuing.');
    error.status = 409;
    throw error;
  }
  const title = sectionContext?.title || sectionTitle(sectionContext?.sectionKey, sectionContext?.locale);
  const body = String(sectionContext?.html || '');
  const signerName = String(response?.signerName || '').trim();
  const when = schoolRoiSignedTimestamp(signedAt, timeZone, sectionContext?.locale);
  const sigImg = response?.signatureData
    ? `<div style="margin-top:24px;"><img src="${response.signatureData}" alt="Signature" style="max-width:320px;height:auto;" /></div>`
    : '';
  return `<!DOCTYPE html><html><head><meta charset="utf-8" /><title>${title}</title>
<style>body{font-family:Arial,sans-serif;font-size:12px;color:#111;line-height:1.45;padding:24px;} h2{font-size:16px;} h3{font-size:14px;}</style>
</head><body>
${body}
<div style="margin-top:32px;border-top:1px solid #ccc;padding-top:16px;">
  <p><strong>Acknowledged and signed electronically</strong></p>
  <p>Signer: ${signerName || '—'}</p>
  <p>${response?.staffAcceptance ? 'Saved family signature processed by staff at' : 'Signed at'}: ${when}</p>
  ${response?.staffAcceptance ? '<p>The family signature was retained from a saved enrollment. This processing time is not a new family signature time.</p>' : ''}
  ${sigImg}
</div>
</body></html>`;
}

function validateOfficeCareReason(link, intakeData) {
  if (!link.create_client || !Number(link.inherits_office_master) || isTutoringIntake(link) || isClientUpdatePacket(link)) return;
  const responses = intakeData?.responses || {};
  const subject = responses.submission?.service_subject;
  const dependent = subject === 'dependent' || (!subject && intakeData?.intakeForSelf === false);
  if (!dependent && (subject === 'couple' || subject === 'family')) return;
  if (missingOfficeCareReason(responses, { dependent, clientCount: Math.max(1, intakeChildRoster(intakeData || {}).length) }) >= 0) {
    throw Object.assign(new Error('Tell us the main reason you are seeking care before submitting.'), { status: 400 });
  }
}

async function validatePacketEditionsBeforeSubmission({ link, intakeData, issuedRoiLink = null }) {
  if (!intakeData?.packetSections && !intakeData?.packetInformedGroupConsent
    && !intakeData?.packetPolicyServices && !intakeData?.packetHipaaNotice) return;
  const { organization, agency } = await resolveIntakeOrgContext(link, { issuedRoiLink });
  const office = linkLooksLikeOfficeIntake(link)
    && !['school', 'program', 'learning'].includes(String(organization?.organization_type || '').toLowerCase());
  await validateIntakePacketEditions(intakeData, (sectionKey, response) => buildPacketSectionContext({
    organizationId: office ? 0 : organization?.id,
    agencyId: agency?.id,
    locale: response.locale || link.language_code || 'en', sectionKey, office,
    variant: response.variant || 'self'
  }));
}

async function persistPacketSectionFromIntakeData({
  intakeData,
  updatedSubmission,
  issuedRoiLink,
  organization,
  agency,
  link,
  submissionId,
  now
}) {
  const paths = [];
  const sectionsPayload = intakeData?.packetSections && typeof intakeData.packetSections === 'object'
    ? intakeData.packetSections
    : null;
  const candidates = [];
  if (sectionsPayload?.[PACKET_SECTION_KEYS.INFORMED_GROUP_CONSENT]) {
    candidates.push({
      sectionKey: PACKET_SECTION_KEYS.INFORMED_GROUP_CONSENT,
      response: sectionsPayload[PACKET_SECTION_KEYS.INFORMED_GROUP_CONSENT]
    });
  }
  if (sectionsPayload?.[PACKET_SECTION_KEYS.POLICY_SERVICES]) {
    candidates.push({
      sectionKey: PACKET_SECTION_KEYS.POLICY_SERVICES,
      response: sectionsPayload[PACKET_SECTION_KEYS.POLICY_SERVICES]
    });
  }
  if (sectionsPayload?.[PACKET_SECTION_KEYS.HIPAA_NOTICE]) {
    candidates.push({
      sectionKey: PACKET_SECTION_KEYS.HIPAA_NOTICE,
      response: sectionsPayload[PACKET_SECTION_KEYS.HIPAA_NOTICE]
    });
  }
  // Also accept flat keys for convenience
  if (intakeData?.packetInformedGroupConsent) {
    candidates.push({
      sectionKey: PACKET_SECTION_KEYS.INFORMED_GROUP_CONSENT,
      response: intakeData.packetInformedGroupConsent
    });
  }
  if (intakeData?.packetPolicyServices) {
    candidates.push({
      sectionKey: PACKET_SECTION_KEYS.POLICY_SERVICES,
      response: intakeData.packetPolicyServices
    });
  }
  if (intakeData?.packetHipaaNotice) {
    candidates.push({
      sectionKey: PACKET_SECTION_KEYS.HIPAA_NOTICE,
      response: intakeData.packetHipaaNotice
    });
  }

  if (!candidates.length) return paths;

  const cid = Number(updatedSubmission.client_id || issuedRoiLink?.client_id || 0);
  if (!cid) throw new Error('Missing child for consent sections');
  const boundClient = await Client.findById(cid, { includeSensitive: true }).catch(() => null);
  if (!boundClient?.id) throw new Error('Child not found for consent sections');

  const schoolOrgId = Number(
    boundClient.organization_id
    || organization?.id
    || link?.organization_id
    || 0
  ) || null;
  let agencyId = Number(boundClient.agency_id || agency?.id || 0) || null;
  if (!agencyId && schoolOrgId) {
    try {
      agencyId = await AgencySchoolIntakeMaster.resolveParentAgencyIdForSchool(schoolOrgId);
    } catch {
      agencyId = null;
    }
  }
  const orgType = String(organization?.organization_type || '').toLowerCase();
  const officePacket = linkLooksLikeOfficeIntake(link)
    && !['school', 'program', 'learning'].includes(orgType);
  if (!agencyId) throw new Error('Missing agency for consent sections');
  if (!officePacket && !schoolOrgId) throw new Error('Missing school for consent sections');
  const { agency: signingAgency } = await resolveIntakeOrgContext(link, { boundClient });
  const signingTimeZone = signingAgency?.timezone || 'America/Denver';

  const seen = new Set();
  for (const { sectionKey, response } of candidates) {
    if (!response || seen.has(sectionKey)) continue;
    seen.add(sectionKey);
    if (!response.acknowledged || !response.signatureData) throw new Error('Incomplete signed consent section');

    const sectionContext = await buildPacketSectionContext({
      organizationId: officePacket ? 0 : schoolOrgId,
      agencyId,
      locale: response.locale || link.language_code || 'en',
      sectionKey,
      office: officePacket,
      variant: response.variant || 'self'
    });

    const html = buildPacketSectionSignedHtml({
      sectionContext,
      response: {
        ...response,
        signerName: response.signerName || updatedSubmission.signer_name || null,
        snapshotHtml: response.snapshotHtml || sectionContext.html,
        staffAcceptance: intakeData?.staffAcceptance || null
      },
      signedAt: now,
      timeZone: signingTimeZone
    });

    const signedResult = await PublicIntakeSigningService.generateSignedDocument({
      template: {
        id: null,
        name: sectionContext.title,
        template_type: 'html',
        html_content: html,
        document_action_type: 'signature',
        document_type: sectionKey
      },
      signatureData: response.signatureData || null,
      signer: buildSignerFromSubmission(updatedSubmission),
      auditTrail: {
        timeZone: signingTimeZone,
        packetSection: true,
        staffAcceptance: intakeData?.staffAcceptance || null,
        clientId: boundClient.id,
        clientName: boundClient.full_name || intakeData?.clients?.[0]?.fullName,
        multiClientSignatureConsent: intakeData?.multiClientSignatureConsent || null,
        sectionKey,
        contentHash: response.contentHash || sectionContext.contentHash,
        packetVersion: response.packetVersion || sectionContext.packetVersion
      },
      workflowData: buildWorkflowData({ submission: { ...updatedSubmission, submitted_at: now } }),
      submissionId
    });

    const phiDocAttach = await attachSignedPdfToClient({
      clientId: boundClient.id,
      link,
      clientRow: boundClient,
      agencyIdOverride: agencyId,
      schoolOrganizationIdOverride: schoolOrgId,
      storagePath: signedResult.storagePath,
      originalName: `${sectionContext.title} (Signed)`,
      documentTitle: `${sectionContext.title} (Signed)`,
      documentType: sectionKey,
      mimeType: 'application/pdf',
      intakeSubmissionId: submissionId,
      auditMetadata: { packetSection: true, sectionKey, submissionId },
      callerLabel: `packet_section_${sectionKey}`
    });
    if (!phiDocAttach?.ok) throw new Error('Unable to attach signed consent to child');
    paths.push(signedResult.storagePath);
    const phiDoc = phiDocAttach?.phiDoc || null;

    await persistPacketSectionAcknowledgement({
      clientId: boundClient.id,
      agencyId,
      schoolOrganizationId: schoolOrgId,
      intakeSubmissionId: submissionId,
      clientPhiDocumentId: phiDoc?.id || null,
      sectionKey,
      languageCode: response.locale || link.language_code || 'en',
      signedAt: now,
      signerName: response.signerName || updatedSubmission.signer_name || null,
      signerEmail: response.signerEmail || updatedSubmission.signer_email || null,
      contentHash: response.contentHash || sectionContext.contentHash,
      packetVersion: response.packetVersion || sectionContext.packetVersion,
      snapshotHtml: sectionContext.html
    });
  }
  return paths;
}

async function persistEmbeddedDisclosureForClient({ intakeData, updatedSubmission, issuedRoiLink, organization, agency, link, submissionId, now }) {
  const paths = [];
  if (!intakeData?.smartDisclosure) return paths;
  const cid = Number(updatedSubmission.client_id || issuedRoiLink?.client_id || 0);
  const boundClient = cid ? await Client.findById(cid, { includeSensitive: true }) : null;
  if (boundClient?.id) {
    const disclosureContext = await buildSmartDisclosureContext({
      link,
      boundClient,
      organization,
      agency,
      locale: intakeData.smartDisclosure?.locale || link.language_code || 'en'
    });
    if (disclosureContext) {
      const disclosureResponse = normalizeSmartDisclosureResponse({
        disclosureContext,
        intakeData,
        signedAt: now
      });
      if (!validateSmartDisclosureResponse(disclosureResponse).valid) throw new Error('Incomplete disclosure');
      {
        const brand = await resolvePacketBrandChrome(agency || {}, { packetKind: disclosureContext.school ? 'school' : 'office' }).catch(() => null);
        const html = buildSmartDisclosureHtml({
          disclosureContext,
          logoDataUrl: brand?.headerLogoDataUrl || brand?.headerImageDataUrl || '',
          response: disclosureResponse,
          signedAt: now
        });
        const signedResult = await PublicIntakeSigningService.generateSignedDocument({
          template: {
            id: null,
            name: 'Disclosure Statement',
            template_type: 'html',
            html_content: html,
            document_action_type: 'signature',
            document_type: 'disclosure'
          },
          signatureData: disclosureResponse.signatureData || null,
          signer: buildSignerFromSubmission(updatedSubmission),
          auditTrail: { ...(await buildAuditTrail({link,submission:updatedSubmission})), smartDisclosure: true, embeddedStep: true, disclosureResponse, clientId: boundClient.id, clientName: boundClient.full_name || intakeData?.clients?.[0]?.fullName, multiClientSignatureConsent: intakeData?.multiClientSignatureConsent || null },
          workflowData: buildWorkflowData({ submission: { ...updatedSubmission, submitted_at: now } }),
          submissionId
        });
        const phiDocAttach = await attachSignedPdfToClient({
          clientId: boundClient.id,
          link,
          clientRow: boundClient,
          agencyIdOverride: boundClient.agency_id || agency?.id || null,
          schoolOrganizationIdOverride: boundClient.organization_id || organization?.id || null,
          storagePath: signedResult.storagePath,
          originalName: 'Disclosure Statement (Signed)',
          documentTitle: 'Disclosure Statement (Signed)',
          documentType: 'disclosure',
          mimeType: 'application/pdf',
          intakeSubmissionId: submissionId,
          auditMetadata: { submissionId, kind: 'smart_disclosure', embeddedStep: true },
          callerLabel: 'public_intake_embedded_disclosure'
        });
        if (!phiDocAttach?.ok) throw new Error('Unable to attach signed disclosure to child');
        paths.push(signedResult.storagePath);
        await persistDisclosureAcknowledgement({
          clientId: boundClient.id,
          agencyId: boundClient.agency_id || agency?.id,
          schoolOrganizationId: boundClient.organization_id || organization?.id || null,
          intakeSubmissionId: submissionId,
          clientPhiDocumentId: phiDocAttach?.phiDoc?.id || null,
          languageCode: disclosureResponse.locale,
          signedAt: now,
          signerName: disclosureResponse.signerName || updatedSubmission.signer_name || null,
          signerEmail: disclosureResponse.signerEmail || updatedSubmission.signer_email || null,
          contentHash: disclosureResponse.contentHash,
          providers: disclosureResponse.providers
        });
      }
    }
  }
  if (!paths.length) throw new Error('Unable to generate disclosure for child');
  return paths;
}

async function persistEmbeddedRoiForClient({ intakeData, updatedSubmission, issuedRoiLink, organization, agency, link, submissionId, now, allAllowedTemplates, retentionExpiresAt, req, clientIndex }) {
  const paths = [];
  if (!hasProgrammedSchoolRoiStep(link) || !intakeData?.smartSchoolRoi) return paths;
  const signer = buildSignerFromSubmission(updatedSubmission);
  const workflowData = buildWorkflowData({ submission: { ...updatedSubmission, submitted_at: now } });
  const embeddedSignatureData = String(intakeData?.smartSchoolRoi?.signatureData || '').trim();
  if (embeddedSignatureData) {
    let boundClient = null;
    const embeddedEffectiveClientId = updatedSubmission?.client_id || issuedRoiLink?.client_id || null;
    if (embeddedEffectiveClientId) {
      if (!updatedSubmission?.client_id) {
        updatedSubmission = await IntakeSubmission.updateById(submissionId, { client_id: embeddedEffectiveClientId });
      }
      try {
        boundClient = await Client.findById(embeddedEffectiveClientId, { includeSensitive: true });
      } catch {
        boundClient = null;
      }
    }
    const { organization, agency } = await resolveIntakeOrgContext(link, { issuedRoiLink, boundClient });
    const roiContext = await buildSmartSchoolRoiContext({
      link,
      boundClient,
      organization,
      agency,
      templates: allAllowedTemplates,
      issuedConfig: issuedRoiLink?.roi_context_json?.issuedConfig || issuedRoiLink?.roi_context_json || null
    });
    const selectedTemplate = await resolveSmartSchoolRoiTemplate({ roiContext, templates: allAllowedTemplates });
    if (selectedTemplate?.id) {
      const effectiveRoiContext = roiContext?.documentTemplate?.id
        ? roiContext
        : {
            ...roiContext,
            documentTemplate: {
              id: Number(selectedTemplate.id),
              name: selectedTemplate.name || 'School Release of Information',
              documentType: selectedTemplate.document_type || 'school_roi'
            }
          };
      const roiResponse = normalizeSmartSchoolRoiResponse({
        roiContext: effectiveRoiContext,
        intakeData,
        signedAt: now
      });
      const roiValidation = validateSmartSchoolRoiResponse(roiResponse);
      if (roiValidation.valid) {
        if (boundClient?.id && intakeData?.guardianSubmission?.kind !== 'additional_guardian') {
          try {
            await persistClientDateOfBirthIfMissing({
              clientId: boundClient.id,
              dateOfBirth: roiResponse.clientDateOfBirth
            });
          } catch {
            // best-effort
          }
        }
        const roiAuditTrail = {
          ...(await buildAuditTrail({
            link,
            submission: {
              ...updatedSubmission,
              submitted_at: now,
              client_name: roiResponse.clientFullName || null
            }
          })),
          smartSchoolRoi: true,
          embeddedStep: true,
          roiResponse,
          multiClientSignatureConsent: intakeData?.multiClientSignatureConsent || null,
          signatureData: embeddedSignatureData,
          clientIndex
        };
        const roiSignedResult = await PublicIntakeSigningService.generateSignedDocument({
          template: {
            ...selectedTemplate,
            template_type: 'html',
            html_content: buildSmartSchoolRoiHtml({
              roiContext: effectiveRoiContext,
              response: roiResponse,
              signedAt: now
            }),
            document_action_type: 'signature',
            signature_x: null,
            signature_y: null,
            signature_width: null,
            signature_height: null,
            signature_page: null
          },
          signatureData: embeddedSignatureData,
          signer,
          branding: {
            schoolName: effectiveRoiContext?.school?.name || '',
            agencyName: effectiveRoiContext?.agency?.name || '',
            schoolLogoKey: effectiveRoiContext?.school?.logoUrl || '',
            agencyLogoKey: effectiveRoiContext?.agency?.logoUrl || ''
          },
          auditTrail: roiAuditTrail,
          workflowData,
          submissionId,
          fieldDefinitions: [],
          fieldValues: {}
        });
        const embeddedClientId = Number(updatedSubmission?.client_id || 0) || null;
        await IntakeSubmissionDocument.create({
          intakeSubmissionId: submissionId,
          clientId: embeddedClientId,
          documentTemplateId: selectedTemplate.id,
          signedPdfPath: roiSignedResult.storagePath,
          pdfHash: roiSignedResult.pdfHash,
          signedAt: now,
          auditTrail: {
            ...roiAuditTrail,
            documentReference: roiSignedResult.referenceNumber || null,
            documentName: selectedTemplate.name || null
          }
        });

        if (roiSignedResult.storagePath) {
          paths.push(roiSignedResult.storagePath);
        }

        // Apply embedded ROI completion (same as standalone smart school ROI path)
        const roiClientId = Number(updatedSubmission?.client_id || embeddedClientId || 0) || null;
        if (roiClientId && roiResponse) {
          const schoolOrganizationId = Number(
            boundClient?.organization_id || link.organization_id || 0
          ) || null;

          {
            const clientRow = boundClient || await Client.findById(roiClientId, { includeSensitive: true }).catch(() => null);
            const roiDocTitle = effectiveRoiContext?.school?.name
              ? `${effectiveRoiContext.school.name} - Release of Information (Signed)`
              : `${selectedTemplate.name || 'School ROI'} (Signed)`;
            const attachedRoi = await attachSignedPdfToClient({
              clientId: roiClientId,
              link,
              clientRow,
              storagePath: roiSignedResult.storagePath,
              originalName: roiDocTitle,
              intakeSubmissionId: submissionId,
              expiresAt: retentionExpiresAt,
              ipAddress: updatedSubmission.ip_address,
              schoolOrganizationIdOverride: schoolOrganizationId,
              auditMetadata: {
                submissionId,
                templateId: selectedTemplate.id,
                smartSchoolRoi: true,
                embeddedStep: true
              },
              callerLabel: 'public_intake_smart_school_roi_embedded'
            });
            if (!attachedRoi?.ok) throw new Error('Unable to attach signed school release to child');
          }

          try {
            const accessUpdates = await applySmartSchoolRoiAccessDecisions({
              clientId: roiClientId,
              schoolOrganizationId: schoolOrganizationId || 0,
              response: roiResponse,
              guardianUserId: updatedSubmission.guardian_user_id, submissionId, signedAt: now,
              actorUserId: null
            });
            await logAuditEvent(req, {
              actionType: 'smart_school_roi_permissions_applied',
              agencyId: boundClient?.agency_id || null,
              metadata: {
                clientId: roiClientId,
                schoolOrganizationId,
                embeddedStep: true,
                packetReleaseAllowed: roiResponse.packetReleaseAllowed,
                schoolSchedulingSafetyLogisticsAuthorized: roiResponse.schoolSchedulingSafetyLogisticsAuthorized === true,
                approvedStaffCount: roiResponse.approvedStaffCount || 0,
                deniedStaffCount: roiResponse.deniedStaffCount || 0,
                accessUpdates
              }
            });
          } catch (accessErr) {
            console.error('[publicIntake] embedded ROI access decisions failed', { clientId: roiClientId, error: accessErr?.message });
            throw accessErr;
          }

          try {
            await applyClientRoiCompletion({
              clientId: roiClientId,
              signedAt: now,
              actorUserId: null
            });
          } catch (roiErr) {
            console.error('[publicIntake] embedded ROI completion failed, applying fallback', { clientId: roiClientId, error: roiErr?.message });
            try {
              const roiFallbackExpiry = new Date(now);
              roiFallbackExpiry.setUTCFullYear(roiFallbackExpiry.getUTCFullYear() + 3);
              await Client.update(roiClientId, { roi_expires_at: roiFallbackExpiry });
            } catch (fallbackErr) {
              console.error('[publicIntake] roi_expires_at fallback also failed', { clientId: roiClientId, error: fallbackErr?.message });
            }
          }

          try {
            await notifySchoolRoiCompletedForBackoffice({
              agencyId: boundClient?.agency_id || null,
              clientId: roiClientId,
              clientLabel: boundClient?.full_name || boundClient?.initials || `Client ${roiClientId}`,
              schoolLabel: effectiveRoiContext?.school?.name || 'school'
            });
          } catch {
            // best-effort
          }
        }
      } else {
        console.warn('[publicIntake] embedded school_roi payload failed validation; skipping packet include', {
          submissionId,
          missing: roiValidation.missing
        });
      }
    }
  }
  if (!paths.length) throw new Error('Unable to generate school release for child');
  return paths;
}

async function recordSharedPacketFailure(submissionId, failures) {
  if (!failures.size) return;
  const latest = await IntakeSubmission.findById(submissionId);
  const data = typeof latest?.intake_data === 'string' ? JSON.parse(latest.intake_data) : (latest?.intake_data || {});
  const next = { ...data, packetGeneration: { status: 'needs_review', failedClientIds: [...failures.keys()] } };
  await IntakeSubmission.updateById(submissionId, { intake_data: JSON.stringify(next), intake_data_hash: hashIntakeData(next) });
}

async function clearRecoveredPacketFailure(submissionId, clientIds) {
  const latest = await IntakeSubmission.findById(submissionId);
  const data = parseSubmissionIntakeData(latest) || {};
  if (data.packetGeneration?.status !== 'needs_review' || !clientIds.length) return;
  const rows = await IntakeSubmissionClient.listBySubmissionId(submissionId);
  if (!clientIds.every(id => rows.some(row => Number(row.client_id) === Number(id) && row.bundle_pdf_path))) return;
  const next = { ...data, packetGeneration: { status: 'complete', failedClientIds: [] } };
  await IntakeSubmission.updateById(submissionId, { intake_data: JSON.stringify(next), intake_data_hash: hashIntakeData(next) });
}

const normalizeName = (name) => String(name || '').trim();
const normalizeDateOnly = (value) => {
  const raw = String(value || '').trim();
  if (!raw) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const dt = new Date(raw);
  if (!Number.isFinite(dt.getTime())) return null;
  return dt.toISOString().slice(0, 10);
};
const findDateLikeValue = (obj = {}) => {
  if (!obj || typeof obj !== 'object') return null;
  const entries = Object.entries(obj);
  for (const [key, value] of entries) {
    if (!value) continue;
    const k = String(key || '').toLowerCase();
    if (/(date_?of_?birth|birth_?date|birthdate|^dob$)/.test(k)) {
      const norm = normalizeDateOnly(value);
      if (norm) return norm;
    }
  }
  return null;
};

const parseFeatureFlagsSafe = (raw) => {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw) || {};
    } catch {
      return {};
    }
  }
  return {};
};

const parseJsonObjectSafe = (raw) => {
  if (!raw) return null;
  if (typeof raw === 'object' && !Array.isArray(raw)) return raw;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }
  return null;
};

const compactText = (value, max = 240) => {
  const raw = String(value || '').replace(/\s+/g, ' ').trim();
  return raw ? raw.slice(0, max) : '';
};

const sanitizeApplicationPageJson = (raw) => {
  const obj = parseJsonObjectSafe(raw);
  if (!obj) return null;
  return sanitizeCareersPageJson(obj);
};
const mergeApplicationPageJson = (agencyPage, jobPage) => {
  const base = sanitizeApplicationPageJson(agencyPage) || null;
  const override = sanitizeApplicationPageJson(jobPage) || null;
  if (!base) return override;
  if (!override) return base;

  const pick = (key) => override[key] || base[key] || '';
  const merged = {
    eyebrow: pick('eyebrow'),
    lead: pick('lead'),
    titleHighlight: pick('titleHighlight'),
    heroImageUrl: pick('heroImageUrl'),
    heroImageAlt: pick('heroImageAlt'),
    heroImagePosition: pick('heroImagePosition'),
    heroFrameStyle: pick('heroFrameStyle'),
    secureTitle: pick('secureTitle'),
    secureSubtitle: pick('secureSubtitle'),
    startHeading: pick('startHeading'),
    startSubtitle: pick('startSubtitle'),
    startButtonText: pick('startButtonText'),
    startTimeNote: pick('startTimeNote'),
    showLeafAccent: override.showLeafAccent !== undefined ? override.showLeafAccent : base.showLeafAccent,
    featureCards: override.featureCards?.length ? override.featureCards : (base.featureCards || []),
    trustItems: override.trustItems?.length ? override.trustItems : (base.trustItems || []),
    whyModal: override.whyModal || base.whyModal || null,
    impactModal: override.impactModal || base.impactModal || null,
    bannerLinkAction: pick('bannerLinkAction'),
    navItems: override.navItems?.length ? override.navItems : (base.navItems || [])
  };
  return sanitizeApplicationPageJson(merged);
};
const parseLinkIntakeSteps = (link) => {
  const raw = link?.intake_steps;
  if (!raw) return [];
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
};

/** Smart registration, or standard intake that includes a Registration step (full paperwork + event enrollment). */
const linkSupportsPublicRegistrationFeatures = (link) => {
  if(isClientUpdatePacket(link))return false;
  const ft = String(link?.form_type || '').trim().toLowerCase();
  if (ft === 'smart_registration') return true;
  if (ft !== 'intake') return false;
  return parseLinkIntakeSteps(link).some(
    (s) => String(s?.type || '').trim().toLowerCase() === 'registration'
  );
};

const normalizeRegistrationSelections = (intakeData = null) => {
  const fromSubmission = intakeData?.responses?.submission?.registrationSelections;
  const raw = Array.isArray(fromSubmission) ? fromSubmission : [];
  return raw
    .filter((row) => row && typeof row === 'object')
    .map((row) => ({
      entityType: String(row.entityType || '').trim().toLowerCase(),
      entityId: Number(row.entityId || 0) || null,
      sourceProgramId: Number(row.sourceProgramId || 0) || null,
      sourceSiteId: Number(row.sourceSiteId || 0) || null,
      scheduleBlocks: Array.isArray(row.scheduleBlocks) ? row.scheduleBlocks : [],
      payerType: String(row.payerType || row.payer_type || '').trim().toLowerCase() || null
    }))
    .filter((row) => !!row.entityType);
};
/**
 * Some intake links have a hard-bound company_event_id (the link is "for"
 * a specific event), but the user doesn't go through an interactive
 * Registration step — the enrollment is implicit from the link itself.
 * Without a synthetic registration selection in intakeData.responses
 * .submission.registrationSelections, downstream consumers think there's
 * no registration on this submission and therefore:
 *   - Skip the Registration Confirmation ticket PDF (returned null).
 *   - Skip the EVENT_TITLE / EVENT_DATES placeholders for the email.
 *   - Persist registration_completion_event = null, so the frontend
 *     success page never displays the event the family signed up for.
 *
 * This helper mutates intakeData in-place to inject a single synthesized
 * { entityType: 'company_event', entityId: link.company_event_id } row
 * IFF (a) the link has a bound event, AND (b) no user-selected
 * company_event/event row already exists. It's a safe no-op otherwise.
 *
 * Called once at the top of each finalize handler so every downstream
 * registration-aware code path (ticket PDF, email placeholders,
 * registration_completion_event persistence) sees the bound event.
 */
/**
 * Stamp the request IP + user-agent + a server-side signedAt onto the
 * Insurance Authorization & Assignment of Benefits e-signature inside the
 * submission's insuranceInfo block, in place, so that:
 *   - the persisted intake_data row carries a complete audit record
 *   - the answers PDF / packet renders the same "signed by + when + how +
 *     IP + UA" attestation we already render for waiver sections
 *   - re-signing later overwrites the stamp atomically with the new request
 *
 * No-op if the parent never signed the insurance authorization (neither
 * a typed name nor a re-used drawn signature is present). Intended to be
 * called once per finalize handler, *before* JSON.stringify(intakeData).
 */
const stampInsuranceAuthorizationSignatureMeta = (intakeData, req, signedAtFallback) => {
  if (!intakeData || typeof intakeData !== 'object') return;
  // Find the submission bag in either the nested or flat shape.
  let submission = null;
  if (intakeData.responses && typeof intakeData.responses === 'object') {
    if (intakeData.responses.submission && typeof intakeData.responses.submission === 'object') {
      submission = intakeData.responses.submission;
    }
  }
  if (!submission && intakeData.submission && typeof intakeData.submission === 'object') {
    submission = intakeData.submission;
  }
  if (!submission || typeof submission !== 'object') return;
  const insInfo = submission.insuranceInfo;
  if (!insInfo || typeof insInfo !== 'object') return;
  const typed = String(insInfo.authorizationSignature || '').trim();
  const drawn = String(insInfo.authorizationSignatureData || '').trim();
  // No signature applied at all? Don't fabricate audit metadata.
  if (!typed && drawn.length < 50) return;
  let ip = null;
  try {
    ip = getClientIpAddress(req);
  } catch {
    ip = null;
  }
  const ua = req?.get ? req.get('user-agent') : (req?.headers?.['user-agent'] || null);
  insInfo.authorizationSignedIp = ip || null;
  insInfo.authorizationSignedUserAgent = ua || null;
  // Prefer the client-recorded signedAt (captured at the moment the parent
  // clicked "Apply my signature"), but fall back to server time at finalize
  // so we always have a trustworthy timestamp even if the client clock is
  // wildly skewed or omitted.
  if (!String(insInfo.authorizationSignedAt || '').trim()) {
    insInfo.authorizationSignedAt = (signedAtFallback || new Date()).toISOString
      ? (signedAtFallback || new Date()).toISOString()
      : new Date().toISOString();
  }
  if (!String(insInfo.authorizationSourceMethod || '').trim()) {
    insInfo.authorizationSourceMethod = drawn.length >= 50 ? 'reused_guardian_signature' : 'typed_full_name';
  }
};

const ensureLinkBoundCompanyEventSelection = (intakeData, link) => {
  const eventId = Number(link?.company_event_id || 0) || null;
  if (!eventId) return;
  if (!intakeData || typeof intakeData !== 'object') return;
  if (!intakeData.responses || typeof intakeData.responses !== 'object') {
    intakeData.responses = {};
  }
  if (!intakeData.responses.submission || typeof intakeData.responses.submission !== 'object') {
    intakeData.responses.submission = {};
  }
  const sub = intakeData.responses.submission;
  if (!Array.isArray(sub.registrationSelections)) {
    sub.registrationSelections = [];
  }
  const alreadyHasEvent = sub.registrationSelections.some((row) => {
    if (!row || typeof row !== 'object') return false;
    const t = String(row.entityType || '').trim().toLowerCase();
    return (t === 'company_event' || t === 'event') && Number(row.entityId || 0) === eventId;
  });
  if (alreadyHasEvent) return;
  sub.registrationSelections.push({
    entityType: 'company_event',
    entityId: eventId,
    sourceProgramId: Number(link?.program_id || 0) || null,
    sourceSiteId: null,
    scheduleBlocks: [],
    payerType: null,
    // Diagnostic — easy to spot in raw intake_data when debugging which
    // selections came from the link vs. an interactive selection step.
    _autoFromLinkBinding: true
  });
};

const extractRegistrationPayerType = (intakeData = null) => {
  const sub = intakeData?.responses?.submission && typeof intakeData.responses.submission === 'object'
    ? intakeData.responses.submission
    : {};
  const raw = String(sub.registrationPayerType || sub.registration_payer_type || '').trim().toLowerCase();
  if (raw === 'medicaid' || raw === 'cash') return raw;
  return null;
};
const registrationEntityType = (selection) => {
  const t = String(selection?.entityType || '').trim().toLowerCase();
  if (t === 'event') return 'company_event';
  return t;
};

/** Placeholders for completion email / PDFs tied to a selected company event registration. */
const loadRegistrationEventFieldPlaceholders = async (intakeData, link) => {
  const empty = {
    EVENT_TITLE: '',
    EVENT_DATES: '',
    EVENT_ADDRESS: '',
    EVENT_REPORT_TIME: '',
    EVENT_DURATION: '',
    // Optional: derived from company_event_session_dates
    EVENT_SESSIONS: ''
  };
  try {
    const evSel = normalizeRegistrationSelections(intakeData).find(
      (s) => registrationEntityType(s) === 'company_event'
    );
    if (!evSel?.entityId) return empty;
    const eventId = Number(evSel.entityId);
    if (!eventId) return empty;

    // Prefer scoped lookup when we can, but DO NOT fail hard if the intake link
    // is school-scoped (organization_id != agency_id). In those cases the strict
    // agency filter makes placeholders silently empty and the packet shows
    // "EVENT #<id>" despite the event having a title.
    const aid = Number(link?.agency_id || link?.organization_id || 0) || null;
    let er = null;
    try {
      if (aid) {
        const [rows] = await pool.execute(
          `SELECT title, starts_at, ends_at, timezone,
                  public_location_address, event_location_name, event_location_address
           FROM company_events
           WHERE id = ? AND agency_id = ?
           LIMIT 1`,
          [eventId, aid]
        );
        er = rows?.[0] || null;
      }
    } catch {
      // fall through
    }
    if (!er) {
      const [rows2] = await pool.execute(
        `SELECT title, starts_at, ends_at, timezone,
                public_location_address, event_location_name, event_location_address
         FROM company_events
         WHERE id = ?
         LIMIT 1`,
        [eventId]
      );
      er = rows2?.[0] || null;
    }
    if (!er) return empty;

    const title = String(er.title || '').trim();
    const tz = String(er.timezone || '').trim();
    const fmtOpts = tz ? { timeZone: tz } : {};

    // Prefer the per-session schedule (most accurate) when available.
    let sessions = [];
    try {
      const [sdRows] = await pool.execute(
        `SELECT session_date, starts_at, ends_at, timezone, location_label, location_address
         FROM company_event_session_dates
         WHERE company_event_id = ?
         ORDER BY starts_at ASC, session_date ASC`,
        [eventId]
      );
      sessions = Array.isArray(sdRows) ? sdRows : [];
    } catch {
      sessions = [];
    }

    const normalizeDate = (d) => {
      try {
        const dt = d instanceof Date ? d : new Date(d);
        if (!Number.isFinite(dt.getTime())) return '';
        return dt.toLocaleDateString(undefined, fmtOpts);
      } catch {
        return '';
      }
    };
    const normalizeTime = (d) => {
      try {
        const dt = d instanceof Date ? d : new Date(d);
        if (!Number.isFinite(dt.getTime())) return '';
        return dt.toLocaleTimeString(undefined, { ...fmtOpts, hour: 'numeric', minute: '2-digit' });
      } catch {
        return '';
      }
    };

    const firstSession = sessions.length ? sessions[0] : null;
    const lastSession = sessions.length ? sessions[sessions.length - 1] : null;

    const start = firstSession?.starts_at ? new Date(firstSession.starts_at) : (er.starts_at ? new Date(er.starts_at) : null);
    const end = lastSession?.ends_at ? new Date(lastSession.ends_at) : (er.ends_at ? new Date(er.ends_at) : null);

    const dates = start
      ? `${normalizeDate(start)}${
          end && Number.isFinite(end.getTime()) && normalizeDate(end) && normalizeDate(end) !== normalizeDate(start)
            ? ` – ${normalizeDate(end)}`
            : ''
        }`
      : '';
    const reportTime = start ? normalizeTime(start) : '';
    let duration = '';
    if (firstSession?.starts_at && firstSession?.ends_at) {
      try {
        const a = new Date(firstSession.starts_at);
        const b = new Date(firstSession.ends_at);
        const mins = Number.isFinite(a.getTime()) && Number.isFinite(b.getTime())
          ? Math.max(0, Math.round((b.getTime() - a.getTime()) / 60000))
          : 0;
        if (mins) duration = mins >= 120 ? `${Math.round(mins / 60)} hr` : `${mins} min`;
      } catch {
        duration = '';
      }
    }

    let sessionsText = '';
    if (sessions.length) {
      const lines = sessions.map((s) => {
        const d = s?.starts_at || s?.session_date;
        const st = s?.starts_at ? normalizeTime(s.starts_at) : '';
        const et = s?.ends_at ? normalizeTime(s.ends_at) : '';
        const t = st && et ? `${st} – ${et}` : (st || et || '');
        const dateStr = d ? normalizeDate(d) : '';
        return [dateStr, t].filter(Boolean).join(': ');
      }).filter(Boolean);
      sessionsText = lines.join('\n');
    }

    const addr = String(er.public_location_address || '').trim()
      || [er.event_location_name, er.event_location_address].filter(Boolean).join(' — ');
    return {
      EVENT_TITLE: title,
      EVENT_DATES: dates,
      EVENT_ADDRESS: addr,
      EVENT_REPORT_TIME: reportTime,
      EVENT_DURATION: duration,
      EVENT_SESSIONS: sessionsText
    };
  } catch {
    return empty;
  }
};

/** When the link is pinned to one company event, ensure enrollment still runs if selections are missing from the payload (defense in depth). Registration is always shown in the smart registration UI. */
const mergeLockedCompanyEventSelection = (selections, link, intakeData) => {
  const lockedId = Number(link?.company_event_id || 0) || null;
  const list = Array.isArray(selections) ? selections : [];
  if (!lockedId) return list;
  const hasLocked = list.some(
    (s) => registrationEntityType(s) === 'company_event' && Number(s.entityId) === lockedId
  );
  if (hasLocked) return list;
  const globalPayer = extractRegistrationPayerType(intakeData);
  const withoutConflictingEvents = list.filter((s) => registrationEntityType(s) !== 'company_event');
  return [
    {
      entityType: 'company_event',
      entityId: lockedId,
      sourceProgramId: null,
      sourceSiteId: null,
      scheduleBlocks: [],
      payerType: globalPayer || null
    },
    ...withoutConflictingEvents
  ];
};
const deriveRegistrationSlotDate = ({ selection = {}, intakeData = null, payload = null } = {}) => {
  const blocks = Array.isArray(selection?.scheduleBlocks) ? selection.scheduleBlocks : [];
  for (const block of blocks) {
    const startDate = normalizeDateOnly(block?.startDate);
    if (startDate) return startDate;
  }
  const fromSubmission = findDateLikeValue(intakeData?.responses?.submission || {});
  if (fromSubmission) return fromSubmission;
  const fromPayload = normalizeDateOnly(payload?.slotDate || payload?.eventDate || payload?.date);
  if (fromPayload) return fromPayload;
  return new Date().toISOString().slice(0, 10);
};
const enrollSmartRegistrationSelections = async ({
  link,
  intakeData = null,
  payload = {},
  submissionId = null,
  clientIds = [],
  guardianUserId = null
} = {}) => {
  const emptyRegistrationResult = () => ({
    attempted: false,
    selectionCount: 0,
    classEnrollments: 0,
    programAssignments: 0,
    programEventSignups: 0,
    companyEventEnrollments: 0,
    errors: []
  });
  // School ROI, job apps, intake without a Registration step, etc. do not run enrollment here.
  if (!linkSupportsPublicRegistrationFeatures(link)) {
    return emptyRegistrationResult();
  }
  let selections = normalizeRegistrationSelections(intakeData);
  selections = mergeLockedCompanyEventSelection(selections, link, intakeData);
  const result = {
    ...emptyRegistrationResult(),
    selectionCount: selections.length
  };
  result.enrolledCompanyEvents = [];
  if (!selections.length) return result;
  result.attempted = true;
  const uniqueClientIds = Array.from(new Set((Array.isArray(clientIds) ? clientIds : [])
    .map((id) => Number(id || 0))
    .filter((id) => Number.isFinite(id) && id > 0)));
  const globalPayer = extractRegistrationPayerType(intakeData);
  const lockedCompanyEventId = Number(link?.company_event_id || 0) || null;
  let agencyIdForEnrollment = null;
  if (uniqueClientIds.length) {
    const ph = uniqueClientIds.map(() => '?').join(',');
    try {
      const [agencyRows] = await pool.execute(
        `SELECT agency_id FROM clients WHERE id IN (${ph}) AND agency_id IS NOT NULL LIMIT 1`,
        uniqueClientIds
      );
      agencyIdForEnrollment = Number(agencyRows?.[0]?.agency_id || 0) || null;
    } catch {
      agencyIdForEnrollment = null;
    }
  }
  // Fall back to the link's agency_id when none of the clients have one
  // attached yet — happens when the kids were just created in the same
  // request and the in-memory `clientIds` resolved before the SELECT could
  // see them. Without this, multi-child company-event enrollment silently
  // skips the entire batch (no rows returned → agencyIdForEnrollment null).
  if (!agencyIdForEnrollment) {
    agencyIdForEnrollment = Number(link?.agency_id || 0) || null;
  }
  let participantUserId = Number(guardianUserId || 0) || null;
  if (!participantUserId) {
    const email = String(payload?.guardian?.email || '').trim().toLowerCase();
    if (email) {
      try {
        const existingUser = await User.findByEmail(email);
        participantUserId = Number(existingUser?.id || 0) || null;
      } catch {
        participantUserId = null;
      }
    }
  }
  for (const selection of selections) {
    const effectiveType = registrationEntityType(selection);
    if (effectiveType === 'class') {
      const classId = Number(selection.entityId || 0) || null;
      if (!classId || !uniqueClientIds.length) continue;
      let classOk = false;
      try {
        const [eligibleRows] = await pool.execute(
          `SELECT id FROM learning_program_classes
           WHERE id = ?
             AND registration_eligible = 1
             AND is_active = 1
             AND LOWER(COALESCE(status, '')) = 'active'
             AND (ends_at IS NULL OR ends_at >= NOW())
             AND (enrollment_opens_at IS NULL OR enrollment_opens_at <= NOW())
             AND (enrollment_closes_at IS NULL OR enrollment_closes_at >= NOW())
           LIMIT 1`,
          [classId]
        );
        classOk = !!(eligibleRows && eligibleRows.length);
      } catch {
        classOk = false;
      }
      if (!classOk) {
        result.errors.push({
          type: 'class_not_registration_eligible',
          classId,
          message: 'Class is not open for registration or outside the enrollment window'
        });
        continue;
      }
      for (const clientId of uniqueClientIds) {
        try {
          await LearningProgramClass.addClientMember({
            classId,
            clientId,
            membershipStatus: 'active',
            roleLabel: 'registered',
            agencyId: agencyIdForEnrollment,
            portalRegistration: true,
            payerType: selection.payerType || globalPayer || null,
            notes: `Auto-enrolled via smart registration link${submissionId ? ` (submission ${submissionId})` : ''}`,
            actorUserId: null
          });
          result.classEnrollments += 1;
        } catch (error) {
          result.errors.push({
            type: 'class_enrollment_failed',
            classId,
            clientId,
            message: error?.message || 'Unknown class enrollment error'
          });
        }
      }
      continue;
    }
    if (effectiveType === 'company_event') {
      const eventId = Number(selection.entityId || 0) || null;
      if (!eventId || !agencyIdForEnrollment || !uniqueClientIds.length) continue;
      if (lockedCompanyEventId && eventId !== lockedCompanyEventId) {
        result.errors.push({
          type: 'company_event_scope_mismatch',
          eventId,
          expectedEventId: lockedCompanyEventId,
          message: 'Selected event does not match this registration link.'
        });
        continue;
      }
      const payer = selection.payerType || globalPayer || null;
      try {
        const bulk = await enrollClientsInCompanyEvent({
          agencyId: agencyIdForEnrollment,
          eventId,
          clientIds: uniqueClientIds,
          payerType: payer
        });
        if (!bulk.ok) {
          result.errors.push({
            type: 'company_event_enrollment_failed',
            eventId,
            message: bulk.error || 'Company event enrollment failed',
            details: bulk.results
          });
          continue;
        }
        const okClientIds = (bulk.results || [])
          .filter((r) => r?.ok)
          .map((r) => Number(r.clientId))
          .filter((n) => Number.isFinite(n) && n > 0);
        const okCount = okClientIds.length;
        result.companyEventEnrollments += okCount;
        if (okCount > 0) {
          result.enrolledCompanyEvents.push({
            eventId,
            agencyId: agencyIdForEnrollment,
            clientIds: okClientIds
          });
        }
        for (const r of bulk.results || []) {
          if (!r?.ok) {
            result.errors.push({
              type: 'company_event_client_failed',
              eventId,
              clientId: r.clientId,
              message: r.error || 'Enrollment failed for client'
            });
          }
        }
      } catch (error) {
        result.errors.push({
          type: 'company_event_enrollment_failed',
          eventId,
          message: error?.message || 'Unknown company event enrollment error'
        });
      }
      continue;
    }
    if (effectiveType === 'program_event') {
      const programId = Number(selection.sourceProgramId || 0) || null;
      const siteId = Number(selection.sourceSiteId || 0) || null;
      const slotId = Number(selection.entityId || 0) || null;
      if (!programId || !participantUserId) continue;
      try {
        await ProgramStaffAssignment.create({
          programId,
          userId: participantUserId,
          role: 'participant',
          minScheduledHoursPerWeek: null,
          minOnCallHoursPerWeek: null,
          createdByUserId: null
        });
        result.programAssignments += 1;
      } catch (error) {
        result.errors.push({
          type: 'program_assignment_failed',
          programId,
          userId: participantUserId,
          message: error?.message || 'Unknown program assignment error'
        });
      }
      if (!siteId || !slotId) continue;
      const slotDate = deriveRegistrationSlotDate({ selection, intakeData, payload });
      try {
        const [existingRows] = await pool.execute(
          `SELECT id
           FROM program_shift_signups
           WHERE program_site_id = ?
             AND program_site_shift_slot_id = ?
             AND user_id = ?
             AND slot_date = ?
             AND status IN ('confirmed', 'pending')
           LIMIT 1`,
          [siteId, slotId, participantUserId, slotDate]
        );
        if (existingRows?.length) continue;
        const [slotRows] = await pool.execute(
          `SELECT start_time, end_time
           FROM program_site_shift_slots
           WHERE id = ?
           LIMIT 1`,
          [slotId]
        );
        const slot = slotRows?.[0] || {};
        await ProgramShiftSignup.create({
          programSiteId: siteId,
          programSiteShiftSlotId: slotId,
          userId: participantUserId,
          slotDate,
          startTime: slot?.start_time || null,
          endTime: slot?.end_time || null,
          signupType: 'scheduled'
        });
        result.programEventSignups += 1;
      } catch (error) {
        result.errors.push({
          type: 'program_event_signup_failed',
          programId,
          siteId,
          slotId,
          userId: participantUserId,
          message: error?.message || 'Unknown program event signup error'
        });
      }
    }
  }
  return result;
};
const extractGuardianProfileFromPayload = ({ payload = {}, intakeData = {}, submission = null } = {}) => {
  const guardianBody = payload?.guardian && typeof payload.guardian === 'object' ? payload.guardian : {};
  const guardianIntake = intakeData?.guardian && typeof intakeData.guardian === 'object' ? intakeData.guardian : {};
  // The submission row itself has signer_* columns that are populated the
  // moment the user types their name/email on the first step. Including them
  // here lets `persistGuardianProfileForClient` build a usable profile even
  // mid-flow (e.g. when the payment step triggers early guardian
  // provisioning and we haven't yet collected the full "guardian" block).
  const submissionRow = submission && typeof submission === 'object' ? submission : {};
  const payloadSignerName = payload?.signer_name || payload?.signerName || submissionRow?.signer_name || '';
  const payloadSignerEmail = payload?.signer_email || payload?.signerEmail || submissionRow?.signer_email || '';
  const payloadSignerPhone = payload?.signer_phone || payload?.signerPhone || submissionRow?.signer_phone || '';
  const responses = intakeData?.responses && typeof intakeData.responses === 'object' ? intakeData.responses : {};
  const guardianResponses = responses?.guardian && typeof responses.guardian === 'object' ? responses.guardian : {};
  const submissionResponses = responses?.submission && typeof responses.submission === 'object' ? responses.submission : {};
  // Signer/signature step often stashes the guardian's typed name here; check
  // both nested shapes used by different intake types.
  const signerResponses = responses?.signer && typeof responses.signer === 'object' ? responses.signer : {};
  const guardianInfoResponses = responses?.guardianInfo && typeof responses.guardianInfo === 'object' ? responses.guardianInfo : {};
  const pick = (...values) => values.find((v) => String(v || '').trim()) || '';
  // When the intake only captured a single "signer_name" string, split it on
  // the first whitespace so we still get first/last separately for the
  // guardian profile card.
  const signerNameStr = String(payloadSignerName || '').trim();
  const signerNameParts = signerNameStr ? signerNameStr.split(/\s+/) : [];
  const signerFirst = signerNameParts[0] || '';
  const signerLast = signerNameParts.length > 1 ? signerNameParts.slice(1).join(' ') : '';
  const firstName = normalizeName(
    pick(
      guardianBody?.firstName,
      guardianBody?.first_name,
      guardianIntake?.firstName,
      guardianIntake?.first_name,
      guardianResponses?.firstName,
      guardianResponses?.first_name,
      guardianResponses?.guardianFirstName,
      guardianResponses?.guardian_first_name,
      guardianResponses?.guardian_first,
      guardianResponses?.guardian_legal_first,
      submissionResponses?.legal_first_name,
      guardianInfoResponses?.firstName,
      guardianInfoResponses?.first_name,
      submissionResponses?.firstName,
      submissionResponses?.first_name,
      submissionResponses?.guardianFirstName,
      submissionResponses?.guardian_first_name,
      submissionResponses?.guardian_first,
      signerResponses?.firstName,
      signerResponses?.first_name,
      signerFirst
    )
  ) || null;
  const lastName = normalizeName(
    pick(
      guardianBody?.lastName,
      guardianBody?.last_name,
      guardianIntake?.lastName,
      guardianIntake?.last_name,
      guardianResponses?.lastName,
      guardianResponses?.last_name,
      guardianResponses?.guardianLastName,
      guardianResponses?.guardian_last_name,
      guardianResponses?.guardian_last,
      guardianResponses?.guardian_legal_last,
      submissionResponses?.legal_last_name,
      guardianInfoResponses?.lastName,
      guardianInfoResponses?.last_name,
      submissionResponses?.lastName,
      submissionResponses?.last_name,
      submissionResponses?.guardianLastName,
      submissionResponses?.guardian_last_name,
      submissionResponses?.guardian_last,
      signerResponses?.lastName,
      signerResponses?.last_name,
      signerLast
    )
  ) || null;
  const fullName = normalizeName(`${firstName || ''} ${lastName || ''}`) || signerNameStr || null;
  const email = normalizeName(
    pick(
      guardianBody?.email,
      guardianIntake?.email,
      guardianResponses?.email,
      guardianResponses?.guardianEmail,
      guardianResponses?.guardian_email,
      guardianResponses?.email_address,
      guardianInfoResponses?.email,
      submissionResponses?.email,
      submissionResponses?.guardianEmail,
      submissionResponses?.guardian_email,
      submissionResponses?.email_address,
      signerResponses?.email,
      payloadSignerEmail
    )
  ).toLowerCase() || null;
  const phone = normalizeName(
    pick(
      guardianBody?.phone,
      guardianBody?.phoneNumber,
      guardianBody?.phone_number,
      guardianIntake?.phone,
      guardianIntake?.phoneNumber,
      guardianIntake?.phone_number,
      guardianResponses?.phone,
      guardianResponses?.guardianPhone,
      guardianResponses?.guardian_phone,
      guardianResponses?.phoneNumber,
      guardianResponses?.phone_number,
      guardianInfoResponses?.phone,
      guardianInfoResponses?.phoneNumber,
      submissionResponses?.phone,
      submissionResponses?.guardianPhone,
      submissionResponses?.guardian_phone,
      submissionResponses?.phoneNumber,
      submissionResponses?.phone_number,
      signerResponses?.phone,
      payloadSignerPhone
    )
  ) || null;
  const relationship = normalizeName(
    pick(
      (payload?.intakeForSelf === true || intakeData?.intakeForSelf === true) ? 'self' : null,
      guardianBody?.relationship,
      guardianIntake?.relationship,
      guardianResponses?.relationship,
      guardianResponses?.guardianRelationship,
      guardianResponses?.guardian_relationship,
      guardianInfoResponses?.relationship,
      submissionResponses?.relationship,
      submissionResponses?.guardianRelationship,
      submissionResponses?.guardian_relationship,
      guardianResponses?.guardian_relationship_to_child,
      submissionResponses?.guardian_relationship_to_child,
      signerResponses?.relationship
    )
  ) || null;
  const dateOfBirth = normalizeDateOnly(
    guardianBody?.dateOfBirth
    || guardianIntake?.dateOfBirth
    || guardianBody?.dob
    || guardianIntake?.dob
    || guardianInfoResponses?.dateOfBirth
    || guardianInfoResponses?.dob
    || findDateLikeValue(guardianResponses)
    || findDateLikeValue(submissionResponses)
  );
  const profile = { firstName, lastName, fullName, email, phone, relationship, dateOfBirth };
  const hasAny = Object.values(profile).some((v) => String(v || '').trim());
  return hasAny ? profile : null;
};
const persistGuardianProfileForClient = async ({
  clientId,
  payload = {},
  intakeData = {},
  submission = null,
  source = 'public_intake'
} = {}) => {
  const cid = Number(clientId || 0);
  if (!cid) return;
  // The second parent's answers remain on their own encrypted submission.
  // Do not replace the first parent's chart contact/prefill with those answers.
  if (payload?.coGuardianToken) return;
  const profile = extractGuardianProfileFromPayload({ payload, intakeData, submission });
  if (!profile) return;
  await ClientGuardianIntakeProfile.upsertForClient({
    clientId: cid,
    profile,
    source
  });
};
let hasClientDateOfBirthColumnCache = null;
const hasClientDateOfBirthColumn = async () => {
  if (hasClientDateOfBirthColumnCache !== null) return hasClientDateOfBirthColumnCache;
  try {
    const [rows] = await pool.execute(
      "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'clients' AND COLUMN_NAME = 'date_of_birth' LIMIT 1"
    );
    hasClientDateOfBirthColumnCache = (rows || []).length > 0;
  } catch {
    hasClientDateOfBirthColumnCache = false;
  }
  return hasClientDateOfBirthColumnCache;
};
const persistClientDateOfBirthIfMissing = async ({ clientId, dateOfBirth }) => {
  const cid = Number(clientId || 0);
  const dob = normalizeDateOnly(dateOfBirth);
  if (!cid || !dob) return;
  if (!await hasClientDateOfBirthColumn()) return;
  // DATE columns cannot be compared to '' in MySQL strict mode (ER_TRUNCATED_WRONG_VALUE).
  await pool.execute(
    `UPDATE clients
     SET date_of_birth = ?
     WHERE id = ?
       AND date_of_birth IS NULL`,
    [dob, cid]
  );
};

const parseSubmissionIntakeData = (submission) => {
  if (!submission?.intake_data) return null;
  try {
    return typeof submission.intake_data === 'string'
      ? JSON.parse(submission.intake_data)
      : submission.intake_data;
  } catch {
    return null;
  }
};

/** Best-effort repair when a submitted smart ROI already has a bundle but client DOB was never synced. */
export const repairSmartSchoolRoiClientDateOfBirthFromSubmission = async ({
  submission,
  link,
  clientId,
  roiContext = null
} = {}) => {
  const cid = Number(clientId || 0);
  if (!cid || !submission) return;
  const formType = String(link?.form_type || '').toLowerCase();
  const intakeData = parseSubmissionIntakeData(submission);
  // Even filling an empty DOB is a chart change. An additional guardian's
  // answer belongs in the review queue, including on completed-packet retries.
  if (intakeData?.guardianSubmission?.kind === 'additional_guardian') return;
  if (intakeChildRoster(intakeData || {}).length > 1) return;
  const hasRoiPayload = intakeData?.smartSchoolRoi && typeof intakeData.smartSchoolRoi === 'object';
  if (formType !== 'smart_school_roi' && !hasRoiPayload) return;
  const roiResponse = normalizeSmartSchoolRoiResponse({
    roiContext: roiContext || {},
    intakeData: intakeData || {},
    signedAt: submission.submitted_at || submission.updated_at || new Date()
  });
  if (!roiResponse?.clientDateOfBirth) return;
  try {
    await persistClientDateOfBirthIfMissing({
      clientId: cid,
      dateOfBirth: roiResponse.clientDateOfBirth
    });
  } catch (e) {
    console.warn('[publicIntake] smart ROI DOB repair failed', { clientId: cid, message: e?.message });
  }
};
const parseIntakeYesNo = (val) => {
  const s = String(val ?? '').trim().toLowerCase();
  if (['yes', 'true', '1', 'y'].includes(s)) return true;
  if (['no', 'false', '0', 'n'].includes(s)) return false;
  return null;
};

/** Merge demographics step + clinical question keys used for client / guardian profile sync.
 *  Pass `perClientResponses` (i.e. intakeData.responses.clients[i]) so per-child
 *  question answers (`client_grade`, `client_dob`, `client_sex`, `client_street`,
 *  ...) are layered on top of the submission-level demographics step. Without
 *  this, multi-child submissions stamped every sibling with the same (often
 *  empty) submission-level data and lost per-child grade/DOB/address/sex.
 */
const buildMergedDemographicsForPersist = ({
  submission = {},
  perClientResponses = null,
  intakeData = null,
  clientIndex = 0
} = {}) => {
  const base = submission?.demographicsInfo && typeof submission.demographicsInfo === 'object'
    ? { ...submission.demographicsInfo }
    : {};
  const clinical = submission?.clinicalResponses && typeof submission.clinicalResponses === 'object'
    ? submission.clinicalResponses
    : {};
  const perClient = perClientResponses && typeof perClientResponses === 'object'
    ? perClientResponses
    : {};
  const sexFrom = (bag) => ['child_sex', 'sex', 'client_sex', 'child_gender', 'gender', 'client_gender']
    .map((key) => bag?.[key])
    .find((value) => typeof value === 'string' && value.trim());
  // Per-child fields take precedence over both the submission-level
  // demographics step and the submission-level clinical responses, since they
  // are the most specific answer for THIS sibling on THIS submission.
  const pickPerChild = (perChildKey, fallback) => {
    const v = perClient[perChildKey];
    if (v === null || v === undefined) return fallback;
    if (typeof v === 'string' && !v.trim()) return fallback;
    return v;
  };
  const gradeFromIntake = intakeData
    ? extractGradeFromIntakeData({ intakeData, clientIndex })
    : null;
  const merged = {
    ...base,
    grade: gradeFromIntake
      || pickPerChild('client_grade', clinical.client_grade || base.grade),
    // guardian_preferred_language is conceptually submission-level, but some
    // forms (notably per-child clinical question steps) serialize it inside
    // each `responses.clients[i]` bag. Prefer the per-child value when present
    // so the Overview's `primary_parent_language` mirrors correctly.
    guardianPreferredLanguage: pickPerChild(
      'guardian_preferred_language',
      clinical.guardian_preferred_language || base.guardianPreferredLanguage
    ),
    dob: pickPerChild(
      'child_dob',
      pickPerChild(
        'date_of_birth',
        pickPerChild('client_dob', submission.date_of_birth || clinical.date_of_birth || base.dob)
      )
    ),
    gender: sexFrom(perClient)
      || sexFrom(perClient.demographicsInfo)
      || sexFrom(clinical)
      || sexFrom(submission)
      || (intakeData?.intakeForSelf === true ? sexFrom(intakeData?.responses?.guardian) : null)
      || base.gender
      || null,
    genderSelfDescribe: pickPerChild(
      'child_gender_self_describe',
      pickPerChild('gender_self_describe', submission.gender_self_describe || base.genderSelfDescribe)
    ),
    ethnicity: pickPerChild('client_ethnicity', pickPerChild('ethnicity', submission.ethnicity || base.ethnicity)),
    preferredLanguage: pickPerChild(
      'child_preferred_language',
      pickPerChild(
        'preferred_language',
        pickPerChild(
          'client_preferred_language',
          clinical.client_preferred_language || submission.preferred_language || base.preferredLanguage
        )
      )
    ),
    phone: pickPerChild(
      'phone_number',
      pickPerChild('guardian_phone', submission.phone_number || base.phone)
    ),
    addressStreet: pickPerChild(
      'address_street',
      pickPerChild('client_street', submission.address_street || base.addressStreet)
    ),
    addressApt: pickPerChild('address_apt', pickPerChild('client_apt', submission.address_apt || base.addressApt)),
    addressCity: pickPerChild('address_city', pickPerChild('client_city', submission.address_city || base.addressCity)),
    addressState: pickPerChild('address_state', pickPerChild('client_state', submission.address_state || base.addressState)),
    addressZip: pickPerChild('address_zip', pickPerChild('client_zip', submission.address_zip || base.addressZip)),
    emergencyContactName: pickPerChild(
      'emergency_contact_name',
      clinical.emergency_contact_name || submission.emergency_contact_name || base.emergencyContactName
    ),
    emergencyContactRelationship: pickPerChild(
      'emergency_contact_relationship',
      clinical.emergency_contact_relationship
        || submission.emergency_contact_relationship
        || base.emergencyContactRelationship
    ),
    emergencyContactPhone: pickPerChild(
      'emergency_contact_phone',
      clinical.emergency_contact_phone || submission.emergency_contact_phone || base.emergencyContactPhone
    ),
    eloping: pickPerChild('client_eloping', clinical.client_eloping ?? base.eloping),
    elopingNotes: pickPerChild('client_eloping_notes', clinical.client_eloping_notes ?? base.elopingNotes),
    extraAssistance: pickPerChild(
      'client_extra_assistance',
      clinical.client_extra_assistance ?? base.extraAssistance
    ),
    extraAssistanceNotes: pickPerChild(
      'client_extra_assistance_notes',
      clinical.client_extra_assistance_notes ?? base.extraAssistanceNotes
    )
  };
  const hasAny = Object.values(merged).some((v) => {
    if (v === null || v === undefined) return false;
    if (typeof v === 'boolean') return true;
    return String(v).trim().length > 0;
  });
  return hasAny ? merged : null;
};

/** Merge guardian preferred language from intake into encrypted guardian intake profile JSON. */
const persistGuardianPreferredLanguageOnIntakeProfile = async ({ clientId, demographicsInfo }) => {
  const cid = Number(clientId || 0);
  if (!cid || !demographicsInfo || typeof demographicsInfo !== 'object') return;
  const lang = String(
    demographicsInfo.guardianPreferredLanguage
    ?? demographicsInfo.guardian_preferred_language
    ?? ''
  ).trim();
  if (!lang) return;
  try {
    const existing = await ClientGuardianIntakeProfile.findByClientId(cid);
    const base = existing && typeof existing === 'object' ? { ...existing } : {};
    delete base.source;
    delete base.updated_at;
    const merged = { ...base, primaryLanguage: lang };
    const hasAny = Object.values(merged).some((v) => String(v || '').trim());
    if (!hasAny) return;
    await ClientGuardianIntakeProfile.upsertForClient({
      clientId: cid,
      profile: merged,
      source: 'public_intake'
    });
  } catch (e) {
    console.warn('[publicIntake] guardian preferred language persist failed', { clientId: cid, message: e?.message });
  }
};

const persistClientDemographicsIfProvided = async ({ clientId, demographicsInfo }) => {
  const cid = Number(clientId || 0);
  if (!cid || !demographicsInfo || typeof demographicsInfo !== 'object') return;

  const updates = [];
  const values = [];

  const addIfPresent = (col, val) => {
    const v = String(val || '').trim();
    if (v) { updates.push(`${col} = ?`); values.push(v); }
  };

  if (demographicsInfo.dob) {
    const dob = normalizeDateOnly(demographicsInfo.dob);
    if (dob) {
      updates.push('date_of_birth = COALESCE(date_of_birth, ?)');
      values.push(dob);
    }
  }
  const genderRaw = String(demographicsInfo.gender || '').trim();
  const genderDescribed = String(demographicsInfo.genderSelfDescribe || '').trim();
  const genderVal = genderRaw === 'self_describe' && genderDescribed ? genderDescribed : genderRaw;
  // Fill blank sex from intake; never overwrite a sex already on the client record.
  if (genderVal) {
    updates.push("gender = COALESCE(NULLIF(TRIM(gender), ''), ?)");
    values.push(genderVal);
  }
  addIfPresent('ethnicity', demographicsInfo.ethnicity);
  addIfPresent('preferred_language', demographicsInfo.preferredLanguage);
  addIfPresent('contact_phone', demographicsInfo.phone);
  // The Overview tab reads `primary_client_language` and `primary_parent_language`
  // (the columns the bulk client upload writes). Without mirroring here, the
  // intake's `client_preferred_language` / `guardian_preferred_language` answers
  // landed in `preferred_language` only and Overview displayed "-" for both
  // language rows even after a complete intake. Mirror them so the Overview
  // panels and the existing `preferred_language` reader (clinical card, demo
  // export) both stay populated from the intake answers.
  addIfPresent('primary_client_language', demographicsInfo.preferredLanguage);
  addIfPresent('primary_parent_language', demographicsInfo.guardianPreferredLanguage);
  addIfPresent('address_street', demographicsInfo.addressStreet);
  addIfPresent('address_apt', demographicsInfo.addressApt);
  addIfPresent('address_city', demographicsInfo.addressCity);
  addIfPresent('address_state', demographicsInfo.addressState);
  addIfPresent('address_zip', demographicsInfo.addressZip);
  addIfPresent('emergency_contact_name', demographicsInfo.emergencyContactName);
  addIfPresent('emergency_contact_relationship', demographicsInfo.emergencyContactRelationship);
  addIfPresent('emergency_contact_phone', demographicsInfo.emergencyContactPhone);

  const gradeRaw = demographicsInfo.grade ?? demographicsInfo.clientGrade ?? null;
  if (gradeRaw !== null && gradeRaw !== undefined && String(gradeRaw).trim()) {
    try {
      const g = normalizeGradeForSave(gradeRaw);
      if (g) {
        updates.push('grade = ?');
        values.push(g);
      }
    } catch {
      // ignore invalid grade
    }
  }

  const elopingYn = parseIntakeYesNo(demographicsInfo.eloping ?? demographicsInfo.client_eloping);
  if (elopingYn !== null) {
    updates.push('eloping_flag = ?');
    values.push(elopingYn ? 1 : 0);
  }
  const elopingNotes = String(demographicsInfo.elopingNotes ?? demographicsInfo.client_eloping_notes ?? '').trim();
  if (elopingYn !== null || elopingNotes) {
    updates.push('eloping_notes = ?');
    values.push(elopingNotes ? elopingNotes.slice(0, 65000) : null);
  }

  const assistYn = parseIntakeYesNo(
    demographicsInfo.extraAssistance ?? demographicsInfo.client_extra_assistance
  );
  if (assistYn !== null) {
    updates.push('extra_assistance_flag = ?');
    values.push(assistYn ? 1 : 0);
  }
  const assistNotes = String(
    demographicsInfo.extraAssistanceNotes ?? demographicsInfo.client_extra_assistance_notes ?? ''
  ).trim();
  if (assistYn !== null || assistNotes) {
    updates.push('extra_assistance_notes = ?');
    values.push(assistNotes ? assistNotes.slice(0, 65000) : null);
  }

  if (!updates.length) {
    await persistGuardianPreferredLanguageOnIntakeProfile({ clientId: cid, demographicsInfo });
    return;
  }
  values.push(cid);
  try {
    await pool.execute(`UPDATE clients SET ${updates.join(', ')} WHERE id = ?`, values);
  } catch (e) {
    // Best-effort; ignore if columns don't exist yet (migration pending)
    console.warn('[publicIntake] demographics persist failed', { clientId: cid, message: e?.message });
  }
  await persistGuardianPreferredLanguageOnIntakeProfile({ clientId: cid, demographicsInfo });
};

/**
 * Per-child "save what the parent typed" orchestration. Called once per child
 * inside the per-client loop, after that child's signed PDFs have been
 * attached. Replaces three near-identical inline blocks (school-roi flow +
 * registration flow) with one call so future regressions hit one place.
 *
 * Does, in order:
 *   1. Build per-child demographics (per-child responses take priority over
 *      submission-level fields — this is what was missing for sibling 2).
 *   2. Persist demographics to `clients` (grade, language, address, DOB,
 *      sex, eloping/assistance flags + their notes).
 *   3. Mirror primary insurer name from insurance step.
 *   4. Auto-mark Document Status checklist items as RECEIVED.
 *
 * Each step is independent — failure in one does not abort the others — and
 * each failure logs with enough context to diagnose later.
 */
export const persistChildIntakeData = async ({
  clientId,
  intakeData,
  clientIndex,
  submissionId,
  completedAt,
  flowLabel = 'public_intake',
  documentsComplete = true,
  preserveClientDemographics = false,
  intakeCompletionNote = 'Marked received automatically after intake completion'
}) => {
  const cid = Number(clientId || 0);
  if (!cid) return { ok: false, reason: 'missing_client_id' };

  const result = { ok: true, demographicsPersisted: false, insurerPersisted: false, checklistMarked: false };

  // A second guardian supplies their own observations and insurance. Their
  // enrollment must never replace the established child's identity or address.
  // 1) + 2) Demographics. Per-child responses (intakeData.responses.clients[i])
  // take priority over submission-level fields; without that merge, siblings
  // got each other's grade/DOB/address (or nothing). Normalize flat-shape
  // submissions first so grade answers on the submission bag or mixed into
  // intakeData.clients[i] are not missed at persist time.
  try {
    const normalizedIntakeData = normalizeIntakeDataShape(intakeData);
    const perChildResponses = Array.isArray(normalizedIntakeData?.responses?.clients)
      ? (normalizedIntakeData.responses.clients[clientIndex] || null)
      : null;
    const demographicsInfo = buildMergedDemographicsForPersist({
      submission: normalizedIntakeData?.responses?.submission || {},
      perClientResponses: perChildResponses,
      intakeData: normalizedIntakeData,
      clientIndex
    });
    if (preserveClientDemographics) {
      const source = submissionId ? await IntakeSubmission.findById(submissionId) : null;
      const { guardianDemographics, enrollmentDemographicValues } = await import('../services/guardianDemographics.service.js');
      const proposal = enrollmentDemographicValues({ child: normalizedIntakeData?.clients?.[clientIndex] || {},
        responses: perChildResponses || {}, demographics: demographicsInfo || {} });
      result.demographicsReview = await guardianDemographics.enqueueFromEnrollment({ clientId: cid, submissionId,
        guardianUserId: Number(source?.guardian_user_id || 0), values: proposal });
    } else if (demographicsInfo) {
      await persistClientDemographicsIfProvided({ clientId: cid, demographicsInfo });
      result.demographicsPersisted = true;
    }
  } catch (demoErr) {
    console.error('[publicIntake] per-child demographics persist failed', {
      clientId: cid,
      submissionId,
      clientIndex,
      flow: flowLabel,
      error: demoErr?.message || demoErr
    });
    // A failed review-queue write must remain retryable, not silently discard a
    // parent's conflicting details while reporting the packet as complete.
    if (preserveClientDemographics) throw demoErr;
  }

  let insuranceCardsMissing = [];
  let insuranceDetailsNeedFollowUp = false;
  let existingInsuranceOnFile = false;
  const insuranceDeferred = intakeData?.staffAcceptance?.insuranceDeferred === true;
  // 3) Primary insurer + charge fields from the insurance step.
  try {
    const normalizedForInsurance = normalizeIntakeDataShape(intakeData);
    const insuranceInfo =
      normalizedForInsurance?.responses?.submission?.insuranceInfo
      || intakeData?.responses?.submission?.insuranceInfo
      || intakeData?.submission?.insuranceInfo
      || null;
    const [clientRows] = await pool.execute('SELECT agency_id, full_name, date_of_birth, gender, address_street, address_apt, address_city, address_state, address_zip FROM clients WHERE id = ?', [cid]);
    const agencyId = Number(clientRows[0]?.agency_id || 0);
    const sourceSubmission = submissionId ? await IntakeSubmission.findById(submissionId) : null;
    const guardianUserId = Number(sourceSubmission?.guardian_user_id || 0);
    const clientCount = Math.max(1, normalizedForInsurance?.responses?.clients?.length || normalizedForInsurance?.clients?.length || 1);
    const coverage = insuranceDeferred ? null : insuranceForIntakeClient(insuranceInfo, clientIndex, clientCount);
    insuranceCardsMissing = missingInsuranceCards(coverage);
    insuranceDetailsNeedFollowUp = !!intakeData?.staffAcceptance && insuranceInfo?.isSelfPay !== true
      && (!coverage?.primary?.insurerName || !coverage?.primary?.memberId);
    if (insuranceDeferred && agencyId) {
      const onFile = await readClientInsurance(cid, agencyId);
      existingInsuranceOnFile = !!(onFile?.primary?.insurerName && onFile.primary.memberId);
    }
    if (coverage && agencyId) {
      let profileId = null;
      if (guardianUserId) {
        profileId = await GuardianInsuranceProfile.upsert({ guardianUserId, clientId: cid, agencyId,
          intakeSubmissionId: submissionId, ...coverage });
        await pool.execute('INSERT IGNORE INTO guardian_insurance_clients (profile_id, client_id, agency_id, confirmed_by_user_id) VALUES (?, ?, ?, ?)', [profileId, cid, agencyId, guardianUserId]);
      }
      const person = normalizedForInsurance?.responses?.clients?.[clientIndex] || normalizedForInsurance?.clients?.[clientIndex] || {};
      const demographics = clientRows[0] || {};
      const { patientFromDemographics } = await import('../services/clientInsurance.service.js');
      await applySubmittedClientInsurance({ clientId: cid, agencyId, ...coverage, profileId, confirmedBy: guardianUserId || null,
        patient: preserveClientDemographics ? patientFromDemographics(demographics) : {
          firstName: person.child_legal_first || person.client_first || person.firstName || person.legalFirstName || '', lastName: person.child_legal_last || person.client_last || person.lastName || person.legalLastName || '',
          dateOfBirth: normalizeDateOnly(demographics.date_of_birth) || '', sex: patientFromDemographics(demographics).sex,
          addressLine1: demographics.address_street, addressLine2: demographics.address_apt, city: demographics.address_city, state: demographics.address_state, postalCode: demographics.address_zip } });
      result.insurerPersisted = true;
      const { enqueueIntakeEligibility } = await import('../services/intakeEligibility.service.js');
      await enqueueIntakeEligibility({agencyId,clientId:cid,submissionId,
        insuranceCardsMissing:!coverage.primaryCardFrontUrl || !coverage.primaryCardBackUrl || !!coverage.secondary && (!coverage.secondaryCardFrontUrl || !coverage.secondaryCardBackUrl)});
      if (coverage.primary.insurerName) {
        const { resolveInsuranceTypeIdForAgency } = await import('../utils/resolveInsuranceTypeId.js');
        const typeId = await resolveInsuranceTypeIdForAgency(agencyId, coverage.primary.insurerName);
        if (typeId) await pool.execute('UPDATE clients SET insurance_type_id = COALESCE(insurance_type_id, ?) WHERE id = ?', [typeId, cid]);
      }
      if(profileId && coverage.primaryCardFrontUrl && coverage.primaryCardBackUrl) {
        const {syncSubmittedCardReview}=await import('../services/insuranceCards/service.js');
        await syncSubmittedCardReview({agencyId,profileId});
      }
    } else if (agencyId && insuranceInfo?.isSelfPay === true) {
      const { recordIntakeSelfPaySelection } = await import('../services/intakeSelfPaySelection.service.js');
      const choice = await recordIntakeSelfPaySelection({ clientId: cid, agencyId, isSelfPay: true });
      result.selfPayRecorded = choice.applied;
      if (!choice.applied) {
        const { queueInsuranceVerificationSafely } = await import('../services/insuranceVerificationTask.service.js');
        await queueInsuranceVerificationSafely({ agencyId, clientId: cid, reason: 'missing_identity' });
      }
    } else if (agencyId && insuranceInfo?.useInsuranceOnFile) {
      const { enqueueIntakeEligibility } = await import('../services/intakeEligibility.service.js');
      await enqueueIntakeEligibility({agencyId,clientId:cid,submissionId});
    } else if (agencyId && insuranceInfo && !insuranceInfo.isSelfPay) {
      // An ambiguous multi-child assignment must reach billing instead of
      // copying one child's Medicaid identifier to a sibling.
      const { queueInsuranceVerificationSafely } = await import('../services/insuranceVerificationTask.service.js');
      await queueInsuranceVerificationSafely({agencyId,clientId:cid,reason:'missing_identity'});
    }
    // Intake writes chart demographics directly before this point. Reconsider
    // automatic eligibility even when no policy or member ID was supplied.
    if(agencyId) {
      try {
        const {syncInsuranceDemographicsForEligibility}=await import('../services/insuranceDemographicsAutomation.service.js');
        await syncInsuranceDemographicsForEligibility(cid);
      } catch(error) {
        console.warn('[publicIntake] eligibility queue needs recovery',{clientId:cid,code:error.code||'queue_failed'});
        const {queueInsuranceVerificationSafely}=await import('../services/insuranceVerificationTask.service.js');
        await queueInsuranceVerificationSafely({agencyId,clientId:cid,reason:'eligibility_error'});
      }
    }

    const paymentInfo = normalizedForInsurance?.responses?.submission?.paymentInfo || normalizedForInsurance?.submission?.paymentInfo;
    if (paymentInfo?.responsibleParty && agencyId) {
      const { recordIntakeResponsibleParty } = await import('../services/intakeResponsibleParty.service.js');
      result.responsibleParty = await recordIntakeResponsibleParty({clientId:cid,agencyId,paymentInfo,guardianUserId,submissionId});
    }

    // Unified package selection from office enrollment — create pending entitlement
    // (or activate free packages). Card-on-file was collected via SetupIntent separately.
    try {
      const selectedPackageInfo = intakeData?.responses?.submission?.selectedPackageInfo;
      const packageId = Number(selectedPackageInfo?.selectedPackageId || selectedPackageInfo?.selectedPackage?.id || 0);
      const pkgAgencyId = Number(
        agencyId
        || intakeData?.agencyId
        || intakeData?.responses?.submission?.agencyId
        || 0
      );
      const purchaserUserId = Number(
        guardianUserId
        || intakeData?.guardianUserId
        || intakeData?.responses?.submission?.guardianUserId
        || 0
      ) || null;
      if (packageId && pkgAgencyId && cid) {
        const BookingPackage = (await import('../models/BookingPackage.model.js')).default;
        const pkg = await BookingPackage.findById(packageId, pkgAgencyId);
        if (pkg?.isActive) {
          const amountCents = Math.max(0, Number(pkg.priceCents) || 0);
          if (pkg.domainConfig?.pricing?.mode!=='provider-discount' && (amountCents < 1 || String(pkg.paymentMode || '').toUpperCase() === 'FREE')) {
            await BookingPackage.activateEntitlement({
              agencyId: pkgAgencyId,
              clientId: cid,
              packageId: pkg.id,
              paymentStatus: 'PAID',
              createdByUserId: null,
              purchaserUserId
            });
          } else {
            await BookingPackage.createPendingEntitlement({
              agencyId: pkgAgencyId,
              clientId: cid,
              packageId: pkg.id,
              purchaserUserId,
              createdByUserId: null
            });
          }
          result.packageEntitlementQueued = true;
        }
      }
    } catch (pkgErr) {
      console.warn('[publicIntake] package entitlement from intake failed', pkgErr?.message || pkgErr);
    }
  } catch (error) {
    console.error('[publicIntake] insurance persistence failed', {clientId:cid,submissionId});
    throw error;
  }

  if (!documentsComplete) return result;

  // 4) Auto-mark the Document Status checklist as RECEIVED. Intake completion
  // delivers every item on the checklist (emailed packet, ROI, new docs,
  // disclosure & consent, insurance info, etc.), so leaving them flagged as
  // "Needed" forces unnecessary manual outreach.
  try {
    await applyClientIntakeCompletion({
      clientId: cid,
      completedAt: completedAt || new Date(),
      note: intakeCompletionNote,
      neededKeys: insuranceDeferred && !existingInsuranceOnFile ? ['new_insurance', 'insurance_payment_auth']
        : !insuranceDeferred && (insuranceCardsMissing.length || insuranceDetailsNeedFollowUp) ? ['new_insurance'] : [],
      ...(insuranceDeferred && existingInsuranceOnFile ? {
        statusKeys: getDefaultIntakeFulfilledKeys().filter(key => !['new_insurance', 'insurance_payment_auth'].includes(key))
      } : {}),
      actorUserId: intakeData?.staffAcceptance?.staffUserId || null
    });
    result.checklistMarked = true;
  } catch (intakeCompletionErr) {
    console.error('[publicIntake] applyClientIntakeCompletion failed', {
      clientId: cid,
      submissionId,
      flow: flowLabel,
      error: intakeCompletionErr?.message || intakeCompletionErr
    });
  }

  return result;
};

const queueSchoolIntakeReviewTask = async ({
  clientId,
  submissionId,
  clientIndex,
  link,
  intakeData,
  submittedAt
}) => {
  try {
    await maybeCreateSchoolIntakeReviewTask({
      clientId,
      submissionId,
      clientIndex,
      link,
      intakeData,
      submittedAt
    });
  } catch (err) {
    console.warn('[publicIntake] school intake review task failed', {
      clientId,
      submissionId,
      error: err?.message || err
    });
  }
};

export const ensureGuardianAccountLinkedForClient = async ({ clientId, profile = {}, accessEnabled = false }) => {
  const cid = Number(clientId || 0);
  if (!cid) return null;
  const email = String(profile?.email || '').trim().toLowerCase();
  if (!email || !email.includes('@')) return null;
  const payload = { guardian: profile };
  let guardianUser = await User.findByEmail(email);
  if (guardianUser && !['client_guardian', 'guardian', 'client'].includes(String(guardianUser.role || '').toLowerCase())) {
    return null;
  }
  if (!guardianUser) {
    guardianUser = await User.create({
      email,
      passwordHash: null,
      firstName: String(profile?.firstName || 'Guardian').trim() || 'Guardian',
      lastName: String(profile?.lastName || '').trim(),
      phoneNumber: String(profile?.phone || '').trim() || null,
      personalEmail: email,
      role: enrollmentAccountRole(payload),
      status: 'PENDING_SETUP'
    });
  }
  // Tie the guardian to the client's agency the same way the intake-client
  // service does; historically this path only wrote client_guardians, which
  // caused intake-created guardians to be missing their user_agencies row.
  try {
    const [cAgency] = await pool.execute('SELECT agency_id FROM clients WHERE id = ? LIMIT 1', [cid]);
    const aid = Number(cAgency?.[0]?.agency_id || 0) || null;
    if (aid) {
      await pool.execute(
        `INSERT INTO user_agencies (user_id, agency_id)
         VALUES (?, ?)
         ON DUPLICATE KEY UPDATE user_id = user_id`,
        [Number(guardianUser.id), aid]
      );
    }
  } catch (err) {
    console.warn('[publicIntake] guardian tenant affiliation (smart roi) failed', {
      clientId: cid,
      guardianUserId: guardianUser?.id || null,
      message: err?.message || err
    });
  }
  const existingLink = await ClientGuardian.getLink({clientId:cid,guardianUserId:Number(guardianUser.id)});
  const relationshipType = enrollmentRelationship(payload, existingLink);
  const access = accessEnabled
    ? await completedGuardianAccess({ clientId: cid, guardianUserId: Number(guardianUser.id), link: existingLink, relationshipType,
      permissions: { intakeLinkGuardianProfile: true } })
    : enrollmentGuardianAccess(existingLink, { permissions: { intakeLinkGuardianProfile: true } });
  await ClientGuardian.upsertLink({
    clientId: cid,
    guardianUserId: Number(guardianUser.id),
    relationshipType,
    relationshipTitle: String(profile?.relationship || 'Guardian').trim() || 'Guardian',
    ...access,
    createdByUserId: null
  });
  if (access.accessEnabled) {
    try {
      await pool.execute(`UPDATE clients SET guardian_portal_enabled = 1 WHERE id = ?`, [cid]);
    } catch (e) {
      console.error('[publicIntake] guardian_portal_enabled update failed', { clientId: cid, message: e?.message });
    }
  }
  return guardianUser;
};
const BASE_CONSENT_TTL_MS = 24 * 60 * 60 * 1000; // legacy / non-enrollment private return token
const PER_PAGE_TTL_MS = 0;

/** School or office full enrollment packets (not job/medical/registration/ROI/etc.). */
const isEnrollmentReminderLink = (link) => {
  if (!link || isClientUpdatePacket(link)) return false;
  const formType = String(link.form_type || 'intake').trim().toLowerCase();
  if (isNonClientIntakeFormType(formType)) return false;
  const scope = String(link.scope_type || '').toLowerCase();
  if (scope === 'school' || scope === 'program') {
    return formType === 'intake' || Number(link.inherits_school_master || 0) === 1;
  }
  return linkLooksLikeOfficeIntake(link);
};

const isSubmissionExpired = (submission, { templatesCount = 0 } = {}) => {
  if (!submission) return false;
  if (String(submission.status || '').toLowerCase() === 'submitted') return false;
  if (submission.draft_expires_at) {
    const exp = new Date(submission.draft_expires_at).getTime();
    if (!Number.isNaN(exp)) return Date.now() > exp;
  }
  const base = submission.consent_given_at || submission.created_at;
  if (!base) return false;
  const startedAt = new Date(base).getTime();
  if (Number.isNaN(startedAt)) return false;
  const extra = Math.max(0, Number(templatesCount) || 0) * PER_PAGE_TTL_MS;
  const ttl = BASE_CONSENT_TTL_MS + extra;
  return Date.now() - startedAt > ttl;
};

const deleteSubmissionData = async () => ({ skipped: true, recordsRetained: true });

const buildDeleteDataHtml = ({ publicKey, token = '', success = false, error = null } = {}) => {
  const safeKey = escapeHtml(publicKey);
  const safeToken = escapeHtml(token);
  const title = success
    ? 'Enrollment reminders stopped'
    : (error ? 'Unable to stop reminders' : 'Stop enrollment reminders');
  const body = success
    ? '<p>Reminder emails for this enrollment have stopped. Your saved answers and uploads are retained. Contact the agency for a records or removal request; some records must be kept under applicable requirements.</p>'
    : (error
      ? `<p>${escapeHtml(error)}</p><p>If you continue to need help, contact the organization that sent you this form.</p>`
      : `<p>This stops reminder emails for this enrollment only. It does not delete saved answers, uploads, signed forms, or clinical records. Contact the agency for a records or removal request; some records must be kept under applicable requirements.</p>
    <form method="POST" action="/api/public-intake/${safeKey}/delete-data" style="margin-top:24px;">
      <input type="hidden" name="token" value="${safeToken}" />
      <button type="submit" style="background:#7f1d1d;color:#fff;border:0;padding:12px 18px;border-radius:999px;font-weight:700;cursor:pointer;">
        Stop enrollment reminders
      </button>
    </form>`);
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>${title}</title>
<style>
  body{font-family:Arial,Helvetica,sans-serif;line-height:1.55;color:#10231f;max-width:560px;margin:48px auto;padding:0 20px;background:#f7faf8;}
  h1{font-size:1.4rem;margin:0 0 12px;}
  .card{background:#fff;border:1px solid #d7e3dc;border-radius:16px;padding:24px;}
</style></head>
<body><div class="card"><h1>${title}</h1>${body}</div></body></html>`;
};

const isOptionalPublicField = (def) => {
  const normalize = (val) =>
    String(val || '')
      .trim()
      .toLowerCase()
      .replace(/[\s_-]+/g, '_');
  const key = normalize(def?.prefillKey || def?.prefill_key || def?.id);
  const label = normalize(def?.label);
  const name = normalize(def?.name);
  const hiddenKeys = new Set(['client_first', 'client_last', 'relationship']);
  return hiddenKeys.has(key) || hiddenKeys.has(label) || hiddenKeys.has(name);
};

const isPublicDateField = (def) => {
  const key = String(def?.prefillKey || def?.prefill_key || def?.id || '').trim().toLowerCase();
  return key === 'date';
};

const decodeHtmlEntities = (value) =>
  String(value || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'");

const escapeHtml = (value) =>
  String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const PACKET_EMAIL_DEFAULT_TEMPLATE_TYPE = 'intake_packet_default';
const SCHOOL_PACKET_EMAIL_DEFAULT_TEMPLATE_TYPE = 'school_full_intake_packet_default';

const renderTemplateString = (template, params = {}) => {
  let rendered = String(template || '');
  Object.entries(params || {}).forEach(([key, value]) => {
    const safe = String(value ?? '');
    rendered = rendered.replace(new RegExp(`\\{\\{${key}\\}\\}`, 'g'), safe);
  });
  return rendered;
};

const stripEmptyTemporaryPasswordLines = (body) => {
  const raw = String(body || '').replace(/\r\n/g, '\n');
  return raw
    .split('\n')
    .filter((line) => !/^\s*Temporary password:\s*$/i.test(line))
    .join('\n');
};

const toSimpleHtmlEmail = (text) => {
  const raw = String(text || '').replace(/\r\n/g, '\n');
  const outLines = [];
  let pendingBlank = false;
  for (const ln of raw.split('\n')) {
    const empty = !String(ln).trim();
    if (empty) {
      pendingBlank = true;
      continue;
    }
    if (pendingBlank) {
      outLines.push('');
      pendingBlank = false;
    }
    outLines.push(ln);
  }
  if (pendingBlank) outLines.push('');

  const lineToHtml = (line) => {
    const t = String(line);
    const md = t.match(/^\s*\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)\s*$/);
    if (md) {
      return `<p style="margin:8px 0"><a href="${escapeHtml(md[2])}" style="color:#1a56db;font-weight:700;text-decoration:underline;">${escapeHtml(md[1])}</a></p>`;
    }
    const trimmed = t.trim();
    if (/^https?:\/\//i.test(trimmed) && !/\s/.test(trimmed)) {
      const urlLower = trimmed.toLowerCase();
      const label =
        urlLower.includes('passwordless')
        || urlLower.includes('reset-password')
        || urlLower.includes('resetpassword')
        || urlLower.includes('set-password')
        || urlLower.includes('setpassword')
          ? 'Sign in to set your password'
          : (urlLower.includes('registration-receipt') || urlLower.includes('receipt'))
            ? 'View live receipt'
            : 'Download signed packet';
      return `<p style="margin:8px 0"><a href="${escapeHtml(trimmed)}" style="display:inline-block;padding:10px 14px;background:#2c3e50;color:#fff;text-decoration:none;border-radius:6px;">${escapeHtml(label)}</a></p>`;
    }
    if (!trimmed) {
      return '<p style="margin:8px 0"></p>';
    }
    const inner = escapeHtml(t).replace(/^\s+|\s+$/g, '') || '&nbsp;';
    return `<p style="margin:8px 0">${inner}</p>`;
  };

  return `
  <div style="font-family: Arial, sans-serif; line-height: 1.5; color: #111;">
    ${outLines.map(lineToHtml).join('')}
  </div>
`.trim();
};

const resolvePacketEmailTemplateType = (link, customMessages = {}) => {
  const explicitType = String(customMessages?.completionEmailTemplateType || '').trim();
  if (explicitType) return explicitType;
  const scope = String(link?.scope_type || '').trim().toLowerCase();
  return scope === 'school' ? SCHOOL_PACKET_EMAIL_DEFAULT_TEMPLATE_TYPE : PACKET_EMAIL_DEFAULT_TEMPLATE_TYPE;
};

export const resolvePacketCompletionEmailContent = async ({
  link,
  agencyId = null,
  signerName,
  signerEmail,
  clientCount,
  primaryClientName,
  schoolName,
  agencyName = null,
  downloadUrl,
  expiresInDays = 7,
  registrationLoginEmail = null,
  registrationTempPassword = null,
  registrationNeedsSetup = false,
  portalLoginUrl = null,
  registrationPasswordlessUrl = null,
  registrationEventSummary = null,
  registrationReceiptUrl = null,
  fromAddress = null,
  eventPlaceholders = null,
  returningMatchClientInitials = null,
  // Multi-child support: when present, render a per-child summary section so a
  // single confirmation email summarizes EVERY child + their signed documents,
  // alongside the combined download link.
  // Shape: [{ clientId, clientName, downloadUrl, signedDocuments: [{ name, downloadUrl }] }]
  clientBundles = []
}) => {
  const safeClientBundles = Array.isArray(clientBundles)
    ? clientBundles.filter((b) => b && (b.clientName || b.clientId || b.downloadUrl))
      .map(b => ({ ...b, clientName: clientEmailLabel({ full_name: b.clientName, initials: b.clientInitials }) }))
    : [];
  const isMultiChildSummary = safeClientBundles.length > 1;
  primaryClientName = primaryClientName ? clientEmailLabel({ full_name: primaryClientName }) : '';
  const customMessages = link?.custom_messages && typeof link.custom_messages === 'object'
    ? link.custom_messages
    : {};
  const selectedTemplateId = Number(customMessages?.completionEmailTemplateId || 0) || null;
  const selectedTemplateType = resolvePacketEmailTemplateType(link, customMessages);
  let selectedTemplate = null;

  if (selectedTemplateId) {
    selectedTemplate = await EmailTemplate.findById(selectedTemplateId);
    if (selectedTemplate && agencyId && selectedTemplate.agency_id && Number(selectedTemplate.agency_id) !== Number(agencyId)) {
      selectedTemplate = null;
    }
  }
  if (!selectedTemplate && selectedTemplateType && agencyId) {
    selectedTemplate = await EmailTemplate.findByTypeAndAgency(selectedTemplateType, agencyId);
  }

  const deferInvitation = false; // Completed enrollment includes its portal setup link.
  const regLogin = deferInvitation ? '' : String(registrationLoginEmail || signerEmail || '').trim();
  const regPw = deferInvitation ? '' : String(registrationTempPassword || '').trim();
  const needsSetup = !deferInvitation && !!registrationNeedsSetup;
  const regPlainLogin = deferInvitation ? '' : String(portalLoginUrl || '').trim();
  const regPasswordless = deferInvitation ? '' : String(registrationPasswordlessUrl || '').trim();
  const regPortalPrimary = regPasswordless || regPlainLogin;
  const regEvent = String(registrationEventSummary || '').trim();

  const orgDisplayName = String(schoolName || '').trim();
  const agencyDisplayName = String(agencyName || '').trim();
  const ev = eventPlaceholders && typeof eventPlaceholders === 'object' ? eventPlaceholders : {};
  const params = {
    SIGNER_NAME: String(signerName || '').trim() || 'Signer',
    SIGNER_EMAIL: String(signerEmail || '').trim() || '',
    CLIENT_NAME: String(primaryClientName || '').trim() || '',
    CLIENT_COUNT: Number(clientCount || 0) || 1,
    CLIENT_SUMMARY: Number(clientCount || 0) > 1
      ? `Clients: ${Number(clientCount || 0)}`
      : (String(primaryClientName || '').trim() ? `Client: ${String(primaryClientName || '').trim()}` : ''),
    SCHOOL_NAME: orgDisplayName || 'School',
    AGENCY_NAME: agencyDisplayName || orgDisplayName || 'Our team',
    DOWNLOAD_URL: String(downloadUrl || '').trim(),
    LINK_EXPIRES_DAYS: Number(expiresInDays || 7),
    LINK_EXPIRY_DAYS: Number(expiresInDays || 7),
    REGISTRATION_LOGIN_EMAIL: regLogin,
    REGISTRATION_TEMP_PASSWORD: regPw,
    REGISTRATION_NEEDS_SETUP: needsSetup ? 'true' : 'false',
    PORTAL_LOGIN_URL: regPortalPrimary,
    REGISTRATION_PASSWORDLESS_URL: regPasswordless,
    REGISTRATION_LOGIN_PAGE_URL: regPlainLogin,
    REGISTRATION_EVENT_SUMMARY: regEvent,
    EVENT_TITLE: String(ev.EVENT_TITLE || ''),
    EVENT_DATES: String(ev.EVENT_DATES || ''),
    EVENT_ADDRESS: String(ev.EVENT_ADDRESS || ''),
    EVENT_REPORT_TIME: String(ev.EVENT_REPORT_TIME || ''),
    EVENT_DURATION: String(ev.EVENT_DURATION || ''),
    REGISTRATION_RECEIPT_URL: String(registrationReceiptUrl || '').trim(),
    RECEIPT_URL: String(registrationReceiptUrl || '').trim(),
    FROM_ADDRESS: String(fromAddress || '').trim(),
    CLIENT_INITIALS: String(returningMatchClientInitials || '').trim(),
    RETURNING_MATCH_NOTICE: String(returningMatchClientInitials || '').trim()
      ? `We matched you to an existing profile for ${String(returningMatchClientInitials).trim()}.`
      : ''
  };

  const credsBlock = needsSetup || regPw || regPasswordless
    ? [
        '',
        '— Guardian portal access —',
        regPasswordless && needsSetup
          ? `Set up your guardian account using this secure link:\n[Sign in to set your password](${regPasswordless})`
          : regPasswordless
            ? `One-time sign-in link:\n[Sign in to set your password](${regPasswordless})`
          : '',
        regLogin ? `Username (email): ${regLogin}` : '',
        regPw ? `Temporary password (valid 72 hours; you will set a new password after signing in): ${regPw}` : '',
        regPlainLogin && regPasswordless && regPlainLogin !== regPasswordless && regPw
          ? `Main login page (if you prefer to type your email and temporary password): ${regPlainLogin}`
          : regPlainLogin && regPasswordless && regPlainLogin !== regPasswordless
            ? `Main login page: ${regPlainLogin}`
          : (!regPasswordless && regPlainLogin ? `Sign in: ${regPlainLogin}` : ''),
        regPw ? 'If this password expires before you sign in, choose "Password recovery" on the login page to receive a reset link.' : '',
        regEvent ? `Event / registration: ${regEvent}` : ''
      ].filter(Boolean).join('\n')
    : '';

  // Per-child plain-text section (only when 2+ children share the submission).
  // Each child gets a header + their per-child download link + a list of any
  // signed-document links surfaced via clientBundles[i].signedDocuments.
  const perChildTextBlock = isMultiChildSummary
    ? [
        '',
        '— Registered clients —',
        ...safeClientBundles.map((bundle, idx) => {
          const lines = [];
          const label = String(bundle.clientName || `Client ${idx + 1}`).trim();
          lines.push(`${idx + 1}. ${label}`);
          if (bundle.downloadUrl) {
                  lines.push(`   Enrollment packet: ${bundle.downloadUrl}`);
          }
          const docs = Array.isArray(bundle.signedDocuments) ? bundle.signedDocuments : [];
          docs.forEach((d) => {
            const dn = String(d?.name || 'Signed document').trim();
            const du = String(d?.downloadUrl || '').trim();
            if (du) lines.push(`   • ${dn}: ${du}`);
            else lines.push(`   • ${dn}`);
          });
          return lines.join('\n');
        })
      ].join('\n')
    : '';

  const fallbackSubject = `Thank you for completing your enrollment packet${params.SCHOOL_NAME ? ` for ${params.SCHOOL_NAME}` : ''}`;
  // Plain-text version of the standalone event details block. Mirrors the
  // HTML eventDetailsHtmlBlock so non-HTML email clients (or quoted-only
  // forwards) still surface what the family registered for. We compose
  // this BEFORE fallbackText so it can be inserted as a discrete block.
  const eventDetailsTextBlock = (() => {
    const lines = [];
    const title = String(params.EVENT_TITLE || '').trim() || String(regEvent || '').trim();
    const dates = String(params.EVENT_DATES || '').trim();
    const reportTime = String(params.EVENT_REPORT_TIME || '').trim();
    const duration = String(params.EVENT_DURATION || '').trim();
    const addr = String(params.EVENT_ADDRESS || '').trim();
    if (!title && !dates && !addr) return '';
    lines.push('');
    lines.push("— You're registered for —");
    if (title) lines.push(title);
    if (dates) {
      const extras = [reportTime ? `Arrive by ${reportTime}` : '', duration].filter(Boolean).join(' · ');
      lines.push(extras ? `${dates} · ${extras}` : dates);
    } else if (reportTime) {
      lines.push(`Arrive by ${reportTime}${duration ? ` · ${duration}` : ''}`);
    }
    if (addr) lines.push(addr);
    return lines.join('\n');
  })();

  const fallbackText = [
    `Hello ${params.SIGNER_NAME || 'there'},`,
    '',
    params.RETURNING_MATCH_NOTICE ? `${params.RETURNING_MATCH_NOTICE}\n` : '',
    `${params.CLIENT_SUMMARY ? `${params.CLIENT_SUMMARY}\n` : ''}Thank you for completing the enrollment packet${params.SCHOOL_NAME ? ` for ${params.SCHOOL_NAME}` : ''}.`,
    'Our staff will be in touch with next steps.',
    'Once your client is assigned to a provider, they will reach out to schedule the first appointment and begin services.',
    eventDetailsTextBlock,
    credsBlock,
    perChildTextBlock,
    '',
    params.DOWNLOAD_URL
      ? (isMultiChildSummary
        ? `Combined enrollment packet (all clients):\n${params.DOWNLOAD_URL}\n\nThis link expires in ${params.LINK_EXPIRES_DAYS} days.`
        : `You can view/download your signed copy here:\n${params.DOWNLOAD_URL}\n\nThis link expires in ${params.LINK_EXPIRES_DAYS} days.`)
      : 'Your signed copy is available in our system. If you would like a copy resent, reply to this email and our team can help.',
    '',
    'Thank you,',
    'ITSCO Support'
  ].filter((l) => l !== '' || true).join('\n');

  const customSubject = String(customMessages?.completionEmailSubject || '').trim();
  const customBody = String(customMessages?.completionEmailBody || '').trim();

  const subjectTemplate = customSubject || selectedTemplate?.subject || fallbackSubject;
  const bodyTemplate = customBody || selectedTemplate?.body || fallbackText;

  const subject = renderTemplateString(subjectTemplate, params).trim() || fallbackSubject;
  let text = renderTemplateString(bodyTemplate, params).trim() || fallbackText;

  // If a custom template was used but it doesn't include portal/login info,
  // append it automatically when there are credentials to share.
  const usedCustomTemplate = !!(customBody || selectedTemplate?.body);
  const hasLoginInfo = !!(regPasswordless || regPw || (regPlainLogin && needsSetup));
  const textMissesLoginInfo = usedCustomTemplate && hasLoginInfo && !text.includes(regPortalPrimary || regPlainLogin);
  if (textMissesLoginInfo) {
    const appendedBlock = [
      '',
      '— Guardian portal access —',
      regPasswordless && needsSetup ? `Set up your account: ${regPasswordless}` : regPasswordless ? `One-time sign-in link: ${regPasswordless}` : '',
      regLogin ? `Username: ${regLogin}` : '',
      regPw ? `Temporary password (valid 72h): ${regPw}` : '',
      (!regPasswordless && regPlainLogin) ? `Login page: ${regPlainLogin}` : ''
    ].filter(Boolean).join('\n');
    text = `${text}\n${appendedBlock}`;
  }

  // Same idea as the portal-credentials append: if a custom email template
  // is in use AND we have an event the family registered for AND the
  // template body doesn't already mention the event title or any
  // EVENT_* placeholder, automatically append a "you're registered for"
  // block to the plain-text version. Without this, agencies that
  // configured a generic completion email template silently drop the
  // event details (the user only saw "we received your registration"
  // with no mention of WHICH event).
  const eventTitleStr = String(params.EVENT_TITLE || '').trim();
  const eventDatesStr = String(params.EVENT_DATES || '').trim();
  const hasEventInfo = !!(eventTitleStr || eventDatesStr || regEvent);
  const textMissesEventInfo = usedCustomTemplate
    && hasEventInfo
    && eventDetailsTextBlock
    && (
      (eventTitleStr && !text.includes(eventTitleStr))
      || (!eventTitleStr && regEvent && !text.includes(regEvent))
    );
  if (textMissesEventInfo) {
    text = `${text}\n${eventDetailsTextBlock}`;
  }

  if (!regPw) {
    text = stripEmptyTemporaryPasswordLines(text);
  }

  // HTML per-child summary cards: one per registered client with their
  // per-child packet button + nested signed document links.
  const perChildHtmlBlock = isMultiChildSummary
    ? `<div style="margin:16px 0;">
         <p style="margin:0 0 8px 0;font-weight:600;">Registered clients</p>
         ${safeClientBundles.map((bundle, idx) => {
           const label = String(bundle.clientName || `Client ${idx + 1}`).trim();
           const docs = Array.isArray(bundle.signedDocuments) ? bundle.signedDocuments : [];
           const docList = docs.length
             ? `<ul style="margin:8px 0 0 0;padding-left:18px;color:#333;">${docs.map((d) => {
                 const dn = escapeHtml(String(d?.name || 'Signed document'));
                 const du = String(d?.downloadUrl || '').trim();
                 return du
                   ? `<li><a href="${escapeHtml(du)}">${dn}</a></li>`
                   : `<li>${dn}</li>`;
               }).join('')}</ul>`
             : '';
           const bundleBtn = bundle.downloadUrl
             ? `<p style="margin:8px 0;"><a href="${escapeHtml(bundle.downloadUrl)}" style="display:inline-block;padding:8px 12px;background:#2c3e50;color:#fff;text-decoration:none;border-radius:6px;font-size:13px;">View ${escapeHtml(label)}'s enrollment packet</a></p>`
             : '';
           return `<div style="margin:8px 0;padding:12px;border:1px solid #e5e7eb;border-radius:8px;background:#fafafa;">
                     <p style="margin:0;font-weight:600;">${escapeHtml(label)}</p>
                     ${bundleBtn}
                     ${docList}
                   </div>`;
         }).join('')}
       </div>`
    : '';

  // Standalone "what you registered for" block — visible whenever the
  // submission has a bound event, INDEPENDENT of whether the family also
  // got portal credentials. Previously the only mention of the event lived
  // inside the Guardian Portal credentials box, which meant intake links
  // that auto-bind an event but don't issue portal access (most school +
  // event-only flows) silently dropped the event details from the email.
  const eventTitleEsc = escapeHtml(String(params.EVENT_TITLE || '').trim());
  const eventDatesEsc = escapeHtml(String(params.EVENT_DATES || '').trim());
  const eventAddressEsc = escapeHtml(String(params.EVENT_ADDRESS || '').trim());
  const eventReportTimeEsc = escapeHtml(String(params.EVENT_REPORT_TIME || '').trim());
  const eventDurationEsc = escapeHtml(String(params.EVENT_DURATION || '').trim());
  const regEventEsc = escapeHtml(String(regEvent || '').trim());
  const hasAnyEventDetail = eventTitleEsc || eventDatesEsc || eventAddressEsc || regEventEsc;
  const eventDetailsHtmlBlock = hasAnyEventDetail
    ? `<div style="margin:16px 0;padding:12px;border:1px solid #cfe4ff;border-radius:8px;background:#f0f7ff;">
         <p style="margin:0 0 6px 0;"><strong>You're registered for:</strong></p>
         ${eventTitleEsc ? `<p style="margin:4px 0;font-size:15px;font-weight:600;">${eventTitleEsc}</p>` : (regEventEsc ? `<p style="margin:4px 0;">${regEventEsc}</p>` : '')}
         ${eventDatesEsc ? `<p style="margin:4px 0;">📅 ${eventDatesEsc}${eventReportTimeEsc ? ` &nbsp;·&nbsp; ⏰ Arrive by ${eventReportTimeEsc}` : ''}${eventDurationEsc ? ` &nbsp;·&nbsp; ⏳ ${eventDurationEsc}` : ''}</p>` : ''}
         ${eventAddressEsc ? `<p style="margin:4px 0;">📍 ${eventAddressEsc}</p>` : ''}
       </div>`
    : '';

  const html = selectedTemplate?.body || customBody
    ? toSimpleHtmlEmail(text)
    : `
      <div style="font-family: Arial, sans-serif; line-height: 1.5;">
        ${params.CLIENT_COUNT > 1 ? `<p><strong>Clients:</strong> ${params.CLIENT_COUNT}</p>` : (params.CLIENT_NAME ? `<p><strong>Client:</strong> ${escapeHtml(params.CLIENT_NAME)}</p>` : '')}
        <p>Thank you for completing the enrollment packet${params.SCHOOL_NAME ? ` for <strong>${escapeHtml(params.SCHOOL_NAME)}</strong>` : ''}.</p>
        <p>Our staff will be in touch with next steps.</p>
        <p>Once your client is assigned to a provider, they will reach out to schedule the first appointment and begin services.</p>
        ${eventDetailsHtmlBlock}
        ${(needsSetup || regPw || regPasswordless)
          ? `<div style="margin:16px 0;padding:12px;border:1px solid #ddd;border-radius:8px;background:#f9fafb;">
               <p><strong>Guardian portal</strong></p>
               ${regLogin ? `<p>Username: ${escapeHtml(regLogin)}</p>` : ''}
               ${regPw ? `<p>Temporary password (72h): <code>${escapeHtml(regPw)}</code></p>` : ''}
               ${regPasswordless && needsSetup ? `<p><a href="${escapeHtml(regPasswordless)}">Set up your guardian account</a></p>` : ''}
               ${regPasswordless && !needsSetup ? `<p><a href="${escapeHtml(regPasswordless)}">One-time sign-in link</a></p>` : ''}
               ${regPlainLogin && regPasswordless && regPw ? `<p style="font-size:13px;color:#555;">Or open the <a href="${escapeHtml(regPlainLogin)}">login page</a> and sign in with your email and temporary password.</p>` : ''}
               ${regPlainLogin && regPasswordless && !regPw ? `<p style="font-size:13px;color:#555;">You can also open the <a href="${escapeHtml(regPlainLogin)}">login page</a> after your setup is complete.</p>` : ''}
               ${!regPasswordless && regPlainLogin ? `<p><a href="${escapeHtml(regPlainLogin)}">Sign in</a></p>` : ''}
             </div>`
          : ''}
        ${perChildHtmlBlock}
        ${params.DOWNLOAD_URL
          ? `<p><a href="${escapeHtml(params.DOWNLOAD_URL)}" style="display:inline-block;padding:10px 14px;background:#2c3e50;color:#fff;text-decoration:none;border-radius:6px;">${isMultiChildSummary ? 'Combined Packet (all clients)' : 'View Signed Packet'}</a></p>
             <p style="color:#777;">This link expires in ${params.LINK_EXPIRES_DAYS} days.</p>`
          : '<p style="color:#555;">Your signed copy is available in our system. Reply to this email if you need another copy.</p>'}
      </div>
    `.trim();

  return {
    subject,
    text,
    html,
    templateId: selectedTemplate?.id || null,
    templateType: selectedTemplate?.type || selectedTemplateType || null
  };
};

const resolveIntakeSenderIdentity = async ({
  organizationId,
  scopeType,
  agencyId: explicitAgencyId = null,
  templateType = null
}) => {
  const scope = String(scopeType || '').trim().toLowerCase();
  const preferredKeys = scope === 'school'
    ? ['school_intake', 'intake', 'notifications', 'system']
    : ['intake', 'notifications', 'system'];

  if (scope === 'school') {
    return await resolvePreferredSenderIdentityForSchoolThenAgency({
      schoolOrganizationId: organizationId,
      agencyId: explicitAgencyId || null,
      templateType: templateType || 'intake',
      preferredKeys
    });
  }

  const agencyId = Number(explicitAgencyId || organizationId);
  if (!agencyId) return null;
  return await resolvePreferredSenderIdentityForAgency({
    agencyId,
    preferredKeys,
    templateType: templateType || 'intake'
  });
};

const resolveAbsoluteAssetUrl = (value) => {
  const raw = String(value || '').trim();
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) return raw;
  const backendBase = String(
    process.env.BACKEND_PUBLIC_URL ||
    process.env.FRONTEND_URL ||
    process.env.CORS_ORIGIN ||
    ''
  ).replace(/\/$/, '');
  if (!backendBase) return '';
  if (raw.startsWith('/')) return `${backendBase}${raw}`;
  return `${backendBase}/${raw}`;
};

const applyIdentitySignatureBlock = ({ identity, text = '', html = '' }) => {
  if (!identity) return { text, html };
  const imageUrl = resolveAbsoluteAssetUrl(identity.signature_image_url || identity.signature_image_path);
  if (!imageUrl) return { text, html };
  const altText = String(identity.signature_alt_text || identity.display_name || 'Signature').trim() || 'Signature';
  return {
    text: `${String(text || '').trim()}\n\n[Signature image: ${imageUrl}]`.trim(),
    html: `${String(html || '').trim()}
      <div style="margin-top: 14px;">
        <img
          src="${escapeHtml(imageUrl)}"
          alt="${escapeHtml(altText)}"
          style="max-width: 360px; width: auto; height: auto; display: block; border: 0;"
        />
      </div>`.trim()
  };
};

const resolveFallbackSignatureIdentity = async ({ organizationId, scopeType, agencyId: explicitAgencyId = null }) => {
  const scope = String(scopeType || '').trim().toLowerCase();
  const preferredKeys = scope === 'school'
    ? ['school_intake', 'intake', 'notifications', 'system']
    : ['intake', 'notifications', 'system'];

  const withSignatureFilter = (list = []) => (list || []).filter(
    (i) => String(i?.signature_image_url || i?.signature_image_path || '').trim()
  );

  if (scope === 'school') {
    const schoolId = Number(organizationId || 0) || null;
    if (schoolId) {
      const schoolList = await EmailSenderIdentity.list({ agencyId: schoolId, includePlatformDefaults: true, onlyActive: true });
      const schoolWithSignature = withSignatureFilter(schoolList);
      const schoolMatch = pickPreferredSenderIdentity(schoolWithSignature, preferredKeys);
      if (schoolMatch?.id) return schoolMatch;
    }
    const agencyId = Number(explicitAgencyId || 0) || null;
    if (agencyId) {
      const agencyList = await EmailSenderIdentity.list({ agencyId, includePlatformDefaults: true, onlyActive: true });
      return pickPreferredSenderIdentity(withSignatureFilter(agencyList), preferredKeys);
    }
    return null;
  }

  const agencyId = Number(explicitAgencyId || organizationId);
  if (!agencyId) return null;
  const list = await EmailSenderIdentity.list({ agencyId, includePlatformDefaults: true, onlyActive: true });
  return pickPreferredSenderIdentity(withSignatureFilter(list), preferredKeys);
};

/**
 * Single canonical "send the intake completion email and ALWAYS leave a row
 * on the Communications tab" helper. Replaces two near-identical inline
 * blocks (school-roi flow + registration flow) so we stop fixing one branch
 * while the other quietly regresses.
 *
 * Behavior:
 *   - If the link/agency has a configured EmailSenderIdentity, send via it.
 *   - Otherwise fall back to the platform-default `EmailService.sendEmail`
 *     with the shared signature block applied.
 *   - On any failure (prep or send), write a `user_communications` row via
 *     `logSkippedOrFailedEmail` so the failure surfaces on the
 *     Communications tab — the user explicitly required this.
 *   - Honor `sendResult.skipped` from the unified sender (the platform send
 *     gate can suppress sends; we record the reason so it's visible).
 *
 * Returns: { sent, skipped, error, errorMessage }. NEVER throws — callers
 * use the returned `error`/`errorMessage` to populate `emailDelivery` for
 * the API response.
 */
/**
 * Compute a friendly default "From" name for the registration confirmation email
 * when no `EmailSenderIdentity` is configured. Historically this fell back to the
 * generic "People Operations" string, which families found confusing for program
 * registration ("why is People Ops emailing me about summer camp?").
 *
 * Resolution order:
 *   1. The bound company event title          → "<event title> Registration Team"
 *   2. The intake link title                  → "<link title> Registration Team"
 *   3. The owning agency / school name        → "<name> Registration Team"
 *   4. Hard fallback                          → "Registration Team"
 *
 * Names are clamped to a sensible length so the SMTP `From` header doesn't
 * explode on long program titles.
 */
const FROM_NAME_MAX = 64;
const sanitizeFromNameFragment = (raw) => {
  const s = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  return s.length > FROM_NAME_MAX ? `${s.slice(0, FROM_NAME_MAX - 1).trim()}…` : s;
};
const resolveRegistrationFromName = async ({ link, agencyId, organizationId, scopeType }) => {
  // Caller already resolved an explicit env override → respect it.
  const explicit = sanitizeFromNameFragment(process.env.GOOGLE_WORKSPACE_FROM_NAME);
  if (explicit) return explicit;

  const eventId = Number(link?.company_event_id || 0) || null;
  if (eventId) {
    try {
      const [rows] = await pool.execute(
        `SELECT title FROM company_events WHERE id = ? LIMIT 1`,
        [eventId]
      );
      const t = sanitizeFromNameFragment(rows?.[0]?.title);
      if (t) return `${t} Registration Team`;
    } catch (_e) { /* fall through */ }
  }

  const linkTitle = sanitizeFromNameFragment(link?.title);
  if (linkTitle) return `${linkTitle} Registration Team`;

  const orgId = Number(organizationId || 0) || null;
  const aId = Number(agencyId || 0) || null;
  const lookupId = String(scopeType || '').toLowerCase() === 'school' ? (orgId || aId) : (aId || orgId);
  if (lookupId) {
    try {
      const [rows] = await pool.execute(
        `SELECT name FROM agencies WHERE id = ? LIMIT 1`,
        [lookupId]
      );
      const n = sanitizeFromNameFragment(rows?.[0]?.name);
      if (n) return `${n} Registration Team`;
    } catch (_e) { /* fall through */ }
  }

  return 'Registration Team';
};

const deliverPacketCompletionEmail = async ({
  to,
  subject,
  text,
  html,
  packetPdfBuffer = null,
  link,
  agencyId,
  clientId,
  organizationId,
  scopeType,
  templateType = 'intake_packet_completion',
  submissionId,
  flowLabel = 'public_intake'
}) => {
  const result = { sent: false, skipped: false, error: null, errorMessage: null };
  // @example.com and other demo fakes are redirected to testing@itsco.health
  // by the shared outbound rewrite — do not block them here.
  // Keep the actual PDF on the receipt even after its download link expires.
  const packetAttachments = packetPdfBuffer
    ? [{
        filename: `intake-packet-${submissionId}.pdf`,
        contentType: 'application/pdf',
        contentBase64: packetPdfBuffer.toString('base64')
      }]
    : null;

  try {
    const sendResult = await sendPacketCompletionNotification({
      agencyId: agencyId || link?.agency_id || null,
      organizationId,
      scopeType,
      enrollmentChannel: link?.master_channel || null,
      to,
      subject,
      text,
      html,
      attachments: packetAttachments,
      clientId,
      templateType,
      intakeSubmissionId: submissionId || null,
      intakeLinkId: link?.id || null
    });
    if (sendResult?.skipped) {
      result.skipped = true;
      result.error = `skipped_${sendResult.reason || 'gate'}`;
      result.errorMessage = `Send skipped by email gate: ${sendResult.reason || 'unknown'}`;
      console.warn('[publicIntake] completion email skipped by gate', {
        submissionId,
        flow: flowLabel,
        reason: sendResult.reason,
        to
      });
    } else if (sendResult?.sent) {
      result.sent = true;
    } else {
      result.error = sendResult?.queued || sendResult?.pendingApproval ? 'pending_approval' : 'send_not_accepted';
      result.errorMessage = sendResult?.queued || sendResult?.pendingApproval
        ? 'Confirmation is awaiting approval; it has not been sent.'
        : 'The email service did not confirm sending this confirmation.';
    }
    result.communicationId = sendResult?.communicationId || null;
    result.content = sendResult?.content || null;
    result.deduplicated = sendResult?.deduplicated === true;
    result.essentialConfirmation = sendResult?.content?.templateType === 'enrollment_submission_confirmation';
  } catch (sendErr) {
    const isUnconfigured = String(sendErr?.message || '').includes('email_not_configured');
    result.error = isUnconfigured ? 'email_not_configured' : 'send_failed';
    result.errorMessage = String(sendErr?.message || result.error).slice(0, 500);
    console.error('[publicIntake] completion email send failed', {
      submissionId,
      flow: flowLabel,
      to,
      message: sendErr?.message || String(sendErr || ''),
      stack: sendErr?.stack || null
    });
    // Reuse the sender's failed record; do not create a second error-only email
    // that a later retry might accidentally send to the parent.
    result.communicationId = sendErr?.communicationId || null;
    if (!result.communicationId) {
      await logSkippedOrFailedEmail({
        to,
        subject: subject || 'Intake completion',
        text,
        html,
        agencyId: agencyId || link?.agency_id || null,
        clientId,
        templateType,
        deliveryStatus: isUnconfigured ? 'skipped' : 'failed',
        errorMessage: result.errorMessage || result.error,
        metadata: { intakeSubmissionId: submissionId, intakeLinkId: link?.id || null, reason: result.error, flow: flowLabel,
          ...(packetAttachments ? { hadAttachments: true, attachmentCount: packetAttachments.length } : {}) }
      });
    }
  }
  return result;
};

// Mirror the per-submission completion-email outcome onto every sibling beyond
// the primary client of a multi-child submission. The actual outbound send is
// still ONCE (one email to the signer, attached to the submission's primary
// `client_id`) — these mirror rows simply make the same email visible on each
// sibling's Communications tab so staff don't see "no completion email" for
// child 2+ when in fact the family did receive the packet email.
//
// Mirrored rows:
//   - reuse the same template_type so existing UI filters pick them up
//   - carry the same delivery_status (sent / skipped / failed) as the primary
//   - include `metadata.mirroredFromClientId` pointing at the primary so we can
//     tell at a glance these are mirrors of one outbound email
//   - subject is suffixed with "(sibling copy)" purely as a forensic hint
//
// All failures are swallowed — a mirror-write failure should NEVER block the
// finalize handler. The primary row already exists and downstream consumers
// keep working.
const mirrorPacketCompletionRowToSiblings = async ({
  to,
  subject,
  text,
  html,
  templateType = 'intake_packet_completion',
  link,
  agencyId,
  primaryClientId,
  siblingClientIds = [],
  submissionId,
  flowLabel = 'public_intake',
  outcome
}) => {
  if (outcome?.deduplicated) return { mirrored: 0 };
  if (outcome?.content) ({ subject, text, html, templateType } = outcome.content);
  const safeSiblings = (Array.isArray(siblingClientIds) ? siblingClientIds : [])
    .map((id) => Number(id || 0))
    .filter((id) => Number.isFinite(id) && id > 0 && id !== Number(primaryClientId || 0));
  if (!safeSiblings.length) return { mirrored: 0 };
  let deliveryStatus = 'sent';
  let errorMessage = null;
  if (outcome?.skipped) {
    deliveryStatus = 'skipped';
    errorMessage = outcome.errorMessage || outcome.error || 'skipped';
  } else if (outcome && outcome.sent === false) {
    deliveryStatus = outcome.error === 'pending_approval' ? 'pending' : 'failed';
    errorMessage = outcome.errorMessage || outcome.error || 'send_failed';
  }
  let mirrored = 0;
  for (const siblingId of safeSiblings) {
    try {
      await logSkippedOrFailedEmail({
        to: to || null,
        subject: subject ? `${subject} (sibling copy)` : 'Intake completion (sibling copy)',
        text: text || null,
        html: html || null,
        agencyId: agencyId || link?.agency_id || link?.organization_id || null,
        clientId: siblingId,
        templateType,
        deliveryStatus,
        errorMessage,
        metadata: {
          submissionId,
          flow: flowLabel,
          mirroredFromClientId: Number(primaryClientId || 0) || null,
          isSiblingMirror: true,
          primaryCommunicationId: outcome?.communicationId || null
        }
      });
      mirrored += 1;
    } catch (mirrorErr) {
      // Non-blocking — primary row is already in place
      console.warn('[publicIntake] sibling completion-email mirror failed', {
        submissionId,
        flow: flowLabel,
        siblingClientId: siblingId,
        primaryClientId,
        message: mirrorErr?.message || mirrorErr
      });
    }
  }
  if (mirrored > 0) {
    console.log('[publicIntake] mirrored completion email row to siblings', {
      submissionId,
      flow: flowLabel,
      primaryClientId: Number(primaryClientId || 0) || null,
      siblingCount: safeSiblings.length,
      mirrored,
      deliveryStatus
    });
  }
  return { mirrored };
};

const resolvePublicIntakeContext = async (publicKey) => {
  const key = String(publicKey || '').trim();
  if (!key) return { link: null, issuedRoiLink: null, boundClient: null };
  const directLink = await IntakeLink.findByPublicKey(key);
  if (directLink) {
    if(key.startsWith('care-')) {
    const [[careInvitation]]=await pool.execute(`SELECT CONCAT_WS(' ',u.first_name,u.last_name) providerName,i.modality,i.start_at startAt,i.time_zone timeZone,i.frequency
      FROM care_invitations i JOIN users u ON u.id=i.provider_user_id WHERE i.intake_link_id=? LIMIT 1`,[directLink.id]);
    if(careInvitation)directLink.care_invitation=careInvitation;
    }

    // Saved update keys are authoritative even if a link marker was edited.
    // Check before enrollment masters, invitations or roster paths can run.
    const updateBinding=await resolveClientUpdatePacketBinding(directLink);
    if(updateBinding)return {link:directLink,issuedRoiLink:null,boundClient:await Client.findById(updateBinding.attachClientId,{includeSensitive:true})};
    let boundClient = null;
    // Client Renewal disclosure/packet links should bind the existing client (no new enrollment).
    try {
      const { findRenewalByDisclosurePublicKey, findRenewalByPacketPublicKey } = await import(
        '../services/clientRenewal.service.js'
      );
      const renewal =
        (isSmartDisclosureForm(directLink) ? await findRenewalByDisclosurePublicKey(key) : null)
        || await findRenewalByPacketPublicKey(key);
      if (renewal?.client_id) {
        boundClient = await Client.findById(renewal.client_id, { includeSensitive: true });
      }
    } catch {
      boundClient = null;
    }
    if (!boundClient && isSmartDisclosureForm(directLink)) {
      try {
        const [sessionRows] = await pool.execute(
          `SELECT client_id FROM family_document_session_items
           WHERE kind = 'disclosure' AND public_key = ?
           ORDER BY id DESC LIMIT 1`,
          [key]
        );
        if (sessionRows?.[0]?.client_id) {
          boundClient = await Client.findById(sessionRows[0].client_id, { includeSensitive: true });
        }
      } catch {
        // Migration 1758 may not be applied yet.
      }
    }
    return {
      link: directLink,
      issuedRoiLink: null,
      boundClient
    };
  }
  const issuedRoiLink = await ClientSchoolRoiSigningLink.findByPublicKey(key);
  if (!issuedRoiLink) {
    return { link: null, issuedRoiLink: null, boundClient: null };
  }
  const link = await IntakeLink.findById(issuedRoiLink.intake_link_id);
  if (!link) {
    return { link: null, issuedRoiLink: null, boundClient: null };
  }
  let boundClient = null;
  if (issuedRoiLink.client_id) {
    try {
      boundClient = await Client.findById(issuedRoiLink.client_id, { includeSensitive: true });
    } catch {
      boundClient = null;
    }
  }
  return { link, issuedRoiLink, boundClient };
};

const BACKOFFICE_NOTIFICATION_AUDIENCE = Object.freeze({
  admin: true,
  schoolStaff: false,
  provider: false,
  supervisor: false,
  clinicalPracticeAssistant: false
});

const stampClinicalReviewHoldOnClient = async (clientId, holdReason) => {
  const cid = Number(clientId || 0) || null;
  if (!cid) return;
  try {
    const [rows] = await pool.execute(
      `SELECT intake_preferences_json, adaptive_intake_meta_json FROM clients WHERE id = ? LIMIT 1`,
      [cid]
    );
    const row = rows?.[0];
    if (!row) return;
    const parse = (raw) => {
      if (!raw) return {};
      if (typeof raw === 'object') return raw || {};
      try { return JSON.parse(raw) || {}; } catch { return {}; }
    };
    const prefs = parse(row.intake_preferences_json);
    const meta = parse(row.adaptive_intake_meta_json);
    const nextPrefs = {
      ...prefs,
      needsClinicalReview: true,
      clinicalReviewHoldReason: holdReason || prefs.clinicalReviewHoldReason || 'safety_screen',
      clinicalSafetyAlert: true
    };
    const nextMeta = {
      ...meta,
      needsClinicalReview: true,
      clinicalReviewHoldReason: holdReason || meta.clinicalReviewHoldReason || 'safety_screen',
      clinicalSafetyAlert: true
    };
    await pool.execute(
      `UPDATE clients SET intake_preferences_json = ?, adaptive_intake_meta_json = ? WHERE id = ?`,
      [JSON.stringify(nextPrefs), JSON.stringify(nextMeta), cid]
    );
  } catch {
    /* column may be missing — non-fatal */
  }
};

const maybeNotifyClinicalSafetyAlert = ({ agencyId, clientId, clientName, intakeData }) => {
  const submission = intakeData?.responses?.submission || intakeData?.submission || {};
  const guardian = intakeData?.responses?.guardian || {};
  const clients = Array.isArray(intakeData?.responses?.clients)
    ? intakeData.responses.clients
    : (Array.isArray(intakeData?.clients) ? intakeData.clients : []);
  const bags = [submission, guardian, ...clients.filter((c) => c && typeof c === 'object')];
  const mergedAll = mergeShowIfValues(...bags);
  const positive = bags.some((bag) => bag.clinicalSafetyAlert || bag.needsClinicalReview)
    || isClinicalSafetyPositive(mergedAll);
  if (!positive) return;
  const holdReason = submission.clinicalReviewHoldReason
    || (isRelationshipIpvPositive(mergedAll) ? 'relationship_safety' : 'safety_screen');
  stampClinicalReviewHoldOnClient(clientId, holdReason).catch(() => {});
  notifyClinicalSafetyAlert({
    agencyId,
    clientId,
    clientName
  }).catch(() => {});
};

const notifySchoolRoiCompletedForBackoffice = async ({
  agencyId,
  clientId,
  clientLabel,
  schoolLabel
}) => {
  const aid = Number(agencyId || 0) || null;
  const cid = Number(clientId || 0) || null;
  if (!aid || !cid) return;
  try {
    await Notification.create({
      type: 'client_school_roi_completed',
      severity: 'info',
      title: 'School ROI completed by client',
      message: `${clientLabel || `Client ${cid}`} completed Smart School ROI${schoolLabel ? ` for ${schoolLabel}` : ''}.`,
      audienceJson: BACKOFFICE_NOTIFICATION_AUDIENCE,
      userId: null,
      agencyId: aid,
      relatedEntityType: 'client',
      relatedEntityId: cid,
      actorUserId: null,
      actorSource: 'Public Intake'
    });
  } catch {
    // best-effort
  }
};

// Historical intake_data has landed in the database in two shapes:
//   1. Nested (older finalize path): { clients, guardian, intakeForSelf, responses: { submission, guardian, clients } }
//   2. Flat   (newer signing path):   { submission, guardian, clients[] } — where each clients[i] has *both*
//      identity fields (firstName, fullName, …) *and* the client's response answers at the same level.
// `buildIntakeAnswersText`, `buildAnswerLinesForScope`, etc. were written against shape (1) and return
// empty output when handed shape (2), which is why finalized packets from the flat-shape path end up
// missing their "Intake Responses" pages even though all the data is sitting in intake_data.
// This normalizer synthesizes a view that always matches shape (1), so every downstream reader works
// regardless of how the submission was originally written.
const normalizeIntakeDataShape = (intakeData) => {
  if (!intakeData || typeof intakeData !== 'object') return intakeData;
  const flatSubmission = (intakeData.submission && typeof intakeData.submission === 'object' && !Array.isArray(intakeData.submission))
    ? intakeData.submission : null;
  const flatGuardianResp = (intakeData.guardianResponses && typeof intakeData.guardianResponses === 'object')
    ? intakeData.guardianResponses : null;
  const existingResponses = (intakeData.responses && typeof intakeData.responses === 'object')
    ? intakeData.responses : null;

  // If a nested responses.submission already exists, trust it; otherwise fall back to flat submission bag.
  const mergedSubmission = (existingResponses?.submission && typeof existingResponses.submission === 'object')
    ? { ...(flatSubmission || {}), ...existingResponses.submission }
    : (flatSubmission || {});

  // Guardian answers: nested responses.guardian wins, else flat guardianResponses, else empty.
  const mergedGuardianResponses = (existingResponses?.guardian && typeof existingResponses.guardian === 'object')
    ? { ...(flatGuardianResp || {}), ...existingResponses.guardian }
    : (flatGuardianResp || {});

  // Per-client answers: prefer nested responses.clients, else derive from flat intakeData.clients
  // where each client object mixes identity (firstName, lastName, fullName) with its answers at
  // the same level. We don't need to split identity vs answers here — the downstream lookups are
  // tolerant of extra keys and the identity keys are intentionally excluded by builtInNameKeys.
  let mergedClientResponses = null;
  if (Array.isArray(existingResponses?.clients) && existingResponses.clients.length) {
    mergedClientResponses = existingResponses.clients;
  } else if (Array.isArray(intakeData.clients)) {
    mergedClientResponses = intakeData.clients.map((c) => (c && typeof c === 'object' ? c : {}));
  }

  return {
    ...intakeData,
    responses: {
      ...(existingResponses || {}),
      submission: mergedSubmission,
      guardian: mergedGuardianResponses,
      clients: mergedClientResponses || (existingResponses?.clients || [])
    }
  };
};

async function tryBuildBrandedAnswersPdf({
  link,
  intakeData,
  clientIndex = null,
  submissionId = null,
  submission = null
}) {
  try {
    const agencyId = Number(link?.agency_id || link?.organization_id || 0);
    if (!agencyId) return null;
    const agency = await Agency.findById(agencyId);
    if (!agency) return null;
    const sid = Number(submissionId || submission?.id || 0) || null;
    let signedDocuments = [];
    if (sid) {
      try {
        signedDocuments = await IntakeSubmissionDocument.listSignedForRecord(sid);
      } catch {
        signedDocuments = await IntakeSubmissionDocument.listBySubmissionId(sid);
      }
    }
    for (const doc of signedDocuments) {
      if (!doc.signed_pdf_path || !isSchoolRoiDocument(doc)) continue;
      try { doc.documentViewUrl = await StorageService.getSignedUrl(doc.signed_pdf_path, 60 * 24 * 7); }
      catch { doc.documentViewUrl = null; }
    }
    const recordSubmission = await enrichApplicationRecord({ ...(submission || {}), id: sid, intake_data: intakeData }, link, agency);
    const normalized = normalizeIntakeDataShape(recordSubmission.intake_data);
    const clients = Array.isArray(normalized?.clients) ? normalized.clients : [];
    const packetKind = String(link?.scope_type || '').toLowerCase() === 'school' ? 'school' : 'office';
    const spec = await brandedIntakeSummarySpec(
      buildCompletedIntakeRecord({
        agency,
        link,
        submission: { ...recordSubmission, id: sid, intake_data: normalized },
        signedDocuments,
        guardian: normalized?.guardian || normalized?.responses?.guardian || {},
        clients,
        clientIndex,
        publicKey: link?.public_key || '',
        brandLogoUrl: String(agency?.logo_url || '').trim()
      }),
      agency,
      {
        packetKind,
        link,
        masterChannel: link?.master_channel,
        title: link?.title,
        formType: link?.form_type
      }
    );
    const pdf = await generateIntakeSummaryPdf(spec);
    if (!pdf) return null;
    if (link.form_type === 'job_application') return appendApplicationJobDescription(Buffer.from(pdf), recordSubmission);
    return Buffer.isBuffer(pdf) ? pdf : Buffer.from(pdf);
  } catch (err) {
    console.warn('[publicIntake] branded answers PDF failed; using plain text fallback', err?.message || err);
    return null;
  }
}

export const buildAnswersPdfBuffer = async ({
  link,
  intakeData,
  clientIndex = null,
  submissionId = null,
  submission = null
}) => {
  if (!intakeData) return null;
  const branded = await tryBuildBrandedAnswersPdf({
    link,
    intakeData,
    clientIndex,
    submissionId,
    submission
  });
  if (branded) return branded;
  const normalizedIntakeData = normalizeIntakeDataShape(intakeData);
  const pdfStrings = getIntakePdfStrings(link?.language_code, { formType: link?.form_type });
  const clients = Array.isArray(normalizedIntakeData?.clients) ? normalizedIntakeData.clients : [];
  const totalClients = clients.length || 1;
  // When clientIndex is a non-negative integer, render only that one child's section — this is the
  // per-child packet path. Otherwise render every child back-to-back (legacy single-file packet).
  const startIdx = (Number.isInteger(clientIndex) && clientIndex >= 0) ? clientIndex : 0;
  const endIdx   = (Number.isInteger(clientIndex) && clientIndex >= 0) ? (clientIndex + 1) : totalClients;
  const sections = [];
  for (let i = startIdx; i < endIdx; i += 1) {
    const rawText = buildIntakeAnswersText({ link, intakeData: normalizedIntakeData, clientIndex: i });
    if (!rawText) continue;
    const client = clients[i];
    const clientName =
      String(client?.fullName || '').trim()
      || `${String(client?.firstName || '').trim()} ${String(client?.lastName || '').trim()}`.trim();
    const heading = clientName
      ? `${pdfStrings.intakeResponses} - ${clientName}`
      : `${pdfStrings.intakeResponses}${String(link?.form_type || '').toLowerCase() === 'job_application' ? '' : ` - Client ${i + 1}`}`;
    const lines = decodeHtmlEntities(rawText).split('\n');
    sections.push({ heading, lines });
  }
  if (!sections.length) return null;

  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const pageSize = [612, 792];
  const margin = 48;
  const maxWidth = pageSize[0] - margin * 2;
  const lineGap = 4;

  const wrapText = (text, activeFont, size, width) => {
    const words = String(text || '').split(/\s+/).filter(Boolean);
    if (!words.length) return [''];
    const lines = [];
    let current = '';
    words.forEach((word) => {
      const next = current ? `${current} ${word}` : word;
      const nextWidth = activeFont.widthOfTextAtSize(next, size);
      if (nextWidth <= width) {
        current = next;
      } else {
        if (current) lines.push(current);
        current = word;
      }
    });
    if (current) lines.push(current);
    return lines;
  };

  let page = pdfDoc.addPage(pageSize);
  let y = pageSize[1] - margin;
  const newLine = (size) => {
    y -= size + lineGap;
    if (y < margin + 40) {
      page = pdfDoc.addPage(pageSize);
      y = pageSize[1] - margin;
    }
  };

  const approval = intakeData?.approval || null;
  if (approval && (approval.staffLastName || approval.clientFirstName || approval.mode)) {
    const approvalTitle = wrapText(pdfStrings.staffAssisted, fontBold, 18, maxWidth);
    approvalTitle.forEach((line) => {
      page.drawText(line, { x: margin, y, size: 18, font: fontBold, color: rgb(0, 0, 0) });
      newLine(18);
    });
    newLine(8);
    const approvalLines = [
      `${pdfStrings.mode}: ${approval.mode || 'staff_assisted'}`,
      `${pdfStrings.staffLastName}: ${approval.staffLastName || '—'}`,
      `${pdfStrings.clientFirstName}: ${approval.clientFirstName || '—'}`,
      `${pdfStrings.approvedAt}: ${approval.approvedAt || '—'}`
    ];
    approvalLines.forEach((line) => {
      const wrapped = wrapText(line, font, 12, maxWidth);
      wrapped.forEach((w) => {
        page.drawText(w, { x: margin, y, size: 12, font, color: rgb(0, 0, 0) });
        newLine(12);
      });
    });
    page = pdfDoc.addPage(pageSize);
    y = pageSize[1] - margin;
  }

  // Multi-client signature consent audit trail. When the parent added 2+
  // children to one packet, they explicitly agreed (in the wizard) that
  // their signatures and releases apply to every child. Print the agreement
  // here so the staff-visible answers PDF carries the proof.
  const multiClientConsent = intakeData?.multiClientSignatureConsent || null;
  if (multiClientConsent && multiClientConsent.accepted) {
    const consentHeading = wrapText('Multi-child Signature Consent', fontBold, 16, maxWidth);
    consentHeading.forEach((line) => {
      page.drawText(line, { x: margin, y, size: 16, font: fontBold, color: rgb(0, 0, 0) });
      newLine(16);
    });
    newLine(6);
    const consentLines = [
      `Children covered: ${Number(multiClientConsent.clientCount) || (Array.isArray(intakeData?.clients) ? intakeData.clients.length : '—')}`,
      `Agreed at: ${multiClientConsent.acceptedAt || '—'}`,
      'Acknowledgment: The parent/guardian agreed that the signatures and releases captured in this packet apply equally to every child listed. Each child receives their own packet PDF, automatically populated with that child\'s identifying information (name, date of birth, etc.).'
    ];
    consentLines.forEach((line) => {
      const wrapped = wrapText(line, font, 11, maxWidth);
      wrapped.forEach((w) => {
        page.drawText(w, { x: margin, y, size: 11, font, color: rgb(0, 0, 0) });
        newLine(11);
      });
    });
    newLine(10);
  }

  const headerLines = wrapText(pdfStrings.intakeResponses, fontBold, 18, maxWidth);
  headerLines.forEach((line) => {
    page.drawText(line, { x: margin, y, size: 18, font: fontBold, color: rgb(0, 0, 0) });
    newLine(18);
  });
  newLine(10);

  for (const section of sections) {
    const headingLines = wrapText(section.heading, fontBold, 14, maxWidth);
    headingLines.forEach((line) => {
      page.drawText(line, { x: margin, y, size: 14, font: fontBold, color: rgb(0, 0, 0) });
      newLine(14);
    });

    section.lines.forEach((rawLine) => {
      const trimmed = String(rawLine || '').trim();
      if (!trimmed) {
        newLine(10);
        return;
      }
      if (/^-{2,}$/.test(trimmed)) return;
      if (!trimmed.includes(':')) {
        page.drawText(trimmed, { x: margin, y, size: 12, font: fontBold, color: rgb(0, 0, 0) });
        newLine(12);
        return;
      }
      const idx = trimmed.indexOf(':');
      const label = trimmed.slice(0, idx).trim();
      const value = trimmed.slice(idx + 1).trim();
      const labelText = `${label}:`;
      const labelLines = wrapText(labelText, fontBold, 11, maxWidth * 0.4);
      labelLines.forEach((line) => {
        page.drawText(line, { x: margin, y, size: 11, font: fontBold, color: rgb(0, 0, 0) });
        newLine(11);
      });
      const valueLines = wrapText(value, font, 11, maxWidth);
      valueLines.forEach((line) => {
        page.drawText(line, { x: margin, y, size: 11, font, color: rgb(0, 0, 0) });
        newLine(11);
      });
    });

    newLine(12);
  }

  return await pdfDoc.save();
};

const isFieldVisible = (def, values = {}) => {
  const showIf = def?.showIf;
  if (!showIf || !showIf.fieldId) return true;
  const actual = values[showIf.fieldId];
  const expected = showIf.equals;
  if (Array.isArray(expected)) {
    return expected.map(String).includes(String(actual));
  }
  if (expected === '' || expected === null || expected === undefined) {
    return Boolean(actual);
  }
  return String(actual ?? '') === String(expected ?? '');
};

const buildSignerFromSubmission = (submission) => {
  const name = normalizeName(submission.signer_name);
  const parts = name.split(/\s+/).filter(Boolean);
  const firstName = parts[0] || 'Signer';
  const lastName = parts.slice(1).join(' ') || '';
  return {
    firstName,
    lastName,
    email: submission.signer_email || 'unknown@example.com',
    userId: `Public-${submission.id}`
  };
};

const buildWorkflowData = ({ submission }) => ({
  consent_given_at: submission.consent_given_at,
  intent_to_sign_at: submission.intake_data?.staffAcceptance ? null : submission.submitted_at,
  identity_verified_at: null,
  finalized_at: submission.submitted_at,
  consent_ip: submission.ip_address || null,
  intent_ip: submission.intake_data?.staffAcceptance ? null : submission.ip_address || null,
  staffAcceptance: submission.intake_data?.staffAcceptance || null
});

const buildAuditTrail = async ({ link, submission }) => {
  const { agency } = await resolveIntakeOrgContext(link);
  return {
    // Use the same server-owned agency setting as the school ROI. Signer/device
    // timezone preferences must not change the signed event's calendar display.
    timeZone: agency?.timezone || 'America/Denver',
    intakeLinkId: link.id,
    submissionId: submission.id,
    staffAcceptance: submission.intake_data?.staffAcceptance || null,
    signerRole: submission.signer_role || 'guardian',
    signerName: submission.signer_name,
    signerInitials: submission.signer_initials,
    clientName: submission.client_name || null,
    consentGivenAt: submission.consent_given_at,
    submittedAt: submission.submitted_at,
    ipAddress: submission.ip_address,
    userAgent: submission.user_agent
  };
};

const hasValue = (val) => {
  if (val === null || val === undefined) return false;
  if (Array.isArray(val)) return val.length > 0;
  if (typeof val === 'string') return val.trim() !== '';
  return true;
};

const hashIntakeData = (intakeData) => {
  if (!intakeData) return null;
  try {
    const raw = JSON.stringify(intakeData);
    return crypto.createHash('sha256').update(raw).digest('hex');
  } catch {
    return null;
  }
};

const mergeIntakeSubmissionPatch = (intakeData, submissionPatch = {}) => {
  if (!intakeData || typeof intakeData !== 'object') {
    return { responses: { submission: { ...(submissionPatch || {}) } } };
  }
  const next = JSON.parse(JSON.stringify(intakeData));
  next.responses = next.responses && typeof next.responses === 'object' ? next.responses : {};
  next.responses.submission = next.responses.submission && typeof next.responses.submission === 'object'
    ? next.responses.submission
    : {};
  Object.assign(next.responses.submission, submissionPatch);
  return next;
};

async function computePublicIntakeClientMatch() {
  // Public answers must not reveal whether a person has a prior care record.
  // Private staff review and authenticated, server-bound packets handle reuse.
  return {registration_client_match:'new',registration_matched_client_id:null};
}

/**
 * Resolve whether to attach this intake to an existing client instead of creating a new row.
 * - Tenant-flagged returning-guardian auto-match (email + school/site + participant initials).
 * - Or consent-time single match (registration_client_match === 'existing') from computePublicIntakeClientMatch.
 */
async function resolveIntakeExistingClientAttach({ link, intakeData, payload, submission }) {
  const {resolveClientUpdatePacketBinding}=await import('../services/clientUpdate.service.js');
  const clientUpdateBinding=await resolveClientUpdatePacketBinding(link);
  if(clientUpdateBinding)return clientUpdateBinding;
  const empty = {
    attachClientId: null,
    attachSource: null,
    agencyIdResolved: null,
    returningMatchInitials: '',
    mergePatch: {}
  };

  // Client Renewal full-packet links: always attach to the locked existing client.
  try {
    const { findRenewalByPacketPublicKey } = await import('../services/clientRenewal.service.js');
    const renewal = await findRenewalByPacketPublicKey(link?.public_key);
    if (renewal?.client_id) {
      const existingClient = await Client.findById(renewal.client_id, { includeSensitive: true });
      if (existingClient?.id) {
        return {
          attachClientId: Number(existingClient.id),
          attachSource: 'client_renewal',
          agencyIdResolved: Number(renewal.agency_id) || Number(existingClient.agency_id) || null,
          returningMatchInitials: String(existingClient.initials || '').trim(),
          mergePatch: {}
        };
      }
    }
  } catch (e) {
    console.warn('[publicIntake] client renewal packet lookup failed', e?.message || e);
  }

  if (!link?.create_client) return empty;

  // General enrollment may attach the submitted email to its existing login,
  // but names/initials on a public form do not prove access to an existing chart.
  // Keep possible duplicate children for the authorized staff merge workflow.
  if (isEnrollmentReminderLink(link)) return empty;

  const submissionPatient = intakeData?.responses?.submission || {};
  const orgId = Number(
    payload?.organizationId
      || submissionPatient.organizationId
      || link.organization_id
      || 0
  ) || null;

  let agencyIdResolved = null;
  if (orgId) {
    agencyIdResolved =
      (await OrganizationAffiliation.getActiveAgencyIdForOrganization(orgId)) ||
      (await AgencySchool.getActiveAgencyIdForSchool(orgId)) ||
      null;
  }
  if (!agencyIdResolved) return { ...empty, agencyIdResolved: null };

  const rawClients = Array.isArray(payload?.clients) && payload.clients.length
    ? payload.clients
    : (payload?.client ? [payload.client] : []);
  const first = rawClients[0];
  const firstName = String(first?.firstName || '').trim();
  const lastName = String(first?.lastName || '').trim();
  const fullName = String(first?.fullName || `${firstName} ${lastName}` || '').trim();

  const regExisting = String(submissionPatient.registration_client_match || '').toLowerCase() === 'existing';
  const regMatchedId = Number(submissionPatient.registration_matched_client_id || 0) || null;

  const signerEmail = String(submission?.signer_email || payload?.guardian?.email || '').trim().toLowerCase();

  let autoId = null;
  let autoInitials = '';
  if (await agencyReturningGuardianAutoMatchEnabled(agencyIdResolved)) {
    const schoolRow = orgId ? await Agency.findById(orgId) : null;
    const schoolNameInput = String(
      submissionPatient.school_name_input
        || schoolRow?.name
        || ''
    ).trim();
    if (signerEmail.includes('@') && fullName && schoolNameInput) {
      const auto = await tryReturningGuardianAutoMatch({
        agencyId: agencyIdResolved,
        signerEmail,
        schoolNameInput,
        participantFullName: fullName
      });
      if (auto?.clientId) {
        autoId = auto.clientId;
        autoInitials = String(auto.initials || '').trim();
      }
    }
  }

  let attachClientId = null;
  let attachSource = null;

  if (autoId && regExisting && regMatchedId && autoId !== regMatchedId) {
    console.warn('[publicIntake] returning auto-match vs consent match conflict; creating new client', {
      autoId,
      regMatchedId
    });
  } else if (autoId) {
    attachClientId = autoId;
    attachSource = 'returning_auto';
  } else if (regExisting && regMatchedId) {
    attachClientId = regMatchedId;
    attachSource = 'consent_org_match';
  }

  if (!attachClientId) return { ...empty, agencyIdResolved };

  const existingClient = await Client.findById(attachClientId, { includeSensitive: true });
  if (!existingClient?.id) {
    return { ...empty, agencyIdResolved };
  }
  if (Number(existingClient.agency_id) !== Number(agencyIdResolved)) {
    console.warn('[publicIntake] attach client agency mismatch; creating new client', {
      attachClientId,
      clientAgency: existingClient.agency_id,
      expectedAgency: agencyIdResolved
    });
    return { ...empty, agencyIdResolved };
  }

  const returningMatchInitials =
    attachSource === 'returning_auto'
      ? (autoInitials || String(existingClient.initials || '').trim())
      : String(existingClient.initials || '').trim();

  const mergePatch =
    attachSource === 'returning_auto'
      ? {
          registration_returning_guardian_auto_match: true,
          registration_returning_matched_initials: returningMatchInitials
        }
      : {};

  return {
    attachClientId,
    attachSource,
    agencyIdResolved,
    returningMatchInitials,
    mergePatch
  };
}

const parseFieldDefinitions = (rawFieldDefs) => {
  try {
    const parsed = rawFieldDefs
      ? (typeof rawFieldDefs === 'string' ? JSON.parse(rawFieldDefs) : rawFieldDefs)
      : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const buildDocumentFieldValuesForClient = ({ link, intakeData, clientIndex = 0, baseFieldValues = {}, fieldDefinitions = [] }) => {
  const merged = { ...(baseFieldValues || {}) };
  const responses = intakeData?.responses || {};
  const clientResponses = Array.isArray(responses?.clients) ? (responses.clients[clientIndex] || {}) : {};
  const guardianResponses = responses?.guardian || {};
  const submissionResponses = responses?.submission || {};
  const clientPayload = Array.isArray(intakeData?.clients) ? (intakeData.clients[clientIndex] || {}) : {};
  const guardianPayload = intakeData?.guardian || {};

  const setValue = (key, value) => {
    if (!key) return;
    if (!hasValue(value)) return;
    merged[key] = value;
  };

  const fullName = String(clientPayload?.fullName || '').trim()
    || `${String(clientPayload?.firstName || '').trim()} ${String(clientPayload?.lastName || '').trim()}`.trim();
  if (fullName) {
    const parts = fullName.split(/\s+/);
    setValue('client_full_name', fullName);
    setValue('client_first', parts[0] || '');
    setValue('client_last', parts.slice(1).join(' ') || '');
  }
  setValue('client_initials', clientPayload?.initials || '');

  setValue('guardian_first', guardianPayload?.firstName || '');
  setValue('guardian_last', guardianPayload?.lastName || '');
  setValue('guardian_email', guardianPayload?.email || '');
  setValue('guardian_phone', guardianPayload?.phone || '');
  setValue('relationship', guardianPayload?.relationship || '');

  if (!hasValue(merged.client_first)) {
    const fallbackFirst =
      clientResponses?.client_first ||
      clientResponses?.clientFirst ||
      submissionResponses?.client_first ||
      submissionResponses?.clientFirst;
    setValue('client_first', fallbackFirst);
  }
  if (!hasValue(merged.client_last)) {
    const fallbackLast =
      clientResponses?.client_last ||
      clientResponses?.clientLast ||
      submissionResponses?.client_last ||
      submissionResponses?.clientLast;
    setValue('client_last', fallbackLast);
  }
  if (!hasValue(merged.relationship)) {
    const relKey = Object.keys(guardianResponses || {}).find((k) => String(k || '').toLowerCase().includes('relationship'));
    if (relKey && guardianResponses?.[relKey]) {
      setValue('relationship', guardianResponses[relKey]);
    } else {
      setValue('relationship', guardianResponses?.relationship || submissionResponses?.relationship || '');
    }
  }

  const steps = Array.isArray(link?.intake_steps) ? link.intake_steps : [];
  steps.forEach((step) => {
    if (step?.type !== 'questions' || !Array.isArray(step.fields)) return;
    step.fields.forEach((field) => {
      const documentKey = String(field?.documentKey || '').trim();
      if (!documentKey) return;
      const key = field?.key;
      if (!key) return;
      let value = clientResponses?.[key];
      if (!hasValue(value)) value = guardianResponses?.[key];
      if (!hasValue(value)) value = submissionResponses?.[key];
      if (hasValue(value)) merged[documentKey] = value;
    });
  });

  return childDocumentValues({
    intakeData, clientIndex, base: merged, fieldDefinitions,
    fields: steps.flatMap(step => Array.isArray(step.fields) ? step.fields : [])
  });
};

/** Format YYYY-MM-DD as MM/DD/YYYY for display. */
const formatDateForDisplay = (val) => {
  const s = String(val || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const [, yyyy, mm, dd] = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return `${mm}/${dd}/${yyyy}`;
};

const normalizeAnswerValue = (val) => {
  if (val === null || val === undefined) return '';
  if (typeof val === 'boolean') return val ? 'Yes' : 'No';
  if (Array.isArray(val)) {
    return val.map((entry) => normalizeAnswerValue(entry)).filter(Boolean).join(', ');
  }
  if (typeof val === 'object') {
    const o = val;
    const nestedKeys = ['details', 'detail', 'explanation', 'notes', 'text', 'description', 'value', 'comment', 'comments'];
    const pieces = [];
    for (const k of nestedKeys) {
      if (hasValue(o[k])) pieces.push(String(o[k]).trim());
    }
    if (pieces.length) return pieces.join(' — ');
    try {
      return JSON.stringify(val);
    } catch {
      return String(val);
    }
  }
  const str = String(val);
  const formatted = formatDateForDisplay(str);
  if (formatted) return formatted;
  return str;
};

const buildIntakeFieldIndex = (link) => {
  const fields = Array.isArray(link?.intake_fields) ? link.intake_fields : [];
  const byKey = new Map();
  fields.forEach((field) => {
    if (!field?.key) return;
    byKey.set(field.key, field);
  });
  return { fields, byKey };
};

const getOrderedFieldsByScope = (fields, scope) =>
  fields.filter((field) => (field?.scope || 'client') === scope && field?.type !== 'info' && field?.key);

const isIntakeFieldVisible = (field, values = {}) => matchesShowIf(field?.showIf, values);

/** Like isIntakeFieldVisible but showIf resolves against merged maps (e.g. client keys on guardian/submission fields). */
const isIntakeFieldVisibleWithShowIfContext = (field, showIfContext) =>
  matchesShowIf(field?.showIf, showIfContext);

const formatAnswerForField = (field, value) => {
  const options = Array.isArray(field?.options) ? field.options : [];
  const mapOne = (raw) => {
    if (!hasValue(raw) && raw !== 0 && raw !== false) return '';
    const found = options.find((o) =>
      String(o?.value ?? o?.label ?? '') === String(raw)
      || String(o?.label ?? '') === String(raw)
    );
    if (found) return String(found.label || found.value || raw);
    return normalizeAnswerValue(raw);
  };
  if (Array.isArray(value)) return value.map(mapOne).filter(Boolean).join(', ');
  return mapOne(value);
};

const buildAnswerLinesForScope = ({ fields, responses, link, locale }) => {
  const lines = [];
  fields.forEach((field) => {
    if (field?.privateToRespondent === true || field?.private === true) return;
    if (!isIntakeFieldVisible(field, responses)) return;
    const value = responses?.[field.key];
    if (!hasValue(value)) return;
    const label =
      resolveIntakeFieldLabel(field, locale, link) ||
      String(field?.key || '').trim();
    const rendered = formatAnswerForField(field, value);
    if (!label || !rendered) return;
    lines.push({ key: field.key, label, value: rendered });
  });
  return lines;
};

export const buildIntakeAnswersText = ({ link, intakeData, clientIndex = 0 }) => {
  if (!intakeData) return '';
  // Normalize flat-shape intake_data (submission/guardian/clients at top level, no `responses`
  // wrapper) into the nested shape this builder was originally written against. Without this,
  // submissions finalized via the newer signing path serialize an empty answers PDF and the
  // "Intake Responses" pages never appear in the bundled packet.
  const normalized = normalizeIntakeDataShape(intakeData);
  const { fields } = buildIntakeFieldIndex(link);
  const formLocale = resolveIntakeFormLocale(link, normalized);
  link = { ...link, intakeForSelf: normalized?.intakeForSelf };
  const intakeForSelf = Boolean(normalized?.intakeForSelf);
  const guardianPayload = normalized?.guardian || {};
  const clientPayload = Array.isArray(normalized?.clients) ? normalized.clients[clientIndex] : null;
  const responses = normalized?.responses || {};
  const guardianResponses = responses?.guardian || {};
  const submissionResponses = responses?.submission || {};
  const clientResponses = Array.isArray(responses?.clients) ? (responses.clients[clientIndex] || {}) : {};

  const output = [];
  const pushHeader = (title) => {
    if (!title) return;
    if (output.length) output.push('');
    output.push(`${title}`);
    output.push('-'.repeat(title.length));
  };
  const pushLine = (label, value) => {
    if (!label || !hasValue(value)) return;
    output.push(`${label}: ${normalizeAnswerValue(value)}`);
  };

  const learning = clientResponses.learning || (clientIndex === 0 ? submissionResponses.learning : null);
  if (learning) {
    pushHeader('Learning enrollment');
    for (const [key, label] of Object.entries({program:'Program',grade:'Grade',subject:'Subject',format:'Format',subjectDetails:'Specific topics or courses',preferredSchedule:'Preferred days, times, and time zone',learningLanguage:'Preferred language for learning',startingWhen:'Requested start and deadlines',accessNeeds:'Learning and access supports',strengths:'Strengths',goals:'Goals',schoolSupports:'School supports',emotionalNeeds:'Emotional and learning needs',funding:'Funding to discuss'})) pushLine(label, learning[key]);
    if (learning.packageSnapshot) {
      pushLine('Requested package', learning.packageSnapshot.name);
      pushLine('Package quote (USD)', learning.packageSnapshot.totalCents == null ? 'Contact us for pricing' : (learning.packageSnapshot.totalCents / 100).toFixed(2));
      for (const component of learning.packageSnapshot.components || []) pushLine('Package component', `${component.sessions} x ${component.minutes} minutes; ${component.service}; ${component.format}; ${component.educationLevel}`);
    }
    pushLine('Reflection version', learning.reflectionVersion);
    const reflectionLabels = new Map((learningReflections[learning.reflectionVersion || 'parent'] || []).flatMap(group => group.items.map(item => [item.id, item.text])));
    for (const [question, rating] of Object.entries(learning.reflectionAnswers || {})) if (rating != null) pushLine(reflectionLabels.get(question) || question, `${rating}/4`);
  }

  // Keys that duplicate the built-in name lines — skip them in scope-based sections.
  const builtInNameKeys = new Set([
    'client_first', 'clientFirst', 'client_last', 'clientLast',
    'guardian_first', 'guardianFirst', 'guardian_last', 'guardianLast',
    'first_name', 'firstName', 'last_name', 'lastName'
  ]);

  if (String(link?.form_type || '').toLowerCase() === 'job_application') {
    const applicantFirst =
      guardianPayload.firstName
      || clientPayload?.firstName
      || guardianResponses.guardian_legal_first
      || clientResponses.client_first
      || clientResponses.child_legal_first;
    const applicantLast =
      guardianPayload.lastName
      || clientPayload?.lastName
      || guardianResponses.guardian_legal_last
      || clientResponses.client_last
      || clientResponses.child_legal_last;
    const applicantName =
      String(guardianPayload?.fullName || clientPayload?.fullName || '').trim()
      || `${String(applicantFirst || '').trim()} ${String(applicantLast || '').trim()}`.trim();
    pushHeader(`Applicant Information${applicantName ? ` - ${applicantName}` : ''}`);
    pushLine('First name', applicantFirst);
    pushLine('Last name', applicantLast);
    pushLine('Email', guardianPayload.email || guardianResponses.guardian_email);
    pushLine('Phone', guardianPayload.phone || guardianResponses.guardian_phone);

    const leftoverSelf = buildAnswerLinesForScope({
      fields: getOrderedFieldsByScope(fields, 'self').filter((f) => !builtInNameKeys.has(f.key)),
      responses: submissionResponses,
      link,
      locale: formLocale
    });
    const leftoverGuardian = buildAnswerLinesForScope({
      fields: getOrderedFieldsByScope(fields, 'guardian').filter((f) => !builtInNameKeys.has(f.key)),
      responses: { ...guardianResponses, ...guardianPayload },
      link,
      locale: formLocale
    });
    const leftoverSubmission = buildAnswerLinesForScope({
      fields: getOrderedFieldsByScope(fields, 'submission').filter((f) => !builtInNameKeys.has(f.key)),
      responses: submissionResponses,
      link,
      locale: formLocale
    });
    const leftoverClient = buildAnswerLinesForScope({
      fields: getOrderedFieldsByScope(fields, 'client').filter((f) => !builtInNameKeys.has(f.key)),
      responses: { ...clientResponses, ...(clientPayload || {}) },
      link,
      locale: formLocale
    });
    const extra = [...leftoverSelf, ...leftoverGuardian, ...leftoverSubmission, ...leftoverClient];
    if (extra.length) {
      pushHeader('Application answers');
      extra.forEach((line) => output.push(`${line.label}: ${line.value}`));
    }
    return output.join('\n').trim();
  }

  if (intakeForSelf) {
    // Self-intake: the person IS the client, no separate guardian.
    const selfName = `${String(guardianPayload.firstName || '').trim()} ${String(guardianPayload.lastName || '').trim()}`.trim();
    pushHeader(`Your Information${selfName ? ` - ${selfName}` : ''}`);
    pushLine('First name', guardianPayload.firstName || submissionResponses.legal_first_name);
    pushLine('Last name', guardianPayload.lastName || submissionResponses.legal_last_name);
    pushLine('Email', guardianPayload.email || submissionResponses.email_address);
    pushLine('Phone', guardianPayload.phone || submissionResponses.phone_number);

    if (submissionResponses.clinicalSafetyAlert || isClinicalSafetyPositive(mergeShowIfValues(submissionResponses))) {
      pushHeader('Clinical safety alert');
      output.push('Positive safety screening responses were recorded. Staff should follow the clinical safety workflow before treating this as a routine completed intake.');
    }

    const interviewValues = mergeShowIfValues(submissionResponses);
    const steps = Array.isArray(link?.intake_steps) ? link.intake_steps : [];
    const interviewSteps = steps.filter((s) =>
      ['questions', 'clinical_questions'].includes(String(s?.type || ''))
    );
    const printedKeys = new Set();
    for (const stepDef of interviewSteps) {
      const stepFields = Array.isArray(stepDef?.fields) ? stepDef.fields : [];
      const stepLines = [];
      for (const field of stepFields) {
        if (!field?.key || field.type === 'info') continue;
        if (field.privateToRespondent === true || field.private === true) {
          printedKeys.add(field.key);
          continue;
        }
        if (!matchesShowIf(field.showIf, interviewValues)) continue;
        const value = interviewValues[field.key];
        if (!hasValue(value)) continue;
        const label =
          resolveIntakeFieldLabel(field, formLocale, link) ||
          String(field.label || field.key || '').trim();
        const rendered = formatAnswerForField(field, value);
        if (!label || !rendered) continue;
        printedKeys.add(field.key);
        stepLines.push(`${label}: ${rendered}`);
      }
      if (stepLines.length) {
        pushHeader(String(stepDef.label || 'Interview').trim() || 'Interview');
        stepLines.forEach((line) => output.push(line));
      }
    }

    const leftoverSelf = buildAnswerLinesForScope({
      fields: getOrderedFieldsByScope(fields, 'self').filter((f) => !printedKeys.has(f.key)),
      responses: submissionResponses,
      link,
      locale: formLocale
    });
    const leftoverSubmission = buildAnswerLinesForScope({
      fields: getOrderedFieldsByScope(fields, 'submission').filter(
        (f) => !builtInNameKeys.has(f.key) && !printedKeys.has(f.key)
      ),
      responses: submissionResponses,
      link,
      locale: formLocale
    });
    if (leftoverSelf.length || leftoverSubmission.length) {
      pushHeader('Additional Responses');
      leftoverSelf.forEach((line) => output.push(`${line.label}: ${line.value}`));
      leftoverSubmission.forEach((line) => output.push(`${line.label}: ${line.value}`));
    }
  } else {
    const clientFirst =
      clientPayload?.firstName ||
      clientResponses?.client_first ||
      clientResponses?.clientFirst ||
      clientResponses?.child_legal_first ||
      clientResponses?.child_preferred_name ||
      submissionResponses?.client_first ||
      submissionResponses?.clientFirst;
    const clientLast =
      clientPayload?.lastName ||
      clientResponses?.client_last ||
      clientResponses?.clientLast ||
      clientResponses?.child_legal_last ||
      submissionResponses?.client_last ||
      submissionResponses?.clientLast;
    const clientName =
      String(clientPayload?.fullName || '').trim() ||
      `${String(clientFirst || '').trim()} ${String(clientLast || '').trim()}`.trim();

    pushHeader(`Client ${clientIndex + 1}${clientName ? ` - ${clientName}` : ''} Information`);
    pushLine('Client first name', clientFirst);
    pushLine('Client last name', clientLast);

    pushHeader('Guardian Information');
    pushLine('Guardian first name', guardianPayload.firstName || guardianResponses.guardian_legal_first);
    pushLine('Guardian last name', guardianPayload.lastName || guardianResponses.guardian_legal_last);
    pushLine('Guardian email', guardianPayload.email || guardianResponses.guardian_email);
    pushLine('Guardian phone', guardianPayload.phone || guardianResponses.guardian_phone);
    pushLine('Relationship', guardianPayload.relationship || guardianResponses.guardian_relationship_to_child);

    const childName = String(
      clientResponses?.child_preferred_name || clientFirst || 'this child'
    ).trim() || 'this child';
    const interpolate = (text) => String(text || '')
      .replaceAll('{childName}', childName)
      .replaceAll('[Child Name]', childName);
    const interviewValues = mergeShowIfValues(
      submissionResponses,
      guardianResponses,
      clientResponses,
      childAgeFlags(clientResponses?.child_dob || clientPayload?.dob, clientResponses)
    );
    if (
      clientResponses.clinicalSafetyAlert
      || guardianResponses.clinicalSafetyAlert
      || isClinicalSafetyPositive(interviewValues)
    ) {
      pushHeader('Clinical safety alert');
      output.push('Positive safety screening responses were recorded. Staff should follow the clinical safety workflow before treating this as a routine completed intake.');
    }
    if (clientResponses.flagDiscussPrivately || clientResponses.clinicalPrivateDiscussion) {
      pushHeader('Private discussion flag');
      output.push(clientResponses.clinicalPrivateDiscussion || 'Discuss privately during intake appointment.');
    }
    if (clientResponses.flagGuardianPrivateDiscussion || clientResponses.guardianPrivateDiscussion) {
      pushHeader('Guardian private discussion flag');
      output.push(clientResponses.guardianPrivateDiscussion || 'Guardian requests private discussion.');
    }

    const steps = Array.isArray(link?.intake_steps) ? link.intake_steps : [];
    const printedKeys = new Set();
    const printStep = (stepDef, values) => {
      const audience = String(stepDef?.audience || '').trim().toLowerCase();
      if (audience === 'self') return;
      const stepFields = Array.isArray(stepDef?.fields) ? stepDef.fields : [];
      const stepLines = [];
      for (const field of stepFields) {
        if (!field?.key || field.type === 'info') continue;
        // Keep private IPV/safety answers off shared packet text; clinical alert header covers staff.
        if (field.privateToRespondent === true || field.private === true) {
          printedKeys.add(field.key);
          continue;
        }
        if (!matchesShowIf(field.showIf, values)) continue;
        const value = values[field.key];
        if (!hasValue(value)) continue;
        const label = interpolate(
          resolveIntakeFieldLabel(field, formLocale, link) ||
          String(field.label || field.key || '').trim()
        );
        const rendered = formatAnswerForField(field, value);
        if (!label || !rendered) continue;
        printedKeys.add(field.key);
        stepLines.push(`${label}: ${rendered}`);
      }
      if (stepLines.length) {
        pushHeader(interpolate(String(stepDef.label || 'Interview').trim() || 'Interview'));
        stepLines.forEach((line) => output.push(line));
      }
    };
    for (const stepDef of steps) {
      if (!['questions', 'clinical_questions'].includes(String(stepDef?.type || ''))) continue;
      printStep(stepDef, interviewValues);
    }

    const leftoverClient = buildAnswerLinesForScope({
      fields: getOrderedFieldsByScope(fields, 'client').filter((f) => !builtInNameKeys.has(f.key) && !printedKeys.has(f.key)),
      responses: clientResponses,
      link,
      locale: formLocale
    });
    if (leftoverClient.length) {
      leftoverClient.forEach((line) => output.push(`${line.label}: ${line.value}`));
    }

    const leftoverGuardian = buildAnswerLinesForScope({
      fields: getOrderedFieldsByScope(fields, 'guardian').filter((f) => !printedKeys.has(f.key)),
      responses: guardianResponses,
      link,
      locale: formLocale
    });
    if (leftoverGuardian.length) {
      leftoverGuardian.forEach((line) => output.push(`${line.label}: ${line.value}`));
    }

    const leftoverSubmission = buildAnswerLinesForScope({
      fields: getOrderedFieldsByScope(fields, 'submission').filter(
        (f) => !builtInNameKeys.has(f.key) && !printedKeys.has(f.key)
      ),
      responses: submissionResponses,
      link,
      locale: formLocale
    });
    if (leftoverSubmission.length) {
      pushHeader('One-Time Questions');
      leftoverSubmission.forEach((line) => output.push(`${line.label}: ${line.value}`));
    }
  }

  // Registration selections made during the intake
  const registrationSelections = Array.isArray(submissionResponses?.registrationSelections)
    ? submissionResponses.registrationSelections
    : [];
  if (registrationSelections.length) {
    pushHeader('Registration Selections');
    registrationSelections.forEach((sel) => {
      const label = String(sel?.label || sel?.optionId || sel?.entityId || '').trim();
      const step = String(sel?.stepId || '').trim();
      const type = String(sel?.entityType || sel?.type || '').trim();
      const parts = [label];
      if (type) parts.push(`(${type})`);
      if (step) parts.push(`[Step: ${step}]`);
      output.push(parts.join(' '));
    });
  }

  // Guardian waiver sections captured for this client
  const waiverSectionLabels = {
    pickup_authorization: 'Pickup Authorization',
    emergency_contacts: 'Emergency Contacts',
    allergies_snacks: 'Medical Information & Allergies',
    meal_preferences: 'Meal Preferences'
  };
  const gwBundle =
    submissionResponses?.guardianWaiverIntake ||
    intakeData?.submission?.guardianWaiverIntake ||
    null;
  const gwClientRow = Array.isArray(gwBundle?.clients) ? (gwBundle.clients[clientIndex] || null) : null;
  if (gwClientRow?.sections && typeof gwClientRow.sections === 'object') {
    const waiverSections = Object.entries(gwClientRow.sections);
    if (waiverSections.length) {
      pushHeader('Guardian Waivers & Safety Information');
      for (const [key, sec] of waiverSections) {
        const sectionLabel = waiverSectionLabels[key] || key;
        const signed = String(sec?.signatureData || '').trim().length >= 80 ? 'Signed' : 'Not signed';
        output.push(`${sectionLabel}: ${signed}`);
        const payload = sec?.payload;
        if (!payload || typeof payload !== 'object') continue;
        // Format section-specific data
        if (key === 'pickup_authorization' && Array.isArray(payload.authorizedPickups)) {
          payload.authorizedPickups.forEach((p, i) => {
            const name = String(p?.name || '').trim();
            if (!name) return;
            const rel = String(p?.relationship || '').trim();
            const phone = String(p?.phone || '').trim();
            const info = [name, rel, phone].filter(Boolean).join(' | ');
            output.push(`  Pickup ${i + 1}: ${info}`);
          });
        } else if (key === 'emergency_contacts' && Array.isArray(payload.contacts)) {
          payload.contacts.forEach((c, i) => {
            const name = String(c?.name || '').trim();
            if (!name) return;
            const rel = String(c?.relationship || '').trim();
            const phone = String(c?.phone || '').trim();
            const info = [name, rel, phone].filter(Boolean).join(' | ');
            output.push(`  Contact ${i + 1}: ${info}`);
          });
        } else if (key === 'allergies_snacks') {
          if (payload.allergies) output.push(`  Allergies/Medical notes: ${payload.allergies}`);
          if (payload.approvedSnacks) output.push(`  Approved snacks: ${payload.approvedSnacks}`);
          if (payload.notes) output.push(`  Notes: ${payload.notes}`);
        } else if (key === 'meal_preferences') {
          if (payload.allowedMeals) output.push(`  Allowed meals: ${payload.allowedMeals}`);
          if (payload.restrictedMeals) output.push(`  Restricted meals: ${payload.restrictedMeals}`);
          if (payload.notes) output.push(`  Notes: ${payload.notes}`);
        }
      }
    }
  }

  // Insurance information
  const insInfo = submissionResponses?.insuranceInfo || intakeData?.submission?.insuranceInfo || null;
  if (insInfo && typeof insInfo === 'object') {
    const pri = insInfo.primary && typeof insInfo.primary === 'object' ? insInfo.primary : null;
    const sec = insInfo.secondary && typeof insInfo.secondary === 'object' ? insInfo.secondary : null;
    const hasPrimary = pri && (
      String(pri.insurerName || '').trim() ||
      String(pri.memberId || '').trim() ||
      String(pri.subscriberName || '').trim()
    );
    const hasSecondary = sec && (
      String(sec.insurerName || '').trim() ||
      String(sec.memberId || '').trim()
    );
    const isMedicaidPrimary = !!insInfo.primaryIsMedicaid;
    const isSelfPay = insInfo.isSelfPay === true;
    const authTyped = String(insInfo.authorizationSignature || '').trim();
    const authDrawn = String(insInfo.authorizationSignatureData || '').trim();
    // The payment choice and its signed agreement exist independently of a
    // carrier. Self-pay may also retain declared coverage for later review.
    if (hasPrimary || hasSecondary || insInfo.noPrimaryCardAvailable || isSelfPay || authTyped || authDrawn) {
      pushHeader('Insurance Information');
      if (isSelfPay) output.push('Payment choice: Self-Pay');
      if (insInfo.noPrimaryCardAvailable) {
        output.push('No insurance card on file at time of intake.');
      }
      if (hasPrimary) {
        if (String(pri.insurerName || '').trim()) output.push(`Primary Insurance Carrier: ${pri.insurerName}`);
        if (String(pri.subscriberName || '').trim()) output.push(`Primary Subscriber Name: ${pri.subscriberName}`);
        if (String(pri.memberId || '').trim()) output.push(`Primary Member ID: ${pri.memberId}`);
        if (!isMedicaidPrimary && String(pri.groupNumber || '').trim()) output.push(`Primary Group Number: ${pri.groupNumber}`);
        if (!isMedicaidPrimary && String(pri.patientSuffix || '').trim()) output.push(`Primary Patient Suffix: ${pri.patientSuffix}`);
      } else if (isSelfPay && !insInfo.noPrimaryCardAvailable) {
        output.push('Primary Insurance: Self-Pay / No Insurance');
      }
      if (hasSecondary) {
        if (String(sec.insurerName || '').trim()) output.push(`Secondary Insurance Carrier: ${sec.insurerName}`);
        if (String(sec.subscriberName || '').trim()) output.push(`Secondary Subscriber Name: ${sec.subscriberName}`);
        if (String(sec.memberId || '').trim()) output.push(`Secondary Member ID: ${sec.memberId}`);
        if (String(sec.groupNumber || '').trim()) output.push(`Secondary Group Number: ${sec.groupNumber}`);
      }
      // Per-client Medicaid IDs (multi-child Medicaid)
      const medicaidByClient = Array.isArray(insInfo.medicaidByClient) ? insInfo.medicaidByClient : [];
      if (medicaidByClient.length > 1) {
        output.push('Per-Client Medicaid Member IDs:');
        medicaidByClient.forEach((mc) => {
          const name = String(mc?.clientName || '').trim();
          const mid = String(mc?.memberId || '').trim();
          if (name || mid) output.push(`  ${name || 'Client'}: ${mid || '(not provided)'}`);
        });
      }
      // Insurance Authorization & Assignment of Benefits e-signature attestation.
      // Surface the same audit trail we record for every other waiver section
      // (signed name + when + how + IP + UA + the underlying assignment-of-
      // benefits language) so the answers PDF / packet shows this as a
      // legitimate e-signature instead of just a stray typed name.
      if (authTyped || authDrawn) {
        output.push('');
        if (isSelfPay) {
          // Match the existing combined step's Self-Pay agreement. That choice
          // does not display its insurance-release statement.
          output.push('Authorization & Agreement — Electronic Signature');
          output.push('  The information I provided is accurate and complete to the best of my knowledge.');
          if (!hasMedicaidCoverage(insInfo)) {
            output.push('  I understand the office will explain any patient responsibility and applicable payment terms before collecting payment.');
          }
          output.push('  I understand the office may follow up for missing information.');
          output.push('  I agree to the above statements and authorize verification and billing.');
        } else {
          output.push('Insurance Authorization & Assignment of Benefits — Electronic Signature');
          output.push('  I authorize the provider to release information to the insurance companies listed above');
          output.push('  in order to submit insurance claims, and assign all insurance benefits to the provider.');
          output.push('  I remain responsible for copays, coinsurance, deductibles, and any non-covered services.');
        }
        const signerLabel = authTyped
          || String(insInfo.authorizationSignerName || '').trim()
          || String(submissionResponses?.signerName || '').trim()
          || 'Guardian';
        output.push(`  Signed by: ${signerLabel}`);
        if (insInfo.authorizationSignedAt) {
          output.push(`  Signed at: ${insInfo.authorizationSignedAt}`);
        }
        const sourceMethod = String(
          insInfo.authorizationSourceMethod
          || (authDrawn ? 'reused_guardian_signature' : 'typed_full_name')
        );
        output.push(`  Signature method: ${sourceMethod}`);
        if (insInfo.authorizationSignedIp) {
          output.push(`  Signer IP: ${insInfo.authorizationSignedIp}`);
        }
        if (insInfo.authorizationSignedUserAgent) {
          output.push(`  Signer browser: ${insInfo.authorizationSignedUserAgent}`);
        }
        output.push('  This electronic signature has the same legal effect as a hand-written one.');
      }
    }
  }

  const roiAnswers = buildSchoolRoiAnswersText(normalized);
  if (roiAnswers) {
    if (output.length) output.push('');
    output.push(roiAnswers);
  }

  return output.join('\n').trim();
};

const summaryExcludePattern = /insurance|member id|policy|subscriber|payer|medicaid|medicare|coverage|group|plan|billing|ssn|social security|address|street|city|state|zip|postal|phone|email|contact|relationship|guardian first|guardian last|client first|client last|full name|middle name|date of birth|birthdate|dob|grade|school|legal right|custodian|sms|text message|communication preference|apartment|apt/i;
const summaryExcludeKeyPattern = /legal|custodian|sms|text|communication|apartment|address|phone|email|relationship|client_first|client_last|guardian_first|guardian_last|dob|birth|grade|school/i;

export const buildClinicalSummaryText = ({ link, intakeData, clientIndex = 0, sourceContext = {}, clinicalSource = null }) => {
  if (!intakeData) return '';
  // See note in buildIntakeAnswersText: flat-shape submissions need their top-level
  // submission/guardian/clients promoted under `responses` or this whole summary stays empty.
  const normalized = normalizeIntakeDataShape(intakeData);
  const { fields, byKey } = buildIntakeFieldIndex(link);
  for (const stepDef of parseLinkIntakeSteps(link)) {
    const stepFields = Array.isArray(stepDef?.fields) ? stepDef.fields : [];
    for (const field of stepFields) {
      if (field?.key && !byKey.has(field.key)) byKey.set(field.key, field);
    }
  }
  const formLocale = resolveIntakeFormLocale(link, normalized);
  link = { ...link, intakeForSelf: normalized?.intakeForSelf };
  const source = clinicalSource || enrollmentClinicalSource(intakeData, { clientIndex, ...sourceContext }, [...byKey.values()]);
  const guardianResponses = source.guardianResponses;
  const submissionResponses = source.submissionResponses;
  const clientResponses = source.clientResponses;
  const clientPayload = source.clientIdentity;

  const clientName =
    String(clientPayload?.fullName || '').trim() ||
    `${String(clientPayload?.firstName || '').trim()} ${String(clientPayload?.lastName || '').trim()}`.trim();

  const output = [];
  const isExampleValue = (val) => {
    if (!hasValue(val)) return false;
    const normalized = String(val).trim().toLowerCase();
    return normalized === 'example' || normalized === 'yes_full';
  };
  const isYes = (val) => {
    if (!hasValue(val)) return false;
    const normalized = String(val).trim().toLowerCase();
    return normalized === 'yes' || normalized === 'true' || normalized === '1';
  };
  const matchingPreferences=validateMatchingPreferences(clientResponses.matchingPreferences);
  if(matchingPreferences&&Object.values(matchingPreferences).some(v=>v.length)){
    output.push('Optional provider fit preferences (not identity declarations):');
    for(const g of FOCUS_GROUPS)if(matchingPreferences[g.key]?.length)output.push(`${g.label}: ${matchingPreferences[g.key].join('; ')}`);
    output.push('');
  }
  output.push('Clinical Enrollment Summary');
  output.push('=======================');
  if (normalized.guardianSubmission?.kind === 'additional_guardian') {
    output.push(`Additional guardian report — enrollment submission ${normalized.guardianSubmission.submissionId || ''}.`);
    output.push('These are this guardian’s observations and expectations, not verified findings or a replacement for the client’s identifying information. Review alongside other reports.');
    output.push('');
  } else if (clientName) {
    output.push(`Client: ${clientName}`);
    output.push('');
  }

  const projectedPsc = projectClientPscFields({ source, sourceFields: [...byKey.values()] });
  const pscDefinitions = new Map();
  const pscItems = projectedPsc.fields.map(field => {
    const index = Number(field.key.match(/\d+$/)?.[0]);
    const key = `psc_${index}`;
    pscDefinitions.set(key, field);
    return { index, key, label: field.label, value: normalizeAnswerValue(field.value),
      score: field.responseMalformed || projectedPsc.conflictingItems.includes(index) ? null : parsePscScore(field.value, field) };
  });
  if (pscItems.length) output.push('PSC-17 Summary', '--------------', formatPsc17(scorePsc17(pscItems, pscDefinitions)), '');
  if (source.sourceNotice) output.push('Enrollment source review', source.sourceNotice, '');
  const clinicalResponsesBag = source.mergedBag;

  const shouldExcludeSummaryLine = (line) => {
    if (!line?.label || !hasValue(line?.value)) return true;
    if (isExampleValue(line?.value)) return true;
    const label = String(line.label);
    if (summaryExcludePattern.test(label)) return true;
    const key = String(line.key || '').toLowerCase();
    if (key && summaryExcludeKeyPattern.test(key)) return true;
    return false;
  };

  const pushClinicalLines = (lines) => {
    lines.forEach((line) => {
      if (shouldExcludeSummaryLine(line)) return;
      const label = String(line.label);
      output.push(`${label}: ${line.value}`);
    });
  };

  const orderedGuardian = buildAnswerLinesForScope({
    fields: getOrderedFieldsByScope(fields, 'guardian'),
    responses: guardianResponses,
    link,
    locale: formLocale
  });
  const orderedSubmission = buildAnswerLinesForScope({
    fields: getOrderedFieldsByScope(fields, 'submission'),
    responses: submissionResponses,
    link,
    locale: formLocale
  });
  const orderedClient = buildAnswerLinesForScope({
    fields: getOrderedFieldsByScope(fields, 'client'),
    responses: clientResponses,
    link,
    locale: formLocale
  }).filter((line) => !/^psc_\d+$/i.test(line.key || ''));

  const traumaQuestionPatterns = [
    /physical harm|abuse/i,
    /neglect|lack of appropriate care/i,
    /emotional harm|mistreatment|intimidation/i
  ];

  const traumaEntries = [];
  const seenTraumaQuestionKeys = new Set();
  for (const line of orderedClient) {
    if (shouldExcludeSummaryLine(line)) continue;
    const labelLower = String(line.label || '').toLowerCase();
    if (!traumaQuestionPatterns.some((p) => p.test(labelLower))) continue;
    if (!isYes(line.value)) continue;
    const k = String(line.key || '').trim();
    if (!k || seenTraumaQuestionKeys.has(k)) continue;
    seenTraumaQuestionKeys.add(k);
    traumaEntries.push({ key: k, label: String(line.label).trim() });
  }
  const traumaParentKeys = new Set(traumaEntries.map((e) => e.key));
  const traumaLabels = traumaEntries.map((e) => e.label);

  const clientScopeFields = getOrderedFieldsByScope(fields, 'client');
  const clientFieldOrder = new Map();
  clientScopeFields.forEach((f, i) => {
    if (f?.key) clientFieldOrder.set(String(f.key), i);
  });

  const showIfMerge = { ...submissionResponses, ...guardianResponses, ...clientResponses };

  const pushFollowUpsForScope = (scopeFields, scopeResponses, out, seenKeys) => {
    for (const field of scopeFields) {
      const parentKey = String(field?.showIf?.fieldKey || '').trim();
      if (!parentKey || !traumaParentKeys.has(parentKey)) continue;
      const fk = String(field.key || '').trim();
      if (!fk || traumaParentKeys.has(fk)) continue;
      if (/^psc_\d+$/i.test(fk)) continue;
      if (!isIntakeFieldVisibleWithShowIfContext(field, showIfMerge)) continue;
      const raw = scopeResponses?.[field.key];
      if (!hasValue(raw)) continue;
      const label = String(field?.label || field?.key || '').trim();
      const rendered = normalizeAnswerValue(raw);
      const lineObj = { key: fk, label, value: rendered };
      if (shouldExcludeSummaryLine(lineObj)) continue;
      if (!hasValue(rendered)) continue;
      if (seenKeys.has(fk)) continue;
      seenKeys.add(fk);
      out.push(lineObj);
    }
  };

  const collectTraumaFollowUpLines = () => {
    const out = [];
    const seenKeys = new Set();
    pushFollowUpsForScope(clientScopeFields, clientResponses, out, seenKeys);
    pushFollowUpsForScope(getOrderedFieldsByScope(fields, 'guardian'), guardianResponses, out, seenKeys);
    pushFollowUpsForScope(getOrderedFieldsByScope(fields, 'submission'), submissionResponses, out, seenKeys);
    return out;
  };

  const elaborationLabelPattern =
    /describe|explanation|details|elaborat|please explain|if you (answered|selected) yes|tell us more|additional information|more about|please provide/i;

  const collectHeuristicTraumaElaborationLines = () => {
    if (!traumaParentKeys.size) return [];
    const out = [];
    const seenKeys = new Set();
    const scanLines = (lines) => {
      for (const line of lines) {
        if (/^psc_\d+$/i.test(line.key || '')) continue;
        if (shouldExcludeSummaryLine(line)) continue;
        const fk = String(line.key || '').trim();
        if (!fk || traumaParentKeys.has(fk)) continue;
        if (!elaborationLabelPattern.test(String(line.label || ''))) continue;
        if (isYes(line.value)) continue;
        if (seenKeys.has(fk)) continue;
        seenKeys.add(fk);
        out.push({ key: fk, label: line.label, value: line.value });
      }
    };
    scanLines(orderedClient);
    scanLines(orderedGuardian);
    scanLines(orderedSubmission);
    return out;
  };

  let traumaFollowUpLines = collectTraumaFollowUpLines();
  for (const extra of collectHeuristicTraumaElaborationLines()) {
    if (traumaFollowUpLines.some((x) => x.key === extra.key)) continue;
    traumaFollowUpLines.push(extra);
  }
  traumaFollowUpLines.sort(
    (a, b) => (clientFieldOrder.get(a.key) ?? 9999) - (clientFieldOrder.get(b.key) ?? 9999)
  );

  const goalLines = [...orderedClient, ...orderedSubmission].filter((line) => {
    if (shouldExcludeSummaryLine(line)) return false;
    const label = String(line.label || '').toLowerCase();
    return label.includes('hope') && label.includes('gain');
  });

  const isTraumaLine = (line) => {
    const labelLower = String(line?.label || '').toLowerCase();
    return traumaQuestionPatterns.some((p) => p.test(labelLower));
  };
  const isGoalLine = (line) => {
    const label = String(line?.label || '').toLowerCase();
    return label.includes('hope') && label.includes('gain');
  };

  const generalClinicalLines = [];
  const seenGeneralClinicalKeys = new Set();
  const pushGeneralClinicalLine = (line) => {
    if (!line?.key || seenGeneralClinicalKeys.has(line.key)) return;
    if (/^psc_\d+$/i.test(line.key)) return;
    if (shouldExcludeSummaryLine(line)) return;
    if (isTraumaLine(line)) return;
    if (isGoalLine(line)) return;
    seenGeneralClinicalKeys.add(line.key);
    generalClinicalLines.push(line);
  };

  for (const line of orderedClient) pushGeneralClinicalLine(line);

  const interviewValues = mergeShowIfValues(
    submissionResponses,
    guardianResponses,
    clientResponses,
    childAgeFlags(clientResponses?.child_dob || clientPayload?.dob, clientResponses)
  );
  if (clinicalResponsesBag && typeof clinicalResponsesBag === 'object') {
    Object.assign(interviewValues, clinicalResponsesBag);
    for (const [key, raw] of Object.entries(clinicalResponsesBag)) {
      if (!hasValue(raw)) continue;
      const field = byKey.get(key);
      const label = String(
        field?.label || resolveIntakeFieldLabel(field, formLocale, link) || key
      ).trim();
      pushGeneralClinicalLine({ key, label, value: normalizeAnswerValue(raw) });
    }
  }

  const steps = parseLinkIntakeSteps(link);
  const childName = String(
    clientResponses?.child_preferred_name || clientPayload?.firstName || clientName || 'this client'
  ).trim() || 'this client';
  const interpolate = (text) => String(text || '')
    .replaceAll('{childName}', childName)
    .replaceAll('[Child Name]', childName);
  for (const stepDef of steps) {
    if (!['questions', 'clinical_questions'].includes(String(stepDef?.type || ''))) continue;
    const stepFields = Array.isArray(stepDef?.fields) ? stepDef.fields : [];
    for (const field of stepFields) {
      if (!field?.key || field.type === 'info') continue;
      if (!matchesShowIf(field.showIf, interviewValues)) continue;
      const raw = interviewValues[field.key];
      if (!hasValue(raw)) continue;
      const label = interpolate(
        resolveIntakeFieldLabel(field, formLocale, link) ||
        String(field.label || field.key || '').trim()
      );
      pushGeneralClinicalLine({
        key: field.key,
        label,
        value: formatAnswerForField(field, raw)
      });
    }
  }

  for (const [key, raw] of Object.entries(interviewValues)) {
    if (!key || key.startsWith('_')) continue;
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) continue;
    const field = byKey.get(key);
    if (!field || field.type === 'info') continue;
    const label = interpolate(
      resolveIntakeFieldLabel(field, formLocale, link) ||
      String(field.label || field.key || '').trim()
    );
    pushGeneralClinicalLine({
      key,
      label,
      value: formatAnswerForField(field, raw)
    });
  }

  if (traumaLabels.length) {
    output.push('Clinical History');
    output.push('----------------');
    output.push(`Trauma indicators endorsed: ${traumaLabels.join('; ')}.`);
    if (traumaFollowUpLines.length) {
      output.push('');
      output.push('Reported details:');
      traumaFollowUpLines.forEach((line) => {
        output.push(`- ${line.label}: ${line.value}`);
      });
    }
    output.push('');
  }
  if (goalLines.length) {
    output.push('Client Goals');
    output.push('------------');
    goalLines.forEach((line) => output.push(`${line.label}: ${line.value}`));
    output.push('');
  }

  if (generalClinicalLines.length) {
    output.push('Clinical Questionnaire');
    output.push('----------------------');
    pushClinicalLines(generalClinicalLines);
    output.push('');
  }

  const hasClinicalContent = pscItems.length
    || traumaLabels.length
    || goalLines.length
    || generalClinicalLines.length;
  if (!hasClinicalContent) {
    const roiClinical = buildSchoolRoiClinicalText(source.scopedData);
    if (roiClinical) {
      output.push(roiClinical);
    } else {
      output.push('No clinical responses captured.');
    }
  }

  return output.join('\n').trim();
};

const createIntakeTextDocuments = async ({
  clientId,
  clientRow,
  submissionId,
  link,
  intakeData,
  clientIndex,
  ipAddress,
  expiresAt,
  organizationId = null
}) => {
  if (!clientId || !intakeData) return;
  const agencyId = clientRow?.agency_id || link?.organization_id || null;
  const orgId =
    clientRow?.organization_id ||
    clientRow?.school_organization_id ||
    organizationId ||
    link?.organization_id ||
    null;
  const answersText = buildIntakeAnswersText({ link, intakeData, clientIndex });
  const summaryText = buildClinicalSummaryText({ link, intakeData, clientIndex, sourceContext: { targetClientId: clientId, clientIndex, trustedClientIndex: true } });
  const docsToCreate = [
    {
      text: answersText,
      filename: `intake-answers-client-${clientId}.txt`,
      title: 'Intake Responses',
      type: 'Intake Responses',
      auditKind: 'intake_answers'
    },
    {
      text: summaryText,
      filename: `intake-clinical-summary-client-${clientId}.txt`,
      title: 'Clinical Intake Summary',
      type: 'Clinical Summary',
      auditKind: 'clinical_summary'
    }
  ];

  for (const doc of docsToCreate) {
    if (!doc.text) continue;
    try {
      const storageResult = await StorageService.saveIntakeTextDocument({
        submissionId,
        clientId,
        fileBuffer: Buffer.from(doc.text, 'utf8'),
        filename: doc.filename
      });
      await attachSignedPdfToClient({
        clientId,
        link,
        clientRow,
        storagePath: storageResult.relativePath,
        originalName: doc.filename,
        documentTitle: doc.title,
        documentType: doc.type,
        mimeType: 'text/plain',
        intakeSubmissionId: submissionId,
        expiresAt: expiresAt || null,
        ipAddress: ipAddress || null,
        agencyIdOverride: agencyId,
        schoolOrganizationIdOverride: organizationId || orgId,
        auditMetadata: { submissionId, kind: doc.auditKind },
        callerLabel: 'public_intake_text_doc'
      });
    } catch (err) {
      // Storage upload itself failed — helper handles its own DB errors and
      // logs them, but a GCS failure happens before we even call the helper.
      console.error('createIntakeTextDocuments storage upload failed', {
        clientId,
        submissionId,
        filename: doc.filename,
        error: err?.message || err
      });
    }
  }
};

/**
 * Persist each "piece" of the intake packet (the answers PDF and, when
 * applicable, the registration confirmation PDF) as its own per-client PHI
 * document, independent of the combined bundle.
 *
 * Why this exists: the combined "Intake Packet (Signed)" merge + GCS upload
 * + UNIQUE storage_path PHI insert is fragile — when any link in that chain
 * fails, the answers and ticket disappear because they only ever lived inside
 * the bundle. Persisting each piece independently here means a parent's
 * answers and the registrant's ticket are guaranteed on the client's
 * Documentation tab even if the bundled packet save later fails.
 */
const createIntakePiecePdfDocuments = async ({
  clientId,
  clientRow,
  submissionId,
  link,
  intakeData,
  clientIndex = null,
  ticketPdf = null,
  ipAddress = null,
  expiresAt = null,
  organizationId = null
}) => {
  if (!clientId) return;

  const agencyId = clientRow?.agency_id || link?.organization_id || null;
  const orgId =
    clientRow?.organization_id ||
    clientRow?.school_organization_id ||
    organizationId ||
    link?.organization_id ||
    null;
  const schoolOrganizationId = orgId || agencyId;

  // 1) Per-child answers PDF — same renderer the bundle uses, scoped to this
  //    child so nothing from a sibling bleeds into the file.
  let answersPdf = null;
  try {
    answersPdf = await buildAnswersPdfBuffer({
      link,
      intakeData,
      clientIndex,
      submissionId,
      submission: null
    });
  } catch (err) {
    console.error('[publicIntake] piece: answers PDF build failed', {
      clientId,
      submissionId,
      clientIndex,
      error: err?.message || err
    });
    answersPdf = null;
  }

  if (answersPdf) {
    try {
      const storageResult = await StorageService.saveIntakePieceDocument({
        submissionId,
        clientId,
        fileBuffer: answersPdf,
        filename: `intake-answers-client-${clientId}.pdf`
      });
      await attachSignedPdfToClient({
        clientId,
        link: null,
        storagePath: storageResult.relativePath,
        originalName: 'Enrollment Responses (Answers).pdf',
        documentTitle: 'Enrollment Responses (Answers)',
        documentType: 'Intake Responses',
        intakeSubmissionId: submissionId,
        expiresAt: expiresAt || null,
        ipAddress: ipAddress || null,
        agencyIdOverride: agencyId,
        schoolOrganizationIdOverride: schoolOrganizationId,
        auditMetadata: { submissionId, kind: 'intake_answers_pdf' },
        callerLabel: 'public_intake_piece_answers'
      });
    } catch (err) {
      console.error('[publicIntake] piece: answers PDF storage upload failed', {
        clientId,
        submissionId,
        message: err?.message || String(err || '')
      });
    }
  }

  // 2) Registration confirmation ticket PDF (only present on registration
  //    flows). The same buffer is shared across siblings; we save a
  //    per-client copy so each child's Documentation tab shows it without
  //    colliding on storage_path.
  if (ticketPdf && Buffer.isBuffer(ticketPdf) && ticketPdf.length > 0) {
    try {
      const storageResult = await StorageService.saveIntakePieceDocument({
        submissionId,
        clientId,
        fileBuffer: ticketPdf,
        filename: `registration-confirmation-client-${clientId}.pdf`
      });
      await attachSignedPdfToClient({
        clientId,
        link: null,
        storagePath: storageResult.relativePath,
        originalName: 'Registration Confirmation.pdf',
        documentTitle: 'Registration Confirmation',
        documentType: 'Registration Confirmation',
        intakeSubmissionId: submissionId,
        expiresAt: expiresAt || null,
        ipAddress: ipAddress || null,
        agencyIdOverride: agencyId,
        schoolOrganizationIdOverride: schoolOrganizationId,
        auditMetadata: { submissionId, kind: 'registration_confirmation_pdf' },
        callerLabel: 'public_intake_piece_ticket'
      });
    } catch (err) {
      console.error('[publicIntake] piece: registration confirmation storage upload failed', {
        clientId,
        submissionId,
        message: err?.message || String(err || '')
      });
    }
  }
};

/**
 * Create the per-client "Intake Packet" PHI document row pointing at the
 * given storage path.
 *
 * IMPORTANT: `client_phi_documents.storage_path` has a UNIQUE constraint, so
 * the caller MUST pass a per-client storage path when there are multiple
 * children on a single submission. The previous behavior of passing the
 * combined-bundle path for every child caused silent failures for child 2+.
 *
 * Returns { ok: true, phiDoc } on success, or { ok: false, reason, error } on
 * failure so callers can decide whether to surface a banner / retry.
 */
const createIntakePacketDocument = async ({
  clientId,
  clientRow,
  submissionId,
  storagePath,
  ipAddress,
  expiresAt,
  link,
  organizationId = null
}) => attachSignedPdfToClient({
  clientId,
  link,
  clientRow,
  storagePath,
  originalName: 'Enrollment Packet (Signed)',
  documentTitle: 'Enrollment Packet',
  documentType: 'Intake Packet',
  intakeSubmissionId: submissionId,
  expiresAt: expiresAt || null,
  ipAddress: ipAddress || null,
  schoolOrganizationIdOverride: organizationId,
  auditMetadata: { submissionId, kind: 'intake_packet' },
  callerLabel: 'public_intake_packet'
});

export const approvePublicIntake = async (req, res, next) => {
  try {
    const publicKey = String(req.params.publicKey || '').trim();
    const { link } = await resolvePublicIntakeContext(publicKey);
    if (!link || !link.is_active) {
      return res.status(404).json({ error: { message: 'Intake link not found' } });
    }

    ActivityLogService.logActivity(
      {
        actionType: 'intake_approval',
        metadata: {
          intakeLinkId: link.id,
          scopeType: link.scope_type || null,
          organizationId: link.organization_id || null,
          programId: link.program_id || null,
          portalOrganizationId: req.body?.organizationId || null,
          approvalMode: req.body?.mode || 'staff_assisted',
          staffLastName: req.body?.staffLastName || null,
          clientFirstName: req.body?.clientFirstName || null
        }
      },
      req
    );

    return res.json({ success: true });
  } catch (error) {
    return next(error);
  }
};

const toOrgPayload = (org) => {
  if (!org) return null;
  return {
    id: org.id,
    name: org.name || null,
    official_name: org.official_name || null,
    organization_type: org.organization_type || null,
    logo_url: org.logo_url || null,
    logo_path: org.logo_path || null,
    slug: org.slug || null,
    portal_url: org.portal_url || null,
    custom_domain: org.custom_domain || null,
    phone_number: org.phone_number || null,
    phone_extension: org.phone_extension || null,
    support_team_email: org.support_team_email || null,
    onboarding_team_email: org.onboarding_team_email || null
  };
};

const toBooleanSafe = (value) => {
  if (value === true || value === 1) return true;
  const raw = String(value || '').trim().toLowerCase();
  return raw === '1' || raw === 'true' || raw === 'yes' || raw === 'on';
};

const findJobApplicationReferencesMin = (link) => {
  const steps = parseLinkIntakeSteps(link);
  const ref = steps.find((s) => String(s?.type || '').toLowerCase() === 'references');
  return Math.max(1, Number(ref?.minReferences || 3) || 3);
};

const validateJobApplicationSubmission = (link, ctx) => {
  const min = findJobApplicationReferencesMin(link);
  const waived = !!ctx.referencesWaived;
  const refs = Array.isArray(ctx.referencesJson) ? ctx.referencesJson : [];
  if (!waived) {
    const releaseSigned = !!ctx.referencesConsentJson?.referenceReleaseSigned || !!ctx.referenceReleaseSignature;
    if (!releaseSigned) {
      if (!ctx.referencesConsentJson?.digitalFormAtInterviewOrOffer) {
        return 'Please authorize digital reference forms in the Reference Release before continuing.';
      }
      if (!ctx.referencesConsentJson?.referenceContentWaiverAcknowledged) {
        return 'You must acknowledge the reference confidentiality statement before continuing.';
      }
    }
    const filled = refs.filter(
      (r) =>
        String(r?.name || '').trim()
        || String(r?.email || '').trim()
        || String(r?.phone || '').trim()
        || String(r?.organization || '').trim()
        || String(r?.relationship || '').trim()
    );
    if (filled.length < min) {
      return `Please provide at least ${min} professional references, or select the waiver option.`;
    }
    const firstMin = filled.slice(0, min);
    const emailOk = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(e || '').trim());
    for (const r of firstMin) {
      if (!emailOk(r?.email)) {
        return `A valid email is required for each of the first ${min} professional references.`;
      }
    }
  }
  return null;
};

async function sendJobApplicationReceivedEmail({
  agencyId,
  applicantUser,
  jobDescription,
  pdfBuffer,
  jobTitle,
  submissionId = null,
  jobDescriptionId = null
}) {
  try {
    const to = String(applicantUser?.email || applicantUser?.personal_email || '').trim();
    if (!to) {
      console.warn('[sendJobApplicationReceivedEmail] missing applicant email', { agencyId, submissionId });
      return;
    }
    const identity = await resolveJobApplicationSenderIdentity(agencyId);
    const agency = await Agency.findById(agencyId).catch(() => null);
    const title = String(jobTitle || 'your application').trim();
    const attachments = [];
    if (pdfBuffer) {
      attachments.push({
        filename: 'job-application-receipt.pdf',
        contentType: 'application/pdf',
        contentBase64: Buffer.from(pdfBuffer).toString('base64')
      });
    }
    const jdAttach = await buildJobDescriptionAttachmentForEmail(jobDescription, { agency });
    if (jdAttach) attachments.push(jdAttach);
    const jdPublicUrl = jobDescription?.id
      ? buildPublicJobDescriptionUrl(agency, jobDescription.id)
      : '';
    const name = `${String(applicantUser?.first_name || '').trim()} ${String(applicantUser?.last_name || '').trim()}`.trim() || 'Hello';
    const subject = `Application received — ${title}`;
    const fromDisplay = peopleOperationsFromDisplayName(agency || {});
    const hasAttachments = attachments.length > 0;
    const text = [
      `Hi ${name},`,
      '',
      'Thank you for applying. This message confirms we received your application materials.',
      '',
      jobDescription?.title ? `Role: ${jobDescription.title}` : '',
      jdPublicUrl ? `Job description: ${jdPublicUrl}` : '',
      '',
      hasAttachments
        ? 'This email includes your job application receipt and job description materials as attachments.'
        : ''
    ]
      .filter(Boolean)
      .join('\n');
    const html = `<div style="font-family: Arial, sans-serif; line-height: 1.5; color:#111;">
      <p>Hi ${name},</p>
      <p>Thank you for applying. We received your application materials.</p>
      ${jobDescription?.title ? `<p><strong>Role:</strong> ${String(jobDescription.title).replace(/</g, '')}</p>` : ''}
      ${jdPublicUrl ? `<p><strong>Job description:</strong> <a href="${jdPublicUrl}">${jdPublicUrl}</a></p>` : ''}
      ${hasAttachments ? '<p style="color:#555;font-size:14px;">Your job application receipt is attached for your records.</p>' : ''}
    </div>`;

    // @example.com / demo applicants are rewritten to testing@itsco.health by the
    // shared outbound redirect and should appear as Sent in automation.
    if (identity?.id) {
      await sendEmailFromIdentity({
        senderIdentityId: identity.id,
        to,
        subject,
        text,
        html,
        attachments: hasAttachments ? attachments : null,
        source: 'auto',
        userId: applicantUser?.id || null,
        templateType: 'job_applications',
        intakeSubmissionId: submissionId || null,
        jobDescriptionId: jobDescriptionId || jobDescription?.id || null,
        fromDisplayNameOverride: fromDisplay,
        replyToOverride: String(identity.reply_to || identity.from_email || '').trim() || null
      });
      return;
    }

    // No People Ops identity configured — still deliver demo/@example mail to testing.
    if (!EmailService.isConfigured()) {
      console.warn('[sendJobApplicationReceivedEmail] no sender identity and email not configured', {
        agencyId,
        to
      });
      try {
        const { default: CommunicationLoggingService } = await import('../services/communicationLogging.service.js');
        const { default: UserCommunication } = await import('../models/UserCommunication.model.js');
        const row = await CommunicationLoggingService.logGeneratedCommunication({
          userId: applicantUser?.id || null,
          agencyId: agencyId || null,
          templateType: 'job_applications',
          subject,
          body: html || text || '',
          channel: 'email',
          recipientAddress: to,
          metadata: {
            reason: 'no_sender_identity_and_email_not_configured',
            jobDescriptionId: jobDescriptionId || jobDescription?.id || null,
            intakeSubmissionId: submissionId || null
          }
        });
        if (row?.id) {
          await UserCommunication.updateDeliveryStatus(
            row.id,
            'failed',
            null,
            null,
            'No People Operations sender identity configured for this tenant, and outbound email is not configured.'
          );
        }
      } catch (logErr) {
        console.warn('[sendJobApplicationReceivedEmail] failed to log missing-identity row', logErr?.message || logErr);
      }
      return;
    }
    await EmailService.sendEmail({
      to,
      subject,
      text,
      html,
      fromName: fromDisplay,
      fromAddress:
        process.env.GOOGLE_WORKSPACE_FROM_ADDRESS
        || process.env.GOOGLE_WORKSPACE_DEFAULT_FROM
        || null,
      replyTo: process.env.GOOGLE_WORKSPACE_REPLY_TO || null,
      attachments: hasAttachments ? attachments : null,
      source: 'auto',
      agencyId,
      userId: applicantUser?.id || null,
      templateType: 'job_applications',
      // Prefer not treating demo redirects as "fallback approval" — EmailService
      // already bypasses approval when rewriting to the testing inbox.
      usedFallbackSender: false
    });
  } catch (e) {
    console.warn('[sendJobApplicationReceivedEmail] failed', e?.message || e);
    try {
      const to = String(applicantUser?.email || applicantUser?.personal_email || '').trim();
      const { default: CommunicationLoggingService } = await import('../services/communicationLogging.service.js');
      const { default: UserCommunication } = await import('../models/UserCommunication.model.js');
      const row = await CommunicationLoggingService.logGeneratedCommunication({
        userId: applicantUser?.id || null,
        agencyId: agencyId || null,
        templateType: 'job_applications',
        subject: `Application received — ${String(jobTitle || 'your application').trim()}`,
        body: String(e?.message || e || 'send failed'),
        channel: 'email',
        recipientAddress: to || null,
        metadata: {
          reason: 'send_exception',
          error: String(e?.message || e),
          jobDescriptionId: jobDescriptionId || jobDescription?.id || null,
          intakeSubmissionId: submissionId || null
        }
      });
      if (row?.id) {
        await UserCommunication.updateDeliveryStatus(
          row.id,
          'failed',
          null,
          null,
          String(e?.message || e).slice(0, 500)
        );
      }
    } catch {
      /* best-effort visibility in Automation */
    }
  }
}

const parseJobApplicationContext = (intakeData, link = null) => {
  const submission = intakeData?.responses?.submission && typeof intakeData.responses.submission === 'object'
    ? intakeData.responses.submission
    : {};
  const uploadTextByStep = submission?.uploadTextByStep && typeof submission.uploadTextByStep === 'object'
    ? submission.uploadTextByStep
    : {};
  const intakeSteps = Array.isArray(link?.intake_steps) ? link.intake_steps : [];
  const findUploadTextByLabel = (matcher) => {
    const rx = matcher instanceof RegExp ? matcher : null;
    if (!rx) return null;
    for (const [stepId, value] of Object.entries(uploadTextByStep)) {
      if (value === null || value === undefined) continue;
      const step = intakeSteps.find((s) => String(s?.id || '') === String(stepId || ''));
      const label = String(step?.label || '').trim().toLowerCase();
      if (!rx.test(label)) continue;
      const text = String(value || '').trim();
      if (text) return text;
    }
    return null;
  };
  const coverLetterTextRaw =
    intakeData?.coverLetterText
    ?? submission.coverLetterText
    ?? findUploadTextByLabel(/cover/)
    ?? null;
  const coverLetterText = coverLetterTextRaw !== null && coverLetterTextRaw !== undefined
    ? String(coverLetterTextRaw || '').trim().slice(0, 20000) || null
    : null;
  const resumeTextRaw =
    intakeData?.resumeText
    ?? submission.resumeText
    ?? findUploadTextByLabel(/resume|cv/)
    ?? null;
  const resumeText = resumeTextRaw !== null && resumeTextRaw !== undefined
    ? String(resumeTextRaw || '').trim().slice(0, 40000) || null
    : null;
  const referencesRaw = intakeData?.referencesJson ?? submission.references ?? submission.professionalReferences ?? null;
  const referencesJson = Array.isArray(referencesRaw) ? referencesRaw.slice(0, 20) : null;
  const fluentLanguagesRaw =
    intakeData?.fluentLanguages
    ?? submission.fluentLanguages
    ?? submission.languagesSpoken
    ?? null;
  const fluentLanguagesJson = Array.isArray(fluentLanguagesRaw)
    ? fluentLanguagesRaw.map((v) => String(v || '').trim()).filter(Boolean).slice(0, 30)
    : [];
  const jobAcknowledged = toBooleanSafe(
    intakeData?.jobDescriptionAcknowledged
      ?? submission.jobDescriptionAcknowledged
      ?? submission.jobAcknowledged
      ?? false
  );
  const referencesWaived = toBooleanSafe(intakeData?.referencesWaived ?? submission.referencesWaived ?? false);
  const referencesConsentJson = applicationReferenceConsent(intakeData);
  const profileIn = (intakeData?.applicantProfile && typeof intakeData.applicantProfile === 'object')
    ? intakeData.applicantProfile
    : ((submission.applicantProfile && typeof submission.applicantProfile === 'object') ? submission.applicantProfile : {});
  const independentlyRaw = profileIn.independentlyCredentialed ?? profileIn.independently_credentialed;
  const applicantProfile = {
    credential: String(profileIn.credential || '').trim().slice(0, 255) || null,
    licenseNumber: String(profileIn.licenseNumber || profileIn.license_number || '').trim().slice(0, 120) || null,
    bestTimeToContact: String(profileIn.bestTimeToContact || profileIn.best_time_to_contact || '').trim().slice(0, 255) || null,
    interviewAvailability: String(profileIn.interviewAvailability || profileIn.interview_availability || '').trim().slice(0, 4000) || null,
    independentlyCredentialed: independentlyRaw === true || independentlyRaw === 1 || independentlyRaw === '1'
      ? true
      : independentlyRaw === false || independentlyRaw === 0 || independentlyRaw === '0'
        ? false
        : null,
    groupPracticeInsurances: String(profileIn.groupPracticeInsurances || profileIn.group_practice_insurances || '').trim().slice(0, 4000) || null,
    willingToSupervise: toBooleanSafe(profileIn.willingToSupervise ?? profileIn.willing_to_supervise)
  };
  const referenceReleaseSignature = String(
    intakeData?.referenceReleaseSignature || submission.referenceReleaseSignature || ''
  ).trim() || null;
  return {
    coverLetterText,
    resumeText,
    referencesJson,
    fluentLanguagesJson,
    jobAcknowledged,
    referencesWaived,
    referencesConsentJson,
    applicantProfile,
    referenceReleaseSignature
  };
};

export const listPublicCareers = async (req, res, next) => {
  try {
    const agencySlug = String(req.params?.agencySlug || '').trim().toLowerCase();
    if (!agencySlug) {
      return res.status(400).json({ error: { message: 'agencySlug is required' } });
    }
    const agency = await Agency.findBySlug(agencySlug);
    if (!agency?.id) {
      return res.status(404).json({ error: { message: 'Agency not found' } });
    }
    assertPlotlineCareersPublished(agency);
    const agencyCareersPage = sanitizeApplicationPageJson(agency.careers_page_json) || null;

    const cityFilter = String(req.query?.city || '').trim().toLowerCase();
    const stateFilter = String(req.query?.state || '').trim().toLowerCase();
    const educationFilter = String(req.query?.educationLevel || '').trim().toLowerCase();

    let rows;
    try {
      const exec = await pool.execute(
        `SELECT
          hjd.id,
          hjd.title,
          hjd.description_text,
          hjd.description_sections_json,
          hjd.posted_date,
          hjd.application_deadline,
          hjd.city,
          hjd.state,
          hjd.schedule_text,
          hjd.credential_mode,
          hjd.education_level,
          hjd.role_type,
          hjd.is_featured,
          hjd.tags_json,
          hjd.application_page_json,
          hjd.storage_path,
          hjd.original_name,
          hjd.created_at,
          il.public_key
        FROM hiring_job_descriptions hjd
        LEFT JOIN intake_links il
          ON il.job_description_id = hjd.id
         AND il.form_type = 'job_application'
         AND il.is_active = 1
        WHERE hjd.agency_id = ?
          AND hjd.is_active = 1
          AND (hjd.publish_at IS NULL OR hjd.publish_at <= UTC_TIMESTAMP())
          AND (hjd.unpublish_at IS NULL OR hjd.unpublish_at > UTC_TIMESTAMP())
        ORDER BY hjd.is_featured DESC, hjd.updated_at DESC, hjd.id DESC`,
        [agency.id]
      );
      rows = exec[0];
    } catch (e) {
      if (e?.code !== 'ER_BAD_FIELD_ERROR') throw e;
      const exec = await pool.execute(
        `SELECT
          hjd.id,
          hjd.title,
          hjd.description_text,
          hjd.description_sections_json,
          hjd.posted_date,
          hjd.application_deadline,
          hjd.city,
          hjd.state,
          hjd.education_level,
          hjd.role_type,
          hjd.is_featured,
          hjd.tags_json,
          hjd.application_page_json,
          hjd.storage_path,
          hjd.original_name,
          hjd.created_at,
          il.public_key
        FROM hiring_job_descriptions hjd
        LEFT JOIN intake_links il
          ON il.job_description_id = hjd.id
         AND il.form_type = 'job_application'
         AND il.is_active = 1
        WHERE hjd.agency_id = ?
          AND hjd.is_active = 1
        ORDER BY hjd.is_featured DESC, hjd.updated_at DESC, hjd.id DESC`,
        [agency.id]
      );
      rows = exec[0];
    }

    const parseTags = (raw) => {
      try {
        const t = typeof raw === 'string' ? JSON.parse(raw) : (raw || []);
        return Array.isArray(t) ? t.map((s) => String(s || '').trim()).filter(Boolean) : [];
      } catch { return []; }
    };

    const jobs = (rows || [])
      .filter((r) => !!r?.public_key)
      .filter((r) => (cityFilter ? String(r.city || '').trim().toLowerCase() === cityFilter : true))
      .filter((r) => (stateFilter ? String(r.state || '').trim().toLowerCase() === stateFilter : true))
      .filter((r) => (educationFilter ? String(r.education_level || '').trim().toLowerCase() === educationFilter : true))
      .map((r) => {
        const jobAppPage = sanitizeApplicationPageJson(r.application_page_json);
        const iconUrl = String(jobAppPage?.iconUrl || '').trim() || null;
        return {
          jobId: Number(r.id),
          title: String(r.title || '').trim(),
          descriptionText: String(r.description_text || '').trim() || null,
          descriptionSections: parseJobDescriptionSections(r.description_sections_json),
          postedDate: r.posted_date || null,
          applicationDeadline: r.application_deadline || null,
          city: String(r.city || '').trim() || null,
          state: String(r.state || '').trim() || null,
          scheduleText: String(r.schedule_text || '').trim() || null,
          credentialMode: ['expected', 'mandatory'].includes(String(r.credential_mode || '').trim().toLowerCase())
            ? String(r.credential_mode).trim().toLowerCase()
            : 'none',
          educationLevel: String(r.education_level || '').trim() || null,
          roleType: String(r.role_type || '').trim() || null,
          isFeatured: Number(r.is_featured) === 1,
          tags: parseTags(r.tags_json),
          iconUrl,
          applicationPage: mergeApplicationPageJson(agencyCareersPage, r.application_page_json),
          jobDescriptionFileUrl: null,
          jobDescriptionFileName: String(r.original_name || '').trim() || null,
          postedAt: r.created_at || null,
          applicationPublicKey: String(r.public_key || '').trim()
        };
      });
    for (const job of jobs) {
      const source = (rows || []).find((r) => Number(r.id) === Number(job.jobId));
      const storagePath = String(source?.storage_path || '').trim();
      // Prefer structured sections on the careers page; uploaded PDF only as fallback.
      if (!storagePath || job.descriptionSections) continue;
      try {
        job.jobDescriptionFileUrl = await StorageService.getSignedUrl(storagePath, 30);
      } catch {
        job.jobDescriptionFileUrl = null;
      }
    }

    return res.json({
      agency: {
        id: agency.id,
        slug: agency.slug || null,
        name: agency.name || null,
        officialName: agency.official_name || null,
        logoUrl: agency.logo_url || null,
        careersPage: agencyCareersPage,
        plotlineOnly: parseJsonObjectSafe(agency.feature_flags)?.plotlineOnly === true,
        plotlineBrand: (()=>{const theme=parseJsonObjectSafe(agency.theme_settings);return theme?.plotlineBrand||null;})()
      },
      jobs
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * Permanent public job description page (readable even when the posting is closed).
 * GET /public-intake/careers/:agencySlug/jobs/:jobId
 * Also supports host-implied slug via query omit — use careers/jobs/:jobId with agency from job row.
 */
export const getPublicJobDescription = async (req, res, next) => {
  try {
    const agencySlug = String(req.params?.agencySlug || '').trim().toLowerCase() || null;
    const jobId = Number(req.params?.jobId || 0);
    const payload = await getPublicJobDescriptionPayload({ agencySlug, jobId });
    return res.json(payload);
  } catch (error) {
    if (error?.status) {
      return res.status(error.status).json({ error: { message: error.message } });
    }
    return next(error);
  }
};

const isLocalRecaptchaBypassRequest = (req) => {
  return isLocalCaptchaDevelopmentRequest(req, config.nodeEnv);
};

const notifyUnassignedDocuments = async ({ link, submission, docCount }) => {
  if (!link || !submission || !docCount || docCount < 1) return;
  try {
    const { agency } = await resolveIntakeOrgContext(link);
    const agencyId = agency?.id || link?.organization_id || null;
    if (!agencyId) return;
    const signerName = String(submission?.signer_name || '').trim() || 'Someone';
    const formTitle = String(link?.title || '').trim() || 'Public form';
    const isMedicalRecords = String(link?.form_type || '').toLowerCase() === 'medical_records_request';

    if (isMedicalRecords) {
      await Notification.create({
        type: 'medical_records_release_submitted',
        severity: 'critical',
        title: 'Medical Records Release Submitted',
        message: `${formTitle}: ${signerName} submitted a medical records release. View in Submitted Documents.`,
        audienceJson: {
          admin: true,
          clinicalPracticeAssistant: false,
          supervisor: false,
          provider: false
        },
        userId: null,
        agencyId,
        relatedEntityType: 'intake_submission',
        relatedEntityId: submission.id,
        actorUserId: null
      });
    } else {
      await Notification.create({
        type: 'unassigned_document_submitted',
        severity: 'info',
        title: 'New unassigned document(s)',
        message: `${formTitle}: ${signerName} submitted ${docCount} document(s). Assign to a client in Unassigned Documents.`,
        audienceJson: {
          admin: true,
          clinicalPracticeAssistant: false,
          supervisor: false,
          provider: false
        },
        userId: null,
        agencyId,
        relatedEntityType: 'intake_submission',
        relatedEntityId: submission.id,
        actorUserId: null
      });
    }
  } catch {
    // best-effort; do not block submission
  }
};

const resolveIntakeOrgContext = async (link, { issuedRoiLink = null, boundClient = null } = {}) => {
  if (!link) return { organization: null, agency: null };

  const scope = String(link.scope_type || 'agency');
  const isSmartRoi = String(link.form_type || '').trim().toLowerCase() === 'smart_school_roi';
  const smartSchoolOrgId = isSmartRoi
    ? (
        Number(issuedRoiLink?.school_organization_id || 0)
        || Number(boundClient?.organization_id || 0)
        || Number(boundClient?.school_organization_id || 0)
        || Number(link.organization_id || 0)
      )
    : 0;
  const orgId = isSmartRoi
    ? (smartSchoolOrgId || null)
    : (link.organization_id ? parseInt(link.organization_id, 10) : null);
  let organization = null;
  let agency = null;

  if (orgId) {
    organization = await Agency.findById(orgId);
  }

  if (scope === 'agency') {
    agency = organization;
    if (!agency && link.created_by_user_id) {
      try {
        const agencies = await User.getAgencies(link.created_by_user_id);
        agency = agencies.find((a) => String(a.organization_type || 'agency') === 'agency') || agencies[0] || null;
      } catch {
        agency = null;
      }
    }
    return { organization, agency };
  }

  let agencyId = isClientUpdatePacket(link) ? Number(boundClient?.agency_id) || null : null;
  if (orgId && !agencyId) {
    if (scope === 'school') {
      agencyId = await AgencySchool.getActiveAgencyIdForSchool(orgId);
    }
    if (!agencyId) {
      agencyId = await OrganizationAffiliation.getActiveAgencyIdForOrganization(orgId);
    }
  }
  if (agencyId) {
    agency = await Agency.findById(agencyId);
  }
  return { organization, agency };
};

const resolveRetentionPolicy = async (_link) => {
  // Packets, signed documents, and attached PHI are never auto-deleted.
  return { mode: 'never', days: null };
};

const buildRetentionExpiresAt = ({ policy, submittedAt }) => {
  if (!policy || policy.mode === 'never') return null;
  const days = Number.isFinite(Number(policy.days)) ? Number(policy.days) : null;
  if (!days || days <= 0) return null;
  const clamped = Math.max(1, Math.min(3650, Math.round(days)));
  const base = submittedAt ? new Date(submittedAt) : new Date();
  const expires = new Date(base.getTime());
  expires.setDate(expires.getDate() + clamped);
  return expires;
};

const collectAllowedTemplateIds = (link) => {
  const allowedIds = Array.isArray(link.allowed_document_template_ids)
    ? link.allowed_document_template_ids
    : [];

  // Also include Spanish-mapped template IDs so Spanish PDFs load on the public intake.
  const translationMap = link.document_translation_map && typeof link.document_translation_map === 'object'
    ? link.document_translation_map
    : {};
  const spanishIds = Object.values(translationMap)
    .map(Number)
    .filter((id) => Number.isFinite(id) && id > 0 && !allowedIds.includes(id));

  return [...allowedIds, ...spanishIds];
};

const loadAllowedTemplates = async (link, { includeHtml = true } = {}) => {
  const allIds = collectAllowedTemplateIds(link);
  if (!allIds.length) return [];
  if (!includeHtml) {
    return DocumentTemplate.findActiveByIdsLite(allIds);
  }
  const loaded = await Promise.all(allIds.map((id) => DocumentTemplate.findById(id)));
  return loaded.filter((t) => t && t.is_active);
};

const hydrateEmptyOfficeQuestionnaireSteps = (steps, link = null) => (
  hydrateOfficeQuestionnaireSteps(steps, { isOffice: linkLooksLikeOfficeIntake(link), enrollmentChannel: link?.master_channel, locale: link?.language_code || 'en' })
);

const applyOfficeMasterReadOnly = async (link, agency) => {
  if(isClientUpdatePacket(link) || isCoachingIntakeLink(link))return link;
  if (
    String(link?.scope_type || '').toLowerCase() !== 'agency'
    || String(link?.form_type || 'intake').toLowerCase() !== 'intake'
    || Number(link?.inherits_office_master || 0) !== 1
  ) {
    return link;
  }
  const agencyIdForOffice = Number(link.organization_id || agency?.id || 0);
  if (!agencyIdForOffice) return link;
  const master = await AgencyOfficeIntakeMaster.findByAgencyLanguage(
    agencyIdForOffice,
    link.language_code || 'en'
  );
  if (!master) return link;
  const inherited = await AgencyOfficeIntakeMaster.applyMasterToLink(link, { agencyId: agencyIdForOffice });
  const rewriteSex = (steps) => hydrateEmptyOfficeQuestionnaireSteps(steps, link).map((step) => {
    const fields = Array.isArray(step?.fields) ? step.fields : [];
    if (!fields.length) return step;
    return {
      ...step,
      fields: fields.map((field) => {
        const key = String(field?.key || '').trim().toLowerCase();
        if (key === 'gender' || key === 'child_gender') {
          return {
            ...field,
            key: key === 'child_gender' ? 'child_sex' : 'sex',
            label: 'Sex',
            options: [
              { value: 'female', label: 'Female' },
              { value: 'male', label: 'Male' }
            ]
          };
        }
        if (key === 'gender_self_describe' || key === 'child_gender_self_describe') {
          return {
            ...field,
            key: key.startsWith('child_') ? 'child_preferred_called' : 'preferred_called',
            label: key.startsWith('child_')
              ? 'If they want to be called something different, write it here'
              : 'If you want to be called something different, write it here',
            required: false,
            optional: true,
            showIf: null
          };
        }
        return field;
      })
    };
  });
  return {
    ...inherited,
    intake_steps: rewriteSex(inherited.intake_steps),
    intake_fields: inherited.intake_fields,
    master_form_version: inherited.master_form_version || master.version,
    master_form_id: inherited.master_form_id || master.id,
    title: inherited.title || link.title || master.title
  };
};

const applyChannelMasterReadOnly = async (link, agency) => {
  if(isClientUpdatePacket(link))return link;
  const channel = String(link?.master_channel || '').toLowerCase();
  const formType = String(link?.form_type || 'intake').toLowerCase();
  const tutoringByTerm = formType === 'assessment' || formType === 'evaluation';
  if (channel !== 'tutoring' && !tutoringByTerm) return link;
  if (String(link?.scope_type || '').toLowerCase() !== 'agency') return link;
  const agencyId = Number(link.organization_id || agency?.id || 0);
  if (!agencyId) return link;
  return AgencyChannelIntakeMaster.applyMasterToLink(
    { ...link, master_channel: 'tutoring' },
    { agencyId }
  );
};

const applyAgencyMastersReadOnly = async (link, agency) => {
  const withOffice = await applyOfficeMasterReadOnly(link, agency);
  const withChannel = await applyChannelMasterReadOnly(withOffice, agency);
  return withOfficeReferralSource(withChannel, agency);
};

const INTAKE_STEP_VISIBILITY = new Set(['always', 'new_client_only', 'existing_client_only']);

const extractRegistrationClientMatchFromIntakeData = (intakeData) => {
  if (!intakeData || typeof intakeData !== 'object') return '';
  const r = intakeData.responses;
  if (r?.submission && typeof r.submission === 'object') {
    return r.submission.registration_client_match;
  }
  if (intakeData.submission && typeof intakeData.submission === 'object') {
    return intakeData.submission.registration_client_match;
  }
  return '';
};

const isIntakeStepVisibleForClientMatch = (step, registrationClientMatch, link) => {
  if (!linkSupportsPublicRegistrationFeatures(link)) return true;
  // Missing / blank / unknown visibility → same as always (existing intakes without this field keep full flow).
  const vis = (String(step?.visibility ?? '').trim().toLowerCase() || 'always');
  if (!INTAKE_STEP_VISIBILITY.has(vis) || vis === 'always') return true;
  const match = String(registrationClientMatch || '').trim().toLowerCase();
  const isExisting = match === 'existing';
  if (vis === 'new_client_only') return !isExisting;
  if (vis === 'existing_client_only') return isExisting;
  return true;
};

/** Document templates the signer must have completed for this submission (matches public flowSteps documents). */
export const filterPacketDocumentTemplates = (link, allAllowedTemplates, intakeData) => {
  const steps = Array.isArray(link?.intake_steps) ? link.intake_steps : [];
  const byId = new Map((allAllowedTemplates || []).filter(Boolean).map((t) => [Number(t.id), t]));
  if (!steps.length) {
    return (allAllowedTemplates || []).slice();
  }
  const match = extractRegistrationClientMatchFromIntakeData(intakeData);
  const ordered = [];
  const seen = new Set();
  for (const step of steps) {
    if (String(step?.type || '').trim().toLowerCase() !== 'document') continue;
    if (!isIntakeStepVisibleForClientMatch(step, match, link)) continue;
    const tid = Number(step.templateId ?? step.template_id ?? step.template?.id);
    if (!Number.isFinite(tid) || tid <= 0 || !byId.has(tid)) continue;
    if (seen.has(tid)) continue;
    const template = byId.get(tid);
    const title = step?.title || step?.label || step?.name || template?.name || '';
    if (!shouldKeepLegacyPacketDocument({ title, link, intakeData, step })) continue;
    seen.add(tid);
    ordered.push(template);
  }
  return ordered;
};

const loadTemplateById = async (link, templateId) => {
  const allowedIds = Array.isArray(link.allowed_document_template_ids)
    ? link.allowed_document_template_ids
    : [];

  // Also permit Spanish-mapped template IDs so preview/sign works when locale is Español.
  const translationMap = link.document_translation_map && typeof link.document_translation_map === 'object'
    ? link.document_translation_map
    : {};
  const spanishIds = Object.values(translationMap).map(Number).filter((id) => Number.isFinite(id) && id > 0);

  const isAllowed = allowedIds.includes(templateId) || spanishIds.includes(Number(templateId));
  if (!isAllowed) return null;
  const template = await DocumentTemplate.findById(templateId);
  if (!template || !template.is_active) return null;
  return template;
};

const hasProgrammedSchoolRoiStep = (link) => {
  const steps = Array.isArray(link?.intake_steps) ? link.intake_steps : [];
  return steps.some((step) => String(step?.type || '').trim().toLowerCase() === 'school_roi');
};

const applySmartRoiPayloadFallback = (body) => {
  if (!body || typeof body !== 'object') return;
  const smartRoi = body?.intakeData?.smartSchoolRoi;
  if (!smartRoi || typeof smartRoi !== 'object') return;

  const signer = smartRoi?.signer && typeof smartRoi.signer === 'object' ? smartRoi.signer : {};
  const guardian = body.guardian && typeof body.guardian === 'object' ? body.guardian : {};

  const fallbackFirst = String(signer.firstName || '').trim();
  const fallbackLast = String(signer.lastName || '').trim();
  const fallbackEmail = String(signer.email || '').trim();
  const fallbackPhone = String(signer.phone || '').trim();
  const fallbackRelationship = String(signer.relationship || '').trim();

  body.guardian = {
    ...guardian,
    firstName: String(guardian.firstName || '').trim() || fallbackFirst || '',
    lastName: String(guardian.lastName || '').trim() || fallbackLast || '',
    email: String(guardian.email || '').trim() || fallbackEmail || '',
    phone: String(guardian.phone || '').trim() || fallbackPhone || '',
    relationship: String(guardian.relationship || '').trim() || fallbackRelationship || ''
  };

  const fallbackClientFullName = String(smartRoi.clientFullName || '').trim();
  if (!fallbackClientFullName) return;

  if (Array.isArray(body.clients) && body.clients.length > 0) {
    const first = body.clients[0] && typeof body.clients[0] === 'object' ? body.clients[0] : {};
    const existingFullName = String(first.fullName || '').trim();
    if (!existingFullName) body.clients[0] = { ...first, fullName: fallbackClientFullName };
    return;
  }

  if (body.client && typeof body.client === 'object') {
    const existingFullName = String(body.client.fullName || '').trim();
    if (!existingFullName) body.client = { ...body.client, fullName: fallbackClientFullName };
    return;
  }

  body.clients = [{ fullName: fallbackClientFullName }];
};

const resolveSmartSchoolRoiTemplate = async ({ roiContext, templates }) => {
  // 1. Direct match against allowed templates
  let selectedTemplate = Array.isArray(templates)
    ? templates.find((template) => Number(template?.id || 0) === Number(roiContext?.documentTemplate?.id || 0))
    : null;

  // 2. If roiContext references a specific template not in the allowed set, load it directly
  if (!selectedTemplate && roiContext?.documentTemplate?.id) {
    try {
      const directTemplate = await DocumentTemplate.findById(Number(roiContext.documentTemplate.id));
      if (directTemplate?.is_active) {
        selectedTemplate = directTemplate;
      }
    } catch {
      // fall through to global search
    }
  }

  // 3. Global fallback: search all ROI-type templates, preferring same-school scope
  if (!selectedTemplate) {
    const schoolOrgId = Number(roiContext?.school?.id || 0) || null;
    const schoolRoiTemplatesResult = await DocumentTemplate.findAll({
      documentType: ['smart_school_roi', 'school_roi', 'school'],
      isActive: true,
      includeArchived: false,
      limit: 200,
      offset: 0
    });
    const schoolRoiTemplates = Array.isArray(schoolRoiTemplatesResult?.data) ? schoolRoiTemplatesResult.data : [];
    const priorityByType = { smart_school_roi: 0, school_roi: 1, school: 2 };
    const scored = schoolRoiTemplates
      .map((template) => {
        const type = String(template?.document_type || '').trim().toLowerCase();
        const orgId = Number(template?.organization_id || 0) || null;
        const name = String(template?.name || '').toLowerCase();
        const scopeScore = orgId && schoolOrgId && orgId === schoolOrgId ? 0 : (orgId ? 2 : 1);
        const typeScore = Number.isFinite(priorityByType[type]) ? priorityByType[type] : 99;
        const disclosurePenalty = (
          name.includes('disclosure')
          && type === 'school'
          && !name.includes('release of information')
        ) ? 50 : 0;
        return { template, score: scopeScore * 100 + typeScore + disclosurePenalty };
      })
      .sort((a, b) => a.score - b.score);
    selectedTemplate = scored[0]?.template || null;
  }
  return selectedTemplate || null;
};

export const getPublicIntakeLink = async (req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    const publicKey = String(req.params.publicKey || '').trim();
    const resolved = await resolvePublicIntakeContext(publicKey);
    let link = resolved.link;
    const issuedRoiLink = resolved.issuedRoiLink;
    const boundClient = resolved.boundClient;
    if (!link) {
      return res.status(404).json({ error: { message: 'Intake link not found' } });
    }
    if (!link.is_active && !issuedRoiLink) {
      return res.status(404).json({ error: { message: 'This link is no longer active. Please contact the school for a new link.' } });
    }

    const [loadedTemplates, orgContext] = await Promise.all([
      loadAllowedTemplates(link, { includeHtml: false }),
      resolveIntakeOrgContext(link, { issuedRoiLink, boundClient })
    ]);
    let templates = loadedTemplates;
    let { organization, agency } = orgContext;
    let jobDescription = null;
    if (String(link?.form_type || '').trim().toLowerCase() === 'job_application' && Number(link?.job_description_id || 0) > 0) {
      const jd = await HiringJobDescription.findById(link.job_description_id);
      if (jd && Number(jd.is_active) === 1) {
        let fileUrl = null;
        const storagePath = String(jd.storage_path || '').trim();
        if (storagePath) {
          try {
            fileUrl = await StorageService.getSignedUrl(storagePath, 10);
          } catch {
            fileUrl = null;
          }
        }
        jobDescription = {
          id: Number(jd.id),
          title: String(jd.title || '').trim() || null,
          descriptionText: String(jd.description_text || '').trim() || null,
          descriptionSections: parseJobDescriptionSections(jd.description_sections_json),
          applicationDeadline: jd.application_deadline || null,
          city: String(jd.city || '').trim() || null,
          state: String(jd.state || '').trim() || null,
          scheduleText: String(jd.schedule_text || '').trim() || null,
          credentialMode: ['expected', 'mandatory'].includes(String(jd.credential_mode || '').trim().toLowerCase())
            ? String(jd.credential_mode).trim().toLowerCase()
            : 'none',
          educationLevel: String(jd.education_level || '').trim() || null,
          roleType: String(jd.role_type || '').trim() || null,
          applicationPage: sanitizeApplicationPageJson(jd.application_page_json),
          fileUrl,
          fileName: String(jd.original_name || '').trim() || null
        };
      }
    }
    // Live-inherit agency school digital form master onto school shells.
    // Locale comes from ?locale= so EN/ES masters swap on the same public URL
    // (no live translate-strings, no retired per-school Spanish copy).
    // Never inherit onto standalone Smart Disclosure / ROI / non-enrollment forms.
    if (
      String(link.scope_type || '').toLowerCase() === 'school'
      && String(link.form_type || 'intake').toLowerCase() === 'intake'
      && !isClientUpdatePacket(link)
      && !isSmartDisclosureForm(link)
      && !isSmartSchoolRoiForm(link)
      && !isNonClientIntakeFormType(link.form_type)
      && (Number(link.inherits_school_master || 0) === 1 || agency?.id)
    ) {
      try {
        const masterLang = resolveRequestedMasterLanguage(req.query, link.language_code || 'en');
        if (agency?.id && Number(link.inherits_school_master || 0) !== 1) {
          // Ensure masters exist and flip shells on first public open after deploy.
          await AgencySchoolIntakeMaster.getOrCreateForAgency(agency.id, {
            languageCode: masterLang
          });
          const refreshed = await IntakeLink.findById(link.id);
          if (refreshed) link = refreshed;
        }
        link = await AgencySchoolIntakeMaster.applyMasterToLink(link, {
          agencyId: agency?.id || null,
          languageCode: masterLang
        });
        const remainingDocIds = new Set(
          (Array.isArray(link.intake_steps) ? link.intake_steps : [])
            .filter((s) => String(s?.type || '').toLowerCase() === 'document')
            .map((s) => Number(s.templateId || s.template_id || 0))
            .filter((id) => Number.isFinite(id) && id > 0)
        );
        if (hasProgrammedPacketSectionStep(link) || hasProgrammedDisclosureStep(link)) {
          templates = remainingDocIds.size
            ? templates.filter((t) => remainingDocIds.has(Number(t.id)))
            : [];
        }
      } catch (inheritErr) {
        console.warn('[publicIntake] school master inherit failed', inheritErr?.message || inheritErr);
      }
    }
    try {
      link = await applyAgencyMastersReadOnly(link, agency);
    } catch (inheritErr) {
      console.warn('[publicIntake] office master inherit failed', inheritErr?.message || inheritErr);
    }
    if (jobDescription && agency?.id) {
      try {
        const [agencyRows] = await pool.execute(
          `SELECT careers_page_json FROM agencies WHERE id = ? LIMIT 1`,
          [agency.id]
        );
        const agencyCareersPage = sanitizeApplicationPageJson(agencyRows?.[0]?.careers_page_json) || null;
        jobDescription.applicationPage = mergeApplicationPageJson(agencyCareersPage, jobDescription.applicationPage);
      } catch {
        jobDescription.applicationPage = sanitizeApplicationPageJson(jobDescription.applicationPage);
      }
    }
    const isClientBoundRoiLink = !!issuedRoiLink?.client_id;
    const needsCaptcha = !isSmartSchoolRoiForm(link) && !isClientBoundRoiLink && await requiresPublicApplicationCaptcha(organization, agency, process.env, link);
    const shouldIncludeRoiContext = isSmartSchoolRoiForm(link) || hasProgrammedSchoolRoiStep(link);
    const roiContext = shouldIncludeRoiContext
      ? await buildSmartSchoolRoiContext({
          link,
          boundClient,
          organization,
          agency,
          templates,
          issuedConfig: issuedRoiLink?.roi_context_json?.issuedConfig || issuedRoiLink?.roi_context_json || null
        })
      : null;
    // Hogwarts rollout: strip static disclosure PDF document steps and ensure a
    // programmed smart_disclosure step exists on the public payload.
    if (!isClientUpdatePacket(link) && organization && String(organization.organization_type || '').toLowerCase() === 'school') {
      const { isSmartDisclosureDemoSchool } = await import('../services/smartDisclosure.service.js');
      if (isSmartDisclosureDemoSchool(organization)) {
        const disclosureTemplateIds = new Set(
          (templates || [])
            .filter((t) => String(t?.document_type || '').toLowerCase() === 'disclosure')
            .map((t) => Number(t.id))
            .filter(Boolean)
        );
        let steps = link.intake_steps;
        if (typeof steps === 'string') {
          try { steps = JSON.parse(steps); } catch { steps = []; }
        }
        steps = Array.isArray(steps) ? steps : [];
        steps = steps.filter((s) => {
          const t = String(s?.type || '').toLowerCase();
          if (t === 'smart_disclosure' || t === 'disclosure') return true;
          if (t === 'document' && disclosureTemplateIds.has(Number(s?.templateId || s?.template_id || 0))) {
            return false;
          }
          return true;
        });
        if (!steps.some((s) => ['smart_disclosure', 'disclosure'].includes(String(s?.type || '').toLowerCase()))) {
          steps.push({ type: 'smart_disclosure', title: 'Disclosure Statement' });
        }
        link = { ...link, intake_steps: steps };
      }
    }

    const shouldIncludeDisclosureContext = isSmartDisclosureForm(link)
      || hasProgrammedDisclosureStep(link);
    const disclosureContext = shouldIncludeDisclosureContext
      ? { lite: true, enabled: true }
      : null;

    let packetSectionContexts = null;
    if (hasProgrammedPacketSectionStep(link)) {
      packetSectionContexts = {};
      for (const sectionKey of [
        PACKET_SECTION_KEYS.INFORMED_GROUP_CONSENT,
        PACKET_SECTION_KEYS.POLICY_SERVICES,
        PACKET_SECTION_KEYS.HIPAA_NOTICE
      ]) {
        if (!hasProgrammedPacketSectionStep(link, sectionKey)) continue;
        packetSectionContexts[sectionKey] = {
          sectionKey,
          title: null,
          html: null,
          lite: true
        };
      }
      if (!Object.keys(packetSectionContexts).length) packetSectionContexts = null;
    }
    let linkedEsInfo = null;
    const linkedEsFormId = Number(link.linked_es_form_id || 0);
    if (linkedEsFormId > 0) {
      try {
        const linkedEs = await IntakeLink.findById(linkedEsFormId);
        if (linkedEs && linkedEs.is_active) {
          linkedEsInfo = {
            id: linkedEs.id,
            public_key: linkedEs.public_key,
            language_code: linkedEs.language_code || 'es'
          };
        }
      } catch {
        linkedEsInfo = null;
      }
    }
    const rawDescription = String(link.description || '').trim();
    const publicDescription = /inherits\s+(office|school)\s+master|in-depth intake shell|not for public sharing|published shell/i.test(rawDescription)
      ? null
      : (rawDescription || null);
    res.json({
      contactReferralEnrollment: req.contactReferralEnrollment ? {
        client: req.contactReferralEnrollment.expectedClient,
        relationship: req.contactReferralEnrollment.relationship,
        contactName: req.contactReferralEnrollment.contactName,
        email: req.contactReferralEnrollment.email,
        phone: req.contactReferralEnrollment.phone
      } : null,
      link: {
        id: link.id,
        title: link.title,
        care_invitation: link.care_invitation || null,
        description: publicDescription,
        language_code: link.language_code || 'en',
        scheduling_timezone: agency?.id ? await ProviderAvailabilityService.resolveAgencyTimeZone({ agencyId: agency.id }) : null,
        scope_type: link.scope_type,
        form_type: link.form_type || 'intake',
        hiringNotifications: link.form_type === 'job_application' ? await hiringCommunicationContext(await resolveAgencyIdForLink(link)) : null,
        organization_id: link.organization_id,
        program_id: link.program_id,
        learning_class_id: link.learning_class_id ?? null,
        company_event_id: link.company_event_id ?? null,
        job_description_id: link.job_description_id ?? null,
        create_client: link.create_client,
        create_guardian: (link.create_guardian || isEnrollmentReminderLink(link)) ? 1 : 0,
        guardian_portal_invitation_deferred: false,
        intake_fields: link.intake_fields,
        intake_steps: ensureEnrollmentCommunicationStep(link, hydrateEmptyOfficeQuestionnaireSteps(link.intake_steps, link)),
        office_questionnaire_fields: !isTutoringIntake(link) && linkLooksLikeOfficeIntake(link)
          ? {
              self: buildStandardQuestionnaireFields(),
              dependent: buildPsc17Fields({ scope: 'client' })
            }
          : null,
        self_adolescent_screens: isTutoringIntake(link) ? [] : [...buildPhqAFields(), ...buildGad7Fields()],
        custom_messages: link.custom_messages || null,
        linked_es_form: link.has_spanish_master ? null : linkedEsInfo,
        document_translation_map: link.has_spanish_master ? null : (link.document_translation_map || null),
        inherits_school_master: Number(link.inherits_school_master || 0) === 1 ? 1 : 0,
        inherits_office_master: Number(link.inherits_office_master || 0) === 1 ? 1 : 0,
        master_channel: link.master_channel || null,
        master_form_id: link.master_form_id || null,
        master_form_version: link.master_form_version || null,
        master_language_code: link.master_language_code || null,
        has_spanish_master: !!link.has_spanish_master
      },
      recaptcha: needsCaptcha
        ? {
            siteKey: process.env.RECAPTCHA_SITE_KEY_INTAKE || null,
            useEnterprise: !!config.recaptcha?.enterpriseApiKey,
            forceWidget: true
          }
        : { siteKey: null, useEnterprise: false, forceWidget: false },
      organization: toOrgPayload(organization),
      agency: toOrgPayload(agency),
      communicationConsent: intakeCommunicationDisclosure(agency),
      intakeLegal: resolveIntakeLegalFromTheme(agency?.theme_settings, link.language_code || 'en'),
      officeCommunications: resolveOfficeCommunicationsFromTheme(agency?.theme_settings),
      branding: await buildPublicFormBranding({
        enrollmentChannel: link.master_channel,
        organization,
        agency,
        baseUrl: requestBaseUrl(req)
      }),
      issuedLink: issuedRoiLink ? {
        id: issuedRoiLink.id,
        status: issuedRoiLink.status || 'issued',
        signed_at: issuedRoiLink.signed_at || null,
        client_id: issuedRoiLink.client_id,
        intake_link_id: issuedRoiLink.intake_link_id,
        // Convenience only: the signer still confirms their identity and authority.
        recipient_email: issuedRoiLink.status !== 'completed' ? issuedRoiLink.last_email_sent_to || null : null,
        signing_access: await (async () => {
          try {
            await resolveIssuedRoiConsentSigner({ req, issuedLink: issuedRoiLink, clientId: issuedRoiLink.client_id });
            return { allowed: true };
          } catch (error) {
            if (![403, 409].includes(error.status)) throw error;
            const login = new URL(`/${encodeURIComponent(agency?.portal_url || agency?.slug || '')}/login`, 'https://auricwell.com');
            login.searchParams.set('redirect', `/intake/${encodeURIComponent(publicKey)}`);
            return { allowed: false, message: error.message, loginUrl: login.toString() };
          }
        })()
      } : null,
      boundClient: boundClient ? {
        id: boundClient.id,
        full_name: String(
          boundClient.full_name
          || [boundClient.first_name, boundClient.last_name].filter(Boolean).join(' ')
          || ''
        ).trim() || null,
        initials: boundClient.initials || null,
        organization_id: boundClient.organization_id || null,
        organization_name: boundClient.organization_name || null,
        date_of_birth: boundClient.date_of_birth || boundClient.dob || boundClient.birthdate || boundClient.birth_date || null
      } : null,
      roiContext,
      disclosureContext,
      packetSectionContexts,
      jobDescription,
      templates: templates.map(t => ({
        id: t.id,
        name: t.name,
        document_type: t.document_type,
        document_action_type: t.document_action_type,
        template_type: t.template_type,
        html_content: null,
        has_html: t.template_type === 'html',
        file_path: t.template_type === 'pdf' ? t.file_path : null,
        signature_x: t.signature_x,
        signature_y: t.signature_y,
        signature_width: t.signature_width,
        signature_height: t.signature_height,
        signature_page: t.signature_page,
        field_definitions: t.field_definitions
      }))
    });
  } catch (error) {
    console.error('[publicIntake] getPublicIntakeLink error', {
      publicKey: req.params?.publicKey,
      message: error?.message,
      stack: error?.stack
    });
    next(error);
  }
};

export const getPublicIntakeTemplateHtml = async (req, res, next) => {
  try {
    const publicKey = String(req.params.publicKey || '').trim();
    const templateId = parseInt(req.params.templateId, 10);
    if (!templateId) {
      return res.status(400).json({ error: { message: 'templateId is required' } });
    }
    const { link } = await resolvePublicIntakeContext(publicKey);
    if (!link || !link.is_active) {
      return res.status(404).json({ error: { message: 'Intake link not found' } });
    }
    const template = await loadTemplateById(link, templateId);
    if (!template) {
      return res.status(404).json({ error: { message: 'Template not found' } });
    }
    if (template.template_type !== 'html') {
      return res.status(400).json({ error: { message: 'HTML is only available for HTML templates' } });
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      id: template.id,
      html_content: template.html_content || ''
    });
  } catch (error) {
    next(error);
  }
};

export const getPublicIntakePacketSection = async (req, res, next) => {
  try {
    const publicKey = String(req.params.publicKey || '').trim();
    const sectionKey = String(req.params.sectionKey || '').trim();
    const resolved = await resolvePublicIntakeContext(publicKey);
    const link = resolved.link;
    const issuedRoiLink = resolved.issuedRoiLink;
    const boundClient = resolved.boundClient;
    if (!link || (!link.is_active && !issuedRoiLink)) {
      return res.status(404).json({ error: { message: 'Intake link not found' } });
    }
    const { organization, agency } = await resolveIntakeOrgContext(link, { issuedRoiLink, boundClient });
    const schoolOrgId = Number(
      organization?.id
      || link.organization_id
      || boundClient?.organization_id
      || 0
    );
    const orgType = String(organization?.organization_type || '').toLowerCase();
    const officePacket = linkLooksLikeOfficeIntake(link)
      && !['school', 'program', 'learning'].includes(orgType);
    const ctx = await buildPacketSectionContext({
      organizationId: officePacket ? 0 : schoolOrgId,
      agencyId: Number(agency?.id || 0) || null,
      locale: resolveRequestedMasterLanguage(req.query, link.language_code || 'en'),
      sectionKey,
      office: officePacket,
      variant: String(req.query?.variant || 'self')
    });
    res.setHeader('Cache-Control', 'no-store');
    res.json(ctx);
  } catch (error) {
    next(error);
  }
};

function wrapPublicLegalHtml({ title, versionLabel, fingerprint, agencyName, bodyHtml, locale = 'en' }) {
  const esc = (value) => String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
  return `<!DOCTYPE html>
<html lang="${String(locale).startsWith('es') ? 'es' : 'en'}">
<head>
  <meta charset="utf-8" />
  <title>${esc(title)}</title>
  <style>
    body { font-family: Arial, sans-serif; color: #111; line-height: 1.5; max-width: 800px; margin: 24px auto; padding: 0 20px 48px; }
    .meta { color: #4b5563; font-size: 13px; margin: 0 0 18px; }
    .legal-body { font-size: 14px; }
    @media print { body { margin: 0; } }
  </style>
</head>
<body>
  <p class="meta">${esc(agencyName || '')}${versionLabel ? ` · ${esc(versionLabel)}` : ''}${fingerprint ? ` · Fingerprint ${esc(fingerprint)}` : ''}</p>
  <h1>${esc(title)}</h1>
  <div class="legal-body">${bodyHtml || ''}</div>
</body>
</html>`;
}

export const viewPublicPacketSectionHtml = async (req, res, next) => {
  try {
    const publicKey = String(req.params.publicKey || '').trim();
    const sectionKey = String(req.params.sectionKey || '').trim();
    const resolved = await resolvePublicIntakeContext(publicKey);
    const link = resolved.link;
    const issuedRoiLink = resolved.issuedRoiLink;
    const boundClient = resolved.boundClient;
    if (!link || (!link.is_active && !issuedRoiLink)) {
      return res.status(404).json({ error: { message: 'Intake link not found' } });
    }
    const { organization, agency } = await resolveIntakeOrgContext(link, { issuedRoiLink, boundClient });
    const schoolOrgId = Number(organization?.id || link.organization_id || boundClient?.organization_id || 0);
    const orgType = String(organization?.organization_type || '').toLowerCase();
    const officePacket = linkLooksLikeOfficeIntake(link)
      && !['school', 'program', 'learning'].includes(orgType);
    const ctx = await buildPacketSectionContext({
      organizationId: officePacket ? 0 : schoolOrgId,
      agencyId: Number(agency?.id || 0) || null,
      locale: resolveRequestedMasterLanguage(req.query, link.language_code || 'en'),
      sectionKey,
      office: officePacket,
      variant: String(req.query?.variant || 'self')
    });
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    return res.send(wrapPublicLegalHtml({
      title: ctx.title || sectionTitle(sectionKey, ctx.locale),
      locale: ctx.locale,
      versionLabel: ctx.packetVersion ? `Version ${ctx.packetVersion}` : '',
      fingerprint: ctx.contentHash || '',
      agencyName: agency?.official_name || agency?.name || '',
      bodyHtml: ctx.html || ''
    }));
  } catch (error) {
    next(error);
  }
};

export const viewPublicDocumentVersionHtml = async (req, res, next) => {
  try {
    const publicKey = String(req.params.publicKey || '').trim();
    const templateId = parseInt(req.params.templateId, 10);
    if (!templateId) {
      return res.status(400).json({ error: { message: 'templateId is required' } });
    }
    const { link } = await resolvePublicIntakeContext(publicKey);
    if (!link || !link.is_active) {
      return res.status(404).json({ error: { message: 'Intake link not found' } });
    }
    const template = await loadTemplateById(link, templateId);
    if (!template) {
      return res.status(404).json({ error: { message: 'Template not found' } });
    }
    if (template.template_type === 'pdf' && template.file_path) {
      return previewPublicTemplate(req, res, next);
    }
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    return res.send(wrapPublicLegalHtml({
      title: template.name || 'Document',
      versionLabel: template.version ? `Version ${template.version}` : '',
      fingerprint: '',
      agencyName: '',
      bodyHtml: template.html_content || '<p>This document version is on file with the organization.</p>'
    }));
  } catch (error) {
    next(error);
  }
};

export const getPublicIntakeDisclosureContext = async (req, res, next) => {
  try {
    const publicKey = String(req.params.publicKey || '').trim();
    const resolved = await resolvePublicIntakeContext(publicKey);
    let link = resolved.link;
    const issuedRoiLink = resolved.issuedRoiLink;
    const boundClient = resolved.boundClient;
    if (!link || (!link.is_active && !issuedRoiLink)) {
      return res.status(404).json({ error: { message: 'Intake link not found' } });
    }
    const { organization, agency } = await resolveIntakeOrgContext(link, { issuedRoiLink, boundClient });
    try {
      link = await applyAgencyMastersReadOnly(link, agency);
    } catch (inheritErr) {
      console.warn('[publicIntake] office master inherit failed', inheritErr?.message || inheritErr);
    }
    const disclosureContext = await buildSmartDisclosureContext({
      link,
      boundClient,
      organization,
      agency,
      locale: resolveRequestedMasterLanguage(req.query, link.language_code || 'en')
    });
    res.setHeader('Cache-Control', 'no-store');
    res.json({ disclosureContext });
  } catch (error) {
    next(error);
  }
};

export const viewPublicDisclosureHtml = async (req, res, next) => {
  try {
    const publicKey = String(req.params.publicKey || '').trim();
    const resolved = await resolvePublicIntakeContext(publicKey);
    let link = resolved.link;
    const issuedRoiLink = resolved.issuedRoiLink;
    const boundClient = resolved.boundClient;
    if (!link || (!link.is_active && !issuedRoiLink)) {
      return res.status(404).json({ error: { message: 'Intake link not found' } });
    }
    const { organization, agency } = await resolveIntakeOrgContext(link, { issuedRoiLink, boundClient });
    try {
      link = await applyAgencyMastersReadOnly(link, agency);
    } catch (inheritErr) {
      console.warn('[publicIntake] office master inherit failed', inheritErr?.message || inheritErr);
    }
    const disclosureContext = await buildSmartDisclosureContext({
      link,
      boundClient,
      organization,
      agency,
      locale: resolveRequestedMasterLanguage(req.query, link.language_code || 'en')
    });
    const brand = disclosureContext && agency
      ? await resolvePacketBrandChrome(agency, { packetKind: disclosureContext.school ? 'school' : 'office' }).catch(() => null)
      : null;
    const html = disclosureContext
      ? buildSmartDisclosureHtml({ disclosureContext, logoDataUrl: brand?.headerLogoDataUrl || brand?.headerImageDataUrl || '' })
      : wrapPublicLegalHtml({
        title: 'Disclosure Statement',
        versionLabel: '',
        fingerprint: '',
        agencyName: agency?.official_name || agency?.name || '',
        bodyHtml: '<p>A disclosure statement is on file with the organization.</p>'
      });
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'private, no-store');
    return res.send(html);
  } catch (error) {
    next(error);
  }
};

export const listPublicOfficeIntakeProviders = async (req, res, next) => {
  try {
    const publicKey = String(req.params.publicKey || '').trim();
    const resolved = await resolvePublicIntakeContext(publicKey);
    const link = resolved.link;
    const issuedRoiLink = resolved.issuedRoiLink;
    const boundClient = resolved.boundClient;
    if (!link || (!link.is_active && !issuedRoiLink)) {
      return res.status(404).json({ error: { message: 'Intake link not found' } });
    }
    if(!allowsProviderPreference(link))return res.json({providers:[]});
    const { agency } = await resolveIntakeOrgContext(link, { issuedRoiLink, boundClient });
    if(String(link.master_channel||'').toLowerCase()==='tutoring') {
      const { listTutors } = await import('./publicAgencyServices.controller.js');
      let payload, status = 200;
      await listTutors({ params: { agencySlug: agency?.slug }, query: { ...req.query, view: 'directory', learningProgram: req.query.learningProgram || 'tutoring' } },
        { status(code) { status = code; return this; }, json(data) { payload = data; return data; } }, error => { throw error; });
      if (status !== 200) return res.status(status).json(payload);
      return res.json({ ...payload, providers: await scopeLearningIntakeProviders(Number(agency.id), payload?.providers || [], req.query.programType) });
    }
    const ages = String(req.query.ages || '')
      .split(',')
      .map((v) => Number(v))
      .filter((n) => Number.isFinite(n) && n >= 0 && n < 120);
    const serviceMode = String(req.query.serviceMode || req.query.whoFor || '').trim();
    let matchingPreferences = null;
    if (req.query.matchingPreferences) {
      try { matchingPreferences = validateMatchingPreferences(JSON.parse(req.query.matchingPreferences)); }
      catch (error) { throw Object.assign(new Error(error?.message || 'Review the provider fit preferences.'), { status: 400 }); }
    }
    const providers = await listOfficeIntakeProviders(Number(agency?.id || link.organization_id || 0), {
      ages,
      matchingPreferences, providerGender:req.query.providerGender,
      serviceMode, programType:req.query.programType, includeNotAccepting:false, includeWaitlist:true
    });
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ providers });
  } catch (error) {
    next(error);
  }
};

/**
 * Public linked-translation lookup. Given the English form's public key,
 * returns the Spanish form's public key (plus a small metadata envelope)
 * so the in-page language toggle can swap to the Spanish version without
 * the admin having to re-issue a separate QR code.
 */
export const getPublicLinkedTranslation = async (req, res, next) => {
  try {
    const publicKey = String(req.params.publicKey || '').trim();
    if (!publicKey) {
      return res.status(400).json({ error: { message: 'publicKey is required' } });
    }
    const base = await IntakeLink.findByPublicKey(publicKey);
    if (!base || !base.is_active) {
      return res.status(404).json({ error: { message: 'Intake link not found' } });
    }
    const linkedId = Number(base.linked_es_form_id || 0);
    if (!linkedId) {
      return res.json({ link: null });
    }
    const linked = await IntakeLink.findById(linkedId);
    if (!linked || !linked.is_active) {
      return res.json({ link: null });
    }
    res.json({
      link: {
        id: linked.id,
        public_key: linked.public_key,
        language_code: linked.language_code || 'es',
        title: linked.title || null
      }
    });
  } catch (error) {
    next(error);
  }
};

export const createPublicIntakeSession = async (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ error: { message: 'Validation failed', errors: errors.array() } });
    }
    const publicKey = String(req.params.publicKey || '').trim();
    const { link, issuedRoiLink, boundClient } = await resolvePublicIntakeContext(publicKey);
    if (!link) {
      return res.status(404).json({ error: { message: 'Intake link not found' } });
    }
    if (!link.is_active && !issuedRoiLink) {
      return res.status(404).json({ error: { message: 'This link is no longer active. Please contact the school for a new link.' } });
    }
    let issuedGuardianId = null;
    if (issuedRoiLink?.id) {
      if (String(issuedRoiLink.status || '').toLowerCase() === 'completed') {
        return res.status(409).json({ error: { message: 'This school release is already completed. Request a new update to change it.' } });
      }
      issuedGuardianId = await resolveIssuedRoiConsentSigner({ req, issuedLink: issuedRoiLink, clientId: issuedRoiLink.client_id });
      if(issuedRoiLink.latest_intake_submission_id){
        const prior=await IntakeSubmission.findById(issuedRoiLink.latest_intake_submission_id);
        if(prior?.status==='submitted'&&!prior.combined_pdf_path){
          throw Object.assign(new Error('Your signed answers were saved, but the release needs office review before completion. Please contact your care team; you do not need to fill it out again.'),{status:409});
        }
      }
      // Only an authenticated assigned recipient may retrieve a stored session
      // token. Legacy unassigned public links continue to start a fresh session.
      if (Number(issuedRoiLink.recipient_guardian_user_id) && issuedRoiLink.latest_intake_submission_id) {
        const current = await IntakeSubmission.findById(issuedRoiLink.latest_intake_submission_id);
        if (current && ['started', 'consented'].includes(String(current.status || '').toLowerCase()) && !isSubmissionExpired(current)) {
          let reusable = false;
          try {
            assertIssuedRoiSessionBinding({ issuedLink: issuedRoiLink, submission: current, guardianUserId: issuedGuardianId, sessionToken: current.session_token });
            reusable = true;
          } catch (error) {
            if (![403, 410].includes(error.status)) throw error;
          }
          if (reusable) {
            return res.json({ sessionToken: current.session_token, submissionId: current.id,
              expiresAt: current.retention_expires_at ? new Date(current.retention_expires_at).toISOString() : null,
              expiresInHours: 24, reminderConsentRequired: false, resumed: true });
          }
        }
      }
    }
    await assertClientUpdateSubmissionContext(link,{coGuardianToken:req.body?.coGuardianToken});
    const coGuardianBinding = req.body?.coGuardianToken ? await CoGuardianInvite.resolveCoGuardianIntakeBinding(req.body.coGuardianToken, {
      agencyId: await resolveAgencyIdForLink(link), publicKey
    }) : null;
    const { organization, agency } = await resolveIntakeOrgContext(link, { issuedRoiLink, boundClient });
    const isClientBoundRoiLink = !!issuedRoiLink?.client_id;
    const needsCaptcha = !isSmartSchoolRoiForm(link) && !isClientBoundRoiLink && await requiresPublicApplicationCaptcha(organization, agency, process.env, link);
    const intakeSiteKey = String(process.env.RECAPTCHA_SITE_KEY_INTAKE || '').trim();
    const captchaConfigured = !!intakeSiteKey && (!!config.recaptcha?.secretKey || !!config.recaptcha?.enterpriseApiKey);
    const isLocalBypass = isLocalRecaptchaBypassRequest(req);
    if (needsCaptcha && config.nodeEnv === 'production' && !captchaConfigured) {
      return res.status(500).json({ error: { message: 'Captcha is not configured' } });
    }
    if (needsCaptcha && captchaConfigured) {
      if (isLocalBypass) {
        console.info('[recaptcha] bypassing localhost verification for public intake begin');
      } else {
        const captchaToken = String(req.body?.captchaToken || '').trim();
        if (!captchaToken) {
          return res.status(400).json({ error: { message: 'Captcha is required' } });
        }
        const verification = await verifyRecaptchaV3({
          token: captchaToken,
          remoteip: getClientIpAddress(req),
          expectedAction: 'public_intake_begin',
          userAgent: req.get('user-agent'),
          siteKeyOverride: intakeSiteKey || undefined,
          checkboxKey: true
        });
        if (!verification.ok) {
          console.warn('[recaptcha] public intake begin verification failed', {
            reason: verification.reason,
            errorCodes: verification.errorCodes,
            action: verification.action,
            invalidReason: verification.invalidReason
          });
          const msg = config.nodeEnv !== 'production'
            ? `Captcha verification failed: ${verification.reason}${verification.invalidReason ? ` (${verification.invalidReason})` : ''}. Check backend logs.`
            : 'Captcha verification failed. Please complete the captcha again and try again.';
          return res.status(400).json({ error: { message: msg } });
        }
        const minScoreRaw = process.env.RECAPTCHA_MIN_SCORE_INTAKE ?? config.recaptcha?.minScore ?? 0.3;
        const effectiveMinScore = Number.isFinite(Number(minScoreRaw)) ? Number(minScoreRaw) : 0.3;
        if (verification.score !== null && verification.score < effectiveMinScore) {
          console.warn('[recaptcha] public intake begin score too low', {
            score: verification.score,
            minScore: effectiveMinScore
          });
          if (config.nodeEnv === 'production') {
            return res.status(400).json({ error: { message: 'Captcha verification failed. Please try again.' } });
          }
        }
      }
    }
    const ipAddress = getClientIpAddress(req);
    if (!issuedRoiLink) {
      const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
      const starts = await IntakeSubmission.countStartsByLinkAndIp({
        intakeLinkId: link.id,
        ipAddress,
        since
      });
      if (starts >= 50) {
        return res.status(429).json({ error: { message: 'Daily intake start limit reached. Please try again tomorrow.' } });
      }
    }

    const templates = await loadAllowedTemplates(link);
    const enrollmentPacket = isEnrollmentReminderLink(link);
    // Enrollment: decline-safe 12h until reminder consent answers; non-enrollment keeps legacy 24h.
    const ttlMs = enrollmentPacket
      ? REMINDER_DECLINE_TTL_MS
      : (BASE_CONSENT_TTL_MS + Math.max(0, Number(templates.length || 0)) * PER_PAGE_TTL_MS);
    const retentionExpiresAt = new Date(Date.now() + ttlMs);
    const draftExpiresAt = enrollmentPacket ? retentionExpiresAt : null;
    const sessionToken = crypto.randomBytes(18).toString('hex');

    if(link.care_invitation) {
      const [[used]]=await pool.execute("SELECT id FROM intake_submissions WHERE intake_link_id=? AND status='submitted' LIMIT 1",[link.id]);
      if(used)throw Object.assign(new Error('This care invitation has already been completed. Use your confirmation email to set up or open your guardian portal.'),{status:409});
    }
    let submission = await IntakeSubmission.create({
      intakeLinkId: link.id,
      status: 'started',
      coGuardianInviteId: coGuardianBinding?.invite?.id || null,
      sessionToken,
      ipAddress,
      userAgent: req.get('user-agent'),
      retentionExpiresAt,
      clientId: req.reenrollmentPackage?.client_id || issuedRoiLink?.client_id || null,
      ...(req.contactReferralEnrollment ? { intakeData: { progressStep: 1 } } : {}),
      guardianUserId: req.reenrollmentPackage?.guardian_user_id || issuedGuardianId,
      ...(req.reenrollmentPackage?{portalEnrollment:{userId:req.user.id,email:req.user.email,agencyId:req.reenrollmentPackage.agency_id}}:{})
    });

    if (draftExpiresAt && submission?.id) {
      submission = await IntakeSubmission.updateById(submission.id, {
        draft_expires_at: draftExpiresAt,
        retention_expires_at: retentionExpiresAt
      }) || submission;
    }

    if (issuedRoiLink?.id) {
      const startedLink = await ClientSchoolRoiSigningLink.markStarted({
        id: issuedRoiLink.id,
        intakeSubmissionId: submission?.id || null
      });
      if (!startedLink || String(startedLink.status || '').toLowerCase() === 'completed'
        || Number(startedLink.latest_intake_submission_id) !== Number(submission?.id)) {
        return res.status(409).json({ error: { message: 'This school release changed while opening. Reload its current status before continuing.' } });
      }
      if (isSmartSchoolRoiForm(link)) {
        const { organization, agency } = await resolveIntakeOrgContext(link, { issuedRoiLink, boundClient });
        const roiContext = await buildSmartSchoolRoiContext({
          link,
          boundClient,
          organization,
          agency,
          templates: await loadAllowedTemplates(link),
          issuedConfig: issuedRoiLink?.roi_context_json?.issuedConfig || issuedRoiLink?.roi_context_json || null
        });
        const savedLink = await ClientSchoolRoiSigningLink.updatePayload({
          id: issuedRoiLink.id,
          intakeSubmissionId: submission?.id || null,
          expectedActiveSubmissionId: submission?.id || null,
          roiContext,
          roiResponse: null
        });
        if (!savedLink || String(savedLink.status || '').toLowerCase() === 'completed'
          || Number(savedLink.latest_intake_submission_id) !== Number(submission?.id)) {
          return res.status(409).json({ error: { message: 'This school release changed while opening. Reload its current status before continuing.' } });
        }
      }
    }

    res.json({
      sessionToken,
      submissionId: submission?.id || null,
      expiresAt: retentionExpiresAt?.toISOString?.() || null,
      expiresInHours: enrollmentPacket ? 12 : 24,
      reminderConsentRequired: enrollmentPacket
    });
  } catch (error) {
    next(error);
  }
};

export const postPublicIntakeReminderConsent = async (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ error: { message: 'Validation failed', errors: errors.array() } });
    }
    const publicKey = String(req.params.publicKey || '').trim();
    const sessionToken = String(req.body?.sessionToken || '').trim();
    const consentStatusRaw = String(req.body?.consentStatus || '').trim().toLowerCase();
    if (!sessionToken) {
      return res.status(400).json({ error: { message: 'sessionToken is required' } });
    }
    if (consentStatusRaw !== 'agreed' && consentStatusRaw !== 'declined') {
      return res.status(400).json({ error: { message: 'consentStatus must be agreed or declined' } });
    }
    const { link } = await resolvePublicIntakeContext(publicKey);
    if (!link) {
      return res.status(404).json({ error: { message: 'Intake link not found' } });
    }
    if (!isEnrollmentReminderLink(link)) {
      return res.status(400).json({ error: { message: 'Reminder consent is not used for this form type' } });
    }
    const submission = await IntakeSubmission.findBySessionToken(sessionToken);
    if (!submission || submission.intake_link_id !== link.id) {
      return res.status(404).json({ error: { message: 'Intake session not found' } });
    }
    if (String(submission.status || '').toLowerCase() === 'submitted') {
      return res.status(400).json({ error: { message: 'This form is already submitted' } });
    }
    if (isSubmissionExpired(submission)) {
      await deleteSubmissionData(submission.id);
      return res.status(410).json({ error: { message: 'This session has expired. Please start a new intake.' } });
    }

    const firstName = String(req.body?.firstName || '').trim();
    const email = String(req.body?.email || '').trim();
    if (consentStatusRaw === 'agreed') {
      if (!firstName) {
        return res.status(400).json({ error: { message: 'firstName is required to agree to reminders' } });
      }
      if (!email || !email.includes('@')) {
        return res.status(400).json({ error: { message: 'A valid email is required to agree to reminders' } });
      }
    }

    let schoolOrganizationId = Number(req.body?.schoolOrganizationId || 0) || null;
    if (!schoolOrganizationId) {
      const scope = String(link.scope_type || '').toLowerCase();
      if (scope === 'school' || scope === 'program') {
        schoolOrganizationId = Number(link.organization_id || 0) || null;
      }
    }

    const result = await applyReminderConsent({
      submissionId: submission.id,
      consentStatus: consentStatusRaw,
      firstName: firstName || null,
      email: email || null,
      schoolOrganizationId
    });

    const payload = {
      consentStatus: result.consentStatus,
      draftExpiresAt: result.draftExpiresAt?.toISOString?.() || null
    };
    if (result.consentStatus === 'agreed' && result.rawDeletionToken) {
      payload.deletionToken = result.rawDeletionToken;
    }
    res.json(payload);
  } catch (error) {
    next(error);
  }
};

export const getPublicIntakeDeleteDataPage = async (req, res, next) => {
  try {
    const publicKey = String(req.params.publicKey || '').trim();
    const token = String(req.query?.token || '').trim();
    if (!publicKey) {
      return res.status(404).type('html').send(buildDeleteDataHtml({
        publicKey: '',
        error: 'This reminder link is invalid.'
      }));
    }
    if (!token) {
      return res.status(400).type('html').send(buildDeleteDataHtml({
        publicKey,
        error: 'A reminder token is required. Open the link from your reminder email.'
      }));
    }
    res.type('html').send(buildDeleteDataHtml({ publicKey, token }));
  } catch (error) {
    next(error);
  }
};

export const postPublicIntakeDeleteData = async (req, res, next) => {
  try {
    const publicKey = String(req.params.publicKey || '').trim();
    const token = String(req.body?.token || req.query?.token || '').trim();
    const wantsJson = String(req.get('accept') || '').includes('application/json')
      || String(req.query?.format || '').toLowerCase() === 'json';
    if (!publicKey || !token) {
      if (wantsJson) {
        return res.status(400).json({ error: { message: 'token is required' } });
      }
      return res.status(400).type('html').send(buildDeleteDataHtml({
        publicKey,
        error: 'A reminder token is required.'
      }));
    }
    const result = await purgeByDeletionToken({ publicKey, rawToken: token });
    if (!result?.ok) {
      const message = result?.reason === 'not_found'
        ? 'This reminder link is invalid, expired, or no longer applicable.'
        : 'Unable to stop these enrollment reminders.';
      if (wantsJson) {
        return res.status(404).json({ error: { message } });
      }
      return res.status(404).type('html').send(buildDeleteDataHtml({ publicKey, error: message }));
    }
    if (wantsJson) {
      return res.json({ ok: true, remindersStopped: true, recordsRetained: true });
    }
    res.type('html').send(buildDeleteDataHtml({ publicKey, success: true }));
  } catch (error) {
    next(error);
  }
};

export const deletePublicIntakeSession = async (req, res, next) => {
  try {
    const publicKey = String(req.params.publicKey || '').trim();
    const sessionToken = String(req.body?.sessionToken || req.query?.sessionToken || '').trim();
    if (!sessionToken) {
      return res.status(400).json({ error: { message: 'sessionToken is required' } });
    }
    const { link } = await resolvePublicIntakeContext(publicKey);
    if (!link) {
      return res.status(404).json({ error: { message: 'Intake link not found' } });
    }
    const submission = await IntakeSubmission.findBySessionToken(sessionToken);
    if (!submission || submission.intake_link_id !== link.id) {
      return res.status(404).json({ error: { message: 'Intake session not found' } });
    }
    if (String(submission.status || '').toLowerCase() === 'submitted') {
      return res.status(400).json({ error: { message: 'Completed submissions cannot be deleted from this link' } });
    }
    await IntakeSubmission.updateById(submission.id, { session_token: null, reminder_opt_out_at: new Date() });
    res.json({ ok: true, sessionEnded: true, remindersStopped: true, recordsRetained: true });
  } catch (error) {
    next(error);
  }
};

const loadProgressSubmission = async (publicKey, sessionToken, req) => {
  const token = String(sessionToken || '').trim();
  if (!token) return { error: { status: 400, message: 'sessionToken is required' } };
  const { link, issuedRoiLink } = await resolvePublicIntakeContext(publicKey);
  if (!link) return { error: { status: 404, message: 'Intake link not found' } };
  const submission = await IntakeSubmission.findBySessionToken(token);
  if (!submission || submission.intake_link_id !== link.id) {
    return { error: { status: 404, message: 'Intake session not found' } };
  }
  const issuedGuardianId = issuedRoiLink?.id
    ? await resolveIssuedRoiConsentSigner({ req, issuedLink: issuedRoiLink, clientId: issuedRoiLink.client_id, submissionGuardianId: submission.guardian_user_id })
    : null;
  assertIssuedRoiSessionBinding({ issuedLink: issuedRoiLink, submission, guardianUserId: issuedGuardianId, sessionToken: token });
  await assertClientUpdateSubmissionContext(link,{coGuardianInviteId:submission.co_guardian_invite_id});
  if (isSubmissionExpired(submission)) {
    await deleteSubmissionData(submission.id);
    const message = isEnrollmentReminderLink(link)
      ? 'This return link has expired. Contact the organization for help with your saved enrollment.'
      : 'This return link has expired. Please start a new intake.';
    return { error: { status: 410, message } };
  }
  return { link, submission };
};

/**
 * Reject progress payloads whose embedded snapshot sessionToken does not match
 * the authenticated resume token. Prevents accidental cross-session draft merges.
 */
function assertProgressSnapshotBelongsToSession(intakeData, sessionToken) {
  const snap = intakeData?.progressSnapshot;
  if (!snap || typeof snap !== 'object') return null;
  const embedded = String(snap.sessionToken || '').trim();
  if (!embedded) return null;
  if (embedded === String(sessionToken || '').trim()) return null;
  return { status: 403, message: 'Progress snapshot does not match this intake session.' };
}

export const savePublicIntakeProgress = async (req, res, next) => {
  try {
    const publicKey = String(req.params.publicKey || '').trim();
    const sessionToken = String(req.body?.sessionToken || '').trim();
    const loaded = await loadProgressSubmission(publicKey, sessionToken, req);
    if (loaded.error) {
      return res.status(loaded.error.status).json({ error: { message: loaded.error.message } });
    }
    const { submission } = loaded;
    assertPortalEnrollmentIdentity(submission, req.body, sessionToken);
    if (String(submission.status || '').toLowerCase() === 'submitted') {
      return res.json({ ok: true, alreadyCompleted: true, submissionId: submission.id });
    }
    const incoming = req.body?.intakeData && typeof req.body.intakeData === 'object'
      ? req.body.intakeData
      : {};
    const snapshotMismatch = assertProgressSnapshotBelongsToSession(incoming, sessionToken);
    if (snapshotMismatch) {
      return res.status(snapshotMismatch.status).json({ error: { message: snapshotMismatch.message } });
    }
    const existing = submission.intake_data && typeof submission.intake_data === 'object'
      ? submission.intake_data
      : {};
    const merged = {
      ...existing,
      ...incoming,
      progressStep: req.body?.step ?? existing.progressStep ?? null
    };
    validateIntakeMatchingPreferences(merged);
    // Keep reminder contact identity aligned with the form the parent is filling
    // (e.g. Dev Fill / edits after consent) so emails and resume data stay in sync.
    const updates = {
      intake_data: JSON.stringify(merged),
      intake_data_hash: hashIntakeData(merged)
    };
    const g = merged.guardian && typeof merged.guardian === 'object' ? merged.guardian : {};
    const email = String(g.email || '').trim().toLowerCase();
    // Signer identity is independent of permission to send reminders. This
    // updates the open submission only; existing signature evidence stays intact.
    if (email && email.includes('@')) updates.signer_email = email;
    if (String(submission.reminder_consent_status || '') === 'agreed') {
      const first = String(g.firstName || '').trim().slice(0, 120);
      if (first) updates.reminder_first_name = first;
    }
    const updated = await IntakeSubmission.updateById(submission.id, updates, {
      draftSessionToken: sessionToken,
      expectedIntakeDataHash: submission.intake_data_hash ?? null
    });
    if (!updated) {
      const current = await IntakeSubmission.findBySessionToken(sessionToken);
      if (current?.id === submission.id && current.status === 'submitted') {
        return res.json({ ok: true, alreadyCompleted: true, submissionId: submission.id });
      }
      return res.status(409).json({ error: { message: 'Your latest changes could not be saved. Keep this tab open and try saving again.' } });
    }
    res.json({ ok: true, submissionId: updated.id });
  } catch (error) {
    next(error);
  }
};

export const emailSavedTutoringEnrollment = async (req,res,next) => {
  try {
    const token=String(req.body?.sessionToken||'').trim();
    const loaded=await loadProgressSubmission(String(req.params.publicKey||'').trim(),token,req);
    if(loaded.error)return res.status(loaded.error.status).json({error:{message:loaded.error.message}});
    if(String(loaded.link.master_channel||'').toLowerCase()!=='tutoring')return res.status(404).json({error:{message:'Return-link email is not available for this form.'}});
    assertPortalEnrollmentIdentity(loaded.submission, req.body, token);
    const {requestEnrollmentResumeEmail}=await import('../services/enrollmentResumeEmail.service.js');
    res.set('Cache-Control','no-store').json(await requestEnrollmentResumeEmail({agencyId:await resolveAgencyIdForLink(loaded.link),...loaded,sessionToken:token}));
  }catch(error){next(error);}
};

export const getPublicIntakeProgress = async (req, res, next) => {
  try {
    const publicKey = String(req.params.publicKey || '').trim();
    const sessionToken = String(req.query?.sessionToken || '').trim();
    const loaded = await loadProgressSubmission(publicKey, sessionToken, req);
    if (loaded.error) {
      return res.status(loaded.error.status).json({ error: { message: loaded.error.message } });
    }
    const { submission, link } = loaded;
    await assertClientUpdateSubmissionContext(link,{coGuardianToken:req.query?.coGuardianToken,coGuardianInviteId:submission.co_guardian_invite_id});
    let coGuardianInvite = null;
    // Do not restore an ordinary/first-parent draft into a second-parent URL,
    // even if a shared browser accidentally combines two otherwise valid links.
    if (req.query?.coGuardianToken && !submission.co_guardian_invite_id) {
      return res.status(403).json({ error: { message: 'This saved enrollment does not belong to this guardian invitation.' } });
    }
    if (submission.co_guardian_invite_id || req.query?.coGuardianToken) {
      const scope = { agencyId: await resolveAgencyIdForLink(link), publicKey };
      const binding = req.query?.coGuardianToken
        ? await CoGuardianInvite.resolveCoGuardianIntakeBinding(req.query.coGuardianToken, scope)
        : await CoGuardianInvite.resolveCoGuardianResumeBinding(submission, sessionToken, scope);
      CoGuardianInvite.assertCoGuardianSubmissionBinding(submission, binding);
      coGuardianInvite = binding ? await CoGuardianInvite.presentCoGuardianInvite(binding.invite) : null;
    }
    if (String(submission.status || '').toLowerCase() === 'submitted') {
      return res.json({
        alreadyCompleted: true,
        submissionId: submission.id,
        status: submission.status,
        intakeData: null
      });
    }
    let intakeData = submission.intake_data || null;
    // Never return a progress snapshot that claims a different session token.
    if (intakeData && typeof intakeData === 'object') {
      const snap = intakeData.progressSnapshot;
      const embedded = snap && typeof snap === 'object' ? String(snap.sessionToken || '').trim() : '';
      if (embedded && embedded !== sessionToken) {
        intakeData = null;
      }
    }
    res.json({
      submissionId: submission.id,
      status: submission.status,
      intakeData,
      coGuardianInvite,
      reminderConsentStatus: submission.reminder_consent_status || null,
      draftExpiresAt: submission.draft_expires_at
        ? new Date(submission.draft_expires_at).toISOString()
        : null
    });
  } catch (error) {
    next(error);
  }
};

export const createPublicConsent = async (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ error: { message: 'Validation failed', errors: errors.array() } });
    }

    const publicKey = String(req.params.publicKey || '').trim();
    const { link, issuedRoiLink } = await resolvePublicIntakeContext(publicKey);
    if (!link) {
      return res.status(404).json({ error: { message: 'Intake link not found' } });
    }
    if (!link.is_active && !issuedRoiLink) {
      return res.status(404).json({ error: { message: 'This link is no longer active. Please contact the school for a new link.' } });
    }

    // Consent only advances a session created through the CAPTCHA/start-limit gate.
    // Never turn an absent or invented token into another intake submission.
    const sessionToken = String(req.body?.sessionToken || '').trim();
    let submission = sessionToken ? await IntakeSubmission.findBySessionToken(sessionToken) : null;
    if (!submission) {
      return res.status(400).json({ error: { message: 'A valid intake session is required. Please start or resume your form before continuing.' } });
    }
    if (Number(submission.intake_link_id) !== Number(link.id)) {
      return res.status(403).json({ error: { message: 'This session belongs to a different enrollment packet.' } });
    }
    const issuedGuardianId = issuedRoiLink?.id
      ? await resolveIssuedRoiConsentSigner({ req, issuedLink: issuedRoiLink, clientId: issuedRoiLink.client_id, submissionGuardianId: submission.guardian_user_id })
      : null;
    assertIssuedRoiSessionBinding({ issuedLink: issuedRoiLink, submission, guardianUserId: issuedGuardianId, sessionToken });

    await assertClientUpdateSubmissionContext(link,{coGuardianToken:req.body?.coGuardianToken});
    let coGuardianBinding = req.body?.coGuardianToken ? await CoGuardianInvite.resolveCoGuardianIntakeBinding(req.body.coGuardianToken, {
      agencyId: await resolveAgencyIdForLink(link), publicKey
    }) : null;

    const ipAddress = getClientIpAddress(req);
    const userAgent = req.get('user-agent');
    const now = new Date();
    const retentionPolicy = await resolveRetentionPolicy(link);
    const retentionExpiresAt = buildRetentionExpiresAt({ policy: retentionPolicy, submittedAt: now });

    if (isTutoringIntake(link) || isBridgeIntake(link)) {
      const phone = String(req.body?.signerPhone || req.body?.guardian?.phone || req.body?.intakeData?.guardian?.phone || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
      if (phone.length !== 10) throw Object.assign(new Error('Enter a valid ten-digit contact phone number.'), { status: 400 });
      const emails = [req.body?.signerEmail, req.body?.guardian?.email, req.body?.intakeData?.guardian?.email].filter(value => value != null && String(value).trim());
      if (!emails.length || emails.some(email => !isValidEnrollmentEmail(email))) throw Object.assign(new Error('Enter a valid guardian email address.'), { status: 400 });
    }
    const intakeData = req.body?.intakeData ? { ...req.body.intakeData } : null;
    assertCoachingIntakeResponses(link, intakeData);
    if (intakeData) delete intakeData.guardianSubmission;
    validateIntakeMatchingPreferences(intakeData);
    stripIneligibleProviderPreference(link, intakeData);
    await validateSubmittedProviderPreferences(link, intakeData);
    let effectiveIntakeData = intakeData;
    let clientMatchPayload = null;
    if (effectiveIntakeData && linkSupportsPublicRegistrationFeatures(link)) {
      const matchPatch = await computePublicIntakeClientMatch({
        link,
        intakeData: effectiveIntakeData,
        payload: req.body || {}
      });
      clientMatchPayload = matchPatch;
      effectiveIntakeData = mergeIntakeSubmissionPatch(effectiveIntakeData, matchPatch);
    }
    const intakeDataHash = hashIntakeData(effectiveIntakeData);
    const portalGuardianId = issuedGuardianId;
    await assertClientUpdateSubmissionContext(link,{coGuardianToken:req.body?.coGuardianToken,coGuardianInviteId:submission.co_guardian_invite_id});
    assertPortalEnrollmentIdentity(submission, req.body, sessionToken);
    if (!req.body?.coGuardianToken && submission.co_guardian_invite_id) {
      coGuardianBinding = await CoGuardianInvite.resolveCoGuardianResumeBinding(submission, sessionToken, {
        agencyId: await resolveAgencyIdForLink(link), publicKey
      });
    }
    CoGuardianInvite.assertCoGuardianSubmissionBinding(submission, coGuardianBinding);
    if (coGuardianBinding) submission = await IntakeSubmission.bindCoGuardianInvite(submission.id, coGuardianBinding.invite.id);
    if (String(submission.status || '').toLowerCase() === 'submitted') {
      let downloadUrl = null;
      if (submission.combined_pdf_path) {
        try {
          downloadUrl = await StorageService.getSignedUrl(submission.combined_pdf_path, 60 * 24 * 7);
        } catch {
          downloadUrl = null;
        }
      }
      return res.status(200).json({
        success: true,
        alreadyCompleted: true,
        message: 'This release session is already completed.',
        submission,
        downloadUrl
      });
    }
    submission = await IntakeSubmission.updateById(submission.id, {
      status: 'consented',
      signer_name: normalizeName(req.body.signerName),
      signer_initials: normalizeName(req.body.signerInitials),
      signer_email: normalizeName(req.body.signerEmail) || null,
      signer_phone: normalizeName(req.body.signerPhone) || null,
      intake_data: effectiveIntakeData ? JSON.stringify(effectiveIntakeData) : null,
      intake_data_hash: intakeDataHash,
      consent_given_at: now,
      ip_address: ipAddress,
      user_agent: userAgent,
      retention_expires_at: retentionExpiresAt,
      session_token: sessionToken || null,
      client_id: issuedRoiLink?.client_id || submission.client_id || null,
      guardian_user_id: portalGuardianId || submission.guardian_user_id || null
    });

    if (issuedRoiLink?.id) {
      await ClientSchoolRoiSigningLink.markStarted({
        id: issuedRoiLink.id,
        intakeSubmissionId: submission?.id || null
      });
    }

    let provisionedAccounts = null;
    const wantsEarlyProvision = false;
    if (wantsEarlyProvision) {
      const guardian = effectiveIntakeData?.guardian || req.body?.guardian || {};
      const intakeForSelf = effectiveIntakeData?.intakeForSelf === true
        || String(guardian?.relationship || '').toLowerCase() === 'self';
      const rawClients = Array.isArray(req.body?.clients) && req.body.clients.length
        ? req.body.clients
        : (Array.isArray(effectiveIntakeData?.clients) ? effectiveIntakeData.clients : []);
      const clients = rawClients.length
        ? rawClients
        : (intakeForSelf
          ? [{
              firstName: guardian.firstName,
              lastName: guardian.lastName,
              fullName: `${guardian.firstName || ''} ${guardian.lastName || ''}`.trim(),
              dateOfBirth: effectiveIntakeData?.responses?.submission?.date_of_birth || null,
              contactPhone: guardian.phone
            }]
          : []);
      if (!clients.length || !String(guardian.email || '').trim()) {
        return res.status(400).json({
          error: { message: 'Name and email are required to start this intake account.' }
        });
      }
      try {
        const {
          clients: createdClients,
          guardianUser,
          newGuardianCreated
        } = await PublicIntakeClientService.createClientAndGuardian({
          link: { ...link, create_guardian: 1, create_client: 1 },
          payload: {
            organizationId: req.body.organizationId || link.organization_id,
            clients,
            guardian,
            intakeForSelf
          },
          options: {
            forceGuardian: true,
            allowAgencyRoot: true,
            ...(await resolveIntakeDevFillOptions(req, link, submission?.id))
          }
        });
        submission = await IntakeSubmission.updateById(submission.id, {
          client_id: createdClients?.[0]?.id || null,
          guardian_user_id: guardianUser?.id || null
        });
        provisionedAccounts = {
          clientId: createdClients?.[0]?.id || null,
          guardianUserId: guardianUser?.id || null,
          newGuardianCreated: !!newGuardianCreated,
          intakeForSelf
        };
      } catch (provisionErr) {
        console.error('[publicIntake] early office account provision failed', {
          linkId: link.id,
          message: provisionErr?.message || provisionErr
        });
        return res.status(400).json({
          error: { message: provisionErr?.message || 'Unable to create your account. Please try again.' }
        });
      }
    }

    res.status(201).json({ submission, clientMatch: clientMatchPayload, provisionedAccounts });
  } catch (error) {
    next(error);
  }
};

export const getPublicIntakeStatus = async (req, res, next) => {
  try {
    const publicKey = String(req.params.publicKey || '').trim();
    const submissionId = parseInt(req.params.submissionId, 10);
    if (!submissionId) {
      return res.status(400).json({ error: { message: 'submissionId is required' } });
    }
    const { link } = await resolvePublicIntakeContext(publicKey);
    if (!link || !link.is_active) {
      return res.status(404).json({ error: { message: 'Intake link not found' } });
    }
    const submission = await IntakeSubmission.findById(submissionId);
    if (!submission || submission.intake_link_id !== link.id) {
      return res.status(404).json({ error: { message: 'Submission not found' } });
    }
    const templates = await loadAllowedTemplates(link);
    const signedDocs = await IntakeSubmissionDocument.listBySubmissionId(submissionId);
    const signedTemplateIds = new Set(signedDocs.map((d) => d.document_template_id));
    if (isSubmissionExpired(submission, { templatesCount: templates.length })) {
      await deleteSubmissionData(submissionId);
      return res.status(410).json({ error: { message: 'This intake session has expired. Please restart the intake.' } });
    }

    let downloadUrl = null;
    if (submission.combined_pdf_path) {
      downloadUrl = await StorageService.getSignedUrl(submission.combined_pdf_path, 60 * 24 * 7);
    }

    // Multi-child submissions intentionally have no combined bundle (each
    // child owns a fully isolated per-child packet). Enumerate per-client
    // bundles unconditionally so the UI can still surface download links
    // even when combined_pdf_path is null.
    const clientBundles = [];
    try {
      const clientRows = await IntakeSubmissionClient.listBySubmissionId(submissionId);
      for (const c of clientRows || []) {
        if (c?.bundle_pdf_path) {
          try {
            const url = await StorageService.getSignedUrl(c.bundle_pdf_path, 60 * 24 * 7);
            clientBundles.push({
              clientId: c.client_id,
              clientName: c.full_name || null,
              filename: `intake-client-${c.client_id || 'unknown'}.pdf`,
              downloadUrl: url
            });
          } catch {
            // best-effort
          }
        }
      }
    } catch {
      // best-effort
    }

    let intakeData = null;
    if (submission.intake_data) {
      try {
        intakeData = typeof submission.intake_data === 'string'
          ? JSON.parse(submission.intake_data)
          : submission.intake_data;
      } catch {
        intakeData = null;
      }
    }

    if (intakeData?.responses?.submission) intakeData.responses.submission.registration_completion_portal_url = safeEnrollmentPortalUrl(intakeData.responses.submission.registration_completion_portal_url);
    const sub = intakeData?.responses?.submission && typeof intakeData.responses.submission === 'object'
      ? intakeData.responses.submission
      : {};
    // Surface registrationCompletion either when the link is a registration
    // form OR when the link is hard-bound to an event (link.company_event_id),
    // so the frontend success card can show "you're registered for X" even
    // for school-roi / school_intake flows that piggyback an event on the link.
    const linkBindsEvent = !!Number(link?.company_event_id || 0);
    const registrationCompletion =
      linkSupportsPublicRegistrationFeatures(link) || linkBindsEvent
        ? {
            newGuardianAccount: !!sub.registration_completion_new_guardian,
            loginEmail: sub.registration_completion_login_email || null,
            portalLoginUrl: safeEnrollmentPortalUrl(sub.registration_completion_portal_url),
            eventSummary: sub.registration_completion_event || null
          }
        : null;

    // Enrich with structured event metadata (title, starts_at, address)
    // pulled live from company_events when the link binds an event. The
    // frontend uses these to render a richer "You're registered for"
    // card with a calendar date row + Add-to-Calendar button without
    // having to round-trip through the registration catalog endpoint.
    if (registrationCompletion && linkBindsEvent) {
      try {
        // intake_links has no agency_id column — its organization_id IS the
        // agency for intake-scoped links.
        const aid = Number(link?.agency_id || link?.organization_id || 0) || null;
        const eid = Number(link?.company_event_id || 0) || null;
        if (aid && eid) {
          const [erows] = await pool.execute(
            `SELECT id, title, starts_at, ends_at, timezone,
                    public_location_address, event_location_name, event_location_address
             FROM company_events
             WHERE id = ? AND agency_id = ?
             LIMIT 1`,
            [eid, aid]
          );
          const er = erows?.[0];
          if (er) {
            const addr = String(er.public_location_address || '').trim()
              || [er.event_location_name, er.event_location_address].filter(Boolean).join(' — ');
            // Public-facing event page (CompanyEventPublicView). The
            // frontend can render this as a "View event page" link on
            // the success card so families can revisit details/share
            // with co-parents without digging through their email.
            const frontendBase = String(
              process.env.FRONTEND_URL ||
              process.env.CORS_ORIGIN ||
              ''
            ).replace(/\/$/, '');
            const publicEventUrl = frontendBase
              ? `${frontendBase}/company-events/${er.id}`
              : `/company-events/${er.id}`;
            registrationCompletion.event = {
              id: er.id,
              title: String(er.title || '').trim() || null,
              startsAt: er.starts_at ? new Date(er.starts_at).toISOString() : null,
              endsAt: er.ends_at ? new Date(er.ends_at).toISOString() : null,
              timezone: String(er.timezone || '').trim() || null,
              address: addr || null,
              publicEventUrl
            };
            // Backfill eventSummary if persistence hasn't finished yet
            // (status poll can race the async finalize block).
            if (!registrationCompletion.eventSummary && registrationCompletion.event.title) {
              const datePart = er.starts_at ? new Date(er.starts_at).toLocaleString() : '';
              registrationCompletion.eventSummary = [registrationCompletion.event.title, datePart]
                .filter(Boolean).join(' — ');
            }
          }
        }
      } catch (eventLookupErr) {
        console.warn('[publicIntake] registrationCompletion.event lookup failed', {
          submissionId,
          message: eventLookupErr?.message || eventLookupErr
        });
      }
    }

    const registrationReturningAutoMatch =
      sub.registration_returning_guardian_auto_match === true && String(sub.registration_returning_matched_initials || '').trim()
        ? { matched: true, initials: String(sub.registration_returning_matched_initials || '').trim() }
        : null;

    // The frontend polls this endpoint waiting for the packet to be "ready".
    // Historically it only watched `downloadUrl`, but multi-child submissions
    // intentionally never produce a combined bundle — so polling spun forever
    // even though every per-child packet was already in clientBundles. Expose
    // an explicit packetReady flag that's true whenever the submission is
    // finalized AND something downloadable exists (combined OR per-child).
    const packetReady = areAllIntakePacketsReady({
      status: submission.status, intakeData, downloadUrl, clientBundles
    });
    const emailDelivery = await readPacketCompletionDelivery(submissionId, await resolveAgencyIdForLink(link));

    res.json({
      submissionId,
      status: submission.status,
      packetReady,
      emailDelivery,
      packetNeedsReview: intakeData?.packetGeneration?.status === 'needs_review',
      totalDocuments: templates.length,
      signedTemplateIds: Array.from(signedTemplateIds),
      signedDocuments: signedDocs,
      downloadUrl,
      clientBundles,
      intakeData,
      registrationCompletion,
      registrationReturningAutoMatch
    });
  } catch (error) {
    next(error);
  }
};

export const getPublicIntakeRegistrationCatalog = async (req, res, next) => {
  try {
    const publicKey = String(req.params.publicKey || '').trim();
    const { link } = await resolvePublicIntakeContext(publicKey);
    if (!link || !link.is_active) {
      return res.status(404).json({ error: { message: 'Intake link not found' } });
    }
    if (!linkSupportsPublicRegistrationFeatures(link)) {
      return res.status(403).json({ error: { message: 'Registration catalog is not available for this link.' } });
    }
    const { agency } = await resolveIntakeOrgContext(link);
    const agencyId = Number(agency?.id || 0) || null;
    if (!agencyId) {
      return res.status(400).json({ error: { message: 'Unable to resolve agency for catalog.' } });
    }
    const agencyFlags = parseFeatureFlagsSafe(agency?.feature_flags);
    if (agencyFlags.platformPublicRegistrationEnabled === false) {
      return res.status(403).json({
        error: { message: 'Public registration is disabled for this tenant.' }
      });
    }
    const lockedCompanyEventId = Number(link.company_event_id || 0) || null;
    const items = await fetchRegistrationCatalogItems(agencyId, { lockedCompanyEventId });
    res.json({
      items: (items || []).map((row) => ({
        kind: row.kind,
        id: row.id,
        title: row.title,
        summary: row.summary,
        startsAt: row.startsAt,
        endsAt: row.endsAt,
        enrollmentOpensAt: row.enrollmentOpensAt,
        enrollmentClosesAt: row.enrollmentClosesAt,
        medicaidEligible: !!row.medicaidEligible,
        cashEligible: !!row.cashEligible
      }))
    });
  } catch (error) {
    next(error);
  }
};

export const matchPublicIntakeClient = async (req, res, next) => {
  try {
    const publicKey = String(req.params.publicKey || '').trim();
    const { link } = await resolvePublicIntakeContext(publicKey);
    if (!link || !link.is_active) {
      return res.status(404).json({ error: { message: 'Intake link not found' } });
    }
    if (!linkSupportsPublicRegistrationFeatures(link)) {
      return res.status(403).json({
        error: { message: 'Client match is only available for smart registration or intake links that include a Registration step.' }
      });
    }
    const intakeData = req.body?.intakeData || null;
    validateIntakeMatchingPreferences(intakeData);
    const match = await computePublicIntakeClientMatch({
      link,
      intakeData,
      payload: req.body || {}
    });
    res.json(match);
  } catch (error) {
    next(error);
  }
};

export const reportPublicIntakeLoginHelp = async (req, res, next) => {
  try {
    const publicKey = String(req.params.publicKey || '').trim();
    const { link } = await resolvePublicIntakeContext(publicKey);
    if (!link || !link.is_active) {
      return res.status(404).json({ error: { message: 'Intake link not found' } });
    }
    const submissionId = Number(req.body?.submissionId || 0) || null;
    const signerEmail = String(req.body?.signerEmail || '').trim().toLowerCase() || null;
    const message = String(req.body?.message || '').trim() || null;
    try {
      ActivityLogService.logActivity(
        {
          actionType: 'public_intake_login_help',
          userId: null,
          metadata: {
            intakeLinkId: link.id,
            submissionId,
            signerEmail,
            message: message ? message.slice(0, 2000) : null
          }
        },
        req
      );
    } catch {
      // best-effort
    }
    res.json({ success: true, acknowledged: true });
  } catch (error) {
    next(error);
  }
};

export const lookupPublicRegistrationAccount = async (req, res, next) => {
  try {
    const publicKey = String(req.params.publicKey || '').trim();
    if (!publicKey) return res.status(400).json({ error: { message: 'publicKey is required' } });
    const { link } = await resolvePublicIntakeContext(publicKey);
    if (!link || !link.is_active) {
      return res.status(404).json({ error: { message: 'Intake link not found' } });
    }
    if (!linkSupportsPublicRegistrationFeatures(link)) {
      return res.json({
        exists: false,
        accountState: 'new',
        message: 'Account lookup is only enabled for registration-capable links (smart registration or intake with a Registration step).'
      });
    }
    const email = String(req.query?.email || '').trim().toLowerCase();
    if (!email || !email.includes('@')) {
      return res.status(400).json({ error: { message: 'Valid email is required' } });
    }
    res.set('Cache-Control','private, no-store');
    return res.json({exists:false,accountState:'unverified',profile:null,message:'Complete the enrollment steps. Account access is confirmed privately after submission.'});
  } catch (error) {
    next(error);
  }
};

export const previewPublicTemplate = async (req, res, next) => {
  try {
    const publicKey = String(req.params.publicKey || '').trim();
    const templateId = parseInt(req.params.templateId, 10);
    if (!templateId) {
      return res.status(400).json({ error: { message: 'templateId is required' } });
    }
    const { link } = await resolvePublicIntakeContext(publicKey);
    if (!link || !link.is_active) {
      return res.status(404).json({ error: { message: 'Intake link not found' } });
    }
    const template = await loadTemplateById(link, templateId);
    if (!template) {
      return res.status(404).json({ error: { message: 'Template not found' } });
    }
    if (template.template_type !== 'pdf' || !template.file_path) {
      return res.status(400).json({ error: { message: 'Template preview is only available for PDF templates' } });
    }

    const StorageService = (await import('../services/storage.service.js')).default;
    let filePath = String(template.file_path || '').trim();
    if (filePath.startsWith('/')) filePath = filePath.substring(1);
    const templateFilename = filePath.includes('/')
      ? filePath.split('/').pop()
      : filePath.replace('templates/', '');
    const buffer = await StorageService.readTemplate(templateFilename);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Cache-Control', 'no-store');
    res.send(buffer);
  } catch (error) {
    next(error);
  }
};

export const signPublicIntakeDocument = async (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ error: { message: 'Validation failed', errors: errors.array() } });
    }

    const publicKey = String(req.params.publicKey || '').trim();
    const submissionId = parseInt(req.params.submissionId, 10);
    const templateId = parseInt(req.params.templateId, 10);
    if (!submissionId || !templateId) {
      return res.status(400).json({ error: { message: 'submissionId and templateId are required' } });
    }

    const { link } = await resolvePublicIntakeContext(publicKey);
    if (!link || !link.is_active) {
      return res.status(404).json({ error: { message: 'Intake link not found' } });
    }
    const submission = await IntakeSubmission.findById(submissionId);
    if (!submission || submission.intake_link_id !== link.id) {
      return res.status(404).json({ error: { message: 'Submission not found' } });
    }

    const template = await loadTemplateById(link, templateId);
    if (!template) {
      return res.status(404).json({ error: { message: 'Template not found' } });
    }

    const signatureData = String(req.body.signatureData || '').trim();
    if (template.document_action_type === 'signature' && !signatureData) {
      return res.status(400).json({ error: { message: 'signatureData is required for signature documents' } });
    }

    // Optional clientIndex: when the wizard knows it is signing on behalf of
    // a specific child (multi-child intake), pass clientIndex so per-child
    // tokens (printed name, dob, initials, …) are baked in correctly. The
    // frontend can call this endpoint once per child for templates with
    // child-specific tokens, ensuring child 2+ never inherits child 1's
    // prefilled values. When omitted, behavior is unchanged (clientIndex=0).
    const requestedClientIndex = (() => {
      const raw = req.body?.clientIndex;
      if (raw === undefined || raw === null || raw === '') return 0;
      const n = Number(raw);
      return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
    })();

    const existingDocs = await IntakeSubmissionDocument.listBySubmissionId(submissionId);
    // Multi-child: allow N rows for the same template (one per clientIndex)
    // by recording clientIndex into audit_trail. We only short-circuit if
    // there's already a row for this exact (template, clientIndex) pair.
    const existing = existingDocs.find((d) => {
      if (d.document_template_id !== templateId) return false;
      let trail = null;
      try {
        trail = d.audit_trail
          ? (typeof d.audit_trail === 'string' ? JSON.parse(d.audit_trail) : d.audit_trail)
          : null;
      } catch {
        trail = null;
      }
      const existingIdx = Number(trail?.clientIndex ?? 0) || 0;
      const rosterMatches = !req.body?.sharedSigningChildren
        || sameSigningChildren(trail?.sharedSigningChildren, req.body.sharedSigningChildren);
      return existingIdx === requestedClientIndex && rosterMatches;
    });
    if (existing) {
      return res.json({ success: true, document: existing, alreadySigned: true });
    }

    const now = new Date();
    const signer = buildSignerFromSubmission(submission);
    const auditTrail = await buildAuditTrail({ link, submission });
    const workflowData = {
      consent_given_at: submission.consent_given_at,
      intent_to_sign_at: now,
      identity_verified_at: null,
      finalized_at: now,
      consent_ip: submission.ip_address || null,
      intent_ip: submission.ip_address || null
    };

    const rawFieldDefs = template.field_definitions || null;
    let parsedFieldDefs = [];
    try {
      parsedFieldDefs = rawFieldDefs
        ? (typeof rawFieldDefs === 'string' ? JSON.parse(rawFieldDefs) : rawFieldDefs)
        : [];
    } catch {
      parsedFieldDefs = [];
    }
    const fieldDefinitions = Array.isArray(parsedFieldDefs) ? parsedFieldDefs : [];
    const fieldValues = req.body?.fieldValues && typeof req.body.fieldValues === 'object' ? req.body.fieldValues : {};
    let intakeData = null;
    if (submission?.intake_data) {
      try {
        intakeData = typeof submission.intake_data === 'string'
          ? JSON.parse(submission.intake_data)
          : submission.intake_data;
      } catch {
        intakeData = null;
      }
    }
    if (intakeData) {
      const baseValues = buildDocumentFieldValuesForClient({
        link,
        intakeData,
        clientIndex: requestedClientIndex,
        baseFieldValues: {}
      });
      const normalize = (val) =>
        String(val || '')
          .trim()
          .toLowerCase()
          .replace(/[\s_-]+/g, ' ');
      const normalizedBase = {};
      Object.keys(baseValues || {}).forEach((key) => {
        normalizedBase[normalize(key)] = baseValues[key];
      });
      const resolveFieldKey = (def) => def?.prefillKey || def?.prefill_key || def?.id || '';
      const getFallbackValue = (def) => {
        const key = normalize(resolveFieldKey(def));
        if (key && hasValue(normalizedBase[key])) return normalizedBase[key];
        const label = normalize(def?.label || def?.name || def?.id || '');
        if (label.includes('printed client name') || label.includes('client name')) {
          return baseValues.client_full_name
            || `${baseValues.client_first || ''} ${baseValues.client_last || ''}`.trim();
        }
        if (label.includes('relationship')) return baseValues.relationship || '';
        return '';
      };
      fieldDefinitions.forEach((def) => {
        if (!def?.id) return;
        const existing = fieldValues[def.id];
        if (hasValue(existing)) return;
        const fallback = getFallbackValue(def);
        if (hasValue(fallback)) fieldValues[def.id] = fallback;
      });
    }

    const missingFields = [];
    for (const def of fieldDefinitions) {
      if (!def || !def.required) continue;
      if (String(def.type || '').toLowerCase() === 'signature') continue;
      if (!isFieldVisible(def, fieldValues)) continue;
      if (def.type === 'date' && (def.autoToday || isPublicDateField(def))) continue;
      if (isOptionalPublicField(def)) continue;
      const val = fieldValues[def.id];
      if (def.type === 'checkbox') {
        if (val !== true) missingFields.push(def.label || def.id || 'field');
        continue;
      }
      if (def.type === 'select' || def.type === 'radio') {
        const options = Array.isArray(def.options) ? def.options : [];
        const optionValues = options.map((opt) => String(opt.value ?? opt.label ?? '')).filter(Boolean);
        if (!val || (optionValues.length > 0 && !optionValues.includes(String(val)))) {
          missingFields.push(def.label || def.id || 'field');
        }
        continue;
      }
      if (val === null || val === undefined || String(val).trim() === '') {
        missingFields.push(def.label || def.id || 'field');
      }
    }
    if (missingFields.length > 0) {
      return res.status(400).json({
        error: { message: `Missing required fields: ${missingFields.join(', ')}` }
      });
    }

    const result = await PublicIntakeSigningService.generateSignedDocument({
      template,
      signatureData: signatureData || null,
      signer,
      auditTrail,
      workflowData,
      submissionId,
      fieldDefinitions,
      fieldValues
    });

    const doc = await IntakeSubmissionDocument.create({
      intakeSubmissionId: submissionId,
      clientId: null,
      documentTemplateId: template.id,
      signedPdfPath: result.storagePath,
      pdfHash: result.pdfHash,
      signedAt: now,
      auditTrail: {
        ...auditTrail,
        documentReference: result.referenceNumber || null,
        documentName: template.name || null,
        fieldValues,
        signatureData: signatureData || null,
        // Persist clientIndex so finalize can detect per-child wizard
        // signatures and avoid the "child 2 inherits child 1's prefilled
        // tokens" bug for templates with child-specific tokens.
        clientIndex: requestedClientIndex,
        sharedSigningChildren: req.body?.sharedSigningChildren || null
      }
    });

    await IntakeSubmission.updateById(submissionId, { status: 'in_progress' });

    res.json({
      success: true,
      document: doc,
      referenceNumber: result.referenceNumber || null
    });
  } catch (error) {
    next(error);
  }
};

async function savedSchoolEnrollmentFollowUp({ link, submission, intakeData, agencyId }) {
  const steps = link.intake_steps || [];
  const canDeferInsurance = link.scope_type === 'school'
    && steps.some(step => step.type === 'insurance_info')
    && !steps.some(step => step.type === 'payment_collection' || step.paymentOnly);
  const bag = intakeData.responses?.submission || intakeData.submission || intakeData;
  const insurance = bag.insuranceInfo;
  let insuranceDeferred = false;
  try {
    await validateIntakeBilling({ link, submission, intakeData, agencyId });
    if (canDeferInsurance && (insurance?.isSelfPay !== true || hasMedicaidCoverage(insurance))) {
      const roster = intakeChildRoster(intakeData);
      insuranceDeferred = roster.some((_, index) => {
        const coverage = insuranceForIntakeClient(insurance, index, roster.length);
        const confirmed = insurance?.clientCoverages?.some(row => Number(row.clientIndex) === index && row.confirmed === true);
        return !confirmed || !coverage?.primary?.insurerName || !coverage.primary.memberId
          || !!coverage.secondary && (!coverage.secondary.insurerName || !coverage.secondary.memberId);
      });
    }
  } catch (error) {
    if (!canDeferInsurance || Number(error.status || error.statusCode) !== 400) throw error;
    insuranceDeferred = true;
  }
  const preferences = bag.communicationPreferences;
  // The communication page follows insurance on school enrollments. An
  // unsigned draft does not opt the family into any optional contact.
  const communicationsDeferred = insuranceDeferred && preferences?.signatureAccepted !== true;
  if (!communicationsDeferred) {
    await validateAndStampIntakeCommunications({ link, agencyId, intakeData, submittedAt: new Date(), preserveSignatureEvidence: true });
  }
  return { insuranceDeferred, communicationsDeferred, automaticEmailAllowed: preferences?.noAutomaticEmail !== true };
}

export async function validateSavedSchoolEnrollment({ link, submission, intakeData, agencyId, documents }) {
  const signatureError = validateRequiredSharedSignatures(link.intake_steps || [], intakeData)
    || validateMultiChildSigning({ intakeData, clients: intakeData.clients }) || validateSharedSigningCaptures(intakeData);
  if (signatureError) throw Object.assign(new Error(signatureError), { status: 400 });
  const followUp = await savedSchoolEnrollmentFollowUp({ link, submission, intakeData, agencyId });
  await validatePacketEditionsBeforeSubmission({ link, intakeData });
  validateIntakeMatchingPreferences(intakeData);
  await validateSubmittedProviderPreferences(link, intakeData);
  await validateQaIntakeGuardian({ agencyId, email: intakeData.guardian?.email });
  const org = await resolveIntakeOrgContext(link);
  if (intakeData.smartSchoolRoi) {
    const context = await buildSmartSchoolRoiContext({ link, ...org, locale: intakeData.smartSchoolRoi.locale || link.language_code });
    const response = normalizeSmartSchoolRoiResponse({ roiContext: context, intakeData });
    const validation = validateSmartSchoolRoiResponse(response);
    if (!validation.valid) throw Object.assign(new Error(`Complete the saved school release: ${validation.missing.join(', ')}`), { status: 400 });
  }
  if (intakeData.smartDisclosure) {
    const context = await buildSmartDisclosureContext({ link, ...org, locale: intakeData.smartDisclosure.locale || link.language_code });
    if (intakeData.smartDisclosure.contentHash && context.contentHash !== intakeData.smartDisclosure.contentHash) throw Object.assign(new Error('The disclosure has changed. The family must review and sign the current disclosure.'), { status: 409 });
    const validation = validateSmartDisclosureResponse(normalizeSmartDisclosureResponse({ disclosureContext: context, intakeData }));
    if (!validation.valid) throw Object.assign(new Error(`Complete the saved disclosure: ${validation.missing.join(', ')}`), { status: 400 });
  }
  const templates = await loadAllowedTemplates(link);
  const signed = new Map((documents || []).map(doc => [Number(doc.document_template_id), doc]));
  const missing = filterPacketDocumentTemplates(link, templates, intakeData).find(template => template.document_action_type === 'signature'
    && !signedPacketTemplate(template, templates, signed, link.document_translation_map || {}));
  if (missing) throw Object.assign(new Error(`The family must sign ${missing.name || 'the required document'}.`), { status: 400 });
  return followUp;
}

export const finalizePublicIntake = async (req, res, next) => {
  try {
    const emailDelivery = {
      attempted: false,
      sent: false,
      error: null
    };
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ error: { message: 'Validation failed', errors: errors.array() } });
    }

    const publicKey = String(req.params.publicKey || '').trim();
    let { link, issuedRoiLink } = await resolvePublicIntakeContext(publicKey);
    if (!link) {
      return res.status(404).json({ error: { message: 'Intake link not found' } });
    }
    if (!link.is_active && !issuedRoiLink) {
      return res.status(404).json({ error: { message: 'This link is no longer active. Please contact the school for a new link.' } });
    }
    try {
      if (!isClientUpdatePacket(link) && String(link.scope_type || '').toLowerCase() === 'school' && String(link.form_type || 'intake').toLowerCase() === 'intake') {
        const agencyIdForMaster = await AgencySchoolIntakeMaster.resolveParentAgencyIdForSchool(link.organization_id);
        if (agencyIdForMaster) {
          const masterLang = resolveRequestedMasterLanguage(
            req.body?.intakeData || req.body,
            link.language_code || 'en'
          );
          await AgencySchoolIntakeMaster.getOrCreateForAgency(agencyIdForMaster, {
            languageCode: masterLang
          });
          const refreshed = await IntakeLink.findById(link.id);
          if (refreshed) link = refreshed;
          link = await AgencySchoolIntakeMaster.applyMasterToLink(link, {
            agencyId: agencyIdForMaster,
            languageCode: masterLang
          });
        }
      }
      if (
        String(link.scope_type || '').toLowerCase() === 'agency'
        && String(link.form_type || 'intake').toLowerCase() === 'intake'
        && Number(link.inherits_office_master || 0) === 1
        && !isCoachingIntakeLink(link)
      ) {
        const agencyIdForOffice = Number(link.organization_id || 0);
        if (agencyIdForOffice) {
          await AgencyOfficeIntakeMaster.getOrCreateForAgency(agencyIdForOffice, {
            languageCode: link.language_code || 'en'
          });
          const refreshedOffice = await IntakeLink.findById(link.id);
          if (refreshedOffice) link = refreshedOffice;
          link = await AgencyOfficeIntakeMaster.applyMasterToLink(link, { agencyId: agencyIdForOffice });
        }
      }
      if (String(link.scope_type || '').toLowerCase() === 'agency') {
        link = await applyChannelMasterReadOnly(link, { id: Number(link.organization_id || 0) });
      }
    } catch (inheritErr) {
      console.warn('[publicIntake] finalize master inherit failed', inheritErr?.message || inheritErr);
    }

    const submissionId = parseInt(req.params.submissionId || req.body.submissionId, 10);
    if (!submissionId) {
      return res.status(400).json({ error: { message: 'submissionId is required' } });
    }

    applySmartRoiPayloadFallback(req.body);

    const submission = await IntakeSubmission.findById(submissionId);
    if (!submission || submission.intake_link_id !== link.id) {
      return res.status(404).json({ error: { message: 'Submission not found' } });
    }
    const staffAcceptance = staffEnrollmentAcceptance(req, submissionId, link.id);
    if (staffAcceptance) {
      if (Number(link.organization_id) !== staffAcceptance.schoolOrganizationId || Number(await resolveAgencyIdForLink(link)) !== staffAcceptance.agencyId) return res.status(403).json({ error: { message: 'This enrollment school or agency changed. Refresh and review its current scope before accepting.' } });
      if (savedEnrollmentRevision(submission) !== staffAcceptance.revision) return res.status(409).json({ error: { message: 'The saved enrollment changed. Refresh and review it again before accepting.' } });
      const problems = savedEnrollmentProblems(submission, link, req.body);
      if (problems.length) return res.status(409).json({ error: { message: problems.join(' ') } });
      const followUp = await validateSavedSchoolEnrollment({ link, submission, intakeData: structuredClone(req.body.intakeData), agencyId: staffAcceptance.agencyId,
        documents: await IntakeSubmissionDocument.listBySubmissionId(submissionId) });
      if (['insuranceDeferred', 'communicationsDeferred'].some(key => !!followUp?.[key] !== !!staffAcceptance[key])
        || (followUp?.automaticEmailAllowed === false) !== (staffAcceptance.automaticEmailAllowed === false)) {
        return res.status(409).json({ error: { message: 'The enrollment follow-up needs changed. Refresh and review before finalizing.' } });
      }
      deferSavedEnrollmentAnswers(req.body.intakeData, staffAcceptance);
    }
    const coGuardianToken = String(req.body?.coGuardianToken || '').trim();
    const issuedGuardianId = issuedRoiLink?.id
      ? await resolveIssuedRoiConsentSigner({ req, issuedLink: issuedRoiLink, clientId: issuedRoiLink.client_id, submissionGuardianId: submission.guardian_user_id })
      : null;
    assertIssuedRoiSessionBinding({ issuedLink: issuedRoiLink, submission, guardianUserId: issuedGuardianId,
      sessionToken: String(req.body?.sessionToken || req.headers?.['x-intake-session'] || '').trim() });
    await assertClientUpdateSubmissionContext(link,{coGuardianToken,coGuardianInviteId:submission.co_guardian_invite_id});
    const boundClientUpdate=await assertClientUpdateSubmissionContext(link,{coGuardianToken,coGuardianInviteId:submission.co_guardian_invite_id});
    if (!staffAcceptance) assertPortalEnrollmentIdentity(submission, req.body, req.body?.sessionToken || req.headers?.['x-intake-session']);
    const coGuardianScope = { agencyId: (coGuardianToken || submission.co_guardian_invite_id) ? await resolveAgencyIdForLink(link) : null, publicKey };
    const resumeSessionToken = String(req.body?.sessionToken || req.headers['x-intake-session'] || '').trim();
    const coGuardianBinding = coGuardianToken
      ? await CoGuardianInvite.resolveCoGuardianIntakeBinding(coGuardianToken, coGuardianScope)
      : submission.co_guardian_invite_id ? await CoGuardianInvite.resolveCoGuardianResumeBinding(submission, resumeSessionToken, coGuardianScope) : null;
    CoGuardianInvite.assertCoGuardianSubmissionBinding(submission, coGuardianBinding);
    if (coGuardianBinding) {
      if (!matchesIntakeSession(String(req.body?.sessionToken || req.headers['x-intake-session'] || ''), submission.session_token)) {
        return res.status(403).json({ error: { message: 'A valid intake session is required' } });
      }
      if (!coGuardianBinding.clients.length) return res.status(410).json({ error: { message: 'This invitation no longer has a linked dependent. Contact the care team.' } });
      const invitedEmail = String(coGuardianBinding.invite.invited_email || '').toLowerCase();
      if (String(req.body?.guardian?.email || '').trim().toLowerCase() !== invitedEmail) {
        return res.status(400).json({ error: { message: 'Use the email address on your invitation, or request a corrected invitation.' } });
      }
      assertInvitedEnrollmentChildren(coGuardianBinding.clients, req.body?.clients, req.body?.intakeData?.responses?.clients);
      assertInvitedEnrollmentChildren(coGuardianBinding.clients, req.body?.intakeData?.clients);
      await IntakeSubmission.bindCoGuardianInvite(submission.id, coGuardianBinding.invite.id);
    }

    const billingSteps = (Array.isArray(link.intake_steps) ? link.intake_steps : []).some(step => ['insurance_info','payment_collection'].includes(step.type));
    if (billingSteps) {
      if (!staffAcceptance && !matchesIntakeSession(String(req.body?.sessionToken || req.headers['x-intake-session'] || ''), submission.session_token)) return res.status(403).json({ error: { message: 'A valid intake session is required' } });
      if (!staffAcceptance && String(submission.status) !== 'submitted') await validateIntakeBilling({ link, submission, intakeData: req.body?.intakeData || submission.intake_data, agencyId: await resolveAgencyIdForLink(link), insuranceOnFileApproved: !!coGuardianBinding?.clients?.length && coGuardianBinding.clients.every(c => c.insurance_on_file) });
    }

    const allAllowedTemplates = await loadAllowedTemplates(link);
    if (isDocumentFreeCoachingInquiry(link, allAllowedTemplates)
      && !matchesIntakeSession(String(req.body?.sessionToken || req.headers['x-intake-session'] || ''), submission.session_token)) {
      return res.status(403).json({error:{message:'A valid intake session is required'}});
    }
    const isEmbeddedSmartRoiFinalize = Boolean(
      hasProgrammedSchoolRoiStep(link)
      && req.body?.intakeData?.smartSchoolRoi
    );
    const isStandaloneSmartDisclosure = isSmartDisclosureForm(link);
    if (isSubmissionExpired(submission, { templatesCount: allAllowedTemplates.length })) {
      if (!staffAcceptance) await deleteSubmissionData(submissionId);
      return res.status(410).json({ error: { message: 'This intake session has expired. Please restart the intake.' } });
    }

    // Idempotent retry: if already submitted, return existing result (no duplicate work, no data loss)
    const isJobApplication = String(link.form_type || '').toLowerCase() === 'job_application';
    if (String(submission.status || '').toLowerCase() === 'submitted') {
      if (isDocumentFreeCoachingInquiry(link, allAllowedTemplates)) {
        return res.json({success:true,status:'submitted',submissionId,documentFreeSubmission:true});
      }
      if (isJobApplication && submission.guardian_user_id) {
        let downloadUrl = null;
        if (submission.combined_pdf_path) {
          try {
            downloadUrl = await StorageService.getSignedUrl(submission.combined_pdf_path, 60 * 24 * 7);
          } catch {
            downloadUrl = null;
          }
        }
        return res.json({
          success: true,
          submission,
          jobApplicationSubmitted: true,
          candidateId: submission.guardian_user_id,
          downloadUrl,
          clientBundles: []
        });
      }
      // A completed first sibling is not completion of the entire enrollment.
      const _existingClientRows = await IntakeSubmissionClient.listBySubmissionId(submissionId);
      const _hasAnyPerChildBundle = (_existingClientRows || []).some((c) => c?.bundle_pdf_path);
      // Additional-guardian persistence (including demographic review) precedes
      // each bundle. A partial sibling bundle or a failed background pass must
      // never short-circuit the remaining parent's enrollment work on retry.
      const _storedIntakeData = parseSubmissionIntakeData(submission) || {};
      const _coGuardianArtifactsComplete = !coGuardianBinding || (
        _storedIntakeData.packetGeneration?.status !== 'needs_review'
        && coGuardianBinding.clients.every(client =>
          (_existingClientRows || []).some(row => Number(row.client_id) === Number(client.id) && row.bundle_pdf_path)
          || (coGuardianBinding.clients.length === 1 && submission.combined_pdf_path))
      );
      const _firstGuardianArtifactsComplete = coGuardianBinding || !link.create_client
        || submissionArtifactsComplete(submission, _existingClientRows || [], submittedChildCount(submission.intake_data));
      if ((submission.combined_pdf_path || _hasAnyPerChildBundle) && _coGuardianArtifactsComplete && _firstGuardianArtifactsComplete) {
        let downloadUrl = null;
        if (submission.combined_pdf_path) {
          try {
            downloadUrl = await StorageService.getSignedUrl(submission.combined_pdf_path, 60 * 24 * 7);
          } catch {
            // best-effort
          }
        }
        const clientBundles = [];
        for (const c of _existingClientRows || []) {
          if (c?.bundle_pdf_path) {
            try {
              const url = await StorageService.getSignedUrl(c.bundle_pdf_path, 60 * 24 * 7);
              clientBundles.push({
                clientId: c.client_id,
                clientName: c.full_name || null,
                filename: `intake-client-${c.client_id || 'unknown'}.pdf`,
                downloadUrl: url
              });
            } catch {
              // best-effort
            }
          }
        }
        const signedDocs = await IntakeSubmissionDocument.listBySubmissionId(submissionId);
        if (issuedRoiLink?.id) {
          let phiDocs = [];
          try {
            phiDocs = await ClientPhiDocument.listByIntakeSubmissionId(submissionId);
          } catch {
            phiDocs = [];
          }
          await ClientSchoolRoiSigningLink.markCompleted({
            id: issuedRoiLink.id,
            intakeSubmissionId: submissionId,
            signedAt: submission.submitted_at || submission.updated_at || new Date(),
            completedClientPhiDocumentId: phiDocs?.[0]?.id || null
          });
        }
        for (const c of _existingClientRows || []) {
          if (c?.client_id && !coGuardianBinding) {
            await repairSmartSchoolRoiClientDateOfBirthFromSubmission({
              submission,
              link,
              clientId: c.client_id
            });
          }
        }
        return res.json({
          success: true,
          submission,
          documents: signedDocs || [],
          downloadUrl,
          clientBundles
        });
      }
    }

    if (String(submission.status).toLowerCase() === 'submitted' && parseSubmissionIntakeData(submission)?.staffAcceptance) {
      return res.json({ success: true, status: 'processing', submissionId });
    }

    if (link.create_client && !isEmbeddedSmartRoiFinalize && !isStandaloneSmartDisclosure) {
      const rawClients = Array.isArray(req.body?.clients) && req.body.clients.length
        ? req.body.clients
        : (req.body?.client ? [req.body.client] : []);
      if (!rawClients.length || !String(rawClients?.[0]?.fullName || '').trim()) {
        return res.status(400).json({ error: { message: 'Client full name is required.' } });
      }
    }
    if (!isEmbeddedSmartRoiFinalize && !isStandaloneSmartDisclosure) {
      const gEmail = String(req.body?.guardian?.email || '').trim();
      const gFirst = String(req.body?.guardian?.firstName || '').trim();
      const gLast = String(req.body?.guardian?.lastName || '').trim();
      if (isJobApplication) {
        if (!gEmail || !gFirst || !gLast) {
          return res.status(400).json({ error: { message: 'First name, last name, and email are required.' } });
        }
      } else {
        if (!gEmail || !gFirst) {
          return res.status(400).json({ error: { message: 'Guardian name and email are required.' } });
        }
      }
    } else if (isStandaloneSmartDisclosure) {
      const g = req.body?.guardian || {};
      const signerName = String(
        req.body?.signerName
        || [g.firstName, g.lastName].filter(Boolean).join(' ')
        || g.firstName
        || ''
      ).trim();
      const signerEmail = String(req.body?.signerEmail || g.email || '').trim();
      if (!signerName || !signerEmail || !signerEmail.includes('@')) {
        return res.status(400).json({ error: { message: 'Signer name and email are required.' } });
      }
    }

    const currentRoster = intakeChildRoster(req.body?.intakeData || {});
    if (currentRoster.length > 1) {
      const latestSignatures = new Map();
      for (const doc of await IntakeSubmissionDocument.listBySubmissionId(submissionId)) {
        if (!doc.client_id) latestSignatures.set(doc.document_template_id, doc);
      }
      for (const doc of latestSignatures.values()) {
        let trail = doc.audit_trail || {};
        if (typeof trail === 'string') { try { trail = JSON.parse(trail); } catch { trail = {}; } }
        if (trail.sharedSigningChildren && !sameSigningChildren(trail.sharedSigningChildren, currentRoster)) {
          return res.status(400).json({ error: { message: 'A child’s details changed after signing. Please review and sign the shared forms again.' } });
        }
      }
    }

    const now = new Date();
    let intakeData = req.body?.intakeData ? { ...req.body.intakeData } : null;
    assertCoachingIntakeResponses(link, intakeData);
    if (intakeData) {
      delete intakeData.guardianSubmission;
      delete intakeData.staffAcceptance;
      if (staffAcceptance) intakeData.staffAcceptance = staffAcceptanceMetadata(staffAcceptance);
    }
    let assignedDisclosureMarker=link.custom_messages||{};if(typeof assignedDisclosureMarker==='string'){try{assignedDisclosureMarker=JSON.parse(assignedDisclosureMarker);}catch{assignedDisclosureMarker={};}}
    const assignedSmartDisclosure=!!(boundClientUpdate&&isStandaloneSmartDisclosure&&assignedDisclosureMarker.disclosureContentHash);
    if(assignedSmartDisclosure){
      const assignedClient=await Client.findById(boundClientUpdate.attachClientId,{includeSensitive:true});
      if(submission.client_id&&Number(submission.client_id)!==Number(boundClientUpdate.attachClientId)||req.body?.clientId&&Number(req.body.clientId)!==Number(boundClientUpdate.attachClientId))throw Object.assign(new Error('This disclosure belongs to a different client.'),{status:403});
      const assignedOrg=await resolveIntakeOrgContext(link,{issuedRoiLink,boundClient:assignedClient});
      const assignedContext=await buildSmartDisclosureContext({link,boundClient:assignedClient,...assignedOrg,locale:assignedDisclosureMarker.disclosureLocale});
      intakeData=assertAssignedSmartDisclosureEvidence({link,binding:boundClientUpdate,disclosureContext:assignedContext,intakeData,clientId:boundClientUpdate.attachClientId,guardianUserId:submission.guardian_user_id});
      const assignedValidation=validateSmartDisclosureResponse(normalizeSmartDisclosureResponse({disclosureContext:assignedContext,intakeData,signedAt:now}));
      if(!assignedValidation.valid)throw Object.assign(new Error(`Missing required disclosure responses: ${assignedValidation.missing.join(', ')}`),{status:400});
    }
    const hiringChoiceInput = intakeData?.applicantProfile?.hiringNotifications || intakeData?.responses?.submission?.applicantProfile?.hiringNotifications || intakeData?.submission?.applicantProfile?.hiringNotifications || {channel:'email'};
    if(isJobApplication)validateHiringChoice(hiringChoiceInput,await hiringCommunicationContext(await resolveAgencyIdForLink(link)));
    validateIntakeMatchingPreferences(intakeData);
    if (!staffAcceptance?.communicationsDeferred) await validateAndStampIntakeCommunications({ link, agencyId: await resolveAgencyIdForLink(link), intakeData, submittedAt: now, preserveSignatureEvidence: !!staffAcceptance });
    const sharedSigningError = validateMultiChildSigning({ intakeData: intakeData || {}, clients: req.body?.clients })
      || validateSharedSigningCaptures(intakeData || {});
    if (sharedSigningError) return res.status(400).json({ error: { message: sharedSigningError } });
    const requiredSharedSteps = (link.intake_steps || []).filter(step =>
      isIntakeStepVisibleForClientMatch(step, extractRegistrationClientMatchFromIntakeData(intakeData), link)
      && matchesShowIf(step.showIf, mergeShowIfValues(
        intakeData?.responses?.submission || intakeData?.submission || {},
        intakeData?.responses?.guardian || {}
      )));
    const requiredSignatureError = (isBridgeIntake(link) || coGuardianBinding || intakeChildRoster(intakeData || {}).length > 1)
      ? validateRequiredSharedSignatures(requiredSharedSteps, intakeData || {}) : null;
    if (requiredSignatureError) return res.status(400).json({ error: { message: requiredSignatureError } });
    // Validate editions before saving a submitted state or creating any family records.
    await validatePacketEditionsBeforeSubmission({ link, intakeData });
    if (link.create_client && link.create_guardian) {
      await validateQaIntakeGuardian({ agencyId: await resolveAgencyIdForLink(link), email: req.body?.guardian?.email || intakeData?.guardian?.email });
    }
    stripIneligibleProviderPreference(link,intakeData);
    await validateSubmittedProviderPreferences(link,intakeData);
    validateTutoringIntakeSubmission(link, intakeData, req.body?.guardian?.email || intakeData?.guardian?.email || submission?.signer_email,
      req.body?.guardian?.phone || intakeData?.guardian?.phone || submission?.signer_phone);
    validateOfficeCareReason(link, intakeData);

    await prepareLearningPacket(intakeData,link);
    // Inject the link-bound company_event_id as a synthetic registration
    // selection BEFORE we hash + persist intakeData. This way the saved
    // intake_data row is the same one downstream (ticket PDF, event
    // placeholders, registration_completion_event) reads, so a future
    // status poll, retry, or rebuildIntakeBundle picks up the same event
    // without needing to know about the link binding separately.
    ensureLinkBoundCompanyEventSelection(intakeData, link);
    if (!staffAcceptance) stampInsuranceAuthorizationSignatureMeta(intakeData, req, now);
    const packetDocumentTemplates = filterPacketDocumentTemplates(link, allAllowedTemplates, intakeData);
    if (coGuardianBinding || currentRoster.length > 1) {
      const signed = new Map((await IntakeSubmissionDocument.listBySubmissionId(submissionId)).map(doc => [Number(doc.document_template_id), doc]));
      const missing = packetDocumentTemplates.find(template => !signedPacketTemplate(template, allAllowedTemplates, signed, link.document_translation_map || {}));
      if (missing) return res.status(400).json({ error: { message: `Please review and sign ${missing.name || 'the required document'} before completing enrollment.` } });
    }
    const retentionPolicy = await resolveRetentionPolicy(link);
    const retentionExpiresAt = buildRetentionExpiresAt({ policy: retentionPolicy, submittedAt: now });
    const intakeDataHash = hashIntakeData(intakeData);
    let updatedSubmission = await IntakeSubmission.updateById(submissionId, {
      ...enrollmentSignerIdentity(submission, req.body?.guardian, intakeData),
      status: assignedSmartDisclosure ? 'in_progress' : isSmartSchoolRoiForm(link) ? 'consented' : 'submitted',
      submitted_at: assignedSmartDisclosure || isSmartSchoolRoiForm(link) ? null : now,
      intake_data: intakeData ? JSON.stringify(intakeData) : null,
      intake_data_hash: intakeDataHash,
      retention_expires_at: retentionExpiresAt,
      ...(staffAcceptance ? {} : { session_token: String(req.body?.sessionToken || '').trim() || null })
    }, { claimFinalization: String(submission.status).toLowerCase() !== 'submitted', expectedIntakeDataHash: submission.intake_data_hash ?? null, staffAcceptanceContext: staffAcceptance });
    if (!updatedSubmission) return res.status(409).json({ error: { message: 'This saved enrollment changed or was submitted elsewhere. Refresh and review its current status before trying again.' } });

    if (isDocumentFreeCoachingInquiry(link, allAllowedTemplates)) {
      try { await notifyCoachingInquiry(link, updatedSubmission); }
      catch (error) { console.warn('[coaching inquiry] Owner notification failed; request remains in agency setup.', {submissionId,code:error.code || null}); }
      return res.json({success:true,status:'submitted',submissionId,documentFreeSubmission:true});
    }

    // Job application: create candidate, migrate uploads, return success (no client, no document validation)
    if (isJobApplication) {
      const agencyId = parseInt(link.organization_id, 10);
      if (!agencyId) {
        return res.status(400).json({ error: { message: 'Job application link is not associated with an organization.' } });
      }
      const gFirst = String(req.body?.guardian?.firstName || '').trim();
      const gLast = String(req.body?.guardian?.lastName || '').trim();
      const gEmail = String(req.body?.guardian?.email || '').trim();
      const gPhone = req.body?.guardian?.phoneNumber !== undefined ? String(req.body.guardian.phoneNumber || '').trim()
  : req.body?.guardian?.phone !== undefined ? String(req.body.guardian.phone || '').trim() : null;
      const jobAppCtx = parseJobApplicationContext(intakeData, link);
      const jobAppErr = validateJobApplicationSubmission(link, jobAppCtx);
      if (jobAppErr) {
        return res.status(400).json({ error: { message: jobAppErr } });
      }
      const {
        coverLetterText,
        resumeText,
        referencesJson,
        fluentLanguagesJson,
        jobAcknowledged,
        referencesConsentJson,
        applicantProfile
      } = jobAppCtx;

      const {
        user,
        reused: reusedApplicant,
        wasArchived: unarchivedForApplication,
        isCurrentEmployee
      } = await resolveOrCreateJobApplicantUser({
        email: gEmail,
        firstName: gFirst,
        lastName: gLast,
        phoneNumber: gPhone || null,
        agencyId,
        role: 'provider'
      });

      let jobDescriptionId = link.job_description_id ? parseInt(link.job_description_id, 10) : null;
      if (!jobDescriptionId) {
        const fallbackTitle = String(link?.title || '').replace(/^apply:\s*/i, '').trim();
        if (fallbackTitle) {
          try {
            const [rows] = await pool.execute(
              `SELECT id
                 FROM hiring_job_descriptions
                WHERE agency_id = ?
                  AND LOWER(TRIM(title)) = LOWER(TRIM(?))
                ORDER BY is_active DESC, updated_at DESC, id DESC
                LIMIT 1`,
              [agencyId, fallbackTitle]
            );
            jobDescriptionId = Number(rows?.[0]?.id || 0) || null;
          } catch {
            jobDescriptionId = null;
          }
        }
      }
      let jdForAck = null;
      if (jobDescriptionId) {
        const jd = await HiringJobDescription.findById(jobDescriptionId);
        if (!jd || Number(jd.agency_id) !== Number(agencyId)) {
          jobDescriptionId = null;
        } else {
          jdForAck = jd;
        }
      }
      const requiresJobAck = !!(
        jdForAck && (
          String(jdForAck.description_text || '').trim()
          || jobDescriptionSectionsHaveContent(jdForAck.description_sections_json)
          || String(jdForAck.storage_path || '').trim()
        )
      );
      if (requiresJobAck && !jobAcknowledged) {
        return res.status(400).json({
          error: { message: 'Please acknowledge that you have read the job description before continuing.' }
        });
      }
      const credMode = String(jdForAck?.credential_mode || 'none').trim().toLowerCase();
      if (credMode === 'mandatory') {
        if (!String(applicantProfile?.credential || '').trim() || !String(applicantProfile?.licenseNumber || '').trim()) {
          return res.status(400).json({
            error: { message: 'Credential and license number are required for this role.' }
          });
        }
      }
      await HiringProfile.upsert({
        candidateUserId: user.id,
        stage: 'applied',
        appliedRole: null,
        source: 'job_application_link',
        jobDescriptionId: jobDescriptionId || null,
        coverLetterText,
        referencesJson,
        referencesConsentJson,
        referencesConsentAt: new Date().toISOString().slice(0, 19).replace('T', ' '),
        fluentLanguagesJson,
        jobAcknowledged,
        credential: applicantProfile?.credential || null,
        licenseNumber: applicantProfile?.licenseNumber || null,
        bestTimeToContact: applicantProfile?.bestTimeToContact || null,
        interviewAvailability: applicantProfile?.interviewAvailability || null,
        independentlyCredentialed: applicantProfile?.independentlyCredentialed,
        groupPracticeInsurances: applicantProfile?.groupPracticeInsurances || null,
        willingToSupervise: applicantProfile?.willingToSupervise
      });

      try {
        const { importJobApplicationIntoUserAccount } = await import('../services/hiringApplicationImport.service.js');
        await importJobApplicationIntoUserAccount({
          userId: user.id,
          agencyId: Number(link.organization_id || link.agency_id || agency?.id || 0) || null,
          intakeData: req.body?.intakeData || req.body || {},
          coverLetter: coverLetterText || null
        });
      } catch (importErr) {
        console.warn('[job_application] profile import failed:', importErr?.message || importErr);
      }

      await saveHiringChoice({userId:user.id,agencyId,input:hiringChoiceInput,source:'application',ip:req.ip,userAgent:req.get('user-agent')});

      // Migrate intake_submission_uploads to user_admin_docs
      let uploadRows = [];
      try {
        const [rows] = await pool.execute(
          `SELECT id, storage_path, original_filename, mime_type, upload_label,
                  is_encrypted, encryption_key_id, encryption_wrapped_key, encryption_iv, encryption_auth_tag, encryption_aad
           FROM intake_submission_uploads WHERE intake_submission_id = ?`,
          [submissionId]
        );
        uploadRows = rows || [];
      } catch (e) {
        if (e?.code !== 'ER_NO_SUCH_TABLE') throw e;
      }

      const applicationDocuments = [];
      let hasResumeDoc = false;
      for (const row of uploadRows) {
        const storagePath = String(row?.storage_path || '').trim();
        if (!storagePath) continue;
        let fileBuffer;
        try {
          fileBuffer = await StorageService.readObject(storagePath);
        } catch (e) {
          // best-effort: skip if file missing
          continue;
        }
        if (Number(row?.is_encrypted) === 1 && row?.encryption_wrapped_key && row?.encryption_iv && row?.encryption_auth_tag) {
          try {
            fileBuffer = await DocumentEncryptionService.decryptBuffer({
              encryptedBuffer: fileBuffer,
              encryptionKeyId: row.encryption_key_id || null,
              encryptionWrappedKeyB64: row.encryption_wrapped_key,
              encryptionIvB64: row.encryption_iv,
              encryptionAuthTagB64: row.encryption_auth_tag,
              aad: row.encryption_aad || undefined
            });
          } catch (e) {
            continue;
          }
        }
        const originalName = row.original_filename || 'upload';
        const mimeType = row.mime_type || 'application/octet-stream';
        const uniqueSuffix = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
        const safeExt = originalName.includes('.') ? `.${originalName.split('.').pop()}` : '';
        const filename = `application-${user.id}-${uniqueSuffix}${safeExt}`;
        const storageResult = await StorageService.saveAdminDoc(fileBuffer, filename, mimeType);
        const labelBlob = `${row.upload_label || ''} ${originalName}`.toLowerCase();
        let docType = 'application_material';
        if (labelBlob.includes('resume') || /\bcv\b/.test(labelBlob)) docType = 'resume';
        else if (labelBlob.includes('cover')) docType = 'cover_letter';
        if (docType === 'resume') hasResumeDoc = true;
        const [docInsert] = await pool.execute(
          `INSERT INTO user_admin_docs (user_id, title, doc_type, storage_path, original_name, mime_type, created_by_user_id)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [user.id, row.upload_label || 'Application material', docType, storageResult.relativePath, originalName, mimeType, user.id]
        );
        if (docInsert?.insertId) applicationDocuments.push({ id: docInsert.insertId, title: docType === 'resume' ? 'Resume' : docType === 'cover_letter' ? 'Cover letter' : 'Application material', name: originalName });
        if (docType === 'resume' && docInsert?.insertId) {
          try {
            const extraction = await extractResumeTextFromUpload({ buffer: fileBuffer, mimeType });
            await HiringResumeParse.upsertByResumeDocId({
              candidateUserId: user.id,
              resumeDocId: docInsert.insertId,
              method: extraction.method,
              status: extraction.status,
              extractedText: extraction.text || null,
              extractedJson: null,
              errorText: extraction.errorText || null,
              createdByUserId: user.id
            });
          } catch (e) {
            if (e?.code !== 'ER_NO_SUCH_TABLE') {
              // best-effort parse; do not block application
            }
          }
        }
      }
      if (!hasResumeDoc && resumeText) {
        try {
          const resumeBuffer = Buffer.from(resumeText, 'utf8');
          const uniqueSuffix = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
          const filename = `resume-${user.id}-${uniqueSuffix}.txt`;
          const storageResult = await StorageService.saveAdminDoc(resumeBuffer, filename, 'text/plain');
          let resumeDocId = null;
          const [pasteInsert] = await pool.execute(
            `INSERT INTO user_admin_docs (user_id, title, doc_type, storage_path, original_name, mime_type, created_by_user_id)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [user.id, 'Resume (pasted text)', 'resume', storageResult.relativePath, 'resume.txt', 'text/plain', user.id]
          );
          resumeDocId = Number(pasteInsert?.insertId || 0) || null;
          if (resumeDocId) {
            applicationDocuments.push({ id: resumeDocId, title: 'Resume', name: 'resume.txt' });
            try {
              await HiringResumeParse.upsertByResumeDocId({
                candidateUserId: user.id,
                resumeDocId,
                method: 'plain_text',
                status: 'completed',
                extractedText: resumeText,
                extractedJson: null,
                errorText: null,
                createdByUserId: user.id
              });
            } catch (e) {
              if (e?.code !== 'ER_NO_SUCH_TABLE') throw e;
            }
          }
        } catch {
          // best effort
        }
      }

      try {
        const releaseSig = String(jobAppCtx.referenceReleaseSignature || '').trim();
        if (releaseSig) {
          const agencyRow = await Agency.findById(agencyId).catch(() => null);
          const pdfBuf = await buildReferenceReleasePdfBuffer({
            agency: agencyRow,
            agencyName: String(agencyRow?.name || agencyRow?.official_name || 'the organization').trim() || 'the organization',
            applicantName: `${gFirst} ${gLast}`.trim(),
            applicantEmail: gEmail,
            jobTitle: String(jdForAck?.title || link?.title || '').trim(),
            signatureDataUrl: releaseSig,
            signedAt: now,
            references: Array.isArray(referencesJson) ? referencesJson : [],
            accentHex: '#1a8c54'
          });
          const filename = `reference-release-${user.id}-${Date.now()}.pdf`;
          const storageResult = await StorageService.saveAdminDoc(pdfBuf, filename, 'application/pdf');
          await pool.execute(
            `INSERT INTO user_admin_docs (user_id, title, doc_type, storage_path, original_name, mime_type, created_by_user_id, is_legal_hold)
             VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
            [user.id, 'Reference Release', 'reference_release', storageResult.relativePath, filename, 'application/pdf', user.id]
          );
        }
      } catch (releaseErr) {
        try {
          const releaseSig = String(jobAppCtx.referenceReleaseSignature || '').trim();
          if (releaseSig) {
            const agencyRow = await Agency.findById(agencyId).catch(() => null);
            const pdfBuf = await buildReferenceReleasePdfBuffer({
              agency: agencyRow,
              agencyName: String(agencyRow?.name || agencyRow?.official_name || 'the organization').trim() || 'the organization',
              applicantName: `${gFirst} ${gLast}`.trim(),
              applicantEmail: gEmail,
              jobTitle: String(jdForAck?.title || link?.title || '').trim(),
              signatureDataUrl: releaseSig,
              signedAt: now,
              references: Array.isArray(referencesJson) ? referencesJson : []
            });
            const filename = `reference-release-${user.id}-${Date.now()}.pdf`;
            const storageResult = await StorageService.saveAdminDoc(pdfBuf, filename, 'application/pdf');
            await pool.execute(
              `INSERT INTO user_admin_docs (user_id, title, doc_type, storage_path, original_name, mime_type, created_by_user_id)
               VALUES (?, ?, ?, ?, ?, ?, ?)`,
              [user.id, 'Reference Release', 'reference_release', storageResult.relativePath, filename, 'application/pdf', user.id]
            );
          }
        } catch {
          console.warn('[job_application] reference release PDF failed', releaseErr?.message || releaseErr);
        }
      }

      if (coverLetterText && !applicationDocuments.some(doc => doc.title === 'Cover letter')) {
        const filename = `application-${user.id}-${crypto.randomUUID()}.txt`;
        const stored = await StorageService.saveAdminDoc(Buffer.from(coverLetterText, 'utf8'), filename, 'text/plain');
        const [insert] = await pool.execute(
          `INSERT INTO user_admin_docs (user_id, title, doc_type, storage_path, original_name, mime_type, created_by_user_id)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [user.id, 'Cover letter (pasted text)', 'cover_letter', stored.relativePath, 'cover-letter.txt', 'text/plain', user.id]
        );
        applicationDocuments.push({ id: insert.insertId, title: 'Cover letter', name: 'cover-letter.txt' });
      }
      // Keep file-only job descriptions with this application even if the job
      // later changes or the original upload is replaced.
      if (jdForAck?.storage_path && !String(jdForAck.description_text || '').trim() && !jobDescriptionSectionsHaveContent(jdForAck.description_sections_json)) {
        const bytes = await StorageService.readObject(jdForAck.storage_path);
        const mime = jdForAck.mime_type || 'application/pdf';
        const stored = await StorageService.saveAdminDoc(bytes, `application-${user.id}-${crypto.randomUUID()}.pdf`, mime);
        const [insert] = await pool.execute(
          `INSERT INTO user_admin_docs (user_id, title, doc_type, storage_path, original_name, mime_type, created_by_user_id)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [user.id, 'Job description at application', 'application_material', stored.relativePath, jdForAck.original_name || 'job-description.pdf', mime, user.id]
        );
        applicationDocuments.push({ id: insert.insertId, title: 'Job description at application', name: jdForAck.original_name || 'job-description.pdf', kind: 'job_description' });
      }

      intakeData.applicationRecord = applicationSnapshot({
        applicant: { firstName: gFirst, lastName: gLast, email: gEmail, phone: gPhone },
        job: jdForAck, documents: applicationDocuments, signature: jobAppCtx.referenceReleaseSignature,
        submittedAt: new Date().toISOString()
      });
      await IntakeSubmission.updateById(submissionId, { guardian_user_id: user.id,
        signer_name: `${gFirst} ${gLast}`.trim(), signer_email: gEmail, signer_phone: gPhone,
        intake_data: intakeData, intake_data_hash: crypto.createHash('sha256').update(JSON.stringify(intakeData)).digest('hex') });
      let applicationSubmission = await IntakeSubmission.findById(submissionId);
      applicationSubmission.registration_receipt_token = await issueApplicationReceiptToken(applicationSubmission);
      let applicationDownloadUrl = null;
      let answersPdfBuffer = null;
      try {
        const answersPdf = await buildAnswersPdfBuffer({ link, intakeData, submissionId, submission: applicationSubmission });
        answersPdfBuffer = answersPdf || null;
        if (answersPdf) {
          const bundleHash = DocumentSigningService.calculatePDFHash(answersPdf);
          const bundleResult = await StorageService.saveIntakeBundle({
            submissionId,
            fileBuffer: answersPdf,
            filename: `job-application-${submissionId}.pdf`
          });
          await IntakeSubmission.updateById(submissionId, {
            combined_pdf_path: bundleResult.relativePath,
            combined_pdf_hash: bundleHash
          });
          applicationDownloadUrl = await StorageService.getSignedUrl(bundleResult.relativePath, 60 * 24 * 7);
          try {
            const receiptName = `job-application-receipt-${user.id}-${Date.now()}.pdf`;
            const receiptStore = await StorageService.saveAdminDoc(answersPdf, receiptName, 'application/pdf');
            await pool.execute(
              `INSERT INTO user_admin_docs (user_id, title, doc_type, storage_path, original_name, mime_type, created_by_user_id, is_legal_hold)
               VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
              [
                user.id,
                'Job application receipt',
                'application_receipt',
                receiptStore.relativePath,
                receiptName,
                'application/pdf',
                user.id
              ]
            );
          } catch (receiptDocErr) {
            console.warn('[job_application] receipt admin doc failed:', receiptDocErr?.message || receiptDocErr);
          }
        }
      } catch {
        // best effort: application can still submit without bundle generation
      }
      try {
        const jd = jobDescriptionId ? await HiringJobDescription.findById(jobDescriptionId) : null;
        const jobTitle = String(jd?.title || link?.title || 'Job application').trim();
        await sendJobApplicationReceivedEmail({
          agencyId,
          applicantUser: user,
          jobDescription: jd,
          pdfBuffer: answersPdfBuffer,
          jobTitle,
          submissionId,
          jobDescriptionId: jobDescriptionId || jd?.id || null
        });
      } catch {
        // best-effort applicant confirmation email
      }
      try {
        const {queueApplicantAdminNotice}=await import('../services/applicantAdminNotices.service.js');
        await queueApplicantAdminNotice({agencyId,candidateId:user.id,submissionId});
      } catch(error) {
        console.warn('[job_application] administrator notice needs review', error?.code || error?.name);
      }


      return res.json({
        success: true,
        submission: await IntakeSubmission.findById(submissionId),
        jobApplicationSubmitted: true,
        candidateId: user.id,
        reusedExistingAccount: !!reusedApplicant,
        unarchivedForApplication: !!unarchivedForApplication,
        downloadUrl: applicationDownloadUrl,
        clientBundles: []
      });
    }

    if (isSmartSchoolRoiForm(link)) {
      const signatureData = String(req.body?.signatureData || '').trim();
      if (!signatureData) {
        return res.status(400).json({ error: { message: 'Signature is required to complete this release.' } });
      }
      let effectiveClientId = Number(updatedSubmission?.client_id || issuedRoiLink?.client_id || 0) || null;
      if (!effectiveClientId) {
        try {
          const submissionClientRows = await IntakeSubmissionClient.listBySubmissionId(submissionId);
          effectiveClientId = Number(submissionClientRows?.find((row) => Number(row?.client_id || 0) > 0)?.client_id || 0) || null;
        } catch {
          effectiveClientId = null;
        }
      }
      if (!effectiveClientId && link.create_client) {
        const rawClients = Array.isArray(req.body?.clients) && req.body.clients.length
          ? req.body.clients
          : (req.body?.client ? [req.body.client] : []);
        const firstClientName = String(rawClients?.[0]?.fullName || '').trim();
        if (firstClientName) {
          const { clients, guardianUser } = await PublicIntakeClientService.createClientAndGuardian({
            link,
            payload: req.body,
            options: await resolveIntakeDevFillOptions(req, link, submissionId)
          });
          const createdClientId = Number(clients?.[0]?.id || 0) || null;
          if (createdClientId) {
            effectiveClientId = createdClientId;
            updatedSubmission = await IntakeSubmission.updateById(submissionId, {
              client_id: createdClientId,
              guardian_user_id: guardianUser?.id || updatedSubmission?.guardian_user_id || null
            });
          }
        }
      }
      if (effectiveClientId && !updatedSubmission?.client_id) {
        updatedSubmission = await IntakeSubmission.updateById(submissionId, { client_id: effectiveClientId });
      }
      if (!effectiveClientId) {
        return res.status(400).json({ error: { message: 'Smart school ROI links must be bound to a client.' } });
      }

      const boundClient = await Client.findById(effectiveClientId, { includeSensitive: true });
      if (!boundClient?.id) {
        return res.status(404).json({ error: { message: 'Bound client not found.' } });
      }

      const consentGuardianId = await resolveIssuedRoiConsentSigner({ req, issuedLink: issuedRoiLink, clientId: boundClient.id, submissionGuardianId: updatedSubmission.guardian_user_id });
      if (consentGuardianId && Number(updatedSubmission.guardian_user_id) !== Number(consentGuardianId)) {
        updatedSubmission = await IntakeSubmission.updateById(submissionId, { guardian_user_id: consentGuardianId });
      }
      await assertGuardianRoiSigner({ clientId: boundClient.id, guardianUserId: consentGuardianId });

      const { organization, agency } = await resolveIntakeOrgContext(link, { issuedRoiLink, boundClient });
      const roiContext = await buildSmartSchoolRoiContext({
        link,
        boundClient,
        organization,
        agency,
        templates: allAllowedTemplates,
        issuedConfig: issuedRoiLink?.roi_context_json?.issuedConfig || issuedRoiLink?.roi_context_json || null
      });
      const selectedTemplate = await resolveSmartSchoolRoiTemplate({ roiContext, templates: allAllowedTemplates });
      if (!selectedTemplate?.id) {
        return res.status(400).json({ error: { message: 'No active document template is available for Smart School ROI finalization.' } });
      }
      const effectiveRoiContext = roiContext?.documentTemplate?.id
        ? roiContext
        : {
            ...roiContext,
            documentTemplate: {
              id: Number(selectedTemplate.id),
              name: selectedTemplate.name || 'School Release of Information',
              documentType: selectedTemplate.document_type || 'school_roi'
            }
          };

      const roiResponse = normalizeSmartSchoolRoiResponse({
        roiContext: effectiveRoiContext,
        intakeData,
        signedAt: now
      });
      const roiValidation = validateSmartSchoolRoiResponse(roiResponse);
      if (!roiValidation.valid) {
        return res.status(400).json({
          error: {
            message: `Missing required smart ROI responses: ${roiValidation.missing.join(', ')}`
          }
        });
      }
      try {
        await persistClientDateOfBirthIfMissing({
          clientId: boundClient.id,
          dateOfBirth: roiResponse.clientDateOfBirth
        });
      } catch (dobErr) {
        console.error('[publicIntake] client DOB persist failed (smart roi)', {
          clientId: boundClient.id,
          message: dobErr?.message
        });
      }

      const signer = buildSignerFromSubmission(updatedSubmission);
      const workflowData = buildWorkflowData({ submission: { ...updatedSubmission, submitted_at: now } });
      const auditTrail = await buildAuditTrail({
        link,
        submission: {
          ...updatedSubmission,
          submitted_at: now,
          client_name: roiResponse.clientFullName || boundClient.full_name || null
        }
      });
      const signedResult = await PublicIntakeSigningService.generateSignedDocument({
        template: {
          ...selectedTemplate,
          template_type: 'html',
          html_content: buildSmartSchoolRoiHtml({
            roiContext: effectiveRoiContext,
            response: roiResponse,
            signedAt: now
          }),
          document_action_type: 'signature',
          signature_x: null,
          signature_y: null,
          signature_width: null,
          signature_height: null,
          signature_page: null
        },
        signatureData,
        signer,
        branding: {
          schoolName: effectiveRoiContext?.school?.name || '',
          agencyName: effectiveRoiContext?.agency?.name || '',
          schoolLogoKey: effectiveRoiContext?.school?.logoUrl || '',
          agencyLogoKey: effectiveRoiContext?.agency?.logoUrl || ''
        },
        auditTrail: {
          ...auditTrail,
          smartSchoolRoi: true,
          roiResponse
        },
        workflowData,
        submissionId,
        fieldDefinitions: [],
        fieldValues: {}
      });

      const intakeClientRow = await IntakeSubmissionClient.create({
        intakeSubmissionId: submissionId,
        clientId: boundClient.id,
        fullName: roiResponse.clientFullName || boundClient.full_name || boundClient.initials || `Client ${boundClient.id}`,
        initials: boundClient.initials || null,
        contactPhone: boundClient.contact_phone || null
      });
      if (intakeClientRow?.id) {
        await IntakeSubmissionClient.updateById(intakeClientRow.id, {
          bundle_pdf_path: signedResult.storagePath,
          bundle_pdf_hash: signedResult.pdfHash
        });
      }

      const documentRow = await IntakeSubmissionDocument.create({
        intakeSubmissionId: submissionId,
        clientId: boundClient.id,
        documentTemplateId: selectedTemplate.id,
        signedPdfPath: signedResult.storagePath,
        pdfHash: signedResult.pdfHash,
        signedAt: now,
        auditTrail: {
          ...auditTrail,
          documentReference: signedResult.referenceNumber || null,
          documentName: selectedTemplate.name || null,
          smartSchoolRoi: true,
          roiResponse,
          signatureData
        }
      });

      const schoolOrganizationId =
        Number(boundClient.organization_id || link.organization_id || organization?.id || 0) || null;
      const roiDocTitle = effectiveRoiContext?.school?.name
        ? `${effectiveRoiContext.school.name} - Release of Information (Signed)`
        : `${selectedTemplate.name || 'School ROI'} (Signed)`;
      const phiDocAttach = await attachSignedPdfToClient({
        clientId: boundClient.id,
        link,
        clientRow: boundClient,
        storagePath: signedResult.storagePath,
        originalName: roiDocTitle,
        intakeSubmissionId: submissionId,
        expiresAt: retentionExpiresAt,
        ipAddress: updatedSubmission.ip_address,
        agencyIdOverride: boundClient.agency_id || agency?.id || null,
        schoolOrganizationIdOverride: schoolOrganizationId || boundClient.agency_id || agency?.id || null,
        auditMetadata: { submissionId, templateId: selectedTemplate.id, smartSchoolRoi: true },
        callerLabel: 'public_intake_smart_school_roi'
      });
      if (!phiDocAttach?.ok) throw new Error('Unable to attach the signed school release to the child. Please retry or contact the office.');
      const phiDoc = phiDocAttach.phiDoc || null;

      const accessUpdates = await applySmartSchoolRoiAccessDecisions({
        clientId: boundClient.id,
        schoolOrganizationId: schoolOrganizationId || 0,
        response: roiResponse,
        guardianUserId: consentGuardianId, submissionId, signedAt: now,
        actorUserId: null
      });

      try {
        await applyClientRoiCompletion({
          clientId: boundClient.id,
          signedAt: now,
          actorUserId: null
        });
      } catch (error) {
        console.error('applyClientRoiCompletion failed — applying direct roi_expires_at fallback', {
          clientId: boundClient.id,
          submissionId,
          signingLinkId: issuedRoiLink?.id || null,
          error: error?.message || error,
          stack: error?.stack
        });
        try {
          const roiFallbackExpiry = new Date(now);
          roiFallbackExpiry.setUTCFullYear(roiFallbackExpiry.getUTCFullYear() + 3);
          await Client.update(boundClient.id, { roi_expires_at: roiFallbackExpiry });
        } catch (fallbackErr) {
          console.error('roi_expires_at direct fallback also failed', {
            clientId: boundClient.id,
            error: fallbackErr?.message
          });
        }
      }

      await IntakeSubmission.updateById(submissionId, {
        combined_pdf_path: signedResult.storagePath,
        combined_pdf_hash: signedResult.pdfHash,
        status: 'submitted',
        submitted_at: now,
        // Staff-issued recipient + existing permitted relationship; not signer-entered email.
        ...(!updatedSubmission.guardian_user_id && issuedRoiLink?.id
          ? { guardian_user_id: consentGuardianId }
          : {})
      });

      if (issuedRoiLink?.id) {
        await ClientSchoolRoiSigningLink.updatePayload({
          id: issuedRoiLink.id,
          intakeSubmissionId: submissionId,
          roiContext,
          roiResponse,
          accessAppliedAt: now
        });
        await ClientSchoolRoiSigningLink.markCompleted({
          id: issuedRoiLink.id,
          intakeSubmissionId: submissionId,
          signedAt: now,
          completedClientPhiDocumentId: phiDoc?.id || null
        });
      }

      await logAuditEvent(req, {
        actionType: 'smart_school_roi_permissions_applied',
        agencyId: boundClient.agency_id || agency?.id || null,
        metadata: {
          clientId: boundClient.id,
          schoolOrganizationId,
          issuedRoiLinkId: issuedRoiLink?.id || null,
          packetReleaseAllowed: roiResponse.packetReleaseAllowed,
          schoolSchedulingSafetyLogisticsAuthorized: roiResponse.schoolSchedulingSafetyLogisticsAuthorized === true,
          approvedStaffCount: roiResponse.approvedStaffCount || 0,
          deniedStaffCount: roiResponse.deniedStaffCount || 0,
          accessUpdates
        }
      });
      await notifySchoolRoiCompletedForBackoffice({
        agencyId: boundClient.agency_id || agency?.id || null,
        clientId: boundClient.id,
        clientLabel: boundClient.full_name || boundClient.initials || boundClient.identifier_code || `Client ${boundClient.id}`,
        schoolLabel: roiContext?.school?.name || boundClient.organization_name || organization?.name || 'school'
      });
      try {
        await persistGuardianProfileForClient({
          clientId: boundClient.id,
          payload: req.body || {},
          intakeData,
          submission: updatedSubmission,
          source: 'smart_school_roi'
        });
        const guardianProfile = extractGuardianProfileFromPayload({
          payload: req.body || {},
          intakeData,
          submission: updatedSubmission
        });
        if (guardianProfile?.email) {
          await ensureGuardianAccountLinkedForClient({
            clientId: boundClient.id,
            profile: guardianProfile,
            accessEnabled: false
          });
        }
      } catch (persistErr) {
        console.error('[publicIntake] guardian profile persist failed (smart roi)', {
          clientId: boundClient.id,
          message: persistErr?.message
        });
      }

      const downloadUrl = await StorageService.getSignedUrl(signedResult.storagePath, 60 * 24 * 7);
      if (updatedSubmission.signer_email && downloadUrl) {
        emailDelivery.attempted = true;
        const signerName = String(updatedSubmission.signer_name || '').trim() || 'Signer';
        const clientName = clientEmailLabel({ full_name: roiResponse.clientFullName || boundClient.full_name, initials: boundClient.initials });
        const schoolName = String(roiContext?.school?.name || '').trim() || 'School';
        const subject = `${clientName} - School ROI Completed`;
        const text = `${signerName}, your school release of information is complete.\n\nClient: ${clientName}\nSchool: ${schoolName}\n\nDownload your signed copy:\n${downloadUrl}\n\nThis link expires in 7 days.`;
        const html = `
          <div style="font-family:Arial,sans-serif;line-height:1.5;color:#111;">
            <p>${escapeHtml(signerName)}, your school release of information is complete.</p>
            <p><strong>Client:</strong> ${escapeHtml(clientName)}<br/><strong>School:</strong> ${escapeHtml(schoolName)}</p>
            <p><a href="${downloadUrl}" style="display:inline-block;padding:10px 14px;background:#2c3e50;color:#fff;text-decoration:none;border-radius:6px;">Download Signed School ROI</a></p>
            <p style="color:#777;">This link expires in 7 days.</p>
          </div>
        `.trim();
        try {
          const sendResult = await sendSchoolRoiEmail({
            agencyId: boundClient.agency_id || agency?.id,
            to: updatedSubmission.signer_email, subject, text, html,
            source: 'auto', clientId: boundClient.id,
            templateType: 'school_roi_signer_completion', linkUrl: downloadUrl
          });
          Object.assign(emailDelivery, schoolRoiDelivery(sendResult));
        } catch (emailErr) {
          emailDelivery.error = String(emailErr?.message || '').includes('timeout')
            ? 'send_timeout'
            : 'send_failed';
        }
      }
      return res.json({
        success: true,
        submission: await IntakeSubmission.findById(submissionId),
        documents: [documentRow],
        downloadUrl,
        emailDelivery,
        clientBundles: [{
          clientId: boundClient.id,
          clientName: roiResponse.clientFullName || boundClient.full_name || null,
          filename: `school-roi-${boundClient.id}.pdf`,
          downloadUrl
        }]
      });
    }

    // Smart Disclosure (standalone form_type) — Hogwarts-gated living disclosure.
    if (isSmartDisclosureForm(link)) {
      const boundClientId = Number(
        boundClientUpdate?.attachClientId
        || issuedRoiLink?.client_id
        || updatedSubmission.client_id
        || req.body?.clientId
        || 0
      );
      if(boundClientUpdate&&((updatedSubmission.client_id&&Number(updatedSubmission.client_id)!==boundClientId)||(req.body?.clientId&&Number(req.body.clientId)!==boundClientId)))throw Object.assign(new Error('This disclosure belongs to a different client.'),{status:403});
      const boundClient = boundClientId ? await Client.findById(boundClientId, { includeSensitive: true }) : null;
      let disclosureBinding=link.custom_messages||{};if(typeof disclosureBinding==='string'){try{disclosureBinding=JSON.parse(disclosureBinding);}catch{disclosureBinding={};}}
      const disclosureContext = await buildSmartDisclosureContext({
        link,
        boundClient,
        organization,
        agency,
        locale: disclosureBinding.disclosureLocale || intakeData?.smartDisclosure?.locale || link.language_code || 'en'
      });
      if (!disclosureContext) {
        return res.status(400).json({ error: { message: 'Smart Disclosure is not enabled for this school yet.' } });
      }
      const guardedDisclosureData=assertAssignedSmartDisclosureEvidence({link,binding:boundClientUpdate,disclosureContext,intakeData,clientId:boundClientId,guardianUserId:updatedSubmission.guardian_user_id});
      const disclosureResponse = normalizeSmartDisclosureResponse({
        disclosureContext,
        intakeData:guardedDisclosureData,
        signedAt: now
      });
      const disclosureValidation = validateSmartDisclosureResponse(disclosureResponse);
      if (!disclosureValidation.valid) {
        return res.status(400).json({
          error: { message: `Missing required disclosure responses: ${disclosureValidation.missing.join(', ')}` }
        });
      }
      if(boundClientUpdate&&(!updatedSubmission.client_id||!updatedSubmission.guardian_user_id))updatedSubmission=await IntakeSubmission.updateById(submissionId,{client_id:boundClientId,guardian_user_id:boundClientUpdate.guardianUserId});
      const brand = await resolvePacketBrandChrome(agency || {}, { packetKind: disclosureContext.school ? 'school' : 'office' }).catch(() => null);
      const html = buildSmartDisclosureHtml({
        disclosureContext,
        logoDataUrl: brand?.headerLogoDataUrl || brand?.headerImageDataUrl || '',
        response: disclosureResponse,
        signedAt: now
      });
      const signer = buildSignerFromSubmission(updatedSubmission);
      const signedResult = await PublicIntakeSigningService.generateSignedDocument({
        template: {
          id: null,
          name: 'Disclosure Statement',
          template_type: 'html',
          html_content: html,
          document_action_type: 'signature',
          document_type: 'disclosure'
        },
        signatureData: disclosureResponse.signatureData || req.body?.signatureData || null,
        signer,
        auditTrail: await buildAuditTrail({
          link,
          submission: {
            ...updatedSubmission,
            submitted_at: now,
            client_name: boundClient?.full_name || null
          }
        }),
        workflowData: buildWorkflowData({ submission: { ...updatedSubmission, submitted_at: now } }),
        submissionId
      });
      await IntakeSubmissionDocument.create({
        intakeSubmissionId: submissionId,
        clientId: boundClient?.id || null,
        documentTemplateId: null,
        signedPdfPath: signedResult.storagePath,
        pdfHash: signedResult.pdfHash,
        signedAt: now,
        auditTrail: {
          smartDisclosure: true,
          disclosureResponse,
          documentReference: signedResult.referenceNumber || null
        }
      });
      let phiDoc = null;
      if (boundClient?.id) {
        const phiDocAttach = await attachSignedPdfToClient({
          clientId: boundClient.id,
          link,
          clientRow: boundClient,
          agencyIdOverride: boundClient.agency_id || agency?.id || null,
          schoolOrganizationIdOverride: boundClient.organization_id || organization?.id || null,
          storagePath: signedResult.storagePath,
          originalName: 'Disclosure Statement (Signed)',
          documentTitle: 'Disclosure Statement (Signed)',
          documentType: 'disclosure',
          mimeType: 'application/pdf',
          intakeSubmissionId: submissionId,
          auditMetadata: { submissionId, kind: 'smart_disclosure' },
          callerLabel: 'public_intake_smart_disclosure'
        });
        phiDoc = phiDocAttach?.phiDoc || null;
        await persistDisclosureAcknowledgement({
          clientId: boundClient.id,
          agencyId: boundClient.agency_id || agency?.id,
          schoolOrganizationId: boundClient.organization_id || organization?.id || null,
          intakeSubmissionId: submissionId,
          clientPhiDocumentId: phiDoc?.id || null,
          languageCode: disclosureResponse.locale,
          signedAt: now,
          signerName: disclosureResponse.signerName || updatedSubmission.signer_name || null,
          signerEmail: disclosureResponse.signerEmail || updatedSubmission.signer_email || null,
          contentHash: disclosureResponse.contentHash,
          providers: disclosureResponse.providers
        });
      }
      await IntakeSubmission.updateById(submissionId, {
        combined_pdf_path: signedResult.storagePath,
        status: 'submitted',
        submitted_at: now
      }).catch(() => {});
      let downloadUrl = null;
      try {
        downloadUrl = await StorageService.getSignedUrl(signedResult.storagePath, 60 * 24 * 7);
      } catch {
        downloadUrl = null;
      }
      return res.json({
        success: true,
        submission: await IntakeSubmission.findById(submissionId),
        downloadUrl,
        smartDisclosure: true,
        clientBundles: boundClient?.id ? [{
          clientId: boundClient.id,
          clientName: boundClient.full_name || null,
          filename: 'disclosure-signed.pdf',
          downloadUrl
        }] : []
      });
    }

    let newGuardianCreated = false;
    let newGuardianTemporaryPassword = null;
    let newGuardianPasswordlessLoginUrl = null;
    let createdClients = [];
    let returningAutoMatchInitialsForEmail = '';
    let coGuardianInviteResult = null;
    if (coGuardianBinding) {
      const accepted = await CoGuardianInvite.acceptCoGuardianInvite({ token: coGuardianToken,
        ...(coGuardianToken ? {} : { resume: { ...coGuardianScope, submissionId, sessionToken: resumeSessionToken } }),
        contact: req.body?.guardian || {}, createPortal: !!link.create_guardian, enrollmentCompleted: true });
      createdClients = coGuardianBinding.clients;
      const acceptedGuardianId = accepted.acceptedUserId || coGuardianBinding.acceptedUserId;
      const guardian = acceptedGuardianId ? await User.findById(acceptedGuardianId) : null;
      updatedSubmission = await IntakeSubmission.updateById(submissionId, {
        client_id: createdClients[0].id,
        guardian_user_id: guardian?.id || accepted.acceptedUserId || coGuardianBinding.acceptedUserId || null
      });
      newGuardianCreated = accepted.created === true;
      newGuardianTemporaryPassword = accepted.portalAccess?.password || null;
      // Server-attributed context accompanies this guardian's separate answers.
      // It does not change the child's demographic record or the first parent's submission.
      intakeData = { ...intakeData, guardianSubmission: {
        kind: 'additional_guardian', inviteId: coGuardianBinding.invite.id,
        guardianUserId: guardian?.id || null, submissionId,
        clientIds: createdClients.map(client => Number(client.id))
      } };
      updatedSubmission = await IntakeSubmission.updateById(submissionId, {
        intake_data: JSON.stringify(intakeData), intake_data_hash: hashIntakeData(intakeData)
      });
      const preference = intakeData?.responses?.submission?.paymentInfo || intakeData?.submission?.paymentInfo;
      if (guardian?.id && preference?.arrangement) {
        const { saveGuardianPaymentPreference } = await import('../services/familyLedger/guardianPreferences.js');
        for (const client of createdClients) await saveGuardianPaymentPreference({agencyId:client.agency_id,clientId:client.id,userId:guardian.id,
          arrangement:preference.arrangement,percent:preference.arrangementPercent,notes:preference.arrangementNotes});
      }
    }
    if (link.create_client && !createdClients.length) {
      // Restore every saved sibling before retrying document generation.
      if (updatedSubmission.client_id) {
        const {resolveClientUpdatePacketBinding}=await import('../services/clientUpdate.service.js');
        const binding=await resolveClientUpdatePacketBinding(link);
        if(binding) {
          if(Number(binding.attachClientId)!==Number(updatedSubmission.client_id))throw Object.assign(new Error('The update client binding changed.'),{status:409});
          const existing=await Client.findById(binding.attachClientId,{includeSensitive:true});
          createdClients=existing?[existing]:[];
        }else createdClients = await restoreSubmissionRoster(updatedSubmission, submittedChildCount(intakeData), await resolveAgencyIdForLink(link));
      }
      if (!createdClients.length) {
      const attachInfo = await resolveIntakeExistingClientAttach({
        link,
        intakeData,
        payload: req.body,
        submission: updatedSubmission
      });
      if (attachInfo.attachClientId) {
        const existingClient = await Client.findById(attachInfo.attachClientId, { includeSensitive: true });
        if (existingClient?.id) {
          const {reactivateClientForActivity}=await import('../services/clientReactivation.service.js');
          const reopened=await reactivateClientForActivity({clientId:existingClient.id,agencyId:existingClient.agency_id,trigger:'form_submission',sourceId:`intake:${submissionId}`,actorUserId:null,occurredAt:updatedSubmission.submitted_at});
          if(reopened.reactivated){existingClient.status=reopened.status;existingClient.client_status_id=reopened.clientStatusId;}
          // Returning-family-with-new-sibling support. resolveIntakeExistingClientAttach
          // only inspects payload.clients[0] when deciding whether to attach to a
          // returning client, so any additional siblings the parent submitted in the
          // SAME packet (payload.clients[1..N]) used to be silently dropped here:
          // `createdClients = [existingClient]` discarded everything else, and the
          // downstream per-client signing loop, per-client packet attach loop, and
          // per-child completion email sections never saw them. This matches the
          // historical Carter/Carmen Bleem report and submission 300's
          // "Client1 Example" matched + "Client Example2" lost. Now we explicitly
          // create the additional siblings via createAdditionalSiblingClients
          // (no guardian provisioning — that runs once across the full set below)
          // and concat onto createdClients so every child the parent submitted gets
          // a real client_id and rides the rest of finalize like a fresh-family
          // submission. See DIGITAL_FORMS_INTAKE_CONTRACT.md §11.
          const submittedClients = Array.isArray(req.body?.clients) ? req.body.clients : [];
          let newSiblings = [];
          if (submittedClients.length > 1 && !['client_renewal', 'client_update'].includes(attachInfo.attachSource)) {
            try {
              const siblingResult = await PublicIntakeClientService.createAdditionalSiblingClients({
                link,
                payload: req.body,
                siblings: submittedClients.slice(1)
              });
              newSiblings = Array.isArray(siblingResult?.clients) ? siblingResult.clients : [];
              if (newSiblings.length) {
                console.info('[publicIntake] returning-family matched + created brand-new siblings (school-roi flow)', {
                  submissionId,
                  matchedClientId: existingClient.id,
                  matchSource: attachInfo.attachSource,
                  submittedClientCount: submittedClients.length,
                  siblingsCreatedIds: newSiblings.map((s) => s.id)
                });
              }
            } catch (siblingErr) {
              // Do NOT block the matched attach + guardian provisioning if
              // sibling creation fails (e.g. a single bad sibling payload).
              // We loudly log so the gap is attributable, and downstream
              // smoke + per_child_bundle_path checks will surface the missing
              // child too. Better: matched child's packet still lands today,
              // sibling can be re-finalized via support tooling tomorrow.
              console.error('[publicIntake] createAdditionalSiblingClients failed (school-roi flow) — matched client will proceed, additional siblings dropped', {
                submissionId,
                matchedClientId: existingClient.id,
                attemptedSiblingCount: submittedClients.length - 1,
                error: siblingErr?.message || siblingErr,
                stack: siblingErr?.stack
              });
              newSiblings = [];
            }
          }

          const allClientsForGuardian = [existingClient, ...newSiblings];
          const {
            guardianUser,
            newGuardianCreated: ngCreated,
            newGuardianTemporaryPassword: ngpw,
            newGuardianPasswordlessLoginUrl: ngMagic
          } = attachInfo.attachSource === 'client_update'
            ? { guardianUser: { id: attachInfo.guardianUserId }, newGuardianCreated: false }
            : await PublicIntakeClientService.provisionGuardianForIntakeClients({
                link,
                agencyId: attachInfo.agencyIdResolved,
                clients: allClientsForGuardian,
                payload: req.body
              });
          createdClients = allClientsForGuardian;
          newGuardianCreated = !!ngCreated;
          newGuardianTemporaryPassword = ngpw || null;
          newGuardianPasswordlessLoginUrl = ngMagic || null;
          if (attachInfo.attachSource === 'returning_auto') {
            returningAutoMatchInitialsForEmail = attachInfo.returningMatchInitials || '';
            try {
              await Client.update(existingClient.id, {
                last_returning_match_submission_id: submissionId
              });
            } catch (auditErr) {
              console.warn('[publicIntake] last_returning_match_submission_id update failed', {
                clientId: existingClient.id,
                message: auditErr?.message
              });
            }
          }
          if (attachInfo.mergePatch && Object.keys(attachInfo.mergePatch).length) {
            intakeData = mergeIntakeSubmissionPatch(intakeData || { responses: { submission: {} } }, attachInfo.mergePatch);
            updatedSubmission = await IntakeSubmission.updateById(submissionId, {
              client_id: existingClient.id,
              guardian_user_id: guardianUser?.id || null,
              intake_data: JSON.stringify(intakeData),
              intake_data_hash: hashIntakeData(intakeData)
            });
          } else {
            updatedSubmission = await IntakeSubmission.updateById(submissionId, {
              client_id: existingClient.id,
              guardian_user_id: guardianUser?.id || null
            });
          }
        } else {
          const {
            clients,
            guardianUser,
            newGuardianCreated: ngCreated,
            newGuardianTemporaryPassword: ngpw,
            newGuardianPasswordlessLoginUrl: ngMagic
          } = await PublicIntakeClientService.createClientAndGuardian({
            link,
            payload: req.body,
            options: await resolveIntakeDevFillOptions(req, link, submissionId)
          });
          createdClients = clients || [];
          newGuardianCreated = !!ngCreated;
          newGuardianTemporaryPassword = ngpw || null;
          newGuardianPasswordlessLoginUrl = ngMagic || null;
          updatedSubmission = await IntakeSubmission.updateById(submissionId, {
            client_id: createdClients?.[0]?.id || null,
            guardian_user_id: guardianUser?.id || null
          });
        }
      } else {
        const {
          clients,
          guardianUser,
          newGuardianCreated: ngCreated,
          newGuardianTemporaryPassword: ngpw,
          newGuardianPasswordlessLoginUrl: ngMagic
        } = await PublicIntakeClientService.createClientAndGuardian({
          link,
          payload: req.body,
          options: await resolveIntakeDevFillOptions(req, link, submissionId)
        });
        createdClients = clients || [];
        newGuardianCreated = !!ngCreated;
        newGuardianTemporaryPassword = ngpw || null;
        newGuardianPasswordlessLoginUrl = ngMagic || null;
        updatedSubmission = await IntakeSubmission.updateById(submissionId, {
          client_id: createdClients?.[0]?.id || null,
          guardian_user_id: guardianUser?.id || null
        });
      }
      } // end if (!createdClients.length)
    }

    // Persist the entire roster before any appointment or document work can fail.
    await persistSubmissionRoster(submissionId, createdClients);
    const familyBinding = parseSubmissionIntakeData(submission)?.portalEnrollment;
    if (familyBinding && Number(familyBinding.userId) === Number(updatedSubmission.guardian_user_id)) {
      for (const created of createdClients) {
        if (Number(created.agency_id) !== Number(familyBinding.agencyId)) continue;
        try { await linkVerifiedPortalEnrollment({clientId:created.id,agencyId:created.agency_id,userId:familyBinding.userId}); }
        catch (error) { console.warn('[publicIntake] linked identity review deferred', error.code || 'review_required'); }
      }
    }
    await attachSubmittedProviderHold(link,intakeData,createdClients,updatedSubmission,req.body?.providerHoldToken);

    const signedDocs = await IntakeSubmissionDocument.listBySubmissionId(submissionId);
    const signedByTemplate = new Map(signedDocs.map((d) => [d.document_template_id, d]));

    // Build a bidirectional translation lookup (en↔es) from document_translation_map.
    // Two mismatches are possible:
    //   (a) intake_steps references English ID but user signed the Spanish version
    //   (b) collectAllowedTemplateIds added the Spanish ID to allAllowedTemplates and
    //       filterPacketDocumentTemplates returned it as required, but user signed English
    const docTranslationMap = (link.document_translation_map && typeof link.document_translation_map === 'object')
      ? link.document_translation_map
      : {};
    const esIdForEnId = {};
    const enIdForEsId = {};
    for (const [enKey, esVal] of Object.entries(docTranslationMap)) {
      const enId = Number(enKey);
      const esId = Number(esVal);
      if (enId > 0 && esId > 0) {
        esIdForEnId[enId] = esId;
        enIdForEsId[esId] = enId;
      }
    }

    const missingTemplates = [];
    for (const t of packetDocumentTemplates) {
      const esId = esIdForEnId[t.id];
      const enId = enIdForEsId[t.id];
      const signed = signedByTemplate.has(t.id)
        || (esId && signedByTemplate.has(esId))
        || (enId && signedByTemplate.has(enId));
      if (!signed) missingTemplates.push(t);
    }

    if (missingTemplates.length > 0) {
      // Count-based safety valve: if the number of signed documents equals the number
      // of required documents, the client completed every signing step. A remaining
      // mismatch is almost certainly a template-ID swap (translation map edge case or
      // link config drift) rather than a genuinely unsigned document. Log and proceed
      // rather than blocking someone who made it through the entire intake.
      if (signedDocs.length >= packetDocumentTemplates.length) {
        console.warn('[publicIntake] document template ID mismatch; signed count satisfies required count — proceeding', {
          submissionId,
          missingTemplateIds: missingTemplates.map((t) => t.id),
          signedTemplateIds: signedDocs.map((d) => d.document_template_id)
        });
      } else {
        return res.status(400).json({ error: { message: `Missing signed document for ${missingTemplates[0].name || 'document'}` } });
      }
    }

    const signer = buildSignerFromSubmission(updatedSubmission);
    // Resolve signed records with bidirectional translation fallback. If strict mapping
    // still leaves gaps (count-based pass above), fall back to all signed docs so the
    // combined PDF includes every page the client actually signed.
    const signedDocsOrdered = packetDocumentTemplates.map((t) => {
      const esId = esIdForEnId[t.id];
      const enId = enIdForEsId[t.id];
      return signedByTemplate.get(t.id)
        || (esId ? signedByTemplate.get(esId) : null)
        || (enId ? signedByTemplate.get(enId) : null)
        || null;
    }).filter(Boolean);
    const effectiveSignedDocs = signedDocsOrdered.length > 0 ? signedDocsOrdered : signedDocs;
    const pdfPaths = [];
    const clientBundles = [];
    const workflowData = buildWorkflowData({ submission: { ...updatedSubmission, submitted_at: now } });

    for (const entry of effectiveSignedDocs) {
      if (entry?.signed_pdf_path) {
        pdfPaths.push(entry.signed_pdf_path);
      }
    }

    const sharedOrgContext = await resolveIntakeOrgContext(link, { issuedRoiLink, boundClient: null });
    const sharedDocumentClients = createdClients.length ? createdClients
      : [{ id: updatedSubmission.client_id || issuedRoiLink?.client_id }];
    const embeddedRoiPromise = buildSharedIntakeDocuments({
      clients: sharedDocumentClients,
      intakeData,
      generate: async ({ client, index, intakeData: childIntakeData }) => {
        const args = {
          intakeData: childIntakeData,
          updatedSubmission: { ...updatedSubmission, client_id: client.id },
          issuedRoiLink, ...sharedOrgContext, link, submissionId, now,
          allAllowedTemplates, retentionExpiresAt, req, clientIndex: index
        };
        return [
          ...await persistPacketSectionFromIntakeData(args),
          ...await persistEmbeddedDisclosureForClient(args),
          ...await persistEmbeddedRoiForClient(args)
        ];
      }
    });

    if (!coGuardianToken) {
      try {
        let agencyIdForInvite = await resolveAgencyIdForLink(link);
        if (String(link.scope_type || '').toLowerCase() === 'school' && link.organization_id) {
          const tenantId = await AgencySchool.getActiveAgencyIdForSchool(link.organization_id);
          if (tenantId) agencyIdForInvite = tenantId;
        }
        const ids = (createdClients || []).map((c) => Number(c.id)).filter(Boolean);
        if (agencyIdForInvite && ids.length) {
          const scope = String(link.scope_type || '').toLowerCase() === 'school' ? 'school' : 'office';
          coGuardianInviteResult = await CoGuardianInvite.maybeCreateFromIntakeGuardian({
            agencyId: agencyIdForInvite,
            invitedByUserId: updatedSubmission?.guardian_user_id || null,
            enrollmentChannel: link?.master_channel || null,
            intakeData,
            clientIds: ids,
            source: scope,
            publicKey,
            submissionId
          });
        }
      } catch (inviteErr) {
        console.warn('[publicIntake] co-guardian invite skipped', inviteErr?.message || inviteErr);
        coGuardianInviteResult = { deliveryStatus: 'failed', emailed: false, email: intakeData?.guardian?.other_guardian_email || null };
      }
    }

    res.json({
      success: true,
      submission: updatedSubmission,
      status: 'processing',
      reservationNotice: intakeData?.responses?.submission?.requested_opening_preference?.reservationNotice || null,
      submissionId,
      clientBundles: (createdClients || []).map((c) => ({
        clientId: c.id,
        clientName: c.full_name || c.fullName || '',
        initials: c.initials || null
      })),
      coGuardianInvite: coGuardianInviteResult,
      registrationReturningAutoMatch: returningAutoMatchInitialsForEmail
        ? { matched: true, initials: returningAutoMatchInitialsForEmail }
        : null
    });

    // Heavy processing: PDF merge, bundle, email, notifications, guardian persistence
    setImmediate(() => {
      void (async () => {
        try {
    const sharedDocuments = await embeddedRoiPromise;
    for (const [clientId, error] of sharedDocuments.failures) {
      console.error('[publicIntake] shared agreements failed for child', { submissionId, clientId, error: error?.message });
    }
    for (const paths of sharedDocuments.pathsByClient.values()) pdfPaths.push(...paths);

    let answersPdf = null;
    try {
      answersPdf = await buildAnswersPdfBuffer({
        link,
        intakeData,
        submissionId,
        submission: updatedSubmission
      });
    } catch (answersErr) {
      console.error('[publicIntake] answers PDF generation failed (continuing without answers PDF)', {
        submissionId,
        error: answersErr?.message || answersErr
      });
      answersPdf = null;
    }

    // ---------------------------------------------------------------
    // Registration ticket setup. We hoist the event-placeholder lookup,
    // receipt-token write, and org-context fetch up here (they were
    // previously only computed inside the email block below) so the
    // ticket PDF rendered for the bundle prefix has the same context as
    // the email and the live receipt page. Downstream email code reuses
    // these values via the `*Hoisted` names; the original later writes
    // were removed to avoid double-issuing receipt tokens.
    // ---------------------------------------------------------------
    let eventPlaceholdersHoisted = null;
    try {
      eventPlaceholdersHoisted = await loadRegistrationEventFieldPlaceholders(intakeData, link);
    } catch {
      eventPlaceholdersHoisted = null;
    }
    const portalBaseHoisted = String(config.frontendUrl || '').replace(/\/$/, '');
    let registrationReceiptUrlHoisted = '';
    if (portalBaseHoisted) {
      try {
        const receiptToken = crypto.randomBytes(32).toString('hex');
        await IntakeSubmission.updateById(submissionId, { registration_receipt_token: receiptToken });
        registrationReceiptUrlHoisted = `${portalBaseHoisted}/registration-receipt/${submissionId}?token=${encodeURIComponent(receiptToken)}`;
      } catch (tokenErr) {
        console.warn('[publicIntake] failed to issue registration_receipt_token (school-roi flow); ticket will omit live receipt URL', {
          submissionId,
          error: tokenErr?.message || tokenErr
        });
        registrationReceiptUrlHoisted = '';
      }
    }
    let orgContextHoisted = { organization: null, agency: null };
    try {
      orgContextHoisted = await resolveIntakeOrgContext(link, { issuedRoiLink, boundClient: null });
    } catch {
      orgContextHoisted = { organization: null, agency: null };
    }
    let ticketPdf = null;
    try {
      ticketPdf = await buildRegistrationTicketPdf({
        intakeData,
        submission: updatedSubmission,
        link,
        eventPlaceholders: eventPlaceholdersHoisted,
        registrationReceiptUrl: registrationReceiptUrlHoisted,
        organization: orgContextHoisted?.organization || null,
        agency: orgContextHoisted?.agency || null
      });
    } catch (ticketErr) {
      console.warn('[publicIntake] registration ticket PDF build failed (school-roi flow) — continuing without ticket', {
        submissionId,
        error: ticketErr?.message || ticketErr
      });
      ticketPdf = null;
    }

    let rawClients = createdClients.length
      ? createdClients.map((c) => ({ id: c.id, fullName: c.full_name || c.initials || '', initials: c.initials, contactPhone: c.contact_phone }))
      : (Array.isArray(req.body?.clients) ? req.body.clients : (req.body?.client ? [req.body.client] : []));
    if (!link.create_client && updatedSubmission?.client_id) {
      try {
        const boundClient = await Client.findById(updatedSubmission.client_id, { includeSensitive: true });
        if (boundClient?.id) {
          rawClients = [{
            id: boundClient.id,
            fullName: boundClient.full_name || boundClient.initials || `Client ${boundClient.id}`,
            initials: boundClient.initials || null,
            contactPhone: boundClient.contact_phone || null
          }];
        }
      } catch {
        // fall back to submitted payload below
      }
    }
    // Public forms (create_client=false): use signer as virtual entry so documents are created with client_id=null
    if (!link.create_client && !rawClients.length) {
      const signerName = String(updatedSubmission?.signer_name || '').trim() || 'Signer';
      rawClients = [{ id: null, fullName: signerName, initials: updatedSubmission?.signer_initials || null, contactPhone: null }];
    }
    const primaryClientName = String(rawClients?.[0]?.fullName || '').trim() || null;
    let registrationEnrollment = {
      attempted: false,
      selectionCount: 0,
      classEnrollments: 0,
      programAssignments: 0,
      programEventSignups: 0,
      companyEventEnrollments: 0,
      errors: []
    };
    try {
      registrationEnrollment = await enrollSmartRegistrationSelections({
        link,
        intakeData,
        payload: req.body || {},
        submissionId,
        clientIds: rawClients.map((c) => Number(c?.id || 0)).filter((id) => Number.isFinite(id) && id > 0),
        guardianUserId: updatedSubmission?.guardian_user_id || null
      });
      // Surface any per-child enrollment failures (e.g. second kiddo not
      // registered for the event). These were previously silently collected
      // in the `errors` array and discarded — making "child 2 missed the
      // event" effectively invisible to operators.
      if (Array.isArray(registrationEnrollment?.errors) && registrationEnrollment.errors.length) {
        console.error('[multi_child_registration] enrollment errors during finalize', {
          submissionId,
          childIds: rawClients.map((c) => c?.id).filter(Boolean),
          totalChildren: rawClients.length,
          companyEventEnrollments: registrationEnrollment.companyEventEnrollments,
          classEnrollments: registrationEnrollment.classEnrollments,
          errors: registrationEnrollment.errors
        });
      }
    } catch (registrationErr) {
      console.error('[publicIntake] smart registration enrollment failed (continuing finalize)', {
        submissionId,
        error: registrationErr?.message || registrationErr
      });
    }

    // Fire staff/coordinator notifications for any company-event enrollments. This runs
    // regardless of whether the intake had document templates (registration-only intakes
    // produced no `pdfPaths` and therefore never triggered notifyNewPacketUploaded).
    try {
      const enrolledEvents = Array.isArray(registrationEnrollment?.enrolledCompanyEvents)
        ? registrationEnrollment.enrolledCompanyEvents
        : [];
      if (enrolledEvents.length) {
        const labelByClientId = {};
        for (const c of rawClients) {
          const cid = Number(c?.id || 0);
          if (Number.isFinite(cid) && cid > 0) {
            labelByClientId[cid] = c?.fullName || c?.initials || `client #${cid}`;
          }
        }
        await Promise.all(
          enrolledEvents.map((entry) =>
            notifyCompanyEventRegistrationSubmitted({
              agencyId: entry.agencyId,
              eventId: entry.eventId,
              clientIds: entry.clientIds,
              clientLabels: labelByClientId,
              source: 'public_intake'
            }).catch(() => null)
          )
        );
      }
    } catch (notifyErr) {
      console.error('[publicIntake] company event registration notification failed', {
        submissionId,
        error: notifyErr?.message || notifyErr
      });
    }

    const intakeClientRows = [];
    const isMultiClient = rawClients.length > 1;
    // Multi-client signature consent audit. The frontend prompts the parent
    // to explicitly agree before adding a 2nd+ child to a single packet.
    // Log the result either way so we can spot any client (or a custom curl)
    // that bypassed the prompt.
    if (isMultiClient) {
      const mcConsent = intakeData?.multiClientSignatureConsent || null;
      if (mcConsent && mcConsent.accepted) {
        console.log('[multi_child_signature_consent] parent agreed signatures apply to all children', {
          submissionId,
          clientCount: rawClients.length,
          acceptedAt: mcConsent.acceptedAt || null
        });
      } else {
        console.warn('[multi_child_signature_consent_missing] multi-client packet finalized without recorded consent — verify intake source / frontend version', {
          submissionId,
          clientCount: rawClients.length,
          hasConsentField: !!mcConsent
        });
      }
    }
    const docAuditByTemplate = new Map();
    // Index any per-child wizard signatures by (templateId, clientIndex) so
    // finalize can use the right pre-signed PDF for each child instead of
    // reusing child 0's PDF for child 2+. Falls back gracefully when no
    // per-child wizard signature was provided.
    const docByTemplateAndChildIndex = new Map();
    signedDocs.forEach((doc) => {
      if (!doc) return;
      const rawTrail = doc.audit_trail;
      let trail = null;
      try {
        trail = rawTrail ? (typeof rawTrail === 'string' ? JSON.parse(rawTrail) : rawTrail) : null;
      } catch {
        trail = null;
      }
      const tplId = doc.document_template_id;
      const idx = Number(trail?.clientIndex ?? 0) || 0;
      docByTemplateAndChildIndex.set(`${tplId}|${idx}`, { doc, trail: trail || {} });
      docAuditByTemplate.set(tplId, trail || {});
    });

    let roiCompletionPhiDocument = null;
    // Same diagnostic story as the registration flow: log loop entry + each
    // iteration so missing PHI rows are immediately attributable to a
    // skipped iteration vs. an insert failure.
    console.info('[publicIntake] intake/school finalize per-client loop starting', {
      submissionId,
      linkId: link?.id || null,
      linkType: link?.type || null,
      linkCreateClient: !!link?.create_client,
      rawClientsCount: rawClients.length,
      rawClientIds: rawClients.map((c) => c?.id || null),
      packetDocumentTemplateCount: Array.isArray(packetDocumentTemplates) ? packetDocumentTemplates.length : 0
    });
    let phiDocsAttemptedSchool = 0;
    let phiDocsCreatedSchool = 0;
    let phiDocsFailedSchool = 0;
    for (let i = 0; i < rawClients.length; i += 1) {
      const clientPayload = rawClients[i];
      const clientId = clientPayload?.id || null;
      const clientName = String(clientPayload?.fullName || '').trim() || null;
      console.info('[publicIntake] intake/school finalize processing client', {
        submissionId,
        loopIndex: i,
        clientId,
        clientName,
        willCreatePhiDocs: Boolean(clientId)
      });

      // The roster is saved before generation. Reuse it on initial completion
      // and retries, for either parent, so each child keeps one association.
      const priorGuardianChild = clientId
        ? (await IntakeSubmissionClient.listBySubmissionId(submissionId))
          .find(row => Number(row.client_id) === Number(clientId)) : null;
      intakeClientRows.push(
        priorGuardianChild || await IntakeSubmissionClient.create({
          intakeSubmissionId: submissionId,
          clientId,
          fullName: clientName,
          initials: clientPayload?.initials || null,
          contactPhone: clientPayload?.contactPhone || null
        })
      );

      // Queue this guardian's proposed details before publishing any completed
      // bundle for this child. If persistence fails, an accepted invite can be
      // retried, and partial sibling artifacts cannot report full completion.
      if (clientId && coGuardianBinding) {
        await persistChildIntakeData({
          clientId, intakeData, clientIndex: i, submissionId, completedAt: now,
          flowLabel: 'co_guardian_enrollment', preserveClientDemographics: true,
          documentsComplete: !sharedDocuments.failures.has(Number(clientId)),
          intakeCompletionNote: 'Marked received automatically after guardian enrollment completion'
        });
      }

      const clientPaths = [];

      if (isMultiClient) {
        for (const configuredTemplate of packetDocumentTemplates) {
          const template = signedPacketTemplate(configuredTemplate, allAllowedTemplates, signedByTemplate, docTranslationMap);
          if (!template) throw new Error('Missing signed packet document');
          // Prefer the per-child wizard signature for this template+childIndex
          // when present (frontend signed once per child); otherwise fall
          // back to whichever audit we have for this template.
          const perChildEntry = docByTemplateAndChildIndex.get(`${template.id}|${i}`);
          const baseAudit = perChildEntry?.trail || docAuditByTemplate.get(template.id) || {};
          const perChildPreSignedDoc = perChildEntry?.doc || null;
          const signatureData = baseAudit?.signatureData || null;
          if (baseAudit.sharedSigningChildren && !sameSigningChildren(baseAudit.sharedSigningChildren, intakeChildRoster(intakeData))) {
            throw new Error('The children covered by a signed document changed. Please review and sign again.');
          }
          const baseFieldValues = baseAudit?.fieldValues && typeof baseAudit.fieldValues === 'object' ? baseAudit.fieldValues : {};
          const fieldDefinitions = parseFieldDefinitions(template.field_definitions);
          const fieldValues = buildDocumentFieldValuesForClient({
            link,
            intakeData,
            clientIndex: i,
            fieldDefinitions,
            baseFieldValues
          });
          const clientAuditTrail = await buildAuditTrail({
            link,
            submission: { ...updatedSubmission, submitted_at: now, client_name: clientName }
          });

          let storagePath = null;
          let pdfHash = null;
          let referenceNumber = null;

          // Heuristic: detect templates whose tokens depend on which child we
          // are signing for (printed name, first/last, dob, initials, etc.).
          // When such a template is reused as-is for child 2+, the resulting
          // PDF would carry child 1's prefilled values — definitively wrong.
          const hasChildSpecificTokens = (() => {
            try {
              const keys = (fieldDefinitions || []).map((d) => String(
                d?.prefillKey || d?.prefill_key || d?.id || d?.label || d?.name || ''
              ).toLowerCase());
              const childTokenRe = /(client[_\s-]?(first|last|full|name|initials|dob|birth|age|grade|gender|sex)|child[_\s-]?(name|first|last|dob|birth|age|grade|gender|sex)|patient[_\s-]?name|printed[_\s-]?(client|patient|child)[_\s-]?name)/;
              return keys.some((k) => childTokenRe.test(k));
            } catch {
              return false;
            }
          })();

          if (template.document_action_type === 'signature' && !signatureData) {
            // Reuse the shared signed PDF only as a last resort. For multi-child
            // submissions, this means child 2+ will display child 1's
            // prefilled tokens in their copy of the signed document — log
            // loudly so admins can detect and re-sign per child if needed.
            // Prefer the per-child wizard-signed doc when available.
            const sharedDoc = perChildPreSignedDoc || signedByTemplate.get(template.id);
            if (hasChildSpecificTokens && !perChildPreSignedDoc) {
              throw new Error('A child-specific signed document could not be regenerated');
            }
            if (sharedDoc?.signed_pdf_path) {
              if (hasChildSpecificTokens) {
                console.warn('[multi_child_signed_pdf_reuse] child 2+ may inherit child 1\'s prefilled tokens', {
                  submissionId,
                  templateId: template.id,
                  templateName: template.name || null,
                  childIndex: i,
                  clientId,
                  reason: 'no_signature_data_to_regenerate'
                });
              }
              storagePath = sharedDoc.signed_pdf_path;
              pdfHash = sharedDoc.pdf_hash || null;
              if (clientId) {
                await IntakeSubmissionDocument.create({
                  intakeSubmissionId: submissionId,
                  clientId,
                  documentTemplateId: template.id,
                  signedPdfPath: storagePath,
                  pdfHash,
                  signedAt: now,
                  auditTrail: {
                    ...clientAuditTrail,
                    documentName: template.name || null,
                    fieldValues,
                    clientIndex: i,
                    signatureData: null,
                    childSpecificTokensReused: hasChildSpecificTokens || undefined
                  }
                });
              }
            }
          } else {
            const result = await PublicIntakeSigningService.generateSignedDocument({
              template,
              signatureData,
              signer,
              auditTrail: clientAuditTrail,
              workflowData: { ...workflowData, client_name: clientName },
              submissionId,
              fieldDefinitions,
              fieldValues
            });
            storagePath = result.storagePath;
            pdfHash = result.pdfHash;
            referenceNumber = result.referenceNumber || null;
            await IntakeSubmissionDocument.create({
              intakeSubmissionId: submissionId,
              clientId,
              documentTemplateId: template.id,
              signedPdfPath: storagePath,
              pdfHash,
              signedAt: now,
              auditTrail: {
                ...clientAuditTrail,
                documentReference: referenceNumber,
                documentName: template.name || null,
                fieldValues,
                clientIndex: i,
                signatureData
              }
            });
          }

          if (storagePath) clientPaths.push(storagePath);
          if (clientId && storagePath) {
            phiDocsAttemptedSchool += 1;
            const attachResult = await attachSignedPdfToClient({
              clientId,
              link,
              storagePath,
              originalName: `${template.name || 'Document'} (Signed)`,
              intakeSubmissionId: submissionId,
              expiresAt: retentionExpiresAt,
              ipAddress: updatedSubmission.ip_address,
              auditMetadata: { submissionId, templateId: template.id },
              callerLabel: 'public_intake_school'
            });
            if (attachResult.ok) {
              phiDocsCreatedSchool += 1;
            } else {
              phiDocsFailedSchool += 1;
            sharedDocuments.failures.set(Number(clientId), new Error('Signed document could not be attached'));
            }
          } else if (storagePath && !clientId) {
            console.info('[publicIntake] phi doc skipped — no clientId (intake/school flow)', {
              submissionId,
              loopIndex: i,
              templateId: template.id,
              linkCreateClient: !!link?.create_client
            });
          }
        }
      } else {
        for (const configuredTemplate of packetDocumentTemplates) {
          const template = signedPacketTemplate(configuredTemplate, allAllowedTemplates, signedByTemplate, docTranslationMap);
          if (!template) throw new Error('Missing signed packet document');
          const docRow = signedByTemplate.get(template.id);
          if (!docRow) continue;
          // ROI / pre-signed path: docRow already has signed_pdf_path from
          // the wizard signing step, so we only need to attach to this child.
          phiDocsAttemptedSchool += 1;
          const attachResult = await attachSignedPdfToClient({
            clientId,
            link,
            storagePath: docRow.signed_pdf_path,
            originalName: `${template.name || 'Document'} (Signed)`,
            intakeSubmissionId: submissionId,
            expiresAt: retentionExpiresAt,
            ipAddress: updatedSubmission.ip_address,
            schoolOrganizationIdOverride: req.body?.organizationId
              ? Number(req.body.organizationId) || null
              : null,
            auditMetadata: { submissionId, templateId: template.id, source: 'roi_path' },
            callerLabel: 'public_intake_school_roi_path'
          });
          if (attachResult.ok) {
            phiDocsCreatedSchool += 1;
            if (!roiCompletionPhiDocument && issuedRoiLink?.id) {
              roiCompletionPhiDocument = attachResult.phiDoc;
            }
          } else {
            phiDocsFailedSchool += 1;
            sharedDocuments.failures.set(Number(clientId), new Error('Signed document could not be attached'));
          }
        }
      }

      const mergePaths = isMultiClient
        ? [...clientPaths, ...(sharedDocuments.pathsByClient.get(Number(clientId)) || [])]
        : pdfPaths;
      // NOTE: `isMultiClient` is the outer-scoped const declared at the top of
      // the school-ROI finalize block (rawClients.length > 1). Do NOT redeclare
      // here — a `const isMultiClient = ...` inside this for-loop body would
      // shadow the outer binding and put the earlier `if (isMultiClient)`
      // guard above (per-child template signing) into a Temporal Dead Zone,
      // crashing the whole packet pipeline.
      // Storage dedup: for single-child submissions the per-client bundle would
      // be a near-duplicate of the combined bundle (same per-template signed
      // PDFs, with the combined bundle additionally including the answers PDF
      // prefix). Skip the per-client save entirely; we'll point this child's
      // bundle_pdf_path at the combined bundle after it lands below.
      if (mergePaths.length && isMultiClient && !sharedDocuments.failures.has(Number(clientId))) {
        // Per-client bundle build/upload is wrapped in its own try/catch so a
        // single child's PDF problem (or transient GCS hiccup) does NOT abort
        // the rest of the loop iteration — auto-mark, demographics persist,
        // and the eventual completion email all still need to run.
        try {
          // Prefix order in the per-child packet: registration ticket first
          // (so the registrant lands on the confirmation page when they open
          // their packet), then this child's intake responses, then all of
          // their per-template signed docs. Every child gets a fully isolated
          // packet — their responses are scoped to clientIndex=i, so no
          // sibling's PHI ever leaks into this file.
          let perChildAnswersPdf = null;
          try {
            perChildAnswersPdf = await buildAnswersPdfBuffer({
              link,
              intakeData,
              clientIndex: i,
              submissionId,
              submission: updatedSubmission
            });
          } catch (perChildAnswersErr) {
            console.error('[publicIntake] per-child answers PDF generation failed (school-roi flow) — continuing without it', {
              submissionId,
              clientIndex: i,
              clientId: clientPayload?.id || null,
              error: perChildAnswersErr?.message || perChildAnswersErr
            });
          }
          const prefixBuffers = [ticketPdf, perChildAnswersPdf].filter(Boolean);
          const mergedClientPdfRaw = await PublicIntakeSigningService.mergeSignedPdfsFromPaths(mergePaths, prefixBuffers);
          // Compress the merged bundle before upload. This is the ONLY place
          // we touch the PDF bytes post-merge; individual signed docs stay
          // byte-identical in storage (their hashes/paths are referenced
          // from intake_submission_documents and must not change).
          const { buffer: mergedClientPdf } = await compressPdfBuffer(
            Buffer.isBuffer(mergedClientPdfRaw) ? mergedClientPdfRaw : Buffer.from(mergedClientPdfRaw),
            { label: `school-roi-client-${submissionId}-${clientPayload?.id || 'unknown'}` }
          );
          const clientBundleResult = await StorageService.saveIntakeClientBundle({
            submissionId,
            clientId: clientPayload?.id || 'unknown',
            fileBuffer: mergedClientPdf,
            filename: `intake-client-${clientPayload?.id || 'unknown'}.pdf`
          });
          const clientBundleHash = DocumentSigningService.calculatePDFHash(mergedClientPdf);
          const targetRow = intakeClientRows[i];
          if (targetRow?.id) {
            await IntakeSubmissionClient.updateById(targetRow.id, {
              bundle_pdf_path: clientBundleResult.relativePath,
              bundle_pdf_hash: clientBundleHash
            });
            targetRow.bundle_pdf_path = clientBundleResult.relativePath;
            targetRow.bundle_pdf_hash = clientBundleHash;
          }
          clientBundles.push({
            clientId: clientPayload?.id || null,
            clientName: clientPayload?.fullName || null,
            filename: `intake-client-${clientPayload?.id || 'unknown'}.pdf`,
            downloadUrl: await StorageService.getSignedUrl(clientBundleResult.relativePath, 60 * 24 * 7)
          });
        } catch (perClientBundleErr) {
          sharedDocuments.failures.set(Number(clientId), perClientBundleErr);
          console.error('[publicIntake] per-client bundle build/save failed (school-roi flow) — continuing so downstream side-effects (auto-mark, completion email) still run', {
            submissionId,
            clientId: clientPayload?.id || null,
            mergePathCount: mergePaths.length,
            error: perClientBundleErr?.message || perClientBundleErr,
            stack: perClientBundleErr?.stack
          });
        }
      }

      if (clientId) {
        let clientRow = null;
        try {
          clientRow = await Client.findById(clientId, { includeSensitive: true });
        } catch {
          clientRow = null;
        }
        await createIntakeTextDocuments({
          clientId,
          clientRow,
          submissionId,
          link,
          intakeData,
          clientIndex: i,
          ipAddress: updatedSubmission.ip_address || null,
          expiresAt: retentionExpiresAt,
          organizationId: req.body?.organizationId || null
        });

        // Persist each intake "piece" (answers PDF, registration ticket PDF)
        // as its own per-client PHI doc, so they survive even when the
        // combined bundle merge/upload fails. See helper for rationale.
        await createIntakePiecePdfDocuments({
          clientId,
          clientRow,
          submissionId,
          link,
          intakeData,
          clientIndex: i,
          ticketPdf,
          ipAddress: updatedSubmission.ip_address || null,
          expiresAt: retentionExpiresAt,
          organizationId: req.body?.organizationId || null
        });

        // Save per-child intake data (demographics, insurer, checklist
        // auto-mark) — one helper call instead of three duplicated blocks.
        if (!coGuardianBinding) await persistChildIntakeData({
          clientId,
          intakeData,
          clientIndex: i,
          submissionId,
          completedAt: now,
          flowLabel: 'school_roi',
          preserveClientDemographics: !!coGuardianBinding,
          documentsComplete: !sharedDocuments.failures.has(Number(clientId)),
          intakeCompletionNote: 'Marked received automatically after intake/ROI completion'
        });

        scheduleIntakePacketBootstraps({
          clientIds: [clientId],
          agencyId: Number(clientRow?.agency_id || link?.agency_id || 0) || null,
          submissionId,
          actorUserId: null
        });

        await queueSchoolIntakeReviewTask({
          clientId,
          submissionId,
          clientIndex: i,
          link,
          intakeData,
          submittedAt: now
        });
      }
    }

    await recordSharedPacketFailure(submissionId, sharedDocuments.failures);

    console.info('[publicIntake] intake/school finalize per-client loop summary', {
      submissionId,
      rawClientsCount: rawClients.length,
      packetDocumentTemplateCount: Array.isArray(packetDocumentTemplates) ? packetDocumentTemplates.length : 0,
      phiDocsAttempted: phiDocsAttemptedSchool,
      phiDocsCreated: phiDocsCreatedSchool,
      phiDocsFailed: phiDocsFailedSchool
    });

    if (issuedRoiLink?.id && updatedSubmission?.client_id) {
      let completedClientRow = null;
      try {
        await applyClientRoiCompletion({
          clientId: updatedSubmission.client_id,
          signedAt: now,
          actorUserId: null
        });
        completedClientRow = await Client.findById(updatedSubmission.client_id, { includeSensitive: true });
      } catch (error) {
        console.error('applyClientRoiCompletion failed', {
          clientId: updatedSubmission.client_id,
          submissionId,
          signingLinkId: issuedRoiLink.id,
          error: error?.message || error
        });
      }
      await ClientSchoolRoiSigningLink.markCompleted({
        id: issuedRoiLink.id,
        intakeSubmissionId: submissionId,
        signedAt: now,
        completedClientPhiDocumentId: roiCompletionPhiDocument?.id || null
      });
      await notifySchoolRoiCompletedForBackoffice({
        agencyId: completedClientRow?.agency_id || updatedSubmission?.agency_id || null,
        clientId: updatedSubmission.client_id,
        clientLabel: completedClientRow?.full_name || completedClientRow?.initials || completedClientRow?.identifier_code || `Client ${updatedSubmission.client_id}`,
        schoolLabel: completedClientRow?.organization_name || (String(link?.scope_type || '').toLowerCase() === 'school' ? 'school' : null)
      });
    }

    let downloadUrl = null;
    let bundleResult = null;
    let bundleSaveFailed = false;
    // Hoisted so the school-ROI completion email can attach the actual packet
    // PDF (mirrors the registration flow). See registration flow for the
    // rationale — signed download URLs aren't enough on their own.
    let combinedPdfBuffer = null;
    // Multi-child submissions deliberately do NOT produce a combined bundle
    // anymore — each child owns a fully isolated per-child packet built above,
    // and merging them into a single file would co-mingle their PHI in one
    // artifact (which we don't want for audit/download/email purposes).
    // Single-child submissions still produce the combined bundle because it
    // doubles as the only per-client packet via the dedup block below.
    const isMultiChildSubmission = Array.isArray(rawClients) && rawClients.length > 1;

    // Hoisted so the registration-completion-hints persist block below
    // (which lives OUTSIDE the if-pdfPaths block) can read it without
    // throwing ReferenceError. Also intentionally available for multi-child
    // submissions, which deliberately skip the combined-bundle build but
    // still need the persist hints + any future per-child email path to know
    // which event the registrant signed up for. Resolution is best-effort:
    // any failure leaves the value as an empty string and the downstream
    // consumers fall back to null via `|| null`.
    let registrationEventSummary = '';
    try {
      const evSel = normalizeRegistrationSelections(intakeData).find((s) => registrationEntityType(s) === 'company_event');
      // intake_links has no agency_id column — its organization_id IS
      // the agency for intake-scoped links. Without this fallback, the
      // event summary silently resolves to empty for every link-bound
      // company_event flow (and the success card / email fall back to
      // "Event #<id>" instead of the real title).
      const aid = Number(link?.agency_id || link?.organization_id || 0) || null;
      if (evSel?.entityId && aid) {
        const [erows] = await pool.execute(
          'SELECT title, starts_at FROM company_events WHERE id = ? AND agency_id = ? LIMIT 1',
          [Number(evSel.entityId), aid]
        );
        const er = erows?.[0];
        if (er) {
          const st = er.starts_at ? new Date(er.starts_at).toLocaleString() : '';
          registrationEventSummary = [String(er.title || '').trim(), st].filter(Boolean).join(' — ');
        }
      }
    } catch (evResolveErr) {
      console.warn('[publicIntake] registrationEventSummary resolve failed (school-roi flow)', {
        submissionId,
        message: evResolveErr?.message || evResolveErr
      });
      registrationEventSummary = '';
    }

    // Multi-child correctness note (see DIGITAL_FORMS_INTAKE_CONTRACT.md §11):
    // the per-client Intake Packet attach loop, staff notifications, and
    // completion-email block ALL run for both single-child and multi-child
    // finalizes. Only the combined-bundle build is gated to single-child —
    // multi-child intentionally skips merging PHI from different kids into one
    // file. Previously the entire block was gated by `!isMultiChildSubmission`,
    // which silently dropped packet PHI docs and completion emails for
    // siblings. The registration flow already mirrors this structure (see
    // line ~7691); keep them in sync.
    if (pdfPaths.length > 0 && sharedDocuments.failures.size === 0) {
      // Combined-bundle build/upload is wrapped in its own try/catch so that
      // a failure here does NOT abort the per-client Intake Packet PHI doc
      // creation, the completion email, or the staff notifications below.
      // Historically a silent GCS upload hang here orphaned the entire packet.
      if (!isMultiChildSubmission) {
      try {
        // Combined bundle prefix order: registration ticket → answers summary
        // → all per-template signed PDFs. The ticket lands the registrant on
        // their confirmation page when they open the full packet.
        const combinedPrefixBuffers = [ticketPdf, answersPdf].filter(Boolean);
        const mergedPdfRaw = await PublicIntakeSigningService.mergeSignedPdfsFromPaths(
          pdfPaths,
          combinedPrefixBuffers
        );
        // Compress the combined bundle right before upload. Hash is taken on
        // the compressed buffer so combined_pdf_hash matches what's stored.
        const { buffer: mergedPdf } = await compressPdfBuffer(
          Buffer.isBuffer(mergedPdfRaw) ? mergedPdfRaw : Buffer.from(mergedPdfRaw),
          { label: `school-roi-combined-${submissionId}` }
        );
        const bundleHash = DocumentSigningService.calculatePDFHash(mergedPdf);
        // Capture the buffer for the completion-email attachment below.
        combinedPdfBuffer = mergedPdf;
        bundleResult = await StorageService.saveIntakeBundle({
          submissionId,
          fileBuffer: mergedPdf,
          filename: `intake-bundle-${submissionId}.pdf`
        });
        await IntakeSubmission.updateById(submissionId, {
          combined_pdf_path: bundleResult.relativePath,
          combined_pdf_hash: bundleHash
        });
        downloadUrl = await StorageService.getSignedUrl(bundleResult.relativePath, 60 * 24 * 7);

        // Single-child storage dedup: per-client bundle save was skipped above
        // because it would duplicate the combined bundle. Point this child's
        // bundle_pdf_path at the combined bundle so all the existing readers
        // (per-child receipt download, communications email links, retention
        // cleanup) keep working unchanged. Also surface a clientBundles entry
        // so the completion email's per-child packet link resolves.
        const isSingleChildFinalize = Array.isArray(rawClients) && rawClients.length === 1;
        if (isSingleChildFinalize) {
          const onlyClient = rawClients[0] || null;
          const onlyRow = intakeClientRows[0] || null;
          if (onlyRow?.id && !onlyRow?.bundle_pdf_path) {
            try {
              await IntakeSubmissionClient.updateById(onlyRow.id, {
                bundle_pdf_path: bundleResult.relativePath,
                bundle_pdf_hash: bundleHash
              });
              onlyRow.bundle_pdf_path = bundleResult.relativePath;
              onlyRow.bundle_pdf_hash = bundleHash;
            } catch (dedupErr) {
              console.warn('[publicIntake] single-child bundle dedup failed to update intake_submission_clients (school-roi flow)', {
                submissionId,
                intakeClientRowId: onlyRow.id,
                error: dedupErr?.message || dedupErr
              });
            }
          }
          if (!clientBundles.length) {
            clientBundles.push({
              clientId: onlyClient?.id || null,
              clientName: onlyClient?.fullName || null,
              filename: `intake-bundle-${submissionId}.pdf`,
              downloadUrl
            });
          }
        }
      } catch (combinedBundleErr) {
        bundleSaveFailed = true;
        console.error('[publicIntake] combined bundle build/save failed (school-roi flow) — continuing so per-client Intake Packet docs and completion email still go out', {
          submissionId,
          pdfPathCount: pdfPaths.length,
          error: combinedBundleErr?.message || combinedBundleErr,
          stack: combinedBundleErr?.stack
        });
      }
      } // end if(!isMultiChildSubmission) — combined bundle build only runs for single-child

      // Multi-child safe per-client packet attachment.
      // We must NOT pass `bundleResult.relativePath` (the combined bundle) for
      // every child — `client_phi_documents.storage_path` is UNIQUE so child 2+
      // would silently fail. Use the per-client bundle saved on
      // `intake_submission_clients.bundle_pdf_path`, falling back to the
      // combined bundle only for single-child submissions.
      const isMultiClientFinalize = Array.isArray(rawClients) && rawClients.length > 1;
      const packetFailures = [];
      for (let pi = 0; pi < rawClients.length; pi += 1) {
        const clientPayload = rawClients[pi];
        const clientId = clientPayload?.id || null;
        if (!clientId) continue;
        let clientRow = null;
        try {
          clientRow = await Client.findById(clientId, { includeSensitive: true });
        } catch {
          clientRow = null;
        }
        const perClientRow = intakeClientRows[pi] || null;
        const perClientBundlePath = perClientRow?.bundle_pdf_path || null;
        const packetStoragePath = isMultiClientFinalize
          ? (perClientBundlePath || null)
          : (perClientBundlePath || bundleResult?.relativePath || null);
        if (!packetStoragePath) {
          packetFailures.push({
            clientId,
            reason: bundleSaveFailed && !perClientBundlePath
              ? 'combined_bundle_save_failed'
              : 'missing_per_child_bundle_path',
            multiChild: isMultiClientFinalize
          });
        } else {
          const packetResult = await createIntakePacketDocument({
            clientId,
            clientRow,
            submissionId,
            storagePath: packetStoragePath,
            ipAddress: updatedSubmission.ip_address || null,
            expiresAt: retentionExpiresAt,
            link,
            organizationId: req.body?.organizationId || null
          });
          if (!packetResult?.ok) {
            packetFailures.push({
              clientId,
              reason: packetResult?.reason || 'unknown',
              error: packetResult?.error || null,
              storagePath: packetStoragePath
            });
          }
        }

        // Notify admin/CPA team (same as paper packet upload) so they can process the intake
        let agencyId = clientRow?.agency_id || null;
        if (!agencyId && link?.organization_id) {
          const scope = String(link?.scope_type || '').toLowerCase();
          if (scope === 'school') {
            agencyId = await AgencySchool.getActiveAgencyIdForSchool(link.organization_id);
          }
          if (!agencyId) {
            agencyId = await OrganizationAffiliation.getActiveAgencyIdForOrganization(link.organization_id);
          }
          if (!agencyId) agencyId = link.organization_id;
        }
        const submittedSchoolOrgId = String(link?.scope_type || '').toLowerCase() === 'school'
          ? (Number(link?.organization_id || 0) || null)
          : null;
        const schoolOrgId =
          submittedSchoolOrgId ||
          clientRow?.school_organization_id ||
          clientRow?.organization_id ||
          req.body?.organizationId ||
          null;
        const clientLabel =
          clientPayload?.fullName || clientRow?.identifier_code || clientRow?.initials || `ID ${clientId}`;
        await notifyNewPacketUploaded({
          agencyId,
          schoolOrganizationId: schoolOrgId,
          clientId,
          clientNameOrIdentifier: clientLabel,
          clientInitials: clientRow?.initials || clientPayload?.initials || null,
          mode: 'digital_submission'
        }).catch((error) => {
          console.error('[packetNotification] Delivery needs review', {
            clientId,
            code: error?.code || 'packet_notification_failed'
          });
        });
        maybeNotifyClinicalSafetyAlert({
          agencyId,
          clientId,
          clientName: clientLabel,
          intakeData
        });
      }
      if (packetFailures.length) {
        console.error('[multi_child_packet_failures] some children did not get an Intake Packet PHI doc', {
          submissionId,
          totalChildren: rawClients.length,
          failures: packetFailures
        });
      }

      // `registrationEventSummary` is hoisted above the `if (pdfPaths.length > 0
      // && !isMultiChildSubmission)` block so it stays in scope for both the
      // email block here AND the registration-completion-hints persist block
      // below. Do NOT redeclare it here — a `let registrationEventSummary = ''`
      // inside this block would shadow the outer one only within this block,
      // but the outer one is what the persist block relies on, and a stale
      // shadow inside this block is a footgun for future edits.

      // Reuse the registration ticket setup hoisted earlier (event
      // placeholders, receipt token + URL, org context). Generating new ones
      // here would issue a second registration_receipt_token and invalidate
      // the URL printed in the bundled ticket PDF.
      const eventPlaceholdersForEmail = eventPlaceholdersHoisted
        || await loadRegistrationEventFieldPlaceholders(intakeData, link);
      const registrationReceiptUrl = registrationReceiptUrlHoisted || '';
      const completionEmailFromAddress =
        process.env.GOOGLE_WORKSPACE_FROM_ADDRESS
        || process.env.GOOGLE_WORKSPACE_DEFAULT_FROM
        || '';

      if (updatedSubmission.signer_email) {
        emailDelivery.attempted = true;
        emailDelivery.to = updatedSubmission.signer_email;
        try {
          const clientCount = rawClients.length || 1;
          const { organization, agency } = orgContextHoisted?.organization || orgContextHoisted?.agency
            ? orgContextHoisted
            : await resolveIntakeOrgContext(link, { boundClient: null });
          const portalBase = String(config.frontendUrl || '').replace(/\/$/, '');
          const registrationLoginPageUrl = clientPortalInviteUrl({portal:await intakePortalForClients(agency,{clients:createdClients,channel:link.master_channel,school:link.scope_type==='school'}),existingAccount:true});
          const regFlow = linkSupportsPublicRegistrationFeatures(link);
          const portalGuardian = updatedSubmission.guardian_user_id ? await User.findById(updatedSubmission.guardian_user_id) : null;
          const ownsPortalEmail = portalGuardian && [portalGuardian.email, portalGuardian.personal_email, portalGuardian.work_email].some(email => email && String(email).trim().toLowerCase() === String(updatedSubmission.signer_email).trim().toLowerCase());
          const registrationPasswordlessUrl =
            ownsPortalEmail && link.create_guardian && (newGuardianPasswordlessLoginUrl || '')
              ? (newGuardianPasswordlessLoginUrl || '')
              : '';
          // Build a per-child signed-documents list so the single confirmation
          // email can show every child's name, their per-child packet link,
          // and links to each signed document. Only meaningful when 2+ kids.
          const bundlesForEmail = await Promise.all(
            (clientBundles || []).map(async (bundle) => {
              const enriched = { ...bundle, signedDocuments: [] };
              try {
                const docs = await IntakeSubmissionDocument.listBySubmissionId(submissionId);
                const childDocs = (docs || []).filter((d) => Number(d.client_id || 0) === Number(bundle.clientId || 0));
                const signedDocuments = [];
                for (const d of childDocs) {
                  if (!d?.signed_pdf_path) continue;
                  let templateName = 'Signed Document';
                  try {
                    const [tplRows] = await pool.execute(
                      'SELECT name FROM document_templates WHERE id = ? LIMIT 1',
                      [d.document_template_id]
                    );
                    if (tplRows?.[0]?.name) templateName = String(tplRows[0].name);
                  } catch { /* template lookup best-effort */ }
                  let url = '';
                  try {
                    url = await StorageService.getSignedUrl(d.signed_pdf_path, 60 * 24 * 7);
                  } catch { /* signed url failure non-fatal */ }
                  signedDocuments.push({ name: templateName, downloadUrl: url });
                }
                enriched.signedDocuments = signedDocuments;
              } catch (lookupErr) {
                console.error('[publicIntake] failed to enrich clientBundles for email', {
                  submissionId,
                  clientId: bundle?.clientId,
                  error: lookupErr?.message || lookupErr
                });
              }
              return enriched;
            })
          );
          const packetEmail = await resolvePacketCompletionEmailContent({
            link,
            agencyId: link?.agency_id || agency?.id || null,
            signerName: updatedSubmission.signer_name || '',
            signerEmail: updatedSubmission.signer_email || '',
            clientCount,
            primaryClientName,
            schoolName: organization?.name || '',
            agencyName: agency?.name || '',
            downloadUrl,
            expiresInDays: 14,
            registrationLoginEmail: updatedSubmission.signer_email || '',
            registrationNeedsSetup: !!(link.create_guardian && newGuardianCreated),
            registrationTempPassword: regFlow && link.create_guardian && newGuardianCreated
              ? (newGuardianTemporaryPassword || '')
              : '',
            portalLoginUrl: registrationLoginPageUrl,
            registrationPasswordlessUrl,
            registrationEventSummary,
            registrationReceiptUrl,
            fromAddress: linkLooksLikeOfficeIntake(link)
              ? 'support@itsco.health'
              : completionEmailFromAddress,
            eventPlaceholders: eventPlaceholdersForEmail,
            returningMatchClientInitials: returningAutoMatchInitialsForEmail || '',
            clientBundles: bundlesForEmail
          });
          const sendOutcome = await deliverPacketCompletionEmail({
            to: updatedSubmission.signer_email,
            subject: packetEmail.subject,
            text: packetEmail.text,
            html: packetEmail.html,
            packetPdfBuffer: combinedPdfBuffer,
            link,
            agencyId: link?.agency_id || agency?.id || null,
            clientId: updatedSubmission?.client_id || null,
            organizationId: link?.organization_id || null,
            scopeType: link?.scope_type || null,
            templateType: 'intake_packet_completion',
            submissionId,
            flowLabel: 'school-roi'
          });
          emailDelivery.sent = sendOutcome.sent;
          emailDelivery.essentialConfirmation = sendOutcome.essentialConfirmation;
          emailDelivery.reason = sendOutcome.error;
          if (!sendOutcome.sent) {
            emailDelivery.error = sendOutcome.error;
            emailDelivery.errorMessage = sendOutcome.errorMessage;
          }
          // Multi-child: mirror the same Communications-tab row onto every
          // sibling beyond the primary client so each child's tab shows the
          // completion email instead of looking silently empty.
          await mirrorPacketCompletionRowToSiblings({
            to: updatedSubmission.signer_email,
            subject: packetEmail.subject,
            text: packetEmail.text,
            html: packetEmail.html,
            templateType: 'intake_packet_completion',
            link,
            agencyId: link?.agency_id || agency?.id || null,
            primaryClientId: updatedSubmission?.client_id || null,
            siblingClientIds: (rawClients || []).map((c) => c?.id).filter(Boolean),
            submissionId,
            flowLabel: 'school-roi',
            outcome: sendOutcome
          });
        } catch (emailErr) {
          // deliverPacketCompletionEmail handles its own logging & never
          // throws, so this catch is for the BUILDING of `packetEmail` /
          // bundlesForEmail above. Keep it loud so a template render failure
          // is visible on the Communications tab and in server logs.
          emailDelivery.error = 'prep_failed';
          emailDelivery.errorMessage = String(emailErr?.message || 'prep_failed').slice(0, 500);
          console.error('[publicIntake] packet completion email prep failed (school-roi flow)', {
            submissionId,
            to: updatedSubmission?.signer_email || null,
            message: emailErr?.message || emailErr,
            stack: emailErr?.stack || null
          });
          await logSkippedOrFailedEmail({
            to: updatedSubmission?.signer_email || null,
            subject: 'School-ROI completion email (prep failed)',
            text: `Completion email could not be prepared: ${emailErr?.message || 'unknown failure'}`,
            html: null,
            agencyId: link?.organization_id || link?.agency_id || null,
            clientId: updatedSubmission?.client_id || null,
            templateType: 'intake_packet_completion',
            deliveryStatus: 'failed',
            errorMessage: emailDelivery.errorMessage,
            metadata: { submissionId, reason: 'prep_failed', flow: 'school-roi' }
          });
          // Mirror the prep-failure row to siblings so child 2+ Communications
          // tabs aren't silently empty when the primary fails at prep.
          await mirrorPacketCompletionRowToSiblings({
            to: updatedSubmission?.signer_email || null,
            subject: 'School-ROI completion email (prep failed)',
            text: `Completion email could not be prepared: ${emailErr?.message || 'unknown failure'}`,
            html: null,
            templateType: 'intake_packet_completion',
            link,
            agencyId: link?.organization_id || link?.agency_id || null,
            primaryClientId: updatedSubmission?.client_id || null,
            siblingClientIds: (rawClients || []).map((c) => c?.id).filter(Boolean),
            submissionId,
            flowLabel: 'school-roi',
            outcome: { sent: false, error: 'prep_failed', errorMessage: emailDelivery.errorMessage }
          });
        }
      } else {
        // No signer_email at all — write the same kind of trace row so this
        // skipped attempt still appears on the client's Communications tab.
        console.warn('[publicIntake] school-roi completion email skipped — no signer_email', {
          submissionId,
          emailServiceConfigured: EmailService.isConfigured()
        });
        await logSkippedOrFailedEmail({
          to: null,
          subject: 'School-ROI completion email (skipped — no signer email)',
          text: 'Completion email was not sent because the submission did not include a signer email address.',
          html: null,
          agencyId: link?.organization_id || link?.agency_id || null,
          clientId: updatedSubmission?.client_id || null,
          templateType: 'intake_packet_completion',
          deliveryStatus: 'skipped',
          errorMessage: 'send skipped — no_signer_email',
          metadata: { submissionId, reason: 'no_signer_email', flow: 'school-roi' }
        });
        // Even with no signer email, mirror the skip row to each sibling so the
        // Communications tabs stay consistent across the submission.
        await mirrorPacketCompletionRowToSiblings({
          to: null,
          subject: 'School-ROI completion email (skipped — no signer email)',
          text: 'Completion email was not sent because the submission did not include a signer email address.',
          html: null,
          templateType: 'intake_packet_completion',
          link,
          agencyId: link?.organization_id || link?.agency_id || null,
          primaryClientId: updatedSubmission?.client_id || null,
          siblingClientIds: (rawClients || []).map((c) => c?.id).filter(Boolean),
          submissionId,
          flowLabel: 'school-roi',
          outcome: { skipped: true, error: 'no_signer_email', errorMessage: 'send skipped — no_signer_email' }
        });
      }
    }

    if (linkSupportsPublicRegistrationFeatures(link) && link.create_guardian) {
      try {
        const portalBase = String(config.frontendUrl || '').replace(/\/$/, '');
        const loginPageUrl = portalBase ? `${portalBase}/login` : null;
        const merged = mergeIntakeSubmissionPatch(intakeData, {
          registration_completion_new_guardian: !!newGuardianCreated,
          registration_completion_login_email: updatedSubmission.signer_email || null,
          registration_completion_portal_url: loginPageUrl,
          registration_completion_event: registrationEventSummary || null
        });
        await IntakeSubmission.updateById(submissionId, {
          intake_data: JSON.stringify(merged),
          intake_data_hash: hashIntakeData(merged)
        });
      } catch (persistErr) {
        console.error('[publicIntake] registration completion hints persist failed', {
          submissionId,
          message: persistErr?.message || persistErr
        });
      }
    }

    // Persist latest guardian contact details from public intake for ROI resend defaults.
    const persistClientIds = new Set();
    if (Number(updatedSubmission?.client_id || 0)) persistClientIds.add(Number(updatedSubmission.client_id));
    for (const c of createdClients || []) {
      const cid = Number(c?.id || 0);
      if (cid) persistClientIds.add(cid);
    }
    for (const row of intakeClientRows || []) {
      const cid = Number(row?.client_id || 0);
      if (cid) persistClientIds.add(cid);
    }
    for (const clientId of isClientUpdatePacket(link) ? [] : persistClientIds) {
      try {
        const guardianProfile = extractGuardianProfileFromPayload({
          payload: req.body || {},
          intakeData,
          submission: updatedSubmission
        });
        await persistGuardianProfileForClient({
          clientId,
          payload: req.body || {},
          intakeData,
          submission: updatedSubmission,
          source: 'public_intake'
        });
        if (guardianProfile?.email) {
          const guardian = await ensureGuardianAccountLinkedForClient({
            clientId,
            profile: guardianProfile,
            accessEnabled: isEnrollmentReminderLink(link) || !!link.create_guardian
          });
          if (guardian && isEnrollmentReminderLink(link) && !updatedSubmission.guardian_user_id) {
            await IntakeSubmission.updateById(submissionId, { guardian_user_id: guardian.id });
            updatedSubmission.guardian_user_id = guardian.id;
          }
        }
      } catch (persistErr) {
        console.error('[publicIntake] guardian profile persist failed', {
          clientId,
          message: persistErr?.message
        });
      }
    }

    if (!isClientUpdatePacket(link)) try {
      const { activateEnrollmentClientTexts } = await import('../services/clientTextConsent.service.js');
      await activateEnrollmentClientTexts({ agencyId: await resolveAgencyIdForLink(link), clientIds: [...persistClientIds],
        recipientUserId: updatedSubmission.guardian_user_id || null, submissionId });
    } catch (error) { console.warn('[publicIntake] text enrollment deferred', { code: error.code || 'consent_review_required' }); }

    if (!isClientUpdatePacket(link)) try {
      const latestSub = await IntakeSubmission.findById(submissionId);
      const orderedClientIds = rawClients.map((c) => Number(c?.id || 0)).filter((id) => id > 0);
      await persistIntakeGuardianWaiversFromFinalize({
        link,
        guardianUserId: latestSub?.guardian_user_id,
        clientIdsOrdered: orderedClientIds,
        intakeData,
        payload: req.body || {},
        ipAddress: getClientIpAddress(req),
        userAgent: req.headers['user-agent'] || null
      });
    } catch (waiverPersistErr) {
      console.error('[publicIntake] guardian waiver intake persist failed', {
        submissionId,
        message: waiverPersistErr?.message || waiverPersistErr
      });
    }

    if (coGuardianBinding && sharedDocuments.failures.size === 0) {
      await clearRecoveredPacketFailure(submissionId, rawClients.map(client => Number(client.id)).filter(Boolean));
    }

    if (!link.create_client && signedDocsOrdered.length > 0) {
      await notifyUnassignedDocuments({
        link,
        submission: updatedSubmission,
        docCount: signedDocsOrdered.length
      });
    }

        } catch (bgErr) {
          try {
            const failedIds = createdClients.length ? createdClients.map(client => client.id) : [updatedSubmission.client_id];
            await recordSharedPacketFailure(submissionId, new Map(failedIds.filter(Boolean).map(id => [Number(id), bgErr])));
          } catch (statusError) {
            console.error('[publicIntake] packet failure status could not be saved', { submissionId, message: statusError?.message });
          }
          console.error('[publicIntake] background processing failed', {
            submissionId,
            error: bgErr?.message || bgErr,
            stack: bgErr?.stack
          });
        }
      })();
    });
  } catch (error) {
    next(error);
  }
};

export const submitPublicIntake = async (req, res, next) => {
  // Total-duration breadcrumb for the public-intake finalize path. Parents
  // reported ~8 minute waits for the packet to be ready (see Issue 5 in the
  // registration fixes thread); this marker lets us confirm subsequent
  // improvements in real request logs and flag regressions as they appear.
  const submitStartedAt = Date.now();
  const submitTimings = [];
  const markSubmitStep = (label, ms) => {
    if (typeof ms === 'number' && Number.isFinite(ms)) {
      submitTimings.push({ step: label, ms });
    }
  };
  try {
    const emailDelivery = {
      attempted: false,
      sent: false,
      error: null
    };
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ error: { message: 'Validation failed', errors: errors.array() } });
    }

    if (req.body?.coGuardianToken) {
      return res.status(409).json({ error: { message: 'Complete each agreement in your guardian enrollment packet, then use its final submit button.' } });
    }
    const publicKey = String(req.params.publicKey || '').trim();
    let { link } = await resolvePublicIntakeContext(publicKey);
    if (!link || !link.is_active) {
      return res.status(404).json({ error: { message: 'Intake link not found' } });
    }

    if (isTutoringIntake(link) || isBridgeIntake(link)) {
      link = await applyAgencyMastersReadOnly(link, { id: link.organization_id });
    }

    const submissionId = parseInt(req.body.submissionId, 10);
    if (!submissionId) {
      return res.status(400).json({ error: { message: 'submissionId is required' } });
    }

    applySmartRoiPayloadFallback(req.body);

    const submission = await IntakeSubmission.findById(submissionId);
    if (!submission || submission.intake_link_id !== link.id) {
      return res.status(404).json({ error: { message: 'Submission not found' } });
    }
    await assertClientUpdateSubmissionContext(link,{coGuardianToken:req.body?.coGuardianToken,coGuardianInviteId:submission.co_guardian_invite_id});
    CoGuardianInvite.assertCoGuardianSubmissionBinding(submission, null);
    assertPortalEnrollmentIdentity(submission, req.body, req.body?.sessionToken || req.headers?.['x-intake-session']);
    const billingSteps = (Array.isArray(link.intake_steps) ? link.intake_steps : []).some(step => ['insurance_info','payment_collection'].includes(step.type));
    if (billingSteps) {
      if (!matchesIntakeSession(String(req.body?.sessionToken || req.headers['x-intake-session'] || ''), submission.session_token)) return res.status(403).json({ error: { message: 'A valid intake session is required' } });
      if (String(submission.status) !== 'submitted') await validateIntakeBilling({ link, submission, intakeData: req.body?.intakeData || submission.intake_data, agencyId: await resolveAgencyIdForLink(link) });
    }


    // Idempotent retry: if already submitted, return existing result (no duplicate work, no data loss).
    // Multi-child submissions intentionally have no combined bundle (each child gets a fully isolated
    // per-child packet), so short-circuit when EITHER the combined bundle or at least one per-child
    // bundle exists, surfacing whatever artifacts are present.
    if (String(submission.status || '').toLowerCase() === 'submitted') {
      const _clientRowsForRetry = await IntakeSubmissionClient.listBySubmissionId(submissionId);
      const _hasAnyPerChildBundleForRetry = (_clientRowsForRetry || []).some((c) => c?.bundle_pdf_path);
      if (submission.combined_pdf_path || _hasAnyPerChildBundleForRetry) {
        let downloadUrl = null;
        if (submission.combined_pdf_path) {
          try {
            downloadUrl = await StorageService.getSignedUrl(submission.combined_pdf_path, 60 * 24 * 7);
          } catch {
            // best-effort
          }
        }
        const clientBundles = [];
        for (const c of _clientRowsForRetry || []) {
          if (c?.bundle_pdf_path) {
            try {
              const url = await StorageService.getSignedUrl(c.bundle_pdf_path, 60 * 24 * 7);
              clientBundles.push({
                clientId: c.client_id,
                clientName: c.full_name || null,
                filename: `intake-client-${c.client_id || 'unknown'}.pdf`,
                downloadUrl: url
              });
            } catch {
              // best-effort
            }
          }
        }
        return res.json({
          success: true,
          submission,
          downloadUrl,
          clientBundles
        });
      }
    }

    const isEmbeddedSmartRoiFinalize = Boolean(
      hasProgrammedSchoolRoiStep(link)
      && req.body?.intakeData?.smartSchoolRoi
    );
    const isStandaloneSmartDisclosure = isSmartDisclosureForm(link);

    if (link.create_client && !isEmbeddedSmartRoiFinalize && !isStandaloneSmartDisclosure) {
      const rawClients = Array.isArray(req.body?.clients) && req.body.clients.length
        ? req.body.clients
        : (req.body?.client ? [req.body.client] : []);
      if (!rawClients.length || !String(rawClients?.[0]?.fullName || '').trim()) {
        return res.status(400).json({ error: { message: 'Client full name is required.' } });
      }
    }
    if (!isEmbeddedSmartRoiFinalize && !isStandaloneSmartDisclosure) {
      const gEmail = String(req.body?.guardian?.email || '').trim();
      const gFirst = String(req.body?.guardian?.firstName || '').trim();
      if (!gEmail || !gFirst) {
        return res.status(400).json({ error: { message: 'Guardian name and email are required.' } });
      }
    } else if (isStandaloneSmartDisclosure) {
      const g = req.body?.guardian || {};
      const signerName = String(
        req.body?.signerName
        || [g.firstName, g.lastName].filter(Boolean).join(' ')
        || g.firstName
        || ''
      ).trim();
      const signerEmail = String(req.body?.signerEmail || g.email || '').trim();
      if (!signerName || !signerEmail || !signerEmail.includes('@')) {
        return res.status(400).json({ error: { message: 'Signer name and email are required.' } });
      }
    }

    const signatureData = String(req.body.signatureData || '').trim();
    if (!signatureData) {
      return res.status(400).json({ error: { message: 'signatureData is required' } });
    }

    if (String(submission.status).toLowerCase() === 'submitted' && parseSubmissionIntakeData(submission)?.staffAcceptance) {
      return res.json({ success: true, status: 'processing', submissionId });
    }

    const now = new Date();
    let intakeData = req.body?.intakeData ? { ...req.body.intakeData } : null;
    if (intakeData) delete intakeData.staffAcceptance;
    assertCoachingIntakeResponses(link, intakeData);
    if (intakeData) delete intakeData.guardianSubmission;
    validateIntakeMatchingPreferences(intakeData);
    await validateAndStampIntakeCommunications({ link, agencyId: await resolveAgencyIdForLink(link), intakeData, submittedAt: now });
    const sharedSigningError = validateMultiChildSigning({ intakeData: intakeData || {}, clients: req.body?.clients })
      || validateSharedSigningCaptures(intakeData || {});
    if (sharedSigningError) return res.status(400).json({ error: { message: sharedSigningError } });
    const requiredSharedSteps = (link.intake_steps || []).filter(step =>
      isIntakeStepVisibleForClientMatch(step, extractRegistrationClientMatchFromIntakeData(intakeData), link)
      && matchesShowIf(step.showIf, mergeShowIfValues(
        intakeData?.responses?.submission || intakeData?.submission || {},
        intakeData?.responses?.guardian || {}
      )));
    const requiredSignatureError = isBridgeIntake(link) || intakeChildRoster(intakeData || {}).length > 1
      ? validateRequiredSharedSignatures(requiredSharedSteps, intakeData || {}) : null;
    if (requiredSignatureError) return res.status(400).json({ error: { message: requiredSignatureError } });
    // Validate editions before saving a submitted state or creating any family records.
    await validatePacketEditionsBeforeSubmission({ link, intakeData });
    if (link.create_client && link.create_guardian) {
      await validateQaIntakeGuardian({ agencyId: await resolveAgencyIdForLink(link), email: req.body?.guardian?.email || intakeData?.guardian?.email });
    }
    stripIneligibleProviderPreference(link,intakeData);
    await validateSubmittedProviderPreferences(link,intakeData);
    validateTutoringIntakeSubmission(link, intakeData, req.body?.guardian?.email || intakeData?.guardian?.email || submission?.signer_email,
      req.body?.guardian?.phone || intakeData?.guardian?.phone || submission?.signer_phone);
    validateOfficeCareReason(link, intakeData);

    await prepareLearningPacket(intakeData,link);
    // Mirror the school-roi flow: inject the link-bound company_event_id
    // as a synthetic registration selection so downstream ticket PDF +
    // event placeholder + completion email + frontend success card all
    // see the event the family signed up for via the link itself.
    ensureLinkBoundCompanyEventSelection(intakeData, link);
    stampInsuranceAuthorizationSignatureMeta(intakeData, req, now);
    const retentionPolicy = await resolveRetentionPolicy(link);
    const retentionExpiresAt = buildRetentionExpiresAt({ policy: retentionPolicy, submittedAt: now });
    const intakeDataHash = hashIntakeData(intakeData);
    let updatedSubmission = await IntakeSubmission.updateById(submissionId, {
      ...enrollmentSignerIdentity(submission, req.body?.guardian, intakeData),
      status: 'submitted',
      submitted_at: now,
      intake_data: intakeData ? JSON.stringify(intakeData) : null,
      intake_data_hash: intakeDataHash,
      retention_expires_at: retentionExpiresAt
    }, { claimFinalization: String(submission.status).toLowerCase() !== 'submitted', expectedIntakeDataHash: submission.intake_data_hash ?? null });
    if (!updatedSubmission) return res.status(409).json({ error: { message: 'This saved enrollment changed or was submitted elsewhere. Refresh and review its current status before trying again.' } });

    let newGuardianCreated = false;
    let newGuardianTemporaryPassword = null;
    let newGuardianPasswordlessLoginUrl = null;
    let createdClients = [];
    let returningAutoMatchInitialsForEmailSubmit = '';
    if (link.create_client) {
      const attachInfo = await resolveIntakeExistingClientAttach({
        link,
        intakeData,
        payload: req.body,
        submission: updatedSubmission
      });
      if (attachInfo.attachClientId) {
        const existingClient = await Client.findById(attachInfo.attachClientId, { includeSensitive: true });
        if (existingClient?.id) {
          const {reactivateClientForActivity}=await import('../services/clientReactivation.service.js');
          const reopened=await reactivateClientForActivity({clientId:existingClient.id,agencyId:existingClient.agency_id,trigger:'form_submission',sourceId:`intake:${submissionId}`,actorUserId:null,occurredAt:updatedSubmission.submitted_at});
          if(reopened.reactivated){existingClient.status=reopened.status;existingClient.client_status_id=reopened.clientStatusId;}
          // See the school-ROI flow's matched-attach branch for the full
          // rationale and history (Carter/Carmen Bleem report, sub 300
          // Client1 Example matched + Client Example2 dropped). In the
          // registration flow the same `createdClients = [existingClient]`
          // pattern would silently discard payload.clients[1..N] when child
          // #1 matched a returning record. This block extends the registration
          // flow to also create the brand-new siblings via
          // createAdditionalSiblingClients (no guardian provisioning — that
          // runs once across the full set below). See
          // DIGITAL_FORMS_INTAKE_CONTRACT.md §11.
          const submittedClients = Array.isArray(req.body?.clients) ? req.body.clients : [];
          let newSiblings = [];
          if (submittedClients.length > 1 && !['client_renewal', 'client_update'].includes(attachInfo.attachSource)) {
            try {
              const siblingResult = await PublicIntakeClientService.createAdditionalSiblingClients({
                link,
                payload: req.body,
                siblings: submittedClients.slice(1)
              });
              newSiblings = Array.isArray(siblingResult?.clients) ? siblingResult.clients : [];
              if (newSiblings.length) {
                console.info('[publicIntake] returning-family matched + created brand-new siblings (registration flow)', {
                  submissionId,
                  matchedClientId: existingClient.id,
                  matchSource: attachInfo.attachSource,
                  submittedClientCount: submittedClients.length,
                  siblingsCreatedIds: newSiblings.map((s) => s.id)
                });
              }
            } catch (siblingErr) {
              console.error('[publicIntake] createAdditionalSiblingClients failed (registration flow) — matched client will proceed, additional siblings dropped', {
                submissionId,
                matchedClientId: existingClient.id,
                attemptedSiblingCount: submittedClients.length - 1,
                error: siblingErr?.message || siblingErr,
                stack: siblingErr?.stack
              });
              newSiblings = [];
            }
          }

          const allClientsForGuardian = [existingClient, ...newSiblings];
          const {
            guardianUser,
            newGuardianCreated: ngCreated,
            newGuardianTemporaryPassword: ngpw,
            newGuardianPasswordlessLoginUrl: ngMagic
          } = attachInfo.attachSource === 'client_update'
            ? { guardianUser: { id: attachInfo.guardianUserId }, newGuardianCreated: false }
            : await PublicIntakeClientService.provisionGuardianForIntakeClients({
                link,
                agencyId: attachInfo.agencyIdResolved,
                clients: allClientsForGuardian,
                payload: req.body
              });
          createdClients = allClientsForGuardian;
          newGuardianCreated = !!ngCreated;
          newGuardianTemporaryPassword = ngpw || null;
          newGuardianPasswordlessLoginUrl = ngMagic || null;
          if (attachInfo.attachSource === 'returning_auto') {
            returningAutoMatchInitialsForEmailSubmit = attachInfo.returningMatchInitials || '';
            try {
              await Client.update(existingClient.id, {
                last_returning_match_submission_id: submissionId
              });
            } catch (auditErr) {
              console.warn('[publicIntake] last_returning_match_submission_id update failed (submit)', {
                clientId: existingClient.id,
                message: auditErr?.message
              });
            }
          }
          if (attachInfo.mergePatch && Object.keys(attachInfo.mergePatch).length) {
            intakeData = mergeIntakeSubmissionPatch(intakeData || { responses: { submission: {} } }, attachInfo.mergePatch);
            updatedSubmission = await IntakeSubmission.updateById(submissionId, {
              client_id: existingClient.id,
              guardian_user_id: guardianUser?.id || null,
              intake_data: JSON.stringify(intakeData),
              intake_data_hash: hashIntakeData(intakeData)
            });
          } else {
            updatedSubmission = await IntakeSubmission.updateById(submissionId, {
              client_id: existingClient.id,
              guardian_user_id: guardianUser?.id || null
            });
          }
        } else {
          const {
            clients,
            guardianUser,
            newGuardianCreated: ngCreated,
            newGuardianTemporaryPassword: ngpw,
            newGuardianPasswordlessLoginUrl: ngMagic
          } = await PublicIntakeClientService.createClientAndGuardian({
            link,
            payload: req.body,
            options: await resolveIntakeDevFillOptions(req, link, submissionId)
          });
          createdClients = clients || [];
          newGuardianCreated = !!ngCreated;
          newGuardianTemporaryPassword = ngpw || null;
          newGuardianPasswordlessLoginUrl = ngMagic || null;
          updatedSubmission = await IntakeSubmission.updateById(submissionId, {
            client_id: createdClients?.[0]?.id || null,
            guardian_user_id: guardianUser?.id || null
          });
        }
      } else {
        const {
          clients,
          guardianUser,
          newGuardianCreated: ngCreated,
          newGuardianTemporaryPassword: ngpw,
          newGuardianPasswordlessLoginUrl: ngMagic
        } = await PublicIntakeClientService.createClientAndGuardian({
          link,
          payload: req.body,
          options: await resolveIntakeDevFillOptions(req, link, submissionId)
        });
        createdClients = clients || [];
        newGuardianCreated = !!ngCreated;
        newGuardianTemporaryPassword = ngpw || null;
        newGuardianPasswordlessLoginUrl = ngMagic || null;
        updatedSubmission = await IntakeSubmission.updateById(submissionId, {
          client_id: createdClients?.[0]?.id || null,
          guardian_user_id: guardianUser?.id || null
        });
      }
    }

    await attachSubmittedProviderHold(link,intakeData,createdClients,updatedSubmission,req.body?.providerHoldToken);

    const allAllowedTemplates = await loadAllowedTemplates(link);
    if (!allAllowedTemplates.length) {
      return res.status(400).json({ error: { message: 'No documents are configured for this intake link.' } });
    }
    const packetDocumentTemplates = filterPacketDocumentTemplates(link, allAllowedTemplates, intakeData);
    if (!packetDocumentTemplates.length) {
      return res.status(400).json({ error: { message: 'No documents apply for this session.' } });
    }

    const signer = buildSignerFromSubmission(updatedSubmission);
    const signedDocs = [];
    const pdfPaths = [];
    const clientBundles = [];
    const workflowData = buildWorkflowData({ submission: { ...updatedSubmission, submitted_at: now } });
    let rawClients = createdClients.length
      ? createdClients.map((c) => ({ id: c.id, fullName: c.full_name || c.initials || '', initials: c.initials, contactPhone: c.contact_phone }))
      : (Array.isArray(req.body?.clients) ? req.body.clients : (req.body?.client ? [req.body.client] : []));
    // Public forms (create_client=false): use signer as virtual entry so documents are created with client_id=null
    if (!link.create_client && !rawClients.length) {
      const signerName = String(updatedSubmission?.signer_name || '').trim() || 'Signer';
      rawClients = [{ id: null, fullName: signerName, initials: updatedSubmission?.signer_initials || null, contactPhone: null }];
    }
    const primaryClientName = String(rawClients?.[0]?.fullName || '').trim() || null;
    const sharedOrgContext = await resolveIntakeOrgContext(link, { boundClient: null });
    const sharedDocuments = await buildSharedIntakeDocuments({
      clients: rawClients, intakeData,
      generate: async ({ client, index, intakeData: childIntakeData }) => {
        const args = {
          intakeData: childIntakeData, updatedSubmission: { ...updatedSubmission, client_id: client.id },
          issuedRoiLink: null, ...sharedOrgContext, link, submissionId, now,
          allAllowedTemplates, retentionExpiresAt, req, clientIndex: index
        };
        return [
          ...await persistPacketSectionFromIntakeData(args),
          ...await persistEmbeddedDisclosureForClient(args),
          ...await persistEmbeddedRoiForClient(args)
        ];
      }
    });
    for (const paths of sharedDocuments.pathsByClient.values()) pdfPaths.push(...paths);


    // Multi-client signature consent audit (registration flow). Mirrors the
    // school-roi flow above — we want a server-side breadcrumb either way so
    // any unconsented multi-child packet is flagged for staff follow-up.
    if (Array.isArray(rawClients) && rawClients.length > 1) {
      const mcConsentReg = intakeData?.multiClientSignatureConsent || null;
      if (mcConsentReg && mcConsentReg.accepted) {
        console.log('[multi_child_signature_consent] parent agreed signatures apply to all children (registration flow)', {
          submissionId,
          clientCount: rawClients.length,
          acceptedAt: mcConsentReg.acceptedAt || null
        });
      } else {
        console.warn('[multi_child_signature_consent_missing] multi-client registration finalized without recorded consent — verify intake source / frontend version', {
          submissionId,
          clientCount: rawClients.length,
          hasConsentField: !!mcConsentReg
        });
      }
    }

    // ---------------------------------------------------------------
    // Registration ticket setup (registration flow). Mirrors the school-roi
    // flow above. Hoisted up here so the ticket PDF is available as a prefix
    // for both per-child packets (multi-child) and the combined bundle, and
    // so the email block below can reuse the same receipt URL/org context
    // without double-issuing tokens.
    // ---------------------------------------------------------------
    let eventPlaceholdersHoisted = null;
    try {
      eventPlaceholdersHoisted = await loadRegistrationEventFieldPlaceholders(intakeData, link);
    } catch {
      eventPlaceholdersHoisted = null;
    }
    const portalBaseHoistedReg = String(config.frontendUrl || '').replace(/\/$/, '');
    let registrationReceiptUrlHoisted = '';
    if (portalBaseHoistedReg) {
      try {
        const receiptToken = crypto.randomBytes(32).toString('hex');
        await IntakeSubmission.updateById(submissionId, { registration_receipt_token: receiptToken });
        registrationReceiptUrlHoisted = `${portalBaseHoistedReg}/registration-receipt/${submissionId}?token=${encodeURIComponent(receiptToken)}`;
      } catch (tokenErr) {
        console.warn('[publicIntake] failed to issue registration_receipt_token (registration flow); ticket will omit live receipt URL', {
          submissionId,
          error: tokenErr?.message || tokenErr
        });
        registrationReceiptUrlHoisted = '';
      }
    }
    let orgContextHoisted = { organization: null, agency: null };
    try {
      orgContextHoisted = await resolveIntakeOrgContext(link, { issuedRoiLink: null, boundClient: null });
    } catch {
      orgContextHoisted = { organization: null, agency: null };
    }
    let ticketPdf = null;
    try {
      ticketPdf = await buildRegistrationTicketPdf({
        intakeData,
        submission: updatedSubmission,
        link,
        eventPlaceholders: eventPlaceholdersHoisted,
        registrationReceiptUrl: registrationReceiptUrlHoisted,
        organization: orgContextHoisted?.organization || null,
        agency: orgContextHoisted?.agency || null
      });
    } catch (ticketErr) {
      console.warn('[publicIntake] registration ticket PDF build failed (registration flow) — continuing without ticket', {
        submissionId,
        error: ticketErr?.message || ticketErr
      });
      ticketPdf = null;
    }

    const intakeClientRows = [];
    // Loud entry log — every time a registration finalize lost paperwork it
    // turned out we either had 0 rawClients (so the loop never ran) or a
    // null clientId (so the `if (clientId)` PHI doc block was skipped). Print
    // exactly what we're about to iterate so the production server log shows
    // it instead of us guessing later.
    console.info('[publicIntake] registration finalize per-client loop starting', {
      submissionId,
      linkId: link?.id || null,
      linkCreateClient: !!link?.create_client,
      createdClientsCount: Array.isArray(createdClients) ? createdClients.length : 0,
      createdClientIds: Array.isArray(createdClients) ? createdClients.map((c) => c?.id || null) : [],
      rawClientsCount: rawClients.length,
      rawClientIds: rawClients.map((c) => c?.id || null),
      packetDocumentTemplateCount: Array.isArray(packetDocumentTemplates) ? packetDocumentTemplates.length : 0
    });
    let phiDocsAttempted = 0;
    let phiDocsCreated = 0;
    let phiDocsFailed = 0;
    for (let i = 0; i < rawClients.length; i += 1) {
      const clientPayload = rawClients[i];
      const clientId = clientPayload?.id || null;
      const clientName = String(clientPayload?.fullName || '').trim() || null;
      const auditTrail = await buildAuditTrail({
        link,
        submission: { ...updatedSubmission, submitted_at: now, client_name: clientName }
      });

      // Per-iteration log — single child or sibling — so that if the loop
      // runs but one child gets no PHI rows, we can see exactly which
      // (clientId/name) was processed and which was skipped due to a null id.
      console.info('[publicIntake] registration finalize processing client', {
        submissionId,
        loopIndex: i,
        clientId,
        clientName,
        willCreatePhiDocs: Boolean(clientId)
      });

      intakeClientRows.push(
        await IntakeSubmissionClient.create({
          intakeSubmissionId: submissionId,
          clientId,
          fullName: clientName,
          initials: clientPayload?.initials || null,
          contactPhone: clientPayload?.contactPhone || null
        })
      );

      const clientIndex = intakeClientRows.length - 1;
      const clientPaths = [...(sharedDocuments.pathsByClient.get(Number(clientId)) || [])];
      for (const template of packetDocumentTemplates) {
        const fieldDefinitions = parseFieldDefinitions(template.field_definitions);
        const fieldValues = buildDocumentFieldValuesForClient({
          link,
          intakeData,
          clientIndex,
          fieldDefinitions,
          baseFieldValues: {}
        });
        const result = await PublicIntakeSigningService.generateSignedDocument({
          template,
          signatureData,
          signer,
          auditTrail,
          workflowData,
          submissionId,
          fieldDefinitions,
          fieldValues
        });

        const doc = await IntakeSubmissionDocument.create({
          intakeSubmissionId: submissionId,
          clientId,
          documentTemplateId: template.id,
          signedPdfPath: result.storagePath,
          pdfHash: result.pdfHash,
          signedAt: now,
          auditTrail: {
            ...auditTrail,
            documentReference: result.referenceNumber || null,
            documentName: template.name || null,
            fieldValues,
            clientIndex: i,
            signatureData
          }
        });

        if (result.storagePath) {
          pdfPaths.push(result.storagePath);
          clientPaths.push(result.storagePath);
        }

        if (clientId) {
          phiDocsAttempted += 1;
          // Per-template signed PDF attaches to this child's profile via the
          // shared helper. The helper resolves agency/school org with the
          // same fallback chain everywhere and emits structured failure logs
          // so silent "PHI row never landed" regressions stop happening.
          const attachResult = await attachSignedPdfToClient({
            clientId,
            link,
            storagePath: result.storagePath,
            originalName: `${template.name || 'Document'} (Signed)`,
            intakeSubmissionId: submissionId,
            expiresAt: retentionExpiresAt,
            ipAddress: updatedSubmission.ip_address,
            schoolOrganizationIdOverride: req.body?.organizationId
              ? Number(req.body.organizationId) || null
              : null,
            auditMetadata: { submissionId, templateId: template.id },
            callerLabel: 'public_intake_registration'
          });
          if (attachResult.ok) {
            phiDocsCreated += 1;
          } else {
            phiDocsFailed += 1;
            sharedDocuments.failures.set(Number(clientId), new Error('Signed document could not be attached'));
          }
        } else {
          // Skipped because there's no client to attach to. This commonly
          // happens for non-create_client public links where we use a virtual
          // signer entry — those signed PDFs intentionally don't land on a
          // client profile (there is none). Log it so we can tell the
          // difference between "intentionally skipped" and "data lost".
          console.info('[publicIntake] phi doc skipped — no clientId', {
            submissionId,
            loopIndex: i,
            templateId: template.id,
            linkCreateClient: !!link?.create_client
          });
        }

        signedDocs.push(doc);
      }

      const isMultiClientReg = Array.isArray(rawClients) && rawClients.length > 1;
      // Storage dedup: for single-child registration the per-client bundle
      // would duplicate the combined bundle save below. Skip it in that case;
      // we'll point bundle_pdf_path at the combined bundle after it lands.
      if (clientPaths.length && isMultiClientReg && !sharedDocuments.failures.has(Number(clientId))) {
        // Per-client bundle build/upload is wrapped in its own try/catch so a
        // single child's PDF problem (or transient GCS hiccup) does NOT abort
        // the rest of the loop iteration — auto-mark, demographics persist,
        // and the eventual completion email all still need to run.
        try {
          // Per-child packet prefix: registration ticket first, then this
          // child's intake responses (scoped to clientIndex=i so nothing from
          // a sibling bleeds in), then this child's per-template signed docs.
          let perChildAnswersPdf = null;
          try {
            perChildAnswersPdf = await buildAnswersPdfBuffer({
              link,
              intakeData,
              clientIndex: i,
              submissionId,
              submission: updatedSubmission
            });
          } catch (perChildAnswersErr) {
            console.error('[publicIntake] per-child answers PDF generation failed (registration flow) — continuing without it', {
              submissionId,
              clientIndex: i,
              clientId: clientId || null,
              error: perChildAnswersErr?.message || perChildAnswersErr
            });
          }
          const perChildPrefix = [ticketPdf, perChildAnswersPdf].filter(Boolean);
          const mergedClientPdfRaw = await PublicIntakeSigningService.mergeSignedPdfsFromPaths(
            clientPaths,
            perChildPrefix
          );
          const { buffer: mergedClientPdf } = await compressPdfBuffer(
            Buffer.isBuffer(mergedClientPdfRaw) ? mergedClientPdfRaw : Buffer.from(mergedClientPdfRaw),
            { label: `registration-client-${submissionId}-${clientId || 'unknown'}` }
          );
          const clientBundleResult = await StorageService.saveIntakeClientBundle({
            submissionId,
            clientId: clientId || 'unknown',
            fileBuffer: mergedClientPdf,
            filename: `intake-client-${clientId || 'unknown'}.pdf`
          });
          const clientBundleHash = DocumentSigningService.calculatePDFHash(mergedClientPdf);
          if (intakeClientRows?.length) {
            const targetRow = intakeClientRows[intakeClientRows.length - 1];
            if (targetRow?.id) {
              await IntakeSubmissionClient.updateById(targetRow.id, {
                bundle_pdf_path: clientBundleResult.relativePath,
                bundle_pdf_hash: clientBundleHash
              });
              targetRow.bundle_pdf_path = clientBundleResult.relativePath;
              targetRow.bundle_pdf_hash = clientBundleHash;
            }
          }
          clientBundles.push({
            clientId,
            clientName,
            filename: `intake-client-${clientId || 'unknown'}.pdf`,
            downloadUrl: await StorageService.getSignedUrl(clientBundleResult.relativePath, 60 * 24 * 7)
          });
        } catch (perClientBundleErr) {
          sharedDocuments.failures.set(Number(clientId), perClientBundleErr);
          console.error('[publicIntake] per-client bundle build/save failed (registration flow) — continuing so downstream side-effects (auto-mark, completion email) still run', {
            submissionId,
            clientId: clientId || null,
            mergePathCount: clientPaths.length,
            error: perClientBundleErr?.message || perClientBundleErr,
            stack: perClientBundleErr?.stack
          });
        }
      }

      if (clientId) {
        let clientRow = null;
        try {
          clientRow = await Client.findById(clientId, { includeSensitive: true });
        } catch {
          clientRow = null;
        }
        await createIntakeTextDocuments({
          clientId,
          clientRow,
          submissionId,
          link,
          intakeData,
          clientIndex,
          ipAddress: updatedSubmission.ip_address || null,
          expiresAt: retentionExpiresAt,
          organizationId: req.body?.organizationId || null
        });

        // Persist each intake "piece" (answers PDF, registration ticket PDF)
        // as its own per-client PHI doc, so they survive even when the
        // combined bundle merge/upload fails. See helper for rationale.
        await createIntakePiecePdfDocuments({
          clientId,
          clientRow,
          submissionId,
          link,
          intakeData,
          clientIndex,
          ticketPdf,
          ipAddress: updatedSubmission.ip_address || null,
          expiresAt: retentionExpiresAt,
          organizationId: req.body?.organizationId || null
        });

        // Same per-child persistence as the school-roi flow — one shared
        // helper means future fixes only need to be made in one place.
        await persistChildIntakeData({
          clientId,
          intakeData,
          clientIndex: i,
          submissionId,
          completedAt: now,
          flowLabel: 'registration',
          documentsComplete: !sharedDocuments.failures.has(Number(clientId)),
          intakeCompletionNote: 'Marked received automatically after intake/registration completion'
        });

        scheduleIntakePacketBootstraps({
          clientIds: [clientId],
          agencyId: Number(clientRow?.agency_id || link?.agency_id || 0) || null,
          submissionId,
          actorUserId: null
        });

        await queueSchoolIntakeReviewTask({
          clientId,
          submissionId,
          clientIndex,
          link,
          intakeData,
          submittedAt: now
        });
      }
    }

    // Per-client loop summary so the operator can immediately tell whether
    // PHI rows landed for every signed PDF or whether some failed at the DB
    // layer. If `phiDocsCreated < phiDocsAttempted` the per-iteration
    // `[publicIntake] client_phi_documents insert failed` log above has the
    // exact SQL/code/state for diagnosis.
    await recordSharedPacketFailure(submissionId, sharedDocuments.failures);

    console.info('[publicIntake] registration finalize per-client loop summary', {
      submissionId,
      rawClientsCount: rawClients.length,
      intakeClientRowsCreated: intakeClientRows.length,
      packetDocumentTemplateCount: Array.isArray(packetDocumentTemplates) ? packetDocumentTemplates.length : 0,
      phiDocsAttempted,
      phiDocsCreated,
      phiDocsFailed
    });

    const answersPdfStart = Date.now();
    const answersPdf = await buildAnswersPdfBuffer({
      link,
      intakeData,
      submissionId,
      submission: updatedSubmission
    });
    markSubmitStep('answersPdfBuild', Date.now() - answersPdfStart);

    let downloadUrl = null;
    let bundleResult = null;
    let bundleSaveFailed = false;
    // Hoisted so the completion email can ATTACH the actual packet PDF (not
    // just a download link). Parents have repeatedly reported "no email"
    // because expiring signed URLs went to spam — sending the bytes inline
    // means the family always has the packet even if the link rots.
    let combinedPdfBuffer = null;
    // Multi-child submissions deliberately skip the combined bundle — each
    // child owns a fully isolated per-child packet built above. See the
    // matching guard in the school-roi flow for the same rationale.
    const isMultiChildRegSubmission = Array.isArray(rawClients) && rawClients.length > 1;
    // Hoisted so multiple downstream blocks (email body, completion hints
    // persist) can read the summarized event string without hitting a
    // ReferenceError when the email branch is skipped. Reassigned inside the
    // email block when we actually resolve the event details.
    let registrationEventSummary = '';
    if (pdfPaths.length > 0 && !isMultiChildRegSubmission) {
      // Combined-bundle build/upload is wrapped in its own try/catch so a
      // failure here does NOT abort per-client Intake Packet PHI doc creation
      // or the completion email. (See school-roi flow above for the parallel
      // implementation; same hard-learned lesson.)
      try {
        // Combined bundle prefix order: registration ticket → answers summary
        // → all per-template signed PDFs.
        const combinedPrefixBuffers = [ticketPdf, answersPdf].filter(Boolean);
        const mergeStart = Date.now();
        const mergedPdfRaw = await PublicIntakeSigningService.mergeSignedPdfsFromPaths(
          pdfPaths,
          combinedPrefixBuffers
        );
        markSubmitStep('combinedBundleMerge', Date.now() - mergeStart);
        const compressStart = Date.now();
        const { buffer: mergedPdf } = await compressPdfBuffer(
          Buffer.isBuffer(mergedPdfRaw) ? mergedPdfRaw : Buffer.from(mergedPdfRaw),
          { label: `registration-combined-${submissionId}` }
        );
        markSubmitStep('combinedBundleCompress', Date.now() - compressStart);
        const bundleHash = DocumentSigningService.calculatePDFHash(mergedPdf);
        // Capture the buffer so the completion email can attach the PDF
        // directly. Big buffers are released the moment the request handler
        // returns (we never store them past the email send below).
        combinedPdfBuffer = mergedPdf;
        const saveStart = Date.now();
        bundleResult = await StorageService.saveIntakeBundle({
          submissionId,
          fileBuffer: mergedPdf,
          filename: `intake-bundle-${submissionId}.pdf`
        });
        markSubmitStep('combinedBundleUpload', Date.now() - saveStart);
        await IntakeSubmission.updateById(submissionId, {
          combined_pdf_path: bundleResult.relativePath,
          combined_pdf_hash: bundleHash
        });
        downloadUrl = await StorageService.getSignedUrl(bundleResult.relativePath, 60 * 24 * 7);

        // Single-child storage dedup: per-client bundle save was skipped above.
        // Point this child's bundle_pdf_path at the combined bundle so all the
        // existing readers (per-child receipt download, communications email
        // links, retention cleanup) keep working. Push a clientBundles entry
        // so the completion email's per-child packet link resolves.
        const isSingleChildFinalize = Array.isArray(rawClients) && rawClients.length === 1;
        if (isSingleChildFinalize) {
          const onlyClient = rawClients[0] || null;
          const onlyRow = intakeClientRows[0] || null;
          if (onlyRow?.id && !onlyRow?.bundle_pdf_path) {
            try {
              await IntakeSubmissionClient.updateById(onlyRow.id, {
                bundle_pdf_path: bundleResult.relativePath,
                bundle_pdf_hash: bundleHash
              });
              onlyRow.bundle_pdf_path = bundleResult.relativePath;
              onlyRow.bundle_pdf_hash = bundleHash;
            } catch (dedupErr) {
              console.warn('[publicIntake] single-child bundle dedup failed to update intake_submission_clients (registration flow)', {
                submissionId,
                intakeClientRowId: onlyRow.id,
                error: dedupErr?.message || dedupErr
              });
            }
          }
          if (!clientBundles.length) {
            clientBundles.push({
              clientId: onlyClient?.id || null,
              clientName: onlyClient?.fullName || null,
              filename: `intake-bundle-${submissionId}.pdf`,
              downloadUrl
            });
          }
        }
      } catch (combinedBundleErr) {
        bundleSaveFailed = true;
        console.error('[publicIntake] combined bundle build/save failed (registration flow) — continuing so per-client Intake Packet docs and completion email still go out', {
          submissionId,
          pdfPathCount: pdfPaths.length,
          error: combinedBundleErr?.message || combinedBundleErr,
          stack: combinedBundleErr?.stack
        });
      }

    }

    // ---------------------------------------------------------------------
    // Per-child Intake Packet PHI attach + email delivery — MUST run for both
    // single-child and multi-child finalizes. Previously these were both
    // nested inside the `!isMultiChildRegSubmission` guard above, which meant
    // multi-child submissions skipped the packet PHI doc AND got no
    // completion email. The per-child bundles are already written in the
    // earlier rawClients loop (see line ~6858), so we pick either the per-
    // child bundle path or fall back to the combined bundle for single-child
    // submissions where we deliberately skipped the per-client bundle save.
    // ---------------------------------------------------------------------
    if (pdfPaths.length > 0 && sharedDocuments.failures.size === 0) {
      // Multi-child safe per-client packet attachment.
      // See createIntakePacketDocument doc comment — combined bundle path
      // can NOT be used for every child due to UNIQUE(storage_path).
      const isMultiClientFinalize = Array.isArray(rawClients) && rawClients.length > 1;
      const packetFailures = [];
      for (let pi = 0; pi < rawClients.length; pi += 1) {
        const clientPayload = rawClients[pi];
        const clientId = clientPayload?.id || null;
        if (!clientId) continue;
        let clientRow = null;
        try {
          clientRow = await Client.findById(clientId, { includeSensitive: true });
        } catch {
          clientRow = null;
        }
        const perClientRow = intakeClientRows[pi] || null;
        const perClientBundlePath = perClientRow?.bundle_pdf_path || null;
        const packetStoragePath = isMultiClientFinalize
          ? (perClientBundlePath || null)
          : (perClientBundlePath || bundleResult?.relativePath || null);
        if (!packetStoragePath) {
          packetFailures.push({
            clientId,
            reason: bundleSaveFailed && !perClientBundlePath
              ? 'combined_bundle_save_failed'
              : 'missing_per_child_bundle_path',
            multiChild: isMultiClientFinalize
          });
        } else {
          const packetResult = await createIntakePacketDocument({
            clientId,
            clientRow,
            submissionId,
            storagePath: packetStoragePath,
            ipAddress: updatedSubmission.ip_address || null,
            expiresAt: retentionExpiresAt,
            link,
            organizationId: req.body?.organizationId || null
          });
          if (!packetResult?.ok) {
            packetFailures.push({
              clientId,
              reason: packetResult?.reason || 'unknown',
              error: packetResult?.error || null,
              storagePath: packetStoragePath
            });
          }
        }

        // Notify admin/CPA team (same as paper packet upload) so they can process the intake
        let agencyId = clientRow?.agency_id || null;
        if (!agencyId && link?.organization_id) {
          const scope = String(link?.scope_type || '').toLowerCase();
          if (scope === 'school') {
            agencyId = await AgencySchool.getActiveAgencyIdForSchool(link.organization_id);
          }
          if (!agencyId) {
            agencyId = await OrganizationAffiliation.getActiveAgencyIdForOrganization(link.organization_id);
          }
          if (!agencyId) agencyId = link.organization_id;
        }
        const submittedSchoolOrgId = String(link?.scope_type || '').toLowerCase() === 'school'
          ? (Number(link?.organization_id || 0) || null)
          : null;
        const schoolOrgId =
          submittedSchoolOrgId ||
          clientRow?.school_organization_id ||
          clientRow?.organization_id ||
          req.body?.organizationId ||
          null;
        const clientLabel =
          clientPayload?.fullName || clientRow?.identifier_code || clientRow?.initials || `ID ${clientId}`;
        await notifyNewPacketUploaded({
          agencyId,
          schoolOrganizationId: schoolOrgId,
          clientId,
          clientNameOrIdentifier: clientLabel,
          clientInitials: clientRow?.initials || clientPayload?.initials || null,
          mode: 'digital_submission'
        }).catch((error) => {
          console.error('[packetNotification] Delivery needs review', {
            clientId,
            code: error?.code || 'packet_notification_failed'
          });
        });
        maybeNotifyClinicalSafetyAlert({
          agencyId,
          clientId,
          clientName: clientLabel,
          intakeData
        });
      }
      if (packetFailures.length) {
        console.error('[multi_child_packet_failures] some children did not get an Intake Packet PHI doc', {
          submissionId,
          totalChildren: rawClients.length,
          failures: packetFailures
        });
      }

      // Reuse the registration ticket setup hoisted earlier (event
      // placeholders, receipt token + URL, org context). Generating new ones
      // here would issue a second registration_receipt_token and invalidate
      // the URL printed in the bundled ticket PDF.
      const eventPlaceholdersForEmailSubmit = eventPlaceholdersHoisted
        || await loadRegistrationEventFieldPlaceholders(intakeData, link);
      const registrationReceiptUrlSubmit = registrationReceiptUrlHoisted || '';
      const completionEmailFromAddressSubmit =
        process.env.GOOGLE_WORKSPACE_FROM_ADDRESS
        || process.env.GOOGLE_WORKSPACE_DEFAULT_FROM
        || '';

      // Resolve the event summary BEFORE checking email configuration so the
      // completion-hints persist block (further below) can save it even when
      // email delivery is off or fails.
      try {
        const evSelForSummary = normalizeRegistrationSelections(intakeData)
          .find((s) => registrationEntityType(s) === 'company_event');
        const aidForSummary = Number(
          orgContextHoisted?.agency?.id || link?.agency_id || 0
        ) || null;
        if (evSelForSummary?.entityId && aidForSummary) {
          const [erows] = await pool.execute(
            'SELECT title, starts_at FROM company_events WHERE id = ? AND agency_id = ? LIMIT 1',
            [Number(evSelForSummary.entityId), aidForSummary]
          );
          const er = erows?.[0];
          if (er) {
            const st = er.starts_at ? new Date(er.starts_at).toLocaleString() : '';
            registrationEventSummary = [String(er.title || '').trim(), st]
              .filter(Boolean)
              .join(' — ');
          }
        }
      } catch (summaryErr) {
        console.warn('[publicIntake] registrationEventSummary resolve failed', {
          submissionId,
          message: summaryErr?.message || summaryErr
        });
        registrationEventSummary = '';
      }

      if (updatedSubmission.signer_email && EmailService.isConfigured()) {
        emailDelivery.attempted = true;
        // NOTE (parent feedback follow-up): the completion email was not
        // arriving even for single-client registrations. Only the inner
        // sendEmail call used to be inside a try/catch — anything that ran
        // BEFORE send (org-context lookup, template-name lookup, signed-URL
        // enrichment, resolvePacketCompletionEmailContent) could throw and
        // bubble all the way up to Express, which bailed out of the whole
        // submission handler before the send ever ran. Wrap the entire
        // prep+send in one try/catch so email prep errors are logged and
        // recorded on `emailDelivery` instead of aborting the response.
        try {
        const clientCount = rawClients.length || 1;
        const { organization, agency } = orgContextHoisted?.organization || orgContextHoisted?.agency
          ? orgContextHoisted
          : await resolveIntakeOrgContext(link, { issuedRoiLink: null, boundClient: null });
        const portalBase = String(config.frontendUrl || '').replace(/\/$/, '');
        const registrationLoginPageUrl = clientPortalInviteUrl({portal:await intakePortalForClients(agency,{clients:createdClients,channel:link.master_channel,school:link.scope_type==='school'}),existingAccount:true});
        const regFlowEmail = linkSupportsPublicRegistrationFeatures(link);
        const portalGuardian = updatedSubmission.guardian_user_id ? await User.findById(updatedSubmission.guardian_user_id) : null;
        const ownsPortalEmail = portalGuardian && [portalGuardian.email, portalGuardian.personal_email, portalGuardian.work_email].some(email => email && String(email).trim().toLowerCase() === String(updatedSubmission.signer_email).trim().toLowerCase());
        const registrationPasswordlessUrl =
          ownsPortalEmail && link.create_guardian && (newGuardianPasswordlessLoginUrl || '')
            ? (newGuardianPasswordlessLoginUrl || '')
            : '';
        // Per-child enrichment for the single confirmation email (multi-child).
        //
        // Performance note (see Issue 5 in the registration-delay thread):
        // this block used to call `IntakeSubmissionDocument.listBySubmissionId`
        // ONCE PER CHILD, look up each template name with its own SQL, and
        // generate every signed URL sequentially. For a ~5-doc / 1-child
        // packet that's 5 round-trips to GCS for signed URLs alone, each
        // blocking the HTTP response. For multi-child it multiplies.
        //
        // Fetch the submission docs + template-name map ONCE, then issue all
        // signed-URL requests in parallel with Promise.all so the total email-
        // prep cost scales with the slowest single signed-URL call instead of
        // the sum.
        const enrichStart = Date.now();
        const allSubmissionDocs = await IntakeSubmissionDocument.listBySubmissionId(submissionId);
        const templateIdSet = new Set(
          (allSubmissionDocs || [])
            .map((d) => Number(d?.document_template_id || 0))
            .filter((id) => Number.isFinite(id) && id > 0)
        );
        const templateNameById = new Map();
        if (templateIdSet.size) {
          try {
            const placeholders = Array.from(templateIdSet).map(() => '?').join(',');
            const [tplRows] = await pool.execute(
              `SELECT id, name FROM document_templates WHERE id IN (${placeholders})`,
              Array.from(templateIdSet)
            );
            for (const r of tplRows || []) {
              templateNameById.set(Number(r.id), String(r.name || 'Signed Document'));
            }
          } catch (tplLookupErr) {
            console.warn('[publicIntake] batch template name lookup failed (email enrichment)', {
              submissionId,
              message: tplLookupErr?.message || tplLookupErr
            });
          }
        }
        const bundlesForEmailSubmit = await Promise.all(
          (clientBundles || []).map(async (bundle) => {
            const enriched = { ...bundle, signedDocuments: [] };
            try {
              const childDocs = (allSubmissionDocs || []).filter(
                (d) => Number(d.client_id || 0) === Number(bundle.clientId || 0)
              );
              const signedDocuments = await Promise.all(
                childDocs
                  .filter((d) => d?.signed_pdf_path)
                  .map(async (d) => {
                    const templateName = templateNameById.get(Number(d.document_template_id)) || 'Signed Document';
                    let url = '';
                    try {
                      url = await StorageService.getSignedUrl(d.signed_pdf_path, 60 * 24 * 7);
                    } catch {
                      // best-effort — email still goes, the per-doc link will
                      // just be blank for this particular file.
                    }
                    return { name: templateName, downloadUrl: url };
                  })
              );
              enriched.signedDocuments = signedDocuments;
            } catch (lookupErr) {
              console.error('[publicIntake] failed to enrich clientBundles for email', {
                submissionId,
                clientId: bundle?.clientId,
                error: lookupErr?.message || lookupErr
              });
            }
            return enriched;
          })
        );
        const enrichMs = Date.now() - enrichStart;
        if (enrichMs > 5000) {
          // This is THE loop that tended to dominate the multi-minute
          // registration wait, so log loudly when it's still slow.
          console.warn('[publicIntake] clientBundles email enrichment slow', {
            submissionId,
            bundleCount: (clientBundles || []).length,
            docCount: (allSubmissionDocs || []).length,
            ms: enrichMs
          });
        }
        const packetEmail = await resolvePacketCompletionEmailContent({
          link,
          agencyId: link?.agency_id || agency?.id || null,
          signerName: updatedSubmission.signer_name || '',
          signerEmail: updatedSubmission.signer_email || '',
          clientCount,
          primaryClientName,
          schoolName: organization?.name || '',
          agencyName: agency?.name || '',
          downloadUrl,
          expiresInDays: 7,
          registrationLoginEmail: updatedSubmission.signer_email || '',
          registrationNeedsSetup: !!(link.create_guardian && newGuardianCreated),
          registrationTempPassword: regFlowEmail && link.create_guardian && newGuardianCreated
            ? (newGuardianTemporaryPassword || '')
            : '',
          portalLoginUrl: registrationLoginPageUrl,
          registrationPasswordlessUrl,
          registrationEventSummary,
          registrationReceiptUrl: registrationReceiptUrlSubmit,
          fromAddress: completionEmailFromAddressSubmit,
          eventPlaceholders: eventPlaceholdersForEmailSubmit,
          returningMatchClientInitials: returningAutoMatchInitialsForEmailSubmit || '',
          clientBundles: bundlesForEmailSubmit
        });
        {
          const sendOutcome = await deliverPacketCompletionEmail({
            to: updatedSubmission.signer_email,
            subject: packetEmail.subject,
            text: packetEmail.text,
            html: packetEmail.html,
            packetPdfBuffer: combinedPdfBuffer,
            link,
            agencyId: link?.agency_id || agency?.id || null,
            clientId: updatedSubmission?.client_id || null,
            organizationId: link?.organization_id || null,
            scopeType: link?.scope_type || null,
            templateType: 'intake_packet_completion',
            submissionId,
            flowLabel: 'registration'
          });
          emailDelivery.sent = sendOutcome.sent;
          emailDelivery.essentialConfirmation = sendOutcome.essentialConfirmation;
          emailDelivery.reason = sendOutcome.error;
          if (!sendOutcome.sent) {
            emailDelivery.error = sendOutcome.error;
            emailDelivery.errorMessage = sendOutcome.errorMessage;
          }
          // Multi-child: mirror the same Communications-tab row onto every
          // sibling so each child's tab shows the completion email rather
          // than appearing silently empty. (Mirrors the school-ROI flow.)
          await mirrorPacketCompletionRowToSiblings({
            to: updatedSubmission.signer_email,
            subject: packetEmail.subject,
            text: packetEmail.text,
            html: packetEmail.html,
            templateType: 'intake_packet_completion',
            link,
            agencyId: link?.agency_id || agency?.id || null,
            primaryClientId: updatedSubmission?.client_id || null,
            siblingClientIds: (rawClients || []).map((c) => c?.id).filter(Boolean),
            submissionId,
            flowLabel: 'registration',
            outcome: sendOutcome
          });
        }
        } catch (emailPrepErr) {
          // Catches everything BEFORE the inner send's try — org-context
          // resolution, template/doc enrichment, resolvePacketCompletionEmailContent,
          // etc. Without this, a failure here aborted the whole request
          // even though the submission, PDFs, and enrollment were already
          // persisted. Parents reported this as "no completion email even
          // though the packet was processed" — this guard ensures the
          // response still returns 200 with emailDelivery.error populated.
          console.error('[publicIntake] registration completion email prep failed', {
            submissionId,
            to: updatedSubmission?.signer_email || null,
            message: emailPrepErr?.message || String(emailPrepErr || ''),
            stack: emailPrepErr?.stack || null
          });
          emailDelivery.error = emailDelivery.error || 'prep_failed';
          emailDelivery.errorMessage = String(emailPrepErr?.message || 'prep_failed').slice(0, 500);
          // Same diagnostic breadcrumb — if prep died (template lookup, org
          // context resolution, etc.) the staff have nothing in the
          // Communications tab to look at. Write a row so the failure is
          // visible at the same place as a successful send would have been.
          await logSkippedOrFailedEmail({
            to: updatedSubmission?.signer_email || null,
            subject: 'Registration packet completion (prep failed)',
            text: `Completion email could not be prepared: ${emailPrepErr?.message || 'unknown failure'}`,
            html: null,
            agencyId: link?.organization_id || link?.agency_id || null,
            clientId: updatedSubmission?.client_id || null,
            templateType: 'intake_packet_completion',
            deliveryStatus: 'failed',
            errorMessage: emailDelivery.errorMessage,
            metadata: { submissionId, reason: 'prep_failed', flow: 'registration' }
          });
          // Mirror the prep-failure to siblings so child 2+ Communications
          // tabs aren't silently empty when the primary fails at prep.
          await mirrorPacketCompletionRowToSiblings({
            to: updatedSubmission?.signer_email || null,
            subject: 'Registration packet completion (prep failed)',
            text: `Completion email could not be prepared: ${emailPrepErr?.message || 'unknown failure'}`,
            html: null,
            templateType: 'intake_packet_completion',
            link,
            agencyId: link?.organization_id || link?.agency_id || null,
            primaryClientId: updatedSubmission?.client_id || null,
            siblingClientIds: (rawClients || []).map((c) => c?.id).filter(Boolean),
            submissionId,
            flowLabel: 'registration',
            outcome: { sent: false, error: 'prep_failed', errorMessage: emailDelivery.errorMessage }
          });
        }
      } else if (updatedSubmission.signer_email && !EmailService.isConfigured()) {
        emailDelivery.attempted = true;
        emailDelivery.sent = false;
        emailDelivery.error = 'email_not_configured';
        console.warn('[publicIntake] registration completion email skipped — EmailService not configured', {
          submissionId,
          to: updatedSubmission?.signer_email || null
        });
        // Always leave a Communications-tab breadcrumb. Without this row the
        // user has no way to tell "EmailService unconfigured" apart from
        // "we just lost the send" — and they explicitly asked that EVERY
        // attempted/skipped email show up.
        await logSkippedOrFailedEmail({
          to: updatedSubmission.signer_email,
          subject: 'Registration packet completion (skipped)',
          text: 'Completion email was not sent because the platform email integration is not configured.',
          html: null,
          agencyId: link?.organization_id || link?.agency_id || null,
          clientId: updatedSubmission?.client_id || null,
          templateType: 'intake_packet_completion',
          deliveryStatus: 'skipped',
          errorMessage: 'send skipped — email_not_configured',
          metadata: { submissionId, reason: 'email_not_configured', flow: 'registration' }
        });
        await mirrorPacketCompletionRowToSiblings({
          to: updatedSubmission.signer_email,
          subject: 'Registration packet completion (skipped)',
          text: 'Completion email was not sent because the platform email integration is not configured.',
          html: null,
          templateType: 'intake_packet_completion',
          link,
          agencyId: link?.organization_id || link?.agency_id || null,
          primaryClientId: updatedSubmission?.client_id || null,
          siblingClientIds: (rawClients || []).map((c) => c?.id).filter(Boolean),
          submissionId,
          flowLabel: 'registration',
          outcome: { skipped: true, error: 'email_not_configured', errorMessage: 'send skipped — email_not_configured' }
        });
      } else if (!updatedSubmission.signer_email) {
        // Parents occasionally reported no email even with a single client —
        // trace exactly why so we can tell the difference between
        // "EmailService isn't configured" and "signer never gave us an email".
        console.warn('[publicIntake] registration completion email skipped — submission has no signer_email', {
          submissionId,
          hasSignerEmail: false,
          emailServiceConfigured: EmailService.isConfigured()
        });
        // Same Communications-tab breadcrumb story — if the family submitted
        // without leaving us an email address we still want a trace of it on
        // the client's record, attached via client_id only.
        await logSkippedOrFailedEmail({
          to: null,
          subject: 'Registration packet completion (skipped — no signer email)',
          text: 'Completion email was not sent because the submission did not include a signer email address.',
          html: null,
          agencyId: link?.organization_id || link?.agency_id || null,
          clientId: updatedSubmission?.client_id || null,
          templateType: 'intake_packet_completion',
          deliveryStatus: 'skipped',
          errorMessage: 'send skipped — no_signer_email',
          metadata: { submissionId, reason: 'no_signer_email', flow: 'registration' }
        });
        await mirrorPacketCompletionRowToSiblings({
          to: null,
          subject: 'Registration packet completion (skipped — no signer email)',
          text: 'Completion email was not sent because the submission did not include a signer email address.',
          html: null,
          templateType: 'intake_packet_completion',
          link,
          agencyId: link?.organization_id || link?.agency_id || null,
          primaryClientId: updatedSubmission?.client_id || null,
          siblingClientIds: (rawClients || []).map((c) => c?.id).filter(Boolean),
          submissionId,
          flowLabel: 'registration',
          outcome: { skipped: true, error: 'no_signer_email', errorMessage: 'send skipped — no_signer_email' }
        });
      }
    }

    if (linkSupportsPublicRegistrationFeatures(link) && link.create_guardian) {
      try {
        const portalBase = String(config.frontendUrl || '').replace(/\/$/, '');
        const loginPageUrl = portalBase ? `${portalBase}/login` : null;
        const merged = mergeIntakeSubmissionPatch(intakeData, {
          registration_completion_new_guardian: !!newGuardianCreated,
          registration_completion_login_email: updatedSubmission.signer_email || null,
          registration_completion_portal_url: loginPageUrl,
          registration_completion_event: registrationEventSummary || null
        });
        await IntakeSubmission.updateById(submissionId, {
          intake_data: JSON.stringify(merged),
          intake_data_hash: hashIntakeData(merged)
        });
      } catch (persistErr) {
        console.error('[publicIntake] registration completion hints persist failed (submit)', {
          submissionId,
          message: persistErr?.message || persistErr
        });
      }
    }

    // Persist latest guardian contact details from public intake (mirrors finalizePublicIntake).
    const persistClientIds = new Set();
    if (Number(updatedSubmission?.client_id || 0)) persistClientIds.add(Number(updatedSubmission.client_id));
    for (const c of createdClients || []) {
      const cid = Number(c?.id || 0);
      if (cid) persistClientIds.add(cid);
    }
    for (const clientId of isClientUpdatePacket(link) ? [] : persistClientIds) {
      try {
        const guardianProfile = extractGuardianProfileFromPayload({
          payload: req.body || {},
          intakeData,
          submission: updatedSubmission
        });
        await persistGuardianProfileForClient({
          clientId,
          payload: req.body || {},
          intakeData,
          submission: updatedSubmission,
          source: 'public_intake'
        });
        if (guardianProfile?.email) {
          const guardian = await ensureGuardianAccountLinkedForClient({
            clientId,
            profile: guardianProfile,
            accessEnabled: isEnrollmentReminderLink(link) || !!link.create_guardian
          });
          if (guardian && isEnrollmentReminderLink(link) && !updatedSubmission.guardian_user_id) {
            await IntakeSubmission.updateById(submissionId, { guardian_user_id: guardian.id });
            updatedSubmission.guardian_user_id = guardian.id;
          }
        }
      } catch (persistErr) {
        console.error('[publicIntake] guardian profile persist failed (submit)', {
          clientId,
          message: persistErr?.message
        });
      }
    }

    if (!isClientUpdatePacket(link)) try {
      const latestSub = await IntakeSubmission.findById(submissionId);
      const orderedClientIds = rawClients.map((c) => Number(c?.id || 0)).filter((id) => id > 0);
      await persistIntakeGuardianWaiversFromFinalize({
        link,
        guardianUserId: latestSub?.guardian_user_id,
        clientIdsOrdered: orderedClientIds,
        intakeData,
        payload: req.body || {},
        ipAddress: getClientIpAddress(req),
        userAgent: req.headers['user-agent'] || null
      });
    } catch (waiverPersistErr) {
      console.error('[publicIntake] guardian waiver intake persist failed (submit)', {
        submissionId,
        message: waiverPersistErr?.message || waiverPersistErr
      });
    }

    // Enroll clients and guardian in any classes or events selected during the registration step.
    // This mirrors the same call in finalizePublicIntake so that forms using the submit
    // pathway also complete registration (e.g. smart_registration forms).
    let submitRegistrationEnrollment = null;
    try {
      const enrollClientIds = rawClients
        .map((c) => Number(c?.id || 0))
        .filter((id) => Number.isFinite(id) && id > 0);
      submitRegistrationEnrollment = await enrollSmartRegistrationSelections({
        link,
        intakeData,
        payload: req.body || {},
        submissionId,
        clientIds: enrollClientIds,
        guardianUserId: updatedSubmission?.guardian_user_id || null
      });
      // Surface per-child enrollment failures (mirror of the finalize log).
      if (Array.isArray(submitRegistrationEnrollment?.errors) && submitRegistrationEnrollment.errors.length) {
        console.error('[multi_child_registration] enrollment errors during submit', {
          submissionId,
          childIds: enrollClientIds,
          totalChildren: enrollClientIds.length,
          companyEventEnrollments: submitRegistrationEnrollment.companyEventEnrollments,
          classEnrollments: submitRegistrationEnrollment.classEnrollments,
          errors: submitRegistrationEnrollment.errors
        });
      }
    } catch (enrollErr) {
      console.error('[publicIntake] smart registration enrollment failed (submit)', {
        submissionId,
        message: enrollErr?.message || enrollErr
      });
    }

    // Notify staff/coordinators about any company-event registrations completed above.
    try {
      const enrolledEvents = Array.isArray(submitRegistrationEnrollment?.enrolledCompanyEvents)
        ? submitRegistrationEnrollment.enrolledCompanyEvents
        : [];
      if (enrolledEvents.length) {
        const labelByClientId = {};
        for (const c of rawClients) {
          const cid = Number(c?.id || 0);
          if (Number.isFinite(cid) && cid > 0) {
            labelByClientId[cid] = c?.fullName || c?.initials || `client #${cid}`;
          }
        }
        await Promise.all(
          enrolledEvents.map((entry) =>
            notifyCompanyEventRegistrationSubmitted({
              agencyId: entry.agencyId,
              eventId: entry.eventId,
              clientIds: entry.clientIds,
              clientLabels: labelByClientId,
              source: 'public_intake'
            }).catch(() => null)
          )
        );
      }
    } catch (notifyErr) {
      console.error('[publicIntake] company event registration notification failed (submit)', {
        submissionId,
        message: notifyErr?.message || notifyErr
      });
    }

    if (!link.create_client && signedDocs.length > 0) {
      await notifyUnassignedDocuments({
        link,
        submission: updatedSubmission,
        docCount: signedDocs.length
      });
    }

    const submitTotalMs = Date.now() - submitStartedAt;
    // Parents reported ~8 minute waits during registration finalize (see
    // Issue 5 in the registration fixes thread). Log total duration + step
    // breakdown whenever we exceed a generous threshold so the bottleneck is
    // obvious in production logs without spamming for fast runs.
    if (submitTotalMs > 30000 || submitTimings.some((t) => t.ms > 10000)) {
      console.warn('[publicIntake] submitPublicIntake slow finalize', {
        submissionId,
        totalMs: submitTotalMs,
        clientCount: Array.isArray(rawClients) ? rawClients.length : 0,
        templateCount: Array.isArray(packetDocumentTemplates) ? packetDocumentTemplates.length : 0,
        emailAttempted: !!emailDelivery?.attempted,
        emailSent: !!emailDelivery?.sent,
        timings: submitTimings
      });
    }

    // Versioned signed school referral packet bundles for staff Documents UI.
    try {
      if (
        String(link.scope_type || '').toLowerCase() === 'school'
        && String(link.form_type || 'intake').toLowerCase() === 'intake'
      ) {
        const locale = String(link.language_code || 'en').trim() || 'en';
        let agencyIdForPacket = link.organization_id
          ? await AgencySchoolIntakeMaster.resolveParentAgencyIdForSchool(link.organization_id)
          : null;
        let packetVersion = null;
        let masterFormVersion = Number(link.master_form_version || 0) || null;
        if (agencyIdForPacket) {
          const tmpl = await SchoolPacketTemplate.findByAgencyId(agencyIdForPacket, locale);
          packetVersion = tmpl?.version != null ? Number(tmpl.version) : null;
          if (!masterFormVersion) {
            const master = await AgencySchoolIntakeMaster.findByAgencyLanguage(agencyIdForPacket, locale);
            masterFormVersion = master?.version != null ? Number(master.version) : null;
          }
        }
        const contents = [];
        for (const d of signedDocs || []) {
          contents.push({
            type: 'signed_document',
            clientId: d.client_id || null,
            label: d.document_name || d.original_filename || 'Signed document',
            intakeSubmissionDocumentId: d.id || null,
            templateId: d.document_template_id || null
          });
        }
        for (const sectionKey of [
          'informed_group_consent',
          'policy_services',
          'hipaa_notice'
        ]) {
          const flat =
            sectionKey === 'informed_group_consent' ? intakeData?.packetInformedGroupConsent
              : sectionKey === 'policy_services' ? intakeData?.packetPolicyServices
                : intakeData?.packetHipaaNotice;
          const nested = intakeData?.packetSections?.[sectionKey];
          const resp = nested || flat;
          if (resp?.acknowledged) {
            contents.push({
              type: 'packet_section',
              sectionKey,
              label: sectionKey.replace(/_/g, ' '),
              packetVersion: resp.packetVersion || packetVersion,
              contentHash: resp.contentHash || null
            });
          }
        }
        if (intakeData?.smartSchoolRoi) {
          contents.push({ type: 'school_roi', label: 'School Release of Information' });
        }
        if (intakeData?.smartDisclosure || intakeData?.disclosure) {
          contents.push({ type: 'smart_disclosure', label: 'Disclosure Statement' });
        }
        contents.push({ type: 'questionnaire', label: 'Intake questionnaire / responses' });

        const clientIds = new Set();
        for (const c of rawClients || []) {
          if (c?.id) clientIds.add(Number(c.id));
        }
        if (updatedSubmission?.client_id) clientIds.add(Number(updatedSubmission.client_id));
        for (const cid of clientIds) {
          if (!cid) continue;
          // Attach recent PHI docs for this client from this submission window
          let phiRows = [];
          try {
            phiRows = await ClientPhiDocument.listByClientId?.(cid) || [];
          } catch {
            try {
              const [rows] = await pool.execute(
                `SELECT id, document_type, title, created_at
                 FROM client_phi_documents
                 WHERE client_id = ? AND COALESCE(document_type,'') <> 'private_client_medical_history'
                 ORDER BY id DESC
                 LIMIT 40`,
                [cid]
              );
              phiRows = rows || [];
            } catch {
              phiRows = [];
            }
          }
          const phiContents = contents.filter(item => !item.clientId || Number(item.clientId) === cid);
          for (const p of phiRows) {
            const created = p.created_at ? new Date(p.created_at).getTime() : 0;
            if (created && now && created < new Date(now).getTime() - 2 * 60 * 60 * 1000) continue;
            phiContents.push({
              type: 'phi_document',
              label: p.title || p.document_type || `Document #${p.id}`,
              phiDocumentId: p.id,
              documentType: p.document_type || null
            });
          }
          await ClientSignedSchoolPacket.create({
            clientId: cid,
            intakeSubmissionId: submissionId,
            schoolOrganizationId: Number(link.organization_id || 0) || null,
            agencyId: agencyIdForPacket,
            packetVersion,
            masterFormVersion,
            locale,
            signedAt: now || new Date(),
            contents: phiContents
          });
        }
      }
    } catch (signedPacketErr) {
      console.warn('[publicIntake] signed school packet bundle failed', signedPacketErr?.message || signedPacketErr);
    }

    void persistIntakeClinicianSummaries({
      agency: orgContextHoisted?.agency || null,
      link,
      submission: updatedSubmission,
      signedDocuments: signedDocs,
      clientIdsOrdered: rawClients.map(client => client.id),
      clientIds: [
        ...(createdClients || []).map((c) => c?.id),
        updatedSubmission?.client_id,
        ...(intakeClientRows || []).map((row) => row?.client_id)
      ]
    }).catch((err) => {
      console.warn('[publicIntake] clinician AI summary failed', err?.message || err);
    });

    // Legacy document packets use submit instead of finalize. Create the same
    // invitation server-side, using only clients created/linked by this submission.
    let coGuardianInvite = null;
    if (!req.body?.coGuardianToken && (isEnrollmentReminderLink(link) || link.create_guardian) && createdClients.length) {
      try {
        const agencyIdForInvite = sharedOrgContext?.agency?.id || await resolveAgencyIdForLink(link);
        coGuardianInvite = await CoGuardianInvite.maybeCreateFromIntakeGuardian({
          agencyId: agencyIdForInvite,
          invitedByUserId: updatedSubmission?.guardian_user_id || null,
          enrollmentChannel: link.master_channel || null,
          intakeData, clientIds: createdClients.map(client => Number(client.id)).filter(Boolean),
          source: link.scope_type === 'school' ? 'school' : 'office', publicKey, submissionId
        });
      } catch {
        coGuardianInvite = { deliveryStatus: 'failed', emailed: false };
      }
    }

    try {
      const { activateEnrollmentClientTexts } = await import('../services/clientTextConsent.service.js');
      await activateEnrollmentClientTexts({ agencyId: await resolveAgencyIdForLink(link),
        clientIds: [updatedSubmission.client_id, ...createdClients.map(c => c.id), ...(intakeClientRows || []).map(c => c.client_id)],
        recipientUserId: updatedSubmission.guardian_user_id || null, submissionId });
    } catch (error) { console.warn('[publicIntake] text enrollment deferred', { code: error.code || 'consent_review_required' }); }

    res.json({
      success: true,
      submission: updatedSubmission,
      documents: signedDocs,
      downloadUrl,
      reservationNotice: intakeData?.responses?.submission?.requested_opening_preference?.reservationNotice || null,
      emailDelivery,
      clientBundles,
      coGuardianInvite,
      registrationReturningAutoMatch: returningAutoMatchInitialsForEmailSubmit
        ? { matched: true, initials: returningAutoMatchInitialsForEmailSubmit }
        : null
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /public-intake/registration-receipt/:submissionId?token=...
 * Read-only snapshot data for the guardian receipt page (token issued at finalize).
 */
export const getPublicRegistrationReceipt = async (req, res) => {
  try {
    const submissionId = Number(req.params.submissionId || 0) || null;
    const token = String(req.query.token || '').trim();
    if (!submissionId || !token) {
      return res.status(400).json({ error: { message: 'submissionId and token are required' } });
    }
    const sub = await IntakeSubmission.findById(submissionId);
    if (!sub?.registration_receipt_token || sub.registration_receipt_token !== token) {
      return res.status(404).json({ error: { message: 'Not found' } });
    }
    const link = await IntakeLink.findById(sub.intake_link_id);
    if (!link || !link.is_active) {
      return res.status(404).json({ error: { message: 'Not found' } });
    }
    let intakeData = {};
    if (sub.intake_data) {
      if (typeof sub.intake_data === 'object') {
        intakeData = sub.intake_data;
      } else {
        try { intakeData = JSON.parse(sub.intake_data); } catch { intakeData = {}; }
      }
    }
    const eventPlaceholders = await loadRegistrationEventFieldPlaceholders(intakeData, link);
    const { organization, agency } = await resolveIntakeOrgContext(link, { issuedRoiLink: null, boundClient: null });
    const fromAddress =
      process.env.GOOGLE_WORKSPACE_FROM_ADDRESS
      || process.env.GOOGLE_WORKSPACE_DEFAULT_FROM
      || '';
    const subSnap = intakeData?.responses?.submission && typeof intakeData.responses.submission === 'object'
      ? intakeData.responses.submission
      : {};
    const branding = await buildPublicFormBranding({
      organization,
      agency,
      enrollmentChannel: link.master_channel,
      baseUrl: requestBaseUrl(req)
    });
    return res.json({
      submissionId,
      signerName: sub.signer_name || '',
      signerEmail: sub.signer_email || '',
      formTitle: link.title || '',
      organizationName: organization?.name || '',
      agencyName: agency?.name || '',
      branding,
      fromAddress,
      event: eventPlaceholders,
      registrationSelections: intakeData?.responses?.submission?.registrationSelections || [],
      registrationReturningAutoMatch:
        subSnap.registration_returning_guardian_auto_match === true
        && String(subSnap.registration_returning_matched_initials || '').trim()
          ? { matched: true, initials: String(subSnap.registration_returning_matched_initials || '').trim() }
          : null
    });
  } catch (e) {
    return res.status(500).json({ error: { message: e?.message || 'Server error' } });
  }
};

export const getSchoolIntakeLink = async (req, res, next) => {
  try {
    const orgId = parseInt(req.params.organizationId, 10);
    if (!orgId) return res.status(400).json({ error: { message: 'organizationId is required' } });
    const org = await Agency.findById(orgId);
    if (!org) return res.status(404).json({ error: { message: 'Organization not found' } });
    const orgType = String(org.organization_type || 'school').toLowerCase();
    if (!['school', 'program', 'learning'].includes(orgType)) {
      return res.status(400).json({
        error: { message: 'Intake links are only available for school, program, or learning organizations' }
      });
    }
    // Same scope rules as GET /school-portal/:organizationId/intake-links (affiliated digital forms card).
    const scopeType = orgType === 'program' ? 'program' : 'school';
    let links = await IntakeLink.findByScope({ scopeType, organizationId: orgId, programId: null });
    let activeLinks = (links || []).filter((l) => !!l?.is_active);

    // Schools added via Add School (no onboarding) never got EN/ES shells. Paper packets
    // already use the agency master; seed inheriting digital shells from that master here.
    if (!activeLinks.length && scopeType === 'school') {
      try {
        const agencyId =
          (await AgencySchoolIntakeMaster.resolveParentAgencyIdForSchool(orgId)) ||
          null;
        if (agencyId) {
          const { ensureDigitalIntakeFormsForSchool } = await import(
            '../services/schoolOnboardingIntakeBootstrap.service.js'
          );
          await ensureDigitalIntakeFormsForSchool({
            agencyId,
            schoolOrganizationId: orgId,
            schoolName: org.name,
            createdByUserId: req.user?.id || null,
            onlyIfMissing: true,
            reuseSourcePublicKey: true
          });
          links = await IntakeLink.findByScope({ scopeType, organizationId: orgId, programId: null });
          activeLinks = (links || []).filter((l) => !!l?.is_active);
        }
      } catch (e) {
        console.warn('[getSchoolIntakeLink] auto-bootstrap failed:', e?.message || e);
      }
    }

    if (!activeLinks.length) return res.status(404).json({ error: { message: 'No intake link configured for school' } });
    const referralPool = activeLinks.filter((l) => {
      const ft = String(l?.form_type || 'intake').toLowerCase();
      return ft === 'intake' || ft === 'public_form' || !ft;
    });
    const english = referralPool.filter((l) => !String(l?.language_code || 'en').toLowerCase().startsWith('es'));
    const inheriting = english.filter((l) => Number(l.inherits_school_master || 0) === 1);
    const search = inheriting.length ? inheriting : (english.length ? english : referralPool);
    const packetish = search.find((l) => /referral packet|paquete de referencia|school referral/i.test(String(l?.title || '')));
    const link = packetish || search[0] || activeLinks[0] || null;
    res.json({ link, links: activeLinks, scopeType, organizationId: orgId });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /public-intake/:publicKey/:submissionId/upload
 * Upload files for an intake upload step. Uses multipart/form-data with field 'files'.
 */
export const uploadIntakeFiles = async (req, res, next) => {
  try {
    const publicKey = String(req.params.publicKey || '').trim();
    const submissionId = parseInt(req.params.submissionId, 10);
    const stepId = String(req.body?.stepId || '').trim();
    const label = String(req.body?.label || 'Upload').trim().slice(0, 255);

    if (!submissionId || !stepId) {
      return res.status(400).json({ error: { message: 'submissionId and stepId are required' } });
    }

    const { link } = await resolvePublicIntakeContext(publicKey);
    if (!link || !link.is_active) {
      return res.status(404).json({ error: { message: 'Intake link not found' } });
    }
    const submission = await IntakeSubmission.findById(submissionId);
    if (!submission || submission.intake_link_id !== link.id) {
      return res.status(404).json({ error: { message: 'Submission not found' } });
    }
    if (String(submission.status || '').toLowerCase() === 'submitted') {
      return res.status(400).json({ error: { message: 'Submission already finalized' } });
    }

    const files = Array.isArray(req.files) ? req.files : (req.file ? [req.file] : []);
    if (!files.length) {
      return res.status(400).json({ error: { message: 'No files uploaded' } });
    }

    if (!DocumentEncryptionService.isConfigured()) return res.status(503).json({error:{message:'Encrypted document storage is not available. Please contact the office.'}});
    const pool = (await import('../config/database.js')).default;
    try {
      const [existing] = await pool.execute(
        `SELECT id, storage_path FROM intake_submission_uploads
         WHERE intake_submission_id = ? AND step_id = ?`,
        [submissionId, stepId]
      );
      for (const row of existing || []) {
        const path = String(row?.storage_path || '').trim();
        if (path) {
          try { await StorageService.deleteObject(path); } catch { /* best effort */ }
        }
      }
      if (existing?.length) {
        await pool.execute(
          `DELETE FROM intake_submission_uploads WHERE intake_submission_id = ? AND step_id = ?`,
          [submissionId, stepId]
        );
      }
    } catch (e) {
      if (e?.code !== 'ER_NO_SUCH_TABLE') throw e;
    }

    const saved = [];
    const useEncryption = DocumentEncryptionService.isConfigured();

    for (const f of files) {
      if (!f?.buffer) continue;
      const sanitizedFilename = StorageService.sanitizeFilename(f.originalname || f.name || `upload-${Date.now()}`);
      const encryptionAad = JSON.stringify({
        intakeSubmissionId: submissionId,
        stepId,
        uploadLabel: label,
        filename: sanitizedFilename
      });

      let fileBuffer = f.buffer;
      let storagePath;
      let isEncrypted = 0;
      let encryptionKeyId = null;
      let encryptionWrappedKey = null;
      let encryptionIv = null;
      let encryptionAuthTag = null;
      let encryptionAlg = null;
      let encryptionAadVal = null;

      if (useEncryption) {
        const encResult = await DocumentEncryptionService.encryptBuffer(f.buffer, { aad: encryptionAad });
        fileBuffer = encResult.encryptedBuffer;
        isEncrypted = 1;
        encryptionKeyId = encResult.encryptionKeyId;
        encryptionWrappedKey = encResult.encryptionWrappedKeyB64;
        encryptionIv = encResult.encryptionIvB64;
        encryptionAuthTag = encResult.encryptionAuthTagB64;
        encryptionAlg = encResult.encryptionAlg;
        encryptionAadVal = encryptionAad;
      }

      const result = await StorageService.saveIntakeUpload({
        submissionId,
        stepId,
        fileBuffer,
        filename: sanitizedFilename,
        mimeType: useEncryption ? 'application/octet-stream' : (f.mimetype || null)
      });
      storagePath = result.relativePath;

      try {
        await pool.execute(
          `INSERT INTO intake_submission_uploads
           (intake_submission_id, step_id, upload_label, storage_path, original_filename, file_size, mime_type,
            is_encrypted, encryption_key_id, encryption_wrapped_key, encryption_iv, encryption_auth_tag, encryption_alg, encryption_aad)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            submissionId,
            stepId,
            label,
            storagePath,
            f.originalname || f.name || null,
            f.size || null,
            f.mimetype || null,
            isEncrypted,
            encryptionKeyId,
            encryptionWrappedKey,
            encryptionIv,
            encryptionAuthTag,
            encryptionAlg,
            encryptionAadVal
          ]
        );
      } catch (e) {
        if (e?.code === 'ER_NO_SUCH_TABLE') {
          return res.status(503).json({
            error: { message: 'Upload feature not available (run migration 517_intake_submission_uploads.sql)' }
          });
        }
        if (e?.code === 'ER_BAD_FIELD_ERROR' && String(e?.message || '').includes('is_encrypted')) {
          return res.status(503).json({
            error: { message: 'Upload encryption not available (run migration 518_intake_submission_uploads_encryption.sql)' }
          });
        }
        throw e;
      }
      saved.push({ path: result.relativePath, originalName: f.originalname || f.name });
    }

    res.json({ success: true, count: saved.length, uploads: saved });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /:publicKey/:submissionId/insurance-card-photos
 * Upload front/back insurance card photos for the guardian.
 * Stores images in GCS under intake-insurance/<submissionId>/<slot>.
 */

function normalizePersonName(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z\s'-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function namesLikelyMatch(ocrText, legalFirstName, legalLastName) {
  const text = normalizePersonName(ocrText);
  const first = normalizePersonName(legalFirstName);
  const last = normalizePersonName(legalLastName);
  if (!text || (!first && !last)) return false;
  const hasFirst = first ? text.includes(first) : true;
  const hasLast = last ? text.includes(last) : true;
  return hasFirst && hasLast;
}

/**
 * POST /:publicKey/:submissionId/identity-verify
 * Lightweight encrypted ID upload + OCR name match against legal name.
 */
export const verifyIntakeIdentity = async (req, res, next) => {
  try {
    const publicKey = String(req.params.publicKey || '').trim();
    const submissionId = parseInt(req.params.submissionId, 10);
    if (!submissionId) {
      return res.status(400).json({ error: { message: 'submissionId is required' } });
    }
    const { link } = await resolvePublicIntakeContext(publicKey);
    if (!link?.is_active) return res.status(404).json({ error: { message: 'Intake link not found' } });
    const submission = await IntakeSubmission.findById(submissionId);
    if (!submission || submission.intake_link_id !== link.id) {
      return res.status(404).json({ error: { message: 'Submission not found' } });
    }
    const file = req.file;
    if (!file?.buffer) {
      return res.status(400).json({ error: { message: 'ID image is required' } });
    }
    const legalFirstName = String(req.body?.legalFirstName || '').trim();
    const legalLastName = String(req.body?.legalLastName || '').trim();

    const bucket = await StorageService.getGCSBucket();
    const useEncryption = DocumentEncryptionService.isConfigured();
    if (!bucket || !useEncryption) return res.status(503).json({ error: { message: 'Encrypted document storage is unavailable' } });
    const objectPath = `intake-identity/${submissionId}/id-${crypto.randomUUID()}.enc`;
    let imageUrl = null;
    if (bucket) {
      const gcsFile = bucket.file(objectPath);
      let fileBuffer = file.buffer;
      let saveMimeType = file.mimetype || 'image/jpeg';
      let metadata = { intakeSubmissionId: String(submissionId), kind: 'identity_id', originalMimeType:file.mimetype };
      if (useEncryption) {
        const aad = JSON.stringify({
          intakeSubmissionId: submissionId,
          kind: 'identity_id'
        });
        const encResult = await DocumentEncryptionService.encryptBuffer(file.buffer, { aad });
        fileBuffer = encResult.encryptedBuffer;
        saveMimeType = 'application/octet-stream';
        metadata = {
          ...metadata,
          isEncrypted: '1',
          encryptionKeyId: String(encResult.encryptionKeyId || ''),
          encryptionWrappedKey: String(encResult.encryptionWrappedKeyB64 || ''),
          encryptionIv: String(encResult.encryptionIvB64 || ''),
          encryptionAuthTag: String(encResult.encryptionAuthTagB64 || ''),
          encryptionAlg: String(encResult.encryptionAlg || ''),
          encryptionAad: aad
        };
      }
      await gcsFile.save(fileBuffer, { contentType: saveMimeType, metadata: { metadata } });
      imageUrl = `gs://${bucket.name}/${objectPath}`;
    }

    let ocrText = '';
    try {
      ocrText = await ReferralOcrService.extractText({
        buffer: file.buffer,
        mimeType: file.mimetype || 'image/jpeg'
      });
    } catch {
      ocrText = '';
    }
    const verified = namesLikelyMatch(ocrText, legalFirstName, legalLastName);
    return res.json({
      verified,
      imageUrl,
      message: verified
        ? 'Thank you, you’ve been verified.'
          : 'Your ID choice is saved. Continue to review and submit the enrollment.'
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /:publicKey/:submissionId/portal-credentials
 * Return non-secret portal details or email a verified password-setup link.
 */
export const issuePublicIntakePortalCredentials = async (req, res, next) => {
  try {
    const publicKey = String(req.params.publicKey || '').trim();
    const submissionId = parseInt(req.params.submissionId, 10);
    if (!submissionId) {
      return res.status(400).json({ error: { message: 'submissionId is required' } });
    }
    const { link, issuedRoiLink, boundClient } = await resolvePublicIntakeContext(publicKey);
    if (!link || (!link.is_active && !issuedRoiLink)) {
      return res.status(404).json({ error: { message: 'Intake link not found' } });
    }
    const submission = await IntakeSubmission.findById(submissionId);
    if (!submission || submission.intake_link_id !== link.id) {
      return res.status(404).json({ error: { message: 'Submission not found' } });
    }
    const sessionToken = String(req.body?.sessionToken || req.headers['x-intake-session'] || '').trim();
    if (!sessionToken || !submission.session_token || sessionToken !== submission.session_token) {
      return res.status(403).json({ error: { message: 'Invalid session' } });
    }

    const { agency } = await resolveIntakeOrgContext(link, { issuedRoiLink, boundClient });
    return res.json(await enrollmentPortalAccess({
      submission, agency, req, enrollmentChannel: link.master_channel || null, sendSetupEmail: req.body?.sendSetupEmail === true,
      invitationDeferred: false,
      schoolOrganizationId: link.scope_type === 'school' ? link.organization_id : null
    }));
  } catch (error) {
    next(error);
  }
};

export const saveInsuranceCardPhotos = async (req, res, next) => {
  try {
    const publicKey = String(req.params.publicKey || '').trim();
    const submissionId = parseInt(req.params.submissionId, 10);
    if (!submissionId) {
      return res.status(400).json({ error: { message: 'submissionId is required' } });
    }
    const { link } = await resolvePublicIntakeContext(publicKey);
    if (!link?.is_active) return res.status(404).json({ error: { message: 'Intake link not found' } });
    const submission = await IntakeSubmission.findById(submissionId);
    if (!submission || submission.intake_link_id !== link.id) {
      return res.status(404).json({ error: { message: 'Submission not found' } });
    }

    const files = Array.isArray(req.files) ? req.files : Object.values(req.files || {}).flat();
    const ALLOWED_SLOTS = new Set(INTAKE_INSURANCE_PHOTO_FIELDS);
    const clientIndex = req.body?.clientIndex == null ? null : Number(req.body.clientIndex);
    if (clientIndex !== null && (!Number.isInteger(clientIndex) || clientIndex < 0 || clientIndex > 29)) return res.status(400).json({ error: { message: 'Invalid client index' } });
    const urls = {};
    const extracted = { primary: null, secondary: null };
    const bucket = await StorageService.getGCSBucket();
    const useEncryption = DocumentEncryptionService.isConfigured();
    if (!bucket || !useEncryption) return res.status(503).json({ error: { message: 'Encrypted document storage is unavailable. Please try again later.' } });
    if (!files.length) return res.status(400).json({ error: { message: 'Select an insurance card image' } });

    for (const f of files) {
      const slot = f.fieldname;
      if (!ALLOWED_SLOTS.has(slot) || !f?.buffer) continue;
      if (!['image/jpeg', 'image/png', 'application/pdf'].includes(f.mimetype)) return res.status(400).json({ error: { message: 'Use a JPEG, PNG, or PDF insurance card' } });
      const isIdentity = slot === 'identity_id';
      const key = isIdentity ? `intake-identity/${submissionId}/id-${crypto.randomUUID()}.enc`
        : `intake-insurance/${submissionId}/${clientIndex === null ? "" : `client-${clientIndex}/`}${slot}-${crypto.randomUUID()}.enc`;
      const gcsFile = bucket.file(key);
      let fileBuffer = f.buffer;
      let saveMimeType = f.mimetype || 'image/jpeg';
      let metadata = { intakeSubmissionId: String(submissionId), ...(isIdentity ? { kind: 'identity_id' } : { slot }), originalMimeType: f.mimetype };
      if (useEncryption) {
        const aad = JSON.stringify(isIdentity ? { intakeSubmissionId: submissionId, kind: 'identity_id' }
          : { intakeSubmissionId: submissionId, slot, clientIndex });
        const encResult = await DocumentEncryptionService.encryptBuffer(f.buffer, { aad });
        fileBuffer = encResult.encryptedBuffer;
        saveMimeType = 'application/octet-stream';
        metadata = {
          ...metadata,
          isEncrypted: '1',
          encryptionKeyId: String(encResult.encryptionKeyId || ''),
          encryptionWrappedKey: String(encResult.encryptionWrappedKeyB64 || ''),
          encryptionIv: String(encResult.encryptionIvB64 || ''),
          encryptionAuthTag: String(encResult.encryptionAuthTagB64 || ''),
          encryptionAlg: String(encResult.encryptionAlg || ''),
          encryptionAad: aad
        };
      }
      await gcsFile.save(fileBuffer, {
        contentType: saveMimeType,
        metadata: { metadata }
      });
      // Private object reference only; never a public or long-lived signed URL.
      urls[`${slot}_url`] = `gs://${bucket.name}/${key}`;

      // A pending ID stays private and unverified; insurance OCR must not process it.
      if (isIdentity) continue;

      // OCR best-effort: parse card text to prefill insurer/member/group/subscriber fields.
      const parsed = await extractInsuranceCardFieldsBestEffort(f);
      if (!parsed) continue;
      if (slot.startsWith('primary_')) {
        extracted.primary = {
          ...(extracted.primary || {}),
          ...Object.fromEntries(Object.entries(parsed).filter(([, v]) => String(v || '').trim()))
        };
      } else if (slot.startsWith('secondary_')) {
        extracted.secondary = {
          ...(extracted.secondary || {}),
          ...Object.fromEntries(Object.entries(parsed).filter(([, v]) => String(v || '').trim()))
        };
      }
    }

    res.json({ success: true, urls, extracted });
  } catch (error) {
    next(error);
  }
};

/** Persist the desired provider for care coordination; attach only a proven hold. */
async function attachSubmittedProviderHold(link, intakeData, clients, submission, token) {
  if (isClientUpdatePacket(link) || !allowsProviderPreference(link)) return;
  const agencyId = await resolveAgencyIdForLink(link);
  const clientIds = clients?.length ? clients.map(client => client.id) : [submission?.client_id];
  const preference = intakeData?.responses?.submission?.requested_opening_preference;
  const clientId = clientIds[0];
  const channel = String(link.master_channel || '').toLowerCase();
  const serviceType = ['tutoring', 'coaching', 'consulting'].includes(channel) ? channel : 'counseling';
  const canonicalOpening = await attachEnrollmentOpeningPreference(pool, { agencyId, preference, holdToken: token, serviceType, clientId });
  if (canonicalOpening) {
    intakeData.responses.submission.requested_opening_preference = canonicalOpening;
    if (submission?.id) {
      const updated = await IntakeSubmission.updateById(submission.id, {
        intake_data: JSON.stringify(intakeData), intake_data_hash: hashIntakeData(intakeData)
      });
      Object.assign(submission, updated);
    }
  }
  for (const selectedClientId of [...new Set(clientIds.map(Number).filter(id => id > 0))]) {
    // A shared packet may enroll several children, but a held time belongs to
    // only the client attached above. Others retain a non-reserving preference.
    const clientOpening = canonicalOpening?.reserved && Number(selectedClientId) !== Number(clientId)
      ? { ...canonicalOpening, reserved: false, holdWasActiveAtSubmission: false, status: 'PREFERENCE_ONLY_REQUIRES_STAFF_CONFIRMATION' }
      : canonicalOpening;
    await recordEnrollmentProviderSelection(pool, { agencyId, clientIds: [selectedClientId], submissionId: submission?.id, intakeData, canonicalOpening: clientOpening });
  }
}

/** Resolve the caring tenant for public forms, including school-scoped links. */
const resolveAgencyIdForLink = async (link) => {
  let agencyId = Number(link?.agency_id || 0) || null;
  if (!agencyId && link?.organization_id) {
    const scope = String(link?.scope_type || '').toLowerCase();
    if (scope === 'school') {
      agencyId = await AgencySchool.getActiveAgencyIdForSchool(link.organization_id);
    }
    if (!agencyId) {
      agencyId = await OrganizationAffiliation.getActiveAgencyIdForOrganization(link.organization_id);
    }
    if (!agencyId) {
      agencyId = Number(link.organization_id || 0) || null;
    }
  }
  return agencyId;
};

/** Bind a submission-scoped card owner without granting access to an existing
 * account, wallet, or client based on the email entered on a public form. */
const ensureEarlyGuardianForPayment = async (submission, link, agencyId) => {
  if (!submission) return { guardianUserId:null };
  const raw=submission.intake_data;
  const data=typeof raw==='string' ? JSON.parse(raw) : (raw || {});
  const guardian=data.guardian || {};
  const email=String(guardian.email || data.signerInfo?.email || submission.signer_email || '').trim().toLowerCase();
  if(!email)return {guardianUserId:null};
  await validateQaIntakeGuardian({agencyId,email});
  let user=submission.guardian_user_id ? await User.findById(submission.guardian_user_id) : null;
  if(user && String(user.email||'').trim().toLowerCase()!==email){
    if(String(submission.status)==='submitted')throw Object.assign(new Error('Use the account that completed this enrollment for payment setup.'),{status:403});
    user=null;
  }
  if(!user)user=await User.findByEmail(email);
  const firstName=String(guardian.firstName || submission.signer_name || 'Guardian').trim().split(/\s+/)[0];
  const lastName=String(guardian.lastName || '').trim();
  const accountRole = enrollmentAccountRole({ intakeData: data, guardian });
  if(!user){
    try {user=await User.create({email,passwordHash:null,firstName,lastName,phoneNumber:guardian.phone || submission.signer_phone || null,personalEmail:email,role:accountRole,status:'ACTIVE_EMPLOYEE'});}
    catch(e){user=await User.findByEmail(email);if(!user)throw e;}
  }
  const role = String(user?.role || '').toLowerCase();
  if (!user?.id || (role !== 'client_guardian' && !(role === 'client' && accountRole === 'client'))) {
    throw Object.assign(new Error('Use the account associated with this enrollment to continue payment setup'), { status: 403 });
  }
  // A public email match may bind this submission's new card, but never edits
  // the existing user's identity, password, agency access, or family links.
  if(Number(submission.guardian_user_id||0)!==Number(user.id))await IntakeSubmission.updateById(submission.id,{guardian_user_id:user.id});
  return {guardianUserId:user.id,guardianEmail:email,guardianName:[firstName,lastName].filter(Boolean).join(' ')};
};

/**
 * GET /:publicKey/packages
 * Public catalog of active tenant-wide booking packages for this intake channel.
 */
export const listPublicIntakePackages = async (req, res, next) => {
  try {
    const publicKey = String(req.params.publicKey || '').trim();
    const { link } = await resolvePublicIntakeContext(publicKey);
    if (!link?.is_active) return res.status(404).json({ error: { message: 'Intake link not found' } });

    const agencyId = await resolveAgencyIdForLink(link);
    if (!agencyId) return res.json({ packages: [], businessType: null, paymentOnly: false });

    const channel = String(link.master_channel || '').toLowerCase();
    const paymentOnlyChannels = new Set(['tutoring', 'coaching', 'consulting', 'mentorship']);
    const paymentOnly = paymentOnlyChannels.has(channel);
    let businessType = AgencyBusinessType.normalizeType(req.query.businessType)
      || (paymentOnly ? channel : 'mental_health');

    const { resolveCatalog } = await import('../services/unifiedPackageCatalog.service.js');
    const tenantServiceId = Number(req.query.tenantServiceId || req.query.serviceId || 0) || null;
    const programIdRaw = req.query.programId ?? req.query.learningProgramClassId ?? link.learning_class_id;
    const programId = programIdRaw == null || programIdRaw === ''
      ? null
      : Number(programIdRaw);

    let packages = await resolveCatalog({
      agencyId,
      businessType,
      programId: programId || null,
      publicOnly: true,
      includeInactive: false,
      includeTenantWideWithProgram: !!programId,
      tenantServiceId
    });

    // Fallback: if clinical catalog empty, try any tenant-wide public packages.
    if (!packages.length && !paymentOnly) {
      packages = await resolveCatalog({
        agencyId,
        businessType: null,
        programId: programId || null,
        publicOnly: true,
        includeInactive: false,
        includeTenantWideWithProgram: !!programId,
        tenantServiceId
      });
    }

    res.json({
      packages: (packages || []).map((p) => ({
        id: p.id,
        name: p.name,
        description: p.description || null,
        packageType: p.packageType,
        sessionCount: p.sessionCount,
        priceCents: p.priceCents,
        paymentMode: p.paymentMode,
        businessType: p.businessType,
        billingOptions: p.billingOptions || null,
        domainConfig: p.domainConfig || null,
        allowedTenantServiceIds: p.allowedTenantServiceIds || null,
        learningProgramClassId: p.learningProgramClassId || null
      })),
      businessType,
      paymentOnly,
      agencyId,
      tenantServiceId,
      programId: programId || null
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /:publicKey/stripe-config
 * Returns the Stripe publishable key + connected account ID so the frontend
 * can initialize Stripe.js scoped to the agency's own Stripe account.
 * Safe to expose — publishable keys and account IDs are client-side values.
 */
async function assertIntakeCardContext(req,link,submission,agencyId){
  let onFileInsurance=null;
  const clientIds=new Set();
  if(submission.co_guardian_invite_id){
    const binding=await CoGuardianInvite.resolveCoGuardianResumeBinding(submission,submission.session_token,{agencyId,publicKey:String(req.params.publicKey||'')});
    for(const client of binding?.clients||[])clientIds.add(Number(client.id));
  }
  // Saved server bindings only: never accept client IDs or policy flags supplied by a caller.
  if(submission.client_id)clientIds.add(Number(submission.client_id));
  for(const row of await IntakeSubmissionClient.listBySubmissionId(submission.id))if(row.client_id)clientIds.add(Number(row.client_id));
  if(clientIds.size){
    onFileInsurance=await Promise.all([...clientIds].map(id=>readClientInsurance(id,agencyId)));
  }
  const coverage=assertIntakeCardCollectionAllowed({link,submission,onFileInsurance,reviewed:req.body?.coverageReviewed,fingerprint:req.body?.coverageFingerprint});
  await assertQaStripeTestMode(agencyId);
  return coverage;
}

export const getStripeConfig = async (req, res, next) => {
  try {
    const publicKey = String(req.params.publicKey || '').trim();
    const { link } = await resolvePublicIntakeContext(publicKey);
    if (!link?.is_active) return res.status(404).json({ error: { message: 'Intake link not found' } });

    // Resolve the agency for this intake link
    let agencyId = Number(link?.agency_id || 0) || null;
    if (!agencyId && link?.organization_id) {
      const scope = String(link?.scope_type || '').toLowerCase();
      if (scope === 'school') agencyId = await AgencySchool.getActiveAgencyIdForSchool(link.organization_id);
      if (!agencyId) agencyId = await OrganizationAffiliation.getActiveAgencyIdForOrganization(link.organization_id);
      if (!agencyId) agencyId = Number(link.organization_id || 0) || null;
    }

    const paymentState=await qaStripeCollectionState(agencyId);
    if(!paymentState.allowed)return res.json({stripeEnabled:false,publishableKey:null,connectedAccountId:null,testModeRequired:true,mode:paymentState.mode});
    const publishableKey = getStripePublishableKey(agencyId);
    if (!publishableKey) return res.json({stripeEnabled:false,publishableKey:null,connectedAccountId:null,testModeRequired:paymentState.testModeRequired,mode:paymentState.mode});
    const connectedAccountId = agencyId ? await getAgencyStripeConnectAccountId(agencyId) : null;

    res.json({
      stripeEnabled: !!connectedAccountId,
      publishableKey,
      connectedAccountId,
      testModeRequired:paymentState.testModeRequired,mode:paymentState.mode
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /:publicKey/:submissionId/stripe-setup-intent
 * Creates a Stripe SetupIntent so the frontend can securely collect card details
 * via Stripe Elements. No raw card data ever touches our server.
 */
export const createStripeSetupIntent = async (req, res, next) => {
  try {
    const publicKey = String(req.params.publicKey || '').trim();
    const submissionId = parseInt(req.params.submissionId, 10);
    if (!submissionId) return res.status(400).json({ error: { message: 'submissionId is required' } });

    const { link } = await resolvePublicIntakeContext(publicKey);
    if (!link?.is_active) return res.status(404).json({ error: { message: 'Intake link not found' } });

    const submission = await IntakeSubmission.findById(submissionId);
    if (!submission || submission.intake_link_id !== link.id) {
      return res.status(404).json({ error: { message: 'Submission not found' } });
    }

    const agencyId = await resolveAgencyIdForLink(link);
    await assertIntakeCardContext(req,link,submission,agencyId);

    // Auto-provision the guardian if the final submit hasn't happened yet so
    // the payment step isn't a dead end for first-time families.
    const { guardianUserId, guardianEmail, guardianName } = await ensureEarlyGuardianForPayment(
      submission,
      link,
      agencyId
    );
    if (!guardianUserId) {
      return res.status(400).json({
        error: { message: 'We need your email from the earlier steps to prepare a secure payment form. Please go back and enter your email, then try again.' }
      });
    }

    const connectedAccountId = await getAgencyStripeConnectAccountId(agencyId);
    if (!connectedAccountId) {
      return res.status(400).json({
        error: { message: 'This agency has not connected their Stripe account yet. Contact the organization to complete payment setup.' }
      });
    }

    const setup = await createFamilyCardSetup({ agencyId, userId: guardianUserId, submissionId,
      email: guardianEmail, name: guardianName, connectedAccountId });
    res.json({ ...setup, terms: BILLING_TERMS, termsVersion: BILLING_TERMS_VERSION });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /:publicKey/:submissionId/payment-card
 * Save only an owner-bound, confirmed Stripe SetupIntent.
 * The browser cannot select a Stripe customer or enable recurring charges here.
 */
export const saveGuardianPaymentCard = async (req, res, next) => {
  try {
    if (req.body?.card) return res.status(400).json({ error: { message: 'Raw card data is not accepted. Use the secure Stripe form.' } });
    const publicKey = String(req.params.publicKey || '').trim();
    const submissionId = parseInt(req.params.submissionId, 10);
    if (!submissionId) {
      return res.status(400).json({ error: { message: 'submissionId is required' } });
    }

    const { link } = await resolvePublicIntakeContext(publicKey);
    if (!link?.is_active) return res.status(404).json({ error: { message: 'Intake link not found' } });

    const submission = await IntakeSubmission.findById(submissionId);
    if (!submission || submission.intake_link_id !== link.id) {
      return res.status(404).json({ error: { message: 'Submission not found' } });
    }

    const agencyId = await resolveAgencyIdForLink(link);
    await assertIntakeCardContext(req,link,submission,agencyId);
    if (!agencyId) {
      return res.status(400).json({ error: { message: 'No agency associated with this intake link' } });
    }

    // Mirrors the setup-intent flow — payment can be captured before the final
    // intake submit, so provision the guardian account just-in-time here too.
    const { guardianUserId } = await ensureEarlyGuardianForPayment(
      submission,
      link,
      agencyId
    );
    if (!guardianUserId) {
      return res.status(400).json({
        error: { message: 'We need your email from the earlier steps to save your payment method. Please go back and enter your email, then try again.' }
      });
    }

    const card = await completeFamilyCardSetup({ agencyId, userId: guardianUserId, submissionId,
      setupIntentId: req.body?.setupIntentId, consent: req.body?.consent, ip: req.ip, userAgent: req.get('user-agent') });
    res.json({ success: true, last4: card.card_last4, brand: card.card_brand, cardId: card.id, autoCharge: false });
  } catch (error) {
    next(error);
  }
};

// ---------------------------------------------------------------------------
// Internal Preferences Form — identify a staff user by email
// POST /public-intake/:publicKey/preferences/identify
// ---------------------------------------------------------------------------
export const identifyPreferencesUser = async (req, res, next) => {
  try {
    const publicKey = String(req.params.publicKey || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();

    if (!email) {
      return res.status(400).json({ error: { message: 'Email is required.' } });
    }

    const link = await IntakeLink.findByPublicKey(publicKey);
    if (!link || !link.is_active) {
      return res.status(404).json({ error: { message: 'Preferences link not found.' } });
    }
    if (String(link.form_type || '') !== 'internal_preferences') {
      return res.status(400).json({ error: { message: 'This link is not a preferences form.' } });
    }

    const agencyId = Number(link.agency_id || link.organization_id || 0);

    // Find user by email
    const [userRows] = await pool.execute(
      `SELECT u.id, u.first_name, u.last_name, u.email, u.role, u.status
       FROM users u
       WHERE LOWER(u.email) = ? AND u.is_archived = 0
       LIMIT 1`,
      [email]
    );
    const user = userRows?.[0] || null;

    if (!user) {
      return res.status(404).json({ error: { message: 'No account found with that email address.' } });
    }

    // Verify the user belongs to this agency when the link is agency-scoped
    if (agencyId) {
      const [memberRows] = await pool.execute(
        'SELECT 1 FROM user_agencies WHERE user_id = ? AND agency_id = ? LIMIT 1',
        [user.id, agencyId]
      );
      if (!memberRows.length) {
        return res.status(403).json({ error: { message: 'This account is not associated with the agency for this link.' } });
      }
    }

    const memberships = await User.getAgencies(user.id);
    const tenantRows = (memberships || [])
      .filter((row) => String(row?.organization_type || 'agency').toLowerCase() === 'agency');
    const tenantMap = new Map();
    for (const row of tenantRows) {
      const id = Number(row?.id || 0);
      const name = String(row?.official_name || row?.name || '').trim();
      if (!id || !name || tenantMap.has(id)) continue;
      tenantMap.set(id, { id, name });
    }
    const tenants = Array.from(tenantMap.values());

    const UserPreferences = (await import('../models/UserPreferences.model.js')).default;
    const prefs = await UserPreferences.findByUserId(user.id) || {};

    // Parse JSON blobs if they arrived as strings
    const parseJsonField = (v) => {
      if (!v || typeof v === 'object') return v;
      try { return JSON.parse(v); } catch { return null; }
    };

    return res.json({
      userId: user.id,
      firstName: user.first_name,
      lastName: user.last_name,
      role: user.role,
      tenants,
      preferences: {
        email_enabled: prefs.email_enabled ?? true,
        sms_enabled: prefs.sms_enabled ?? false,
        in_app_enabled: prefs.in_app_enabled ?? true,
        quiet_hours_enabled: prefs.quiet_hours_enabled ?? false,
        quiet_hours_start_time: prefs.quiet_hours_start_time || null,
        quiet_hours_end_time: prefs.quiet_hours_end_time || null,
        quiet_hours_allowed_days: parseJsonField(prefs.quiet_hours_allowed_days) || [],
        notification_categories: parseJsonField(prefs.notification_categories) || {},
        notification_sound_enabled: prefs.notification_sound_enabled ?? true,
        push_notifications_enabled: prefs.push_notifications_enabled ?? false,
        dark_mode: prefs.dark_mode ?? false,
        theme_preference: prefs.theme_preference || (prefs.dark_mode ? 'dark' : 'light'),
        timezone: prefs.timezone || null,
        layout_density: prefs.layout_density || 'standard',
        show_read_receipts: prefs.show_read_receipts ?? false,
        allow_staff_step_in: prefs.allow_staff_step_in ?? true,
      }
    });
  } catch (error) {
    next(error);
  }
};

// ---------------------------------------------------------------------------
// Internal Preferences Form — save updated preferences for a staff user
// PUT /public-intake/:publicKey/preferences/save
// ---------------------------------------------------------------------------
export const savePreferencesUser = async (req, res, next) => {
  try {
    const publicKey = String(req.params.publicKey || '').trim();
    const userId = Number(req.body?.userId || 0);
    const incoming = req.body?.preferences || {};

    if (!userId) {
      return res.status(400).json({ error: { message: 'userId is required.' } });
    }

    const link = await IntakeLink.findByPublicKey(publicKey);
    if (!link || !link.is_active) {
      return res.status(404).json({ error: { message: 'Preferences link not found.' } });
    }
    if (String(link.form_type || '') !== 'internal_preferences') {
      return res.status(400).json({ error: { message: 'This link is not a preferences form.' } });
    }

    const agencyId = Number(link.agency_id || link.organization_id || 0);
    if (agencyId) {
      const [memberRows] = await pool.execute(
        'SELECT 1 FROM user_agencies WHERE user_id = ? AND agency_id = ? LIMIT 1',
        [userId, agencyId]
      );
      if (!memberRows.length) {
        return res.status(403).json({ error: { message: 'This account is not associated with the agency for this link.' } });
      }
    }

    // Allowlist — only fields safe to set from a public form
    const allowed = [
      'email_enabled', 'sms_enabled', 'in_app_enabled',
      'quiet_hours_enabled', 'quiet_hours_start_time', 'quiet_hours_end_time', 'quiet_hours_allowed_days',
      'notification_categories',
      'notification_sound_enabled', 'push_notifications_enabled',
      'dark_mode', 'theme_preference', 'timezone', 'layout_density',
      'show_read_receipts', 'allow_staff_step_in'
    ];

    const updates = {};
    for (const key of allowed) {
      if (key in incoming) updates[key] = incoming[key];
    }

    if (!Object.keys(updates).length) {
      return res.status(400).json({ error: { message: 'No valid preference fields supplied.' } });
    }

    const UserPreferences = (await import('../models/UserPreferences.model.js')).default;
    await UserPreferences.update(userId, updates);

    return res.json({ success: true });
  } catch (error) {
    next(error);
  }
};

async function validateSubmittedProviderPreferences(link, intakeData) {
  const agencyId = await resolveAgencyIdForLink(link);
  const loadProviders = String(link?.master_channel || '').toLowerCase() === 'tutoring'
    ? async (id, options) => {
      const [rows] = await pool.execute(`SELECT u.id, CONCAT_WS(' ', u.first_name, u.last_name) AS name,
        (COALESCE(u.provider_accepting_new_clients, 1) = 1 AND t.accepting_new_students = 1) AS accepting
        FROM users u JOIN user_agencies ua ON ua.user_id = u.id AND ua.agency_id = ?
        JOIN provider_tutoring_profiles t ON t.user_id = u.id AND t.agency_id = ua.agency_id
        JOIN provider_public_service_enrollments e ON e.user_id = u.id AND e.agency_id = ua.agency_id AND e.service_type = 'tutoring' AND e.is_active = 1
        WHERE COALESCE(ua.is_active, 1) = 1 AND COALESCE(u.is_active, 1) = 1
          AND COALESCE(u.is_archived, 0) = 0 AND u.status = 'ACTIVE_EMPLOYEE'`, [id]);
      return scopeLearningIntakeProviders(id, rows.map(row => ({ ...row, acceptingNewClients: !!row.accepting })), options.programType);
    } : listOfficeIntakeProviders;
  if(link.care_invitation) {
    // Staff-issued placement stays server-side; browser choices cannot reroute it.
    const bag=intakeData?.responses?.submission;
    if(bag)for(const key of ['preferred_office_provider_ids','preferred_office_provider_summary','requested_profile_provider_id','enrollment_source','providerSelection','providerSelections','requested_opening_preference'])delete bag[key];
    return null;
  }
  return validateEnrollmentProviderSelection({ link, intakeData, agencyId, loadProviders });
}

function validateIntakeMatchingPreferences(data){
 if(!data||typeof data!=='object')return;
 const bags=[data.responses?.clients,data.intakeResponses?.clients,data.clients];
 for(const clients of bags)if(Array.isArray(clients))for(const client of clients)if(client?.matchingPreferences!=null)validateMatchingPreferences(client.matchingPreferences);
}
