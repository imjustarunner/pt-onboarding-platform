import { describe, it, expect, vi } from 'vitest';
import {
  verifyAgency450SyntheticHygiene,
  provisionQaAuditorAccount,
  revokeQaAuditorAccount
} from '../qaAuditorAdmin.service.js';

describe('QA Auditor administration & Agency 450 synthetic hygiene', () => {
  it('passes Agency 450 synthetic hygiene when syntheticOnly=true and zero contamination counts', async () => {
    const db = {
      execute: vi.fn(async (sql) => {
        if (sql.includes('FROM agencies WHERE id = ?')) {
          return [[{
            id: 450,
            name: 'AuricWell QA Demo',
            slug: 'auricwell-qa-demo',
            is_active: 1,
            is_archived: 0,
            feature_flags: { qaSandbox: { syntheticOnly: true } }
          }]];
        }
        return [[{ cnt: 0 }]];
      })
    };

    const report = await verifyAgency450SyntheticHygiene(db);
    expect(report.verified).toBe(true);
    expect(report.clean).toBe(true);
    expect(report.checks).toHaveLength(8);
    expect(report.checks.every((c) => c.passed)).toBe(true);
  });

  it('fails Agency 450 hygiene if real staff are members of Agency 450', async () => {
    const db = {
      execute: vi.fn(async (sql) => {
        if (sql.includes('FROM agencies WHERE id = ?')) {
          return [[{
            id: 450,
            name: 'AuricWell QA Demo',
            slug: 'auricwell-qa-demo',
            is_active: 1,
            is_archived: 0,
            feature_flags: { qaSandbox: { syntheticOnly: true } }
          }]];
        }
        if (sql.includes('COALESCE(u.is_demo, 0) = 0') && sql.includes('FROM user_agencies')) {
          return [[{ cnt: 2 }]];
        }
        return [[{ cnt: 0 }]];
      })
    };

    const report = await verifyAgency450SyntheticHygiene(db);
    expect(report.verified).toBe(true);
    expect(report.clean).toBe(false);
    expect(report.checks.find((c) => c.key === 'no_real_staff_in_agency_450').passed).toBe(false);
  });

  it('rejects provisioning for any agency other than 450', async () => {
    await expect(
      provisionQaAuditorAccount({
        actorUserId: 1,
        email: 'auditor@example.com',
        firstName: 'External',
        lastName: 'QA',
        agencyId: 2
      })
    ).rejects.toMatchObject({ status: 400, code: 'QA_AUDITOR_AGENCY_MISMATCH' });
  });

  it('revokes QA Auditor immediately and deactivates the user record in one transaction', async () => {
    const executed = [];
    const conn = {
      beginTransaction: vi.fn(async () => {}),
      commit: vi.fn(async () => {}),
      rollback: vi.fn(async () => {}),
      release: vi.fn(),
      execute: vi.fn(async (sql, params) => {
        executed.push({ sql, params });
        if (sql.includes('SELECT * FROM qa_auditor_accounts WHERE id = ? FOR UPDATE')) {
          return [[{ id: 10, user_id: 9001, agency_id: 450, status: 'active' }]];
        }
        return [{ affectedRows: 1 }];
      })
    };
    const dbPool = {
      getConnection: vi.fn(async () => conn),
      execute: vi.fn(async () => [[{
        id: 10,
        user_id: 9001,
        agency_id: 450,
        status: 'revoked',
        allowed_scopes_json: '{"clinical":true}',
        email: 'auditor@example.com',
        first_name: 'External',
        last_name: 'QA',
        user_is_active: 0,
        user_is_archived: 0,
        revoked_at: '2026-12-12T08:00:00.000Z',
        revoke_reason: 'Test revocation'
      }]])
    };

    const result = await revokeQaAuditorAccount({ actorUserId: 1, accountId: 10, reason: 'Test revocation' }, dbPool);
    expect(conn.commit).toHaveBeenCalledTimes(1);
    expect(executed.some((e) => e.sql.includes("SET status = 'revoked'"))).toBe(true);
    expect(executed.some((e) => e.sql.includes('UPDATE users SET is_active = 0'))).toBe(true);
    expect(result.status).toBe('revoked');
    expect(result.effectiveActive).toBe(false);
  });
});
