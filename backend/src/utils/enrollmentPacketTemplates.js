/**
 * Version-aware enrollment packet templates, field coverage matrix,
 * structured normalization parsers (names, dates, sex, addresses, guardians),
 * and multi-page written/questionnaire response extraction.
 *
 * Pure module (no DB, no GCS, no external network calls).
 */
import { foldPaperText, paperPacketLocale, englishPaperValue } from './paperPacketLocale.js';

export const EXTRACTION_STATUS = Object.freeze({
  RELIABLE: 'reliable',
  NEEDS_CONFIRMATION: 'needs_confirmation',
  AMBIGUOUS: 'ambiguous',
  CONFLICTING: 'conflicting',
  NOT_FOUND: 'not_found',
  NOT_APPLICABLE: 'not_applicable'
});

export const PACKET_TEMPLATES = Object.freeze({
  SCHOOL_TABLE_EN: {
    id: 'school_intake_table_en',
    label: 'Standard School Enrollment Packet (English — Table Layout)',
    layoutKind: 'table',
    locale: 'en',
    supportsVersionFooter: true,
    expectedPages: 5
  },
  SCHOOL_TABLE_ES: {
    id: 'school_intake_table_es',
    label: 'Standard School Enrollment Packet (Spanish — Table Layout)',
    layoutKind: 'table',
    locale: 'es',
    supportsVersionFooter: true,
    expectedPages: 5
  },
  SCHOOL_LEGACY_INLINE_EN: {
    id: 'school_intake_legacy_inline_en',
    label: 'Legacy School Enrollment Packet (English — Inline Fill Layout)',
    layoutKind: 'legacy_inline',
    locale: 'en',
    supportsVersionFooter: false,
    expectedPages: 6
  },
  SCHOOL_LEGACY_INLINE_ES: {
    id: 'school_intake_legacy_inline_es',
    label: 'Legacy School Enrollment Packet (Spanish — Inline Fill Layout)',
    layoutKind: 'legacy_inline',
    locale: 'es',
    supportsVersionFooter: false,
    expectedPages: 6
  },
  UNKNOWN: {
    id: 'unknown_template',
    label: 'Unrecognized / Conservative Review Packet',
    layoutKind: 'unknown',
    locale: 'en',
    supportsVersionFooter: false,
    expectedPages: null
  }
});

/**
 * Complete field coverage matrix across standardized school enrollment packets.
 */
