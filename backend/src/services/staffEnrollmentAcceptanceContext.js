// Only an authenticated staff controller can establish this in-process context.
// A public body/header can never grant staff submission privileges.
const contexts = new WeakMap();
const authorizedContexts = new WeakSet();
export function staffEnrollmentAcceptance(req, submissionId, linkId) {
  const value = contexts.get(req);
  return value && Number(req.user?.id) === value.staffUserId
    && Number(submissionId) === value.submissionId && Number(linkId) === value.linkId ? value : null;
}
export async function withStaffEnrollmentAcceptance(req, context, operation) {
  if (contexts.has(req)) throw new Error('Nested staff acceptance is not supported');
  contexts.set(req, Object.freeze(context));
  authorizedContexts.add(context);
  try { return await operation(); } finally { contexts.delete(req); authorizedContexts.delete(context); }
}

export function staffAcceptanceMetadata(context) {
  if (!context || !authorizedContexts.has(context)) return null;
  return { staffUserId: context.staffUserId, acceptedAt: context.acceptedAt, source: 'saved_family_draft',
    reviewedRevision: context.revision, originalConsentGivenAt: context.originalConsentGivenAt || null,
    originalLastSavedAt: context.originalLastSavedAt || null,
    ...(context.insuranceDeferred ? { insuranceDeferred: true } : {}),
    ...(context.communicationsDeferred ? { communicationsDeferred: true } : {}),
    ...(context.automaticEmailAllowed === false ? { automaticEmailAllowed: false } : {}),
    signatureTimeNote: 'Family signatures were retained from the saved draft. Staff acceptance is not a new family signing event.' };
}
export function preserveStaffAcceptance(previous, incoming, authorizedContext = null) {
  const next = { ...(incoming || {}) };
  delete next.staffAcceptance;
  delete next.deferredEnrollmentAnswers;
  const deferred = authorizedContexts.has(authorizedContext) ? incoming?.deferredEnrollmentAnswers : previous?.deferredEnrollmentAnswers;
  if (deferred) next.deferredEnrollmentAnswers = deferred;
  const metadata = staffAcceptanceMetadata(authorizedContext) || previous?.staffAcceptance;
  if (metadata) next.staffAcceptance = { ...metadata };
  return next;
}
