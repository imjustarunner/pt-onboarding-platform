import { isProBonoFunding } from '../utils/clinicalFundingPolicy.js';
import { billingError } from './familyBillingPolicy.service.js';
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

export async function savedClinicalFunding(session,{database=pool}={}) {
  if(session?.scheduled_start_at && (await clientSelfPayFunding(session.agency_id,session.client_id,session.scheduled_start_at,database)).proBono) return {settlement_mode:'pro_bono'};
  if(!session?.appointment_id)return null;
  const [[billing]]=await database.execute('SELECT b.* FROM appointment_billing b JOIN appointments a ON a.id=b.appointment_id WHERE a.id=? AND a.agency_id=? AND a.provider_user_id=? LIMIT 1',[session.appointment_id,session.agency_id,session.provider_user_id]);
  return billing||null;
}

export async function assertChargeableFunding(session, db=pool) {
  if(/^PRO_BONO:/.test(session.claim_blocked_reason||'') || isProBonoFunding({serviceCode:session.effective_service_code||session.service_code,metadata:session.metadata_json,billing:await savedClinicalFunding(session,{database:db})}))
    throw billingError(409,'Pro bono care has no client charge.');
}
