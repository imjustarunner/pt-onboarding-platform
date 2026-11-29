import pool from '../config/database.js';
import { isStaffAccount } from '../utils/staffEligibility.js';
import { loadStaffSessionSnapshot } from '../services/staffSessionSnapshot.service.js';

const validId = value => Number.isSafeInteger(Number(value)) && Number(value) > 0;
const fail = (status, message) => Object.assign(new Error(message), { status });

export async function readMySessionSnapshot({
  userId, agencyId, selectedAgencyId = null, allowedAgencyIds = null, weeksAgo, timeZone
}, db = pool, load = loadStaffSessionSnapshot) {
  if (!validId(userId) || (selectedAgencyId !== null && !validId(selectedAgencyId))) {
    throw fail(400, 'Choose a valid agency for the session snapshot.');
  }
  // Use active employment memberships. Administrative visibility does not add
  // agencies to a personal activity report. A demo user's grant stays scoped.
  const [memberships] = await db.execute(`SELECT DISTINCT a.id, a.name, a.timezone
    FROM agencies a JOIN user_agencies ua ON ua.agency_id=a.id
    JOIN users u ON u.id=ua.user_id
    WHERE ua.user_id=? AND COALESCE(a.is_active,1)=1 AND COALESCE(a.is_archived,0)=0
      AND COALESCE(ua.is_active,1)=1 AND (COALESCE(u.is_demo,0)=0 OR a.id=?)
    ORDER BY a.name,a.id`, [Number(userId), Number(agencyId) || null]);
  const agencies = memberships.filter(agency => !allowedAgencyIds || allowedAgencyIds.includes(Number(agency.id)));
  const requested = selectedAgencyId === null ? null : Number(selectedAgencyId);
  const included = requested === null ? agencies : agencies.filter(agency => Number(agency.id) === requested);
  if (!included.length) throw fail(403, 'Your account needs active access to this agency.');
  const active = included.find(agency => Number(agency.id) === Number(agencyId)) || included[0];
  const snapshot = await load({
    userId: Number(userId), agencyIds: included.map(agency => Number(agency.id)), weeksAgo,
    timeZone: timeZone || active.timezone
  });
  return { ...snapshot, selectedAgencyId: requested, agencies: agencies.map(({ id, name }) => ({ id: Number(id), name })) };
}

export async function readMobileSessionSnapshot(context, { selectedAgencyId, weeksAgo, timeZone } = {}, db = pool, load = loadStaffSessionSnapshot) {
  if (context?.surface !== 'staff' || !isStaffAccount(context.user)) throw fail(403, 'The session snapshot is for staff accounts.');
  return readMySessionSnapshot({
    userId: context.user.id, agencyId: context.workspace?.id, selectedAgencyId, weeksAgo, timeZone,
    allowedAgencyIds: context.agencies.map(agency => Number(agency.id))
  }, db, load);
}

export async function getMySessionSnapshot(req, res, next) {
  try {
    const user = req.user;
    if (!isStaffAccount({ ...user, role: user?.platformRole || user?.role })) throw fail(403, 'The session snapshot is for staff accounts.');
    const agencyId = user.scopedAgencyId ?? user.agencyId;
    if (req.query.agencyId != null && user.scopedAgencyId && Number(req.query.agencyId) !== Number(user.scopedAgencyId)) {
      throw fail(403, 'Select your current agency.');
    }
    const isScopedSession = user.demoMode || user.testAccountSwitch || user.switchedFromUserId;
    const snapshot = await readMySessionSnapshot({
      userId: user.id, agencyId,
      selectedAgencyId: req.query.snapshotAgencyId ?? req.query.agencyId ?? null,
      allowedAgencyIds: isScopedSession ? [Number(req.authClaims?.agencyId ?? agencyId)] : null,
      weeksAgo: req.query.weeksAgo, timeZone: req.query.timeZone
    });
    res.set('Cache-Control', 'private, no-store').json(snapshot);
  } catch (error) {
    next(error);
  }
}
