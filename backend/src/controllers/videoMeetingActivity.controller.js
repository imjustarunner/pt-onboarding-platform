import { canJoinAgencyOpenTeamMeeting, canJoinTeamMeeting, canJoinSupervision } from '../services/meetingJoinPolicy.service.js';
import { requirePersonalSupervisionInvitation, hasActiveMeetingMembership } from '../services/meetingJoinPolicy.service.js';
/**
 * Video meeting activity: chat, polls, Q&A.
 * Persists messages for meeting owners to access later.
 */

import pool from '../config/database.js';
import HiringInterview from '../models/HiringInterview.model.js';
import { canAccessHiringInterview } from '../services/hiringInterviewAccess.service.js';
import User from '../models/User.model.js';
import SupervisionSession from '../models/SupervisionSession.model.js';
import ProviderScheduleEvent from '../models/ProviderScheduleEvent.model.js';
import VideoMeetingActivity from '../models/VideoMeetingActivity.model.js';

async function isSupervisionPresenter(sessionId, userId) {
  const sid = Number(sessionId || 0);
  const uid = Number(userId || 0);
  if (!sid || !uid) return false;
  try {
    const [rows] = await pool.execute(
      `SELECT 1 FROM supervision_session_presenters WHERE session_id = ? AND user_id = ? LIMIT 1`,
      [sid, uid]
    );
    return !!rows?.length;
  } catch {
    return false;
  }
}

/** Supervisor, co-facilitator, presenter, or agency admin staff — not general attendees. */
async function canFacilitateSupervisionSession(req, session) {
  const actorId = Number(req.user?.id || 0);
  if (!actorId || !session) return false;
  if (!await hasActiveMeetingMembership(session?.agency_id, actorId)) return false;
  if (actorId === Number(session.supervisor_user_id || 0)) return true;
  if (actorId === Number(session.co_facilitator_user_id || 0)) return true;
  if (await isSupervisionPresenter(session.id, actorId)) return true;
  const actorAgencies = await User.getAgencies(actorId);
  const inAgency = (actorAgencies || []).some((a) => Number(a?.id) === Number(session?.agency_id || 0));
  if (!inAgency) return false;
  const role = String(req.user?.role || '').toLowerCase();
  return ['super_admin', 'admin', 'support', 'staff', 'clinical_practice_assistant', 'provider_plus'].includes(role);
}

async function canAccessSupervisionActivity(req, session) {
  const actorId = Number(req.user?.id || 0);
  if (!actorId) return false;
  if (!await hasActiveMeetingMembership(session?.agency_id, actorId)) return false;
  const sid = Number(session?.id || 0);
  const supervisorId = Number(session?.supervisor_user_id || 0);
  const superviseeId = Number(session?.supervisee_user_id || 0);
  const coFacilitatorId = Number(session?.co_facilitator_user_id || 0);
  if (actorId === supervisorId || actorId === superviseeId || actorId === coFacilitatorId) return true;
  if (await isSupervisionPresenter(sid, actorId)) return true;
  const [attendee] = await pool.execute(
    `SELECT 1 FROM supervision_session_attendees WHERE session_id = ? AND user_id = ? AND status NOT IN ('DECLINED','REMOVED','CANCELLED','WITHDRAWN') LIMIT 1`,
    [sid, actorId]
  );
  if (attendee?.length) return true;
  const actorAgencies = await User.getAgencies(actorId);
  const inAgency = (actorAgencies || []).some((a) => Number(a?.id) === Number(session?.agency_id || 0));
  if (!inAgency) return false;
  const role = String(req.user?.role || '').toLowerCase();
  return ['super_admin', 'admin', 'support', 'staff', 'clinical_practice_assistant', 'provider_plus'].includes(role);
}

async function canAccessTeamMeetingActivity(req, event) {
  if (String(event?.meeting_subtype) === 'interview') {
    return canAccessHiringInterview(req.user, await HiringInterview.findByScheduleEventId(event.id));
  }
  const actorId = Number(req.user?.id || 0);
  if (!actorId) return false;
  if (!await hasActiveMeetingMembership(event?.agency_id, actorId)) return false;
  const providerId = Number(event?.provider_id || 0);
  if (actorId === providerId) return true;
  const [attendee] = await pool.execute(
    `SELECT 1 FROM provider_schedule_event_attendees WHERE event_id = ? AND user_id = ? LIMIT 1`,
    [event.id, actorId]
  );
  if (attendee?.length) return true;
  if (await canJoinAgencyOpenTeamMeeting(event, actorId)) {
    const [admitted] = await pool.execute(
      'SELECT 1 FROM provider_schedule_event_video_admissions WHERE event_id=? AND user_id=? LIMIT 1',
      [event.id, actorId]
    );
    if (admitted.length) return true;
  }
  const actorAgencies = await User.getAgencies(actorId);
  const inAgency = (actorAgencies || []).some((a) => Number(a?.id) === Number(event?.agency_id || 0));
  if (!inAgency) return false;
  const role = String(req.user?.role || '').toLowerCase();
  return [
    'super_admin',
    'admin',
    'support',
    'staff',
    'clinical_practice_assistant',
    'provider_plus',
    'schedule_manager',
    'assistant_admin'
  ].includes(role);
}

