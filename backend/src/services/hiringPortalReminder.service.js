import { createHash } from 'node:crypto';
import pool from '../config/database.js';
import User from '../models/User.model.js';
import Agency from '../models/Agency.model.js';
import plotlineCompanyPolicy from './plotlineCompanyPolicy.service.js';
import { authorize } from './hiringSetupLibrary.service.js';
import { resolveHiringInviteRouting } from './hiringInviteDelivery.service.js';
import { sendNotificationEmail } from './unifiedEmail/unifiedEmailSender.service.js';
import { PREHIRE_PORTAL_ACCESS_TRIGGER } from './hiringInviteMailPolicy.js';
import { referenceEmailFrame, referenceEmployerBrand } from './hiringReferenceEmail.service.js';
import { hirePortalUrl } from '../utils/publicPortalUrl.js';
import { qaAuditMetadataJson } from '../utils/qaAutomationAttribution.js';

const fail = (status, message) => Object.assign(new Error(message), { status });
const esc = value => String(value || '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const phases = { PENDING_SETUP:'pre_hire', PREHIRE_OPEN:'pre_hire', PREHIRE_REVIEW:'pre_hire', ONBOARDING:'onboarding' };
const date = value => new Date(typeof value === 'string' && /^\d{4}-\d\d-\d\d /.test(value) ? value.replace(' ', 'T')+'Z' : value);
const cooldownMs = 10 * 60 * 1000;
const publicReceipt = row => row ? { id:Number(row.id), status:row.status, communicationId:row.communication_id || null, requestedAt:row.created_at } : null;

export function portalReminderContent({ user, agency, routing, note, portalLink }) {
  const phase = phases[user.status];
  const label = phase === 'onboarding' ? 'onboarding' : 'pre-hire';
  const name = agency.name || agency.official_name;
  const subject = `${name}: a reminder about your ${label}`;
  const greeting = `Hi ${user.first_name || 'there'},`;
  const introduction = `We’re checking in on your ${label} with ${name}. Please use your private portal link to review any outstanding items and continue when you’re ready.`;
  const saved = 'Your saved information, completed forms and signatures are still there. If you have already submitted everything, thank you—People Operations will review your submission. You do not need to complete it again.';
  const help = `If you have any questions or run into an issue, please reply to this email to reach ${name} People Operations at ${routing.peopleOperationsEmail}. We’re happy to help.`;
  const privacy = 'This private link is valid for 14 days. Please keep it to yourself. This reminder does not change your offer, deadlines or employment status.';
  const { color } = referenceEmployerBrand(agency);
  const body = `<p>${esc(greeting)}</p><p>${esc(introduction)}</p><p>${esc(saved)}</p>
    ${note ? `<div style="padding:16px;border:1px solid #dce6e1;border-radius:8px"><strong>A note from People Operations</strong><p style="white-space:pre-line">${esc(note)}</p></div>` : ''}
    <p style="margin:24px 0"><a href="${esc(portalLink)}" style="display:inline-block;padding:14px 24px;border-radius:8px;background:${color};color:#ffffff;text-decoration:none;font-weight:bold">Continue your ${label}</a></p>
    <p style="font-size:13px;overflow-wrap:anywhere">Or copy your private link: <a href="${esc(portalLink)}">${esc(portalLink)}</a></p>
    <p>${esc(privacy)}</p><p>If you have questions or run into an issue, <a href="mailto:${esc(routing.peopleOperationsEmail)}">contact ${esc(name)} People Operations</a> or reply to this email. We’re happy to help.</p>
    <p>Thank you,<br>${esc(name)} People Operations</p>`;
  return { subject, text:[greeting,introduction,saved,note ? `A note from People Operations:\n${note}` : '',`Continue your ${label}: ${portalLink}`,privacy,help,`Thank you,\n${name} People Operations`].filter(Boolean).join('\n\n'),
    html:referenceEmailFrame({ agency, heading:`Let’s continue your ${label}`, body, marketing:false }) };
}

export function hiringPortalReminders(dependencies = {}) {
  const db = dependencies.db || pool;
  const now = dependencies.now || (() => new Date());
  async function context(input, connection = db) {
    await (dependencies.authorize || authorize)(input, {});
    if (!Number.isSafeInteger(Number(input.userId)) || Number(input.userId) < 1) throw fail(400,'Choose a candidate.');
    const [[user]] = await connection.execute(`SELECT u.id,u.first_name,u.last_name,u.personal_email,u.email,u.status,u.role,u.is_active,u.is_archived,
      hp.id AS hiring_profile_id,hp.stage,hp.job_description_id,jd.id AS company_job_id,j.onboarding_completed_at,p.agency_id AS packet_agency_id,j.agency_id AS journey_agency_id
      FROM users u JOIN user_agencies ua ON ua.user_id=u.id AND ua.agency_id=? AND COALESCE(ua.is_active,1)=1
      LEFT JOIN hiring_profiles hp ON hp.candidate_user_id=u.id
      LEFT JOIN hiring_job_descriptions jd ON jd.id=hp.job_description_id AND jd.agency_id=ua.agency_id
      LEFT JOIN hire_journeys j ON j.user_id=u.id
      LEFT JOIN hire_portal_packets p ON p.user_id=u.id
      WHERE u.id=? LIMIT 1`, [input.agencyId,input.userId]);
    if (!user || !user.hiring_profile_id || (user.job_description_id && !user.company_job_id) || [user.packet_agency_id,user.journey_agency_id].some(id => id != null && Number(id)!==Number(input.agencyId))) throw fail(404,'Candidate not found in this company’s hiring process.');
    if (!user.packet_agency_id && !user.journey_agency_id) throw fail(409,'Finish preparing this person’s hire packet before sending a portal reminder.');
    if (Number(user.is_active)!==1 || Number(user.is_archived)===1 || !phases[user.status] || String(user.stage).toLowerCase()==='not_hired'
      || ['client','client_guardian','guardian','parent','family_member','school_staff','school_admin','kiosk','athlete'].includes(String(user.role).toLowerCase())) throw fail(409,'Reminders are available only for people with pre-hire or onboarding still open.');
    const to = String(user.personal_email || user.email || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) throw fail(409,'Add a valid candidate email address before sending a reminder.');
    const agency = await (dependencies.agency || Agency.findById.bind(Agency))(input.agencyId);
    const routing = await (dependencies.routing || resolveHiringInviteRouting)(input.agencyId,agency);
    if (!routing || [routing.peopleOperationsEmail,routing.foundersEmail].filter(Boolean).some(email => email.toLowerCase()===to.toLowerCase())) throw fail(409,'Configure this company’s People Operations sender and confirm the candidate’s email first.');
    const note = String(input.note || '').trim();
    if (note.length>2000) throw fail(400,'Keep the personal note under 2,000 characters.');
    const previewHash = hash([user.id,input.agencyId,user.status,to,user.first_name,agency.name,referenceEmployerBrand(agency),routing,note]);
    return { user,agency,routing,note,to,previewHash };
  }
  async function latest(input, connection = db) {
    const [[row]] = await connection.execute(`SELECT id,status,communication_id,created_at FROM hiring_portal_reminders
      WHERE agency_id=? AND candidate_user_id=? ORDER BY id DESC LIMIT 1`,[input.agencyId,input.userId]);
    return resolvedReceipt(row,input,connection);
  }
  async function resolvedReceipt(row,input,connection) {
    if (row?.communication_id && ['pending','review','sending'].includes(row.status)) {
      const [[mail]] = await connection.execute(`SELECT delivery_status FROM user_communications
        WHERE id=? AND agency_id=? AND user_id=? AND template_type='hiring_portal_update' LIMIT 1`,
      [row.communication_id,input.agencyId,input.userId]);
      // Approval/delivery workers own the email record. Do not rewrite their
      // evidence or keep a successfully reviewed reminder permanently blocked.
      if (['sent','delivered'].includes(mail?.delivery_status)) return {...row,status:'sent'};
      if (['skipped','cancelled'].includes(mail?.delivery_status)) return {...row,status:'failed'};
    }
    return row;
  }
  function availability(row) {
    if (row && ['sending','review','pending'].includes(row.status)) return 'The previous reminder needs delivery review before another can be sent.';
    if (row && now().getTime()-date(row.created_at).getTime()<cooldownMs) return 'A reminder was recently requested. Wait 10 minutes before requesting another.';
    return null;
  }
  async function preview(input) {
    const ctx = await context(input);
    const last = await latest(input);
    return { ...portalReminderContent({ ...ctx,portalLink:'https://preview.invalid/pre-hire' }),
      previewHash:ctx.previewHash, recipientEmail:ctx.to, peopleOperationsEmail:ctx.routing.peopleOperationsEmail,
      phase:phases[ctx.user.status], lastReminder:publicReceipt(last), blockedReason:availability(last) };
  }
  async function send(input) {
    if (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(input.requestKey || '')) throw fail(400,'Open the reminder preview before sending.');
    const connection = await db.getConnection();
    const lock = `hire-reminder:${input.agencyId}:${input.userId}`;
    let acquired = false;
    try {
      const ctx = await context(input,connection);
      await (dependencies.writable || plotlineCompanyPolicy.assertWritable.bind(plotlineCompanyPolicy))(input.agencyId);
      const [[result]] = await connection.execute('SELECT GET_LOCK(?,0) acquired',[lock]);
      acquired = Number(result?.acquired)===1;
      if (!acquired) throw fail(409,'Another reminder request is being processed. Check delivery before trying again.');
      const [[existing]] = await connection.execute(`SELECT * FROM hiring_portal_reminders WHERE agency_id=? AND candidate_user_id=? AND request_key=?`,[input.agencyId,input.userId,input.requestKey]);
      if (existing) {
        if (existing.preview_hash!==input.previewHash) throw fail(409,'This request was already used for a different reminder. Open a new preview.');
        return { ...publicReceipt(await resolvedReceipt(existing,input,connection)), replay:true };
      }
      if (ctx.previewHash!==input.previewHash) throw fail(409,'The candidate or company settings changed. Review a fresh reminder preview.');
      const blocked = availability(await latest(input,connection));
      if (blocked) throw fail(409,blocked);
      // Record intent before creating a link or contacting the email provider.
      // A crash/ambiguous result remains visible and cannot trigger a blind resend.
      let record;
      await connection.beginTransaction();
      try {
        [record] = await connection.execute(`INSERT INTO hiring_portal_reminders
        (agency_id,candidate_user_id,requested_by_user_id,request_key,preview_hash,phase,created_at) VALUES (?,?,?,?,?,?,UTC_TIMESTAMP(6))`,
      [input.agencyId,input.userId,input.actorUserId,input.requestKey,input.previewHash,phases[ctx.user.status]]);
        await connection.execute(`INSERT INTO user_activity_log (action_type,user_id,agency_id,metadata) VALUES (?,?,?,?)`,
          ['hiring_portal_reminder_requested',input.actorUserId,input.agencyId,qaAuditMetadataJson({candidateUserId:input.userId,reminderId:record.insertId,phase:phases[ctx.user.status]},input.actorUserId)]);
        await connection.commit();
      } catch(error) { await connection.rollback(); throw error; }
      let delivery;
      try {
        const { token } = await (dependencies.token || User.generatePasswordlessToken.bind(User))(input.userId,14*24,'prehire_portal',connection);
        const content = portalReminderContent({ ...ctx,portalLink:hirePortalUrl(token) });
        const result = await (dependencies.send || sendNotificationEmail)({ ...content,agencyId:input.agencyId,userId:input.userId,
          generatedByUserId:input.actorUserId,source:'manual',to:ctx.to,useProvidedSubject:true,
          senderIdentityId:ctx.routing.senderIdentityId,replyToOverride:ctx.routing.peopleOperationsEmail,
          templateType:'hiring_portal_update',triggerKey:PREHIRE_PORTAL_ACCESS_TRIGGER });
        const status = result?.pendingApproval || result?.queued ? 'pending'
          : result?.skipped || result?.blocked || result?.failed ? 'failed' : result?.id ? 'sent' : 'review';
        delivery = { status,communicationId:result?.communicationId || null,redirected:!!result?.redirected };
      } catch (error) {
        delivery = { status:'review',communicationId:error?.communicationId || null };
      }
      await connection.execute(`UPDATE hiring_portal_reminders SET status=?,communication_id=?,finished_at=UTC_TIMESTAMP(6) WHERE id=?`,[delivery.status,delivery.communicationId,record.insertId]);
      return { id:Number(record.insertId),...delivery };
    } finally {
      try { if (acquired) await connection.execute('SELECT RELEASE_LOCK(?)',[lock]); } finally { connection.release(); }
    }
  }
  return { preview,send };
}
