import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import mysql from 'mysql2/promise';
import { ensureConversationFollowupTicket } from '../conversationTicketAssociation.service.js';
import { recordCancellationReceiptConfirmation, recordCancellationReceiptDelivery } from '../cancellationReceiptConfirmation.service.js';

// Opt-in, disposable, local fixture only. No normal database environment variables
// are used. This minimal synthetic schema tests SQL, locking and rollback, not a
// production migration, application authorization or provider delivery.
const socket = process.env.CONVERSA_TEST_MYSQL_SOCKET;
const enabled = !!socket && socket.startsWith('/tmp/conversa-candidate-mysql-') && socket.endsWith('/mysql.sock');
const name = `conversa_email_work_test_${process.pid}`;
let admin, database;
beforeAll(async () => {
  if (!enabled) return;
  admin = await mysql.createConnection({ socketPath: socket, user: 'root', multipleStatements: true });
  await admin.query(`CREATE DATABASE ${name} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  database = mysql.createPool({ socketPath: socket, user: 'root', database: name,
    connectionLimit: 6, multipleStatements: true, timezone: 'Z' });
  await database.query(`
    CREATE TABLE agencies(id INT PRIMARY KEY,parent_agency_id INT,organization_type VARCHAR(30)) ENGINE=InnoDB;
    CREATE TABLE agency_schools(school_organization_id INT,agency_id INT,is_active BOOLEAN) ENGINE=InnoDB;
    CREATE TABLE organization_affiliations(organization_id INT,agency_id INT,is_active BOOLEAN) ENGINE=InnoDB;
    CREATE TABLE clients(id INT PRIMARY KEY,agency_id INT) ENGINE=InnoDB;
    CREATE TABLE client_agency_assignments(client_id INT,agency_id INT,is_active BOOLEAN,PRIMARY KEY(client_id,agency_id)) ENGINE=InnoDB;
    CREATE TABLE support_tickets(id INT AUTO_INCREMENT PRIMARY KEY,school_organization_id INT,agency_id INT,
      client_id INT,subject VARCHAR(255),question TEXT,status VARCHAR(30),priority VARCHAR(30),source_channel VARCHAR(30),
      created_by_source_key VARCHAR(100),created_by_user_id INT,created_at DATETIME,updated_at DATETIME) ENGINE=InnoDB;
    CREATE TABLE communication_conversations(id INT PRIMARY KEY,agency_id INT,channel VARCHAR(30),subject VARCHAR(255),
      last_message_preview TEXT,owner_user_id INT,support_ticket_id INT UNIQUE) ENGINE=InnoDB;
    CREATE TABLE communication_links(id INT AUTO_INCREMENT PRIMARY KEY,conversation_id INT,entity_type VARCHAR(64),
      entity_id INT,label VARCHAR(255),UNIQUE KEY unique_link(conversation_id,entity_type,entity_id),
      FOREIGN KEY(conversation_id) REFERENCES communication_conversations(id)) ENGINE=InnoDB;
    CREATE TABLE user_communications(id INT PRIMARY KEY,agency_id INT,client_id INT,metadata JSON) ENGINE=InnoDB;
    CREATE TABLE cancellation_email_receipts(id INT PRIMARY KEY,agency_id INT,client_id INT,communication_id INT,
      token_hash CHAR(64) UNIQUE,expires_at DATETIME,delivery_status VARCHAR(30),confirmed_at DATETIME) ENGINE=InnoDB;
    INSERT INTO agencies VALUES(2,NULL,'agency'),(3,NULL,'agency'),(7,2,'school');
    INSERT INTO clients VALUES(9,2),(10,3);
  `);
}, 30000);
beforeEach(async () => {
  if (!enabled) return;
  await database.query(`
    DROP TRIGGER IF EXISTS synthetic_link_failure;
    DROP TRIGGER IF EXISTS synthetic_journal_failure;
    DELETE FROM communication_links; DELETE FROM communication_conversations; DELETE FROM support_tickets;
    DELETE FROM client_agency_assignments;
    DELETE FROM cancellation_email_receipts; DELETE FROM user_communications;
    INSERT INTO communication_conversations(id,agency_id,channel,subject,owner_user_id)
      VALUES(11,2,'sms','Synthetic request',8);
    INSERT INTO communication_links(conversation_id,entity_type,entity_id) VALUES(11,'school',7);
    INSERT INTO user_communications VALUES(51,2,9,JSON_OBJECT('unrelated','retained','cancellationReceiptId',30));
    INSERT INTO cancellation_email_receipts VALUES(30,2,9,51,REPEAT('a',64),DATE_ADD(UTC_TIMESTAMP(),INTERVAL 1 DAY),'sent',NULL);
  `);
});
afterAll(async () => {
  if (database) await database.end();
  if (admin) { await admin.query(`DROP DATABASE ${name}`); await admin.end(); }
});
const create = () => ensureConversationFollowupTicket(11, { userId: 8 }, { database });
const confirm = overrides => recordCancellationReceiptConfirmation({ database, receiptId: 30,
  agencyId: 2, clientId: 9, communicationId: 51, method: 'authenticated_email_reply', ...overrides });
const button = { tokenHash: 'a'.repeat(64), method: 'recipient_button', requireUnexpired: true };

it.skipIf(!enabled)('creates one intentional nonemail work record across concurrent requests and a replay', async () => {
  const results = await Promise.all(Array.from({ length: 5 }, create));
  expect(new Set(results.map(r => r.ticket.id)).size).toBe(1);
  expect(results.filter(r => r.created)).toHaveLength(1);
  expect(await create()).toMatchObject({ created: false, ticket: { id: results[0].ticket.id } });
  const [[counts]] = await database.query('SELECT COUNT(*) AS n FROM support_tickets');
  expect(Number(counts.n)).toBe(1);
  const [[conversation]] = await database.query('SELECT support_ticket_id,owner_user_id FROM communication_conversations WHERE id=11');
  expect(conversation).toEqual({ support_ticket_id: results[0].ticket.id, owner_user_id: 8 });
});

it.skipIf(!enabled)('rolls back the ticket insert on a real link-write failure, then retries once', async () => {
  await database.query(`CREATE TRIGGER synthetic_link_failure BEFORE INSERT ON communication_links FOR EACH ROW
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Synthetic link write failure'`);
  await expect(create()).rejects.toThrow('Synthetic link write failure');
  const [[counts]] = await database.query('SELECT COUNT(*) AS n FROM support_tickets');
  expect(Number(counts.n)).toBe(0);
  await database.query('DROP TRIGGER synthetic_link_failure');
  expect(await create()).toMatchObject({ created: true });
  expect(await create()).toMatchObject({ created: false });
});

it.skipIf(!enabled)('rejects an extra email ticket and preserves an existing legacy association', async () => {
  await database.execute("UPDATE communication_conversations SET channel='email' WHERE id=11");
  await expect(create()).rejects.toMatchObject({ status: 409 });
  await database.query(`INSERT INTO support_tickets(id,agency_id,source_channel,subject) VALUES(20,2,'app','Legacy related work');
    UPDATE communication_conversations SET support_ticket_id=20 WHERE id=11`);
  expect(await create()).toMatchObject({ created: false, relationship: 'related_followup', ticket: { id: 20 } });
  const [[counts]] = await database.query('SELECT COUNT(*) AS n FROM support_tickets');
  expect(Number(counts.n)).toBe(1);
});

it.skipIf(!enabled)('keeps one first-confirmation timestamp and method when button and email race', async () => {
  const results = await Promise.all([confirm(), confirm(button), confirm()]);
  expect(results.filter(r => r.confirmed && !r.alreadyConfirmed)).toHaveLength(1);
  const [[first]] = await database.query(`SELECT r.confirmed_at,uc.metadata FROM cancellation_email_receipts r
    JOIN user_communications uc ON uc.id=r.communication_id WHERE r.id=30`);
  expect(first.confirmed_at).toBeTruthy();
  expect(['recipient_button', 'authenticated_email_reply']).toContain(first.metadata.cancellationReceiptMethod);
  expect(first.metadata.cancellationReceiptConfirmedAt).toBe(first.confirmed_at.toISOString().replace('.000Z', 'Z'));
  await confirm(button);
  const [[after]] = await database.query(`SELECT r.confirmed_at,uc.metadata FROM cancellation_email_receipts r
    JOIN user_communications uc ON uc.id=r.communication_id WHERE r.id=30`);
  expect(after).toEqual(first);
});

it.skipIf(!enabled)('atomically rolls back receipt confirmation when its journal write fails', async () => {
  await database.query(`CREATE TRIGGER synthetic_journal_failure BEFORE UPDATE ON user_communications FOR EACH ROW
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Synthetic journal write failure'`);
  await expect(confirm()).rejects.toThrow('Synthetic journal write failure');
  const [[receipt]] = await database.query('SELECT confirmed_at FROM cancellation_email_receipts WHERE id=30');
  expect(receipt.confirmed_at).toBeNull();
  await database.query('DROP TRIGGER synthetic_journal_failure');
  expect(await confirm()).toEqual({ confirmed: true, alreadyConfirmed: false });
});

it.skipIf(!enabled)('preserves historical button provenance and does not invent missing historical metadata', async () => {
  await database.query(`UPDATE cancellation_email_receipts SET confirmed_at='2026-01-01 01:00:00' WHERE id=30;
    UPDATE user_communications SET metadata=JSON_OBJECT('cancellationReceiptConfirmedAt','2026-01-01T01:00:00Z',
      'cancellationReceiptMethod','recipient_button') WHERE id=51`);
  await confirm();
  const [[journal]] = await database.query('SELECT metadata FROM user_communications WHERE id=51');
  expect(journal.metadata).toEqual({ cancellationReceiptConfirmedAt: '2026-01-01T01:00:00Z', cancellationReceiptMethod: 'recipient_button' });
  await database.query('UPDATE user_communications SET metadata=JSON_OBJECT() WHERE id=51');
  await confirm();
  const [[missing]] = await database.query('SELECT metadata FROM user_communications WHERE id=51');
  expect(missing.metadata).toEqual({});
});

it.skipIf(!enabled)('serializes delivery callbacks with confirmation and refuses to move a receipt afterward', async () => {
  await database.query(`UPDATE cancellation_email_receipts SET delivery_status='pending' WHERE id=30;
    INSERT INTO user_communications VALUES(52,2,9,JSON_OBJECT())`);
  await Promise.all([
    recordCancellationReceiptDelivery({ database, receiptId: 30, status: 'sent', communicationId: 51 }),
    confirm()
  ]);
  // If confirmation was first it may correctly observe pending delivery; replay
  // after the accepted callback must establish exactly one first confirmation.
  await confirm();
  const [[first]] = await database.query('SELECT * FROM cancellation_email_receipts WHERE id=30');
  const [[journal]] = await database.query('SELECT metadata FROM user_communications WHERE id=51');
  await expect(recordCancellationReceiptDelivery({ database, receiptId: 30, status: 'sent', communicationId: 52 }))
    .rejects.toMatchObject({ status: 409 });
  await recordCancellationReceiptDelivery({ database, receiptId: 30, status: 'review', communicationId: 51 });
  const [[after]] = await database.query('SELECT * FROM cancellation_email_receipts WHERE id=30');
  const [[afterJournal]] = await database.query('SELECT metadata FROM user_communications WHERE id=51');
  expect(after).toEqual(first);
  expect(afterJournal).toEqual(journal);
});

it.skipIf(!enabled)('rolls back callback status when the scoped journal link fails', async () => {
  await database.query(`UPDATE cancellation_email_receipts SET delivery_status='pending' WHERE id=30;
    UPDATE user_communications SET metadata=JSON_OBJECT() WHERE id=51;
    CREATE TRIGGER synthetic_journal_failure BEFORE UPDATE ON user_communications FOR EACH ROW
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Synthetic callback journal failure'`);
  await expect(recordCancellationReceiptDelivery({ database, receiptId: 30, status: 'sent', communicationId: 51 }))
    .rejects.toThrow('Synthetic callback journal failure');
  const [[receipt]] = await database.query('SELECT delivery_status,confirmed_at FROM cancellation_email_receipts WHERE id=30');
  expect(receipt).toEqual({ delivery_status: 'pending', confirmed_at: null });
});

it.skipIf(!enabled).each([{ agency: 2, active: 1, allowed: true }, { agency: 2, active: 0, allowed: false },
  { agency: 3, active: 1, allowed: false }])('honors only an active client assignment in the conversation agency: %j', async row => {
  await database.execute('INSERT INTO client_agency_assignments VALUES(10,?,?)', [row.agency, row.active]);
  const result = ensureConversationFollowupTicket(11, { userId: 8, clientId: 10 }, { database });
  if (row.allowed) expect(await result).toMatchObject({ created: true, ticket: { agency_id: 2, client_id: 10 } });
  else {
    await expect(result).rejects.toMatchObject({ status: 400 });
    const [[counts]] = await database.query('SELECT COUNT(*) AS n FROM support_tickets');
    expect(Number(counts.n)).toBe(0);
  }
});
