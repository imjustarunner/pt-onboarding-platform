import pool from '../config/database.js';
import clinicalPool from '../config/clinicalDatabase.js';
import {authorizedMobileClientCards} from './mobileClinicalPrivacy.service.js';
import {utcMysqlToIso} from '../utils/zonedWallTime.util.js';

import { applyCalendarCancellationVisibility } from './calendarCancellationArchive.service.js';
import { maskMobileClientName } from './narrivaAccess.service.js';
import { sessionRsvpState } from './sessionReminderPolicy.js';

export function mobileAppointmentState(row) {
 const status = String(row.status || '').toLowerCase();
 const canceled = /^(?:late_)?cancel(?:ed|led)(?:_|$)/.test(status);
 let facts = row.cancellation_recommendation_json;
 if (typeof facts === 'string') {
  try { facts = JSON.parse(facts); } catch { facts = null; }
 }
 const role = facts?.facts?.cancellationActorRole || facts?.facts?.initiator || status.replace(/^canceled_by_/, '');
 const canceledBy = {provider:'Provider',guardian:'Parent / guardian',parent_guardian:'Parent / guardian',client_guardian:'Parent / guardian',
  client:'Client',organization:'Care team',agency:'Care team',staff:'Care team'}[role] || null;
 const channel = String(facts?.clientReplyChannel || facts?.replyChannel || facts?.channel
  || /via (email|sms|text)/i.exec(row.cancellation_reason || '')?.[1] || '').toLowerCase();
 return {
  canceled, rsvpStatus: sessionRsvpState(row),
  cancellation: canceled ? { by: canceledBy, via: {email:'Email',sms:'Text',text:'Text',portal:'Portal'}[channel] || null,
   actor: row.cancellation_actor_name ? maskMobileClientName({ full_name: row.cancellation_actor_name }) : null,
   at: utcMysqlToIso(row.canceled_at) } : null
 };
}

