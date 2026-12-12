/**
 * Explicit, non-coercing authorization evidence states for paper enrollment packets.
 *
 * Separates enrollment completion from authorization completion and enforces
 * server-side boundaries for school-staff ROI access grants.
 */

export const AUTHORIZATION_EVIDENCE_STATES = Object.freeze({
  VERIFIED_SIGNATURE: 'verified_signature',
  VERIFIED_PAPER_SIGNATURE: 'verified_paper_signature',
  MISSING_SIGNATURE: 'missing_signature',
  UNCERTAIN_SIGNATURE: 'uncertain_signature',
  VERBAL_ACKNOWLEDGMENT: 'verbal_acknowledgment',
  DECLINED_OPTIONAL_AUTHORIZATION: 'declined_optional_authorization',
  OUTSTANDING_REQUIRED_AUTHORIZATION: 'outstanding_required_authorization'
});

const STATE_ALIASES = Object.freeze({
  verified_signature: AUTHORIZATION_EVIDENCE_STATES.VERIFIED_SIGNATURE,
  verified_paper_signature: AUTHORIZATION_EVIDENCE_STATES.VERIFIED_PAPER_SIGNATURE,
  present: AUTHORIZATION_EVIDENCE_STATES.VERIFIED_PAPER_SIGNATURE,
  missing_signature: AUTHORIZATION_EVIDENCE_STATES.MISSING_SIGNATURE,
  missing: AUTHORIZATION_EVIDENCE_STATES.MISSING_SIGNATURE,
  uncertain_signature: AUTHORIZATION_EVIDENCE_STATES.UNCERTAIN_SIGNATURE,
  uncertain: AUTHORIZATION_EVIDENCE_STATES.UNCERTAIN_SIGNATURE,
  unclear: AUTHORIZATION_EVIDENCE_STATES.UNCERTAIN_SIGNATURE,
  verbal_acknowledgment: AUTHORIZATION_EVIDENCE_STATES.VERBAL_ACKNOWLEDGMENT,
  declined_optional_authorization: AUTHORIZATION_EVIDENCE_STATES.DECLINED_OPTIONAL_AUTHORIZATION,
  declined: AUTHORIZATION_EVIDENCE_STATES.DECLINED_OPTIONAL_AUTHORIZATION,
  outstanding_required_authorization: AUTHORIZATION_EVIDENCE_STATES.OUTSTANDING_REQUIRED_AUTHORIZATION
});

/**
 * Strictly normalize an authorization evidence state.
 * Returns null for unrecognized values so callers reject them rather than coercing.
 */
export function normalizeAuthorizationEvidenceState(raw) {
  const key = String(raw || '').trim().toLowerCase();
  if (!key) return null;
  return STATE_ALIASES[key] || null;
}

export function isVerifiedSignatureState(state) {
  return (
    state === AUTHORIZATION_EVIDENCE_STATES.VERIFIED_SIGNATURE ||
    state === AUTHORIZATION_EVIDENCE_STATES.VERIFIED_PAPER_SIGNATURE
  );
}

/**
 * Any school-staff state beyond 'packet' (no-ROI) grants access that requires
 * a verified signed ROI.
 */
export function isSchoolRoiGrantState(nextState) {
  const s = String(nextState || '').trim().toLowerCase();
  return s === 'limited' || s === 'roi' || s === 'roi_docs';
}

export function buildAuthorizationSummary({ roiState, disclosureState, enrollmentCompletedAt = null }) {
  const roiVerified = isVerifiedSignatureState(roiState);
  const disclosureVerified = isVerifiedSignatureState(disclosureState);
  const roiDeclined = roiState === AUTHORIZATION_EVIDENCE_STATES.DECLINED_OPTIONAL_AUTHORIZATION;

  const outstandingRequiredAuthorizations = [];
  if (!disclosureVerified) {
    outstandingRequiredAuthorizations.push({
      key: 'disclosure_signature',
      state: disclosureState || AUTHORIZATION_EVIDENCE_STATES.OUTSTANDING_REQUIRED_AUTHORIZATION,
      requiredFor: 'packet_consent_bundle'
    });
  }
  if (!roiVerified && !roiDeclined) {
    outstandingRequiredAuthorizations.push({
      key: 'school_roi_signature',
      state: roiState || AUTHORIZATION_EVIDENCE_STATES.OUTSTANDING_REQUIRED_AUTHORIZATION,
      requiredFor: 'school_staff_roi_access'
    });
  }

  const authorizationCompleted = disclosureVerified && (roiVerified || roiDeclined);

  return {
    enrollmentCompleted: Boolean(enrollmentCompletedAt),
    enrollmentCompletedAt: enrollmentCompletedAt || null,
    authorizationCompleted,
    authorizationCompletedAt: authorizationCompleted && enrollmentCompletedAt ? enrollmentCompletedAt : null,
    roiState: roiState || AUTHORIZATION_EVIDENCE_STATES.OUTSTANDING_REQUIRED_AUTHORIZATION,
    disclosureState: disclosureState || AUTHORIZATION_EVIDENCE_STATES.OUTSTANDING_REQUIRED_AUTHORIZATION,
    roiAuthorized: roiVerified,
    disclosureAuthorized: disclosureVerified,
    schoolStaffGrantsPermitted: roiVerified,
    outstandingRequiredAuthorizations
  };
}
