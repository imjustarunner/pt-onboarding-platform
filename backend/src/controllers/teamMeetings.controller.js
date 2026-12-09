import { isAgencyOpenTeamMeeting, meetingRsvpEnabled } from '../services/meetingSettingsPolicy.js';
import { dialInConfigured } from '../services/meetingDialInPolicy.js';
import { meetingAgencyBrand } from '../services/meetingAgencyBrand.service.js';
import { teamMeetingRoomCapabilities } from '../services/teamMeetingRoomCapabilities.service.js';
import { createOrGetMeetingRoom } from '../services/video.service.js';
import { parseUtcDate } from '../utils/officeEventDateTime.util.js';
import { isJacquelyneHuddle, JACQUELYNE_TIME_START } from '../utils/jacquelyneTimePolicy.js';
import { utcDateToZonedYmd } from '../utils/zonedWallTime.util.js';
import { teamMeetingSpeakerNames } from '../services/meetingSpeakerNames.service.js';
import { teamMeetingGuestLinkStatus } from '../services/teamMeetingGuestLink.service.js';
import { notifyAddedTeamMeetingAttendee } from '../services/teamMeetingAddedNotification.service.js';
import { enableMeetingContentSettings } from '../services/meetingContentSettings.service.js';
import { canViewDeclinedMeetingParticipants, visibleMeetingRsvpParticipants } from '../services/meetingRsvpVisibility.js';
import { isTrainingProctor } from '../services/scheduledTraining.service.js';
import { isStudentIntern } from '../services/internMeetingPolicy.service.js';
import { canManageMeetingCompensation, meetingClaimCompensation, saveMeetingClaimRate } from '../services/meetingClaimRate.service.js';
import { requireSessionPrivacyConfiguration } from '../services/sessionAiPrivacy.service.js';
import { transcribeLongAudio } from '../services/speechTranscription.service.js';
import { resolveArtifactPlainFields } from '../services/supervisionArtifactEncryption.service.js';
import { meetingSummaryStatus } from '../services/meetingSummaryJobs.service.js';
import { hasUnresolvedMeetingReferences } from '../utils/meetingSummaryReferences.js';
import { canJoinAgencyOpenTeamMeeting, canJoinTeamMeeting, hasActiveMeetingMembership, roomUnavailable } from '../services/meetingJoinPolicy.service.js';
import { huddleHostServiceCode } from '../services/huddlePolicy.js';
import { eventMeetingSettings } from '../services/meetingSettings.service.js';
import { tenantMeetingBase } from '../utils/tenantMeetingUrl.js';
import { canAccessHiringInterview } from '../services/hiringInterviewAccess.service.js';
/**
 * Team meeting (TEAM_MEETING / HUDDLE provider_schedule_events) video token,
 * waiting room, and transcript.
 */

import pool from '../config/database.js';
import { canScheduleTraining, isScheduledTraining } from '../services/scheduledTrainingPolicy.js';
import { activeTrainingStaff, trainingAccess } from '../services/scheduledTraining.service.js';
import { mapMeetingAgendaItem } from '../models/MeetingAgendaItem.model.js';
import { meetingEndPermission } from '../services/meetingEndPermission.service.js';
import { createHash } from 'crypto';
import User from '../models/User.model.js';
import ProviderScheduleEvent from '../models/ProviderScheduleEvent.model.js';
import ProviderScheduleEventAttendee from '../models/ProviderScheduleEventAttendee.model.js';
import ProviderScheduleEventArtifact from '../models/ProviderScheduleEventArtifact.model.js';
import HiringInterview from '../models/HiringInterview.model.js';
import { joinUrlForTeamMeeting } from '../utils/joinToken.js';
import { publicUploadsUrlFromStoredPath } from '../utils/uploads.js';
import {
  isVideoConfigured,
  createOrGetRoomByUniqueName,
  createAccessTokenAsync,
  completeRoom,
  setHostOnlyRecordingRules,
  setRecordAllRecordingRules,
  resolveVideoProjectId,
  getVideoClientDiagnostics
} from '../services/video.service.js';
import {
  isAttendanceTrackingEnabledForEvent, openAttendanceSegment, closeAttendanceSegment,
  rebuildAttendanceRollupsFromSegments
} from '../services/meetingAttendanceSegments.service.js';
import { buildInterviewEndedGuestPayload } from './interviewHub.controller.js';

/**
 * If this is an interview and guest access was ended, block the candidate from
 * joining while interviewers may remain in the room.
 */
async function interviewGuestAccessBlock(event, { actorUserId = null, tokenRole = null } = {}) {
  const subtype = String(event?.meeting_subtype || event?.meetingSubtype || '').toLowerCase();
  if (subtype !== 'interview') return null;
  let interview = null;
  try {
    interview = await HiringInterview.findByScheduleEventId(event.id);
  } catch {
    return null;
  }
  if (!interview?.guest_access_ended_at) return null;

  const candidateId = Number(interview.candidate_user_id || 0);
  const actorId = Number(actorUserId || 0);
  const role = String(tokenRole || '').toLowerCase();

  // Host link / authenticated interviewers always stay allowed.
  if (role === 'host') return null;
  if (actorId && actorId !== candidateId && await canAccessHiringInterview({ id: actorId }, interview)) return null;

  const payload = await buildInterviewEndedGuestPayload(interview.agency_id);
  return {
    status: 410,
    body: {
      error: { message: 'Your interview has ended.' },
      interviewGuestEnded: true,
      guestAccessEndedAt: interview.guest_access_ended_at,
      ...payload
    }
  };
}

function isInterviewMeeting(row) {
  return String(row?.meeting_subtype || row?.meetingSubtype || '').toLowerCase() === 'interview';
}

function isInterviewParticipantGuestJoin(row, ref) {
  if (!isInterviewMeeting(row)) return false;
  const tokenRole = ProviderScheduleEvent.classifyJoinTokenRole(row, ref);
  if (tokenRole !== 'participant') return false;
  if (/^\d+$/.test(String(ref || '').trim())) return false;
  return true;
}

/**
 * Interviews only: unauthenticated participant-token joins are candidates (guests).
 * Logged-in agency staff on that same link join as interviewers — never guests —
 * unless they are the candidate user themselves.
 */
async function resolveInterviewGuestJoin(row, ref, actorUserId) {
  if (!isInterviewParticipantGuestJoin(row, ref)) return false;
  const actorId = Number(actorUserId || 0);
  if (!actorId) return true;
  try {
    const interview = await HiringInterview.findByScheduleEventId(row.id);
    const candidateId = Number(interview?.candidate_user_id || 0);
    if (candidateId && candidateId === actorId) return true;
  } catch {
    /* treat as staff path if lookup fails */
  }
  return false;
}

/** Interview staff access is tied to assignment or tenant hiring capability. */
async function canAccessInterviewMeeting(req, event) {
  if (!isInterviewMeeting(event)) return canAccessTeamMeeting(req, event);
  const interview = await HiringInterview.findByScheduleEventId(event.id);
  return canAccessHiringInterview(req.user, interview);
}

function interviewGuestIdentityFromRow(row) {
  const token = String(row?.participant_join_token || row?.join_token || '').trim();
  if (!token) return null;
  return `guest-iv-${createHash('sha256').update(token).digest('hex').slice(0, 16)}`;
}

async function interviewGuestDisplayName(row) {
  try {
    const interview = await HiringInterview.findByScheduleEventId(row.id);
    const candidateId = Number(interview?.candidate_user_id || 0);
    if (!candidateId) return 'Candidate';
    return displayNameFromUser(await User.findById(candidateId)) || 'Candidate';
  } catch {
    return 'Candidate';
  }
}

const JOIN_PRESENCE_STALE_SECONDS = 45;

function isTruthyFlag(v) {
  return !(v === 0 || v === false || v === '0' || v === 'false');
}

function isWaitingRoomEnabled(eventRow) {
  if (eventRow?.waiting_room_enabled === undefined || eventRow?.waiting_room_enabled === null) {
    return true;
  }
  return isTruthyFlag(eventRow.waiting_room_enabled);
}

function displayNameFromUser(user) {
  if (!user) return '';
  return `${user.preferredName || user.preferred_name || user.firstName || user.first_name || ''} ${user.lastName || user.last_name || ''}`.trim()
    || String(user.email || '').trim()
    || '';
}

async function meetingClosureDetails(event) {
  const meetingClosedAt = event?.meeting_completed_at || event?.meetingCompletedAt || null;
  if (!meetingClosedAt) {
    return {
      meetingClosedAt: null,
      meetingCompletedAt: null,
      meetingClosedByUserId: null,
      meetingClosedByName: null
    };
  }
  const meetingClosedByUserId = Number(
    event?.meeting_completed_by_user_id
    || event?.meetingCompletedByUserId
    || event?.updated_by_user_id
    || 0
  ) || null;
  let meetingClosedByName = null;
  if (meetingClosedByUserId) {
    try {
      meetingClosedByName = displayNameFromUser(await User.findById(meetingClosedByUserId)) || null;
    } catch { /* keep the closure time even if the user lookup fails */ }
  }
  return {
    meetingClosedAt,
    meetingCompletedAt: meetingClosedAt,
    meetingClosedByUserId,
    meetingClosedByName
  };
}

async function profilePhotoUrlForUserId(userId) {
  const uid = Number(userId || 0);
  if (!uid) return null;
  try {
    const [rows] = await pool.execute(
      'SELECT profile_photo_path FROM users WHERE id = ? LIMIT 1',
      [uid]
    );
    return publicUploadsUrlFromStoredPath(rows?.[0]?.profile_photo_path || null) || null;
  } catch {
    return null;
  }
}

async function isMeetingHost(event, userId) {
  if (!Number(userId)) return false;
  if (Number(userId) === Number(event.provider_id)) return true;
  const [rows] = await pool.execute(`SELECT 1 FROM meeting_participant_preferences p JOIN provider_schedule_event_attendees a ON a.event_id=p.event_id AND a.user_id=p.user_id WHERE p.event_id=? AND p.user_id=? AND p.is_cohost=1`,[event.id,userId]);
  return !!rows.length;
}

async function canAdmitMeetingParticipants(req, event) {
  // Interview admission follows staff assignment and tenant hiring access,
  // independently of whether the scheduled host is available.
  if (isInterviewMeeting(event)) return canAccessInterviewMeeting(req, event);
  return isMeetingHost(event, Number(req.user?.id || 0));
}

async function canAccessTeamMeeting(req, event) {
  if (isInterviewMeeting(event)) return canAccessInterviewMeeting(req, event);
  const actorId = Number(req.user?.id || 0);
  if (!actorId) return false;

  if (!await hasActiveMeetingMembership(event?.agency_id, actorId)) return canJoinTeamMeeting(event,actorId);

  const agencyId = Number(event?.agency_id || 0);
  const providerId = Number(event?.provider_id || 0);

  if (actorId === providerId) return true;

  const [attendeeRows] = await pool.execute(
    `SELECT 1 FROM provider_schedule_event_attendees
     WHERE event_id = ? AND user_id = ?
     LIMIT 1`,
    [event.id, actorId]
  );
  if (attendeeRows?.length) return true;

  const actorAgencies = await User.getAgencies(actorId);
  const inAgency = (actorAgencies || []).some((a) => Number(a?.id) === agencyId);
  if (!inAgency) return false;

  const role = String(req.user?.role || '').toLowerCase();
  if ([
    'super_admin',
    'admin',
    'support',
    'staff',
    'clinical_practice_assistant',
    'provider_plus',
    'schedule_manager',
    'assistant_admin'
  ].includes(role)) {
    return true;
  }

  return false;
}

async function pruneStaleJoinPresence(eventId) {
  const eid = Number(eventId || 0);
  if (!eid) return;
  try {
    const { pruneStaleJoinPresenceForEvent } = await import('../services/meetingAttendanceSegments.service.js');
    await pruneStaleJoinPresenceForEvent(eid, { staleSeconds: JOIN_PRESENCE_STALE_SECONDS });
  } catch {
    /* table may not exist yet */
  }
}

async function upsertJoinPresence({ eventId, joinIdentity, displayName, isGuest = false }) {
  const eid = Number(eventId || 0);
  const identity = String(joinIdentity || '').trim();
  if (!eid || !identity) return;
  try {
    await pool.execute(
      `INSERT INTO provider_schedule_event_join_presence
        (event_id, join_identity, display_name, is_guest, joined_at, last_seen_at, left_at)
       VALUES (?, ?, ?, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP(), NULL)
       ON DUPLICATE KEY UPDATE
         display_name = VALUES(display_name),
         is_guest = VALUES(is_guest),
         joined_at = CASE WHEN left_at IS NOT NULL OR last_seen_at < DATE_SUB(UTC_TIMESTAMP(), INTERVAL 90 SECOND)
           THEN UTC_TIMESTAMP() ELSE joined_at END,
         last_seen_at = UTC_TIMESTAMP(),
         left_at = NULL`,
      [eid, identity, displayName || null, isGuest ? 1 : 0]
    );
  } catch (e) {
    console.warn('[teamMeeting] join presence upsert failed', e?.message || e);
  }
}

async function markJoinPresenceLeft({ eventId, joinIdentity }) {
  const eid = Number(eventId || 0);
  const identity = String(joinIdentity || '').trim();
  if (!eid || !identity) return;
  try {
    await pool.execute(
      `UPDATE provider_schedule_event_join_presence
       SET left_at = UTC_TIMESTAMP(), last_seen_at = UTC_TIMESTAMP()
       WHERE event_id = ? AND join_identity = ? AND left_at IS NULL`,
      [eid, identity]
    );
  } catch {
    /* ignore */
  }
}

async function isUserAdmitted({ eventId, userId = null, joinIdentity = null }) {
  const eid = Number(eventId || 0);
  if (!eid) return false;
  const uid = Number(userId || 0);
  const identity = String(joinIdentity || '').trim();
  try {
    if (uid > 0) {
      const [rows] = await pool.execute(
        `SELECT 1 FROM provider_schedule_event_video_admissions
         WHERE event_id = ? AND (user_id = ? OR join_identity = ?)
         LIMIT 1`,
        [eid, uid, `user-${uid}`]
      );
      if (rows?.length) return true;
    }
    if (identity) {
      const [rows] = await pool.execute(
        `SELECT 1 FROM provider_schedule_event_video_admissions
         WHERE event_id = ? AND join_identity = ?
         LIMIT 1`,
        [eid, identity]
      );
      if (rows?.length) return true;
    }
  } catch {
    return false;
  }
  return false;
}

async function admitJoinIdentity({ eventId, userId = null, joinIdentity = null }) {
  const eid = Number(eventId || 0);
  const uid = Number(userId || 0) || null;
  const identity = String(joinIdentity || (uid ? `user-${uid}` : '')).trim();
  if (!eid || !identity) return false;
  try {
    await pool.execute(
      `INSERT INTO provider_schedule_event_video_admissions (event_id, user_id, join_identity)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE admitted_at = admitted_at`,
      [eid, uid, identity]
    );
    return true;
  } catch (e) {
    console.warn('[teamMeeting] admit failed', e?.message || e);
    return false;
  }
}

async function openParticipantAttendance(event, userId, joinIdentity) {
  const opened = await openAttendanceSegment({ eventId: event.id, userId, joinIdentity, source: 'platform' });
  // Training shows live time from segments. Departure and completion settle the totals.
  if (!isScheduledTraining(event) && (opened?.created || opened?.alreadyOpen)) {
    await rebuildAttendanceRollupsFromSegments(event.id, { syncClaims: false });
  }
  return opened;
}

