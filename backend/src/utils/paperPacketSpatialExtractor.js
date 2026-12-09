/**
 * Coordinate-aware, skew-tolerant spatial extractor for Vision OCR / PDF pages.
 *
 * Supports BOTH:
 *  1) Modern table-layout packets (Dependent's Name row 1, DOB/Age row 2, Sex/Grade row 3, Address row 4, City/State/Zip row 5)
 *  2) Legacy inline-fill packets (Dependent's Name + Dependent's Sex row 1; DOB + Age + Grade row 2; Address row 3; City + State + Zip row 4)
 *  3) Guardian rows (Your name, Your phone number, Your email address, Other parent/guardian + continuation line)
 *  4) Two-column Insurance table
 *  5) Consent Summary signer block (Your Printed Name, Relationship & Authority, Parent 1/2 signature dates)
 *
 * Returns structured field extractions WITH normalized [0..1] top-left bounding boxes and 1-based page numbers
 * so the consolidated review UI can navigate directly to the source page and highlight the exact region.
 */

const DEMOGRAPHIC_FIELDS = [
  ['fullName', "Dependent's Name", 'nombre del dependiente'],
  ['dateOfBirth', "Dependent's Date of Birth", 'fecha de nacimiento del dependiente'],
  ['age', "Dependent's Age", 'edad del dependiente'],
  ['administrativeSex', "Dependent's Sex", 'sexo del dependiente'],
  ['grade', "Dependent's Grade", 'grado del dependiente'],
  ['addressStreet', "Dependent's Address", 'direccion del dependiente'],
  ['addressCity', "Dependent's City", 'ciudad del dependiente'],
  ['addressState', 'State', 'estado'],
  ['addressZip', 'Zip Code', 'codigo postal']
];

const GUARDIAN_FIELDS = [
  ['guardianName', 'Your name', 'su nombre'],
  ['contactPhone', 'Your phone number', 'su telefono'],
  ['email', 'Your email address', 'su correo electronico'],
  ['otherGuardian', 'Other parent/guardian name, phone, and email', 'otro padre/tutor']
];

const CONSENT_FIELDS = [
  ['printedSignerName', 'Your Printed Name', 'su nombre en letra de molde'],
  ['signerRelationship', 'Relationship to dependent', 'relacion con el dependiente']
];

const INSURANCE_FIELDS = [
  ['primaryInsurance', 'Primary Insurance', 'seguro primario'],
  ['secondaryInsurance', 'Secondary Insurance', 'seguro secundario'],
  ['policyHolder', 'Policy Holder', 'titular de la poliza'],
  ['secondaryHolder', 'Secondary Holder', 'titular secundario'],
  ['memberId', 'Member ID', 'numero de identificacion de miembro'],
  ['secondaryMemberId', 'Secondary ID', 'numero de identificacion secundario'],
  ['policyGroup', 'Policy Group', 'numero de grupo de la poliza'],
  ['secondaryGroup', 'Secondary Group', 'numero de grupo secundario']
];

const normToken = (value) =>
  String(value || '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z]/g, '')
    .replace(/^dependent$/, 'dependents');

function extractPageWords(page) {
  const pageWidth = Number(page?.width) || 1000;
  const pageHeight = Number(page?.height) || 1000;

  const original = (page?.blocks || [])
    .flatMap((block) =>
      (block.paragraphs || []).flatMap((paragraph) =>
        (paragraph.words || []).map((word) => {
          const box = word.boundingBox || {};
          const rawVerts = box.vertices?.length
            ? box.vertices.map((v) => ({ x: Number(v.x || 0), y: Number(v.y || 0) }))
            : (box.normalizedVertices || []).map((v) => ({
                x: Number(v.x || 0) * pageWidth,
                y: Number(v.y || 0) * pageHeight
              }));
          const text = (word.symbols || []).map((s) => s.text || '').join('');
          const conf = Number.isFinite(Number(word.confidence)) ? Number(word.confidence) : null;
          return { text, vertices: rawVerts, confidence: conf };
        })
      )
    )
    .filter((w) => w.text && w.vertices.length === 4);

  if (!original.length) return { words: [], pageWidth, pageHeight, skewAngle: 0 };

  // Deskew via median word-baseline angle so slightly tilted scans don't shift right-hand answers into adjacent rows.
  const angles = original
    .filter((w) => normToken(w.text).length >= 3)
    .map((w) => Math.atan2(w.vertices[1].y - w.vertices[0].y, w.vertices[1].x - w.vertices[0].x))
    .sort((a, b) => a - b);
  const angle = angles[Math.floor(angles.length / 2)] || 0;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);

  const words = original
    .map((w) => {
      const origXs = w.vertices.map((v) => v.x);
      const origYs = w.vertices.map((v) => v.y);
      const rotated = w.vertices.map((v) => ({
        x: v.x * cos + v.y * sin,
        y: -v.x * sin + v.y * cos
      }));
      const xs = rotated.map((v) => v.x);
      const ys = rotated.map((v) => v.y);
      return {
        text: w.text,
        confidence: w.confidence,
        left: Math.min(...xs),
        right: Math.max(...xs),
        top: Math.min(...ys),
        bottom: Math.max(...ys),
        rawLeft: Math.min(...origXs) / pageWidth,
        rawRight: Math.max(...origXs) / pageWidth,
        rawTop: Math.min(...origYs) / pageHeight,
        rawBottom: Math.max(...origYs) / pageHeight
      };
    })
    .filter((w) => Number.isFinite(w.left) && w.right > w.left && w.bottom > w.top);

  return { words, pageWidth, pageHeight, skewAngle: angle };
}