export const ENROLLMENT_PACKET_FIELD_MATRIX = Object.freeze([
  // Client information (Page 1)
  { key: 'firstName', group: 'client', label: "Dependent's first name", sourcePage: 1, location: 'Intake demographics row 1', extracted: true, destination: 'clients.full_name + paperProcessing.demographics', reviewType: 'administrative', critical: true },
  { key: 'middleName', group: 'client', label: "Dependent's middle name", sourcePage: 1, location: 'Intake demographics row 1', extracted: true, destination: 'clients.full_name + paperProcessing.demographics', reviewType: 'administrative', critical: false },
  { key: 'lastName', group: 'client', label: "Dependent's last name", sourcePage: 1, location: 'Intake demographics row 1', extracted: true, destination: 'clients.full_name + paperProcessing.demographics', reviewType: 'administrative', critical: true },
  { key: 'suffix', group: 'client', label: "Dependent's name suffix", sourcePage: 1, location: 'Intake demographics row 1', extracted: true, destination: 'clients.full_name + paperProcessing.demographics', reviewType: 'administrative', critical: false },
  { key: 'preferredName', group: 'client', label: 'Preferred name', sourcePage: 1, location: 'Intake demographics row 1 (parenthetical/annotation)', extracted: true, destination: 'paperProcessing.demographics.preferredName', reviewType: 'administrative', critical: false },
  { key: 'dateOfBirth', group: 'client', label: "Dependent's Date of Birth", sourcePage: 1, location: 'Intake demographics row 2', extracted: true, destination: 'clients.date_of_birth', reviewType: 'administrative', critical: true },
  { key: 'age', group: 'client', label: "Dependent's Age", sourcePage: 1, location: 'Intake demographics row 2 (cross-check only)', extracted: true, destination: 'DOB consistency check (not persisted separately)', reviewType: 'administrative', critical: false },
  { key: 'administrativeSex', group: 'client', label: "Dependent's Sex", sourcePage: 1, location: 'Intake demographics row 1 (legacy) / row 3 (table)', extracted: true, destination: 'clients.gender', reviewType: 'administrative', critical: true },
  { key: 'grade', group: 'client', label: "Dependent's Grade", sourcePage: 1, location: 'Intake demographics row 2 (legacy) / row 3 (table)', extracted: true, destination: 'clients.grade', reviewType: 'administrative', critical: false },
  { key: 'preferredLanguage', group: 'client', label: 'Preferred language', sourcePage: 1, location: 'Intake demographics / packet locale', extracted: true, destination: 'clients.preferred_language', reviewType: 'administrative', critical: false },
  { key: 'addressStreet', group: 'client', label: "Dependent's Street Address", sourcePage: 1, location: 'Intake demographics address row', extracted: true, destination: 'clients.address_street', reviewType: 'administrative', critical: true },
  { key: 'addressApt', group: 'client', label: 'Apartment / Unit', sourcePage: 1, location: 'Intake demographics address row', extracted: true, destination: 'clients.address_apt', reviewType: 'administrative', critical: false },
  { key: 'addressCity', group: 'client', label: "Dependent's City", sourcePage: 1, location: 'Intake demographics city/state/zip row', extracted: true, destination: 'clients.address_city', reviewType: 'administrative', critical: true },
  { key: 'addressState', group: 'client', label: 'State', sourcePage: 1, location: 'Intake demographics city/state/zip row', extracted: true, destination: 'clients.address_state', reviewType: 'administrative', critical: true },
  { key: 'addressZip', group: 'client', label: 'Zip Code', sourcePage: 1, location: 'Intake demographics city/state/zip row', extracted: true, destination: 'clients.address_zip', reviewType: 'administrative', critical: true },

  // Custody & legal authority (Page 1 & Page 5)
  { key: 'legalCustodian', group: 'custody', label: 'Legal parent or custodian (Yes/No)', sourcePage: 1, location: 'Custody & authority questions', extracted: true, destination: 'paperProcessing.custodyResponses.legalCustodian', reviewType: 'administrative', critical: true },
  { key: 'legalRightToTreat', group: 'custody', label: 'Legal right to obtain treatment (Yes/No)', sourcePage: 1, location: 'Custody & authority questions', extracted: true, destination: 'paperProcessing.custodyResponses.legalRightToTreat', reviewType: 'administrative', critical: true },
  { key: 'custodyDocumentation', group: 'custody', label: 'Willing to provide custody documentation (Yes/No)', sourcePage: 1, location: 'Custody & authority questions', extracted: true, destination: 'paperProcessing.custodyResponses.custodyDocumentation', reviewType: 'administrative', critical: false },

  // Guardians (Page 1 & Page 5)
  { key: 'guardian1Name', group: 'guardian', label: 'Primary guardian name (Your name)', sourcePage: 1, location: 'Guardian contact rows + Page 5 Your Printed Name', extracted: true, destination: 'client_guardians / client_contacts + client_guardian_intake_profiles', reviewType: 'administrative', critical: true },
  { key: 'guardian1Phone', group: 'guardian', label: 'Primary guardian phone (Your phone number)', sourcePage: 1, location: 'Guardian contact rows', extracted: true, destination: 'users.phone_number / client_contacts.phone', reviewType: 'administrative', critical: true },
  { key: 'guardian1Email', group: 'guardian', label: 'Primary guardian email (Your email address)', sourcePage: 1, location: 'Guardian contact rows', extracted: true, destination: 'users.email / client_contacts.email', reviewType: 'administrative', critical: true },
  { key: 'guardian1Relationship', group: 'guardian', label: 'Primary guardian relationship & authority', sourcePage: 5, location: 'Acknowledgement & Consent Summary', extracted: true, destination: 'client_guardians.relationship_title', reviewType: 'administrative', critical: false },
  { key: 'guardian2Name', group: 'guardian', label: 'Additional guardian(s) name', sourcePage: 1, location: 'Other parent/guardian (2 lines)', extracted: true, destination: 'client_guardians / client_contacts', reviewType: 'administrative', critical: false },
  { key: 'guardian2Phone', group: 'guardian', label: 'Additional guardian(s) phone', sourcePage: 1, location: 'Other parent/guardian (2 lines)', extracted: true, destination: 'users.phone_number / client_contacts.phone', reviewType: 'administrative', critical: false },
  { key: 'guardian2Email', group: 'guardian', label: 'Additional guardian(s) email', sourcePage: 1, location: 'Other parent/guardian (2 lines)', extracted: true, destination: 'users.email / client_contacts.email', reviewType: 'administrative', critical: false },

  // Insurance (Page 1)
  { key: 'primaryInsurance', group: 'insurance', label: 'Primary Insurance', sourcePage: 1, location: 'Insurance table col 1 row 1', extracted: true, destination: 'client_insurance_profiles.primary', reviewType: 'billing_handoff', critical: false },
  { key: 'policyHolder', group: 'insurance', label: 'Policy Holder', sourcePage: 1, location: 'Insurance table col 1 row 2', extracted: true, destination: 'client_insurance_profiles.primary.subscriber', reviewType: 'billing_handoff', critical: false },
  { key: 'memberId', group: 'insurance', label: 'Member ID #', sourcePage: 1, location: 'Insurance table col 1 row 3', extracted: true, destination: 'client_insurance_profiles.primary.memberId', reviewType: 'billing_handoff', critical: false },
  { key: 'policyGroup', group: 'insurance', label: 'Policy Group', sourcePage: 1, location: 'Insurance table col 1 row 4', extracted: true, destination: 'client_insurance_profiles.primary.groupNumber', reviewType: 'billing_handoff', critical: false },
  { key: 'secondaryInsurance', group: 'insurance', label: 'Secondary Insurance', sourcePage: 1, location: 'Insurance table col 2 row 1', extracted: true, destination: 'client_insurance_profiles.secondary', reviewType: 'billing_handoff', critical: false },
  { key: 'secondaryHolder', group: 'insurance', label: 'Secondary Holder', sourcePage: 1, location: 'Insurance table col 2 row 2', extracted: true, destination: 'client_insurance_profiles.secondary.subscriber', reviewType: 'billing_handoff', critical: false },
  { key: 'secondaryMemberId', group: 'insurance', label: 'Secondary ID #', sourcePage: 1, location: 'Insurance table col 2 row 3', extracted: true, destination: 'client_insurance_profiles.secondary.memberId', reviewType: 'billing_handoff', critical: false },
  { key: 'secondaryGroup', group: 'insurance', label: 'Secondary Group', sourcePage: 1, location: 'Insurance table col 2 row 4', extracted: true, destination: 'client_insurance_profiles.secondary.groupNumber', reviewType: 'billing_handoff', critical: false },

  // Clinical / Written Questionnaire Responses (Page 1 & Page 2)
  { key: 'historyPhysicalAbuse', group: 'clinical', label: 'History of physical abuse (Yes/No)', sourcePage: 1, location: 'Bottom of page 1', extracted: true, destination: 'paperProcessing.additionalResponses (clinical review)', reviewType: 'clinical', critical: false },
  { key: 'historyNeglect', group: 'clinical', label: 'History of neglect (Yes/No)', sourcePage: 1, location: 'Bottom of page 1', extracted: true, destination: 'paperProcessing.additionalResponses (clinical review)', reviewType: 'clinical', critical: false },
  { key: 'historyEmotionalAbuse', group: 'clinical', label: 'History of emotional/mental abuse (Yes/No)', sourcePage: 1, location: 'Bottom of page 1', extracted: true, destination: 'paperProcessing.additionalResponses (clinical review)', reviewType: 'clinical', critical: false },
  { key: 'historyExplanation', group: 'clinical', label: 'History explanation (Please explain)', sourcePage: 1, location: 'Bottom of page 1', extracted: true, destination: 'paper_packet_demo_candidate_enc.responses (clinical review)', reviewType: 'clinical', critical: false },
  { key: 'medicalInformation', group: 'clinical', label: 'Medical information & food allergens', sourcePage: 1, location: 'Bottom of page 1', extracted: true, destination: 'paper_packet_demo_candidate_enc.responses (clinical review)', reviewType: 'clinical', critical: false },
  { key: 'behavioralChecklist', group: 'clinical', label: '17-item dependent behavioral checklist', sourcePage: 2, location: 'Page 2 checklist table', extracted: true, destination: 'paper_packet_demo_candidate_enc.behavioralResponses (clinical review)', reviewType: 'clinical', critical: false },
  { key: 'concernDuration', group: 'clinical', label: 'How long has this been a concern?', sourcePage: 2, location: 'Bottom of page 2', extracted: true, destination: 'paper_packet_demo_candidate_enc.responses (clinical review)', reviewType: 'clinical', critical: false },
  { key: 'counselingGoals', group: 'clinical', label: 'What do you hope to gain from counseling?', sourcePage: 2, location: 'Bottom of page 2', extracted: true, destination: 'paper_packet_demo_candidate_enc.responses (clinical review)', reviewType: 'clinical', critical: false },
  { key: 'helpfulInPast', group: 'clinical', label: 'Has anything been helpful in the past?', sourcePage: 2, location: 'Bottom of page 2', extracted: true, destination: 'paper_packet_demo_candidate_enc.responses (clinical review)', reviewType: 'clinical', critical: false },

  // Referral & Enrollment Metadata (Page 3 + Admin step)
  { key: 'schoolName', group: 'referral', label: 'School name', sourcePage: 3, location: 'ROI header / upload organization', extracted: true, destination: 'clients.organization_id', reviewType: 'administrative', critical: true },
  { key: 'schoolYear', group: 'referral', label: 'School year', sourcePage: null, location: 'Administrative enrollment step', extracted: false, destination: 'clients.school_year', reviewType: 'administrative', critical: true },
  { key: 'referralSource', group: 'referral', label: 'Referral source', sourcePage: null, location: 'Upload metadata / administrative step', extracted: false, destination: 'paperProcessing.referral.source', reviewType: 'administrative', critical: false },
  { key: 'referralDate', group: 'referral', label: 'Referral date', sourcePage: null, location: 'Administrative step (never fabricated from upload date without confirmation)', extracted: false, destination: 'clients.referral_date', reviewType: 'administrative', critical: true },
  { key: 'packetReceiptDate', group: 'referral', label: 'Packet receipt date', sourcePage: null, location: 'Upload record / administrative step', extracted: false, destination: 'enrollment_packet_processing_sessions.packet_receipt_date', reviewType: 'administrative', critical: false },

  // Consents & Signatures (Pages 3-5)
  { key: 'denySchoolCommunication', group: 'consent', label: 'Optional ROI Deny: School communication & care planning', sourcePage: 3, location: 'ROI optional authorizations', extracted: true, destination: 'paperProcessing.consentReview.optionalDenials', reviewType: 'administrative', critical: false },
  { key: 'denyTreatmentGoals', group: 'consent', label: 'Optional ROI Deny: Treatment goals & plans', sourcePage: 3, location: 'ROI optional authorizations', extracted: true, destination: 'paperProcessing.consentReview.optionalDenials', reviewType: 'administrative', critical: false },
  { key: 'authorizedSchoolStaffDeny', group: 'consent', label: 'Authorized School Staff DENY marks', sourcePage: 4, location: 'ROI staff table', extracted: true, destination: 'client_school_staff_roi_access', reviewType: 'administrative', critical: true },
  { key: 'roiSignature', group: 'consent', label: 'School ROI Signature & Date', sourcePage: 4, location: 'ROI Sign here box', extracted: true, destination: 'clients.roi_expires_at + paperProcessing.consentReview.roi', reviewType: 'administrative', critical: true },
  { key: 'disclosureSignature', group: 'consent', label: 'Packet Consent Summary Signature & Date', sourcePage: 5, location: 'Acknowledgement Sign here box', extracted: true, destination: 'clients.submission_date + paperProcessing.consentReview.disclosure', reviewType: 'administrative', critical: true },
  { key: 'secondGuardianSignature', group: 'consent', label: 'Parent/Guardian #2 Signature & Date (if applicable)', sourcePage: 5, location: 'Acknowledgement Sign here box', extracted: true, destination: 'paperProcessing.consentReview.secondGuardian', reviewType: 'administrative', critical: false }
]);