/**
 * Start attendance for every authenticated participant who is actively present in the main room.
 * Lobby-only users remain excluded. General team meetings remain opt-in; huddles, admin meetings,
 * town halls, and general meetings explicitly enabled by a host commence together on admission.
 */
async function commenceTeamMeetingAttendance({ eventRow, eventId, includeUserIds = [] }) {
  const eid = Number(eventId || eventRow?.id || 0);
  if (!eid) return { opened: 0 };
  if (!isAttendanceTrackingEnabledForEvent(eventRow)) {
    return { opened: 0, trackingEnabled: false };
  }
  const userIds = new Set(includeUserIds.map(Number).filter(uid => uid > 0));
  // A trainer admitting one person only needs to start that person's segment.
  if (!isScheduledTraining(eventRow) || !userIds.size) {
    const [presenceRows] = await pool.execute(
      `SELECT join_identity
       FROM provider_schedule_event_join_presence
       WHERE event_id = ?
         AND left_at IS NULL
         AND last_seen_at >= (UTC_TIMESTAMP() - INTERVAL ${JOIN_PRESENCE_STALE_SECONDS} SECOND)`,
      [eid]
    );
    for (const presence of presenceRows || []) {
      const match = /^user-(\d+)$/i.exec(String(presence?.join_identity || '').trim());
      if (match?.[1]) userIds.add(Number(match[1]));
    }
  }

  const hostId = Number(eventRow?.provider_id || 0);
  let opened = 0;
  for (const uid of userIds) {
    const identity = `user-${uid}`;
    // The host is always in the main room. Everyone else must have an admission record.
    // eslint-disable-next-line no-await-in-loop
    const isMainRoom = uid === hostId || await isUserAdmitted({
      eventId: eid,
      userId: uid,
      joinIdentity: identity
    });
    if (!isMainRoom) continue;
    // eslint-disable-next-line no-await-in-loop
    const result = await openAttendanceSegment({
      eventId: eid,
      userId: uid,
      joinIdentity: identity,
      source: 'platform',
      force: true
    });
    if (result?.created || result?.alreadyOpen) opened += 1;
  }
  if (!isScheduledTraining(eventRow)) await rebuildAttendanceRollupsFromSegments(eid, { syncClaims: false });
  return { opened };
}

async function buildTeamMeetingHostStatus(row) {
  const eid = Number(row?.id || 0);
  const hostId = Number(row?.provider_id || 0);
  const hostRoleLabel = 'Host';
  if (!eid || !hostId) {
    return {
      hostPresent: false,
      hostRoleLabel,
      hostStatusLabel: `Your ${hostRoleLabel.toLowerCase()} hasn’t joined yet`
    };
  }
  let hostPresent = false;
  try {
    const [rows] = await pool.execute(
      `SELECT 1
       FROM provider_schedule_event_join_presence
       WHERE event_id = ?
         AND left_at IS NULL
         AND last_seen_at >= (UTC_TIMESTAMP() - INTERVAL ${JOIN_PRESENCE_STALE_SECONDS} SECOND)
         AND (
           join_identity = ?
           OR join_identity = CAST(? AS CHAR)
           OR join_identity = ?
         )
       LIMIT 1`,
      [eid, `user-${hostId}`, hostId, `dial-${hostId}`]
    );
    hostPresent = !!(rows?.length);
  } catch {
    hostPresent = false;
  }
  return {
    hostPresent,
    hostRoleLabel,
    hostStatusLabel: hostPresent
      ? `Your ${hostRoleLabel.toLowerCase()} is in the room`
      : `Your ${hostRoleLabel.toLowerCase()} hasn’t joined yet`
  };
}

async function buildTeamMeetingWaitingPrep(eventId, { sessionTitle = null, kind = null } = {}) {
  const eid = Number(eventId || 0);
  const kindNorm = String(kind || '').toUpperCase();
  const isHuddle = kindNorm === 'HUDDLE';
  const out = {
    sessionTitle: sessionTitle || null,
    goals: [],
    agenda: [],
    actionItems: []
  };
  if (!eid) return out;
  // Group huddles (2+ invitees): agenda-only. Individual huddles: goals (no actions). Meetings: goals + actions.
  let isGroupHuddle = false;
  if (isHuddle) {
    try {
      const attendees = await ProviderScheduleEventAttendee.listByEventId(eid);
      isGroupHuddle = (attendees || []).length >= 2;
    } catch { /* treat as individual */ }
  }
  const loadGoals = !isGroupHuddle;
  const loadActions = !isHuddle;
  if (loadGoals || loadActions) {
    try {
      const artifact = await ProviderScheduleEventArtifact.findByEventId(eid);
      const parseList = (raw) => {
        if (Array.isArray(raw)) return raw;
        if (typeof raw === 'string') {
          try {
            const parsed = JSON.parse(raw || '[]');
            return Array.isArray(parsed) ? parsed : [];
          } catch { return []; }
        }
        return [];
      };
      if (loadGoals) {
        const goals = parseList(artifact?.goals_json ?? artifact?.goals);
        out.goals = goals.map((g, i) => ({ id: String(g?.id || `g-${i + 1}`), text: String(g?.text || '').trim() })).filter((g) => g.text);
      }
      if (loadActions) {
        const actions = parseList(artifact?.action_items_json ?? artifact?.actionItems);
        out.actionItems = actions.map((a, i) => ({ id: String(a?.id || `a-${i + 1}`), text: String(a?.text || '').trim() })).filter((a) => a.text);
      }
    } catch { /* ignore */ }
  }
  try {
    const [agendaRows] = await pool.execute(
      `SELECT mai.id, mai.title, mai.status
       FROM meeting_agendas ma
       INNER JOIN meeting_agenda_items mai ON mai.meeting_agenda_id = ma.id
       WHERE ma.meeting_type = 'provider_schedule_event'
         AND ma.meeting_id = ?
       ORDER BY mai.sort_order ASC, mai.id ASC
       LIMIT 20`,
      [eid]
    );
    out.agenda = (agendaRows || []).map(mapMeetingAgendaItem)
      .map((r) => ({ id: String(r.id), text: String(r.title || '').trim(), status: String(r.status || '').toLowerCase() }))
      .filter((r) => r.text);
  } catch { /* ignore */ }
  return out;
}

function normalizeJoinIdentity(raw, { userId = null } = {}) {
  const identity = String(raw || '').trim();
  const uid = Number(userId || 0);
  if (uid > 0) return `user-${uid}`;
  if (/^\d+$/.test(identity)) return `user-${identity}`;
  const m = identity.match(/^user-(\d+)$/i);
  if (m) return `user-${m[1]}`;
  return identity;
}

function userIdFromJoinIdentity(raw) {
  const identity = normalizeJoinIdentity(raw);
  const m = String(identity || '').match(/^(?:user|dial)-(\d+)$/);
  return m ? Number(m[1]) : null;
}

async function listWaitingLobbyPresence(eventId, {
  excludeUserIds = [],
  excludeDisplayNames = []
} = {}) {
  const eid = Number(eventId || 0);
  if (!eid) return [];
  await pruneStaleJoinPresence(eid);
  const excludeSet = new Set(
    (Array.isArray(excludeUserIds) ? excludeUserIds : [excludeUserIds])
      .map((n) => Number(n || 0))
      .filter((n) => Number.isFinite(n) && n > 0)
  );
  const excludeNames = new Set(
    (Array.isArray(excludeDisplayNames) ? excludeDisplayNames : [excludeDisplayNames])
      .map((s) => String(s || '').trim().toLowerCase())
      .filter(Boolean)
  );
  try {
    const [rows] = await pool.execute(
      `SELECT p.join_identity, p.display_name, p.is_guest, p.joined_at, p.last_seen_at
       FROM provider_schedule_event_join_presence p
       WHERE p.event_id = ?
         AND p.left_at IS NULL
         AND p.last_seen_at >= (UTC_TIMESTAMP() - INTERVAL ${JOIN_PRESENCE_STALE_SECONDS} SECOND)
         AND NOT EXISTS (
           SELECT 1 FROM provider_schedule_event_video_admissions a
           WHERE a.event_id = p.event_id
             AND (
               a.join_identity = p.join_identity
               OR (a.user_id IS NOT NULL AND CONCAT('user-', a.user_id) = p.join_identity)
               OR (a.user_id IS NOT NULL AND CONCAT('dial-', a.user_id) = p.join_identity)
               OR (a.user_id IS NOT NULL AND CAST(a.user_id AS CHAR) = p.join_identity)
             )
         )
       ORDER BY p.joined_at ASC`,
      [eid]
    );
    return (rows || []).map((r) => {
      const identity = normalizeJoinIdentity(r.join_identity);
      const userId = userIdFromJoinIdentity(identity);
      return {
        identity,
        joinIdentity: identity,
        userId,
        displayName: r.display_name || identity,
        isGuest: !!r.is_guest,
        sid: identity
      };
    }).filter((p) => {
      // Host (and the viewer fetching the list) are in the main room — never show as waiting.
      if (p.userId && excludeSet.has(Number(p.userId))) return false;
      for (const uid of excludeSet) {
        if (p.joinIdentity === `user-${uid}` || p.joinIdentity === String(uid)) return false;
      }
      const dn = String(p.displayName || '').trim().toLowerCase();
      if (dn && excludeNames.has(dn)) return false;
      return true;
    });
  } catch {
    return [];
  }
}

async function listLiveMainRoomPresence(event) {
  const eventId = Number(event?.id || 0);
  if (!eventId) return [];
  await pruneStaleJoinPresence(eventId);
  try {
    const [rows] = await pool.execute(
      `SELECT join_identity, display_name, is_guest, joined_at, last_seen_at
       FROM provider_schedule_event_join_presence
       WHERE event_id = ?
         AND left_at IS NULL
         AND last_seen_at >= (UTC_TIMESTAMP() - INTERVAL ${JOIN_PRESENCE_STALE_SECONDS} SECOND)
       ORDER BY joined_at ASC`,
      [eventId]
    );
    const hostId = Number(event.provider_id || 0);
    const waitingRoomEnabled = isWaitingRoomEnabled(event);
    const participants = [];
    for (const row of rows || []) {
      const joinIdentity = normalizeJoinIdentity(row.join_identity);
      const userId = userIdFromJoinIdentity(joinIdentity);
      let isInMainRoom = !waitingRoomEnabled || Number(userId || 0) === hostId;
      if (!isInMainRoom) {
        // eslint-disable-next-line no-await-in-loop
        isInMainRoom = await isUserAdmitted({ eventId, userId, joinIdentity });
      }
      if (!isInMainRoom) continue;
      participants.push({
        userId: Number(userId || 0) || joinIdentity,
        joinIdentity,
        name: String(row.display_name || '').trim() || (Number(userId || 0) === hostId ? 'Host' : 'Participant'),
        isGuest: !!row.is_guest,
        isHost: Number(userId || 0) === hostId,
        isPresent: true,
        joinedAt: row.joined_at || null,
        lastSeenAt: row.last_seen_at || null,
        totalMinutes: null,
        totalSeconds: null,
        segmentCount: 0,
        timingTracked: false
      });
    }
    return participants;
  } catch (e) {
    console.warn('[teamMeeting] live main-room presence failed', e?.message || e);
    return [];
  }
}

/**
 * Public: resolve event to org slug for join redirect.
 */
export const getTeamMeetingJoinInfo = async (req, res, next) => {
  try {
    const ref = String(req.params.eventId || '').trim();
    if (!ref) return res.status(400).json({ error: { message: 'Invalid event id' } });

    const event = await ProviderScheduleEvent.resolveByJoinRef(ref);
    if (!event?.id) return res.status(404).json({ error: { message: 'Event not found' } });
    const kindNorm = String(event.kind || '').toUpperCase();
    if (!['TEAM_MEETING', 'HUDDLE'].includes(kindNorm)) {
      return res.status(404).json({ error: { message: 'Event not found' } });
    }
    if (String(event.status || 'ACTIVE').toUpperCase() === 'CANCELLED') {
      return res.status(404).json({ error: { message: 'Event not found' } });
    }

    const meetingCompletedAt = event.meeting_completed_at || null;
    if (meetingCompletedAt) {
      const closure = await meetingClosureDetails(event);
      return res.status(410).json({
        error: { message: 'This meeting has ended.' },
        meetingCompleted: true,
        ...closure
      });
    }

    const tokenRoleEarly = ProviderScheduleEvent.classifyJoinTokenRole(event, ref);
    if (isInterviewMeeting(event) && /^\d+$/.test(ref) && !(await canAccessInterviewMeeting(req, event))) {
      return res.status(403).json({ error: { message: 'Open the interview link from your invitation.' } });
    }
    const guestBlock = await interviewGuestAccessBlock(event, {
      actorUserId: req.user?.id || null,
      tokenRole: tokenRoleEarly
    });
    if (guestBlock) {
      return res.status(guestBlock.status).json(guestBlock.body);
    }

    const [rows] = await pool.execute(
      `SELECT a.slug, a.portal_url
       FROM agencies a
       WHERE a.id = ? AND a.is_active = TRUE
       LIMIT 1`,
      [Number(event.agency_id || 0)]
    );
    const row = rows?.[0];
    if (!row) return res.status(404).json({ error: { message: 'Event not found' } });

    const orgSlug = String(row.slug || row.portal_url || '').trim();
    if (!orgSlug) return res.status(404).json({ error: { message: 'Event organization has no portal' } });

    const frontendUrl = await tenantMeetingBase(event.agency_id);
    // Resolve branding without disclosing other participants' or host tokens.
    const redirectKey = ref;
    const tokenRole = ProviderScheduleEvent.classifyJoinTokenRole(event, ref);
    res.json({
      orgSlug,
      canonicalJoinUrl: joinUrlForTeamMeeting(frontendUrl, redirectKey),
      eventId: Number(event.id),
      joinToken: redirectKey || null,
      joinPath: `/join/team-meeting/${encodeURIComponent(redirectKey)}`,
      joinUrl: joinUrlForTeamMeeting(frontendUrl, redirectKey),
      waitingRoomEnabled: isWaitingRoomEnabled(event),
      joinTokenRole: tokenRole,
      meetingSubtype: String(event.meeting_subtype || 'general').trim().toLowerCase(),
      guestJoinAllowed: isInterviewParticipantGuestJoin(event, ref),
      isInterviewer: isInterviewMeeting(event) && await canAccessInterviewMeeting(req, event),
      meetingCompleted: !!meetingCompletedAt,
      meetingCompletedAt
    });
  } catch (e) {
    next(e);
  }
};

/**
 * Get video token for team meeting (with waiting room when enabled).
 */
