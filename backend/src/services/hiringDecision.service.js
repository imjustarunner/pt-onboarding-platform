import pool from '../config/database.js';
import { hiringWorkspaceCompanies } from './hiringWorkspace.service.js';
import { isStaffAccount } from '../utils/staffEligibility.js';

const fail = (status, message) => Object.assign(new Error(message), { status });
const applicantStatuses = new Set(['PROSPECTIVE', 'PENDING_SETUP', 'PREHIRE_OPEN', 'PREHIRE_REVIEW', 'ONBOARDING', 'INACTIVE_EMPLOYEE']);

// A hiring decision is not an employee termination or an account archive.
// Both the current endpoint and the legacy archive URL use this one transaction.
export async function recordNotHired({ actorUserId, agencyId, candidateUserId, companyId = null }, dependencies = {}) {
  for (const value of [actorUserId, agencyId, candidateUserId]) {
    if (!Number.isSafeInteger(Number(value)) || Number(value) < 1) throw fail(400, 'Choose a valid company and applicant.');
  }
  if (companyId && Number(companyId) !== Number(agencyId)) throw fail(403, 'Choose the current company.');
  const companies = await (dependencies.companies || hiringWorkspaceCompanies)(actorUserId, dependencies);
  if (!companies.some(company => Number(company.id) === Number(agencyId))) throw fail(403, 'Hiring access is required for this company.');
  const ownsTransaction = !dependencies.connection;
  const conn = dependencies.connection || await (dependencies.db || pool).getConnection();
  try {
    if (ownsTransaction) await conn.beginTransaction();
    const [[user]] = await conn.execute('SELECT id,role,status,is_active,is_archived,is_assistant_account FROM users WHERE id=? FOR UPDATE', [candidateUserId]);
    const [[profile]] = await conn.execute('SELECT id,stage,job_description_id FROM hiring_profiles WHERE candidate_user_id=? FOR UPDATE', [candidateUserId]);
    const [memberships] = await conn.execute('SELECT agency_id,is_active FROM user_agencies WHERE user_id=? FOR UPDATE', [candidateUserId]);
    if (!user || !profile || !isStaffAccount(user) || !memberships.some(row => Number(row.agency_id) === Number(agencyId) && row.is_active !== 0)) throw fail(404, 'Applicant not found in this company.');
    if (profile.job_description_id) {
      const [[job]] = await conn.execute('SELECT agency_id FROM hiring_job_descriptions WHERE id=? FOR UPDATE', [profile.job_description_id]);
      if (!job || Number(job.agency_id) !== Number(agencyId)) throw fail(404, 'Applicant not found in this company.');
    }
    // users and hiring_profiles are shared across memberships. Never disable an
    // employee or change another company's application through this action.
    if (memberships.some(row => Number(row.agency_id) !== Number(agencyId) && row.is_active !== 0)) throw fail(409, 'This person has another active company affiliation. Review their applications before changing account access.');
    if (user.is_archived || user.status === 'ARCHIVED') throw fail(409, 'This applicant is in the legacy archive. Restore the recorded Not hired decision through the reviewed cleanup first.');
    if (!applicantStatuses.has(user.status)) throw fail(409, 'This person is no longer a pending applicant. Use the employee lifecycle workflow to change employee access.');
    if (profile.stage === 'not_hired' && user.status === 'INACTIVE_EMPLOYEE' && !user.is_active) {
      if (ownsTransaction) await conn.commit();
      return { ok: true, stage: 'not_hired', status: 'INACTIVE_EMPLOYEE', alreadyApplied: true };
    }
    await conn.execute("UPDATE hiring_profiles SET stage='not_hired',updated_at=CURRENT_TIMESTAMP WHERE id=?", [profile.id]);
    await conn.execute(`UPDATE users SET status='INACTIVE_EMPLOYEE',is_active=0,
      passwordless_token=NULL,passwordless_token_expires_at=NULL,passwordless_token_purpose=NULL WHERE id=?`, [candidateUserId]);
    const [cancelled] = await conn.execute(`UPDATE hiring_reference_requests SET status='cancelled',updated_at=CURRENT_TIMESTAMP
      WHERE hiring_profile_id=? AND agency_id=? AND candidate_user_id=? AND status IN ('sent','send_failed')`,
    [profile.id, agencyId, candidateUserId]);
    const [audit] = await conn.execute(`INSERT INTO user_activity_log(action_type,user_id,agency_id,metadata)
      VALUES ('hiring_stage_changed',?,?,?)`, [actorUserId, agencyId, JSON.stringify({ candidateUserId: Number(candidateUserId),
      source: 'hiring_not_hired', from: profile.stage, to: 'not_hired', outcome: 'Applicant inactive; retained in Not hired.',
      referenceRequestsCancelled: cancelled.affectedRows,
      before: { status: user.status, isActive: user.is_active, isArchived: user.is_archived },
      after: { status: 'INACTIVE_EMPLOYEE', isActive: 0, isArchived: 0 } })]);
    if (ownsTransaction) await conn.commit();
    return { ok: true, stage: 'not_hired', status: 'INACTIVE_EMPLOYEE', auditId: audit.insertId };
  } catch (error) {
    if (ownsTransaction) await conn.rollback();
    throw error;
  } finally { if (ownsTransaction) conn.release(); }
}
