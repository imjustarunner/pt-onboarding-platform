import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import pool from '../config/database.js';
import HiringInterview from '../models/HiringInterview.model.js';
import { requireHiringInterviewAccess } from '../services/hiringInterviewAccess.service.js';
import StorageService from '../services/storage.service.js';

const requestError = (status, message) => Object.assign(new Error(message), { status });

async function accessibleInterview(req) {
  const id = Number(req.params.id);
  const interview = Number.isSafeInteger(id) && id > 0 ? await HiringInterview.findById(id) : null;
  if (!interview) throw requestError(404, 'Interview not found.');
  await requireHiringInterviewAccess(req.user, interview);
  return interview;
}

export async function listInterviewPhotos(req, res, next) {
  try {
    const interview = await accessibleInterview(req);
    const [photos] = await pool.execute(`SELECT p.id, p.created_at AS createdAt,
      CONCAT_WS(' ', u.first_name, u.last_name) AS capturedBy
      FROM hiring_interview_photos p LEFT JOIN users u ON u.id=p.captured_by_user_id
      WHERE p.interview_id=? ORDER BY p.id DESC`, [interview.id]);
    res.set('Cache-Control', 'private, no-store').json({ data: photos });
  } catch (error) { next(error); }
}

export async function saveInterviewPhoto(req, res, next) {
  try {
    const interview = await accessibleInterview(req);
    if (!interview.provider_schedule_event_id || !['scheduled', 'in_progress'].includes(interview.status)) {
      throw requestError(409, 'This interview is closed for photos.');
    }
    if (!req.file?.buffer || req.file.mimetype !== 'image/jpeg') throw requestError(400, 'Capture a JPEG photo from your camera.');
    let photo;
    try {
      const input = sharp(req.file.buffer, { limitInputPixels: 4_000_000 });
      if ((await input.metadata()).format !== 'jpeg') throw new Error('Wrong image format');
      photo = await input.rotate().resize({ width: 960, height: 960, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
    } catch {
      throw requestError(400, 'This camera photo could not be read. Take a new photo and try again.');
    }

    const storageKey = `hiring_interview_photos/${interview.agency_id}/${interview.id}/${randomUUID()}.jpg`;
    await StorageService.writeObject(storageKey, photo, 'image/jpeg');
    try {
      // Match state again in the insert because the interview may close during the upload.
      const [saved] = await pool.execute(`INSERT INTO hiring_interview_photos (interview_id,captured_by_user_id,storage_key)
        SELECT id,?,? FROM hiring_interviews WHERE id=? AND status IN ('scheduled','in_progress')`,
      [req.user.id, storageKey, interview.id]);
      if (!saved.affectedRows) throw requestError(409, 'This interview is closed for photos.');
      res.status(201).json({ data: { id: saved.insertId } });
    } catch (error) {
      await StorageService.deleteObject(storageKey).catch(() => {});
      throw error;
    }
  } catch (error) { next(error); }
}

export async function viewInterviewPhoto(req, res, next) {
  try {
    const interview = await accessibleInterview(req);
    const photoId = Number(req.params.photoId);
    if (!Number.isSafeInteger(photoId) || photoId < 1) throw requestError(404, 'Interview photo not found.');
    const [[photo]] = await pool.execute(
      'SELECT storage_key FROM hiring_interview_photos WHERE id=? AND interview_id=?', [photoId, interview.id]);
    if (!photo) throw requestError(404, 'Interview photo not found.');
    const image = await StorageService.readObject(photo.storage_key);
    res.set({
      'Cache-Control': 'private, no-store',
      'Content-Type': 'image/jpeg',
      'X-Content-Type-Options': 'nosniff'
    }).send(image);
  } catch (error) { next(error); }
}