/** Host or non-provider staff can create polls / answer Q&A. Providers vote/chat/ask only. */
const TEAM_MEETING_POLL_CREATE_ROLES = new Set([
  'super_admin',
  'superadmin',
  'admin',
  'support',
  'staff',
  'clinical_practice_assistant',
  'schedule_manager',
  'assistant_admin'
]);

function canCreateTeamMeetingPoll(req, event) {
  const actorId = Number(req.user?.id || 0);
  if (!actorId) return false;
  if (actorId === Number(event?.provider_id || 0)) return true;
  const role = String(req.user?.role || '').toLowerCase().trim();
  if (role === 'provider' || role === 'provider_plus') return false;
  return TEAM_MEETING_POLL_CREATE_ROLES.has(role);
}

async function parseUserIdFromIdentity(identity) {
  const m = String(identity || '').match(/^user-(\d+)$/);
  return m ? parseInt(m[1], 10) : null;
}

function displayNameFromUser(user) {
  if (!user) return '';
  const name = `${user.first_name || user.firstName || ''} ${user.last_name || user.lastName || ''}`.trim();
  return name || user.email || '';
}

/** Enrich activity payloads with authorName when missing (for live chat UI). */
async function withAuthorNames(activityList) {
  const list = Array.isArray(activityList) ? activityList : [];
  const needIds = new Set();
  for (const a of list) {
    if (a?.payload?.authorName) continue;
    const uid = Number(a?.userId || 0) || (await parseUserIdFromIdentity(a?.participantIdentity));
    if (uid) needIds.add(uid);
  }
  const nameById = new Map();
  for (const uid of needIds) {
    try {
      // eslint-disable-next-line no-await-in-loop
      const u = await User.findById(uid);
      const n = displayNameFromUser(u);
      if (n) nameById.set(uid, n);
    } catch { /* ignore */ }
  }
  return list.map((a) => {
    if (a?.payload?.authorName) return a;
    const uid = Number(a?.userId || 0) || Number(String(a?.participantIdentity || '').match(/^user-(\d+)$/)?.[1] || 0);
    const authorName = uid ? nameById.get(uid) : '';
    if (!authorName) return a;
    return {
      ...a,
      payload: { ...(a.payload || {}), authorName }
    };
  });
}

/**
 * POST /api/supervision/sessions/:id/activity - add chat/poll/Q&A
 */
export const postSupervisionActivity = async (req, res, next) => {
  try {
    const sessionId = parseInt(req.params.id, 10);
    if (!sessionId) return res.status(400).json({ error: { message: 'Invalid session id' } });

    const session = await SupervisionSession.findById(sessionId);
    if (!session) return res.status(404).json({ error: { message: 'Session not found' } });

    const ok = await canAccessSupervisionActivity(req, session);
    if (!ok) return res.status(403).json({ error: { message: 'Access denied' } });

    const { activityType, payload, recipientUserId: recipientRaw } = req.body || {};
    const recipientUserId = recipientRaw == null ? null : Number(recipientRaw);
    const type = String(activityType || 'chat').toLowerCase();
    const identity = String(req.user?.id ? `user-${req.user.id}` : req.body?.participantIdentity || '').trim();
    if (!identity) return res.status(400).json({ error: { message: 'Invalid participant identity' } });

    if (['poll', 'answer'].includes(type) && !(await canFacilitateSupervisionSession(req, session))) {
      return res.status(403).json({
        error: { message: 'Only the facilitator can create polls or post official answers.' }
      });
    }

    if (recipientRaw != null && (type !== 'chat' || !Number.isSafeInteger(recipientUserId) || recipientUserId < 1 || (!await canJoinSupervision(session,req.user.id) || !await canJoinSupervision(session,recipientUserId)))) return res.status(400).json({error:{message:'Choose an invited participant for a private chat message.'}});
    const id = await VideoMeetingActivity.create({
      sessionId,
      eventId: null,
      userId: await parseUserIdFromIdentity(identity) || req.user?.id,
      participantIdentity: identity,
      recipientUserId,
      activityType: type,
      payload: payload || {}
    });

    res.status(201).json({ ok: true, id });
  } catch (e) {
    next(e);
  }
};

/**
 * Public guest activity list via opaque join token.
 * GET /api/supervision/guest-activity/:joinToken
 */