export const getTeamMeetingVideoToken = async (req, res, next) => {
  try {
    if (!isVideoConfigured()) {
      return res.status(503).json({ error: { message: 'Video is not configured' } });
    }

    const ref = String(req.params.eventId || '').trim();
    if (!ref) return res.status(400).json({ error: { message: 'Invalid event id' } });

    const row = await ProviderScheduleEvent.resolveByJoinRef(ref);
    if (!row) return res.status(404).json({ error: { message: 'Event not found' } });
    const eventId = Number(row.id);

    const kindNorm = String(row.kind || '').toUpperCase();
    if (kindNorm !== 'TEAM_MEETING' && kindNorm !== 'HUDDLE') {
      return res.status(400).json({ error: { message: 'Event is not a team meeting or huddle' } });
    }

    const unavailable = roomUnavailable({ ...row, meeting_completed_at: null });
    if (unavailable) return res.status(unavailable.status).json({ error: unavailable.error });

    const actorUserId = Number(req.user?.id || 0);
    const guestJoin = await resolveInterviewGuestJoin(row, ref, actorUserId);
    if (actorUserId && !guestJoin) {
      const ok = isInterviewMeeting(row)
        ? await canAccessInterviewMeeting(req, row)
        : await canJoinTeamMeeting(row, actorUserId);
      if (!ok) return res.status(403).json({ error: { message: 'Access denied' } });
    } else if (!guestJoin) {
      return res.status(401).json({ error: { message: 'Not authenticated' } });
    }

    if (row.meeting_completed_at) {
      const closure = await meetingClosureDetails(row);
      return res.status(410).json({
        error: { message: 'This meeting has ended.' },
        meetingCompleted: true,
        ...closure
      });
    }

    const projectId = resolveVideoProjectId();
    const tokenRole = ProviderScheduleEvent.classifyJoinTokenRole(row, ref);
    const guestBlock = await interviewGuestAccessBlock(row, {
      actorUserId: actorUserId,
      tokenRole
    });
    if (guestBlock) {
      return res.status(guestBlock.status).json(guestBlock.body);
    }
    // Host privileges come from the account's assignment, not an old host URL.
    const isHost = await isMeetingHost(row, actorUserId);
    const isInterviewer = !!(isInterviewMeeting(row) && actorUserId && !guestJoin
      && await canAccessInterviewMeeting(req, row));
    if (tokenRole === 'host' && !isHost && !isInterviewer) {
      return res.status(403).json({
        error: { message: 'This is the host join link. Only the meeting host can use it.' }
      });
    }

    const waitingRoomOn = isWaitingRoomEnabled(row);
    const guestIdentity = guestJoin ? interviewGuestIdentityFromRow(row) : null;
    const identity = guestJoin
      ? (guestIdentity || `guest-iv-${eventId}`)
      : `user-${actorUserId}`;
    // Assigned interviewers can enter directly without gaining host controls.
    if (isHost || isInterviewer) {
      await admitJoinIdentity({ eventId, userId: actorUserId, joinIdentity: identity });
      // Drop legacy/duplicate host waiting rows (e.g. raw numeric identity or name-only).
      try {
        const hostName = displayNameFromUser(await User.findById(actorUserId)) || '';
        await pool.execute(
          `UPDATE provider_schedule_event_join_presence
           SET left_at = UTC_TIMESTAMP()
           WHERE event_id = ?
             AND left_at IS NULL
             AND join_identity <> ?
             AND (
               join_identity = ?
               OR (? <> '' AND LOWER(TRIM(COALESCE(display_name, ''))) = LOWER(?))
             )`,
          [eventId, identity, String(actorUserId), hostName, hostName]
        );
      } catch (e) {
        console.warn('[teamMeeting] host lobby presence cleanup failed', e?.message || e);
      }
    }
    const admitted = isHost || isInterviewer || await isUserAdmitted({ eventId, userId: actorUserId, joinIdentity: identity });
    const useLobby = !isHost && waitingRoomOn && !admitted;

    let displayName;
    let roleLabel;
    let profilePhotoUrl = null;
    if (guestJoin) {
      displayName = await interviewGuestDisplayName(row);
      roleLabel = 'Applicant';
    } else {
      const actor = await User.findById(actorUserId);
      displayName = displayNameFromUser(actor) || `User ${actorUserId}`;
      roleLabel = isHost
        ? 'Host'
        : (isInterviewMeeting(row) ? 'Interviewer' : 'Participant');
      profilePhotoUrl = await profilePhotoUrlForUserId(actorUserId);
    }

    let roomName;
    let vonageSessionId = null;
    if (useLobby) {
      roomName = kindNorm === 'HUDDLE' ? `huddle-${eventId}-lobby` : `team-meeting-${eventId}-lobby`;
      const lobbyRoom = await createOrGetRoomByUniqueName(roomName);
      vonageSessionId = lobbyRoom?.sid || lobbyRoom?.roomSid || null;
    } else {
      roomName = row.twilio_room_unique_name || (kindNorm === 'HUDDLE' ? `huddle-${eventId}` : `team-meeting-${eventId}`);
      vonageSessionId = String(row.twilio_room_sid || '').trim() || null;
      if (!vonageSessionId) {
        const roomResult = await (dialInConfigured() ? createOrGetMeetingRoom('team-meeting', eventId, roomName) : createOrGetRoomByUniqueName(roomName));
        vonageSessionId = roomResult?.sid || roomResult?.roomSid || null;
        if (vonageSessionId) {
          await ProviderScheduleEvent.setVideoRoom(eventId, {
            roomSid: vonageSessionId,
            uniqueName: roomName
          });
        }
      }
    }

    if (!vonageSessionId) {
      return res.status(500).json({ error: { message: 'Failed to create or get video room' } });
    }

    const token = await createAccessTokenAsync({
      roomSid: vonageSessionId,
      identity,
      metadata: {
        role: isHost ? 'host' : 'participant',
        roleLabel,
        eventId,
        displayName,
        profilePhotoUrl
      }
    });

    if (!token) {
      return res.status(500).json({ error: { message: 'Failed to generate access token' } });
    }

    await upsertJoinPresence({
      eventId,
      joinIdentity: identity,
      displayName,
      isGuest: guestJoin || identity.startsWith('guest-')
    });

    // Start / refresh payable attendance as soon as they receive a main-room token
    // (lobby heartbeats alone were leaving attendees at 0m until a later rebuild).
    if (!useLobby && actorUserId) {
      try {
        await openParticipantAttendance(row, actorUserId, identity);
      } catch (e) {
        console.warn('[teamMeeting] open attendance on token failed', e?.message || e);
      }
    }

    res.json({
      token: String(token).trim(),
      sessionId: vonageSessionId,
      applicationId: projectId,
      branding: isInterviewMeeting(row) ? await meetingAgencyBrand(row.agency_id) : undefined,
      capabilities: await teamMeetingRoomCapabilities({meeting:row,userId:actorUserId,isGuest:guestJoin || String(identity).startsWith('guest-')}),
      apiKey: projectId,
      roomName,
      roomSid: vonageSessionId,
      identity,
      displayName,
      roleLabel,
      profilePhotoUrl,
      isHost,
      isInterviewer,
      isGuest: guestJoin || String(identity).startsWith('guest-'),
      eventId,
      joinToken: row.participant_join_token || row.join_token || null,
      hostJoinUrl: isHost && row.host_join_token
        ? joinUrlForTeamMeeting(await tenantMeetingBase(row.agency_id), row.host_join_token)
        : null,
      joinUrl: joinUrlForTeamMeeting(
        await tenantMeetingBase(row.agency_id),
        row.participant_join_token || row.join_token || eventId
      ),
      roomMode: useLobby ? 'lobby' : 'main',
      lobbyEnabledForSession: waitingRoomOn,
      waitingRoomEnabled: waitingRoomOn,
      guestLinkEnabled: !!row.guest_link_shared_at,
      kind: kindNorm,
      meetingSubtype: String(row.meeting_subtype || 'general').trim().toLowerCase(),
      attendanceTrackingEnabled: isAttendanceTrackingEnabledForEvent(row),
      meetingSettings: eventMeetingSettings(row),
      videoConfigured: true,
      diagnostics: getVideoClientDiagnostics({ token, sessionId: vonageSessionId })
    });
  } catch (e) {
    next(e);
  }
};

export const postTeamMeetingJoinPresence = async (req, res, next) => {
  try {
    const ref = String(req.params.eventId || '').trim();
    const actorUserId = Number(req.user?.id || 0) || null;
    const action = String(req.body?.action || 'heartbeat').toLowerCase();
    if (!ref) return res.status(400).json({ error: { message: 'Event required' } });
    const row = await ProviderScheduleEvent.resolveByJoinRef(ref);
    if (!row?.id || !['TEAM_MEETING', 'HUDDLE'].includes(String(row.kind).toUpperCase())) {
      return res.status(404).json({ error: { message: 'Event not found' } });
    }
    const guestJoin = await resolveInterviewGuestJoin(row, ref, actorUserId);
    if (!guestJoin) {
      if (!actorUserId) return res.status(401).json({ error: { message: 'Not authenticated' } });
      const allowed = isInterviewMeeting(row)
        ? await canAccessInterviewMeeting(req, row)
        : await canJoinTeamMeeting(row, actorUserId);
      if (!allowed) return res.status(403).json({ error: { message: 'Access denied' } });
    }
    const identity = guestJoin ? interviewGuestIdentityFromRow(row) : `user-${actorUserId}`;
    if (action !== 'leave') {
      const unavailable = roomUnavailable(row);
      if (unavailable) return res.status(unavailable.status).json({ error: unavailable.error });
      const guestBlock = await interviewGuestAccessBlock(row, {
        actorUserId, tokenRole: ProviderScheduleEvent.classifyJoinTokenRole(row, ref)
      });
      if (guestBlock) return res.status(guestBlock.status).json(guestBlock.body);
    }

    if (action === 'leave') {
      await markJoinPresenceLeft({ eventId: row.id, joinIdentity: identity });
      await closeAttendanceSegment({ eventId: row.id, joinIdentity: identity });
      await rebuildAttendanceRollupsFromSegments(row.id, { syncClaims: true });
      return res.json({ ok: true, canEndForEveryone: false });
    }
    await upsertJoinPresence({
      eventId: row.id,
      joinIdentity: identity,
      displayName: guestJoin ? await interviewGuestDisplayName(row) : displayNameFromUser(await User.findById(actorUserId)),
      isGuest: !!guestJoin
    });

    const isHost = await isMeetingHost(row,actorUserId);
    const waitingRoomOn = isWaitingRoomEnabled(row);
    const admitted = isHost
      || !waitingRoomOn
      || await isUserAdmitted({ eventId: row.id, userId: actorUserId, joinIdentity: identity });

    // Only accrue attendance once they're in the main room (not waiting).
    const opened = admitted ? await openParticipantAttendance(row, guestJoin ? null : actorUserId, identity) : null;
    if (isScheduledTraining(row) && !guestJoin && Number(row.provider_id)!==actorUserId) {
      try {
        const { notifyWaitingTrainingHost } = await import('../services/scheduledTrainingHostWaiting.service.js');
        await notifyWaitingTrainingHost(row,actorUserId);
      } catch(error) { console.warn('[training] host waiting notice needs review',row.id,error.code || 'notice_failed'); }
    }
    res.json({ ok: true, attendance: opened || null, admitted: !!admitted,
      ...(guestJoin ? {canEndForEveryone:false} : await meetingEndPermission('team-meeting',row.id,actorUserId)) });
  } catch (e) {
    next(e);
  }
};

export const getTeamMeetingLobbyParticipants = async (req, res, next) => {
  try {
    const ref = String(req.params.eventId || '').trim();
    const row = await ProviderScheduleEvent.resolveByJoinRef(ref);
    if (!row?.id) return res.status(404).json({ error: { message: 'Event not found' } });

    const ok = await canAccessTeamMeeting(req, row);
    if (!ok) return res.status(403).json({ error: { message: 'Access denied' } });

    const actorUserId = Number(req.user?.id || 0);
    if (!(await canAdmitMeetingParticipants(req, row))) {
      return res.status(403).json({ error: { message: 'Only the host or an authorized interviewer can view the waiting room' } });
    }

    const hostId = Number(row.provider_id || 0);
    let hostDisplayName = '';
    if (hostId) {
      try {
        const hostUser = await User.findById(hostId);
        hostDisplayName = displayNameFromUser(hostUser) || '';
      } catch { /* ignore */ }
    }
    let actorDisplayName = '';
    if (actorUserId && actorUserId !== hostId) {
      try {
        const actor = await User.findById(actorUserId);
        actorDisplayName = displayNameFromUser(actor) || '';
      } catch { /* ignore */ }
    } else {
      actorDisplayName = hostDisplayName;
    }
    const participants = await listWaitingLobbyPresence(row.id, {
      excludeUserIds: [hostId, actorUserId],
      excludeDisplayNames: [hostDisplayName, actorDisplayName].filter(Boolean)
    });
    for (const p of participants) {
      if (p.userId) {
        // eslint-disable-next-line no-await-in-loop
        const photo = await profilePhotoUrlForUserId(p.userId);
        if (photo) p.profilePhotoUrl = photo;
      }
    }
    res.json({ participants, waitingRoomEnabled: isWaitingRoomEnabled(row) });
  } catch (e) {
    next(e);
  }
};

export const admitTeamMeetingParticipant = async (req, res, next) => {
  try {
    const ref = String(req.params.eventId || '').trim();
    const userIdRaw = req.params.userId;
    const joinIdentityBody = String(req.body?.joinIdentity || '').trim();
    const userIdNum = /^\d+$/.test(String(userIdRaw || '')) ? parseInt(userIdRaw, 10) : 0;
    const joinIdentity = normalizeJoinIdentity(
      joinIdentityBody
        || (!userIdNum && String(userIdRaw || '').startsWith('guest-') ? String(userIdRaw) : '')
        || (userIdNum ? `user-${userIdNum}` : ''),
      { userId: userIdNum || null }
    );
    if (!ref || (!userIdNum && !joinIdentity)) {
      return res.status(400).json({ error: { message: 'Invalid event or participant id' } });
    }

    const row = await ProviderScheduleEvent.resolveByJoinRef(ref)
      || (/^\d+$/.test(ref) ? await ProviderScheduleEvent.findById(Number(ref)) : null);
    if (!row?.id) return res.status(404).json({ error: { message: 'Event not found' } });
    const eventId = Number(row.id);

    if (!(await canAdmitMeetingParticipants(req, row))) {
      return res.status(403).json({ error: { message: 'Only the host or an authorized interviewer can admit participants' } });
    }

    const admitted = await admitJoinIdentity({
      eventId,
      userId: userIdNum || null,
      joinIdentity
    });
    if (!admitted) {
      return res.status(500).json({ error: { message: 'Failed to admit participant' } });
    }
    let attendance = null;
    try {
      attendance = await commenceTeamMeetingAttendance({
        eventRow: row,
        eventId,
        includeUserIds: userIdNum ? [userIdNum] : []
      });
    } catch (e) {
      console.warn('[teamMeeting] attendance open on admit failed', e?.message || e);
    }
    res.json({
      ok: true,
      admitted: userIdNum || joinIdentity,
      joinIdentity,
      meetingCommenced: true,
      attendanceStartedCount: Number(attendance?.opened || 0)
    });
  } catch (e) {
    next(e);
  }
};

/** Host, admin, support, or super admin can add someone to a scheduled/live team
 * meeting so they gain access — canAccessTeamMeeting() only lets in the host,
 * people already on the attendee list, or privileged roles. Once added, they
 * can request a video token themselves; attendance segments and Admin Meeting
 * pay/compensation claims already pick up anyone who successfully joins (see
 * openAttendanceSegment() in getTeamMeetingVideoToken and
 * meetingCompensationClaims.service.js), so no separate "enable X" step is
 * needed beyond granting access. */
