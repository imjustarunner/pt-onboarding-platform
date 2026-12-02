import pool from '../config/database.js';
import {appointmentVirtualRooms} from './appointmentVirtualRoom.service.js';
import User from '../models/User.model.js';
import Appointment from '../models/Appointment.model.js';
import { appointmentHasStarted } from '../utils/appointmentVideoPolicy.js';
import { googleSpaceConference } from '../utils/googleMeetingConference.js';
import { allowGoogleSessionGuests, createGoogleSession, readGoogleSession, retireGoogleSession } from './auricwell/sessionTransports.js';
import { managedDomain } from './managedWorkspaceGroupPolicy.js';
import { nluTutoringVideoChoice } from './nluTutoringVideoChoice.service.js';
import { assertClinicalWorkActive } from './clinicalWorkArchiveRead.service.js';
import { usesGoogleSchedule } from './scheduleCalendarPolicy.service.js';

const activeStatuses = ['scheduled', 'confirmed', 'client_confirmed', 'in_progress'];
const meetingCode = url => /^https:\/\/meet\.google\.com\/([a-z]{3}-[a-z]{4}-[a-z]{3})$/.exec(String(url || ''))?.[1];
const conflict = message => Object.assign(new Error(message), { status: 409 });

async function providerMeetOrganizer(providerUserId, agencyId, db) {
  const provider = await User.findById(providerUserId);
  if (!provider) return null;
  if (await usesGoogleSchedule(provider)) return provider.email;
  const [[agency]] = await db.execute(
    'SELECT id, slug, is_active, organization_type, feature_flags FROM agencies WHERE id = ?', [agencyId]);
  const domain = agency && managedDomain(agency);
  const workEmail = String(provider.work_email || '').trim().toLowerCase();
  // Converted providers no longer own a licensed Google Workspace mailbox.
  // Use the app's configured organizer, as the practice EHR already does.
  if (domain && Number(provider.login_is_group_email) === 1 && workEmail.endsWith(`@${domain}`)) {
    const { platformIntegrations } = await import('./auricwell/platformIntegrations.js');
    const { settings } = await platformIntegrations();
    return settings.videoProvider === 'google_meet' ? settings.googleOrganizer : null;
  }
  return domain && !Number(provider.login_is_group_email) && workEmail.endsWith(`@${domain}`) ? workEmail : null;
}

