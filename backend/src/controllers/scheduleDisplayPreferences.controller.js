import {readScheduleDisplayPreferences,saveScheduleDisplayPreferences} from '../services/scheduleDisplayPreferences.service.js';
export async function getScheduleDisplayPreferences(req,res,next) {
  try {
    res.set('Cache-Control','no-store');
    res.json(await readScheduleDisplayPreferences(req.user,req.params.userId));
  } catch(error) { next(error); }
}
export async function putScheduleDisplayPreferences(req,res,next) {
  try {
    res.json(await saveScheduleDisplayPreferences(req.user,req.params.userId,req.body));
  } catch(error) { next(error); }
}
