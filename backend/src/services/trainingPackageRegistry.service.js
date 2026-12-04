import pool from '../config/database.js';
import { packageDefinition, packageBook } from '../training-packages/contract.js';

export const trainingPackagesEnabled = () => process.env.TRAINING_PACKAGE_IMPORT_ENABLED === 'true';
const json = v => typeof v === 'string' ? JSON.parse(v) : v;
export async function publishedTrainingPackages(agencyId, db = pool) {
  if (!trainingPackagesEnabled()) return [];
  const [rows] = await db.execute(`SELECT r.* FROM training_package_registry g JOIN training_package_releases r
    ON r.id = g.current_release_id AND r.agency_id = g.agency_id AND r.document_key = g.document_key
    WHERE g.agency_id = ? AND r.status = 'published' ORDER BY r.id`, [Number(agencyId)]);
  return rows.map(r => ({ ...r, package: json(r.package_json) }));
}
export async function publishedTrainingPackage(agencyId, key, db = pool) {
  if (!trainingPackagesEnabled()) return null;
  const [[row]] = await db.execute(`SELECT r.* FROM training_package_registry g JOIN training_package_releases r
    ON r.id = g.current_release_id AND r.agency_id = g.agency_id AND r.document_key = g.document_key
    WHERE g.agency_id = ? AND g.document_key = ? AND r.status = 'published'`, [Number(agencyId), key]);
  return row ? { ...row, package: json(row.package_json) } : null;
}
export function importedTrainingCourse(row) {
  const definition = packageDefinition(row.package, row.package_hash);
  return { key: row.document_key, title: definition.title, status: 'ready', definition, book: packageBook(row.package), revision: row.package_hash, importedPackage: true, packageVersion: row.package_version };
}
