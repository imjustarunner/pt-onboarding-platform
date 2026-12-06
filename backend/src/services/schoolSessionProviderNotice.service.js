import pool from '../config/database.js';
import {maybeEncryptNotePayload,maybeDecryptNotePayload} from './clinicalNoteCrypto.service.js';
import {resolveAppointmentServiceSetting,formatAppointmentTime} from './appointmentServiceSetting.service.js';
import {utcToZonedMysqlWall,parseUtcDate} from '../utils/officeEventDateTime.util.js';
import {escapePortalHtml as e} from './portalEmailBranding.service.js';

export function createSchoolSessionProviderNotices(overrides={}) {
  const d={db:pool,encrypt:maybeEncryptNotePayload,decrypt:maybeDecryptNotePayload,
    setting:resolveAppointmentServiceSetting,
    scheduleUrl:async appointment=>{
      const [{default:Agency},{buildPublicAppUrl}]=await Promise.all([import('../models/Agency.model.js'),import('../utils/publicPortalUrl.js')]);
      const date=utcToZonedMysqlWall(parseUtcDate(appointment.startAt),appointment.sourceTimezone||'America/Denver').slice(0,10);
      return buildPublicAppUrl(await Agency.findById(appointment.agencyId),`my-schedule?date=${date}&scheduleAction=appointment&scheduleAppointmentId=${appointment.id}`);
    },
    attendance:async input=>(await import('./schoolSessionAttendance.service.js')).schoolAttendanceSummary(input),
    send:async({agencyId,...message})=>{
      const {resolveSenderIdentityForSend}=await import('./emailSenderIdentityResolver.service.js');
      const {sendEmailFromIdentity}=await import('./unifiedEmail/unifiedEmailSender.service.js');
      const {identity}=await resolveSenderIdentityForSend({agencyId,preferredKeys:['clinical_appointment_reminders','notifications'],includePlatformDefaults:false});
      if(!identity||Number(identity.agency_id)!==Number(agencyId))throw new Error('Configure the school provider notification sender.');
      return sendEmailFromIdentity({...message,senderIdentityId:identity.id,templateType:'school_session_provider_notice',source:'auto'});
    },...overrides};
  async function queue({appointment,clientId,eventKey,reason='',actorUserId=null}) {
    if(!appointment.providerUserId||!clientId||!(await d.setting(appointment))?.isSchool)return;
    if(eventKey.startsWith('reminder:')) {
      const [[reminder]]=await d.db.execute('SELECT scheduled_for FROM appointment_reminders WHERE id=? AND appointment_id=?',[Number(eventKey.slice('reminder:'.length)),appointment.id]);
      if(!reminder?.scheduled_for)return;
      eventKey=`reminder:${String(reminder.scheduled_for)}`;
    }
    await d.db.execute(`INSERT IGNORE INTO school_session_provider_notices
      (appointment_id,agency_id,client_id,provider_id,event_key,payload) VALUES (?,?,?,?,?,?)`,
    [appointment.id,appointment.agencyId,clientId,appointment.providerUserId,eventKey,d.encrypt(JSON.stringify({reason,actorUserId}))]);
  }
  async function processDue() {
    // Sending receipts without a known outcome are held, never sent twice.
    await d.db.execute("UPDATE school_session_provider_notices SET status='review' WHERE status='sending' AND claimed_at<DATE_SUB(UTC_TIMESTAMP(),INTERVAL 15 MINUTE)");
    const [rows]=await d.db.execute("SELECT * FROM school_session_provider_notices WHERE status='pending' ORDER BY id LIMIT 20");
    const results={sent:0,review:0,skipped:0};
    for(const row of rows) {
      const [[current]]=await d.db.execute(`SELECT a.*,u.work_email,u.email,c.full_name,c.initials,CONCAT_WS(' ',g.first_name,g.last_name) AS actor_name
        FROM appointments a JOIN appointment_participants p ON p.appointment_id=a.id AND p.client_id=?
        JOIN clients c ON c.id=p.client_id AND c.agency_id=a.agency_id
        JOIN users u ON u.id=a.provider_user_id AND u.is_active=1 AND COALESCE(u.is_archived,0)=0 AND u.terminated_at IS NULL
          AND (u.status_expires_at IS NULL OR u.status_expires_at>UTC_TIMESTAMP())
        JOIN user_agencies ua ON ua.user_id=u.id AND ua.agency_id=a.agency_id AND ua.is_active=1
        LEFT JOIN users g ON g.id=? WHERE a.id=? AND a.agency_id=? AND a.provider_user_id=? LIMIT 1`,
      [row.client_id,JSON.parse(d.decrypt(row.payload)).actorUserId||null,row.appointment_id,row.agency_id,row.provider_id]);
      const to=String(current?.work_email||current?.email||'').trim();
      const allowedStatus=row.event_key==='canceled'?['canceled_by_client','canceled_by_guardian','late_canceled']:['scheduled','confirmed','client_confirmed'];
      if(!current||!to||!allowedStatus.includes(current.status)) {
        await d.db.execute("UPDATE school_session_provider_notices SET status='skipped' WHERE id=? AND status='pending'",[row.id]);results.skipped++;continue;
      }
      const [claim]=await d.db.execute("UPDATE school_session_provider_notices SET status='sending',claimed_at=UTC_TIMESTAMP() WHERE id=? AND status='pending'",[row.id]);
      if(!claim.affectedRows)continue;
      try {
        const {default:Appointment}=await import('../models/Appointment.model.js');
        const appointment=Appointment.mapRow(current),setting=await d.setting(appointment),payload=JSON.parse(d.decrypt(row.payload));
        const canceled=row.event_key==='canceled',subject=canceled?'School session canceled':'School session notice';
        const attendance=canceled?await d.attendance({agencyId:row.agency_id,clientId:row.client_id,asOf:appointment.startAt,timeZone:appointment.sourceTimezone}):null;
        const text=`${current.full_name||current.initials||'Client'} · ${setting.locationLabel} · ${formatAppointmentTime(appointment)}. ${canceled?`Canceled by ${current.actor_name||'the family'} (guardian/client). Reason: ${payload.reason||'Not provided'}. ${attendance?`${attendance.count} of 3 school attendance events. ${attendance.message}`:''}`:'This school session is on your schedule.'} Open the session in My Schedule to review its details.`;
        const scheduleUrl=await d.scheduleUrl(appointment);
        // Staff copies deliberately contain no guardian action, opt-out or setup token.
        const result=await d.send({agencyId:row.agency_id,userId:row.provider_id,to,subject,text:`${text}\n\nOpen this session: ${scheduleUrl}`,html:`<h2>${subject}</h2><p>${e(text)}</p><p><a href="${e(scheduleUrl)}">Open this session in My Schedule</a></p>`,internetMessageIdOverride:`<school-provider-${row.id}@auricwell.com>`});
        const status=result?.id&&!result.skipped&&!result.blocked?'sent':'review';
        await d.db.execute('UPDATE school_session_provider_notices SET status=?,communication_id=? WHERE id=?',[status,result?.communicationId||null,row.id]);results[status]++;
      }catch {await d.db.execute("UPDATE school_session_provider_notices SET status='review' WHERE id=?",[row.id]);results.review++;}
    }
    return results;
  }
  return {queue,processDue};
}
export const schoolSessionProviderNotices=createSchoolSessionProviderNotices();