export async function enrichMobileClinicalCalendar({user,agencyId,windowStart,windowEnd,items,events,branding={}}) {
 const [appointments]=await pool.execute(`SELECT a.id,a.clinical_session_id,a.office_event_id,a.provider_schedule_event_id,a.start_at,a.end_at,a.status,a.canceled_at,a.cancellation_reason,a.cancellation_recommendation_json,a.modality,
  a.location_label,a.service_code,a.source_timezone,p.client_id,
  CONCAT_WS(' ',actor.first_name,actor.last_name) AS cancellation_actor_name,
  sl.name AS service_location_name,(sl.school_organization_id IS NOT NULL OR sl.location_kind='school' OR sl.place_of_service='03') AS at_school,ol.name AS office_name,r.room_number,r.label AS room_label,r.name AS room_name
  FROM appointments a JOIN appointment_participants p ON p.appointment_id=a.id AND p.client_id IS NOT NULL
  LEFT JOIN users actor ON actor.id=a.canceled_by_user_id
  LEFT JOIN agency_service_locations sl ON sl.id=a.service_location_id AND sl.agency_id=a.agency_id
  LEFT JOIN office_locations ol ON ol.id=a.office_location_id
  LEFT JOIN office_rooms r ON r.id=a.room_id AND r.location_id=ol.id
  WHERE a.agency_id=? AND a.provider_user_id=? AND a.start_at<? AND a.end_at>?
  AND (a.status IN ('scheduled','confirmed','client_confirmed','checked_in','completed','reschedule_requested','cancellation_requested','no_show')
    OR LOWER(a.status) REGEXP '^(late_)?cancel(l)?ed(_|$)') ORDER BY a.start_at,a.id,p.client_id`,[agencyId,user.id,windowEnd,windowStart]);
 const ids=[...appointments.map(a=>a.client_id),...events.filter(e=>Number(e.agency_id)===Number(agencyId)).map(e=>e.client_id || e.clientId)].filter(Boolean);
 // The provider still needs to see their own reservation when clinical chart
 // access is unavailable. Only authorized clinical cards contribute identity.
 const cards=await authorizedMobileClientCards(user,agencyId,ids).catch(error=>{
  if(error.status!==403)throw error;
  return new Map();
 });
 const appointmentIds=[...new Set(appointments.filter(a=>cards.has(Number(a.client_id))).map(a=>Number(a.id)))];
 const [sessions]=appointmentIds.length?await clinicalPool.execute(`SELECT id,client_id,appointment_id,source_timezone FROM clinical_sessions WHERE agency_id=? AND provider_user_id=? AND appointment_id IN (${appointmentIds.map(()=>'?').join(',')})`,[agencyId,user.id,...appointmentIds]):[[]];
 const pseIds=new Set(appointments.map(a=>Number(a.provider_schedule_event_id)).filter(Boolean));
 const officeIds=new Set(appointments.filter(a=>!mobileAppointmentState(a).canceled).map(a=>Number(a.office_event_id)).filter(Boolean));
 const result=items.filter(item=>!(String(item.id).startsWith('pse-') && pseIds.has(Number(item.eventId))) && !(String(item.id).startsWith('office-') && officeIds.has(Number(item.eventId)))).map(item=>{
  if(!item.hasClient)return item;
  const event=events.find(e=>Number(e.agency_id)===Number(agencyId)&&String(item.id)===`pse-${e.id}`);
  if(!event)return item;
  const card=cards.get(Number(event.client_id || event.clientId));
  return {...item,clientInitials:card?.maskedName || 'Client',clientMaskedName:card?.maskedName || 'Client',clientAge:card?.age ?? null,clientId:card?.id || null,
   clinicalSessionId:null,officeEventId:null,notes:null};
 });
 const canceled = appointments.filter(row => mobileAppointmentState(row).canceled);
 const visible = canceled.length ? await applyCalendarCancellationVisibility(
  { appointment: canceled.map(row => ({...row, appointmentId:row.id, appointmentStatus:row.status})) },
  { providerId:user.id }
 ) : {appointment:[]};
 const visibleCancellationIds = new Set(visible.appointment.map(row => row.id));
 const appointmentsWithCards = new Set(appointmentIds);
 const anonymousAppointments = new Set();
 for(const appointment of appointments) {
  const state=mobileAppointmentState(appointment);
  if(state.canceled && !visibleCancellationIds.has(appointment.id))continue;
  const card=cards.get(Number(appointment.client_id));
  if(!card){
   const id=Number(appointment.id);
   if(appointmentsWithCards.has(id) || anonymousAppointments.has(id))continue;
   anonymousAppointments.add(id);
  }
  const session=card && sessions.find(s=>Number(s.appointment_id)===Number(appointment.id) && Number(s.client_id)===Number(appointment.client_id));
  result.push({id:`appointment-${appointment.id}${card ? `-${card.id}` : ''}`,agencyId:Number(agencyId),eventId:appointment.id,appointmentId:appointment.id,title:'Client session',kind:'CLIENT_SESSION',
   startAt:utcMysqlToIso(appointment.start_at),endAt:utcMysqlToIso(appointment.end_at),status:appointment.status,...state,
   agencyName:branding.agencyName || null,agencyLogoUrl:branding.agencyLogoUrl || null,modality:appointment.modality,
   officeName:appointment.office_name || null,room:appointment.room_number ? `Room ${appointment.room_number}` : appointment.room_label || appointment.room_name || null,
   location:appointment.location_label || appointment.service_location_name || null,rsvpRequired:!appointment.at_school,hasClient:true,clientId:card?.id || null,clientInitials:card?.maskedName || null,clientMaskedName:card?.maskedName || null,clientAge:card?.age ?? null,
   clinicalSessionId:Number(session?.id) || null,officeEventId:card ? Number(appointment.office_event_id) || null : null,serviceCode:appointment.service_code,
   sourceTimezone:session?.source_timezone || appointment.source_timezone || 'America/Denver',canJoin:false,joinUrl:null,allDay:false,attendees:[],notes:null,editable:false});
 }
 return result.sort((a,b)=>new Date(a.startAt)-new Date(b.startAt));
}
