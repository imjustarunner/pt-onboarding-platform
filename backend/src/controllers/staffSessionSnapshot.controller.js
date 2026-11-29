import pool from '../config/database.js';
import { isStaffAccount } from '../utils/staffEligibility.js';
import { loadStaffSessionSnapshot } from '../services/staffSessionSnapshot.service.js';

const validId = value => Number.isSafeInteger(Number(value)) && Number(value) > 0;
const fail = (status, message) => Object.assign(new Error(message), { status });

export async function readMySessionSnapshot({ userId, agencyId, weeksAgo, timeZone }, db = pool, load = loadStaffSessionSnapshot) {
  if (!validId(userId) || !validId(agencyId)) throw fail(400, 'Select a company to view your session snapshot.');
  const [[agency]] = await db.execute(`SELECT a.timezone FROM agencies a JOIN user_agencies ua ON ua.agency_id=a.id
    WHERE a.id=? AND ua.user_id=? AND COALESCE(a.is_active,1)=1 AND COALESCE(ua.is_active,1)=1 LIMIT 1`,
  [Number(agencyId), Number(userId)]);
  if (!agency) throw fail(403, 'Your account needs active access to this company.');
  return load({ userId: Number(userId), agencyId: Number(agencyId), weeksAgo, timeZone: timeZone || agency.timezone });
}

export async function readMobileSessionSnapshot(context, { weeksAgo, timeZone } = {}, db = pool, load = loadStaffSessionSnapshot) {
  if (context?.surface !== 'staff' || !isStaffAccount(context.user)) throw fail(403, 'The session snapshot is for staff accounts.');
  return readMySessionSnapshot({ userId: context.user.id, agencyId: context.workspace?.id, weeksAgo, timeZone }, db, load);
}

export async function getMySessionSnapshot(req, res, next) {
  try {
    const user = req.user;
    if (!isStaffAccount({ ...user, role: user?.platformRole || user?.role })) throw fail(403, 'The session snapshot is for staff accounts.');
    const agencyId = req.query.agencyId ?? user.scopedAgencyId ?? user.agencyId;
    if (user.scopedAgencyId && Number(agencyId) !== Number(user.scopedAgencyId)) throw fail(403, 'Select your current company.');
    const snapshot = await readMySessionSnapshot({
      userId: user.id, agencyId, weeksAgo: req.query.weeksAgo, timeZone: req.query.timeZone
    });
    res.set('Cache-Control', 'private, no-store').json(snapshot);
  } catch (error) {
    next(error);
  }
}
