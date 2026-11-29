import express from 'express';
import { getFocusMusicCatalog, resolveFocusMusicFile } from '../services/focusMusic.service.js';
import { isFocusMusicEnabledForAgency } from '../controllers/focusMusic.controller.js';
const router = express.Router();
router.use(async (req, res, next) => {
  try {
    res.set('Cache-Control', 'private, no-store');
    const agencyId = req.tutoringContext?.appointment?.agencyId;
    if (!agencyId || !(await isFocusMusicEnabledForAgency(agencyId)))
      return res
        .status(403)
        .json({ error: { message: 'Focus Music is unavailable for this organization.' } });
    next();
  } catch (e) {
    next(e);
  }
});
router.get('/catalog', async (req, res, next) => {
  try {
    res.json({
      tracks: (await getFocusMusicCatalog()).map(({ id, title, artist }) => ({ id, title, artist })),
    });
  } catch (e) {
    next(e);
  }
});
router.get('/stream/:id', async (req, res, next) => {
  try {
    const file = await resolveFocusMusicFile(req.params.id);
    if (!file) return res.sendStatus(404);
    res.type('audio/mpeg').sendFile(file.fullPath, { cacheControl: false }, (e) => {
      if (e) next(e);
    });
  } catch (e) {
    next(e);
  }
});
export default router;
