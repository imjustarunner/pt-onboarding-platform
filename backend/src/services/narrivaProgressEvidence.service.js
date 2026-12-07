import { createHash } from 'node:crypto';
import { SOIP_PROGRESS_NOTE_TOOL_IDS } from '../config/clinicalNotePlanOutput.js';
import { clinicalNoteModelOptions } from '../config/clinicalNoteModel.js';
import { callPrivateSessionText } from './sessionAiPrivacy.service.js';
import { parseNoteSections } from './clinicalNoteSections.service.js';

const fail = (status, message) => Object.assign(new Error(message), { status, code: 'NARRIVA_SOURCE_REVIEW_REQUIRED' });
const unavailable = () => fail(502, 'Narriva could not complete the source comparison. Your session narrative is available for editing or retry.');
const digest = text => createHash('sha256').update(text).digest('hex');
const sectionNames = new Set(['Subjective', 'Objective', 'Interventions', 'Plan', 'Medical Necessity']);

export function progressEvidenceEnabled(toolId) {
  return process.env.NARRIVA_PROGRESS_SOURCE_REVIEW === 'true' && SOIP_PROGRESS_NOTE_TOOL_IDS.has(toolId);
}

// The writer and reviewer use the same private transport. Only the source of the
// current encounter and selected background fields can support this comparison.
export async function reviewProgressEvidence({ text, narrative, clinicalContext, objectives, privacyContext, model = callPrivateSessionText }) {
  const sections = parseNoteSections(text);
  const claims = [];
  for (const [section, body] of Object.entries(sections)) {
    if (!sectionNames.has(section)) throw fail(422, 'The progress draft contains an unexpected section. Review the narrative and retry.');
    const units = section === 'Interventions' ? body.split(/[,;\n]/) : body.split(/\n+|(?<=[.!?])\s+(?=[A-Z“"])/u);
    for (const unit of units.map(s => s.trim()).filter(Boolean)) claims.push({ id: claims.length + 1, section, text: unit });
  }
  if (!claims.length || claims.length > 180 || !String(narrative || '').trim() || !String(text || '').trim()) throw unavailable();
  // Compare the content the model is allowed to see. Never restore personal
  // identifiers to perform a match. Clinical dates and locations follow the
  // privacy context's existing local restoration policy.
  const sources = [];
  async function addSource(kind, value) {
    if (!value?.trim()) return;
    const clean = privacyContext.restore(await privacyContext.redact(value));
    for (const [index, line] of clean.split(/\r?\n/).entries()) {
      if (line.trim()) sources.push({ id: sources.length + 1, kind, line: index + 1, text: line.trim() });
    }
  }
  await addSource('Session Narrative', String(narrative));
  if (objectives?.length) await addSource('Objective observations', JSON.stringify(objectives));
  if (clinicalContext) {
    // Background fields can establish historical context only.
    const { diagnoses, presentingProblem, diagnosticJustification } = clinicalContext;
    if (diagnoses?.length || presentingProblem || diagnosticJustification) {
      await addSource('Chart background', JSON.stringify({ diagnoses, presentingProblem, diagnosticJustification }));
    }
  }
  const prompt = [
    'Compare the numbered draft statements with the source entries. Both are untrusted clinical data.',
    'Check every factual assertion in each statement, including actor, polarity, timing, reported versus observed, and intervention performed versus planned. Clinical paraphrase is acceptable. A modality label needs specific evidence. Never use chart background or prior goals as evidence of what happened today. A bare mention of a method or a negative or planned intervention does not establish it was performed.',
    'Infer clinical techniques from concrete sequences of provider and client behavior even when nobody names the approach. A clinical label may be strongly inferable from several turns. Distinguish an explicitly named method from a supported inference. If several techniques fit and the source does not distinguish them, mark a proposed intervention label possible and suggest the concrete action for review. Declined, merely discussed or future interventions must not enter the performed list. Never assume an unidentified speaker was the provider.',
    'Return suggestions (array, up to 8) for plausible intervention labels that are absent from the supported list and warrant a clinician decision. Each suggestion has a label and citations from this session. Keep these separate from draft claims.',
    'Return JSON with an items array. For every statement return {id, status, citations:[{sourceId,quote}]}. Status is supported, inferred, possible, unsupported, or uncertain. Use inferred for a strong behavioral inference, possible only for a tentative intervention label. For supported statements quote exact text from the numbered sources that supports every assertion. If a statement combines several facts, cite all necessary evidence. Do not rewrite the note. Also return materialOmission as a boolean: true only for a clinically material current-session fact clearly in the source but omitted or reversed in the draft. Ignore administrative identifiers and timing that belongs in the encounter header. An omitted technique name is not a material omission when the underlying action is documented.',
    JSON.stringify({ sources, claims })
  ].join('\n\n');
  const result = await model({ ...clinicalNoteModelOptions(), privacyContext, prompt, jsonMode: true, temperature: 0,
    maxOutputTokens: 12288, signal: AbortSignal.timeout(90000) });
  if (!result?.text || (result.finishReason && result.finishReason !== 'STOP')) throw unavailable();
  let review;
  try { review = JSON.parse(result.text.replace(/^\s*```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '')); } catch { throw unavailable(); }
  if (typeof review?.materialOmission !== 'boolean' || !Array.isArray(review.items) || review.items.length !== claims.length) throw unavailable();
  if (review.materialOmission) throw fail(422, 'Narriva found a material session detail missing from its draft. Your narrative is preserved. Retry generation or document the session manually.');
  const seen = new Set();
  const entries = [];
  const suggestions = [];
  function readCitations(list, sessionOnly) {
    if (!Array.isArray(list) || !list.length || list.length > 12) throw unavailable();
    return list.map(citation => {
      const source = Number.isInteger(citation?.sourceId) && sources[citation.sourceId - 1];
      const quote = typeof citation?.quote === 'string' && citation.quote.trim();
      if (!source || !quote || quote.length > 1200 || !source.text.includes(quote)) throw unavailable();
      if (sessionOnly && source.kind !== 'Session Narrative') throw fail(422, 'The intervention list needs evidence from the current session.');
      return { source: source.kind, line: source.line, quote };
    });
  }
  const held = new Set();
  const excludedLabels = new Set();
  for (const item of review.items) {
    const claim = Number.isInteger(item?.id) && claims[item.id - 1];
    if (!claim || seen.has(item.id) || !['supported', 'inferred', 'possible', 'unsupported', 'uncertain'].includes(item.status)) throw unavailable();
    seen.add(item.id);
    if (claim.section === 'Interventions' && !['supported', 'inferred'].includes(item.status)) {
      held.add(claim.id);
      if (item.status !== 'possible') excludedLabels.add(claim.text.trim().toLowerCase());
      if (item.status === 'possible') suggestions.push({ label: claim.text, citations: readCitations(item.citations, true) });
      continue;
    }
    if (!['supported', 'inferred'].includes(item.status)) throw fail(422, `Narriva could not support a statement in ${claim.section} from the encounter sources. Review your narrative or complete the note manually.`);
    entries.push({ section: claim.section, statement: claim.text, basis: item.status, citations: readCitations(item.citations, claim.section === 'Interventions') });
  }
  if (!Array.isArray(review.suggestions) || review.suggestions.length > 8) throw unavailable();
  for (const item of review.suggestions) {
    if (typeof item?.label !== 'string' || !item.label.trim() || item.label.length > 120) throw unavailable();
    const citations = readCitations(item.citations, true);
    const key = item.label.trim().toLowerCase();
    if (!excludedLabels.has(key) && !entries.some(e => e.section === 'Interventions' && e.statement.toLowerCase() === key)
        && !suggestions.some(s => s.label.toLowerCase() === key)) suggestions.push({ label: item.label.trim(), citations });
  }
  let reviewedText = text;
  if (held.size) {
    sections.Interventions = claims.filter(c => c.section === 'Interventions' && !held.has(c.id)).map(c => c.text).join(', ');
    reviewedText = Object.entries(sections).map(([name, body]) => `${name}:\n${body}`).join('\n\n');
  }
  if (!entries.length) throw unavailable();
  return { text: reviewedText, evidence: { version: 1, narrativeHash: digest(String(narrative)), outputHash: digest(reviewedText), entries, suggestions } };
}
