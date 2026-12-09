import {
  listOnboardingStepsForStaff,
  attachOnboardingStepEvidence,
  markOnboardingStepComplete,
  overrideOnboardingStep,
  readOnboardingStepEvidence
} from '../services/hireOnboardingStepActions.service.js';

const context = (req) => ({
  actorUserId: req.user.id,
  agencyId: Number(req.query.agencyId || req.body?.agencyId),
  userId: Number(req.params.userId),
  companyId: req.plotlineCompanyId || req.plotlineHiringAgencyId
});

export async function getOnboardingSteps(req, res, next) {
  try {
    res.set('Cache-Control', 'private, no-store');
    res.json(await listOnboardingStepsForStaff(context(req)));
  } catch (e) {
    next(e);
  }
}

export async function postOnboardingStepEvidence(req, res, next) {
  try {
    res.json(
      await attachOnboardingStepEvidence({
        ...context(req),
        stepKey: req.params.stepKey,
        reason: req.body?.reason,
        file: req.file
      })
    );
  } catch (e) {
    next(e);
  }
}

export async function postOnboardingStepComplete(req, res, next) {
  try {
    res.json(
      await markOnboardingStepComplete({
        ...context(req),
        stepKey: req.params.stepKey,
        reason: req.body?.reason
      })
    );
  } catch (e) {
    next(e);
  }
}

export async function postOnboardingStepOverride(req, res, next) {
  try {
    res.json(
      await overrideOnboardingStep({
        ...context(req),
        stepKey: req.params.stepKey,
        reason: req.body?.reason,
        revoke: req.body?.revoke === true
      })
    );
  } catch (e) {
    next(e);
  }
}

export async function viewOnboardingStepEvidence(req, res, next) {
  try {
    const { bytes, filename } = await readOnboardingStepEvidence({
      ...context(req),
      documentId: Number(req.params.documentId)
    });
    res
      .set({
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="${String(filename || 'onboarding-evidence.pdf').replace(/"/g, '')}"`,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "sandbox; default-src 'none'"
      })
      .send(bytes);
  } catch (e) {
    next(e);
  }
}
