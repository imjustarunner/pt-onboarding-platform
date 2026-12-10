/**
 * Read demographic, guardian, custody, insurance, and written questionnaire fields
 * from school paper-packet OCR (both modern table layout and legacy inline-fill layout).
 *
 * Preserves 100% backwards compatibility with flat fields while also emitting:
 *  - structured client name components (firstName, middleName, lastName, suffix, preferredName)
 *  - addressApt separated from addressStreet, plus city/state/ZIP normalization
 *  - structured guardians[] array (primary + distinct additional guardians)
 *  - template identification & pageMap
 *  - fieldMeta[key] = { value, rawText, confidence, status, reason, page, bbox, sourceRegion }
 *  - clinicalFlags, optionalDenials, and all multi-page written responses
 */

import { foldPaperText, paperPacketLocale, englishPaperValue } from './paperPacketLocale.js';
import {
  EXTRACTION_STATUS,
  identifyEnrollmentPacketTemplate,
  parseStructuredPersonName,
  parseFlexibleDate,
  parseAdministrativeSex,
  parseAddressComponents,
  parseAdditionalGuardians,
  extractPhoneToken,
  extractEmailToken,
  extractRelationshipHint,
  extractMarkedYesNo,
  extractAllPacketWrittenResponses
} from './enrollmentPacketTemplates.js';

const SPANISH_PRINTED_LABELS = [
  'Nombre del dependiente',
  'Fecha de nacimiento del dependiente',
  'Edad del dependiente',
  'Sexo del dependiente',
  'Grado del dependiente',
  'Dirección del dependiente',
  'Ciudad del dependiente',
  'Código postal',
  'Su nombre',
  'Su teléfono',
  'Su correo electrónico',
  'Otro padre/tutor — nombre, teléfono y correo',
  'Seguro primario',
  'Seguro secundario',
  'Titular de la póliza',
  'Titular secundario',
  'Número de identificación de miembro',
  'Número de identificación secundario',
  'Número de grupo de la póliza',
  'Número de grupo secundario'
];

const literalPattern = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function joinSpanishLabels(text) {
  let result = String(text || '');
  for (const label of SPANISH_PRINTED_LABELS) {
    result = result.replace(new RegExp(label.split(' ').map(literalPattern).join('\\s+'), 'giu'), label);
  }
  return result;
}

