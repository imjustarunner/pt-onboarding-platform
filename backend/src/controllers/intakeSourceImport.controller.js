import { clientAccess, staffRole } from '../services/safetyPlans/access.js';
import { importRecordsIntake } from '../services/clientClinicalRecordsImport.service.js';
import { canReadIntakeSourceDocument } from './phiDocuments.controller.js';
import { intakeSourcePreview, readIntakeOcrSource } from '../services/intakeSourceImport.service.js';
import { logNoteAidChartEvent } from '../services/noteAidChartAudit.service.js';

function positiveId(value) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1) throw Object.assign(new Error('Choose a valid client and document.'), { status: 400 });
  return id;
}

export function intakeSourceHandler(apply) {
  return async (req, res, next) => {
    try {
      res.set('Cache-Control', 'no-store');
      staffRole(req.user);
      const clientId = positiveId(req.params.id);
      const { serviceCode, documentId, requestId, text, fingerprint } = req.body || {};
      const scope = async () => {
        const client = await clientAccess(req.user, clientId, { write: apply && !['admin', 'super_admin'].includes(req.user.role) });
        return { client, agencyId: positiveId(client.agency_id), actorId: positiveId(req.user.id), clientId, serviceCode };
      };
      const first = await scope();
      const resolve = async () => {
        const current = await scope();
        if (current.agencyId !== first.agencyId) throw Object.assign(new Error('The chart organization changed. Open the source again.'), { status: 409 });
        let source = { text };
        if (requestId != null || documentId != null) {
          if (text !== undefined || !await canReadIntakeSourceDocument(req.user, current.client)) throw Object.assign(new Error('Document access is required.'), { status: 403 });
          source = await readIntakeOcrSource({ ...current, requestId: positiveId(requestId), documentId: positiveId(documentId) });
        }
        return intakeSourcePreview({ ...current, ...source });
      };
      if (!apply) {
        const preview = await resolve();
        await logNoteAidChartEvent(req, { agencyId: first.agencyId, clientId, action: 'intake_source_previewed',
          metadata: { sourceKind: preview.document ? 'document_ocr' : 'paste', documentId: preview.document?.documentId || null } });
        return res.json(preview);
      }
      if (req.body?.sourceReviewed !== true || typeof fingerprint !== 'string') throw Object.assign(new Error('Compare the source with the proposed intake first.'), { status: 422 });
      const result = await importRecordsIntake({ ...first, input: { serviceCode }, resolveReviewedSource: async () => {
        const preview = await resolve();
        if (preview.fingerprint !== fingerprint) throw Object.assign(new Error('The source or service changed. Review the current version.'), { status: 409 });
        return preview;
      } });
      await logNoteAidChartEvent(req, { agencyId: first.agencyId, clientId, action: result.reused ? 'intake_source_draft_reused' : 'note_aid_intake_draft_created',
        metadata: { draftId: result.draft.id, sourceReviewed: true, recordsImport: true, nonBillable: true, reused: result.reused } });
      return res.status(result.reused ? 200 : 201).json({ draftId: result.draft.id, status: result.draft.status, reused: result.reused });
    } catch (error) { next(error); }
  };
}
