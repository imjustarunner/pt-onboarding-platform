import { isCoachingIntakeLink } from './officeIntakeLink.js';
import { matchesShowIf } from './intakeShowIf.js';

export function isDocumentFreeCoachingInquiry(link, templates = []) {
  return isCoachingIntakeLink(link) && link.form_type === 'public_form'
    && !Number(link.create_client) && !Number(link.create_guardian)
    && !templates.length && !(link.intake_steps || []).length
    && (link.intake_fields || []).length > 0;
}

export function assertCoachingIntakeResponses(link, intakeData) {
  if (!isCoachingIntakeLink(link)) return;
  const values = intakeData?.responses?.submission || {};
  const missing = (link.intake_fields || []).find(field => {
    if (field.scope !== 'submission' || !field.required || field.type === 'info' || !matchesShowIf(field.showIf, values)) return false;
    const value = values[field.key];
    return field.type === 'checkbox' ? ![true,1,'1'].includes(value)
      : value == null || String(value).trim() === '';
  });
  if (missing) throw Object.assign(new Error(`Please complete: ${missing.label || missing.key}`), {status:400});
}