// ─── Template Identification ──────────────────────────────────────────────────

export function identifyEnrollmentPacketTemplate(rawText, pages = []) {
  const source = String(rawText || '');
  const folded = foldPaperText(source);
  const locale = paperPacketLocale(source, 'auto');

  const hasIntakeHeading = /(?:intake\s+questionnaire|cuestionario\s+de\s+ingreso)/i.test(folded);
  const hasDependentName = /(?:dependent['’‘]?s?\s+name|nombre\s+(?:completo\s+)?del\s+dependiente)/i.test(folded);
  const hasRoiHeading = /(?:consent\s+to\s+release|consentimiento\s+para\s+divulgar)/i.test(folded);
  const hasAckHeading = /(?:acknowledg(?:e)?ment\s+and\s+consent\s+summary|reconocimiento\s+y\s+consentimiento)/i.test(folded);

  // Detect version footer
  const versionMatch = folded.match(/(?:packet\s+version|version\s+del\s+paquete|included\s+in\s+version|incluidos\s+en\s+la\s+version)\s*[:=]?\s*(?:v\.?\s*)?(\d+\.\d+)\b/i)
    || folded.match(/\bversion\s+(\d+\.\d+)\b/i);
  const versionLabel = versionMatch ? versionMatch[1] : null;

  // Distinguish legacy inline-fill layout vs modern table layout:
  // Legacy layout places Dependent's Name + Dependent's Sex on the SAME row, and DOB + Age + Grade on the SAME row,
  // and prints bullet points before "Are you the legal parent" and often "In The School Counselors" without a version footer.
  const lines = source.split(/\r?\n/).map(l => foldPaperText(l).trim()).filter(Boolean);
  const nameAndSexSameLine = lines.some(l => /dependent['’‘]?s?\s+name\b/.test(l) && /dependent['’‘]?s?\s+sex\b/.test(l))
    || lines.some(l => /nombre\s+del\s+dependiente\b/.test(l) && /sexo\s+del\s+dependiente\b/.test(l));
  const dobAgeGradeSameLine = lines.some(l => /date\s+of\s+birth\b/.test(l) && /\bage\b/.test(l) && /\bgrade\b/.test(l))
    || lines.some(l => /fecha\s+de\s+nacimiento\b/.test(l) && /\bedad\b/.test(l) && /\bgrado\b/.test(l));
  const hasLegacyHeader = /in\s+the\s+school\s+counselors/i.test(folded) && !versionLabel;
  const isLegacyLayout = nameAndSexSameLine || dobAgeGradeSameLine || (hasLegacyHeader && hasIntakeHeading && !hasAckHeading);

  // Build page map
  const pageMap = {};
  const pageList = Array.isArray(pages) && pages.length
    ? pages
    : [{ page: 1, text: source }];
  for (const p of pageList) {
    const num = Number(p?.page || 0) || 1;
    const f = foldPaperText(p?.text || '');
    if (/(?:intake\s+questionnaire|cuestionario\s+de\s+ingreso|dependent['’‘]?s?\s+name|nombre\s+del\s+dependiente)/i.test(f) && !pageMap.intake) {
      pageMap.intake = num;
    }
    if (/(?:fidgety|inquieto\/a|how\s+long\s+has\s+this\s+been\s+a\s+concern|cuanto\s+tiempo\s+lleva)/i.test(f) && !pageMap.behavioral) {
      pageMap.behavioral = num;
    }
    if (/(?:consent\s+to\s+release|consentimiento\s+para\s+divulgar)/i.test(f) && !pageMap.roi) {
      pageMap.roi = num;
    }
    if (/(?:authorized\s+school\s+staff|personal\s+escolar\s+autorizado)/i.test(f) && !pageMap.roiStaff) {
      pageMap.roiStaff = num;
    }
    if (/(?:acknowledg(?:e)?ment\s+and\s+consent\s+summary|reconocimiento\s+y\s+consentimiento)/i.test(f) && !pageMap.consentSummary) {
      pageMap.consentSummary = num;
    }
  }

  let template = PACKET_TEMPLATES.UNKNOWN;
  if (hasIntakeHeading || hasDependentName || hasRoiHeading || hasAckHeading) {
    if (isLegacyLayout) {
      template = locale === 'es' ? PACKET_TEMPLATES.SCHOOL_LEGACY_INLINE_ES : PACKET_TEMPLATES.SCHOOL_LEGACY_INLINE_EN;
    } else {
      template = locale === 'es' ? PACKET_TEMPLATES.SCHOOL_TABLE_ES : PACKET_TEMPLATES.SCHOOL_TABLE_EN;
    }
  }

  return {
    templateId: template.id,
    templateLabel: template.label,
    layoutKind: template.layoutKind,
    locale,
    versionLabel,
    versionConfidence: versionLabel ? 0.9 : 0,
    isLegacyPreVersioned: template.layoutKind === 'legacy_inline' || (template.id !== 'unknown_template' && !versionLabel),
    isKnownTemplate: template.id !== PACKET_TEMPLATES.UNKNOWN.id,
    pageMap
  };
}

// ─── Structured Person Name Parser ────────────────────────────────────────────

const NAME_SUFFIXES = new Set(['JR', 'JR.', 'SR', 'SR.', 'II', 'III', 'IV', 'V', 'VI']);
const SURNAME_PARTICLES = new Set([
  'de', 'del', 'dela', 'la', 'las', 'los', 'el', 'san', 'santa', 'st', 'st.',
  'van', 'von', 'der', 'den', 'ter', 'ten', 'da', 'das', 'do', 'dos', 'di', 'du', 'le', 'mac', 'mc'
]);
const NOISE_NAME_PATTERN = /(?:dependent['’‘]?s?\s*(?:name|sex|age|grade|date|address|city)|date\s+of\s+birth|your\s+name|phone\s+number|email\s+address|primary\s+insurance|policy\s+holder|legal\s+parent|custodian|history\s+of)/i;

export function parseStructuredPersonName(raw) {
  let text = String(raw || '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
  // Strip leading/trailing punctuation or underscores from fill lines
  text = text.replace(/^[_\s:.\-–—]+|[_\s:.\-–—]+$/g, '').trim();
  if (!text || text.length > 100 || /^(?:yes|no|si|sí|n\/a|none|unknown|male|female|m|f)$/i.test(text)) {
    return {
      fullName: null, firstName: '', middleName: '', lastName: '', suffix: '', preferredName: '',
      confidence: 0, status: EXTRACTION_STATUS.NOT_FOUND, reason: null
    };
  }
  if (NOISE_NAME_PATTERN.test(text)) {
    // Strip trailing leaked printed label if present
    text = text.split(NOISE_NAME_PATTERN)[0].replace(/[_\s:.\-–—]+$/g, '').trim();
    if (!text) {
      return {
        fullName: null, firstName: '', middleName: '', lastName: '', suffix: '', preferredName: '',
        confidence: 0, status: EXTRACTION_STATUS.NOT_FOUND, reason: 'label_noise'
      };
    }
  }
  // Reject obvious dates/phones/emails
  if (/\d{2,}/.test(text) || /@/.test(text)) {
    return {
      fullName: null, firstName: '', middleName: '', lastName: '', suffix: '', preferredName: '',
      confidence: 0, status: EXTRACTION_STATUS.AMBIGUOUS, reason: 'contains_non_name_tokens'
    };
  }

  // Extract parenthetical or quoted preferred name: e.g. William (Billy) Ray Smith or William "Billy" Smith
  let preferredName = '';
  const prefMatch = text.match(/(?:\(([^()]{1,30})\)|["“]([^"”]{1,30})["”])/);
  if (prefMatch) {
    preferredName = String(prefMatch[1] || prefMatch[2] || '').trim();
    text = text.replace(prefMatch[0], ' ').replace(/\s+/g, ' ').trim();
  }

  // Handle "Last, First Middle" comma format
  let commaFormatted = false;
  if (/^[^,]{2,40},\s*[^,]{2,60}$/.test(text)) {
    const [leftPart, rightPart] = text.split(',').map(s => s.trim());
    // Ensure right part isn't just a suffix ("John Smith, Jr.")
    if (!NAME_SUFFIXES.has(rightPart.toUpperCase())) {
      text = `${rightPart} ${leftPart}`.replace(/\s+/g, ' ').trim();
      commaFormatted = true;
    }
  }

  const tokens = text.split(/\s+/).map(t => t.replace(/^,+|,+$/g, '')).filter(Boolean);
  if (!tokens.length) {
    return {
      fullName: null, firstName: '', middleName: '', lastName: '', suffix: '', preferredName,
      confidence: 0, status: EXTRACTION_STATUS.NOT_FOUND, reason: null
    };
  }

  // Pull trailing suffix (Jr., Sr., III, etc.)
  let suffix = '';
  if (tokens.length >= 2 && NAME_SUFFIXES.has(tokens[tokens.length - 1].toUpperCase())) {
    suffix = tokens.pop();
    if (/^(?:jr|sr)$/i.test(suffix)) suffix = `${suffix[0].toUpperCase()}${suffix.slice(1).toLowerCase()}.`;
  }

  let firstName = '';
  let middleName = '';
  let lastName = '';
  let status = EXTRACTION_STATUS.RELIABLE;
  let confidence = 0.92;
  let reason = null;

  if (tokens.length === 1) {
    firstName = tokens[0];
    status = EXTRACTION_STATUS.NEEDS_CONFIRMATION;
    confidence = 0.55;
    reason = 'single_name_token';
  } else if (tokens.length === 2) {
    [firstName, lastName] = tokens;
  } else {
    firstName = tokens[0];
    // Find where compound surname starts by checking surname particles from right to left
    let lastStart = tokens.length - 1;
    while (lastStart > 1 && SURNAME_PARTICLES.has(tokens[lastStart - 1].toLowerCase().replace(/\.$/, ''))) {
      lastStart -= 1;
    }

    if (lastStart === 1) {
      // e.g., "Ana De La Cruz" -> firstName: Ana, lastName: De La Cruz
      lastName = tokens.slice(1).join(' ');
    } else if (lastStart < tokens.length - 1) {
      // e.g., "Carlos Miguel De La Cruz" -> first: Carlos, middle: Miguel, last: De La Cruz
      middleName = tokens.slice(1, lastStart).join(' ');
      lastName = tokens.slice(lastStart).join(' ');
    } else if (tokens.length === 3) {
      // Standard 3-token name: First Middle Last (e.g. "Maya Elena Reyes" or "Jordan Q. Lee")
      // Never stuff middleName into lastName!
      middleName = tokens[1];
      lastName = tokens[2];
      // If middle token is a full word (not an initial) and not comma-formatted, mark reliable for standard middle name
      // unless both tokens[1] and tokens[2] look like a potential two-part Hispanic surname (flag gentle confirmation)
      if (!commaFormatted && middleName.replace(/\.$/, '').length > 1 && !/^[A-Z]\.?$/.test(middleName)) {
        confidence = 0.85;
      }
    } else {
      // 4+ tokens without clear particles: e.g. "Sofia Marie Reyes Morales" -> ambiguous middle vs compound surname
      middleName = tokens[1];
      lastName = tokens.slice(2).join(' ');
      status = EXTRACTION_STATUS.NEEDS_CONFIRMATION;
      confidence = 0.7;
      reason = 'ambiguous_compound_name';
    }
  }

  const fullName = [firstName, middleName, lastName, suffix].filter(Boolean).join(' ');
  return {
    fullName,
    firstName,
    middleName,
    lastName,
    suffix,
    preferredName,
    confidence,
    status,
    reason
  };
}

// ─── Flexible Date Parser ─────────────────────────────────────────────────────

const MONTHS = {
  jan: 1, january: 1, enero: 1, ene: 1,
  feb: 2, february: 2, febrero: 2,
  mar: 3, march: 3, marzo: 3,
  apr: 4, april: 4, abril: 4, abr: 4,
  may: 5, mayo: 5,
  jun: 6, june: 6, junio: 6,
  jul: 7, july: 7, julio: 7,
  aug: 8, august: 8, agosto: 8, ago: 8,
  sep: 9, sept: 9, september: 9, septiembre: 9, setiembre: 9,
  oct: 10, october: 10, octubre: 10,
  nov: 11, november: 11, noviembre: 11,
  dec: 12, december: 12, diciembre: 12, dic: 12
};

export function isValidCalendarYmd(ymd) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(ymd || ''))) return false;
  const parsed = Date.parse(`${ymd}T12:00:00Z`);
  return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === ymd;
}

function expandTwoDigitYear(yy, kind = 'dob', referenceYear = new Date().getUTCFullYear()) {
  const n = Number(yy);
  if (!Number.isInteger(n) || n < 0 || n > 99) return null;
  const pivot = (referenceYear % 100) + 1; // e.g., 27 in 2026
  if (kind === 'signature' || kind === 'referral') {
    return n <= pivot ? 2000 + n : 1900 + n;
  }
  // DOB: 00..currentYear -> 2000+n (pediatric & young adult); otherwise 1900+n
  return n <= (referenceYear % 100) ? 2000 + n : 1900 + n;
}

export function parseFlexibleDate(raw, { locale = 'en', kind = 'dob', referenceYear = new Date().getUTCFullYear() } = {}) {
  const original = String(raw || '').trim();
  if (!original) {
    return { value: null, rawText: '', confidence: 0, status: EXTRACTION_STATUS.NOT_FOUND, reason: null };
  }

  // Normalize OCR spacing around slashes/hyphens and clean common OCR digit slips ONLY inside date-like strings
  let text = original.replace(/\s*([\/\-.])\s*/g, '$1').replace(/,/g, ' ').replace(/\s+/g, ' ').trim();

  // 1. ISO YYYY-MM-DD
  const iso = text.match(/\b(19\d{2}|20\d{2})-(\d{1,2})-(\d{1,2})\b/);
  if (iso) {
    const ymd = `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`;
    if (isValidCalendarYmd(ymd)) {
      return { value: ymd, rawText: original, confidence: 0.96, status: EXTRACTION_STATUS.RELIABLE, reason: null };
    }
  }

  // 2. Named month: "March 14 2015", "Mar 14, 15", "14 de marzo de 2015", "14 Mar 2015"
  const folded = foldPaperText(text);
  const monthFirst = folded.match(/\b([a-z]{3,10})\.?\s+(\d{1,2})(?:st|nd|rd|th)?\s+(19\d{2}|20\d{2}|\d{2})\b/);
  if (monthFirst && MONTHS[monthFirst[1]]) {
    const year = monthFirst[3].length === 2 ? expandTwoDigitYear(monthFirst[3], kind, referenceYear) : Number(monthFirst[3]);
    const ymd = `${year}-${String(MONTHS[monthFirst[1]]).padStart(2, '0')}-${String(Number(monthFirst[2])).padStart(2, '0')}`;
    if (isValidCalendarYmd(ymd)) {
      const twoDigit = monthFirst[3].length === 2;
      return {
        value: ymd,
        rawText: original,
        confidence: twoDigit ? 0.84 : 0.95,
        status: twoDigit ? EXTRACTION_STATUS.NEEDS_CONFIRMATION : EXTRACTION_STATUS.RELIABLE,
        reason: twoDigit ? 'two_digit_year' : null
      };
    }
  }
  const dayFirst = folded.match(/\b(\d{1,2})\s+(?:de\s+)?([a-z]{3,10})\.?\s+(?:de\s+)?(19\d{2}|20\d{2}|\d{2})\b/);
  if (dayFirst && MONTHS[dayFirst[2]]) {
    const year = dayFirst[3].length === 2 ? expandTwoDigitYear(dayFirst[3], kind, referenceYear) : Number(dayFirst[3]);
    const ymd = `${year}-${String(MONTHS[dayFirst[2]]).padStart(2, '0')}-${String(Number(dayFirst[1])).padStart(2, '0')}`;
    if (isValidCalendarYmd(ymd)) {
      const twoDigit = dayFirst[3].length === 2;
      return {
        value: ymd,
        rawText: original,
        confidence: twoDigit ? 0.84 : 0.95,
        status: twoDigit ? EXTRACTION_STATUS.NEEDS_CONFIRMATION : EXTRACTION_STATUS.RELIABLE,
        reason: twoDigit ? 'two_digit_year' : null
      };
    }
  }

  // 3. Numeric slash/dash/dot: MM/DD/YYYY or MM/DD/YY (with careful OCR O->0, I/l->1 normalization)
  const ocrFixed = text.replace(/\b([0-9OlI]{1,2})[\/\-.]([0-9OlI]{1,2})[\/\-.]([0-9OlI]{2,4})\b/, (_, a, b, c) =>
    `${a.replace(/[O]/g, '0').replace(/[lI]/g, '1')}/${b.replace(/[O]/g, '0').replace(/[lI]/g, '1')}/${c.replace(/[O]/g, '0').replace(/[lI]/g, '1')}`
  );
  const hadOcrRepair = ocrFixed !== text;
  const num = ocrFixed.match(/\b(\d{1,2})[\/\-.](\d{1,2})[\/\-.](19\d{2}|20\d{2}|\d{2})\b/);
  if (num) {
    const first = Number(num[1]);
    const second = Number(num[2]);
    const twoDigitYear = num[3].length === 2;
    const year = twoDigitYear ? expandTwoDigitYear(num[3], kind, referenceYear) : Number(num[3]);
    if (!year) {
      return { value: null, rawText: original, confidence: 0, status: EXTRACTION_STATUS.AMBIGUOUS, reason: 'invalid_year' };
    }
    // Spanish packet numeric date ambiguity check: if both <= 12 and different, never silently guess DD/MM vs MM/DD!
    if (locale === 'es' && first <= 12 && second <= 12 && first !== second) {
      return {
        value: null,
        rawText: original,
        confidence: 0.4,
        status: EXTRACTION_STATUS.AMBIGUOUS,
        reason: 'ambiguous_day_month_order'
      };
    }
    let month = first;
    let day = second;
    if (first > 12 && second <= 12) {
      month = second;
      day = first;
    }
    if (month < 1 || month > 12 || day < 1 || day > 31) {
      return { value: null, rawText: original, confidence: 0, status: EXTRACTION_STATUS.AMBIGUOUS, reason: 'out_of_range_date' };
    }
    const ymd = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    if (!isValidCalendarYmd(ymd)) {
      return { value: null, rawText: original, confidence: 0, status: EXTRACTION_STATUS.AMBIGUOUS, reason: 'invalid_calendar_date' };
    }
    const needsConfirm = twoDigitYear || hadOcrRepair;
    return {
      value: ymd,
      rawText: original,
      confidence: hadOcrRepair ? 0.72 : twoDigitYear ? 0.85 : 0.95,
      status: needsConfirm ? EXTRACTION_STATUS.NEEDS_CONFIRMATION : EXTRACTION_STATUS.RELIABLE,
      reason: hadOcrRepair ? 'ocr_digit_repaired' : twoDigitYear ? 'two_digit_year' : null
    };
  }

  return { value: null, rawText: original, confidence: 0, status: EXTRACTION_STATUS.AMBIGUOUS, reason: 'unparseable_date' };
}

// ─── Administrative Sex Parser ────────────────────────────────────────────────

const SEX_MAP = {
  m: 'Male',
  mal: 'Male',
  male: 'Male',
  boy: 'Male',
  masculino: 'Male',
  masc: 'Male',
  hombre: 'Male',
  varon: 'Male',
  nino: 'Male',
  f: 'Female',
  fem: 'Female',
  female: 'Female',
  girl: 'Female',
  femenino: 'Female',
  mujer: 'Female',
  nina: 'Female',
  other: 'Other',
  otro: 'Other',
  otra: 'Other',
  nonbinary: 'Non-binary',
  'non-binary': 'Non-binary',
  unknown: 'Unknown',
  desconocido: 'Unknown',
  desconocida: 'Unknown',
  'prefer not to say': 'Prefer not to say',
  'prefiero no decir': 'Prefer not to say',
  'prefiere no decir': 'Prefer not to say'
};

export function parseAdministrativeSex(raw) {
  let text = String(raw || '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
  // Strip any leaked next label like "M Dependent's Grade 4"
  text = text.split(/\b(?:dependent['’‘]?s?\s*(?:grade|age|date|address)|grado|edad|fecha)\b/i)[0]
    .replace(/^[_\s:.\-–—()\[\]]+|[_\s:.\-–—()\[\]]+$/g, '')
    .trim();
  if (!text) {
    return { value: null, rawText: '', confidence: 0, status: EXTRACTION_STATUS.NOT_FOUND };
  }
  const folded = foldPaperText(text);
  if (SEX_MAP[folded]) {
    const exact = ['male', 'female', 'other', 'unknown', 'prefer not to say', 'masculino', 'femenino'].includes(folded);
    return {
      value: SEX_MAP[folded],
      rawText: text,
      confidence: exact ? 0.96 : 0.9,
      status: EXTRACTION_STATUS.RELIABLE
    };
  }
  // Check first token if clearly M/F/Male/Female followed by stray punctuation
  const firstToken = folded.split(/[\s,;/]+/)[0];
  if (SEX_MAP[firstToken] && folded.length <= 20 && !/\b(?:male|female|m|f)\b.*\b(?:male|female|m|f)\b/.test(folded)) {
    return {
      value: SEX_MAP[firstToken],
      rawText: text,
      confidence: 0.85,
      status: EXTRACTION_STATUS.NEEDS_CONFIRMATION
    };
  }
  // Fallback to existing bilingual helper
  const translated = englishPaperValue('administrativeSex', text);
  const canonical = ['Male', 'Female', 'Other', 'Unknown', 'Prefer not to say']
    .find(opt => opt.toLowerCase() === String(translated || '').toLowerCase());
  if (canonical) {
    return { value: canonical, rawText: text, confidence: 0.9, status: EXTRACTION_STATUS.RELIABLE };
  }
  return { value: null, rawText: text, confidence: 0, status: EXTRACTION_STATUS.AMBIGUOUS };
}

// ─── Address Component Parser ─────────────────────────────────────────────────

const US_STATE_CODES = new Set([
  'AL','AK','AZ','AR','CA','CO','CT','DE','FL','GA','HI','ID','IL','IN','IA','KS','KY','LA','ME','MD',
  'MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ','NM','NY','NC','ND','OH','OK','OR','PA','RI','SC',
  'SD','TN','TX','UT','VT','VA','WA','WV','WI','WY','DC'
]);
const US_STATE_NAMES = {
  colorado: 'CO', kansas: 'KS', nebraska: 'NE', wyoming: 'WY', utah: 'UT', 'new mexico': 'NM',
  arizona: 'AZ', texas: 'TX', california: 'CA', oklahoma: 'OK', florida: 'FL', 'new york': 'NY'
};
const CITY_ABBREVIATIONS = {
  'colo spgs': 'Colorado Springs',
  'colo. spgs': 'Colorado Springs',
  'colo. spgs.': 'Colorado Springs',
  'col spgs': 'Colorado Springs',
  'co spgs': 'Colorado Springs',
  'cos': 'Colorado Springs',
  'csprings': 'Colorado Springs',
  'c spgs': 'Colorado Springs'
};

function cleanNoiseFromAddress(raw) {
  let s = String(raw || '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
  s = s.replace(/^[_\s:.\-–—]+|[_\s:.\-–—]+$/g, '').trim();
  // Remove leaked printed labels or custody prompt lines
  s = s.split(/(?:are you the legal parent|i have a legal right|your name|your phone|your email|es usted el padre|tengo el derecho legal|dependent['’‘]?s?\s*(?:city|name|sex|age|grade|date))/i)[0].trim();
  // Strip leading leaked date tokens like "03/14/2015 123 Oak St"
  s = s.replace(/^(?:\d{1,2}[\/.-]\d{1,2}[\/.-](?:19\d{2}|20\d{2}|\d{2})|(?:19\d{2}|20\d{2})-\d{2}-\d{2})\s+/, '').trim();
  return s;
}

function normalizeStateToken(raw) {
  const s = String(raw || '').replace(/[_\s.,:;]+/g, ' ').trim();
  if (!s) return null;
  const upper = s.toUpperCase();
  if (US_STATE_CODES.has(upper)) return upper;
  const two = upper.match(/\b([A-Z]{2})\b/);
  if (two && US_STATE_CODES.has(two[1])) return two[1];
  const lower = s.toLowerCase();
  if (US_STATE_NAMES[lower]) return US_STATE_NAMES[lower];
  return null;
}

function normalizeZipToken(raw) {
  const text = String(raw || '').trim();
  // Handle common OCR letter slips in ZIP (e.g. "B0922" or "8O919" -> flag confirmation!)
  const exact = text.match(/\b(\d{5}(?:-\d{4})?)\b/);
  if (exact) return { value: exact[1], repaired: false };
  const repairable = text.match(/\b([0-9BOlIS]{5})(?:-([0-9BOlIS]{4}))?\b/);
  if (repairable) {
    const fix = str => str.replace(/B/g, '8').replace(/O/g, '0').replace(/[lI]/g, '1').replace(/S/g, '5');
    const fixed = repairable[2] ? `${fix(repairable[1])}-${fix(repairable[2])}` : fix(repairable[1]);
    if (/^\d{5}(?:-\d{4})?$/.test(fixed)) return { value: fixed, repaired: true };
  }
  return { value: null, repaired: false };
}

export function parseAddressComponents({ street = '', apt = '', city = '', state = '', zip = '' } = {}) {
  let outStreet = cleanNoiseFromAddress(street);
  let outApt = cleanNoiseFromAddress(apt);
  let outCity = cleanNoiseFromAddress(city);
  let outState = normalizeStateToken(state);
  let zipInfo = normalizeZipToken(zip);
  let outZip = zipInfo.value;
  let zipRepaired = zipInfo.repaired;
  let cityExpandedFromAbbrev = false;
  let cityOriginal = outCity;
  const warnings = [];

  // Reject pure date or pure non-address noise in street
  if (outStreet && (/^\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}$/.test(outStreet) || /^(?:yes|no|male|female|state|zip|city)$/i.test(outStreet))) {
    outStreet = '';
  }

  // If city cell actually holds "Colorado Springs, CO 80919" or "Colo Spgs CO 80922"
  if (outCity) {
    const cityStateZip = outCity.match(/^(.+?)[,\s]+([A-Za-z]{2})\s+(\d{5}(?:-\d{4})?)$/);
    if (cityStateZip && US_STATE_CODES.has(cityStateZip[2].toUpperCase())) {
      outCity = cityStateZip[1].replace(/,+$/, '').trim();
      if (!outState) outState = cityStateZip[2].toUpperCase();
      if (!outZip) outZip = cityStateZip[3];
    } else {
      const cityState = outCity.match(/^(.+?),\s*([A-Za-z]{2})$/);
      if (cityState && US_STATE_CODES.has(cityState[2].toUpperCase())) {
        outCity = cityState[1].trim();
        if (!outState) outState = cityState[2].toUpperCase();
      }
      // Strip leaked "State CO Zip 80919"
      if (/\bstate\b/i.test(outCity)) {
        const afterState = outCity.split(/\bstate\b/i)[1] || '';
        if (!outState) outState = normalizeStateToken(afterState);
        if (!outZip) {
          const z = normalizeZipToken(afterState);
          outZip = z.value;
          zipRepaired = zipRepaired || z.repaired;
        }
        outCity = outCity.split(/\bstate\b/i)[0].trim();
      }
    }
  }

  // If state cell also contains ZIP ("CO 80919")
  if (!outZip && state) {
    const z = normalizeZipToken(state);
    if (z.value) {
      outZip = z.value;
      zipRepaired = zipRepaired || z.repaired;
    }
  }

  // If full address was written on the Street line ("123 Oak St Apt 4B, Colorado Springs, CO 80919")
  if (outStreet) {
    const fullLine = outStreet.match(/^(.+?),\s*([A-Za-z.\s]{2,40}?)[,\s]+([A-Za-z]{2})\s+(\d{5}(?:-\d{4})?)$/);
    if (fullLine && US_STATE_CODES.has(fullLine[3].toUpperCase())) {
      outStreet = fullLine[1].trim();
      if (!outCity) outCity = fullLine[2].trim();
      if (!outState) outState = fullLine[3].toUpperCase();
      if (!outZip) outZip = fullLine[4];
    } else {
      // Also handle no-comma trailing "City ST 80919" when city/state/zip are blank
      const noCommaFull = !outCity && outStreet.match(/^(\d+\s+.+?\b(?:st|street|ave|avenue|rd|road|dr|drive|ln|lane|ct|court|pl|place|blvd|boulevard|way|cir|circle|trl|trail|pkwy|parkway|ter|terrace|loop)\.?(?:\s+(?:apt|unit|ste|suite|lot|bldg|#)\s*[A-Za-z0-9-]+)?)\s+([A-Za-z.\s]{3,35}?)\s+([A-Za-z]{2})\s+(\d{5}(?:-\d{4})?)$/i);
      if (noCommaFull && US_STATE_CODES.has(noCommaFull[3].toUpperCase())) {
        outStreet = noCommaFull[1].trim();
        outCity = noCommaFull[2].trim();
        if (!outState) outState = noCommaFull[3].toUpperCase();
        if (!outZip) outZip = noCommaFull[4];
      }
    }

    // Extract Apt / Unit / # from street address cleanly
    if (!outApt) {
      const aptMatch = outStreet.match(/(?:,|\s)+((?:apt\.?|apartment|unit|ste\.?|suite|lot|bldg\.?|trlr\.?|#)\s*[A-Za-z0-9-]+)\s*$/i);
      if (aptMatch) {
        outApt = aptMatch[1].replace(/\s+/g, ' ').trim();
        outStreet = outStreet.slice(0, aptMatch.index).replace(/,\s*$/, '').trim();
      }
    }
  }

  // Clean stray noise from city
  if (outCity && (/^\d{3,}\b/.test(outCity) || /\b(?:male|female|masculino|femenino|custodian|dependent|parent|custodio|yes|no)\b/i.test(outCity) || outCity.length > 80)) {
    warnings.push('city_noise_filtered');
    outCity = '';
  }

  // Expand known handwritten city abbreviations (flag for gentle confirmation)
  if (outCity) {
    const cityKey = foldPaperText(outCity).replace(/[,;]/g, '').replace(/\s+/g, ' ').trim();
    if (CITY_ABBREVIATIONS[cityKey]) {
      cityOriginal = outCity;
      outCity = CITY_ABBREVIATIONS[cityKey];
      cityExpandedFromAbbrev = true;
    }
  }

  return {
    addressStreet: outStreet || null,
    addressApt: outApt || null,
    addressCity: outCity || null,
    addressState: outState || null,
    addressZip: outZip || null,
    meta: {
      cityExpandedFromAbbrev,
      cityOriginal: cityExpandedFromAbbrev ? cityOriginal : null,
      zipRepaired,
      warnings
    }
  };
}

// ─── Guardian & Contact Extraction ────────────────────────────────────────────

export function extractPhoneToken(raw) {
  const m = String(raw || '').match(/(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/);
  if (!m) return null;
  const digits = m[0].replace(/\D/g, '');
  const ten = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits;
  if (ten.length !== 10) return m[0];
  return `(${ten.slice(0, 3)}) ${ten.slice(3, 6)}-${ten.slice(6)}`;
}

export function extractEmailToken(raw) {
  const repaired = String(raw || '')
    .replace(/\s*@\s*/g, '@')
    .replace(/@([A-Za-z0-9-]+)\s*\.\s*([A-Za-z]{2,})/g, '@$1.$2');
  const m = repaired.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
  return m ? m[0].toLowerCase() : null;
}

const RELATIONSHIP_HINTS = [
  [/\b(?:mother|mom|madre|mama|mam[aá])\b/i, 'Mother'],
  [/\b(?:father|dad|padre|papa|pap[aá])\b/i, 'Father'],
  [/\b(?:step-?mother|stepmom|madrastra)\b/i, 'Stepmother'],
  [/\b(?:step-?father|stepdad|padrastro)\b/i, 'Stepfather'],
  [/\b(?:grandmother|grandma|abuela)\b/i, 'Grandmother'],
  [/\b(?:grandfather|grandpa|abuelo)\b/i, 'Grandfather'],
  [/\b(?:legal\s+guardian|guardian|tutor(?:a)?)\b/i, 'Legal Guardian'],
  [/\b(?:foster\s+parent)\b/i, 'Foster Parent'],
  [/\b(?:aunt|t[ií]a)\b/i, 'Aunt'],
  [/\b(?:uncle|t[ií]o)\b/i, 'Uncle'],
  [/\b(?:self)\b/i, 'Self']
];

export function extractRelationshipHint(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  for (const [re, label] of RELATIONSHIP_HINTS) {
    if (re.test(s)) return label;
  }
  return null;
}

/**
 * Parse a single guardian contact entry (may span 1-2 lines containing name, relationship, phone, email).
 */
export function parseGuardianContactBlock(rawText) {
  const text = String(rawText || '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!text || /^(?:n\/a|none|no|ninguno|ninguna|same|deceased|-+)$/i.test(text)) return null;

  const email = extractEmailToken(text);
  const phone = extractPhoneToken(text);
  const relationship = extractRelationshipHint(text);

  let remainder = text;
  if (email) remainder = remainder.replace(new RegExp(email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), ' ');
  if (phone) {
    // Strip the raw phone substring (any formatting)
    remainder = remainder.replace(/(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/, ' ');
  }
  // Strip parenthetical relationship tags like "(Father)" or "- Mother"
  remainder = remainder
    .replace(/\(\s*(?:mother|mom|father|dad|step-?mother|step-?father|grandmother|grandfather|legal\s+guardian|guardian|madre|padre|tutora?)\s*\)/gi, ' ')
    .replace(/\b(?:mother|mom|father|dad|legal\s+guardian|guardian|madre|padre|tutora?|phone|email|cell|home|work)\s*[:\-–—]?/gi, ' ')
    .replace(/[,;|\/\-–—]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const name = parseStructuredPersonName(remainder);
  if (!name.fullName && !phone && !email) return null;

  return {
    fullName: name.fullName,
    firstName: name.firstName,
    middleName: name.middleName,
    lastName: name.lastName,
    suffix: name.suffix,
    phone,
    email,
    relationship,
    nameStatus: name.status,
    nameConfidence: name.confidence,
    rawText: text
  };
}

/**
 * Parse multi-line "Other parent/guardian" text into 1 or more DISTINCT guardian records.
 */
export function parseAdditionalGuardians(lines = []) {
  const cleanedLines = (Array.isArray(lines) ? lines : [lines])
    .flatMap(l => String(l || '').split(/\r?\n/))
    .map(l => l.replace(/^[_\s:.\-–—]+|[_\s:.\-–—]+$/g, '').trim())
    .filter(l => l && !/^(?:n\/a|none|no|ninguno|ninguna)$/i.test(l));

  if (!cleanedLines.length) return [];

  // If explicit semicolon splits two full people on one line: "Jane Doe 719-555-0101; John Doe 719-555-0102"
  const joined = cleanedLines.join('\n');
  if (joined.includes(';')) {
    const segments = joined.split(';').map(s => s.trim()).filter(Boolean);
    const parsedSegments = segments.map(parseGuardianContactBlock).filter(Boolean);
    if (parsedSegments.length >= 2 && parsedSegments.every(g => g.fullName)) {
      return parsedSegments;
    }
  }

  // Check if each line represents a distinct person (each line has its own name + at least a phone or email)
  if (cleanedLines.length >= 2) {
    const perLine = cleanedLines.map(parseGuardianContactBlock).filter(Boolean);
    const distinctPeople = perLine.filter(g => g.fullName && (g.phone || g.email));
    if (distinctPeople.length >= 2) {
      return distinctPeople;
    }
  }

  // Otherwise combine lines belonging to one second guardian (e.g. Line 1: Name, Line 2: Phone & Email)
  const combined = parseGuardianContactBlock(cleanedLines.join(' '));
  return combined ? [combined] : [];
}

// ─── Complete Written & Questionnaire Response Extraction ─────────────────────

const BEHAVIORAL_ITEMS_EN = [
  'Fidgety, unable to sit still',
  'Acts as if driven by a motor',
  'Daydreams too much',
  'Distracted Easily',
  'Feels sad, unhappy',
  'Feels hopeless',
  'Has trouble concentrating',
  'Fights with others',
  'Is down on him or herself',
  'Worries a lot',
  'Seems to be having less fun',
  'Does not listen to rules',
  "Does not understand other people's feelings",
  'Teases others',
  'Blames others for his or her troubles',
  'Takes things that do not belong to him or her',
  'Refuses to share'
];

const BEHAVIORAL_ITEMS_ES = [
  'Inquieto/a, no puede quedarse quieto/a',
  'Actúa como si tuviera un motor por dentro',
  'Se distrae soñando despierto/a demasiado',
  'Se distrae con facilidad',
  'Se siente triste, infeliz',
  'Se siente desesperanzado/a',
  'Tiene dificultad para concentrarse',
  'Pelea con otros',
  'Se siente mal consigo mismo/a',
  'Se preocupa mucho',
  'Parece divertirse menos',
  'No obedece las reglas',
  'No comprende los sentimientos de otras personas',
  'Se burla de otros',
  'Culpa a otros de sus problemas',
  'Toma cosas que no le pertenecen',
  'Se niega a compartir'
];

export function extractMarkedYesNo(text) {
  const s = foldPaperText(text).replace(/\bsi\b/g, 'yes');
  const mark = '(?:\\[[xX✓✔vV]\\]|\\([xX✓✔vV]\\)|☑|☒|✓|✔|✅|\\b[xX]\\b)';
  const yes = new RegExp(`${mark}\\s*yes\\b|\\byes\\b\\s*${mark}`, 'i').test(s);
  const no = new RegExp(`${mark}\\s*no\\b|\\bno\\b\\s*${mark}`, 'i').test(s);
  if (yes && !no) return 'yes';
  if (no && !yes) return 'no';
  if (yes && no) return 'conflicting';
  return null;
}

export function extractAllPacketWrittenResponses(rawText, pages = [], locale = 'en') {
  const sourcePages = Array.isArray(pages) && pages.length
    ? pages.map((p, idx) => ({ page: Number(p?.page || idx + 1), text: String(p?.text || '') }))
    : [{ page: 1, text: String(rawText || '') }];

  const responses = [];
  const clinicalFlags = {
    historyPhysicalAbuse: null,
    historyNeglect: null,
    historyEmotionalAbuse: null,
    behavioralResponses: [],
    clinicalReviewRequired: false
  };
  const optionalDenials = {
    denySchoolCommunication: false,
    denyTreatmentGoals: false
  };

  const writtenPromptDefs = [
    {
      key: 'historyExplanation',
      label: 'History explanation',
      category: 'clinical',
      clinicalReviewRequired: true,
      start: /^(?:por\s+favor\s+explique|please\s+explain|if\s+yes,\s*please\s+explain)\b/
    },
    {
      key: 'medicalInformation',
      label: 'Medical information and food allergies',
      category: 'clinical',
      clinicalReviewRequired: true,
      start: /^(?:por\s+favor\s+(?:enumere|indique).*informacion\s+medica|please\s+list\s+any\s+necessary\s+medical\s+information|medical\s+information)\b/
    },
    {
      key: 'concernDuration',
      label: 'How long has this been a concern?',
      category: 'clinical',
      clinicalReviewRequired: true,
      start: /^(?:how\s+long\s+has\s+this\s+been\s+a\s+concern|¿?cuanto\s+tiempo\s+lleva\s+siendo\s+esto\s+una\s+preocupacion)\b/
    },
    {
      key: 'counselingGoals',
      label: 'What do you hope to gain from counseling?',
      category: 'clinical',
      clinicalReviewRequired: true,
      start: /^(?:what\s+do\s+you\s+hope\s+to\s+gain\s+from\s+counseling|¿?que\s+espera\s+obtener\s+de\s+la\s+consejeria)\b/
    },
    {
      key: 'helpfulInPast',
      label: 'Has anything been helpful in the past?',
      category: 'clinical',
      clinicalReviewRequired: true,
      start: /^(?:has\s+anything\s+been\s+helpful\s+in\s+the\s+past|¿?algo\s+le\s+ha\s+resultado\s+util\s+en\s+el\s+pasado)\b/
    }
  ];

  const stopRe = /^(?:por\s+favor\s+(?:explique|enumere|indique|seleccione)|please\s+(?:explain|list|select|check\s+all)|how\s+long\s+has\s+this|what\s+do\s+you\s+hope|has\s+anything\s+been\s+helpful|¿?cuanto\s+tiempo|¿?que\s+espera|¿?algo\s+le\s+ha|historial\s+de|history\s+of|autorizacion|consent\s+to\s+release|consentimiento|firme\s+aqui|sign\s+here|reconocimiento|acknowledg|resumen\s+de|page\s+\d|pagina\s+\d|version\s+\d|itsco\b)/;

  const seenKeys = new Set();

  for (const pageObj of sourcePages) {
    const pageNum = pageObj.page;
    const normalizedText = pageObj.text
      .replace(/Por\s+favor\s+enumere\s+cualquier\s+información\s+médica\s+necesaria,\s+incluyendo\s+alergias\s+alimentarias\./giu,
        'Por favor enumere cualquier información médica necesaria, incluyendo alergias alimentarias.');
    const lines = normalizedText.split(/\r?\n/);

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i].trim();
      const folded = foldPaperText(line);
      if (!line) continue;

      // Abuse / neglect history checkboxes (Page 1)
      if (/^(?:history\s+of\s+abuse\/neglect|historial\s+de\s+abuso\/negligencia)\b/.test(folded)) {
        const val = extractMarkedYesNo(line) || (/\byes\b|\bsi\b/i.test(folded) ? 'yes' : /\bno\b/i.test(folded) ? 'no' : null);
        if (val) {
          clinicalFlags.historyPhysicalAbuse = val;
          clinicalFlags.historyNeglect = val;
          if (val === 'yes' || val === 'conflicting') clinicalFlags.clinicalReviewRequired = true;
        }
      } else if (/^(?:history\s+of\s+physical\s+abuse|historial\s+de\s+abuso\s+fisico)\b/.test(folded)) {
        const val = extractMarkedYesNo(line);
        if (val) {
          clinicalFlags.historyPhysicalAbuse = val;
          if (val === 'yes' || val === 'conflicting') clinicalFlags.clinicalReviewRequired = true;
        }
      } else if (/^(?:history\s+of\s+neglect|historial\s+de\s+negligencia)\b/.test(folded)) {
        const val = extractMarkedYesNo(line);
        if (val) {
          clinicalFlags.historyNeglect = val;
          if (val === 'yes' || val === 'conflicting') clinicalFlags.clinicalReviewRequired = true;
        }
      } else if (/^(?:history\s+of\s+emotional\/mental\s+abuse|historial\s+de\s+abuso\s+emocional)/i.test(folded)) {
        const val = extractMarkedYesNo(line);
        if (val) {
          clinicalFlags.historyEmotionalAbuse = val;
          if (val === 'yes' || val === 'conflicting') clinicalFlags.clinicalReviewRequired = true;
        }
      }

      // Optional ROI denials (Page 3)
      if (/(?:deny\s+school\s+communication|denegar\s+comunicacion\s+escolar)/i.test(folded)) {
        if (/[☑☒✔✅]|\[\s*[xX✓]\s*\]|\(\s*[xX✓]\s*\)|\b[xX]\s+(?:deny|denegar)\b/i.test(line)) {
          optionalDenials.denySchoolCommunication = true;
        }
      }
      if (/(?:deny\s+treatment\s+goals|denegar\s+metas\s+y\s+planes)/i.test(folded)) {
        if (/[☑☒✔✅]|\[\s*[xX✓]\s*\]|\(\s*[xX✓]\s*\)|\b[xX]\s+(?:deny|denegar)\b/i.test(line)) {
          optionalDenials.denyTreatmentGoals = true;
        }
      }

      // Explicit staff DENY lines (Page 3)
      const staffDenyMatch = line.match(/^DENY\s*[:\-–—]\s*(.+)$/i);
      if (staffDenyMatch) {
        if (!Array.isArray(optionalDenials.staffDenials)) optionalDenials.staffDenials = [];
        optionalDenials.staffDenials.push(staffDenyMatch[1].trim());
      }

      // Inline checked checklist items like "[x] Anxiety  [x] Trouble sleeping"
      if (/\[\s*[xX✓✔]\s*\]/.test(line)) {
        const parts = line.split(/\[\s*[xX✓✔]\s*\]/).slice(1);
        for (const rawPart of parts) {
          const itemLabel = rawPart.split(/\[\s*\]/)[0].replace(/\s+/g, ' ').trim();
          if (itemLabel) {
            clinicalFlags.behavioralResponses.push({
              itemIndex: clinicalFlags.behavioralResponses.length + 1,
              prompt: itemLabel,
              markedChoice: 'Checked',
              page: pageNum
            });
            clinicalFlags.clinicalReviewRequired = true;
          }
        }
      }

      // Behavioral checklist items (Page 2) — detect marked choice without scoring/diagnosing
      const items = locale === 'es' ? BEHAVIORAL_ITEMS_ES : BEHAVIORAL_ITEMS_EN;
      for (let bIdx = 0; bIdx < items.length; bIdx += 1) {
        const stem = foldPaperText(items[bIdx]).slice(0, 22);
        if (folded.includes(stem)) {
          const marked = line.match(/(?:\[\s*[xX✓✔]\s*\]|\(\s*[xX✓✔]\s*\)|[☑☒✓✔]|\b[xX]\b)\s*(never|sometimes|often|nunca|a\s+veces|frecuentemente)\b/i)
            || line.match(/\b(never|sometimes|often|nunca|a\s+veces|frecuentemente)\s*(?:\[\s*[xX✓✔]\s*\]|\(\s*[xX✓✔]\s*\)|[☑☒✓✔]|\b[xX]\b)/i);
          if (marked) {
            const rawChoice = foldPaperText(marked[1]);
            const choice = rawChoice.startsWith('n') ? 'Never' : (rawChoice.startsWith('s') || rawChoice.startsWith('a')) ? 'Sometimes' : 'Often';
            clinicalFlags.behavioralResponses.push({
              itemIndex: bIdx + 1,
              prompt: items[bIdx],
              markedChoice: choice,
              page: pageNum
            });
            if (choice === 'Often') clinicalFlags.clinicalReviewRequired = true;
          }
          break;
        }
      }

      // Multi-line handwritten open-ended prompts
      const def = writtenPromptDefs.find(d => d.start.test(folded));
      if (!def || seenKeys.has(def.key)) continue;

      const colonIdx = line.indexOf(':');
      const qIdx = line.indexOf('?');
      const splitIdx = colonIdx >= 0 ? colonIdx : qIdx;
      const answers = [];
      if (splitIdx >= 0) {
        const inlineAns = line.slice(splitIdx + 1).trim();
        if (inlineAns) answers.push(inlineAns);
      }
      let j = i + 1;
      while (j < lines.length && !stopRe.test(foldPaperText(lines[j].trim()))) {
        answers.push(lines[j].trim());
        j += 1;
      }
      const sourceText = answers
        .filter(a => a && !/^[_\s.\-–—]+$/.test(a))
        .join('\n')
        .trim()
        .slice(0, 8000);
      if (sourceText) {
        seenKeys.add(def.key);
        responses.push({
          key: def.key,
          label: def.label,
          category: def.category,
          clinicalReviewRequired: def.clinicalReviewRequired,
          page: pageNum,
          sourceText,
          sourceLocale: locale,
          englishText: locale === 'en' ? sourceText : '',
          status: locale === 'en' ? 'original' : 'pending'
        });
        if (def.clinicalReviewRequired) clinicalFlags.clinicalReviewRequired = true;
      }
      i = j - 1;
    }
  }

  return { responses, clinicalFlags, optionalDenials };
}
