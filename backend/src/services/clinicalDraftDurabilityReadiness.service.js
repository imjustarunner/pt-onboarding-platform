import pool from '../config/database.js';
import { isChatEncryptionConfigured } from './chatEncryption.service.js';
import { recoveryReadiness } from './clinicalDraftRecovery.service.js';

export const DRAFT_HISTORY_MIGRATION = '1946_clinical_draft_history';
export const DRAFT_HISTORY_TABLES = ['clinical_note_draft_history', 'clinical_note_draft_history_reads'];
export const DRAFT_HISTORY_TRIGGERS = Object.freeze([
  ['clinical_note_draft_history_no_update', DRAFT_HISTORY_TABLES[0], 'UPDATE', 'Saved draft history is immutable'],
  ['clinical_note_draft_history_no_delete', DRAFT_HISTORY_TABLES[0], 'DELETE', 'Saved draft history is retained'],
  ['clinical_note_draft_history_reads_no_update', DRAFT_HISTORY_TABLES[1], 'UPDATE', 'Draft history access evidence is immutable'],
  ['clinical_note_draft_history_reads_no_delete', DRAFT_HISTORY_TABLES[1], 'DELETE', 'Draft history access evidence is retained']
]);
const normalizeSql = value => String(value || '').replace(/`/g, '').replace(/\s+/g, '').replace(/;$/, '').toLowerCase();
const columns = {
  clinical_note_draft_history: {
    id: ['bigint unsigned', 'NO'], draft_id: ['int', 'NO'], owner_user_id: ['int', 'NO'],
    agency_id: ['int', 'YES'], client_id: ['int', 'YES'], clinical_session_id: ['int', 'YES'], office_event_id: ['int', 'YES'],
    capture_revision: ['char(64)', 'NO'], parent_history_id: ['bigint unsigned', 'YES'], payload_schema_version: ['smallint unsigned', 'NO'],
    payload_encrypted: ['longtext', 'NO'], payload_ciphertext_sha256: ['char(64)', 'NO'], event_type: ['varchar(32)', 'NO'],
    operation_id: ['varchar(80)', 'NO'], actor_kind: ["enum('user','system')", 'NO'], actor_user_id: ['int', 'YES'],
    automation_principal: ['varchar(120)', 'YES'], restored_from_history_id: ['bigint unsigned', 'YES'], captured_at: ['datetime(6)', 'NO']
  },
  clinical_note_draft_history_reads: {
    id: ['bigint unsigned', 'NO'], history_id: ['bigint unsigned', 'NO'], draft_id: ['int', 'NO'], actor_user_id: ['int', 'NO'],
    agency_id: ['int', 'YES'], client_id: ['int', 'YES'], read_at: ['datetime(6)', 'NO']
  }
};
const indexes = {
  clinical_note_draft_history: { PRIMARY: ['id'], draft_history_state: ['draft_id', 'capture_revision', 'event_type'], draft_history_scope: ['draft_id', 'owner_user_id', 'agency_id', 'client_id', 'id'] },
  clinical_note_draft_history_reads: { PRIMARY: ['id'], draft_history_read_entry: ['history_id', 'id'] }
};

export function draftHistoryShapeReady(shape) {
  if (shape.tables.length !== 2 || shape.foreignKeys.length) return false;
  if (shape.currentDraftColumn?.length !== 1 || shape.currentDraftColumn[0].kind !== 'longtext'
    || shape.currentDraftColumn[0].nullable !== 'YES' || shape.currentDraftColumn[0].engine !== 'InnoDB') return false;
  for (const table of DRAFT_HISTORY_TABLES) {
    if (!shape.tables.some(row => row.name === table && row.engine === 'InnoDB')) return false;
    const actual = shape.columns.filter(row => row.tableName === table);
    if (actual.length !== Object.keys(columns[table]).length) return false;
    for (const [name, [kind, nullable]] of Object.entries(columns[table])) {
      const found = actual.find(row => row.name === name);
      if (!found || found.kind !== kind || found.nullable !== nullable) return false;
      if (name === 'id' && found.extra !== 'auto_increment') return false;
      if (['capture_revision', 'payload_ciphertext_sha256', 'operation_id'].includes(name) && found.collation !== 'ascii_bin') return false;
      if (['captured_at', 'read_at'].includes(name) && !/^current_timestamp\(6\)$/i.test(found.defaultValue || '')) return false;
    }
    const tableIndexes = shape.indexes.filter(row => row.tableName === table);
    if (new Set(tableIndexes.map(row => row.name)).size !== Object.keys(indexes[table]).length) return false;
    for (const [name, expected] of Object.entries(indexes[table])) {
      const parts = tableIndexes.filter(row => row.name === name).sort((a, b) => a.position - b.position);
      if (parts.map(row => row.columnName).join(',') !== expected.join(',')) return false;
      if (parts.some(row => Number(row.nonUnique) !== (['PRIMARY', 'draft_history_state'].includes(name) ? 0 : 1))) return false;
      if (parts.some(row => row.prefixLength != null || row.indexType !== 'BTREE')) return false;
    }
  }
  if (shape.triggers.length !== DRAFT_HISTORY_TRIGGERS.length) return false;
  return DRAFT_HISTORY_TRIGGERS.every(([name, tableName, event, message]) => shape.triggers.some(row => row.name === name
    && row.tableName === tableName && row.event === event && row.timing === 'BEFORE'
    && normalizeSql(row.statement) === normalizeSql(`SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='${message}'`)));
}

export async function inspectDraftHistoryShape(db = pool) {
  const args = [...DRAFT_HISTORY_TABLES];
  const [[tables], [fields], [keys], [foreignKeys], [triggers], [currentDraftColumn]] = await Promise.all([
    db.execute('SELECT TABLE_NAME AS name,ENGINE AS engine FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN (?,?)', args),
    db.execute('SELECT TABLE_NAME AS tableName,COLUMN_NAME AS name,COLUMN_TYPE AS kind,IS_NULLABLE AS nullable,EXTRA AS extra,COLLATION_NAME AS collation,COLUMN_DEFAULT AS defaultValue FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN (?,?) ORDER BY TABLE_NAME,ORDINAL_POSITION', args),
    db.execute('SELECT TABLE_NAME AS tableName,INDEX_NAME AS name,SEQ_IN_INDEX AS position,COLUMN_NAME AS columnName,NON_UNIQUE AS nonUnique,SUB_PART AS prefixLength,INDEX_TYPE AS indexType FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN (?,?) ORDER BY TABLE_NAME,INDEX_NAME,SEQ_IN_INDEX', args),
    db.execute('SELECT TABLE_NAME AS tableName,CONSTRAINT_NAME AS name FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA=DATABASE() AND TABLE_NAME IN (?,?)', args),
    db.execute('SELECT TRIGGER_NAME AS name,EVENT_OBJECT_TABLE AS tableName,EVENT_MANIPULATION AS event,ACTION_TIMING AS timing,ACTION_STATEMENT AS statement FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA=DATABASE() AND (EVENT_OBJECT_TABLE IN (?,?) OR TRIGGER_NAME IN (?,?,?,?)) ORDER BY TRIGGER_NAME', [...args,...DRAFT_HISTORY_TRIGGERS.map(item => item[0])]),
    db.execute("SELECT c.COLUMN_TYPE AS kind,c.IS_NULLABLE AS nullable,t.ENGINE AS engine FROM information_schema.COLUMNS c JOIN information_schema.TABLES t ON t.TABLE_SCHEMA=c.TABLE_SCHEMA AND t.TABLE_NAME=c.TABLE_NAME WHERE c.TABLE_SCHEMA=DATABASE() AND c.TABLE_NAME='clinical_note_drafts' AND c.COLUMN_NAME='input_text'")
  ]);
  return { tables, columns: fields, indexes: keys, foreignKeys, triggers, currentDraftColumn };
}

export function createClinicalDraftDurabilityReadiness({ db = pool, configured = isChatEncryptionConfigured,
  recovery = recoveryReadiness, env = process.env, timeoutMs = 5000 } = {}) {
  return async () => {
    const history = { enabled: env.CLINICAL_DRAFT_HISTORY_ENABLED === 'true', migration: DRAFT_HISTORY_MIGRATION, schemaReady: false, encryptionReady: false };
    let device = { enabled: env.CLINICAL_DRAFT_RECOVERY_ENABLED === 'true', configured: false };
    let timer;
    if (history.enabled) {
      try {
        history.schemaReady = await Promise.race([
          inspectDraftHistoryShape(db).then(draftHistoryShapeReady),
          new Promise(resolve => { timer = setTimeout(() => resolve(false), timeoutMs); timer.unref?.(); })
        ]);
        history.encryptionReady = configured() === true;
      } catch { /* Readiness is deliberately free of credentials and database content. */ }
      finally { clearTimeout(timer); }
    }
    try { device = recovery(env); } catch { /* A malformed enabled key ring blocks readiness. */ }
    return { history, device, ready: (!history.enabled || history.schemaReady && history.encryptionReady) && (!device.enabled || device.configured) };
  };
}
const inspect = createClinicalDraftDurabilityReadiness();
let verified = null;
export const clinicalDraftDurabilityReadiness = () => verified;
export async function requireClinicalDraftDurabilityReadiness() {
  verified = await inspect();
  if (!verified.ready) throw Object.assign(new Error('Draft history or device recovery is enabled without its required verified storage and encryption configuration.'), { code: 'CLINICAL_DRAFT_DURABILITY_NOT_READY' });
  return verified;
}