export const addTeamMeetingAttendee = async (req, res, next) => {
  try {
    const ref = String(req.params.eventId || '').trim();
    if (!ref) return res.status(400).json({ error: { message: 'Invalid event id' } });
    const row = await ProviderScheduleEvent.resolveByJoinRef(ref)
      || (/^\d+$/.test(ref) ? await ProviderScheduleEvent.findById(Number(ref)) : null);
    if (!row?.id) return res.status(404).json({ error: { message: 'Event not found' } });
    const kind = String(row.kind || '').toUpperCase();
    if (!['TEAM_MEETING', 'HUDDLE'].includes(kind)) {
      return res.status(400).json({ error: { message: 'Event is not a team meeting or huddle' } });
    }
    if (row.meeting_completed_at) {
      return res.status(400).json({ error: { message: 'This meeting has already ended.' } });
    }

    const actorId = Number(req.user?.id || 0);
    if (!actorId) return res.status(401).json({ error: { message: 'Not authenticated' } });
    const role = String(req.user?.role || '').toLowerCase();
    const isHost = await isMeetingHost(row, actorId);
    const isPrivileged = ['super_admin', 'superadmin', 'admin', 'support'].includes(role);
    if (!isHost && !isPrivileged) {
      return res.status(403).json({ error: { message: 'Only the host, admin, support, or super admin can add attendees.' } });
    }
    if (isInterviewMeeting(row) && !(await canAccessInterviewMeeting(req, row))) return res.status(403).json({ error: { message: 'Access denied' } });

    const userId = parseInt(req.body?.userId, 10);
    if (!userId) return res.status(400).json({ error: { message: 'userId is required' } });
    const newAttendee = await User.findById(userId);
    if (!newAttendee) return res.status(404).json({ error: { message: 'User not found' } });

    const agencyId = Number(row.agency_id || 0);
    const { isMeetingAttendeeEligible }=await import('../utils/scheduleCoworkerRoles.js');
    const inAgency=agencyId && await hasActiveMeetingMembership(agencyId,userId);
    if(!inAgency || !isMeetingAttendeeEligible({attendeeRow:{...newAttendee,in_agency:1},agencyId,actorRole:role})) {
      return res.status(400).json({error:{message:'Choose active agency staff or an explicitly invited platform operator.'}});
    }

    if (isInterviewMeeting(row)) {
      const interview = await HiringInterview.findByScheduleEventId(row.id);
      const assigned = [...(interview?.interviewer_user_ids_json || []), userId];
      if (!await canAccessHiringInterview({ id: userId }, { ...interview, interviewer_user_ids_json: assigned })) return res.status(400).json({ error: { message: 'Only active staff can be added as interviewers.' } });
      await pool.execute(`UPDATE hiring_interviews SET interviewer_user_ids_json = JSON_ARRAY_APPEND(COALESCE(interviewer_user_ids_json, JSON_ARRAY()), '$', ?)
        WHERE id = ? AND NOT JSON_CONTAINS(COALESCE(interviewer_user_ids_json, JSON_ARRAY()), JSON_ARRAY(?))`, [userId, interview.id, userId]);
    }
    if (String(row.meeting_subtype || '').toLowerCase() === 'training') {
      const roster = await activeTrainingStaff(row.agency_id);
      if (!roster.some(person => Number(person.id) === userId)) return res.status(400).json({error:{message:'Choose active agency staff.'}});
      await pool.execute("INSERT IGNORE INTO meeting_participant_preferences (event_id,user_id,is_required) VALUES (?,?,0)",[row.id,userId]);
    }
    await ProviderScheduleEventAttendee.upsertForEvent(row.id, [userId]);
    const { personalMeetingInvitation } = await import('../services/meetingInvitations.service.js');
    const personalInvite = await personalMeetingInvitation(row,userId,{queue:Number(row.notify_participants ?? 1)!==0,resend:req.body?.resend===true});

    let notificationWarning = null;
    try {
      const actor = await User.findById(actorId);
      await notifyAddedTeamMeetingAttendee({ event: row, userId, actorUserId: actorId, actorName: displayNameFromUser(actor) });
    } catch (notifyErr) {
      notificationWarning = 'The attendee was added, but their in-app notification could not be delivered. Please retry the invitation.';
      console.warn('[teamMeeting] add-attendee notification failed', notifyErr?.message || notifyErr);
    }

    res.json({
      ok: true,
      userId,
      eventId: row.id,
      notificationSent: !notificationWarning,
      notificationWarning,
      emailInvitationQueued: personalInvite.delivery_status === 'pending',
      displayName: displayNameFromUser(newAttendee) || newAttendee.email || `User ${userId}`
    });
  } catch (e) {
    next(e);
  }
};

export const trainingInviteCandidates = async (req,res,next) => {
  try {
    const {event,proctor}=await trainingAccess(Number(req.params.eventId),req.user,{visible:true});
    if (!proctor && !['admin','super_admin','superadmin','support'].includes(String(req.user.role || '').toLowerCase())) return res.status(403).json({error:{message:'Only trainers or agency administrators may invite staff.'}});
    res.json({users:await activeTrainingStaff(event.agency_id)});
  } catch(error) { next(error); }
};

/** Host live control: turn waiting room off (admit current waiters) or back on. */
export const setTeamMeetingWaitingRoomLive = async (req, res, next) => {
  try {
    const ref = String(req.params.eventId || '').trim();
    const row = await ProviderScheduleEvent.resolveByJoinRef(ref)
      || (/^\d+$/.test(ref) ? await ProviderScheduleEvent.findById(Number(ref)) : null);
    if (!row?.id) return res.status(404).json({ error: { message: 'Event not found' } });
    const eventId = Number(row.id);
    const actorUserId = Number(req.user?.id || 0);
    if (!(await isMeetingHost(row,actorUserId))) {
      return res.status(403).json({ error: { message: 'Only the host can change the waiting room' } });
    }
    const enabled = !(req.body?.enabled === false || req.body?.enabled === 0 || req.body?.enabled === '0');
    const admitWaiting = req.body?.admitWaiting !== false;
    await ProviderScheduleEvent.updateForProvider({
      eventId,
      providerId: actorUserId,
      waitingRoomEnabled: enabled,
      updatedByUserId: actorUserId
    });

    let admittedCount = 0;
    if (!enabled && admitWaiting) {
      const waiters = await listWaitingLobbyPresence(eventId, {
        excludeUserIds: [Number(row.provider_id || 0)]
      });
      for (const p of waiters || []) {
        // eslint-disable-next-line no-await-in-loop
        const ok = await admitJoinIdentity({
          eventId,
          userId: p.userId || null,
          joinIdentity: p.joinIdentity
        });
        if (ok) admittedCount += 1;
      }
    }
    let attendance = null;
    if (!enabled && admitWaiting) {
      try {
        attendance = await commenceTeamMeetingAttendance({ eventRow: row, eventId });
      } catch (e) {
        console.warn('[teamMeeting] attendance open on waiting-room release failed', e?.message || e);
      }
    }
    const fresh = await ProviderScheduleEvent.findById(eventId);
    res.json({
      ok: true,
      waitingRoomEnabled: isWaitingRoomEnabled(fresh || row),
      admittedCount,
      meetingCommenced: !enabled && admitWaiting,
      attendanceStartedCount: Number(attendance?.opened || 0)
    });
  } catch (e) {
    next(e);
  }
};

export const getTeamMeetingAdmissionStatus = async (req, res, next) => {
  try {
    const ref = String(req.params.eventId || '').trim();
    const row = await ProviderScheduleEvent.resolveByJoinRef(ref);
    if (!row?.id) return res.status(404).json({ error: { message: 'Event not found' } });

    const unavailable = roomUnavailable({ ...row, meeting_completed_at: null });
    if (unavailable) return res.status(unavailable.status).json({ error: unavailable.error });

    const actorUserId = Number(req.user?.id || 0);
    const guestJoin = await resolveInterviewGuestJoin(row, ref, actorUserId);
    if (actorUserId && !guestJoin) {
      const ok = isInterviewMeeting(row)
        ? await canAccessInterviewMeeting(req, row)
        : await canJoinTeamMeeting(row, actorUserId);
      if (!ok) return res.status(403).json({ error: { message: 'Access denied' } });
    } else if (!guestJoin) {
      return res.status(401).json({ error: { message: 'Not authenticated' } });
    }

    const guestBlock = await interviewGuestAccessBlock(row, {
      actorUserId, tokenRole: ProviderScheduleEvent.classifyJoinTokenRole(row, ref)
    });
    if (guestBlock) return res.status(guestBlock.status).json(guestBlock.body);

    const waitingRoomOn = isWaitingRoomEnabled(row);
    const trainingStatusOnly = req.query?.statusOnly === '1' && isScheduledTraining(row);
    const transcriptArtifact = trainingStatusOnly
      ? await ProviderScheduleEventArtifact.transcriptControls(row.id)
      : await ProviderScheduleEventArtifact.findByEventId(row.id);
    const transcriptState = {
      startedAt: transcriptArtifact?.transcript_started_at || null,
      paused: !!Number(transcriptArtifact?.transcript_paused || 0),
      stoppedAt: transcriptArtifact?.transcript_stopped_at || null,
      stoppedByName: transcriptArtifact?.transcript_stopped_by_name || null
    };
    const meetingCompletedAt = row.meeting_completed_at || null;

    if (meetingCompletedAt) {
      const closure = await meetingClosureDetails(row);
      return res.json({
        transcriptState,
        admitted: false,
        roomMode: 'ended',
        meetingCompleted: true,
        attendanceTrackingEnabled: isAttendanceTrackingEnabledForEvent(row),
      meetingSettings: eventMeetingSettings(row),
        ...closure,
        lobbyEnabledForSession: waitingRoomOn,
        waitingRoomEnabled: waitingRoomOn
      });
    }

    // A connected training room only needs closure and transcript state. Admission
    // (including credentials and attendance) is reserved for the lobby-to-room transition.
    if (trainingStatusOnly) {
      return res.json({
        meetingCompleted: false,
        waitingRoomEnabled: waitingRoomOn,
        transcriptState,
        attendanceTrackingEnabled: isAttendanceTrackingEnabledForEvent(row)
      });
    }

    const identity = guestJoin
      ? (interviewGuestIdentityFromRow(row) || `guest-iv-${row.id}`)
      : `user-${actorUserId}`;
    const isHost = await isMeetingHost(row, actorUserId);
    const isInterviewer = !!(isInterviewMeeting(row) && actorUserId && !guestJoin
      && await canAccessInterviewMeeting(req, row));
    if (isHost || isInterviewer) {
      await admitJoinIdentity({
        eventId: row.id,
        userId: actorUserId,
        joinIdentity: identity
      });
      return res.json({
        transcriptState,
        admitted: true,
        roomMode: 'main',
        meetingCompleted: false,
        meetingCompletedAt: null,
        attendanceTrackingEnabled: isAttendanceTrackingEnabledForEvent(row),
      meetingSettings: eventMeetingSettings(row),
        lobbyEnabledForSession: waitingRoomOn,
        waitingRoomEnabled: waitingRoomOn
      });
    }

    let admitted = await isUserAdmitted({
      eventId: row.id,
      userId: actorUserId,
      joinIdentity: identity
    });

    // Host turned waiting room off — auto-admit and mint main-room token below.
    if (!waitingRoomOn && !admitted) {
      await admitJoinIdentity({
        eventId: row.id,
        userId: actorUserId || null,
        joinIdentity: identity
      });
      admitted = true;
    }

    if (!admitted) {
      const hostStatus = await buildTeamMeetingHostStatus(row);
      const waitingPrep = guestJoin ? {} : await buildTeamMeetingWaitingPrep(row.id, {
        sessionTitle: String(row.title || '').trim() || null,
        kind: row.kind
      });
      return res.json({
        transcriptState,
        admitted: false,
        roomMode: 'lobby',
        meetingCompleted: false,
        meetingCompletedAt: null,
        attendanceTrackingEnabled: isAttendanceTrackingEnabledForEvent(row),
      meetingSettings: eventMeetingSettings(row),
        lobbyEnabledForSession: waitingRoomOn,
        waitingRoomEnabled: waitingRoomOn,
        sessionTitle: waitingPrep.sessionTitle || String(row.title || '').trim() || null,
        ...hostStatus,
        ...waitingPrep
      });
    }

    // Mint main-room credentials after admit.
    const projectId = resolveVideoProjectId();
    const kindNorm = String(row.kind || '').toUpperCase();
    const roomName = row.twilio_room_unique_name
      || (kindNorm === 'HUDDLE' ? `huddle-${row.id}` : `team-meeting-${row.id}`);
    let vonageSessionId = String(row.twilio_room_sid || '').trim() || null;
    if (!vonageSessionId) {
      const roomResult = await (dialInConfigured() ? createOrGetMeetingRoom('team-meeting', Number(row.id), roomName) : createOrGetRoomByUniqueName(roomName));
      vonageSessionId = roomResult?.sid || roomResult?.roomSid || null;
      if (vonageSessionId) {
        await ProviderScheduleEvent.setVideoRoom(row.id, {
          roomSid: vonageSessionId,
          uniqueName: roomName
        });
      }
    }
    if (!vonageSessionId) {
      return res.status(500).json({ error: { message: 'Failed to create or get video room' } });
    }

    const actor = actorUserId ? await User.findById(actorUserId) : null;
    const displayName = guestJoin
      ? await interviewGuestDisplayName(row)
      : (displayNameFromUser(actor) || `User ${actorUserId}`);
    const profilePhotoUrl = actorUserId ? await profilePhotoUrlForUserId(actorUserId) : null;
    const token = await createAccessTokenAsync({
      roomSid: vonageSessionId,
      identity,
      metadata: {
        role: 'participant',
        roleLabel: guestJoin ? 'Applicant' : 'Participant',
        eventId: row.id,
        displayName,
        profilePhotoUrl
      }
    });
    if (!token) {
      return res.status(500).json({ error: { message: 'Failed to generate access token' } });
    }

    if (actorUserId) {
      try {
        await openParticipantAttendance(row, actorUserId, identity);
      } catch (e) {
        console.warn('[teamMeeting] open attendance on admit-status failed', e?.message || e);
      }
    }

    res.json({
      transcriptState,
      admitted: true,
      roomMode: 'main',
      meetingCompleted: false,
      meetingCompletedAt: null,
      token: String(token).trim(),
      sessionId: vonageSessionId,
      applicationId: projectId,
      apiKey: projectId,
      roomName,
      roomSid: vonageSessionId,
      identity,
      displayName,
      roleLabel: guestJoin ? 'Applicant' : 'Participant',
      profilePhotoUrl,
      isHost: false,
      eventId: Number(row.id),
      attendanceTrackingEnabled: isAttendanceTrackingEnabledForEvent(row),
      meetingSettings: eventMeetingSettings(row),
      lobbyEnabledForSession: waitingRoomOn,
      waitingRoomEnabled: waitingRoomOn,
      diagnostics: getVideoClientDiagnostics({ token, sessionId: vonageSessionId })
    });
  } catch (e) {
    next(e);
  }
};

/**
 * Set recording rules: host-only (host's screen + audio) or record all.
 */
export const setTeamMeetingRecordingRules = async (req, res, next) => {
  try {
    if (!isVideoConfigured()) {
      return res.status(503).json({ error: { message: 'Video is not configured' } });
    }

    const eventId = parseInt(req.params.eventId, 10);
    if (!eventId) return res.status(400).json({ error: { message: 'Invalid event id' } });

    const row = await ProviderScheduleEvent.findById(eventId);
    if (!row) return res.status(404).json({ error: { message: 'Event not found' } });

    const kindNorm = String(row.kind || '').toUpperCase();
    if (kindNorm !== 'TEAM_MEETING' && kindNorm !== 'HUDDLE') {
      return res.status(400).json({ error: { message: 'Event is not a team meeting or huddle' } });
    }

    const ok = await canAccessTeamMeeting(req, row);
    if (!ok) return res.status(403).json({ error: { message: 'Access denied' } });

    const actorUserId = Number(req.user?.id || 0);
    if (!actorUserId) return res.status(401).json({ error: { message: 'Not authenticated' } });

    const isHost = await isMeetingHost(row,actorUserId);
    if (!isHost) {
      return res.status(403).json({ error: { message: 'Only the host can change recording settings' } });
    }

    const recordHostOnly = req.body?.recordHostOnly === true;
    const roomSidOrName = row.twilio_room_sid || row.twilio_room_unique_name || (kindNorm === 'HUDDLE' ? `huddle-${eventId}` : `team-meeting-${eventId}`);

    const success = recordHostOnly
      ? await setHostOnlyRecordingRules(roomSidOrName, `user-${actorUserId}`)
      : await setRecordAllRecordingRules(roomSidOrName);

    if (!success) {
      return res.status(500).json({ error: { message: 'Failed to update recording rules' } });
    }

    res.json({ ok: true, recordHostOnly });
  } catch (e) {
    next(e);
  }
};

