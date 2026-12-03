import { beforeEach, expect, it, vi } from 'vitest';
import sharp from 'sharp';

const fake = vi.hoisted(() => ({
  interview: vi.fn(), access: vi.fn(), execute: vi.fn(), write: vi.fn(), read: vi.fn(), delete: vi.fn()
}));
vi.mock('../../config/database.js', () => ({ default: { execute: fake.execute } }));
vi.mock('../../models/HiringInterview.model.js', () => ({ default: { findById: fake.interview } }));
vi.mock('../../services/hiringInterviewAccess.service.js', () => ({ requireHiringInterviewAccess: fake.access }));
vi.mock('../../services/storage.service.js', () => ({
  default: { writeObject: fake.write, readObject: fake.read, deleteObject: fake.delete }
}));

import { listInterviewPhotos, saveInterviewPhoto, viewInterviewPhoto } from '../hiringInterviewPhoto.controller.js';

const interview = { id: 7, agency_id: 8, status: 'in_progress', provider_schedule_event_id: 3 };
const user = { id: 21 };
const request = { user, params: { id: '7', photoId: '45' } };
const response = () => ({
  status: vi.fn().mockReturnThis(), set: vi.fn().mockReturnThis(), send: vi.fn(), json: vi.fn()
});

beforeEach(() => {
  vi.resetAllMocks();
  fake.interview.mockResolvedValue(interview);
  fake.access.mockResolvedValue();
});

it('requires the existing interview access check before listing, viewing or saving photos', async () => {
  const denied = Object.assign(new Error('Forbidden'), { status: 403 });
  fake.access.mockRejectedValue(denied);
  for (const handler of [listInterviewPhotos, saveInterviewPhoto, viewInterviewPhoto]) {
    const next = vi.fn();
    await handler(request, response(), next);
    expect(next).toHaveBeenCalledWith(denied);
  }
  expect(fake.access).toHaveBeenCalledWith(user, interview);
  expect(fake.execute).not.toHaveBeenCalled();
  expect(fake.read).not.toHaveBeenCalled();
  expect(fake.write).not.toHaveBeenCalled();
});

it('records the authenticated interviewer and stores a bounded JPEG in private storage', async () => {
  const buffer = await sharp({ create: { width: 1000, height: 800, channels: 3, background: 'green' } }).jpeg().toBuffer();
  fake.execute.mockResolvedValue([{ affectedRows: 1, insertId: 45 }]);
  const res = response();
  await saveInterviewPhoto({ ...request, file: { mimetype: 'image/jpeg', buffer } }, res, vi.fn());
  const [key, bytes, mime] = fake.write.mock.calls[0];
  expect(key).toMatch(/^hiring_interview_photos\/8\/7\/[a-f0-9-]+\.jpg$/);
  expect(mime).toBe('image/jpeg');
  expect(await sharp(bytes).metadata()).toMatchObject({ width: 960, height: 768, format: 'jpeg' });
  expect(fake.execute).toHaveBeenCalledWith(expect.stringContaining("status IN ('scheduled','in_progress')"), [user.id, key, 7]);
  expect(res.status).toHaveBeenCalledWith(201);
  expect(res.json).toHaveBeenCalledWith({ data: { id: 45 } });
});

it('removes a newly uploaded object if the interview closes before the record can be saved', async () => {
  const buffer = await sharp({ create: { width: 40, height: 40, channels: 3, background: 'blue' } }).jpeg().toBuffer();
  fake.delete.mockResolvedValue();
  fake.execute.mockResolvedValue([{ affectedRows: 0 }]);
  const next = vi.fn();
  await saveInterviewPhoto({ ...request, file: { mimetype: 'image/jpeg', buffer } }, response(), next);
  expect(fake.delete).toHaveBeenCalledWith(fake.write.mock.calls[0][0]);
  expect(next).toHaveBeenCalledWith(expect.objectContaining({ status: 409 }));
});

it('scopes the image ID to the parent interview and never exposes the object key to the browser', async () => {
  fake.execute.mockResolvedValueOnce([[]]);
  const missing = vi.fn();
  await viewInterviewPhoto(request, response(), missing);
  expect(fake.execute).toHaveBeenCalledWith(expect.stringContaining('id=? AND interview_id=?'), [45, 7]);
  expect(missing).toHaveBeenCalledWith(expect.objectContaining({ status: 404 }));
  expect(fake.read).not.toHaveBeenCalled();

  const image = Buffer.from('test image');
  fake.execute.mockResolvedValueOnce([[{ storage_key: 'private test path' }]]);
  fake.read.mockResolvedValue(image);
  const res = response();
  await viewInterviewPhoto(request, res, vi.fn());
  expect(res.set).toHaveBeenCalledWith(expect.objectContaining({ 'Cache-Control': 'private, no-store', 'Content-Type': 'image/jpeg' }));
  expect(res.send).toHaveBeenCalledWith(image);
});

it('rejects malformed image bytes even when labeled as a JPEG', async () => {
  const next = vi.fn();
  await saveInterviewPhoto({ ...request, file: { mimetype: 'image/jpeg', buffer: Buffer.from('<html>') } }, response(), next);
  expect(next).toHaveBeenCalledWith(expect.objectContaining({ status: 400 }));
  expect(fake.write).not.toHaveBeenCalled();
});
