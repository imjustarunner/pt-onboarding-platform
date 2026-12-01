import pool from '../config/database.js';
import { assertHireFormReady } from '../utils/hireDocumentFields.js';
import { builtInHireDocument } from '../../../frontend/src/navigation/hireDocuments.js';

export async function onboardingStandardDocuments(agencyId, ids = [], db = pool) {
  const invalid = message => Object.assign(new Error(message), { status: 400 });
  if (!Array.isArray(ids) || ids.length > 80 || ids.some(id => !Number.isSafeInteger(Number(id)) || Number(id) < 1)) {
    throw invalid('Choose up to 80 approved documents for the standard onboarding packet.');
  }
  const selected = [...new Set(ids.map(Number))];
  if (!selected.length) return [];
  const [rows] = await db.execute(
    `SELECT id, name, lifecycle_item_key, document_type, document_action_type, document_stage, version, updated_at,
       template_type, file_path, field_definitions, html_content
     FROM document_templates WHERE agency_id=? AND organization_id IS NULL AND COALESCE(is_user_specific,0)=0 AND user_id IS NULL AND is_active=1 AND COALESCE(is_archived,0)=0
       AND id IN (${selected.map(() => '?').join(',')})`,
    [agencyId, ...selected]
  );
  const byId = new Map(rows.map(row => [Number(row.id), row]));
  return selected.map(id => {
    const row = byId.get(id);
    if (!row || builtInHireDocument(row) || row.document_stage === 'pre_hire' ||
      !['review', 'signature'].includes(row.document_action_type) ||
      !(row.template_type === 'pdf' ? row.file_path : row.html_content)) {
      throw invalid('A standard onboarding document is unavailable. Choose an active onboarding template in this organization.');
    }
    assertHireFormReady(row);
    return { id, name: row.name, action: row.document_action_type, version: row.version, updatedAt: row.updated_at };
  });
}