/**
 * Save client transcript from real-time transcription.
 * Default appends labeled chunks (live speech). Pass replace:true to overwrite (manual edit).
 */
export const saveTeamMeetingClientTranscript = async (req, res, next) => {
  try {
    const eventId = parseInt(req.params.eventId, 10);
    if (!eventId) return res.status(400).json({ error: { message: 'Invalid event id' } });

    const row = await ProviderScheduleEvent.findById(eventId);
    if (!row) return res.status(404).json({ error: { message: 'Event not found' } });

    const kindNorm = String(row.kind || '').toUpperCase();
    if (kindNorm !== 'TEAM_MEETING' && kindNorm !== 'HUDDLE') {
      return res.status(400).json({ error: { message: 'Event is not a team meeting or huddle' } });
    }

    const ok = await canAccessTeamMeeting(req, row);
    if (!ok) return res.status(403).json({ error: { message: 'Access denied' } });

    const transcript = String(req.body?.transcript || '').trim();
    if (!transcript) return res.status(400).json({ error: { message: 'transcript is required' } });

    const replace = req.body?.replace === true;
    const label = replace ? '' : displayNameFromUser(await User.findById(Number(req.user?.id || 0)));
    const stamped = label ? `[${label}] ${transcript}` : transcript;

    await ProviderScheduleEventArtifact.ensureTagged({ eventId });
    try {
      const control = await ProviderScheduleEventArtifact.findByEventId(eventId);
      if (kindNorm === 'TEAM_MEETING' && String(row.meeting_subtype || 'general').toLowerCase() === 'general' && !control?.transcript_started_at && !replace) {
        return res.status(409).json({ error: { message: 'The host must start transcription for this meeting.' } });
      }
      if (control?.transcript_stopped_at && !replace) {
        return res.status(409).json({
          error: { message: 'Transcription was stopped for this meeting.' },
          transcriptStoppedAt: control.transcript_stopped_at,
          transcriptStoppedByName: control.transcript_stopped_by_name || null
        });
      }
      if ((control?.transcript_paused === 1 || control?.transcript_paused === true) && !replace) {
        return res.status(409).json({ error: { message: 'Transcription is paused.' }, transcriptPaused: true });
      }
    } catch (e) {
      if (e?.code !== 'ER_BAD_FIELD_ERROR') throw e;
    }
    const updatedByUserId = Number(req.user?.id || 0) || null;
    const saved = replace
      ? await ProviderScheduleEventArtifact.upsertByEventId({ eventId, transcriptText: stamped.slice(0,120000), updatedByUserId })
      : await ProviderScheduleEventArtifact.appendTranscriptChunk({ eventId, text: stamped, updatedByUserId });
    if (!replace && (saved?.transcript_paused || saved?.transcript_stopped_at)) {
      return res.status(409).json({error:{message:'Transcription is paused or stopped.'}});
    }
    // Ordinary live captions must not wait for an AI request per speaker/chunk.
    // Completion queues the final summary. Manual edits and late caption chunks
    // queue another pass so the shared summary reflects the saved transcript.
    if (replace || row.meeting_completed_at) {
      const { triggerTeamMeetingSummaryFromTranscript } = await import('../services/teamMeetingTranscriptSummary.service.js');
      await triggerTeamMeetingSummaryFromTranscript(eventId).catch((e) => {
        console.error('[TeamMeeting] AI summary from client transcript:', e?.message);
      });
    }
    res.json({ ok: true, eventId, chars: String(saved?.transcript_text || '').length });
  } catch (e) {
    next(e);
  }
};

async function loadMeetingParticipants(event) {
  const eid = Number(event?.id || 0);
  if (!eid) return [];
  const hostId = Number(event.provider_id || 0);
  const [rows] = await pool.execute(
    `SELECT u.id, u.preferred_name, u.first_name, u.last_name, u.email, u.role
     FROM (
       SELECT ? AS user_id
       UNION
       SELECT psa.user_id FROM provider_schedule_event_attendees psa WHERE psa.event_id = ?
       UNION SELECT candidate_user_id FROM hiring_interviews WHERE provider_schedule_event_id=?
     ) x
     JOIN users u ON u.id = x.user_id
     ORDER BY u.last_name ASC, u.first_name ASC`,
    [hostId || 0, eid, eid]
  );
  return (rows || []).map((r) => ({
    id: Number(r.id),
    firstName: r.first_name,
    lastName: r.last_name,
    name: displayNameFromUser(r),
    email: r.email || null,
    role: r.role || null,
    isHost: Number(r.id) === hostId
  }));
}

function syncEscalationStatusFromActionItem(prevItem, nextItem) {
  const ticketId = Number(nextItem?.escalationTicketId || prevItem?.escalationTicketId || 0);
  if (!ticketId) return null;
  const wasDone = !!prevItem?.done;
  const isDone = !!nextItem?.done;
  if (!wasDone && isDone) return { ticketId, status: 'resolved' };
  if (wasDone && !isDone) return { ticketId, status: 'under_review' };
  return null;
}

/** GET /api/team-meetings/:eventId/workspace */
export const getTeamMeetingWorkspace = async (req, res, next) => {
  try {
    const eventId = parseInt(req.params.eventId, 10);
    if (!eventId) return res.status(400).json({ error: { message: 'Invalid event id' } });
    const event = await ProviderScheduleEvent.findById(eventId);
    const kind = String(event?.kind || '').toUpperCase();
    if (!event || !['TEAM_MEETING', 'HUDDLE'].includes(kind)) {
      return res.status(404).json({ error: { message: 'Meeting not found' } });
    }
    if (!(await canAccessTeamMeeting(req, event))) {
      return res.status(403).json({ error: { message: 'Access denied' } });
    }
    const artifact = await ProviderScheduleEventArtifact.findByEventId(eventId);
    const workspace = ProviderScheduleEventArtifact.toWorkspaceDto(artifact);
    const participants = await loadMeetingParticipants(event);
    const subtypeRaw = String(event.meeting_subtype || 'general').toLowerCase();
    const meetingSubtype = (subtypeRaw === 'admin' || ['training', 'town_hall', 'leadership_circle', 'supervisors_meeting'].includes(subtypeRaw) || subtypeRaw === 'interview')
      ? subtypeRaw
      : 'general';
    res.json({
      ok: true,
      eventId,
      meetingSubtype,
      kind,
      attendanceTrackingEnabled: isAttendanceTrackingEnabledForEvent(event),
      title: String(event.title || '').trim() || null,
      participants,
      meetingSettings: eventMeetingSettings(event),
      ...teamMeetingGuestLinkStatus(event),
      workspace
    });
  } catch (e) {
    next(e);
  }
};

/** POST /api/team-meetings/:eventId/workspace */
export const upsertTeamMeetingWorkspace = async (req, res, next) => {
  try {
    const eventId = parseInt(req.params.eventId, 10);
    if (!eventId) return res.status(400).json({ error: { message: 'Invalid event id' } });
    const event = await ProviderScheduleEvent.findById(eventId);
    const kind = String(event?.kind || '').toUpperCase();
    if (!event || !['TEAM_MEETING', 'HUDDLE'].includes(kind)) {
      return res.status(404).json({ error: { message: 'Meeting not found' } });
    }
    if (!(await canAccessTeamMeeting(req, event))) {
      return res.status(403).json({ error: { message: 'Access denied' } });
    }

    if (event.meeting_subtype === 'training' && !await isTrainingProctor(event,req.user.id)) return res.status(403).json({error:{message:'Only proctors can update training goals.'}});
    const prev = ProviderScheduleEventArtifact.toWorkspaceDto(
      await ProviderScheduleEventArtifact.findByEventId(eventId)
    );
    const body = req.body || {};
    const workspace = await ProviderScheduleEventArtifact.upsertWorkspace({
      eventId,
      focusTitle: body.focusTitle !== undefined ? body.focusTitle : body.focus_title,
      goals: body.goals !== undefined ? body.goals : body.goalsJson,
      actionItems: body.actionItems !== undefined ? body.actionItems : body.actionItemsJson,
      updatedByUserId: req.user?.id
    });
    await enableMeetingContentSettings('provider_schedule_event', event, {
      goals: body.goals !== undefined || body.goalsJson !== undefined ? workspace.goals : [],
      actionItems: body.actionItems !== undefined || body.actionItemsJson !== undefined ? workspace.actionItems : []
    });

    // Bidirectional: completing/dismissing an escalated action item updates the desk ticket.
    try {
      const prevById = new Map((prev.actionItems || []).map((a) => [String(a.id), a]));
      for (const item of workspace.actionItems || []) {
        const sync = syncEscalationStatusFromActionItem(prevById.get(String(item.id)), item);
        if (!sync) continue;
        // eslint-disable-next-line no-await-in-loop
        await pool.execute(
          `UPDATE support_tickets
           SET escalation_status = ?,
               status = CASE WHEN ? IN ('resolved', 'closed') THEN 'closed' ELSE 'open' END,
               answered_at = CASE WHEN ? IN ('resolved', 'closed') THEN COALESCE(answered_at, CURRENT_TIMESTAMP) ELSE answered_at END
           WHERE id = ? AND COALESCE(ticket_kind, 'support') = 'escalation'`,
          [sync.status, sync.status, sync.status, sync.ticketId]
        );
      }
    } catch (syncErr) {
      console.warn('[teamMeetings] escalation sync from workspace failed', syncErr?.message || syncErr);
    }

    const participants = await loadMeetingParticipants(event);
    res.json({
      ok: true,
      eventId,
      meetingSubtype: (() => {
        const subtypeRaw = String(event.meeting_subtype || 'general').toLowerCase();
        if (subtypeRaw === 'admin' || ['training', 'town_hall', 'leadership_circle', 'supervisors_meeting'].includes(subtypeRaw) || subtypeRaw === 'interview') return subtypeRaw;
        return 'general';
      })(),
      participants,
      meetingSettings: eventMeetingSettings(event),
      workspace
    });
  } catch (e) {
    next(e);
  }
};

/** POST /api/team-meetings/:eventId/action-items/:itemId/escalate */
export const escalateTeamMeetingActionItem = async (req, res, next) => {
  try {
    const { isEscalationSubmitterRole } = await import('../constants/orgEscalations.js');
    const role = String(req.user?.role || '').toLowerCase();
    if (!isEscalationSubmitterRole(role)) {
      return res.status(403).json({ error: { message: 'You cannot submit escalations' } });
    }

    const eventId = parseInt(req.params.eventId, 10);
    const itemId = String(req.params.itemId || '').trim();
    if (!eventId || !itemId) {
      return res.status(400).json({ error: { message: 'eventId and itemId are required' } });
    }
    const event = await ProviderScheduleEvent.findById(eventId);
    const kind = String(event?.kind || '').toUpperCase();
    if (!event || kind !== 'TEAM_MEETING') {
      return res.status(404).json({ error: { message: 'Team meeting not found' } });
    }
    if (String(event.meeting_subtype || '').toLowerCase() !== 'admin') {
      return res.status(400).json({ error: { message: 'Escalations can only be added on Admin Meetings.' } });
    }
    if (!(await canAccessTeamMeeting(req, event))) {
      return res.status(403).json({ error: { message: 'Access denied' } });
    }

    const agencyId = Number(event.agency_id || 0);
    if (!agencyId) return res.status(400).json({ error: { message: 'Meeting agency is required' } });

    const workspace = ProviderScheduleEventArtifact.toWorkspaceDto(
      await ProviderScheduleEventArtifact.findByEventId(eventId)
    );
    const item = (workspace.actionItems || []).find((a) => String(a.id) === itemId);
    if (!item) return res.status(404).json({ error: { message: 'Action item not found' } });
    if (item.escalationTicketId) {
      return res.status(409).json({
        error: { message: 'This action item is already linked to an escalation' },
        escalationTicketId: item.escalationTicketId
      });
    }

    const issue = String(req.body?.issue || req.body?.question || item.text || '').trim();
    const recommended = String(req.body?.recommendedResolution || req.body?.recommended_resolution || '').trim();
    if (!issue) return res.status(400).json({ error: { message: 'Issue is required' } });
    if (!recommended) return res.status(400).json({ error: { message: 'Recommended resolution is required' } });

    const rootCause = String(req.body?.rootCause || req.body?.root_cause || '').trim() || null;
    const immediate =
      req.body?.immediateActionRequired === true
      || req.body?.immediateActionRequired === 1
      || req.body?.immediate_action_required === true
      || req.body?.immediate_action_required === 1;
    const subject = String(req.body?.subject || '').trim().slice(0, 255) || issue.slice(0, 80);

    const [insertResult] = await pool.execute(
      `INSERT INTO support_tickets
        (school_organization_id, created_by_user_id, agency_id, subject, question, status, priority,
         ticket_kind, escalation_status, root_cause, recommended_resolution, immediate_action_required,
         linked_schedule_event_id, linked_recurrence_series_id, linked_action_item_id)
       VALUES (?, ?, ?, ?, ?, 'open', ?, 'escalation', 'submitted', ?, ?, ?, ?, ?, ?)`,
      [
        agencyId,
        req.user.id,
        agencyId,
        subject,
        issue,
        immediate ? 'high' : 'medium',
        rootCause,
        recommended,
        immediate ? 1 : 0,
        eventId,
        String(event.recurrence_series_id || '').trim() || null,
        itemId
      ]
    );
    const ticketId = Number(insertResult?.insertId || 0);
    if (!ticketId) return res.status(500).json({ error: { message: 'Failed to create escalation' } });

    // Prefer the action-item assignee as ticket owner; otherwise use chain-of-responsibility routing.
    let claimedByUserId = Number(item.assigneeUserId || item.assignee_user_id || 0) || 0;
    if (!claimedByUserId) {
      try {
        const Agency = (await import('../models/Agency.model.js')).default;
        const agency = await Agency.findById(agencyId);
        const raw = agency?.escalation_routing_json;
        let routing = [];
        try {
          const parsed = typeof raw === 'string' ? JSON.parse(raw || '[]') : raw;
          routing = Array.isArray(parsed) ? parsed : [];
        } catch {
          routing = [];
        }
        for (const step of routing) {
          const type = String(step?.type || '').toLowerCase();
          const value = step?.value;
          if (type === 'user') {
            const uid = parseInt(value, 10);
            if (!uid) continue;
            const [rows] = await pool.execute(
              `SELECT u.id FROM users u
               INNER JOIN user_agencies ua ON ua.user_id = u.id AND ua.agency_id = ?
               WHERE u.id = ? AND COALESCE(u.is_archived, 0) = 0
               LIMIT 1`,
              [agencyId, uid]
            );
            if (rows?.[0]?.id) {
              claimedByUserId = Number(rows[0].id);
              break;
            }
          } else if (type === 'role') {
            const r = String(value || '').toLowerCase();
            if (!r) continue;
            const [rows] = await pool.execute(
              `SELECT u.id FROM users u
               INNER JOIN user_agencies ua ON ua.user_id = u.id AND ua.agency_id = ?
               WHERE LOWER(u.role) = ?
                 AND COALESCE(u.is_archived, 0) = 0
               ORDER BY u.last_name ASC, u.first_name ASC
               LIMIT 1`,
              [agencyId, r]
            );
            if (rows?.[0]?.id) {
              claimedByUserId = Number(rows[0].id);
              break;
            }
          }
        }
      } catch {
        /* optional auto-assign */
      }
    }
    if (claimedByUserId > 0) {
      await pool.execute(
        `UPDATE support_tickets
         SET claimed_by_user_id = ?, claimed_at = CURRENT_TIMESTAMP, escalation_status = 'assigned'
         WHERE id = ?`,
        [claimedByUserId, ticketId]
      );
    }

    const nextActions = (workspace.actionItems || []).map((a) => (
      String(a.id) === itemId
        ? {
            ...a,
            isEscalation: true,
            escalationTicketId: ticketId,
            text: a.text || issue,
            assigneeUserId: claimedByUserId || a.assigneeUserId || null
          }
        : a
    ));
    const saved = await ProviderScheduleEventArtifact.upsertWorkspace({
      eventId,
      actionItems: nextActions,
      updatedByUserId: req.user.id
    });

    res.status(201).json({
      ok: true,
      escalationTicketId: ticketId,
      workspace: saved
    });
  } catch (e) {
    if (e?.code === 'ER_BAD_FIELD_ERROR') {
      return res.status(503).json({
        error: { message: 'Escalation meeting links are not available until migrations 1052–1054 are applied.' }
      });
    }
    next(e);
  }
};