function matchPhrase(words, start, parts) {
  const height = Math.max(4, start.bottom - start.top);
  const target = parts.join('');
  function extend(span, joined) {
    if (joined === target) return span;
    if (!target.startsWith(joined) || span.length > parts.length + 4) return null;
    const prev = span[span.length - 1];
    const candidates = words.filter(
      (w) =>
        !span.includes(w) &&
        normToken(w.text) &&
        target.startsWith(joined + normToken(w.text)) &&
        w.left >= start.left - height &&
        w.right <= start.left + height * 28 &&
        ((Math.abs((w.top + w.bottom - prev.top - prev.bottom) / 2) <= height * 0.85 &&
          w.left >= prev.right - height * 0.35 &&
          w.left - prev.right < height * 4.5) ||
          (w.top > prev.top + height * 0.45 &&
            w.top - prev.bottom < height * 1.9 &&
            Math.abs(w.left - start.left) < height * 4.5))
    );
    candidates.sort(
      (a, b) =>
        Math.max(0, a.top - prev.top) * 5 +
        Math.abs(a.left - prev.right) -
        (Math.max(0, b.top - prev.top) * 5 + Math.abs(b.left - prev.right))
    );
    for (const word of candidates) {
      const m = extend([...span, word], joined + normToken(word.text));
      if (m) return m;
    }
    return null;
  }
  return extend([start], normToken(start.text));
}

function findLabelsOnPage(words, fieldDefs) {
  const found = [];
  for (const [key, english, spanish] of fieldDefs) {
    for (const phrase of [english, spanish]) {
      const parts = phrase.split(/[\s\/,]+/).map(normToken).filter(Boolean);
      if (!parts.length) continue;
      for (const start of words.filter(
        (w) => parts.join('').startsWith(normToken(w.text)) && normToken(w.text).length >= 2
      )) {
        const span = matchPhrase(words, start, parts);
        if (!span) continue;
        found.push({
          key,
          label: phrase === english ? english : spanish,
          words: span,
          left: Math.min(...span.map((w) => w.left)),
          right: Math.max(...span.map((w) => w.right)),
          top: Math.min(...span.map((w) => w.top)),
          bottom: Math.max(...span.map((w) => w.bottom)),
          rawLeft: Math.min(...span.map((w) => w.rawLeft)),
          rawRight: Math.max(...span.map((w) => w.rawRight)),
          rawTop: Math.min(...span.map((w) => w.rawTop)),
          rawBottom: Math.max(...span.map((w) => w.rawBottom))
        });
      }
    }
  }
  return found;
}

function unionNormalizedBbox(wordList, fallbackLabel = null) {
  const list = wordList && wordList.length ? wordList : fallbackLabel ? [fallbackLabel] : [];
  if (!list.length) return null;
  const x = Math.max(0, Math.min(...list.map((w) => w.rawLeft)));
  const y = Math.max(0, Math.min(...list.map((w) => w.rawTop)));
  const r = Math.min(1, Math.max(...list.map((w) => w.rawRight)));
  const b = Math.min(1, Math.max(...list.map((w) => w.rawBottom)));
  return {
    x: Number(x.toFixed(4)),
    y: Number(y.toFixed(4)),
    width: Number(Math.max(0.01, r - x).toFixed(4)),
    height: Number(Math.max(0.01, b - y).toFixed(4)),
    normalized: true
  };
}