const LABEL_RULES = [
  ['fullName', /^nombre\s+(?:completo\s+)?del\s+(?:dependiente|menor|estudiante|cliente)\b/i],
  ['dateOfBirth', /^fecha\s+de\s+nacimiento(?:\s+del\s+(?:dependiente|menor|estudiante|cliente))?\b/i],
  ['age', /^edad(?:\s+del\s+dependiente)?\b/i],
  ['administrativeSex', /^sexo(?:\s+del\s+dependiente)?\b/i],
  ['grade', /^grado(?:\s+(?:del\s+dependiente|escolar))?\b/i],
  ['addressStreet', /^(?:direccion|domicilio)(?:\s+(?:del\s+dependiente|postal))?\b/i],
  ['addressCity', /^ciudad(?:\s+del\s+dependiente)?\b/i],
  ['addressState', /^estado\b/i],
  ['addressZip', /^codigo\s+postal\b/i],
  ['guardianName', /^(?:su\s+nombre|nombre\s+del\s+padre(?:\/madre)?(?:\s+o\s+tutor)?|nombre\s+del\s+tutor|padre\/tutor)\b/i],
  ['contactPhone', /^(?:su\s+(?:numero\s+de\s+)?telefono|telefono\s+del\s+tutor)\b/i],
  ['email', /^(?:su\s+correo\s+electronico|correo\s+electronico\s+del\s+tutor)\b/i],
  ['otherGuardian', /^otro\s+(?:padre\/tutor|padre|tutor)(?:\s*[—–-]\s*nombre,\s*telefono\s+y\s+correo)?\b/i],
  ['primaryInsurance', /^seguro\s+(?:medico\s+)?primario\b/i],
  ['secondaryInsurance', /^seguro\s+(?:medico\s+)?secundario\b/i],
  ['policyHolder', /^titular\s+(?:de\s+la\s+poliza|del\s+seguro)\b/i],
  ['secondaryHolder', /^titular\s+secundario\b/i],
  ['memberId', /^(?:numero\s+de\s+identificacion\s+de\s+miembro|(?:id|identificacion|numero)\s+(?:de|del)\s+(?:miembro|afiliado))\b/i],
  ['secondaryMemberId', /^numero\s+de\s+identificacion\s+secundario\b/i],
  ['policyGroup', /^numero\s+de\s+grupo\s+de\s+la\s+poliza\b/i],
  ['secondaryGroup', /^numero\s+de\s+grupo\s+secundario\b/i],
  ['preferredLanguage', /^(?:idioma\s+preferido\s+(?:del|para\s+el)\s+dependiente|preferred\s+language\s+for\s+dependent|preferred\s+language|idioma\s+preferido|idioma\s+de\s+preferencia)\b/i],
  ['guardianPreferredLanguage', /^(?:idioma\s+preferido\s+(?:del|para\s+el)\s+(?:padre|tutor)(?:\/tutor)?|preferred\s+language\s+for\s+parent\/guardian)\b/i],
  ['guardianRelationship', /^(?:parentesco(?:\s+con\s+el\s+cliente)?|relacion\s+con\s+el\s+(?:cliente|dependiente)|relationship\s+to\s+(?:client|dependent)(?:\s+and\s+authority\s+to\s+consent(?:\s*\([^)]*\))?)?)\b/i],
  ['printedSignerName', /^(?:your\s+printed\s+name|su\s+nombre\s+en\s+letra\s+de\s+molde)\b/i],

  ['fullName', /^(?:dependent['’‘]?s?|student['’‘]?s?|child['’‘]?s?)\s+name\b/i],
  ['dateOfBirth', /^(?:dependent['’‘]?s?|student['’‘]?s?|child['’‘]?s?)?\s*date\s+of\s+birth\b/i],
  ['age', /^(?:dependent['’‘]?s?|student['’‘]?s?)?\s*age\b/i],
  ['administrativeSex', /^(?:dependent['’‘]?s?|student['’‘]?s?)?\s*sex\b/i],
  ['grade', /^(?:dependent['’‘]?s?|student['’‘]?s?)?\s*grade\b/i],
  ['addressStreet', /^(?:(?:dependent['’‘]?s?|student['’‘]?s?|home|street)\s+)?address\b/i],
  ['addressCity', /^(?:dependent['’‘]?s?|student['’‘]?s?)?\s*city\b/i],
  ['addressState', /^state\b/i],
  ['addressZip', /^zip\s*(?:code)?\b/i],
  ['guardianName', /^(?:your\s+name|parent(?:\/guardian)?(?:\s+name)?)\b/i],
  ['contactPhone', /^(?:your\s+phone(?:\s+number)?|parent\s+phone(?:\s+number)?)\b/i],
  ['email', /^(?:your\s+email(?:\s+address)?|parent\s+email(?:\s+address)?)\b/i],
  ['otherGuardian', /^other\s+parent\/guardian(?:\s+name,\s+phone,\s+and\s+email)?\b/i],
  ['secondaryInsurance', /^secondary\s+insurance\b/i],
  ['primaryInsurance', /^primary\s+insurance\b/i],
  ['secondaryHolder', /^secondary\s+holder\b/i],
  ['policyHolder', /^policy\s+holder\b/i],
  ['secondaryMemberId', /^secondary\s+id(?:\s*#)?\b/i],
  ['memberId', /^member\s+id(?:\s*#)?\b/i],
  ['secondaryGroup', /^secondary\s+group\b/i],
  ['policyGroup', /^policy\s+group\b/i]
];

const YES_NO_RULES = [
  ['legalCustodian', /^[•*\-–—\s]*¿?es\s+usted\s+el\s+padre\/madre\s+legal\s+o\s+custodio\b/i],
  ['legalRightToTreat', /^[•*\-–—\s]*tengo\s+el\s+derecho\s+legal\s+de\s+obtener\s+tratamiento\b/i],
  ['custodyDocumentation', /^[•*\-–—\s]*¿?esta\s+dispuesto\/a\s+a\s+proporcionar\b/i],
  ['legalCustodian', /^[•*\-–—\s]*are\s+you\s+the\s+legal\s+parent\s+or\s+custodian\b/i],
  ['legalRightToTreat', /^[•*\-–—\s]*i\s+have\s+a\s+legal\s+right\s+to\s+obtain\s+treatment\b/i],
  ['custodyDocumentation', /^[•*\-–—\s]*are\s+you\s+willing\s+to\s+provide\s+documentation\b/i]
];

const STOP_LINE = /^(?:por\s+favor\s+(?:explique|enumere|seleccione)|autorizacion|historial\s+de|consentimiento\s+para\s+divulgar|firme\s+aqu[ií]|reconocimiento\s+y\s+consentimiento|history\s+of|please\s+list\s+any\s+necessary|please\s+select|consent\s+to\s+release|sign\s+here|authorized\s+school|acknowledg(?:e)?ment|how\s+long\s+has\s+this)/i;

function emptyParsed() {
  return {
    fullName: null,
    firstName: null,
    middleName: null,
    lastName: null,
    suffix: null,
    preferredName: null,
    dateOfBirth: null,
    age: null,
    addressStreet: null,
    addressApt: null,
    addressCity: null,
    addressState: null,
    addressZip: null,
    contactPhone: null,
    email: null,
    administrativeSex: null,
    preferredLanguage: null,
    guardianPreferredLanguage: null,
    guardianRelationship: null,
    grade: null,
    guardianName: null,
    legalCustodian: null,
    legalRightToTreat: null,
    custodyDocumentation: null,
    otherGuardianName: null,
    otherGuardianPhone: null,
    otherGuardianEmail: null,
    guardians: [],
    primaryInsurance: null,
    secondaryInsurance: null,
    policyHolder: null,
    secondaryHolder: null,
    memberId: null,
    secondaryMemberId: null,
    policyGroup: null,
    secondaryGroup: null,
    template: null,
    fieldMeta: {},
    clinicalFlags: null,
    optionalDenials: null
  };
}

function matchLabel(line) {
  const s = String(line || '').normalize('NFC').trim();
  if (!s) return null;
  for (const [key, re] of LABEL_RULES) {
    const m = foldPaperText(s).match(re);
    if (!m || m.index !== 0) continue;
    const rest = s.slice(m[0].length).replace(/^[\s:#_\-–—]+/, '').trim();
    return { key, rest };
  }
  return null;
}

function takeValue(lines, index, rest, { multiLine = false } = {}) {
  const cleaned = String(rest || '').replace(/^[#:_\-–—\s]+/, '').replace(/[_\s]+$/, '').trim();
  if (!multiLine) {
    if (cleaned) return { value: cleaned, next: index + 1 };
    let j = index + 1;
    while (j < lines.length && (!String(lines[j] || '').trim() || /^[_=\-–—.\s]+$/.test(String(lines[j] || '').trim()))) j += 1;
    if (j >= lines.length) return { value: '', next: j };
    const candidate = String(lines[j] || '').trim();
    if (matchLabel(candidate) || STOP_LINE.test(foldPaperText(candidate)) || YES_NO_RULES.some(([, re]) => re.test(foldPaperText(candidate)))) {
      return { value: '', next: j };
    }
    return { value: candidate.replace(/^[_\s]+|[_\s]+$/g, '').trim(), next: j + 1 };
  }

  // Multi-line capture (for "Other parent/guardian name, phone, and email" which has 2 printed fill lines)
  const collected = [];
  if (cleaned) collected.push(cleaned);
  let j = index + 1;
  while (j < lines.length && collected.length < 3) {
    const rawLine = String(lines[j] || '').trim();
    if (!rawLine || /^[_\-–—.\s]+$/.test(rawLine)) {
      j += 1;
      continue;
    }
    if (matchLabel(rawLine) || STOP_LINE.test(foldPaperText(rawLine)) || YES_NO_RULES.some(([, re]) => re.test(foldPaperText(rawLine)))) {
      break;
    }
    collected.push(rawLine.replace(/^[_\s]+|[_\s]+$/g, '').trim());
    j += 1;
  }
  return { value: collected.join('\n'), lines: collected, next: j };
}

function cleanGrade(value) {
  const s = String(value || '')
    .split(/\b(?:dependent['’‘]?s?\s*(?:address|city|sex|age)|direccion|ciudad)\b/i)[0]
    .replace(/^[_\s:.\-–—]+|[_\s:.\-–—]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s || s.length > 32) return null;
  if (s.split(' ').length > 4) return null;
  if (/^(yes|no|dependent'?s?)$/i.test(s)) return null;
  return s;
}

function cleanShortText(value, max = 255) {
  const s = String(value || '')
    .replace(/\s+/g, ' ')
    .replace(/^[#:_.\-–—\s]+|[_\s]+$/g, '')
    .trim();
  if (!s || s.length > max) return null;
  if (/^(yes|no|n\/a|none|primary insurance|secondary insurance)$/i.test(s)) return null;
  return s;
}

function preprocessInlineLabels(text) {
  return joinSpanishLabels(text)
    .replace(/\r\n/g, '\n')
    // Rejoin labels that Vision wrapped across lines
    .replace(/dependent['’‘]?s?\s*\n\s*(date\s+of\s+birth|age|sex|grade|name|address|city)/gi, "Dependent's $1")
    .replace(/(dependent['’‘]?s?\s+date\s+of)\s*\n\s*birth/gi, '$1 Birth')
    .replace(/(dependent['’‘]?s?\s+date)\s*\n\s*(of\s+birth)/gi, '$1 $2')
    // Split inline multi-label rows cleanly (covers BOTH legacy inline-fill layout and modern table layout!)
    .replace(/([^\n])\s+(?=(?:dependent['’‘]?s?\s+(?:sex|age|grade|date\s+of\s+birth|address|city)|sexo\s+del\s+dependiente|edad\s+del\s+dependiente|grado\s+del\s+dependiente)\b)/gi, '$1\n')
    .replace(/([^\n])\s{2,}(?=(?:grade|grado|age|edad|zip(?:\s*code)?|relationship\s+to\s+(?:client|dependent)|date)(?:\s*[:_]|\s+\d))/gi, '$1\n')
    .replace(/([^\n])\s+(?=(?:state|estado)\s*(?:[:_]|$|\s+[A-Za-z]{2}\b))/gi, '$1\n')
    .replace(/([^\n])\s+(?=(?:zip\s*code|c[oó]digo\s+postal)\b)/giu, '$1\n')
    .replace(/([^\n])\s{2,}(?=(?:your\s+phone(?:\s+number)?|your\s+email(?:\s+address)?|other\s+parent\/guardian|su\s+tel[eé]fono|su\s+correo\s+electr[oó]nico)\b)/giu, '$1\n')
    .replace(/\s+(?=(?:primary\s+insurance|secondary\s+insurance|policy\s+holder|secondary\s+holder|member\s+id|secondary\s+id|policy\s+group|secondary\s+group)\b)/gi, '\n')
    .replace(/\s+(?=(?:seguro\s+primario|seguro\s+secundario|titular\s+de\s+la\s+p[oó]liza|titular\s+secundario|n[uú]mero\s+de\s+identificaci[oó]n\s+de\s+miembro|n[uú]mero\s+de\s+identificaci[oó]n\s+secundario|n[uú]mero\s+de\s+grupo\s+de\s+la\s+p[oó]liza|n[uú]mero\s+de\s+grupo\s+secundario)\b)/giu, '\n');
}

function extractConsentPageSigner(rawText) {
  const lines = preprocessInlineLabels(rawText).split('\n');
  let printedName = null;
  let relationship = null;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    const folded = foldPaperText(line);
    if (!printedName && /^(?:your\s+printed\s+name|su\s+nombre\s+en\s+letra\s+de\s+molde)\b/.test(folded)) {
      const m = matchLabel(line);
      const taken = takeValue(lines, i, m?.rest || '');
      if (taken.value) printedName = taken.value.split(/\s{2,}(?:relationship|date)/i)[0].trim();
    } else if (!relationship && /^(?:relationship\s+to\s+(?:client|dependent)|relacion\s+con\s+el\s+(?:cliente|dependiente))\b/.test(folded)) {
      const m = matchLabel(line);
      const taken = takeValue(lines, i, m?.rest || '');
      if (taken.value) relationship = taken.value.split(/\s{2,}date/i)[0].trim();
    }
  }
  return { printedName, relationship };
}

function recordMeta(fieldMeta, key, { value, rawText = null, confidence = 0.9, status = EXTRACTION_STATUS.RELIABLE, reason = null, spatialField = null, defaultPage = 1, sourceRegion = 'text_ocr' } = {}) {
  fieldMeta[key] = {
    value: value ?? null,
    rawText: rawText ?? (value != null ? String(value) : null),
    confidence: spatialField?.ocrConfidence != null ? Number(Math.min(confidence, spatialField.ocrConfidence).toFixed(3)) : confidence,
    status: value == null || value === '' ? (status === EXTRACTION_STATUS.AMBIGUOUS ? EXTRACTION_STATUS.AMBIGUOUS : EXTRACTION_STATUS.NOT_FOUND) : status,
    reason: reason || null,
    page: spatialField?.page || defaultPage || 1,
    bbox: spatialField?.bbox || null,
    sourceRegion: spatialField?.sourceRegion || sourceRegion
  };
}

export function extractPaperPacketDemographics(
  rawText,
  { insuranceText, demographicsText, guardianText, spatial = null, pages = null, locale = 'auto' } = {}
) {
  const result = emptyParsed();
  const template = identifyEnrollmentPacketTemplate(rawText, pages || []);
  result.template = template;
  result.sourceLocale = locale === 'auto' ? paperPacketLocale(rawText, 'auto') : locale;
  result.sourceValues = {};

  // Extract ALL written & clinical responses across all pages (Pages 1-3)
  const written = extractAllPacketWrittenResponses(rawText, pages || [], result.sourceLocale);
  result.responses = written.responses;
  result.clinicalFlags = written.clinicalFlags;
  result.optionalDenials = written.optionalDenials;

  const spatialFields = spatial?.fields || {};
  const intakePage = template.pageMap?.intake || 1;
  const consentPage = template.pageMap?.consentSummary || 5;

  // Raw values collected before holistic normalization (address splitting, guardian reconciliation, etc.)
  const rawCollected = {
    fullName: '',
    dateOfBirth: '',
    dateOfBirthLocale: result.sourceLocale,
    age: '',
    administrativeSex: '',
    grade: '',
    preferredLanguage: '',
    guardianPreferredLanguage: '',
    guardianRelationship: '',
    addressStreet: '',
    addressCity: '',
    addressState: '',
    addressZip: '',
    guardianName: '',
    contactPhone: '',
    email: '',
    otherGuardianLines: [],
    primaryInsurance: '',
    secondaryInsurance: '',
    policyHolder: '',
    secondaryHolder: '',
    memberId: '',
    secondaryMemberId: '',
    policyGroup: '',
    secondaryGroup: ''
  };

  // Helper to scan a text block into rawCollected (fills empty slots unless overwrite=true)
  const scanBlock = (textBlock, { overwrite = false, allowedKeys = null } = {}) => {
    const lines = preprocessInlineLabels(textBlock).split('\n');
    let i = 0;
    let intakeStarted = false;
    while (i < lines.length) {
      const line = String(lines[i] || '').trim();
      if (!line) {
        i += 1;
        continue;
      }
      if (STOP_LINE.test(foldPaperText(line))) {
        if (intakeStarted) break;
        i += 1;
        continue;
      }
      const yesNo = YES_NO_RULES.find(([, re]) => re.test(foldPaperText(line)));
      if (yesNo) {
        let answer = extractMarkedYesNo(line);
        if (!answer) {
          const next = String(lines[i + 1] || '').trim();
          if (/^(yes|no|si)$/i.test(foldPaperText(next))) {
            answer = foldPaperText(next) === 'si' ? 'yes' : next.toLowerCase();
          }
        }
        if (answer && (overwrite || !result[yesNo[0]])) {
          result[yesNo[0]] = answer === 'conflicting' ? null : answer;
          recordMeta(result.fieldMeta, yesNo[0], {
            value: answer === 'conflicting' ? null : answer,
            rawText: line,
            confidence: answer === 'conflicting' ? 0.3 : 0.88,
            status: answer === 'conflicting' ? EXTRACTION_STATUS.CONFLICTING : EXTRACTION_STATUS.RELIABLE,
            defaultPage: intakePage,
            sourceRegion: 'custody_block'
          });
        }
        i += 1;
        continue;
      }

      const label = matchLabel(line);
      if (!label) {
        i += 1;
        continue;
      }
      if (allowedKeys && !allowedKeys.has(label.key)) {
        i += 1;
        continue;
      }
      if (['fullName', 'dateOfBirth', 'administrativeSex', 'addressStreet'].includes(label.key)) {
        intakeStarted = true;
      }

      if (label.key === 'otherGuardian') {
        const taken = takeValue(lines, i, label.rest, { multiLine: true });
        i = taken.next;
        if (taken.lines?.length && (overwrite || !rawCollected.otherGuardianLines.length)) {
          rawCollected.otherGuardianLines = taken.lines;
        }
        continue;
      }

      const taken = takeValue(lines, i, label.rest);
      i = taken.next;
      const val = taken.value;
      if (!val) continue;

      if (label.key === 'dateOfBirth') {
        if (overwrite || !rawCollected.dateOfBirth) {
          rawCollected.dateOfBirth = val;
          rawCollected.dateOfBirthLocale = /^fecha\b/.test(foldPaperText(line))
          ? 'es'
          : (/\bdate\s+of\s+birth\b/.test(foldPaperText(line)) ? 'en' : result.sourceLocale);
        }
      } else if (Object.hasOwn(rawCollected, label.key)) {
        if (overwrite || !rawCollected[label.key]) {
          rawCollected[label.key] = val;
        }
      }
    }
  };

  // Pass 1: Full OCR text
  scanBlock(rawText);

  // Pass 2: High-precision coordinate-bounded demographics table/inline text overrides flattened OCR
  const demoText = demographicsText || spatial?.demographicsText || '';
  if (demoText) {
    const demoKeys = new Set(['fullName', 'dateOfBirth', 'age', 'administrativeSex', 'grade', 'addressStreet', 'addressCity', 'addressState', 'addressZip']);
    // Clear keys that are present in demoText so coordinate-bounded extraction cleanly replaces noisy flattened lines
    const locatedDemoKeys = new Set(demoText.split('\n').map((l) => matchLabel(l)?.key).filter(Boolean));
    for (const k of locatedDemoKeys) {
      if (demoKeys.has(k)) rawCollected[k] = '';
    }
    scanBlock(demoText, { overwrite: true, allowedKeys: demoKeys });
  }

  // Pass 3: Coordinate-bounded guardian text overrides flattened OCR for guardian fields
  const gText = guardianText || spatial?.guardianText || '';
  if (gText) {
    const gKeys = new Set(['guardianName', 'contactPhone', 'email', 'otherGuardian']);
    scanBlock(gText, { overwrite: true, allowedKeys: gKeys });
  }

  // Pass 4: Coordinate-bounded insurance table overrides flattened OCR for insurance fields
  const insText = insuranceText || spatial?.insuranceText || '';
  if (insText) {
    const insKeys = new Set(['primaryInsurance', 'secondaryInsurance', 'policyHolder', 'secondaryHolder', 'memberId', 'secondaryMemberId', 'policyGroup', 'secondaryGroup']);
    for (const k of insKeys) rawCollected[k] = '';
    scanBlock(insText, { overwrite: true, allowedKeys: insKeys });
  }

  // ── Normalize & populate Client Name (NO stuffing middle name into last name!) ──
  const parsedName = parseStructuredPersonName(rawCollected.fullName);
  if (parsedName.fullName) {
    result.fullName = parsedName.fullName;
    result.firstName = parsedName.firstName || null;
    result.middleName = parsedName.middleName || null;
    result.lastName = parsedName.lastName || null;
    result.suffix = parsedName.suffix || null;
    result.preferredName = parsedName.preferredName || null;
  }
  recordMeta(result.fieldMeta, 'fullName', {
    value: result.fullName,
    rawText: rawCollected.fullName || null,
    confidence: parsedName.confidence,
    status: parsedName.status,
    reason: parsedName.reason,
    spatialField: spatialFields.fullName,
    defaultPage: intakePage,
    sourceRegion: 'intake_demographics'
  });
  for (const part of ['firstName', 'middleName', 'lastName', 'suffix', 'preferredName']) {
    recordMeta(result.fieldMeta, part, {
      value: result[part],
      rawText: result[part],
      confidence: parsedName.confidence,
      status: result[part] ? parsedName.status : EXTRACTION_STATUS.NOT_FOUND,
      reason: parsedName.reason,
      spatialField: spatialFields.fullName,
      defaultPage: intakePage,
      sourceRegion: 'intake_demographics'
    });
  }

  // ── Normalize Date of Birth (supports 2-digit years, month names, OCR repairs, Spanish ambiguity) ──
  if (rawCollected.dateOfBirth) {
    result.sourceValues.dateOfBirth = rawCollected.dateOfBirth;
    const dob = parseFlexibleDate(rawCollected.dateOfBirth, {
      locale: rawCollected.dateOfBirthLocale,
      kind: 'dob'
    });
    result.dateOfBirth = dob.value;
    if (!dob.value && rawCollected.dateOfBirth) {
      result.dateOfBirthNeedsReview = true;
    }
    recordMeta(result.fieldMeta, 'dateOfBirth', {
      value: dob.value,
      rawText: rawCollected.dateOfBirth,
      confidence: dob.confidence,
      status: dob.status,
      reason: dob.reason,
      spatialField: spatialFields.dateOfBirth,
      defaultPage: intakePage,
      sourceRegion: 'intake_demographics'
    });
  } else {
    recordMeta(result.fieldMeta, 'dateOfBirth', {
      value: null,
      status: EXTRACTION_STATUS.NOT_FOUND,
      spatialField: spatialFields.dateOfBirth,
      defaultPage: intakePage,
      sourceRegion: 'intake_demographics'
    });
  }

  // Age (kept for DOB consistency check only)
  const ageNum = String(rawCollected.age || '').match(/\b(\d{1,2})\b/);
  result.age = ageNum ? Number(ageNum[1]) : null;

  // ── Normalize Sex (supports M, F, Male, Female, Boy, Girl, Masculino, Femenino, etc.) ──
  const sex = parseAdministrativeSex(rawCollected.administrativeSex);
  result.administrativeSex = sex.value;
  if (sex.value && rawCollected.administrativeSex && rawCollected.administrativeSex !== sex.value) {
    result.sourceValues.administrativeSex = rawCollected.administrativeSex;
  }
  recordMeta(result.fieldMeta, 'administrativeSex', {
    value: sex.value,
    rawText: rawCollected.administrativeSex || null,
    confidence: sex.confidence,
    status: sex.status,
    spatialField: spatialFields.administrativeSex,
    defaultPage: intakePage,
    sourceRegion: 'intake_demographics'
  });

  // ── Normalize Grade & Languages ──
  const rawGrade = cleanGrade(rawCollected.grade);
  if (rawGrade) {
    const engGrade = englishPaperValue('grade', rawGrade);
    result.grade = engGrade;
    if (engGrade !== rawGrade) result.sourceValues.grade = rawGrade;
  }
  recordMeta(result.fieldMeta, 'grade', {
    value: result.grade,
    rawText: rawCollected.grade || null,
    confidence: result.grade ? 0.92 : 0,
    status: result.grade ? EXTRACTION_STATUS.RELIABLE : EXTRACTION_STATUS.NOT_FOUND,
    spatialField: spatialFields.grade,
    defaultPage: intakePage,
    sourceRegion: 'intake_demographics'
  });

  for (const langKey of ['preferredLanguage', 'guardianPreferredLanguage']) {
    const cleaned = cleanShortText(rawCollected[langKey], 100);
    if (cleaned) {
      const eng = englishPaperValue(langKey, cleaned);
      result[langKey] = eng;
      if (eng !== cleaned) result.sourceValues[langKey] = cleaned;
    }
    recordMeta(result.fieldMeta, langKey, {
      value: result[langKey],
      rawText: rawCollected[langKey] || null,
      confidence: result[langKey] ? 0.9 : 0,
      status: result[langKey] ? EXTRACTION_STATUS.RELIABLE : EXTRACTION_STATUS.NOT_FOUND,
      defaultPage: intakePage,
      sourceRegion: 'intake_demographics'
    });
  }

  // ── Normalize Address (strips leaked dates/names, separates Apt, splits City/State/ZIP, expands Colo Spgs) ──
  const addr = parseAddressComponents({
    street: rawCollected.addressStreet,
    city: rawCollected.addressCity,
    state: rawCollected.addressState,
    zip: rawCollected.addressZip
  });
  result.addressStreet = addr.addressStreet;
  result.addressApt = addr.addressApt;
  result.addressCity = addr.addressCity;
  result.addressState = addr.addressState;
  result.addressZip = addr.addressZip;

  recordMeta(result.fieldMeta, 'addressStreet', {
    value: result.addressStreet,
    rawText: rawCollected.addressStreet || null,
    confidence: result.addressStreet ? 0.9 : 0,
    status: result.addressStreet ? EXTRACTION_STATUS.RELIABLE : EXTRACTION_STATUS.NOT_FOUND,
    spatialField: spatialFields.addressStreet,
    defaultPage: intakePage,
    sourceRegion: 'intake_demographics'
  });
  recordMeta(result.fieldMeta, 'addressApt', {
    value: result.addressApt,
    rawText: result.addressApt,
    confidence: result.addressApt ? 0.9 : 0,
    status: result.addressApt ? EXTRACTION_STATUS.RELIABLE : EXTRACTION_STATUS.NOT_APPLICABLE,
    spatialField: spatialFields.addressStreet,
    defaultPage: intakePage,
    sourceRegion: 'intake_demographics'
  });
  recordMeta(result.fieldMeta, 'addressCity', {
    value: result.addressCity,
    rawText: addr.meta.cityOriginal || rawCollected.addressCity || null,
    confidence: addr.meta.cityExpandedFromAbbrev ? 0.82 : result.addressCity ? 0.92 : 0,
    status: addr.meta.cityExpandedFromAbbrev
      ? EXTRACTION_STATUS.NEEDS_CONFIRMATION
      : result.addressCity
        ? EXTRACTION_STATUS.RELIABLE
        : EXTRACTION_STATUS.NOT_FOUND,
    reason: addr.meta.cityExpandedFromAbbrev ? 'abbreviation_expanded' : null,
    spatialField: spatialFields.addressCity,
    defaultPage: intakePage,
    sourceRegion: 'intake_demographics'
  });
  recordMeta(result.fieldMeta, 'addressState', {
    value: result.addressState,
    rawText: rawCollected.addressState || null,
    confidence: result.addressState ? 0.95 : 0,
    status: result.addressState ? EXTRACTION_STATUS.RELIABLE : EXTRACTION_STATUS.NOT_FOUND,
    spatialField: spatialFields.addressState || spatialFields.addressCity,
    defaultPage: intakePage,
    sourceRegion: 'intake_demographics'
  });
  recordMeta(result.fieldMeta, 'addressZip', {
    value: result.addressZip,
    rawText: rawCollected.addressZip || null,
    confidence: addr.meta.zipRepaired ? 0.72 : result.addressZip ? 0.95 : 0,
    status: addr.meta.zipRepaired
      ? EXTRACTION_STATUS.NEEDS_CONFIRMATION
      : result.addressZip
        ? EXTRACTION_STATUS.RELIABLE
        : EXTRACTION_STATUS.NOT_FOUND,
    reason: addr.meta.zipRepaired ? 'ocr_digit_repaired' : null,
    spatialField: spatialFields.addressZip || spatialFields.addressState,
    defaultPage: intakePage,
    sourceRegion: 'intake_demographics'
  });

  // ── Normalize Guardians (Primary + Additional Guardians + Page 5 Cross-Check) ──
  const consentSigner = extractConsentPageSigner(rawText);
  const consentPrintedName = spatialFields.printedSignerName?.value || consentSigner.printedName || null;
  const consentRelationshipRaw = spatialFields.signerRelationship?.value || consentSigner.relationship || rawCollected.guardianRelationship || null;

  // Strip inline phone/email out of combined "Parent/Guardian: Name Phone Email" lines
  const rawGuardianLine = String(rawCollected.guardianName || '').trim();
  const inlineGuardianEmail = extractEmailToken(rawGuardianLine);
  const inlineGuardianPhone = extractPhoneToken(rawGuardianLine);
  const cleanedPrimaryGuardianName = rawGuardianLine
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, ' ')
    .replace(/(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const primaryNameParsed = parseStructuredPersonName(cleanedPrimaryGuardianName || consentPrintedName || '');
  const consentNameParsed = consentPrintedName ? parseStructuredPersonName(consentPrintedName) : null;
  const primaryGuardianConflict =
    !!(cleanedPrimaryGuardianName && consentNameParsed?.fullName && primaryNameParsed.fullName &&
      foldPaperText(primaryNameParsed.fullName) !== foldPaperText(consentNameParsed.fullName));

  const primaryPhone = extractPhoneToken(rawCollected.contactPhone) || inlineGuardianPhone;
  const fallbackGuardianEmail = (() => {
    const scopeText = `${guardianText || ''}\n${spatial?.guardianText || ''}\n${rawText || ''}`;
    const repaired = scopeText
      .replace(/\s*@\s*/g, '@')
      .replace(/@([A-Za-z0-9-]+)\s*\.\s*([A-Za-z]{2,})/g, '@$1.$2');
    const matches = repaired.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) || [];
    for (const candidate of matches) {
      const lower = candidate.toLowerCase();
      if (/@(?:itsco\.health|auricwell\.com|plottwisthq\.com|nextlevelup\.)/i.test(lower)) continue;
      if (/^(?:privacy|support|info|admin|noreply)@/i.test(lower)) continue;
      return lower;
    }
    return null;
  })();
  const primaryEmail = extractEmailToken(rawCollected.email) || inlineGuardianEmail || fallbackGuardianEmail;
  const rawRel = cleanShortText(consentRelationshipRaw, 100);
  const normalizedRel = rawRel ? (extractRelationshipHint(rawRel) || englishPaperValue('guardianRelationship', rawRel)) : null;

  result.guardianName = primaryNameParsed.fullName;
  result.contactPhone = primaryPhone;
  result.email = primaryEmail;
  result.guardianRelationship = normalizedRel;
  if (rawRel && normalizedRel && rawRel !== normalizedRel) {
    result.sourceValues.guardianRelationship = rawRel;
  }

  recordMeta(result.fieldMeta, 'guardianName', {
    value: result.guardianName,
    rawText: rawCollected.guardianName || consentPrintedName || null,
    confidence: primaryGuardianConflict ? 0.5 : primaryNameParsed.confidence,
    status: primaryGuardianConflict ? EXTRACTION_STATUS.CONFLICTING : primaryNameParsed.status,
    reason: primaryGuardianConflict ? `conflicts_with_consent_page_name:${consentNameParsed.fullName}` : primaryNameParsed.reason,
    spatialField: spatialFields.guardianName || spatialFields.printedSignerName,
    defaultPage: rawCollected.guardianName ? intakePage : consentPage,
    sourceRegion: 'guardian_block'
  });
  recordMeta(result.fieldMeta, 'contactPhone', {
    value: primaryPhone,
    rawText: rawCollected.contactPhone || null,
    confidence: primaryPhone ? 0.94 : 0,
    status: primaryPhone ? EXTRACTION_STATUS.RELIABLE : EXTRACTION_STATUS.NOT_FOUND,
    spatialField: spatialFields.contactPhone,
    defaultPage: intakePage,
    sourceRegion: 'guardian_block'
  });
  recordMeta(result.fieldMeta, 'email', {
    value: primaryEmail,
    rawText: rawCollected.email || null,
    confidence: primaryEmail ? 0.94 : 0,
    status: primaryEmail ? EXTRACTION_STATUS.RELIABLE : EXTRACTION_STATUS.NOT_FOUND,
    spatialField: spatialFields.email,
    defaultPage: intakePage,
    sourceRegion: 'guardian_block'
  });

  if (result.guardianName || primaryPhone || primaryEmail) {
    result.guardians.push({
      slot: 'primary',
      fullName: result.guardianName,
      firstName: primaryNameParsed.firstName || '',
      middleName: primaryNameParsed.middleName || '',
      lastName: primaryNameParsed.lastName || '',
      suffix: primaryNameParsed.suffix || '',
      phone: primaryPhone,
      email: primaryEmail,
      relationship: normalizedRel || null,
      preferredLanguage: result.guardianPreferredLanguage || null,
      conflictWithConsentPage: primaryGuardianConflict ? consentNameParsed?.fullName : null,
      status: primaryGuardianConflict ? EXTRACTION_STATUS.CONFLICTING : primaryNameParsed.status
    });
  }

  // Additional guardian(s) across multi-line blocks
  const additionalGuardians = parseAdditionalGuardians(rawCollected.otherGuardianLines);
  if (additionalGuardians.length) {
    const g2 = additionalGuardians[0];
    result.otherGuardianName = g2.fullName;
    result.otherGuardianPhone = g2.phone;
    result.otherGuardianEmail = g2.email;
    for (let idx = 0; idx < additionalGuardians.length; idx += 1) {
      const g = additionalGuardians[idx];
      result.guardians.push({
        slot: idx === 0 ? 'secondary' : `additional_${idx + 1}`,
        fullName: g.fullName,
        firstName: g.firstName || '',
        middleName: g.middleName || '',
        lastName: g.lastName || '',
        suffix: g.suffix || '',
        phone: g.phone,
        email: g.email,
        relationship: g.relationship || null,
        preferredLanguage: null,
        status: g.nameStatus || EXTRACTION_STATUS.NEEDS_CONFIRMATION
      });
    }
  }
  recordMeta(result.fieldMeta, 'otherGuardianName', {
    value: result.otherGuardianName,
    rawText: rawCollected.otherGuardianLines.join(' / ') || null,
    confidence: result.otherGuardianName ? 0.85 : 0,
    status: result.otherGuardianName ? EXTRACTION_STATUS.NEEDS_CONFIRMATION : EXTRACTION_STATUS.NOT_FOUND,
    spatialField: spatialFields.otherGuardian,
    defaultPage: intakePage,
    sourceRegion: 'guardian_block'
  });
  recordMeta(result.fieldMeta, 'otherGuardianPhone', {
    value: result.otherGuardianPhone,
    rawText: result.otherGuardianPhone,
    confidence: result.otherGuardianPhone ? 0.92 : 0,
    status: result.otherGuardianPhone ? EXTRACTION_STATUS.RELIABLE : EXTRACTION_STATUS.NOT_FOUND,
    spatialField: spatialFields.otherGuardian,
    defaultPage: intakePage,
    sourceRegion: 'guardian_block'
  });
  recordMeta(result.fieldMeta, 'otherGuardianEmail', {
    value: result.otherGuardianEmail,
    rawText: result.otherGuardianEmail,
    confidence: result.otherGuardianEmail ? 0.92 : 0,
    status: result.otherGuardianEmail ? EXTRACTION_STATUS.RELIABLE : EXTRACTION_STATUS.NOT_FOUND,
    spatialField: spatialFields.otherGuardian,
    defaultPage: intakePage,
    sourceRegion: 'guardian_block'
  });

  // ── Normalize Insurance fields ──
  const insNorm = [
    ['primaryInsurance', 255, false],
    ['secondaryInsurance', 255, false],
    ['policyHolder', 100, true],
    ['secondaryHolder', 100, true],
    ['memberId', 80, false],
    ['secondaryMemberId', 80, false],
    ['policyGroup', 80, false],
    ['secondaryGroup', 80, false]
  ];
  for (const [key, maxLen, isName] of insNorm) {
    const rawVal = rawCollected[key];
    const normalized = isName
      ? parseStructuredPersonName(rawVal).fullName
      : cleanShortText(rawVal, maxLen);
    result[key] = normalized;
    recordMeta(result.fieldMeta, key, {
      value: normalized,
      rawText: rawVal || null,
      confidence: normalized ? 0.88 : 0,
      status: normalized ? EXTRACTION_STATUS.RELIABLE : EXTRACTION_STATUS.NOT_FOUND,
      spatialField: spatialFields[key],
      defaultPage: intakePage,
      sourceRegion: 'insurance_table'
    });
  }

  return result;
}

export function paperPacketDemographicsHaveContent(parsed) {
  const p = parsed || {};
  return !!(
    p.fullName ||
    p.firstName ||
    p.responses?.length ||
    p.dateOfBirthNeedsReview ||
    p.dateOfBirth ||
    p.contactPhone ||
    p.email ||
    p.addressStreet ||
    p.addressCity ||
    p.addressZip ||
    p.administrativeSex ||
    p.grade ||
    p.guardianName ||
    p.guardians?.length ||
    p.primaryInsurance ||
    p.memberId ||
    p.otherGuardianName ||
    p.otherGuardianPhone ||
    p.otherGuardianEmail
  );
}

function blank(value) {
  if (value == null) return true;
  const s = String(value).trim();
  if (!s || s.startsWith('0000-00-00')) return true;
  return false;
}

/** Operational client columns that are still empty and can take the packet read. */
export function paperPacketDemographicFill(client, parsed) {
  const p = parsed || {};
  const patch = {};
  if (blank(client?.full_name) && p.fullName) patch.full_name = p.fullName;
  if (blank(client?.date_of_birth) && p.dateOfBirth) patch.date_of_birth = p.dateOfBirth;
  if (blank(client?.address_street) && p.addressStreet) patch.address_street = p.addressStreet;
  if (blank(client?.address_apt) && p.addressApt) patch.address_apt = p.addressApt;
  if (blank(client?.address_city) && p.addressCity) patch.address_city = p.addressCity;
  if (blank(client?.address_state) && p.addressState) patch.address_state = p.addressState;
  if (blank(client?.address_zip) && p.addressZip) patch.address_zip = p.addressZip;
  // 'Your phone/email' belongs to the parent filling the packet, not the child.
  if (blank(client?.preferred_language) && p.preferredLanguage) patch.preferred_language = p.preferredLanguage;
  if (blank(client?.primary_parent_language) && p.guardianPreferredLanguage) {
    patch.primary_parent_language = p.guardianPreferredLanguage;
  }
  if (blank(client?.gender) && p.administrativeSex) patch.gender = p.administrativeSex;
  if (blank(client?.grade) && p.grade) patch.grade = p.grade;
  return patch;
}