async function canEditMeetingTimeClaims(req, agencyId) {
  const role = String(req.user?.role || '').toLowerCase();
  if (role === 'super_admin' || role === 'superadmin' || role === 'admin') return true;
  const uid = Number(req.user?.id || 0);
  const aid = Number(agencyId || 0);
  if (!uid || !aid) return false;
  try {
    const [rows] = await pool.execute(
      'SELECT has_payroll_access FROM user_agencies WHERE user_id = ? AND agency_id = ? LIMIT 1',
      [uid, aid]
    );
    const v = rows?.[0]?.has_payroll_access;
    return v === 1 || v === true || v === '1';
  } catch {
    return false;
  }
}

function isCompensationEligibleMeeting(event) {
  const configured = eventMeetingSettings(event);
  if (configured) return configured.compensation;
  const kind = String(event?.kind || '').toUpperCase();
  if (kind === 'HUDDLE') return true;
  if (kind !== 'TEAM_MEETING') return false;
  const subtype = String(event?.meeting_subtype || 'general').trim().toLowerCase();
  return subtype === 'admin' || ['town_hall', 'leadership_circle', 'supervisors_meeting'].includes(subtype);
}

/** POST /api/team-meetings/:eventId/complete — host marks session completed (stops pay accrual). */
export const completeTeamMeetingSession = async (req, res, next) => {
  try {
    const eventId = parseInt(req.params.eventId, 10);
    if (!eventId) return res.status(400).json({ error: { message: 'Invalid event id' } });
    const event = await ProviderScheduleEvent.findById(eventId);
    if (!event || !['TEAM_MEETING', 'HUDDLE'].includes(String(event.kind || '').toUpperCase())) {
      return res.status(404).json({ error: { message: 'Meeting not found' } });
    }
    const actorId = Number(req.user?.id || 0);
    if (!await canAccessTeamMeeting(req, event) || !await isMeetingHost(event, actorId)) {
      return res.status(403).json({ error: { message: 'Only the host or a cohost can end this meeting for everyone.' } });
    }
    const { completeMeetingSession } = await import('../services/meetingAttendanceSegments.service.js');
    const result = await completeMeetingSession({ eventId, actorUserId: actorId });
    if (!result?.ok) {
      return res.status(400).json({ error: { message: result?.error || 'Unable to complete meeting' } });
    }

    const completedEvent = await ProviderScheduleEvent.findById(eventId);
    const closure = await meetingClosureDetails(completedEvent || {
      meeting_completed_at: result.meetingCompletedAt,
      meeting_completed_by_user_id: actorId
    });

    // Kick everyone still in the live Vonage room (signal + force-disconnect).
    const roomSid = String(event.twilio_room_sid || '').trim();
    let videoEnd = null;
    if (roomSid) {
      try {
        videoEnd = await completeRoom(roomSid, closure);
      } catch (e) {
        console.warn('[teamMeeting] completeRoom failed', e?.message || e);
      }
    }

    // End-of-meeting AI summary from whatever transcript was captured.
    let summary = null;
    try {
      const { triggerTeamMeetingSummaryFromTranscript } = await import('../services/teamMeetingTranscriptSummary.service.js');
      summary = await triggerTeamMeetingSummaryFromTranscript(eventId);
    } catch (e) {
      console.warn('[teamMeeting] summary after complete failed', e?.message || e);
      summary = { ok: false, error: e?.message || 'summary_failed' };
    }

    res.json({ ...result, ...closure, videoEnd, summary });
  } catch (e) {
    next(e);
  }
};

function mysqlNowDateTimeLocal() {
  const d = new Date();
  const p2 = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`;
}

/** POST /api/team-meetings/:eventId/enable-attendance-tracking — host opt-in for general meetings */
export const enableTeamMeetingAttendanceTracking = async (req, res, next) => {
  try {
    const eventId = parseInt(req.params.eventId, 10);
    if (!eventId) return res.status(400).json({ error: { message: 'Invalid event id' } });
    const event = await ProviderScheduleEvent.findById(eventId);
    const kind = String(event?.kind || '').toUpperCase();
    if (!event || !['TEAM_MEETING', 'HUDDLE'].includes(kind)) {
      return res.status(404).json({ error: { message: 'Meeting not found' } });
    }
    const actorId = Number(req.user?.id || 0);
    if (!actorId) return res.status(401).json({ error: { message: 'Not authenticated' } });
    const role = String(req.user?.role || '').toLowerCase();
    const isHost = await isMeetingHost(event,actorId)
      || actorId === Number(event.created_by_user_id || 0);
    const isPrivileged = [
      'super_admin',
      'superadmin',
      'admin',
      'support',
      'staff',
      'clinical_practice_assistant'
    ].includes(role);
    if (!isHost && !isPrivileged) {
      return res.status(403).json({ error: { message: 'Only the host or admin can enable attendance tracking.' } });
    }

    const subtype = String(event.meeting_subtype || 'general').trim().toLowerCase();
    if (kind === 'HUDDLE' || subtype === 'admin' || ['town_hall', 'leadership_circle', 'supervisors_meeting'].includes(subtype)) {
      return res.json({
        ok: true,
        eventId,
        attendanceTrackingEnabled: true,
        alreadyEnabled: true
      });
    }

    const {
      enableAttendanceTrackingForEvent,
      syncAttendanceSegmentsWithPresence
    } = await import('../services/meetingAttendanceSegments.service.js');
    const result = await enableAttendanceTrackingForEvent(eventId, { actorUserId: actorId });
    if (!result?.ok) {
      return res.status(400).json({ error: { message: result?.error || 'Unable to enable tracking' } });
    }

    await ProviderScheduleEventArtifact.ensureTagged({ eventId, updatedByUserId: actorId });
    try {
      await pool.execute(
        `UPDATE provider_schedule_event_artifacts
         SET transcript_paused = 0,
             updated_by_user_id = ?,
             updated_at = CURRENT_TIMESTAMP
         WHERE event_id = ? AND transcript_stopped_at IS NULL`,
        [actorId, eventId]
      );
    } catch (e) {
      if (e?.code !== 'ER_BAD_FIELD_ERROR') throw e;
    }

    try {
      await syncAttendanceSegmentsWithPresence(eventId, { staleSeconds: JOIN_PRESENCE_STALE_SECONDS });
    } catch (e) {
      console.warn('[teamMeeting] sync on enable tracking failed', e?.message || e);
    }

    const refreshed = await ProviderScheduleEvent.findById(eventId);
    res.json({
      ok: true,
      eventId,
      attendanceTrackingEnabled: isAttendanceTrackingEnabledForEvent(refreshed),
      enabled: !!result.enabled,
      alreadyEnabled: !!result.alreadyEnabled
    });
  } catch (e) {
    if (e?.code === 'ER_BAD_FIELD_ERROR') {
      return res.status(503).json({
        error: { message: 'Attendance tracking opt-in requires migration 1096.' }
      });
    }
    next(e);
  }
};

/** POST /api/team-meetings/:eventId/transcript-control — start | pause | resume | stop */
export const postTeamMeetingTranscriptControl = async (req, res, next) => {
  try {
    const eventId = parseInt(req.params.eventId, 10);
    if (!eventId) return res.status(400).json({ error: { message: 'Invalid event id' } });
    const event = await ProviderScheduleEvent.findById(eventId);
    if (!event || !['TEAM_MEETING', 'HUDDLE'].includes(String(event.kind || '').toUpperCase())) {
      return res.status(404).json({ error: { message: 'Meeting not found' } });
    }
    const actorId = Number(req.user?.id || 0);
    if (!actorId) return res.status(401).json({ error: { message: 'Not authenticated' } });
    const role = String(req.user?.role || '').toLowerCase();
    const isHost = await isMeetingHost(event,actorId) || actorId === Number(event.created_by_user_id || 0);
    const isPrivileged = ['super_admin', 'superadmin', 'admin', 'support', 'staff', 'clinical_practice_assistant'].includes(role);
    if (!isHost && !isPrivileged) {
      return res.status(403).json({ error: { message: 'Only the host or admin can control transcription.' } });
    }
    if (!(await canAccessTeamMeeting(req, event))) {
      return res.status(403).json({ error: { message: 'Access denied' } });
    }

    const action = String(req.body?.action || '').trim().toLowerCase();
    if (!['start', 'pause', 'resume', 'stop'].includes(action)) {
      return res.status(400).json({ error: { message: "action must be 'start', 'pause', 'resume', or 'stop'" } });
    }

    await ProviderScheduleEventArtifact.ensureTagged({ eventId, updatedByUserId: actorId });
    const existing = await ProviderScheduleEventArtifact.findByEventId(eventId);
    if (existing?.transcript_stopped_at && action !== 'stop') {
      return res.status(400).json({
        error: { message: 'Transcription was stopped and cannot be resumed.' },
        transcriptStoppedAt: existing.transcript_stopped_at,
        transcriptStoppedByName: existing.transcript_stopped_by_name || null
      });
    }

    const displayName = String(req.body?.displayName || displayNameFromUser(req.user) || '').trim().slice(0, 255)
      || `User ${actorId}`;

    if (action === 'start') {
      await pool.execute(`UPDATE provider_schedule_event_artifacts
        SET transcript_revision=transcript_revision+1, transcript_started_at=COALESCE(transcript_started_at,UTC_TIMESTAMP()),
            transcript_paused=0, updated_by_user_id=?, updated_at=CURRENT_TIMESTAMP
        WHERE event_id=? AND transcript_stopped_at IS NULL`,[actorId,eventId]);
    } else if (action === 'pause') {
      await pool.execute(
        `UPDATE provider_schedule_event_artifacts
         SET transcript_revision=transcript_revision+1, transcript_paused = 1, updated_by_user_id = ?, updated_at = CURRENT_TIMESTAMP
         WHERE event_id = ? LIMIT 1`,
        [actorId, eventId]
      );
    } else if (action === 'resume') {
      await pool.execute(
        `UPDATE provider_schedule_event_artifacts
         SET transcript_revision=transcript_revision+1, transcript_paused = 0, updated_by_user_id = ?, updated_at = CURRENT_TIMESTAMP
         WHERE event_id = ? LIMIT 1`,
        [actorId, eventId]
      );
    } else {
      await pool.execute(
        `UPDATE provider_schedule_event_artifacts
         SET transcript_revision=transcript_revision+1, transcript_paused = 0,
             transcript_stopped_at = COALESCE(transcript_stopped_at, ?),
             transcript_stopped_by_user_id = COALESCE(transcript_stopped_by_user_id, ?),
             transcript_stopped_by_name = COALESCE(transcript_stopped_by_name, ?),
             updated_by_user_id = ?,
             updated_at = CURRENT_TIMESTAMP
         WHERE event_id = ? LIMIT 1`,
        [mysqlNowDateTimeLocal(), actorId, displayName, actorId, eventId]
      );
    }

    const artifact = await ProviderScheduleEventArtifact.findByEventId(eventId);
    res.json({
      ok: true,
      eventId,
      action,
      transcriptStartedAt: artifact?.transcript_started_at || null,
      transcriptPaused: !!(artifact?.transcript_paused === 1 || artifact?.transcript_paused === true),
      transcriptStoppedAt: artifact?.transcript_stopped_at || null,
      transcriptStoppedByUserId: artifact?.transcript_stopped_by_user_id
        ? Number(artifact.transcript_stopped_by_user_id)
        : null,
      transcriptStoppedByName: artifact?.transcript_stopped_by_name || null
    });

    if (action === 'stop' && String(event.meeting_subtype || '').toLowerCase() === 'interview') {
      setImmediate(async () => {
        try {
          const { syncInterviewIntelligenceFromEventId } = await import('../services/interviewTranscriptIntelligence.service.js');
          await syncInterviewIntelligenceFromEventId(eventId);
        } catch (err) {
          console.warn('[TeamMeeting] interview intelligence on transcript stop failed:', err?.message);
        }
      });
    }
  } catch (e) {
    if (e?.code === 'ER_BAD_FIELD_ERROR') {
      return res.status(503).json({
        error: { message: 'Transcript control requires migrations 1095 and 1475.' }
      });
    }
    next(e);
  }
};

/** GET /api/team-meetings/admin-log?agencyId= — admin-subtype meetings for agency */
export const listAdminMeetingsLog = async (req, res, next) => {
  try {
    const actorId = Number(req.user?.id || 0);
    if (!actorId) return res.status(401).json({ error: { message: 'Not authenticated' } });
    const agencyId = Number(req.query?.agencyId || 0);
    if (!agencyId) return res.status(400).json({ error: { message: 'agencyId is required' } });

    const role = String(req.user?.role || '').toLowerCase();
    const actorAgencies = await User.getAgencies(actorId);
    const inAgency = (actorAgencies || []).some((a) => Number(a?.id) === agencyId);
    if (!inAgency) return res.status(403).json({ error: { message: 'Access denied' } });
    const allowed = [
      'super_admin', 'superadmin', 'admin', 'support', 'staff',
      'clinical_practice_assistant', 'provider_plus', 'assistant_admin'
    ].includes(role);
    if (!allowed) return res.status(403).json({ error: { message: 'Access denied' } });

    const limitRaw = Number(req.query?.limit || 100);
    const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(Math.floor(limitRaw), 1), 300) : 100;

    const [rows] = await pool.execute(
      `SELECT
         pse.id,
         pse.title,
         pse.start_at,
         pse.end_at,
         pse.meeting_completed_at,
         pse.provider_id,
         pse.created_by_user_id,
         pse.status,
         pse.meeting_subtype,
         CONCAT(COALESCE(host.first_name, ''), ' ', COALESCE(host.last_name, '')) AS host_name,
         COALESCE(att.total_seconds, 0) AS attendance_total_seconds,
         COALESCE(att.max_seconds, 0) AS attendance_max_seconds,
         COALESCE(att.participant_count, 0) AS participant_count,
         a.sensitive_ciphertext,a.sensitive_iv,a.sensitive_auth_tag,a.encryption_key_id,
         CASE
           WHEN TRIM(COALESCE(a.transcript_text, '')) <> ''
             OR TRIM(COALESCE(a.transcript_url, '')) <> '' THEN 1
           ELSE 0
         END AS has_transcript,
         CASE WHEN TRIM(COALESCE(a.summary_text, '')) <> '' THEN 1 ELSE 0 END AS has_summary,
         CASE WHEN EXISTS (
           SELECT 1 FROM video_meeting_activity vma WHERE vma.event_id = pse.id LIMIT 1
         ) THEN 1 ELSE 0 END AS has_activity,
         CASE
           WHEN TRIM(COALESCE(a.focus_title, '')) <> ''
             OR a.goals_json IS NOT NULL
             OR a.action_items_json IS NOT NULL THEN 1
           ELSE 0
         END AS has_workspace
       FROM provider_schedule_events pse
       LEFT JOIN users host ON host.id = pse.provider_id
       LEFT JOIN provider_schedule_event_artifacts a ON a.event_id = pse.id
       LEFT JOIN (
         SELECT
           event_id,
           SUM(total_seconds) AS total_seconds,
           MAX(total_seconds) AS max_seconds,
           COUNT(*) AS participant_count
         FROM agency_meeting_attendance_rollups
         GROUP BY event_id
       ) att ON att.event_id = pse.id
       WHERE pse.agency_id = ?
         AND UPPER(COALESCE(pse.kind, '')) = 'TEAM_MEETING'
         AND LOWER(COALESCE(pse.meeting_subtype, 'general')) IN ('admin','leadership_circle','supervisors_meeting')
         AND UPPER(COALESCE(pse.status, 'ACTIVE')) <> 'CANCELLED'
       ORDER BY pse.start_at DESC
       LIMIT ${limit}`,
      [agencyId]
    );

    const meetings = (rows || []).map((r) => {
      if (r.sensitive_ciphertext) {
        const content = resolveArtifactPlainFields(r);
        r.has_transcript = !!(content.transcriptText || content.transcriptUrl);
        r.has_summary = !!content.summaryText;
        r.has_workspace = !!(content.focusTitle || content.goals.length || content.actionItems.length);
      }
      const startMs = r.start_at ? new Date(r.start_at).getTime() : NaN;
      const endRaw = r.meeting_completed_at || r.end_at;
      const endMs = endRaw ? new Date(endRaw).getTime() : NaN;
      const scheduledDurationSeconds = (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs)
        ? Math.round((endMs - startMs) / 1000)
        : 0;
      return {
        eventId: Number(r.id),
        title: r.title || 'Admin Meeting',
        startAt: r.start_at || null,
        endAt: r.end_at || null,
        meetingCompletedAt: r.meeting_completed_at || null,
        status: r.status || null,
        meetingSubtype: r.meeting_subtype,
        hostUserId: r.provider_id ? Number(r.provider_id) : null,
        hostName: String(r.host_name || '').trim() || null,
        attendanceDurationSeconds: Number(r.attendance_max_seconds || 0),
        attendanceTotalPersonSeconds: Number(r.attendance_total_seconds || 0),
        scheduledDurationSeconds,
        participantCount: Number(r.participant_count || 0),
        hasTranscript: Number(r.has_transcript || 0) === 1,
        hasSummary: Number(r.has_summary || 0) === 1,
        hasActivity: Number(r.has_activity || 0) === 1,
        hasWorkspace: Number(r.has_workspace || 0) === 1
      };
    });

    res.json({ ok: true, agencyId, meetings });
  } catch (e) {
    next(e);
  }
};

/** GET /api/team-meetings/:eventId/attendance */
export const getTeamMeetingAttendance = async (req, res, next) => {
  try {
    const eventId = parseInt(req.params.eventId, 10);
    if (!eventId) return res.status(400).json({ error: { message: 'Invalid event id' } });
    const event = await ProviderScheduleEvent.findById(eventId);
    if (!event || !['TEAM_MEETING', 'HUDDLE'].includes(String(event.kind || '').toUpperCase())) {
      return res.status(404).json({ error: { message: 'Meeting not found' } });
    }
    if (!(await canAccessTeamMeeting(req, event))) {
      return res.status(403).json({ error: { message: 'Access denied' } });
    }
    const attendanceTrackingEnabled = isAttendanceTrackingEnabledForEvent(event);
    if (!attendanceTrackingEnabled) {
      const livePresent = await listLiveMainRoomPresence(event);
      const presentByUser = new Map(livePresent.map((p) => [String(p.userId || p.joinIdentity), p]));

      // Merge in invited attendees and host so the panel can show who hasn't arrived yet.
      const invitedRows = [];
      try {
        const hostId = Number(event.provider_id || 0);
        if (hostId) {
          const [hr] = await pool.execute(
            'SELECT id, first_name, last_name, email FROM users WHERE id = ? LIMIT 1',
            [hostId]
          );
          if (hr?.[0] && !presentByUser.has(String(hostId))) {
            const h = hr[0];
            invitedRows.push({
              userId: hostId,
              name: [h.first_name, h.last_name].filter(Boolean).join(' ').trim() || h.email || `User #${hostId}`,
              isHost: true,
              isPresent: false,
              totalMinutes: null,
              totalSeconds: null,
              segmentCount: 0,
              timingTracked: false
            });
          }
        }
        const [attRows] = await pool.execute(
          `SELECT u.id, u.first_name, u.last_name, u.email
           FROM provider_schedule_event_attendees a
           JOIN users u ON u.id = a.user_id
           WHERE a.event_id = ?`,
          [eventId]
        );
        for (const a of attRows || []) {
          const uid = Number(a.id || 0);
          if (!uid || presentByUser.has(String(uid))) continue;
          invitedRows.push({
            userId: uid,
            name: [a.first_name, a.last_name].filter(Boolean).join(' ').trim() || a.email || `User #${uid}`,
            isHost: false,
            isPresent: false,
            totalMinutes: null,
            totalSeconds: null,
            segmentCount: 0,
            timingTracked: false
          });
        }
      } catch { /* best-effort */ }

      const participants = [
        ...livePresent,
        ...invitedRows.sort((a, b) => String(a.name).localeCompare(String(b.name)))
      ];
      const names = livePresent.map((p) => p.name).filter(Boolean);
      return res.json({
        eventId,
        attendanceTrackingEnabled: false,
        timingTracked: false,
        participants,
        copyNamesCsv: names.join(', '),
        copyNamesWithTimeCsv: '',
        meetingCompletedAt: event.meeting_completed_at || null
      });
    }
    if (isScheduledTraining(event)) {
      // Admission and heartbeats already open the attendee's segment. A roster
      // read should only expire disconnected participants, never admit lobby users.
      await pruneStaleJoinPresence(eventId);
    } else {
      try {
        const { syncAttendanceSegmentsWithPresence } = await import('../services/meetingAttendanceSegments.service.js');
        await syncAttendanceSegmentsWithPresence(eventId, { staleSeconds: JOIN_PRESENCE_STALE_SECONDS });
      } catch (e) {
        console.warn('[teamMeeting] attendance sync on list failed', e?.message || e);
      }
    }
    const { listAttendanceSummary } = await import('../services/meetingAttendanceSegments.service.js');
    const summary = await listAttendanceSummary(eventId);
    const { meetingParticipantRows } = await import('../services/meetingParticipants.service.js');
    const preferences = await meetingParticipantRows(event);
    const canSeeDeclined = canViewDeclinedMeetingParticipants(event,req.user,preferences);
    for (const participant of summary?.participants || []) {
      const pref=preferences.find(p=>Number(p.id)===Number(participant.userId));
      if(pref)Object.assign(participant,{isRequired:!!pref.is_required,isCohost:!!pref.is_cohost,...(canSeeDeclined || pref.rsvp!=='declined' ? {rsvp:pref.rsvp} : {})});
    }
    res.json({
      ...(summary || { eventId, participants: [], copyNamesCsv: '', copyNamesWithTimeCsv: '' }),
      attendanceTrackingEnabled: true,
      timingTracked: true
    });
  } catch (e) {
    next(e);
  }
};

