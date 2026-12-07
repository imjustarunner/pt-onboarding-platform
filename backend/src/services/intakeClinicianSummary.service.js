import ClientNotes from '../models/ClientNotes.model.js';
import { callPrivateSessionText } from './sessionAiPrivacy.service.js';
import { intakeAssessmentResponses } from './intakeAssessmentResponses.service.js';
import { clinicalRowsFromCompletedIntake } from './intakeClinicalSourcePresentation.js';
import { buildCompletedIntakeRecord } from './completedIntakeRecord.service.js';
import { screeningSourceFields } from './h0002SourceEvidence.js';
import { parsePscScore, scorePsc17, formatPsc17 } from './h0002ScreeningRules.js';
import { enrollmentClinicalSource } from '../utils/enrollmentClinicalSource.js';
import { projectClientPscFields } from '../utils/clinicalPscProjection.js';

export async function persistIntakeClinicianSummaries({
  agency, link = {}, submission, signedDocuments = [], clientIds = [], clientIdsOrdered = []
} = {}) {
  const ids = [...new Set((clientIds || []).map(Number).filter(id => Number.isSafeInteger(id) && id > 0))];
  if (!ids.length) return [];
  const fields = screeningSourceFields(link);
  const records = [];
  for (const clientId of ids) {
    const source = enrollmentClinicalSource(submission?.intake_data, { targetClientId: clientId,
      clientIdsForSubmission: clientIdsOrdered.length ? clientIdsOrdered : ids,
      associationOrderVerified: clientIdsOrdered.length > 0 || ids.length === 1,
      primaryClientId: submission?.client_id }, fields);
    const projected = projectClientPscFields({ source, sourceFields: fields });
    const needsReview = source.sourceReviewRequired || projected.sourceReviewRequired;
    let summary = '', status = needsReview ? 'needs_review' : 'generated';
    if (!needsReview) {
      const spec = buildCompletedIntakeRecord({ agency, link, submission: { ...submission, intake_data: source.scopedData },
        signedDocuments: signedDocuments.filter(doc => Number(doc.client_id) === clientId || !source.multiClient && !doc.client_id) });
      const rows = clinicalRowsFromCompletedIntake(spec);
      const screens = intakeAssessmentResponses(source.scopedData, { intake_fields: fields, intake_steps: [] })
        .filter(screen => screen.instrumentKey !== 'psc17');
      if (projected.fields.length) {
        const byKey = new Map(projected.fields.map(field => [`psc_${Number(field.key.match(/\d+$/)?.[0])}`, field]));
        const items = Array.from({ length: 17 }, (_, index) => {
          const key = `psc_${index + 1}`, field = byKey.get(key);
          return { key, score: field?.responseMalformed ? null : parsePscScore(field?.value, field) };
        });
        const score = scorePsc17(items, byKey);
        screens.push({ instrumentKey: 'psc17', complete: score.complete, total: score.total, items, text: formatPsc17(score) });
      }
      if (!rows.length && !screens.length) { records.push({ clientId, status: 'no_clinical_responses', sourceAttribution: source.attribution }); continue; }
      const answers = JSON.stringify({ enrollmentAnswers: rows, screeningResponses: screens });
      try {
        if (answers.length > 120000) throw new Error('Enrollment briefing requires source review.');
        const result = await callPrivateSessionText({ temperature: 0.2, maxOutputTokens: 700,
          prompt: [
            'You are writing an internal clinician briefing from this client’s completed counseling enrollment.',
            'Summarize presenting concerns, relevant history, safety flags, and what the family wants from care.',
            'Use only this client’s supplied evidence. Do not invent facts or treat missing answers as negative findings.',
            'Do not include passwords or card numbers. Use short paragraphs and bullets.',
            'This note is for treating clinicians only.', '', answers
          ].join('\n') });
        summary = String(result?.text || result || '').trim();
      } catch {
        console.warn('[intakeClinicianSummary] Secure AI summary unavailable; retaining enrollment for clinician review.');
      }
    }
    if (!summary) {
      status = needsReview ? 'needs_review' : 'source_pointer';
      summary = needsReview
        ? `Enrollment source review required (submission ${submission?.id || ''}). ${source.sourceNotice || projected.sourceNotice} Review the completed packet before attributing clinical findings to this client.`
        : `Enrollment received (submission ${submission?.id || ''}). Review the completed packet for answers, signatures, and agreements.`;
    }
    try {
      await ClientNotes.create({ client_id: clientId, author_id: null,
        message: `${status === 'generated' ? 'AI enrollment summary for clinicians' : 'Enrollment source review'}\n\n${summary}`,
        is_internal_only: true, category: 'clinical', urgency: 'medium' }, { hasAgencyAccess: true, canViewInternalNotes: true });
      records.push({ clientId, status, sourceAttribution: source.attribution });
    } catch (err) {
      console.warn('[intakeClinicianSummary] note save failed', { clientId, error: err?.message || err });
      records.push({ clientId, status: 'save_failed', sourceAttribution: source.attribution });
    }
  }
  return records;
}