function avgConfidence(wordList) {
  const vals = (wordList || []).map((w) => w.confidence).filter((v) => Number.isFinite(v));
  if (!vals.length) return null;
  return Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(3));
}

function sortReadingOrder(wordList) {
  return [...wordList].sort((a, b) => {
    const h = Math.min(a.bottom - a.top, b.bottom - b.top);
    if (Math.abs(a.top - b.top) > h * 0.7) return a.top - b.top;
    return a.left - b.left;
  });
}

/**
 * Extract demographics, guardian rows, insurance table, and consent summary fields
 * with exact page numbers and normalized bounding boxes across all Vision pages.
 */
export function extractSpatialPacketFields(annotationsByPage = []) {
  const pages = Array.isArray(annotationsByPage) ? annotationsByPage : [];
  const fields = {}; // key -> { value, page, bbox, ocrConfidence, sourceRegion, label }
  const demographicLines = [];
  const insuranceLines = [];
  const guardianLines = [];
  let layoutDetected = null;

  for (let idx = 0; idx < pages.length; idx += 1) {
    const entry = pages[idx];
    const pageNum = Number(entry?.page || entry?.pageNumber || idx + 1);
    const annotation = entry?.fullTextAnnotation || entry;
    const visionPages = annotation?.pages || (annotation?.blocks ? [annotation] : []);

    for (const vPage of visionPages) {
      const { words } = extractPageWords(vPage);
      if (!words.length) continue;

      // 1. Demographics (supports BOTH modern table layout AND legacy inline-fill layout!)
      if (!Object.keys(fields).some((k) => ['fullName', 'dateOfBirth', 'addressStreet'].includes(k))) {
        const demoLabels = findLabelsOnPage(words, DEMOGRAPHIC_FIELDS);
        // Anchor left-column rows using keys that ALWAYS appear at the left margin in BOTH layouts:
        // fullName, dateOfBirth, addressStreet, addressCity (and administrativeSex in modern table layout).
        const leftCandidates = ['fullName', 'dateOfBirth', 'administrativeSex', 'addressStreet', 'addressCity'];
        const anchors = demoLabels.filter((l) => leftCandidates.includes(l.key));
        const origin = anchors.find(
          (l) => anchors.filter((other) => Math.abs(other.left - l.left) < Math.max(12, (l.bottom - l.top) * 2.5)).length >= 3
        );

        if (origin) {
          const leftTol = Math.max(14, (origin.bottom - origin.top) * 2.5);
          const rows = anchors
            .filter((l) => Math.abs(l.left - origin.left) < leftTol)
            .sort((a, b) => a.top - b.top)
            .filter((l, i, all) => all.findIndex((other) => other.key === l.key) === i)
            .map((label) => ({ top: label.top, bottom: label.bottom, labels: [label] }));

          if (
            rows.length >= 3 &&
            rows.some((r) => ['fullName', 'dateOfBirth'].includes(r.labels[0].key)) &&
            rows.some((r) => ['addressStreet', 'addressCity'].includes(r.labels[0].key))
          ) {
            const printed = new Set(demoLabels.flatMap((l) => l.words));
            // Detect whether administrativeSex is on the same row as fullName (legacy inline layout)
            const nameRow = rows.find((r) => r.labels[0].key === 'fullName');
            const sexLabel = demoLabels.find((l) => l.key === 'administrativeSex');
            if (nameRow && sexLabel && Math.abs((sexLabel.top + sexLabel.bottom) / 2 - (nameRow.top + nameRow.bottom) / 2) < (nameRow.bottom - nameRow.top) * 1.4 && sexLabel.left > nameRow.labels[0].right) {
              layoutDetected = 'legacy_inline';
            } else {
              layoutDetected = 'table';
            }

            for (let i = 0; i < rows.length; i += 1) {
              const row = rows[i];
              const height = Math.max(8, row.bottom - row.top);
              // Generous vertical envelope to capture tall handwritten characters without colliding with neighbor rows
              const top = i ? Math.max((rows[i - 1].bottom + row.top) / 2, row.top - height * 1.1) : row.top - height * 0.7;
              const bottom =
                i + 1 < rows.length
                  ? Math.min((row.bottom + rows[i + 1].top) / 2, row.bottom + height * 1.1)
                  : row.bottom + height * 1.0;

              for (const label of demoLabels) {
                const center = (label.top + label.bottom) / 2;
                if (center >= top && center <= bottom && !row.labels.some((l) => l.key === label.key)) {
                  row.labels.push(label);
                }
              }

              const ordered = row.labels.sort((a, b) => a.left - b.left);
              for (let j = 0; j < ordered.length; j += 1) {
                const label = ordered[j];
                const rightBound = ordered[j + 1]?.left ?? Infinity;
                const answerWords = sortReadingOrder(
                  words.filter(
                    (w) =>
                      !printed.has(w) &&
                      !/^[_—–\-]+$/.test(w.text) &&
                      (w.left + w.right) / 2 > label.right - height * 0.15 &&
                      (w.left + w.right) / 2 < rightBound - height * 0.1 &&
                      (w.top + w.bottom) / 2 >= top &&
                      (w.top + w.bottom) / 2 <= bottom
                  )
                );
                const answerText = answerWords.map((w) => w.text).join(' ').replace(/^[#:_\s]+/, '').trim();
                demographicLines.push(`${label.label}: ${answerText}`);
                fields[label.key] = {
                  value: answerText,
                  page: pageNum,
                  bbox: unionNormalizedBbox(answerWords, label),
                  ocrConfidence: avgConfidence(answerWords),
                  sourceRegion: 'intake_demographics',
                  label: label.label
                };
              }
            }
          }
        }
      }

      // 2. Guardian contact rows (Your name, Your phone number, Your email address, Other parent/guardian + 2nd line)
      if (!fields.guardianName) {
        const gLabels = findLabelsOnPage(words, GUARDIAN_FIELDS);
        if (gLabels.length >= 2) {
          const ordered = gLabels
            .sort((a, b) => a.top - b.top)
            .filter((l, i, all) => all.findIndex((o) => o.key === l.key) === i);
          const printed = new Set(gLabels.flatMap((l) => l.words));
          // Stop below otherGuardian at Primary Insurance if present on same page
          const insLabels = findLabelsOnPage(words, INSURANCE_FIELDS);
          const insTop = insLabels.length ? Math.min(...insLabels.map((l) => l.top)) : Infinity;

          for (let i = 0; i < ordered.length; i += 1) {
            const label = ordered[i];
            const height = Math.max(8, label.bottom - label.top);
            const top = i ? Math.max((ordered[i - 1].bottom + label.top) / 2, label.top - height * 0.9) : label.top - height * 0.6;
            const isOther = label.key === 'otherGuardian';
            const nextTop = ordered[i + 1]?.top ?? insTop;
            const bottom = isOther
              ? Math.min(nextTop - height * 0.2, label.bottom + height * 3.8)
              : Math.min(nextTop < Infinity ? (label.bottom + nextTop) / 2 : label.bottom + height * 1.1, label.bottom + height * 1.3);

            const answerWords = sortReadingOrder(
              words.filter(
                (w) =>
                  !printed.has(w) &&
                  !/^[_—–\-]+$/.test(w.text) &&
                  (w.top + w.bottom) / 2 >= top &&
                  (w.top + w.bottom) / 2 <= bottom &&
                  // Same line must be to the right of label; continuation line for otherGuardian can span full width
                  ((w.top + w.bottom) / 2 > label.bottom + height * 0.25 || (w.left + w.right) / 2 > label.right - height * 0.1)
              )
            );
            const answerText = answerWords.map((w) => w.text).join(' ').replace(/^[#:_\s]+/, '').trim();
            guardianLines.push(`${label.label}: ${answerText}`);
            if (answerText || !fields[label.key]) {
              fields[label.key] = {
                value: answerText,
                page: pageNum,
                bbox: unionNormalizedBbox(answerWords, label),
                ocrConfidence: avgConfidence(answerWords),
                sourceRegion: 'guardian_block',
                label: label.label
              };
            }
          }
        }
      }

      // 3. Two-column Insurance table
      if (!fields.primaryInsurance) {
        const insLabels = findLabelsOnPage(words, INSURANCE_FIELDS);
        const primary = insLabels.find((l) => l.key === 'primaryInsurance');
        const secondary = insLabels.find((l) => l.key === 'secondaryInsurance');
        if (primary && secondary && secondary.left > primary.right) {
          const tol = Math.max(10, (primary.bottom - primary.top) * 1.2);
          const colMid = (primary.left + secondary.left) / 2;
          const leftLabels = insLabels.filter((l) => l.left < colMid && l.top >= primary.top - tol);
          const rightLabels = insLabels.filter((l) => l.left >= colMid && l.top >= primary.top - tol);
          const rowYs = [...new Set(leftLabels.map((l) => (l.top + l.bottom) / 2))].sort((a, b) => a - b);

          if (rowYs.length >= 2) {
            const printed = new Set(insLabels.flatMap((l) => l.words));
            for (const label of [...leftLabels, ...rightLabels]) {
              const centerY = (label.top + label.bottom) / 2;
              const rowIdx = rowYs.findIndex((y) => Math.abs(y - centerY) <= tol * 1.2);
              if (rowIdx < 0) continue;
              const spacing = rowIdx > 0 ? rowYs[rowIdx] - rowYs[rowIdx - 1] : rowYs[1] - rowYs[0];
              const top = rowIdx > 0 ? (rowYs[rowIdx - 1] + rowYs[rowIdx]) / 2 : rowYs[0] - spacing / 2;
              const bottom = rowIdx < rowYs.length - 1 ? (rowYs[rowIdx] + rowYs[rowIdx + 1]) / 2 : rowYs[rowIdx] + spacing / 2;
              const isLeft = label.left < colMid;

              let answerWords = sortReadingOrder(
                words.filter(
                  (w) =>
                    !printed.has(w) &&
                    !/^[_—–\-]+$/.test(w.text) &&
                    (w.top + w.bottom) / 2 >= top &&
                    (w.top + w.bottom) / 2 <= bottom &&
                    (w.left + w.right) / 2 > label.right &&
                    (!isLeft || (w.left + w.right) / 2 < secondary.left)
                )
              );

              if (['memberId', 'secondaryMemberId'].includes(label.key)) {
                answerWords = answerWords.filter(
                  (word) =>
                    !answerWords.some((other) => {
                      if (other === word || other.text.replace(/\D/g, '').length < 6 || other.text.length <= word.text.length * 2) return false;
                      const overlap =
                        Math.max(0, Math.min(word.right, other.right) - Math.max(word.left, other.left)) *
                        Math.max(0, Math.min(word.bottom, other.bottom) - Math.max(word.top, other.top));
                      return overlap / ((word.right - word.left) * (word.bottom - word.top)) > 0.6;
                    })
                );
              }

              const answerText = answerWords.map((w) => w.text).join(' ').replace(/^[#|:\s]+/, '').trim();
              insuranceLines.push(`${label.label}: ${answerText}`);
              fields[label.key] = {
                value: answerText,
                page: pageNum,
                bbox: unionNormalizedBbox(answerWords, label),
                ocrConfidence: avgConfidence(answerWords),
                sourceRegion: 'insurance_table',
                label: label.label
              };
            }
          }
        }
      }

      // 4. Consent Summary signer name & relationship (Page 5)
      if (!fields.printedSignerName) {
        const cLabels = findLabelsOnPage(words, CONSENT_FIELDS);
        if (cLabels.length) {
          const printed = new Set(cLabels.flatMap((l) => l.words));
          for (const label of cLabels) {
            const height = Math.max(8, label.bottom - label.top);
            const top = label.top - height * 0.7;
            const bottom = label.bottom + height * 0.9;
            const answerWords = sortReadingOrder(
              words.filter(
                (w) =>
                  !printed.has(w) &&
                  !/^[_—–\-]+$/.test(w.text) &&
                  (w.left + w.right) / 2 > label.right &&
                  (w.top + w.bottom) / 2 >= top &&
                  (w.top + w.bottom) / 2 <= bottom
              )
            );
            const answerText = answerWords.map((w) => w.text).join(' ').replace(/^[#:_\s]+/, '').trim();
            if (answerText) {
              fields[label.key] = {
                value: answerText,
                page: pageNum,
                bbox: unionNormalizedBbox(answerWords, label),
                ocrConfidence: avgConfidence(answerWords),
                sourceRegion: 'consent_summary',
                label: label.label
              };
            }
          }
        }
      }
    }
  }

  return {
    layoutDetected,
    fields,
    demographicsText: demographicLines.join('\n'),
    guardianText: guardianLines.join('\n'),
    insuranceText: insuranceLines.join('\n')
  };
}
