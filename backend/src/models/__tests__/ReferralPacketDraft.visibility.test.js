import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ db: null }));
vi.mock('../../config/database.js', () => ({ default: {
  execute: async (sql, params) => [state.db.prepare(sql).all(...params)],
  // Only translate MySQL's display-name function; execute the actual filters,
  // joins, counts and pagination against synthetic relational data.
  query: async (sql, params) => [state.db.prepare(sql.replace(
    "CONCAT_WS(' ', u.first_name, u.last_name)", "(u.first_name || ' ' || u.last_name)"
  )).all(...params)]
} }));
import ReferralPacketDraft from '../ReferralPacketDraft.model.js';

beforeEach(() => {
  state.db = new DatabaseSync(':memory:');
  state.db.exec(`
    CREATE TABLE referral_packet_upload_drafts (
      id INTEGER, organization_id INTEGER, agency_id INTEGER, uploaded_by_user_id INTEGER,
      phi_document_id INTEGER, submission_date TEXT, upload_note TEXT, first_name TEXT,
      last_name TEXT, initials TEXT, status TEXT, created_client_id INTEGER, created_at TEXT
    );
    CREATE TABLE agencies (id INTEGER, name TEXT, slug TEXT);
    CREATE TABLE users (id INTEGER, first_name TEXT, last_name TEXT);
    CREATE TABLE client_phi_documents (id INTEGER, scan_status TEXT, removed_at TEXT);
    INSERT INTO agencies VALUES (10, 'Synthetic school', 'synthetic-school');
    INSERT INTO users VALUES (7, 'Synthetic', 'Uploader');
    INSERT INTO client_phi_documents VALUES (20, 'clean', NULL);
    INSERT INTO referral_packet_upload_drafts (id,organization_id,agency_id,uploaded_by_user_id,phi_document_id,status,created_client_id,created_at)
      VALUES (1,10,2,7,20,'draft',NULL,'2026-12-01'),
             (2,10,2,7,20,'failed',NULL,'2026-12-02'),
             (3,10,2,7,20,'submitting',NULL,'2026-12-03'),
             (4,10,2,7,20,'failed',900,'2026-12-04'),
             (5,10,2,7,20,'submitted',901,'2026-12-05'),
             (6,10,3,8,20,'failed',902,'2026-12-06');
  `);
});
afterEach(() => state.db.close());

it('keeps a failed packet visible to agency reviewers after a client was created', async () => {
  const result = await ReferralPacketDraft.listOpen({ agencyIds: [2], includeLinked: true });
  expect(result.total).toBe(4);
  expect(result.drafts.map(d => d.id)).toEqual([4, 3, 2, 1]);
  expect(result.drafts[0]).toMatchObject({ id: 4, created_client_id: 900, status: 'failed' });
});

it('counts the same review cases for the dashboard without fetching document details', async () => {
  expect(await ReferralPacketDraft.listOpen({ agencyIds: [2], includeLinked: true, countOnly: true }))
    .toEqual({ drafts: [], total: 4 });
});

it('retains the uploader resume boundary and excludes other uploaders and linked clients', async () => {
  const result = await ReferralPacketDraft.listOpen({ agencyIds: [2], organizationId: 10, uploadedByUserId: 7 });
  expect(result.drafts.map(d => d.id)).toEqual([3, 2, 1]);
});

it('keeps pagination and empty agency authorization scoped', async () => {
  const result = await ReferralPacketDraft.listOpen({ agencyIds: [2], includeLinked: true, limit: 1, offset: 1 });
  expect(result.total).toBe(4);
  expect(result.drafts.map(d => d.id)).toEqual([3]);
  expect(await ReferralPacketDraft.listOpen({ agencyIds: [], includeLinked: true })).toEqual({ drafts: [], total: 0 });
});
