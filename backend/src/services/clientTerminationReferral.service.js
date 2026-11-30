import pool from '../config/database.js';
/** A saved, reviewed office transition authorizes its original actor/provider
 * to finish the referral after their active caseload assignment has ended. */
export async function terminationReferralContext({workflowId,agencyId,clientId,actorId},db=pool) {
  if(!workflowId)return null;
  const [[row]]=await db.execute(`SELECT id,provider_user_id,initiated_by_user_id FROM client_termination_workflows
    WHERE id=? AND agency_id=? AND client_id=? AND destination IN ('office_exchange','office_provider') AND referral_pending=1
    AND (provider_user_id=? OR initiated_by_user_id=?)`,[workflowId,agencyId,clientId,actorId,actorId]);
  if(!row)throw Object.assign(new Error('This office transition is not available to you. Reopen its termination review.'),{status:403});
  return row;
}