// Anonymous supervision joins were replaced by account-bound personal invitations.
export const getSupervisionGuestActivity = requirePersonalSupervisionInvitation;

/**
 * Public guest Q&A / activity post via opaque join token.
 * POST /api/supervision/guest-activity/:joinToken
 */
// Anonymous supervision joins were replaced by account-bound personal invitations.
export const postSupervisionGuestActivity = requirePersonalSupervisionInvitation;

/**
 * GET /api/supervision/sessions/:id/activity - list activity (for owner)
 */
export const getSupervisionActivity = async (req, res, next) => {
  try {
    const sessionId = parseInt(req.params.id, 10);
    if (!sessionId) return res.status(400).json({ error: { message: 'Invalid session id' } });

    const session = await SupervisionSession.findById(sessionId);
    if (!session) return res.status(404).json({ error: { message: 'Session not found' } });

    const ok = await canAccessSupervisionActivity(req, session);
    if (!ok) return res.status(403).json({ error: { message: 'Access denied' } });

    const limit = parseInt(req.query?.limit, 10) || 500;
    let activity = [];
    try {
      activity = await VideoMeetingActivity.list({ sessionId, limit: Math.min(limit, 1000), viewerUserId: req.user.id });
    } catch (e) {
      if (e?.code === 'ER_NO_SUCH_TABLE') return res.json({ ok: true, activity: [] });
      console.warn('[getSupervisionActivity] Failed to list activity:', e?.message);
      return res.json({ ok: true, activity: [] });
    }

    res.json({ ok: true, activity: await withAuthorNames(activity) });
  } catch (e) {
    next(e);
  }
};

/**
 * POST /api/team-meetings/:eventId/activity - add chat/poll/Q&A
 */
export const postTeamMeetingActivity = async (req, res, next) => {
  try {
    const eventId = parseInt(req.params.eventId, 10);
    if (!eventId) return res.status(400).json({ error: { message: 'Invalid event id' } });

    const event = await ProviderScheduleEvent.findById(eventId);
    if (!event) return res.status(404).json({ error: { message: 'Event not found' } });

    const ok = await canAccessTeamMeetingActivity(req, event);
    if (!ok) return res.status(403).json({ error: { message: 'Access denied' } });

    const { activityType, payload, recipientUserId: recipientRaw } = req.body || {};
    const recipientUserId = recipientRaw == null ? null : Number(recipientRaw);
    const type = String(activityType || 'chat').toLowerCase();
    const identity = String(req.user?.id ? `user-${req.user.id}` : req.body?.participantIdentity || '').trim();
    if (!identity) return res.status(400).json({ error: { message: 'Invalid participant identity' } });

    if (type === 'poll' && !canCreateTeamMeetingPoll(req, event)) {
      return res.status(403).json({
        error: { message: 'Only the host or non-provider staff can create polls.' }
      });
    }

    if (recipientRaw != null && (type !== 'chat' || !Number.isSafeInteger(recipientUserId) || recipientUserId < 1 || (!await canJoinTeamMeeting(event,req.user.id) || !await canJoinTeamMeeting(event,recipientUserId)))) return res.status(400).json({error:{message:'Choose an invited participant for a private chat message.'}});
    const id = await VideoMeetingActivity.create({
      sessionId: null,
      eventId,
      userId: await parseUserIdFromIdentity(identity) || req.user?.id,
      participantIdentity: identity,
      recipientUserId,
      activityType: type,
      payload: payload || {}
    });

    res.status(201).json({ ok: true, id });
  } catch (e) {
    next(e);
  }
};

/**
 * GET /api/team-meetings/:eventId/activity - list activity (for owner)
 */
export const getTeamMeetingActivity = async (req, res, next) => {
  try {
    const eventId = parseInt(req.params.eventId, 10);
    if (!eventId) return res.status(400).json({ error: { message: 'Invalid event id' } });

    const event = await ProviderScheduleEvent.findById(eventId);
    if (!event) return res.status(404).json({ error: { message: 'Event not found' } });

    const ok = await canAccessTeamMeetingActivity(req, event);
    if (!ok) return res.status(403).json({ error: { message: 'Access denied' } });

    const limit = parseInt(req.query?.limit, 10) || 500;
    let activity = [];
    try {
      activity = await VideoMeetingActivity.list({ eventId, limit: Math.min(limit, 1000), viewerUserId: req.user.id });
    } catch (e) {
      if (e?.code === 'ER_NO_SUCH_TABLE') return res.json({ ok: true, activity: [] });
      console.warn('[getTeamMeetingActivity] Failed to list activity:', e?.message);
      return res.json({ ok: true, activity: [] });
    }

    res.json({ ok: true, activity: await withAuthorNames(activity) });
  } catch (e) {
    next(e);
  }
};
