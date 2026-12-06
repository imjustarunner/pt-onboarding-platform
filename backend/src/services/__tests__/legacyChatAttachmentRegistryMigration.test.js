import { expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import { splitSqlStatements } from '../../../../database/migrationSqlUtils.js';

it('keeps the durable legacy registry and its capture triggers compatible with the shared migration parser', async () => {
  const sql = await readFile(new URL('../../../../database/migrations/1939_conversa_chat_attachment_lookup.sql', import.meta.url), 'utf8');
  const statements = splitSqlStatements(sql);
  expect(statements).toHaveLength(5);
  const table = statements.find(statement => statement.startsWith('CREATE TABLE communication_private_chat_objects'));
  expect(table).toContain('VARBINARY(2048)');
  expect(table).not.toMatch(/FOREIGN\s+KEY|REFERENCES/i);
  const triggers = statements.filter(statement => statement.startsWith('CREATE TRIGGER'));
  expect(triggers).toHaveLength(2);
  expect(triggers.every(statement => statement.includes('INSERT IGNORE INTO communication_private_chat_objects'))).toBe(true);
  expect(triggers.some(statement => statement.includes('AFTER INSERT ON chat_message_attachments'))).toBe(true);
  expect(triggers.some(statement => statement.includes('AFTER UPDATE ON chat_message_attachments'))).toBe(true);
  expect(statements.some(statement => /^INSERT IGNORE INTO communication_private_chat_objects/.test(statement)
    && statement.includes('FROM chat_message_attachments'))).toBe(true);
});
