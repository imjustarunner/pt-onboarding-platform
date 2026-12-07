import { readFile } from 'node:fs/promises';
import { splitSqlStatements, stripSqlLineComments } from '../../../utils/migrationSql.js';

// Disposable fixtures must run the actual additive migrations. Do not add
// production fallback for missing columns/tables, or swallow migration errors.
export async function applyConversaPackageMigrations(database, files = [
  '1942_conversa_email_work_review.sql',
  '1943_conversa_routing_provenance.sql',
  '1944_conversa_personal_read_positions.sql'
]) {
  for (const file of files) {
    const source = await readFile(new URL(`../../../../../database/migrations/${file}`, import.meta.url), 'utf8');
    for (const sql of splitSqlStatements(stripSqlLineComments(source))) await database.query(sql);
  }
}