/** GET /api/team-meetings/:eventId/time-claims */
export const getTeamMeetingTimeClaims = async (req, res, next) => {
  try {
    const eventId = parseInt(req.params.eventId, 10);
    if (!eventId) return res.status(400).json({ error: { message: 'Invalid event id' } });
    const event = await ProviderScheduleEvent.findById(eventId);
    if (!event || !['TEAM_MEETING', 'HUDDLE'].includes(String(event.kind || '').toUpperCase())) {
      return res.status(404).json({ error: { message: 'Meeting not found' } });
    }
    if (!(await canAccessTeamMeeting(req, event))) {
      return res.status(403).json({ error: { message: 'Access denied' } });
    }
    if (!isCompensationEligibleMeeting(event)) {
      return res.json({
        eventId,
        eligible: false,
        canEdit: false,
        rows: []
      });
    }

    try {
      const { rebuildAttendanceRollupsFromSegments } = await import('../services/meetingAttendanceSegments.service.js');
      await rebuildAttendanceRollupsFromSegments(eventId, { syncClaims: true });
    } catch { /* ignore */ }

    const { listAttendanceSummary } = await import('../services/meetingAttendanceSegments.service.js');
    const attendance = await listAttendanceSummary(eventId);
    const [claimRows] = await pool.execute(
      `SELECT *
       FROM payroll_time_claims
       WHERE agency_id = ? AND claim_type = 'meeting_training'
         AND CAST(JSON_UNQUOTE(JSON_EXTRACT(payload_json, '$.scheduleEventId')) AS UNSIGNED) = ?
         AND JSON_UNQUOTE(JSON_EXTRACT(payload_json, '$.source')) = 'meeting_compensation_auto'
       ORDER BY user_id ASC, id DESC`,
      [event.agency_id, eventId]
    );
    const canManageCompensation = canManageMeetingCompensation(req.user);
    const latestByUser = new Map();
    for (const c of claimRows || []) {
      const uid = Number(c.user_id || 0);
      if (!uid || latestByUser.has(uid)) continue;
      let payload = {};
      try {
        payload = typeof c.payload_json === 'string' ? JSON.parse(c.payload_json) : (c.payload_json || {});
      } catch { payload = {}; }
      latestByUser.set(uid, {
        ...(canManageCompensation ? { compensation: await meetingClaimCompensation({ ...c, payload }) } : {}),
        claimId: Number(c.id),
        userId: uid,
        status: c.status,
        claimDate: c.claim_date,
        serviceCode: payload.serviceCode || null,
        meetingType: payload.meetingType || null,
        totalMinutes: Number(payload.totalMinutes || 0) || 0,
        appliedAmount: c.applied_amount != null ? Number(c.applied_amount) : null
      });
    }

    let manualAttendance = [];
    try {
      [manualAttendance] = await pool.execute(`SELECT a.user_id,a.claim_policy,a.covered_claim_id FROM manual_meeting_log_attendees a
        JOIN manual_meeting_logs l ON l.id=a.log_id WHERE l.event_id=?`,[eventId]);
    } catch(error) { if(error.code!=='ER_NO_SUCH_TABLE') throw error; }
    const kind = String(event.kind || '').toUpperCase();
    const hostId = Number(event.provider_id || 0);
    const ids = (attendance?.participants || []).map(p=>Number(p.userId)).filter(Boolean);
    const [identities] = ids.length ? await pool.execute(`SELECT id,role,credential,title,employment_type,has_supervisor_privileges FROM users WHERE id IN (${ids.map(()=>'?').join(',')})`,ids) : [[]];
    const rows = (attendance?.participants || []).map((p) => {
      const claim = latestByUser.get(Number(p.userId)) || null;
      const identity = identities.find(u=>Number(u.id)===Number(p.userId)) || {};
      const unpaidIndirect = isStudentIntern(identity);
      const supervisorMeeting = kind === 'TEAM_MEETING' && ['leadership_circle', 'supervisors_meeting'].includes(String(event.meeting_subtype || '').toLowerCase())
        && (String(identity.role || '').toLowerCase() === 'supervisor' || Number(identity.has_supervisor_privileges) === 1);
      const defaultCode = unpaidIndirect ? 'Unpaid Indirect' : isJacquelyneHuddle(event, p.userId) && utcDateToZonedYmd(event.start_at, event.event_timezone) >= JACQUELYNE_TIME_START ? 'Admin Time' : (kind === 'HUDDLE' && p.isHost) ? huddleHostServiceCode(event,p.role) : supervisorMeeting ? 'Supervisor meeting' : 'MEETING';
      return {
        userId: p.userId,
        name: p.name,
        role: p.role,
        isHost: !!p.isHost,
        attendanceMinutes: p.totalMinutes,
        attendanceSeconds: p.totalSeconds,
        unpaidIndirect,
        manualPolicy: manualAttendance.find(a=>Number(a.user_id)===Number(p.userId))?.claim_policy || null,
        serviceCode: claim?.serviceCode || defaultCode,
        claimId: claim?.claimId || null,
        status: claim?.status || null,
        totalMinutes: claim?.totalMinutes ?? p.totalMinutes,
        ...(canManageCompensation ? { compensation: claim?.compensation || null } : {}),
        claimDate: claim?.claimDate || null
      };
    });

    const canEdit = await canEditMeetingTimeClaims(req, event.agency_id);
    res.json({
      eventId,
      eligible: true,
      canEdit,
      canManageCompensation,
      meetingCompletedAt: attendance?.meetingCompletedAt || null,
      ...(await meetingClosureDetails(event)),
      rows: canEdit ? rows : rows.filter(r=>Number(r.userId)===Number(req.user.id))
    });
  } catch (e) {
    next(e);
  }
};

/** PATCH /api/team-meetings/:eventId/time-claims/:claimId */
export const patchTeamMeetingTimeClaim = async (req, res, next) => {
  try {
    const eventId = parseInt(req.params.eventId, 10);
    const claimId = parseInt(req.params.claimId, 10);
    if (!eventId || !claimId) return res.status(400).json({ error: { message: 'Invalid ids' } });
    const event = await ProviderScheduleEvent.findById(eventId);
    if (!event || !isCompensationEligibleMeeting(event)) {
      return res.status(404).json({ error: { message: 'Eligible meeting not found' } });
    }
    if (!(await canAccessTeamMeeting(req, event)) || !(await canEditMeetingTimeClaims(req, event.agency_id))) {
      return res.status(403).json({ error: { message: 'Only admin, super admin, or payroll can edit meeting time claims.' } });
    }

    const PayrollTimeClaim = (await import('../models/PayrollTimeClaim.model.js')).default;
    const claim = await PayrollTimeClaim.findById(claimId);
    if (!claim || Number(claim.agency_id) !== Number(event.agency_id)) return res.status(404).json({ error: { message: 'Time claim not found' } });
    const payload = claim.payload || {};
    if (Number(payload.scheduleEventId || 0) !== eventId) {
      return res.status(400).json({ error: { message: 'Claim does not belong to this meeting' } });
    }
    if (String(payload.source || '') !== 'meeting_compensation_auto') {
      return res.status(400).json({ error: { message: 'Only auto meeting compensation claims can be edited here' } });
    }
    const status = String(claim.status || '').toLowerCase();
    if (!['submitted', 'deferred', 'rejected', 'withdrawn', 'needs_changes'].includes(status)) {
      return res.status(400).json({ error: { message: 'Only unapproved claims can be edited' } });
    }

    const mins = Number(req.body?.totalMinutes ?? req.body?.total_minutes);
    if (!(Number.isFinite(mins) && mins >= 0.5)) {
      return res.status(400).json({ error: { message: 'totalMinutes must be at least 0.5' } });
    }
    const nextPayload = {
      ...payload,
      totalMinutes: Math.round(mins * 100) / 100,
      editedByUserId: Number(req.user?.id || 0) || null,
      editedAt: new Date().toISOString(),
      editNote: String(req.body?.note || req.body?.editNote || '').trim().slice(0, 500) || payload.editNote || null
    };
    const updated = await PayrollTimeClaim.resubmit({
      id: claimId,
      payload: nextPayload
    });
    res.json({ ok: true, claim: updated });
  } catch (e) {
    next(e);
  }
};

