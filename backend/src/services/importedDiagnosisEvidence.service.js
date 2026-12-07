// Locations are one-based physical lines in the supplied text. A code-shaped
// token outside an explicit diagnosis field is review material only.
import { isAdministrativeDiagnosis, isAdministrativeDiagnosisLine } from '../../../frontend/src/utils/diagnosisContent.js';

const dxField = /^(?:(?:primary|secondary|current|clinical)\s+)?(?:diagnos(?:is|es)(?:\s+(?:code|codes))?|dx)(?:\s*[:–—-]\s*(.*)|\s+([A-Z]\d[\dA-Z]\b.*)|\s*)$/i;
const codeRow = /^([A-Z]\d[\dA-Z](?:\.[\dA-Z]{1,4})?)(?:\s*[–—:-]\s*|\s+|$)(.*)$/i;
const codeMention = /\b[A-Z]\d[\dA-Z](?:\.[\dA-Z]{1,4})?\b/i;
const qualifier = /\b(?:rule[ -]out|r\/o|possible|suspected|histor(?:y|ical)|previous(?:ly)?|resolved|in remission|family history|denies|ruled out|provisional|reported by|reports? (?:a |an )?(?:prior |previous )?diagnosis)\b/i;
const otherHeader = /^(?:[\p{L}][\p{L}\d /&()-]{0,60}:|(?:family|psychiatric|medical|social|patient|past) history\b|payer\b|insurance\b|coverage\b|medications?\b|allerg(?:y|ies)\b|presenting problem\b|subjective\b|objective\b|assessment\b|plan\b|goals?\b|interventions?\b|recommendations?\b|discharge\b)/iu;
const justification = /^(diagnostic justification|clinical justification|justification)(?:\s*:\s*(.*)|\s*)$/i;
const cleanLine = value => value.trim().replace(/^#{1,6}\s+|^\d+[.)]\s+/g, '').replace(/\*\*/g, '').trim();

export function extractDiagnosisEvidence(text) {
  const diagnoses = [], unresolved = [], seen = new Set();
  const lines = String(text || '').split(/\r\n?|\n/);
  let mode = '', pending = null, target = null, last = null;
  function add(code, description, line, endLine = line) {
    if (isAdministrativeDiagnosis({description}) || qualifier.test(description)) {
      unresolved.push({ line, endLine, reason: 'qualified-or-administrative' });
      last = null;
      return;
    }
    if (seen.has(code)) { last = diagnoses.find(row => row.code === code); return; }
    seen.add(code);
    last = { code, description, justification: '', isPrimary: !diagnoses.length, sourceLine: line, sourceEndLine: endLine };
    diagnoses.push(last);
  }
  for (let index = 0; index < lines.length; index++) {
    let value = cleanLine(lines[index]);
    const line = index + 1;
    if (!value) continue;
    const header = value.match(dxField), just = value.match(justification);
    if (pending) {
      const isDescription = !header && !just && !otherHeader.test(value) && !codeMention.test(value);
      add(pending.code, isDescription ? value : '', pending.line, isDescription ? line : pending.line);
      pending = null;
      if (isDescription) continue;
    }
    if (header) {
      mode = 'diagnosis';
      value = (header[1] || header[2] || '').trim();
      if (!value) continue;
    } else if (just) {
      mode = 'justification';
      target = just[1].toLowerCase() === 'justification' ? last : diagnoses[0];
      value = (just[2] || '').trim();
      if (!value) continue;
    }
    if (mode === 'justification') {
      const coded = value.match(/^([A-Z]\d[\dA-Z](?:\.[\dA-Z]{1,4})?)\s*[:–—-]\s*(.+)$/i);
      if (coded) {
        target = diagnoses.find(row => row.code === coded[1].toUpperCase());
        value = coded[2];
      }
      if (!coded && otherHeader.test(value)) { mode = ''; target = null; }
      else { if (target) target.justification = [target.justification, value].filter(Boolean).join('\n'); continue; }
    }
    const row = mode === 'diagnosis' && value.match(codeRow);
    if (row) {
      const code = row[1].toUpperCase(), description = row[2].trim();
      if (description) add(code, description, line);
      else pending = { code, line };
      continue;
    }
    if (header || codeMention.test(value) || /^(?:coverage\s*\/\s*condition|reported concern|historical diagnosis)\b/i.test(value)) {
      unresolved.push({ line, endLine: line, reason: isAdministrativeDiagnosisLine(value) ? 'administrative' : 'requires-review' });
    }
    mode = '';
    last = null;
  }
  if (pending) add(pending.code, '', pending.line);
  return { diagnoses, unresolved };
}
