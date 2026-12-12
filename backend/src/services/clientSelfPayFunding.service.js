import pool from '../config/database.js';

const actions = ['self_pay_pro_bono','self_pay_standard'];
export async function clientSelfPayFunding(agencyId, clientId, at = null, db = pool) {
  if (!Number(agencyId) || !Number(clientId)) return {proBono:false,revision:0};
  const [[event]] = await db.execute(
    `SELECT id,action FROM client_billing_account_events WHERE agency_id=? AND client_id=?
     AND action IN (?,?) AND created_at<=COALESCE(?,CURRENT_TIMESTAMP) ORDER BY created_at DESC,id DESC LIMIT 1`,
    [agencyId,clientId,...actions,at]);
  return {proBono:event?.action === actions[0],revision:Number(event?.id)||0};
}
