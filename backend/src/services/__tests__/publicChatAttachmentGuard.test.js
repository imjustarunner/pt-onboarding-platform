import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../../config/database.js', () => ({ default: { execute: vi.fn() } }));
import pool from '../../config/database.js';
import { assertPublicChatAttachmentPathAllowed, legacyChatObjectAliases } from '../publicChatAttachmentGuard.service.js';
beforeEach(() => { vi.clearAllMocks(); pool.execute.mockResolvedValue([[]]); });
describe('generic upload boundary', () => {
  it.each(['/secure-messages/internal/41/7/a.bin', '/uploads/secure-messages/internal/41/7/a.bin', '/secure%2Dmessages%2Finternal%2F41%2F7%2Fa.bin'])('denies private chat namespaces before any public lookup: %s', async path => {
    await expect(assertPublicChatAttachmentPathAllowed(path)).rejects.toMatchObject({ status: 403 });
    expect(pool.execute).not.toHaveBeenCalled();
  });
  it('blocks old chat objects without blocking unrelated workout media', async () => {
    pool.execute.mockResolvedValueOnce([[{ id: 19 }]]);
    await expect(assertPublicChatAttachmentPathAllowed('/challenge_workouts/known.jpg')).rejects.toMatchObject({ status: 403 });
    const [sql, parameters] = pool.execute.mock.calls[0];
    expect(sql).toContain('communication_private_chat_objects');
    expect(sql).toContain('CAST(file_path AS BINARY)');
    expect(parameters[0]).toEqual(Buffer.from('challenge_workouts/known.jpg'));
    expect(parameters).toEqual(expect.arrayContaining(['challenge_workouts/known.jpg',
      'uploads/challenge_workouts/known.jpg', '/uploads/challenge_workouts/known.jpg',
      '/uploads/uploads/challenge_workouts/known.jpg']));
    await expect(assertPublicChatAttachmentPathAllowed('/challenge_workouts/workout.jpg')).resolves.toBeUndefined();
  });
  it('does not permit a public fallback when the legacy lookup fails', async () => {
    pool.execute.mockRejectedValueOnce(new Error('Database unavailable'));
    await expect(assertPublicChatAttachmentPathAllowed('/challenge_workouts/a.jpg')).rejects.toMatchObject({ status: 503 });
  });
  it('does not add database calls for ordinary unrelated public assets', async () => {
    await expect(assertPublicChatAttachmentPathAllowed('/icons/help.png')).resolves.toBeUndefined();
    expect(pool.execute).not.toHaveBeenCalled();
  });
  it('keeps a known legacy object private after its live message/attachment references disappear', async () => {
    const registry = new Set(['challenge_workouts/Retained.JPG']);
    let liveReference = true;
    pool.execute.mockImplementation(async (sql, parameters) => {
      const key = parameters[0].toString('utf8');
      return [(sql.includes('communication_private_chat_objects') && registry.has(key)) || liveReference
        ? [{ protected:1 }] : []];
    });
    await expect(assertPublicChatAttachmentPathAllowed('/challenge_workouts/Retained.JPG')).rejects.toMatchObject({ status:403 });
    liveReference = false; // Unsend's FK cascade does not remove the registry.
    await expect(assertPublicChatAttachmentPathAllowed('/uploads/uploads/challenge_workouts/Retained.JPG')).rejects.toMatchObject({ status:403 });
    await expect(assertPublicChatAttachmentPathAllowed('/challenge_workouts/retained.jpg')).resolves.toBeUndefined();
  });
  it('uses exact binary aliases in the current-reference fallback', async () => {
    const stored = '/uploads/uploads/challenge_workouts/Exact.JPG ';
    pool.execute.mockImplementation(async (sql, parameters) => {
      expect(sql).toContain('CAST(file_path AS BINARY)');
      const exactAliases = parameters.filter(Buffer.isBuffer).slice(1).map(value => value.toString('utf8'));
      return [exactAliases.includes(stored) ? [{ protected:1 }] : []];
    });
    await expect(assertPublicChatAttachmentPathAllowed('/challenge_workouts/Exact.JPG%20')).rejects.toMatchObject({ status:403 });
    await expect(assertPublicChatAttachmentPathAllowed('/challenge_workouts/Exact.JPG')).resolves.toBeUndefined();
    await expect(assertPublicChatAttachmentPathAllowed('/challenge_workouts/exact.jpg%20')).resolves.toBeUndefined();
  });
  it('fails closed when the durable registry is absent even if the current-reference fallback could run', async () => {
    pool.execute.mockRejectedValueOnce(Object.assign(new Error('Synthetic missing registry'), { code:'ER_NO_SUCH_TABLE' }));
    await expect(assertPublicChatAttachmentPathAllowed('/challenge_workouts/known.jpg')).rejects.toMatchObject({ status:503 });
    expect(pool.execute).toHaveBeenCalledTimes(1);
  });
  it('bounds upload aliases to the source column while preserving object-key case and trailing bytes', () => {
    const key = 'challenge_workouts/Case File.JPG ';
    const aliases = legacyChatObjectAliases(key);
    expect(aliases).toContain(key); expect(aliases).toContain(`/uploads/uploads/${key}`);
    expect(aliases.every(alias => [...alias].length <= 512)).toBe(true);
    expect(new Set(aliases).size).toBe(aliases.length);
    expect(legacyChatObjectAliases(`uploads/uploads/${key}`)).toEqual(aliases);
  });
  it.each(['/challenge_workouts/%2e%2e/secret', '/challenge_workouts/%ZZ', '/challenge_workouts/a%00.jpg'])('rejects malformed/traversal paths: %s', async path => {
    await expect(assertPublicChatAttachmentPathAllowed(path)).rejects.toMatchObject({ status: 404 });
  });
});