// The booking endpoint and a staff retry share the same lock. The retry route
// can pass its already locked connection.
export async function prepareStaffAppointmentMeet(appointment, lockedConnection = null, { allowGuests = false } = {}) {
  const db = lockedConnection || await pool.getConnection();
  const lockName = `counseling_appointment:${appointment.id}`;
  let acquired = false;
  try {
    if (!lockedConnection) {
      const [[result]] = await db.execute('SELECT GET_LOCK(?, 8) AS acquired', [lockName]);
      acquired = Number(result?.acquired) === 1;
      if (!acquired) throw conflict('The meeting link is being prepared. Try again shortly.');
    }
    const current = await Appointment.findById(appointment.id, { executor: db });
    if (current?.videoRoomMode !== 'google_meet'
      || Number(current.providerUserId) !== Number(appointment.providerUserId)
      || Number(current.agencyId) !== Number(appointment.agencyId)
      || !activeStatuses.includes(current.status) || appointmentHasStarted(current.endAt)) {
      throw conflict('This appointment cannot open a Google Meet link.');
    }
    const [[saved]] = await db.execute('SELECT private_meet_url FROM appointments WHERE id=? AND agency_id=? AND provider_user_id=?', [current.id,current.agencyId,current.providerUserId]);
    const shared = await appointmentVirtualRooms.prepare(current, db, async()=>{
      const organizer = await providerMeetOrganizer(current.providerUserId,current.agencyId,db);
      if(!organizer) throw conflict('Google Meet is unavailable for this provider’s workspace.');
      const room = await createGoogleSession(organizer,{privateAccess:true,guestAccess:true});
      return {type:'google_meet',url:room.url,spaceName:room.spaceName || room.name,organizer,guestVerified:true,retire:()=>retireGoogleSession(room)};
    }, meetingCode(saved?.private_meet_url) ? {type:'google_meet',url:saved.private_meet_url,organizer:await providerMeetOrganizer(current.providerUserId,current.agencyId,db)} : null);
    if(shared){
      if(allowGuests && shared.type==='google_meet')await allowGoogleSessionGuests({organizer:shared.organizer || await providerMeetOrganizer(current.providerUserId,current.agencyId,db),meetingCode:meetingCode(shared.url),expectedLink:shared.url});
      return shared.url;
    }
    const existingUrl = await savedStaffAppointmentMeet(current, db);
    if (existingUrl) {
      if (allowGuests) {
        const organizer = await providerMeetOrganizer(current.providerUserId, current.agencyId, db);
        if (!organizer) throw conflict('Google Meet is unavailable for this provider’s workspace.');
        await allowGoogleSessionGuests({ organizer, meetingCode: meetingCode(existingUrl), expectedLink: existingUrl });
      }
      return existingUrl;
    }
    const organizer = await providerMeetOrganizer(current.providerUserId, current.agencyId, db);
    if (!organizer) {
      throw conflict('Google Meet is unavailable for this provider’s workspace.');
    }
    const room = await createGoogleSession(organizer, { privateAccess: true, guestAccess: true });
    try {
      const [updated] = await db.execute(
        `UPDATE appointments SET private_meet_url = ?
         WHERE id = ? AND agency_id = ? AND provider_user_id = ?
           AND private_meet_url IS NULL
           AND video_room_mode = 'google_meet'
           AND status IN ('scheduled', 'confirmed', 'client_confirmed', 'in_progress')`,
        [room.url, current.id, current.agencyId, current.providerUserId]);
      if (!updated.affectedRows) throw conflict('The appointment changed while the link was being created.');
    } catch (error) {
      await retireGoogleSession(room).catch(() => {});
      throw error;
    }
    return room.url;
  } finally {
    if (!lockedConnection) {
      try { if (acquired) await db.execute('SELECT RELEASE_LOCK(?)', [lockName]); }
      finally { db.release(); }
    }
  }
}

