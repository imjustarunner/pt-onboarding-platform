import pool from '../config/database.js';
import PayrollAdjustment from '../models/PayrollAdjustment.model.js';
import { buildPayrollBonusEmail, BONUS_EMAIL_TEMPLATE } from './payrollBonusEmail.js';
import { buildPublicPortalBaseUrl } from '../utils/publicPortalUrl.js';
import { publicAppBaseUrl } from './contactReminderToken.service.js';

const fail = (status, code, message) => Object.assign(new Error(message), { status, code });
const cents = value => Math.round(Number(value || 0) * 100);
const email = value => String(value || '').trim().toLowerCase();
const validEmail = value => /^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(value);
const dateLabel = value => {
  const date = value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10);
  return new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
};

export function validateBonusChange({ beforeAmount, amount, previousAmount, reason, awardedBy }) {
  if (cents(beforeAmount) === cents(amount)) return null;
  if (previousAmount !== undefined && cents(previousAmount) !== cents(beforeAmount)) {
    throw fail(409, 'BONUS_CHANGED', 'The bonus changed while you were editing. Reload this provider before saving.');
  }
  const bonusReason = String(reason || '').trim();
  const bonusFrom = String(awardedBy || '').trim();
  if (!bonusReason || bonusReason.length > 2000) throw fail(400, 'BONUS_REASON_REQUIRED', 'Enter a bonus reason of 1–2000 characters. It will appear in the email.');
  if (!bonusFrom || bonusFrom.length > 200) throw fail(400, 'BONUS_FROM_REQUIRED', 'Enter who the bonus is from, using 1–200 characters.');
  return { reason: bonusReason, awardedBy: bonusFrom, delta: (cents(amount) - cents(beforeAmount)) / 100 };
}

/** Commit the adjustment and its email event together. A retry of the same total is a no-op for email. */
export async function saveAdjustmentsWithBonusNotice(input, bonus, { db = pool, save = PayrollAdjustment.upsert.bind(PayrollAdjustment) } = {}) {
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    const [[period]] = await connection.execute('SELECT id,agency_id,status FROM payroll_periods WHERE id=? AND agency_id=? FOR UPDATE', [input.payrollPeriodId, input.agencyId]);
    if (!period) throw fail(404, 'PAYROLL_PERIOD_NOT_FOUND', 'Pay period not found.');
    if (['posted', 'finalized'].includes(period.status)) throw fail(409, 'PAYROLL_PERIOD_LOCKED', 'Pay period is posted/finalized.');
    const [[member]] = await connection.execute('SELECT user_id FROM user_agencies WHERE agency_id=? AND user_id=? LIMIT 1', [input.agencyId, input.userId]);
    if (!member) throw fail(400, 'BONUS_PROVIDER_UNAVAILABLE', 'Selected provider is not assigned to this organization.');
    const [[before]] = await connection.execute('SELECT bonus_amount FROM payroll_adjustments WHERE payroll_period_id=? AND user_id=? FOR UPDATE', [input.payrollPeriodId, input.userId]);
    const change = validateBonusChange({ beforeAmount: before?.bonus_amount, amount: input.bonusAmount, ...bonus });
    await save(input, connection);
    let notificationId = null;
    if (change) {
      const [insert] = await connection.execute(`INSERT INTO payroll_bonus_notifications
        (agency_id,payroll_period_id,user_id,actor_user_id,previous_amount,total_amount,amount,reason,awarded_by)
        VALUES (?,?,?,?,?,?,?,?,?)`, [input.agencyId, input.payrollPeriodId, input.userId, input.updatedByUserId,
        Number(before?.bonus_amount || 0), input.bonusAmount, change.delta, change.reason, change.awardedBy]);
      notificationId = Number(insert.insertId);
    }
    await connection.commit();
    return { notificationId };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally { connection.release(); }
}

export async function listBonusNotices({ agencyId, userId, periodId = null }, db = pool) {
  const parameters = [agencyId, userId];
  if (periodId) parameters.push(periodId);
  const [rows] = await db.execute(`SELECT b.id,b.amount,b.total_amount,b.reason,b.awarded_by,b.status,b.error_code,b.created_at,b.sent_at,
      p.period_start,p.period_end,p.id AS payroll_period_id
    FROM payroll_bonus_notifications b JOIN payroll_periods p ON p.id=b.payroll_period_id AND p.agency_id=b.agency_id
    WHERE b.agency_id=? AND b.user_id=? ${periodId ? 'AND b.payroll_period_id=?' : ''}
    ORDER BY b.id DESC LIMIT 50`, parameters);
  return rows;
}

