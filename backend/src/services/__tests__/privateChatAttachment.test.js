import { afterEach, beforeEach, expect, it, vi } from 'vitest';
vi.mock('node:fs/promises', () => ({ default: { mkdir: vi.fn(), writeFile: vi.fn(), readFile: vi.fn() } }));
vi.mock('../storage.service.js', () => ({ default: { getGCSBucket: vi.fn(), readObjectBuffer: vi.fn() } }));
import fs from 'node:fs/promises';
import StorageService from '../storage.service.js';
import { savePrivateChatAttachment, readPrivateChatAttachment } from '../privateChatAttachment.service.js';
const bytes = Buffer.from('Synthetic image fixture');
beforeEach(() => { vi.clearAllMocks(); vi.stubEnv('PTONBOARDFILES', ''); });
afterEach(() => vi.unstubAllEnvs());
it('stores local uploads under a private thread/uploader path with restrictive modes', async () => {
  const saved = await savePrivateChatAttachment({ threadId: 41, userId: 7, buffer: bytes });
  expect(saved.relativePath).toMatch(/^secure-messages\/internal\/41\/7\/[a-f0-9]{48}\.bin$/);
  expect(fs.mkdir).toHaveBeenCalledWith(expect.stringContaining('/uploads/secure-messages/internal/41/7'), { recursive: true, mode: 0o700 });
  expect(fs.writeFile).toHaveBeenCalledWith(expect.stringContaining(saved.relativePath), bytes, { mode: 0o600, flag: 'wx' });
});
it('stores cloud uploads without public caching or a signed URL', async () => {
  vi.stubEnv('PTONBOARDFILES', 'synthetic-private-bucket');
  const save = vi.fn(), file = vi.fn(() => ({ save }));
  StorageService.getGCSBucket.mockResolvedValueOnce({ file });
  const saved = await savePrivateChatAttachment({ threadId: 41, userId: 7, buffer: bytes });
  expect(file).toHaveBeenCalledWith(`uploads/${saved.relativePath}`);
  expect(save).toHaveBeenCalledWith(bytes, expect.objectContaining({ contentType: 'application/octet-stream', metadata: { cacheControl: 'private, no-store' } }));
});
it('reads existing sent legacy objects without moving unrelated workout assets', async () => {
  vi.stubEnv('PTONBOARDFILES', 'synthetic-private-bucket');
  StorageService.readObjectBuffer.mockResolvedValue(bytes);
  await expect(readPrivateChatAttachment('/uploads/challenge_workouts/old.jpg')).resolves.toEqual(bytes);
  expect(StorageService.readObjectBuffer).toHaveBeenCalledWith('uploads/challenge_workouts/old.jpg');
  expect(fs.writeFile).not.toHaveBeenCalled();
});
it('refuses unrelated storage keys and invalid upload contexts', async () => {
  await expect(readPrivateChatAttachment('client-documents/document.pdf')).rejects.toMatchObject({ status: 404 });
  await expect(savePrivateChatAttachment({ threadId: -1, userId: 7, buffer: bytes })).rejects.toMatchObject({ status: 400 });
  expect(fs.readFile).not.toHaveBeenCalled(); expect(fs.writeFile).not.toHaveBeenCalled();
});
