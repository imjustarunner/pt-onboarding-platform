import { expect, it, vi } from 'vitest';
import { createDecipheriv } from 'node:crypto';
const db = vi.hoisted(() => ({ execute: vi.fn().mockResolvedValue([[]]) }));
vi.mock('../../config/database.js', () => ({ default: db }));
import ClientGuardianIntakeProfile from '../ClientGuardianIntakeProfile.model.js';
it('encrypts guardian contact details without changing the child’s birth date', async () => {
  vi.stubEnv('GUARDIAN_INTAKE_ENCRYPTION_KEY_BASE64', Buffer.alloc(32, 1).toString('base64'));
  try {
    await ClientGuardianIntakeProfile.upsertForClient({ clientId: 22, profile: { firstName: 'Pat', dateOfBirth: '1980-01-02' }, source: 'staff_contact_update' });
    expect(db.execute).toHaveBeenCalledTimes(2);
    expect(db.execute.mock.calls[0][0]).toContain('INSERT INTO client_guardian_intake_profiles');
    const [, ciphertextB64, ivB64, authTagB64] = db.execute.mock.calls[0][1];
    const ciphertext = Buffer.from(ciphertextB64, 'base64');
    const iv = Buffer.from(ivB64, 'base64');
    const authTag = Buffer.from(authTagB64, 'base64');
    expect(iv).toHaveLength(12);
    expect(authTag).toHaveLength(16);
    // Random base64 can contain a short name by chance. Authenticate and
    // decrypt the stored bytes to verify encryption and the original values.
    const decipher = createDecipheriv('aes-256-gcm', Buffer.alloc(32, 1), iv);
    decipher.setAuthTag(authTag);
    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    expect(ciphertext).not.toEqual(plaintext);
    expect(JSON.parse(plaintext.toString('utf8'))).toEqual({
      firstName: 'Pat', lastName: null, fullName: 'Pat', email: null,
      phone: null, relationship: null, dateOfBirth: '1980-01-02', primaryLanguage: null
    });
    expect(db.execute.mock.calls.some(([sql]) => /UPDATE clients/i.test(sql))).toBe(false);
  } finally { vi.unstubAllEnvs(); }
});
