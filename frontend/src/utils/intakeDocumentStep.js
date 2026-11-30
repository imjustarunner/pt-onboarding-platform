// Resolve published references only against the public link's allowed templates.
// Older packet editors used template_id; translated editions use the same source ID.
export function intakeDocumentTemplateId(step) {
  const id = Number(step?.templateId ?? step?.template_id ?? step?.template?.id);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export function resolveIntakeDocumentStep(step, templates = [], { locale = 'en', translations = {} } = {}) {
  const sourceId = intakeDocumentTemplateId(step);
  const translatedId = locale === 'es' && sourceId ? Number(translations?.[String(sourceId)]) : null;
  const resolvedTemplateId = translatedId || sourceId;
  const template = resolvedTemplateId ? templates.find(t => Number(t.id) === resolvedTemplateId) : null;
  return { ...step, templateId: sourceId, template: template || null, resolvedTemplateId };
}
