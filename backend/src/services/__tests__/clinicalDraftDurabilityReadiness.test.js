import { describe, expect, it, vi } from 'vitest';
vi.mock('../../config/database.js', () => ({ default: { execute: vi.fn() } }));
vi.mock('../clinicalDraftRecovery.service.js', () => ({ recoveryReadiness: () => ({ enabled: false, configured: false }) }));
import { createClinicalDraftDurabilityReadiness } from '../clinicalDraftDurabilityReadiness.service.js';
import { isCoordinatorGatedMigration } from '../../utils/coordinatorMigrationPolicy.js';

describe('draft durability activation guard', () => {
  it('leaves both unconfigured features disabled without touching the database', async () => {
    const db = { execute: vi.fn() };
    const result = await createClinicalDraftDurabilityReadiness({ db, env: {}, configured: () => false })();
    expect(result).toMatchObject({ ready: true, history: { enabled: false }, device: { enabled: false } });
    expect(db.execute).not.toHaveBeenCalled();
  });
  it('blocks enabled history when its schema is absent', async () => {
    const result = await createClinicalDraftDurabilityReadiness({ db: { execute: async () => [[]] },
      env: { CLINICAL_DRAFT_HISTORY_ENABLED: 'true' }, configured: () => true })();
    expect(result).toMatchObject({ ready: false, history: { schemaReady: false, encryptionReady: true } });
  });
  it('blocks missing recovery keys and does not expose thrown key material', async () => {
    const result = await createClinicalDraftDurabilityReadiness({ env: { CLINICAL_DRAFT_RECOVERY_ENABLED: 'true' },
      recovery: () => { throw new Error('SYNTHETIC_PRIVATE_KEY_MATERIAL'); } })();
    expect(result).toMatchObject({ ready: false, device: { enabled: true, configured: false } });
    expect(JSON.stringify(result)).not.toContain('SYNTHETIC_PRIVATE_KEY_MATERIAL');
  });
  it('bounds unavailable storage checks without declaring readiness', async () => {
    const result = await createClinicalDraftDurabilityReadiness({ db: { execute: () => new Promise(() => {}) }, timeoutMs: 20,
      env: { CLINICAL_DRAFT_HISTORY_ENABLED: 'true' }, configured: () => true })();
    expect(result.ready).toBe(false);
  });
  it('keeps the new retention schema out of automatic startup migration replay', () => {
    expect(isCoordinatorGatedMigration('1946_clinical_draft_history.sql')).toBe(true);
    expect(isCoordinatorGatedMigration('1941_conversa_ticket_projection_work.sql')).toBe(true);
    expect(isCoordinatorGatedMigration('1940_conversa_send_intents.sql')).toBe(false);
  });
});
