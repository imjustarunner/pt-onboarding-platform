import multer from 'multer';
import { INTAKE_INSURANCE_PHOTO_FIELDS } from '../constants/intakeInsurancePhotos.js';
const parse = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024, files: INTAKE_INSURANCE_PHOTO_FIELDS.length } })
  .fields(INTAKE_INSURANCE_PHOTO_FIELDS.map(name => ({ name, maxCount: 1 })));
// The route validates the intake session before this parser handles any files.
export function intakeInsurancePhotoUpload(req, res, next) {
  parse(req, res, error => {
    if (!error) return next();
    if (!(error instanceof multer.MulterError)) return next(error);
    const tooLarge = error.code === 'LIMIT_FILE_SIZE';
    return res.status(tooLarge ? 413 : 400).json({ error: {
      code: tooLarge ? 'INSURANCE_PHOTO_TOO_LARGE' : 'INSURANCE_PHOTO_FIELDS_INVALID',
      message: tooLarge ? 'Use a file no larger than 20 MB.' : 'Upload one file per insurance card side or photo ID.'
    } });
  });
}