export function createBonusDelivery({ db = pool, send = null, build = buildPayrollBonusEmail, kind = 'bonus' } = {}) {
  if (!['bonus', 'time_claim'].includes(kind)) throw new Error('Unsupported payroll notification kind');
  const table = kind === 'bonus' ? 'payroll_bonus_notifications' : 'payroll_time_claim_notifications';
  const templateType = kind === 'bonus' ? BONUS_EMAIL_TEMPLATE : 'payroll_time_claim_added';
  async function deliver(id) {
    const connection = await db.getConnection();
    let locked = false;
    let transportStarted = false;
    let eligible = false;
    let lockName = null;
    try {
      const [[bonus]] = await connection.execute(`SELECT b.*,p.period_start,p.period_end,
          u.first_name,u.work_email,u.email,a.name,a.slug,a.portal_url,a.custom_domain,a.color_palette
        FROM ${table} b LEFT JOIN payroll_periods p ON p.id=b.payroll_period_id AND p.agency_id=b.agency_id
        JOIN users u ON u.id=b.user_id JOIN agencies a ON a.id=b.agency_id WHERE b.id=?`, [id]);
      if (!bonus) return { status: 'unavailable' };
      lockName = `payroll-bonus:${bonus.agency_id}:${bonus.payroll_period_id}:${bonus.user_id}`;
      const [[lock]] = await connection.execute('SELECT GET_LOCK(?,0) AS acquired', [lockName]);
      locked = Number(lock?.acquired) === 1;
      if (!locked) return { status: 'busy' };
      const [[current]] = await connection.execute(`SELECT status FROM ${table} WHERE id=?`, [id]);
      if (current?.status !== 'pending') return { status: current?.status || 'unavailable' };
      eligible = true;
      const [[earlier]] = await connection.execute(`SELECT id FROM ${table}
        WHERE agency_id=? AND payroll_period_id=? AND user_id=? AND id<?
          AND status IN ('pending','sending','pending_approval','delivery_unknown') LIMIT 1`,
      [bonus.agency_id, bonus.payroll_period_id, bonus.user_id, id]);
      if (earlier) return { status: 'waiting' };
      const [routes] = await connection.execute(`SELECT e.id,e.from_email FROM email_sender_identities e
        WHERE e.agency_id=? AND e.identity_key='payroll' AND e.is_active=1`, [bonus.agency_id]);
      const route = routes.length === 1 ? routes[0] : null;
      if (!route || !validEmail(route.from_email) || !email(route.from_email).startsWith('payroll@')) {
        throw fail(409, 'BONUS_PAYROLL_SENDER_UNAVAILABLE', 'Configure this company’s Payroll email identity.');
      }
      const [founderRoutes] = await connection.execute(`SELECT DISTINCT email FROM managed_workspace_groups
        WHERE agency_id=? AND group_key='founders' AND last_synced_at IS NOT NULL`, [bonus.agency_id]);
      const founders = founderRoutes.length === 1 ? email(founderRoutes[0].email) : null;
      if (!founders || !validEmail(founders) || !founders.startsWith('founders@')) {
        throw fail(409, 'BONUS_FOUNDERS_MAILBOX_UNAVAILABLE', 'Configure this company’s Founders email group.');
      }
      const to = email(bonus.work_email || bonus.email);
      if (!validEmail(to)) throw fail(409, 'BONUS_RECIPIENT_UNAVAILABLE', 'The provider needs a deliverable email address.');
      const appUrl = `${buildPublicPortalBaseUrl(bonus)}/dashboard?tab=my&my=payroll&${kind === 'bonus' ? 'bonusId' : 'timeClaimId'}=${kind === 'bonus' ? id : bonus.claim_id}`;
      const content = build({ agency: bonus, recipientName: bonus.first_name, amount: Number(bonus.amount),
        totalAmount: Number(bonus.total_amount), reason: bonus.reason, awardedBy: bonus.awarded_by,
        notice: bonus, correction: Number(bonus.amount) < 0, periodLabel: bonus.period_start ? `${dateLabel(bonus.period_start)} – ${dateLabel(bonus.period_end)}` : 'Awaiting payroll period assignment',
        payrollEmail: route.from_email, appUrl, assetBaseUrl: publicAppBaseUrl() });
      const internetMessageId = `<payroll-${kind === 'bonus' ? 'bonus' : 'time-claim'}-${id}@${route.from_email.split('@')[1]}>`;
      await connection.execute(`UPDATE ${table} SET status='sending',attempts=attempts+1,error_code=NULL,internet_message_id=? WHERE id=? AND status='pending'`, [internetMessageId, id]);
      transportStarted = true;
      const sender = send || (await import('./unifiedEmail/unifiedEmailSender.service.js')).sendEmailFromIdentity;
      const result = await sender({ senderIdentityId: route.id, to, cc: route.from_email, bcc: founders,
        replyToOverride: route.from_email, fromDisplayNameOverride: `${bonus.name} Payroll`, ...content,
        source: 'auto', templateType, generatedByUserId: bonus.actor_user_id,
        ...(bonus.automation_subject ? { automationContext: { subject: bonus.automation_subject,
          approvedByName: bonus.approved_by_name, approvalReference: bonus.approval_reference } } : {}),
        userId: bonus.user_id, linkUrl: appUrl,
        internetMessageIdOverride: internetMessageId });
      const sent = !!result?.id && !result.queued && !result.pendingApproval && !result.skipped && !result.blocked && !result.redirected && !result.relay?.partial && !result.relay?.rejectedCount;
      const status = sent ? 'sent' : result?.pendingApproval || result?.queued ? 'pending_approval'
        : result?.redirected ? 'redirected' : result?.skipped || result?.blocked ? 'blocked' : 'delivery_unknown';
      await connection.execute(`UPDATE ${table} SET status=?,communication_id=?,
        sent_at=CASE WHEN ?='sent' THEN CURRENT_TIMESTAMP ELSE NULL END,error_code=? WHERE id=?`,
      [status, result?.communicationId || null, status, sent ? null : `BONUS_EMAIL_${status.toUpperCase()}`, id]);
      return { id, status };
    } catch (error) {
      if (!eligible) throw error;
      // Once transport starts, an uncertain outcome requires receipt reconciliation, never an automatic resend.
      const status = transportStarted ? 'delivery_unknown' : 'pending';
      await connection.execute(`UPDATE ${table} SET status=?,error_code=?,
        next_attempt_at=DATE_ADD(CURRENT_TIMESTAMP,INTERVAL 5 MINUTE) WHERE id=? AND status=?`,
      [status, transportStarted ? 'BONUS_DELIVERY_UNCONFIRMED' : String(error.code || 'BONUS_PREPARATION_FAILED').slice(0, 100), id, transportStarted ? 'sending' : 'pending']);
      return { id, status };
    } finally {
      if (locked) await connection.execute('SELECT RELEASE_LOCK(?)', [lockName]).catch(() => {});
      connection.release();
    }
  }
  async function tick() {
    // Recover a receipt even if the process stopped after delivery but before saving its result.
    const [unfinished] = await db.execute(`SELECT id,agency_id,communication_id,internet_message_id FROM ${table}
      WHERE status IN ('pending_approval','delivery_unknown','sending') ORDER BY id LIMIT 50`);
    for (const bonus of unfinished) {
      const [[receipt]] = await db.execute(`SELECT id,delivery_status,sent_at,delivered_at,metadata FROM user_communications
        WHERE agency_id=? AND template_type=? AND
          (id=? OR JSON_UNQUOTE(JSON_EXTRACT(metadata,'$.internetMessageId'))=?
            OR JSON_UNQUOTE(JSON_EXTRACT(metadata,'$.internetMessageIdOverride'))=?) ORDER BY id DESC LIMIT 1`,
      [bonus.agency_id, templateType, bonus.communication_id, bonus.internet_message_id, bonus.internet_message_id]);
      if (!receipt) continue;
      let metadata = receipt.metadata || {};
      if (typeof metadata === 'string') { try { metadata = JSON.parse(metadata); } catch { continue; } }
      const redirected = metadata.testInboxRedirect || metadata.testInboxRedirected;
      const partial = metadata.relay?.partial || metadata.relay?.rejectedCount;
      const status = redirected ? 'redirected' : partial ? 'delivery_unknown' : receipt.sent_at || receipt.delivered_at ? 'sent'
        : ['cancelled','canceled','skipped'].includes(receipt.delivery_status) ? 'blocked' : null;
      if (status) await db.execute(`UPDATE ${table} SET status=?,communication_id=?,sent_at=?,error_code=? WHERE id=?`,
        [status, receipt.id, status === 'sent' ? receipt.sent_at || receipt.delivered_at : null,
          status === 'sent' ? null : `BONUS_EMAIL_${status.toUpperCase()}`, bonus.id]);
    }
    const [pending] = await db.execute(`SELECT id FROM ${table} WHERE status='pending' AND next_attempt_at<=CURRENT_TIMESTAMP ORDER BY id LIMIT 20`);
    for (const row of pending) await deliver(row.id);
  }
  return { deliver, tick };
}

export default createBonusDelivery();
