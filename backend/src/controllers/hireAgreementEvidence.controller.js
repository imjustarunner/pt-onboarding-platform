import {
  recordHireAgreementEvidence,
  signedAgreementChoices,
  readAgreementEvidence,
  findActivePriorAgreementEvidence,
  authorizeHireEvidence
} from '../services/hireAgreementEvidence.service.js';

const context = (req) => ({
  actorUserId: req.user.id,
  agencyId: Number(req.query.agencyId || req.body?.agencyId),
  userId: Number(req.params.userId),
  companyId: req.plotlineCompanyId || req.plotlineHiringAgencyId
});

const bool = (v) => v === true || v === 'true' || v === '1' || v === 1;

export async function agreementEvidenceOptions(req, res, next) {
  try {
    const ctx = context(req);
    const [choices, active] = await Promise.all([
      signedAgreementChoices(ctx),
      findActivePriorAgreementEvidence(ctx)
    ]);
    res.set('Cache-Control', 'no-store');
    if (req.query.includeActive === '1' || req.query.includeActive === 'true') {
      return res.json({ choices, active: active ? { stepKey: active.stepKey, evidence: active.evidence, versions: active.versions || [active.evidence] } : null });
    }
    res.json(choices);
  } catch (e) {
    next(e);
  }
}

export async function agreementEvidence(req, res, next) {
  try {
    res.json(
      await recordHireAgreementEvidence({
        ...context(req),
        file: req.file,
        reviewed: bool(req.body?.reviewed),
        signedDate: req.body?.signedDate,
        note: req.body?.note,
        signedDocumentId: req.body?.signedDocumentId,
        stepKey: req.body?.stepKey,
        issuedTaskId: req.body?.issuedTaskId,
        templateId: req.body?.templateId,
        templateVersion: req.body?.templateVersion,
        countersigned: bool(req.body?.countersigned),
        supersedeVersion: bool(req.body?.supersedeVersion),
        preSend: bool(req.body?.preSend)
      })
    );
  } catch (e) {
    next(e);
  }
}

export async function viewAgreementEvidence(req, res, next) {
  try {
    const bytes = await readAgreementEvidence({ ...context(req), documentId: Number(req.params.documentId) });
    res
      .set({
        'Content-Type': 'application/pdf',
        'Content-Disposition': 'inline',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "sandbox; default-src 'none'"
      })
      .send(bytes);
  } catch (e) {
    next(e);
  }
}

export async function getActiveAgreementEvidence(req, res, next) {
  try {
    const ctx = context(req);
    await authorizeHireEvidence(ctx);
    const active = await findActivePriorAgreementEvidence(ctx);
    res.set('Cache-Control', 'private, no-store').json({
      active: active
        ? {
            stepKey: active.stepKey,
            evidence: active.evidence,
            versions: active.versions || [active.evidence]
          }
        : null
    });
  } catch (e) {
    next(e);
  }
}