export async function regenerateStaffAppointmentMeet(appointment, actorUserId, { expectedRevision = 0, onlyUnverified = false } = {}) {
  await assertClinicalWorkActive({ id:appointment.id, agencyId:appointment.agencyId, archiveResourceType:'appointment' });
  const db = await pool.getConnection();
  const lockName = `counseling_appointment:${appointment.id}`;
  let acquired = false;
  try {
    const [[claim]] = await db.execute('SELECT GET_LOCK(?, 8) AS acquired', [lockName]);
    acquired = Number(claim?.acquired) === 1;
    if (!acquired) throw conflict('The meeting link is being updated. Try again shortly.');
    const load = async () => {
      const current = await Appointment.findById(appointment.id, {executor:db});
      if (!current || Number(current.agencyId) !== Number(appointment.agencyId)
          || Number(current.providerUserId) !== Number(appointment.providerUserId)
          || !activeStatuses.includes(current.status) || appointmentHasStarted(current.startAt)) {
        throw conflict('This appointment changed. Reload it before generating a link.');
      }
      if (current.videoRoomMode === 'google_meet') return current;
      const [[policy]] = await db.execute('SELECT video_room_mode FROM appointments WHERE id=?', [current.id]);
      if (policy?.video_room_mode || !current.providerScheduleEventId || await nluTutoringVideoChoice(current)) {
        throw conflict('This appointment does not use Google Meet.');
      }
      const [[event]] = await db.execute('SELECT google_meet_link FROM provider_schedule_events WHERE id=? AND agency_id=? AND provider_id=?',
        [current.providerScheduleEventId, current.agencyId, current.providerUserId]);
      if (!meetingCode(event?.google_meet_link)) throw conflict('This appointment has no saved Google Meet link.');
      return { ...current, videoRoomMode:null, googleMeetLink:event.google_meet_link };
    };
    const current = await load();
    const result = await appointmentVirtualRooms.regenerate(current, db, async () => {
      const organizer = await providerMeetOrganizer(current.providerUserId, current.agencyId, db);
      if (!organizer) throw conflict('Google Meet is unavailable for this provider’s workspace.');
      const room = await createGoogleSession(organizer, { privateAccess:true, guestAccess:true });
      return { type:'google_meet', ...room, guestVerified:true, retire:() => retireGoogleSession(room) };
    }, actorUserId, expectedRevision, {onlyUnverified,
      verifyGuestAccess:async room => {
        const found = await readGoogleSession({organizer:room.organizer,meetingCode:meetingCode(room.url)});
        if (found.name !== room.spaceName || found.meetingUri !== room.url) throw conflict('The saved Google meeting could not be verified.');
        return found.config?.accessType === 'OPEN' && ['ALL',undefined].includes(found.config?.entryPointAccess);
      },
      verifyCurrent:async()=>{
      const fresh = await load();
      if (String(fresh.startAt) !== String(current.startAt) || String(fresh.videoRoomMode) !== String(current.videoRoomMode)) {
        throw conflict('This appointment changed while the new room was being prepared.');
      }
    }});
    // The new revision is durable before trying to close the previous space.
    // Legacy Calendar links can be shared with unrelated events and are left alone.
    const previous = result.previous;
    if (previous?.type === 'google_meet' && previous.spaceName && previous.organizer) {
      try {
        const old = await readGoogleSession({organizer:previous.organizer,meetingCode:meetingCode(previous.url)});
        if (old.name !== previous.spaceName || old.meetingUri !== previous.url || old.activeConference) return { generated:true, previousRoomNeedsReview:true };
        await retireGoogleSession(previous);
      }
      catch { return { generated:true, previousRoomNeedsReview:true }; }
    }
    return { generated:result.generated === true, skipped:result.skipped === true };
  } finally {
    try { if (acquired) await db.execute('SELECT RELEASE_LOCK(?)', [lockName]); }
    finally { db.release(); }
  }
}

export async function savedStaffAppointmentMeet(appointment, db = pool) {
  if (appointment?.videoRoomMode !== 'google_meet' || !activeStatuses.includes(appointment.status)) return null;
  const room=await appointmentVirtualRooms.read(appointment,db);
  if(room)return room.url;
  const [[row]] = await db.execute(
    `SELECT private_meet_url FROM appointments WHERE id = ? AND agency_id = ? AND provider_user_id = ?
     AND video_room_mode = 'google_meet' AND status IN ('scheduled', 'confirmed', 'client_confirmed', 'in_progress')`,
    [appointment.id, appointment.agencyId, appointment.providerUserId]);
  return meetingCode(row?.private_meet_url) ? row.private_meet_url : null;
}

// Schedule managers can check readiness without receiving the tutor's host link.
export async function staffAppointmentMeetDetails(appointment, viewerUserId, db = pool) {
  const url = await savedStaffAppointmentMeet(appointment, db);
  return { googleMeetReady: !!url,
    ...(Number(viewerUserId) === Number(appointment.providerUserId) ? { googleMeetUrl: url } : {}) };
}

export async function readStaffAppointmentMeetConference(appointment, meetLink) {
  const code = meetingCode(meetLink);
  if (!code) return { status: 'not_verified', phones: [] };
  try {
    const room=await appointmentVirtualRooms.read(appointment);
    const organizer = room?.organizer || await providerMeetOrganizer(appointment.providerUserId, appointment.agencyId, pool);
    if (!organizer) return { status: 'not_verified', phones: [] };
    const data = await readGoogleSession({ organizer, meetingCode: code });
    return googleSpaceConference(data, meetLink);
  } catch {
    return { status: 'not_verified', phones: [] };
  }
}
