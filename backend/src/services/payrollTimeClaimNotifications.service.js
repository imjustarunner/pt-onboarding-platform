import pool from '../config/database.js';
import { createBonusDelivery } from './payrollBonusNotifications.service.js';
import { buildPayrollTimeClaimEmail } from './payrollTimeClaimEmail.js';

// The request marker is stored with the claim, so a queue failure cannot lose a notice or create another claim.
export async function collectTimeClaimNotices(db = pool) {
  const [claims] = await db.execute(`SELECT c.* FROM payroll_time_claims c
    WHERE c.payroll_notice_requested=1
      AND NOT EXISTS (SELECT 1 FROM payroll_time_claim_notifications n WHERE n.claim_id=c.id)
    ORDER BY c.id LIMIT 50`);
  for (const claim of claims) {
    const payload = typeof claim.payroll_notice_json === 'string' ? JSON.parse(claim.payroll_notice_json) : claim.payroll_notice_json || {};
    const source = payload.payrollNotice;
    const reason = payload.purpose || payload.description || payload.allocations?.map(row => row.note || row.serviceTypeLabel).filter(Boolean).join('; ') || 'Time added by Payroll';
    const snapshot = { totalMinutes: payload.totalMinutes, claimDate: String(claim.claim_date instanceof Date ? claim.claim_date.toISOString() : claim.claim_date).slice(0, 10),
      startTime: payload.startTime, endTime: payload.endTime, timeZone: payload.timeZone,
      categoryLabel: payload.categoryLabel || payload.serviceCode || claim.claim_type.replaceAll('_', ' '), hourlyRate: payload.hourlyRateAtSubmission || null };
    const estimated = snapshot.hourlyRate > 0 && snapshot.totalMinutes > 0 ? Math.round(snapshot.hourlyRate * snapshot.totalMinutes / 60 * 100) / 100 : 0;
    await db.execute(`INSERT INTO payroll_time_claim_notifications
      (agency_id,payroll_period_id,user_id,actor_user_id,previous_amount,total_amount,amount,reason,awarded_by,
       automation_subject,approved_by_name,approval_reference,claim_id,snapshot_json)
      VALUES (?,?,?,?,0,?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE claim_id=VALUES(claim_id)`, [claim.agency_id, claim.suggested_payroll_period_id, claim.user_id,
      source.actorType === 'automation' ? null : claim.submitted_by_user_id, estimated, estimated, String(reason).slice(0, 2000),
      source.addedBy, source.automationSubject || null, source.approvedByName || source.addedBy, source.approvalReference || null, claim.id, JSON.stringify(snapshot)]);
  }
}

export function createTimeClaimNotifications(options = {}) {
  const db = options.db || pool;
  const delivery = createBonusDelivery({ ...options, db, kind: 'time_claim', build: buildPayrollTimeClaimEmail });
  return { deliver: delivery.deliver, tick: async () => { await collectTimeClaimNotices(db); await delivery.tick(); } };
}
export default createTimeClaimNotifications();