/** PATCH /api/team-meetings/:eventId/time-claims/:claimId/rate */
export const patchTeamMeetingClaimRate = async (req, res, next) => {
  try {
    if (!canManageMeetingCompensation(req.user)) return res.status(403).json({ error: { message: 'Only admins and superadmins can change meeting compensation.' } });
    const event = await ProviderScheduleEvent.findById(Number(req.params.eventId));
    if (!event || !isCompensationEligibleMeeting(event)) return res.status(404).json({ error: { message: 'Eligible meeting not found.' } });
    if (!(await canAccessTeamMeeting(req, event))) return res.status(403).json({ error: { message: 'Access denied.' } });
    await saveMeetingClaimRate({ actor: req.user, event, claimId: Number(req.params.claimId), rateType: req.body?.rateType, hourlyRate: req.body?.hourlyRate, reason: req.body?.reason });
    res.json({ ok: true });
  } catch (e) {
    if (e.status) return res.status(e.status).json({ error: { message: e.message } });
    next(e);
  }
};

/** GET /api/team-meetings/:eventId/notes — transcript + summary */
export const getTeamMeetingNotes = async (req, res, next) => {
  try {
    const eventId = parseInt(req.params.eventId, 10);
    if (!eventId) return res.status(400).json({ error: { message: 'Invalid event id' } });
    const event = await ProviderScheduleEvent.findById(eventId);
    if (!event || !['TEAM_MEETING', 'HUDDLE'].includes(String(event.kind || '').toUpperCase())) {
      return res.status(404).json({ error: { message: 'Meeting not found' } });
    }
    if (!(await canAccessTeamMeeting(req, event))) {
      return res.status(403).json({ error: { message: 'Access denied' } });
    }
    const artifact = await ProviderScheduleEventArtifact.findByEventId(eventId);
    res.json({
      eventId,
      transcript: await teamMeetingSpeakerNames(eventId, artifact?.transcript_text),
      summary: hasUnresolvedMeetingReferences(artifact?.summary_text) ? '' : artifact?.summary_text || '',
      summaryStatus: await meetingSummaryStatus('team', eventId, artifact),
      meetingSubtype: String(event.meeting_subtype || 'general').toLowerCase(),
      kind: String(event.kind || '').toUpperCase(),
      transcriptPaused: !!(artifact?.transcript_paused === 1 || artifact?.transcript_paused === true),
      transcriptStoppedAt: artifact?.transcript_stopped_at || null,
      transcriptStoppedByUserId: artifact?.transcript_stopped_by_user_id
        ? Number(artifact.transcript_stopped_by_user_id)
        : null,
      transcriptStoppedByName: artifact?.transcript_stopped_by_name || null
    });
  } catch (e) {
    next(e);
  }
};

export const getMeetingTypeSettings = async (req, res, next) => {
  try {
    const agencyId = Number(req.query.agencyId || 0);
    const role = String(req.user?.role || '').toLowerCase();
    const agencies = await User.getAgencies(req.user.id);
    if (!agencyId || (!['super_admin','superadmin'].includes(role) && !agencies.some(a=>Number(a.id)===agencyId))) return res.status(403).json({error:{message:'Access denied'}});
    const { meetingTypesForAgency } = await import('../services/meetingSettings.service.js');
    res.json({types:await meetingTypesForAgency(agencyId),canEdit:['admin','super_admin','superadmin'].includes(role)});
  } catch (error) { next(error); }
};
export const putMeetingTypeSettings = async (req, res, next) => {
  try {
    const role = String(req.user?.role || '').toLowerCase();
    const agencyId = Number(req.body.agencyId || 0);
    if (!['admin','super_admin','superadmin'].includes(role)) return res.status(403).json({error:{message:'Only administrators can edit meeting types.'}});
    const agencies = await User.getAgencies(req.user.id);
    if (!agencyId || (role==='admin' && !agencies.some(a=>Number(a.id)===agencyId))) return res.status(403).json({error:{message:'Access denied'}});
    const { MEETING_TYPES, normalizeMeetingSettings, defaultMeetingSettings } = await import('../services/meetingSettingsPolicy.js');
    const key = String(req.params.typeKey || '');
    if (!Object.hasOwn(MEETING_TYPES,key)) return res.status(400).json({error:{message:'Invalid meeting type'}});
    const settings = normalizeMeetingSettings(req.body.settings,defaultMeetingSettings(key));
    if (key === 'interview' && settings.compensation === false) return res.status(400).json({error:{message:'Interview staff time is evaluated from recorded attendance, salary coverage and assigned rates.'}});
    await pool.execute('INSERT INTO agency_meeting_types (agency_id,type_key,settings_json,updated_by_user_id) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE settings_json=VALUES(settings_json),updated_by_user_id=VALUES(updated_by_user_id)',[agencyId,key,JSON.stringify(settings),req.user.id]);
    res.json({settings});
  } catch (error) { next(error); }
};

export const getMeetingParticipantPreferences = async (req,res,next) => {
  try {
    const event=await ProviderScheduleEvent.findById(Number(req.params.eventId));
    if(!event || !await canAccessTeamMeeting(req,event))return res.status(403).json({error:{message:'Access denied'}});
    const role=String(req.user.role||'').toLowerCase();
    const admin=['admin','super_admin','superadmin'].includes(role);
    const { meetingParticipantRows }=await import('../services/meetingParticipants.service.js');
    const trainingOrganizer = isScheduledTraining(event) && Number(event.created_by_user_id)===Number(req.user.id) && canScheduleTraining(req.user);
    const canEdit = Number(event.provider_id)===Number(req.user.id) || admin || trainingOrganizer;
    const people=await meetingParticipantRows(event,{includeCompensation:admin, ...(canEdit && event.meeting_subtype==='training' ? {includeTrainingAttendance:true} : {}), ...(canEdit && isAgencyOpenTeamMeeting(event) ? {includeOpenResponses:true} : {})});
    const canSeeDeclined=canViewDeclinedMeetingParticipants(event,req.user,people);
    res.json({rsvpEnabled:meetingRsvpEnabled(event),participants:visibleMeetingRsvpParticipants(people,canSeeDeclined,req.user.id),viewerId:Number(req.user.id),canSeeDeclined,canEdit});
  }catch(error){next(error);}
};
export const updateMyMeetingRsvp = async(req,res,next) => {
  try {
    const event=await ProviderScheduleEvent.findById(Number(req.params.eventId));
    if (!event || (!await canAccessTeamMeeting(req,event) && !await canJoinAgencyOpenTeamMeeting(event, req.user.id))) {
      return res.status(403).json({error:{message:'Access denied'}});
    }
    const {saveMeetingSelfRsvp}=await import('../services/meetingSelfRsvp.service.js');
    res.json(await saveMeetingSelfRsvp(event,Number(req.user.id),req.body?.response));
  } catch(error) { if(error.status) return res.status(error.status).json({error:{message:error.message}});next(error); }
};

export const putMeetingParticipantPreferences = async (req,res,next) => {
  try {
    const event=await ProviderScheduleEvent.findById(Number(req.params.eventId));
    if(!event || !await canAccessTeamMeeting(req,event))return res.status(403).json({error:{message:'Access denied'}});
    if(isScheduledTraining(event) && !await hasActiveMeetingMembership(event.agency_id,req.user.id))return res.status(403).json({error:{message:'Active training agency membership required.'}});
    const admin=['admin','super_admin','superadmin'].includes(String(req.user.role||'').toLowerCase());
    const trainingOrganizer = isScheduledTraining(event) && Number(event.created_by_user_id)===Number(req.user.id) && canScheduleTraining(req.user);
    if(Number(event.provider_id)!==Number(req.user.id)&&!admin&&!trainingOrganizer)return res.status(403).json({error:{message:'Only the scheduler or an administrator may change participants.'}});
    const { meetingParticipantRows }=await import('../services/meetingParticipants.service.js');
    const participants=await meetingParticipantRows(event,event.meeting_subtype==='training' ? {includeTrainingAttendance:true} : {});const person=participants.find(p=>Number(p.id)===Number(req.params.userId));
    if(!person)return res.status(404).json({error:{message:'Participant not found'}});
    const training = isScheduledTraining(event);
    const recheckOnly = req.body.recheckTrainingPay === true;
    if (recheckOnly && (!training || !(Number(person.trainingSeconds)>0))) {
      return res.status(409).json({error:{message:'Recorded training attendance is required to recheck pay.'}});
    }
    if (!recheckOnly) {
      if(typeof req.body.isRequired!=='boolean'||typeof req.body.isCohost!=='boolean')return res.status(400).json({error:{message:'Required and cohost must be true or false.'}});
      if (person.trainingWalkIn && req.body.isCohost) return res.status(400).json({error:{message:'Invite this participant before assigning co-host access.'}});
      const [candidate]=await pool.execute('SELECT 1 FROM hiring_interviews WHERE provider_schedule_event_id=? AND candidate_user_id=?',[event.id,person.id]);
      if(candidate.length&&req.body.isCohost)return res.status(400).json({error:{message:'An interview candidate cannot be a cohost.'}});
      await pool.execute(`INSERT INTO meeting_participant_preferences (event_id,user_id,is_required,is_cohost) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE is_required=VALUES(is_required),is_cohost=VALUES(is_cohost)`,[event.id,person.id,Number(req.body.isRequired),Number(req.body.isCohost)]);
    }
    if (training && (recheckOnly || req.body.isRequired) && Number(person.trainingSeconds)>0) {
      const { syncCompensationClaimsForEvent } = await import('../services/meetingCompensationClaims.service.js');
      const sync = await syncCompensationClaimsForEvent({eventId:event.id,actorUserId:req.user.id,onlyTrainingUserId:Number(person.id),allowScheduledFallback:false});
      const result = sync.results?.find(item=>Number(item.userId)===Number(person.id));
      const known = /^(existing_(approved|paid|deferred|needs_changes|rejected|withdrawn)_claim|sync_in_progress|unpaid_training|optional_training|intern_unpaid_indirect|no_minutes|cancelled|manual_covered)$/;
      const reason = result?.error || sync.error;
      const status = result?.created || result?.updated ? 'submitted' : known.test(reason) ? reason : 'payroll_review_needed';
      return res.json({ok:true,trainingClaim:status});
    }
    res.json({ok:true});
  }catch(error){next(error);}
};


async function secureTeamTranscriptionContext(req) {
  // Revalidate the invitation on every check, including after speech processing,
  // so ending applicant access invalidates an upload already in flight.
  let applicant = null;
  if (req.interviewApplicant) {
    const { interviewApplicantAccess, requireApplicantInRoom } = await import('../services/interviewApplicantAccess.service.js');
    applicant = await interviewApplicantAccess(req.params.eventId);
    await requireApplicantInRoom(applicant);
  }
  const event = applicant?.event || await ProviderScheduleEvent.findById(Number(req.params.eventId));
  const eventId = event?.id;
  if (!event || !['TEAM_MEETING','HUDDLE'].includes(String(event.kind).toUpperCase()) || (!applicant && !await canAccessTeamMeeting(req,event))) {
    throw Object.assign(new Error('Meeting not found or access denied.'),{status:403});
  }
  requireSessionPrivacyConfiguration();
  const finalPhoneCapture = Number.isFinite(req.dialInFinalCaptureAt) && event.meeting_completed_at
    && req.dialInFinalCaptureAt <= parseUtcDate(event.meeting_completed_at).getTime()
    && Date.now() - parseUtcDate(event.meeting_completed_at).getTime() < 120000;
  if (eventMeetingSettings(event)?.transcription === false || (event.meeting_completed_at && !finalPhoneCapture) || String(event.status).toUpperCase()==='CANCELLED') {
    throw Object.assign(new Error('Transcription is unavailable for this meeting.'),{status:409});
  }
  await ProviderScheduleEventArtifact.ensureTagged({eventId});
  const artifact = await ProviderScheduleEventArtifact.findByEventId(eventId);
  const manual = String(event.kind).toUpperCase()==='TEAM_MEETING' && String(event.meeting_subtype || 'general').toLowerCase()==='general';
  return {event,artifact,applicant,state:{allowed:!manual || !!artifact?.transcript_started_at,requested:!manual || !!artifact?.transcript_started_at,
    paused:!!Number(artifact?.transcript_paused),stopped:!!artifact?.transcript_stopped_at,revision:Number(artifact?.transcript_revision || 0),
    reason:manual && !artifact?.transcript_started_at ? 'The host must start transcription.' : null}};
}
export const getTeamMeetingTranscriptionState = async(req,res,next) => {
  try { res.json((await secureTeamTranscriptionContext(req)).state); } catch(error){next(error);}
};
export const appendTeamMeetingAudio = async(req,res,next) => {
  try {
    const {event,state,applicant} = await secureTeamTranscriptionContext(req);
    const revision=Number(req.body?.revision);
    const ensure = current => {
      if (!current.allowed || current.paused || current.stopped || !Number.isInteger(revision) || current.revision!==revision) {
        throw Object.assign(new Error('Transcription is paused, stopped, or its controls changed.'),{status:409});
      }
    };
    ensure(state);
    if (!req.file?.buffer?.length || req.file.buffer.length>10*1024*1024 || !/^(audio\/(webm|ogg|wav|mpeg|mp4)|video\/webm)(;.*)?$/i.test(req.file.mimetype || '')) {
      return res.status(400).json({error:{message:'Send a supported audio segment up to 10 MB.'}});
    }
    const text=String(await transcribeLongAudio({buffer:req.file.buffer,mimeType:req.file.mimetype,languageCode:'en-US'})).trim();
    ensure((await secureTeamTranscriptionContext(req)).state);
    const speaker = await User.findById(applicant ? applicant.interview.candidate_user_id : req.user.id);
    const name = `${displayNameFromUser(speaker) || 'Participant'}${applicant ? ' · Applicant' : req.dialInFinalCaptureAt ? ' · Phone' : ''}`;
    if(text)await ProviderScheduleEventArtifact.appendTranscriptChunk({eventId:event.id,
      text:`[${name}] ${text}`,updatedByUserId:applicant ? null : req.user.id,expectedRevision:revision});
    res.json({ok:true,saved:true});
  }catch(error){next(error);}
};

// Internal stream adapter: HTTP request bodies never populate the capture time.
export function appendPhoneTeamMeetingAudio({ eventId, userId, buffer, revision, capturedAt }) {
  return new Promise((resolve, reject) => appendTeamMeetingAudio({ params: { eventId }, user: { id: userId },
    body: { revision }, file: { buffer, mimetype: 'audio/wav' }, dialInFinalCaptureAt: capturedAt },
    { json: resolve, status: status => ({ json: () => reject(Object.assign(new Error('Phone audio was rejected.'), { status })) }) }, reject));
}
