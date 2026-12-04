import User from '../models/User.model.js';
import { assertReferenceAccess } from '../services/companyReferenceDocuments.service.js';
import * as packages from '../services/trainingPackage.service.js';

const fail = (message, status = 403) => { throw Object.assign(new Error(message), { status }); };
export async function currentTrainingManager(req) {
  const current = req.user?.id ? await User.findById(req.user.id) : null;
  if (!current || !Number(current.is_active) || current.is_archived || current.terminated_at) fail('Training package management access denied.');
  return { ...req.user, role: current.role, status: current.status, effectiveRole: current.role };
}
// Use the same management permission as the existing source review/publish
// workspace. A tenant ID in a package or stale JWT role never grants access.
const managerRoute = action => async (req, res, next) => {
  try {
    const agencyId = Number(req.query.agencyId || req.body?.agencyId);
    if (!Number.isSafeInteger(agencyId) || agencyId < 1) fail('Select a company.', 400);
    const actor = await currentTrainingManager(req);
    await assertReferenceAccess(actor, agencyId, { manage: true });
    const result = await action(req, agencyId, actor);
    res.set('Cache-Control', 'private, no-store'); res.json(result);
  } catch (error) { next(error); }
};
export const list = managerRoute((req, agencyId) => packages.listTrainingPackages(agencyId));
export const validate = managerRoute((req, agencyId) => packages.validatePackageForAgency(agencyId, req.body?.package));
export const stage = managerRoute((req, agencyId, actor) => packages.stageTrainingPackage(agencyId, actor.id, req.body?.package));
export const draft = managerRoute((req, agencyId) => packages.trainingPackageDraft(agencyId, req.params.draftId));
export const publish = managerRoute((req, agencyId, actor) => packages.publishTrainingPackage(agencyId, actor.id, req.params.draftId, req.body || {}));
