import crypto from 'node:crypto';
import pool from '../config/database.js';
import { getAppointmentRecurrence } from './appointmentRecurrence.service.js';
import { parseUtcDate } from '../utils/officeEventDateTime.util.js';

const fail = (message, status=409) => Object.assign(new Error(message), {status});
const active = a => a?.videoRoomMode === 'google_meet' && (!a.modality || ['VIRTUAL','TELEHEALTH','VIDEO','ONLINE'].includes(String(a.modality).toUpperCase())) && ['scheduled','confirmed','client_confirmed','in_progress'].includes(a.status);
export function doxyRoomUrl(value) {
  try {
    const url = new URL(String(value || '').trim());
    if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hash || url.href.length > 2048
      || !(url.hostname === 'doxy.me' || url.hostname.endsWith('.doxy.me')) || url.pathname === '/') throw Error();
    return url.href;
  } catch { throw fail('Enter your secure https://doxy.me/ room link.', 400); }
}
export async function virtualRoomScope(appointment, db=pool) {
  if (!active(appointment)) return null;
  const [clients] = await db.execute('SELECT DISTINCT client_id FROM appointment_participants WHERE appointment_id=? AND client_id IS NOT NULL', [appointment.id]);
  if (clients.length !== 1) return null; // Group rooms retain their appointment-specific policy.
  const {recurrenceSeriesId} = await getAppointmentRecurrence(appointment, db);
  const seriesKey = String(recurrenceSeriesId || `appointment:${appointment.id}`);
  if (seriesKey.length > 128) throw fail('This client series needs review before preparing its room.');
  return {agencyId:Number(appointment.agencyId), providerId:Number(appointment.providerUserId), clientId:Number(clients[0].client_id), seriesKey, recurring:!!recurrenceSeriesId};
}
const params = s => [s.agencyId,s.providerId,s.clientId,s.seriesKey];
const map = row => row ? {revision:Number(row.revision), type:row.room_type, url:row.room_url, spaceName:row.space_name, organizer:row.organizer_email} : null;
export function createAppointmentVirtualRooms({db=pool, scope=virtualRoomScope, now=()=>new Date()}={}) {
  async function read(appointment, executor=db, resolvedScope=null) {
    const s=resolvedScope || await scope(appointment,executor);
    if (!s) return null;
    const at = parseUtcDate(appointment.startAt);
    if (!at || !Number.isFinite(+at)) return null;
    const [[row]]=await executor.execute(`SELECT * FROM appointment_virtual_rooms WHERE agency_id=? AND provider_user_id=? AND client_id=? AND BINARY series_key=BINARY ? AND effective_from<=? ORDER BY revision DESC LIMIT 1`, [...params(s),at]);
    return map(row);
  }
  async function lock(executor,s,fn) {
    const name='appointment_room:'+crypto.createHash('sha256').update(JSON.stringify(params(s))).digest('hex').slice(0,40);
    const [[result]]=await executor.execute('SELECT GET_LOCK(?, 8) AS acquired',[name]);
    if (Number(result?.acquired)!==1) throw fail('The series room is being updated. Try again shortly.');
    try { return await fn(); } finally { await executor.execute('SELECT RELEASE_LOCK(?)',[name]); }
  }
  async function append(executor,s,appointment,room,actorId,expectedRevision=null) {
    const [[latest]]=await executor.execute(`SELECT revision FROM appointment_virtual_rooms WHERE agency_id=? AND provider_user_id=? AND client_id=? AND BINARY series_key=BINARY ? ORDER BY revision DESC LIMIT 1`,params(s));
    const revision=Number(latest?.revision)||0;
    if (expectedRevision!==null && Number(expectedRevision)!==revision) throw fail('This room changed. Reload it before replacing the link.');
    const time=now();
    const effectiveFrom=revision ? time : new Date(Math.min(+time,+parseUtcDate(appointment.startAt)));
    await executor.execute(`INSERT INTO appointment_virtual_rooms (agency_id,provider_user_id,client_id,series_key,revision,effective_from,room_type,room_url,space_name,organizer_email,created_by_user_id,actor_kind) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      [...params(s),revision+1,effectiveFrom,room.type,room.url,room.spaceName||null,room.organizer||null,actorId||null,actorId?'authenticated_staff':'scheduling_service']);
    return {...room,revision:revision+1};
  }
  async function prepare(appointment,executor,createRoom,existingRoom) {
    const s=await scope(appointment,executor);
    if (!s?.recurring) return null;
    return lock(executor,s,async()=>{
      const found=await read(appointment,executor,s);
      if(found)return found;
      if(+parseUtcDate(appointment.startAt)<=+now())return null; // Keep an underway visit on its original room.
      // Adopt a valid room already attached to this exact appointment. Otherwise
      // create once under the client-series lock; concurrent imports reuse it.
      const room=existingRoom || await createRoom();
      try { return await append(executor,s,appointment,room,null); }
      catch(error){if(!existingRoom && room.retire)await room.retire().catch(()=>{});throw error;}
    });
  }
  async function replace(appointment,url,actorId,expectedRevision) {
    if(!active(appointment)||+parseUtcDate(appointment.startAt)<=+now()) throw fail('Replace the room from an upcoming virtual appointment.');
    const s=await scope(appointment,db);if(!s)throw fail('Select a virtual appointment with one client.');
    const room={type:'doxy',url:doxyRoomUrl(url)};
    const executor=await db.getConnection();
    try{return await lock(executor,s,()=>append(executor,s,appointment,room,actorId,expectedRevision));}
    finally{executor.release();}
  }
  return {read,prepare,replace,scope:(a)=>scope(a,db)};
}
export const appointmentVirtualRooms=createAppointmentVirtualRooms();
export async function effectiveAppointmentVirtualRoom(appointment, db=pool) {
  const room=await appointmentVirtualRooms.read(appointment,db);
  return room?.type==='doxy' ? {...appointment,videoRoomMode:'external',externalMeetingUrl:room.url,googleMeetLink:null}
    : room ? {...appointment,googleMeetLink:room.url} : appointment;
}
