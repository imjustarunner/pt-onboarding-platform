import {qaStripeCollectionState} from './qaStripePaymentGuard.service.js';
import pool from '../config/database.js';
import GuardianPaymentCard, { paymentCardSummary } from '../models/GuardianPaymentCard.model.js';
import GuardianInsuranceProfile from '../models/GuardianInsuranceProfile.model.js';
import { billingTermsForProfiles, linkAllowsBilling, linkAllowsBillingView, linkAllowsInsurance, requireInsuranceLink, requireBillingLink, requireResponsiblePayer, billingError, positiveId, auditBilling, recordBillingConsent } from './familyBillingPolicy.service.js';
import { normalizePolicy, applySubmittedClientInsurance, readClientInsurance, claimInsuranceIssues } from './clientInsurance.service.js';
import { getStripePublishableKey } from './stripePayments.service.js';
import { hasMedicaidCoverage } from '../utils/insurancePaymentPolicy.js';
import {qaPaymentSimulationConfig,qaCardMerchant} from './qaPaymentSimulator.service.js';

async function guardianBillingLinks(userId, agencyId) {
  const [clients] = await pool.execute(`SELECT c.id, c.full_name, c.initials, c.date_of_birth, c.client_type, c.primary_insurer_name, c.billing_insurance_payload IS NOT NULL AS insurance_on_file, cg.access_enabled, cg.relationship_type, cg.permissions_json,cg.guardian_user_id,d.client_id AS personal_client_id,d.revoked_at AS personal_revoked_at,CASE WHEN r.client_id IS NULL THEN bp.guardian_user_id ELSE r.responsible_user_id END AS responsible_user_id,i.status AS independence_status,g.scopes_json AS support_scopes,
    EXISTS(SELECT 1 FROM client_service_enrollments service WHERE service.client_id=c.id AND service.agency_id=? AND service.service_kind='counseling' AND service.is_active=1) AS has_clinical_service
    FROM client_guardians cg JOIN clients c ON c.id = cg.client_id
    LEFT JOIN client_portal_independence i ON i.client_id=c.id
    LEFT JOIN client_support_grants g ON g.client_id=c.id AND g.helper_user_id=cg.guardian_user_id AND g.agency_id=? AND g.revoked_at IS NULL
    LEFT JOIN dependent_portal_access d ON d.user_id=cg.guardian_user_id
    LEFT JOIN client_billing_responsibility_profiles r ON r.client_id=c.id AND r.agency_id=?
    LEFT JOIN client_billing_payers bp ON bp.client_id=c.id AND bp.guardian_user_id=cg.guardian_user_id AND bp.agency_id=? AND bp.status='active'
    WHERE cg.guardian_user_id = ? AND (c.agency_id = ? OR EXISTS(SELECT 1 FROM client_agency_assignments ca WHERE ca.client_id=c.id AND ca.agency_id=? AND ca.is_active=1))
    AND (cg.access_enabled=1 OR (i.status='active' AND g.helper_user_id IS NOT NULL)) AND (d.user_id IS NULL OR d.client_id=c.id) ORDER BY c.full_name`, [agencyId,agencyId,agencyId,agencyId,userId,agencyId,agencyId]);
  return clients.filter(client => linkAllowsBillingView(client) || linkAllowsInsurance(client));
}

export async function getFamilyBillingProfiles(userId, agencyId) {
  const clients = await guardianBillingLinks(userId, agencyId);
  return clients.map(client => ({
    clientId: client.id,
    clientName: client.full_name || client.initials,
    canSaveCard: linkAllowsBilling(client)
  }));
}

export async function getFamilyBillingSummary(userId, agencyId) {
  const clients = await guardianBillingLinks(userId, agencyId);
  const items = [];
  for (const c of clients) {
    const [payers] = await pool.execute(`SELECT p.guardian_user_id, p.payment_card_id, p.consent_id, p.recurring_limit_cents, u.first_name, u.last_name
      FROM client_billing_payers p JOIN users u ON u.id = p.guardian_user_id
      JOIN client_guardians cg ON cg.client_id = p.client_id AND cg.guardian_user_id = p.guardian_user_id
      WHERE p.agency_id = ? AND p.client_id = ? AND p.status = 'active'`, [agencyId, c.id]);
    const own = linkAllowsBilling(c) ? payers.find(p => Number(p.guardian_user_id) === Number(userId)) : null;
    const insurance=linkAllowsBilling(c)?await readClientInsurance(c.id,agencyId):null;
    const medicaid=hasMedicaidCoverage(insurance)||(linkAllowsBilling(c)&&hasMedicaidCoverage({primary:{insurerName:c.primary_insurer_name}}));
    const [[paymentRequest]]=linkAllowsBilling(c)?await pool.execute(`SELECT r.id FROM client_payment_setup_requests r
      JOIN client_payment_setup_deliveries d ON d.request_id=r.id AND d.recipient_user_id=? AND d.recipient_kind='family'
      WHERE r.agency_id=? AND r.client_id=? AND r.notice_kind='payment_setup' ORDER BY r.id DESC LIMIT 1`,[userId,agencyId,c.id]):[[]];
    items.push({ clientId: c.id, clientName: c.full_name || c.initials, clientType:c.client_type, insuranceApplicable:!['learning','tutoring'].includes(String(c.client_type).toLowerCase()), insuranceOnFile: linkAllowsInsurance(c) ? !!c.insurance_on_file : null, canManageInsurance: linkAllowsInsurance(c), responsiblePayers: payers.filter(p=>c.independence_status!=='active'||c.relationship_type==='self'||Number(p.guardian_user_id)===Number(userId)).map(p => ({ name: [p.first_name, p.last_name].filter(Boolean).join(' ') || 'Responsible payer' })), canAcceptResponsibility: linkAllowsBilling(c), canManageBilling: !!own, canSaveCard: linkAllowsBilling(c),
      medicaid,paymentSetupRequested:!medicaid&&!!paymentRequest&&!own?.payment_card_id,
      ...(own ? { paymentCardId: own.payment_card_id, recurringEnabled: !!own.consent_id, recurringLimitCents: own.recurring_limit_cents, paymentOnFileRequired: !medicaid&&!own.payment_card_id } : {}) });
  }
  const canManage = items.some(c => c.canSaveCard);
  const cards = canManage ? (await GuardianPaymentCard.findActiveByGuardian(userId, agencyId)).map(paymentCardSummary) : [];
  const profiles = items.some(c => c.canManageInsurance) ? await GuardianInsuranceProfile.findByGuardian(userId, agencyId) : [];
  const visibleProfiles = [];
  for (const profile of profiles) {
    const [assignments] = await pool.execute('SELECT client_id FROM guardian_insurance_clients WHERE profile_id = ? AND agency_id = ?', [profile.id, agencyId]);
    const clientIds = [...new Set(assignments.map(a => Number(a.client_id)).concat(profile.client_id ? [Number(profile.client_id)] : []))].filter(id => items.some(c => Number(c.clientId) === id && c.canManageInsurance));
    if (!clientIds.length) continue;
    visibleProfiles.push({ id: profile.id, clientIds, primary: profile.primary || {}, secondary: profile.secondary || null, coverageScope: profile.coverageScope || 'client', missingClaimFields: claimInsuranceIssues(profile.primary), collectedAt: profile.collected_at,
      hasPrimaryFront: !!profile.primary_card_front_url, hasPrimaryBack: !!profile.primary_card_back_url });
  }
  if (canManage) await auditBilling({ agencyId, userId, action: 'view_own_billing' });
  const [merchant] = await pool.execute('SELECT stripe_connect_account_id, stripe_connect_status FROM agency_billing_accounts WHERE agency_id = ?', [agencyId]);
  const paymentState=await qaStripeCollectionState(agencyId);
  const paymentSimulator=await qaPaymentSimulationConfig(agencyId);
  const connectedAccountId = paymentSimulator.enabled?paymentSimulator.accountId:paymentState.allowed && merchant[0]?.stripe_connect_status === 'active' ? merchant[0].stripe_connect_account_id : null;
  const terms=billingTermsForProfiles(clients.filter(linkAllowsBillingView));
  return { clients: items, cards, profiles: visibleProfiles, ...terms,paymentSimulator, stripe: { enabled: !paymentSimulator.enabled&&!!connectedAccountId && !!getStripePublishableKey(agencyId), connectedAccountId, publishableKey:paymentState.allowed&&!paymentSimulator.enabled?getStripePublishableKey(agencyId):null,testModeRequired:paymentState.testModeRequired,mode:paymentSimulator.enabled?'simulated':paymentState.mode } };
}
export async function acceptPayer({ userId, agencyId, clientId, consent, ip, userAgent }) {
  const db = await pool.getConnection();
  try {
    await db.beginTransaction();
    await requireBillingLink(userId, clientId, agencyId, db);
    await recordBillingConsent({ userId, agencyId, clientId, purpose: 'responsible_payer', consent, ip, userAgent }, db);
    await db.execute(`INSERT INTO client_billing_payers (agency_id, client_id, guardian_user_id) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE status = 'active'`, [agencyId, clientId, userId]);
    await auditBilling({ agencyId, userId, clientId, action: 'accept_responsibility' }, db);
    await db.commit();
  } catch (e) { await db.rollback(); throw e; } finally { db.release(); }
}
export async function assignCard({ userId, agencyId, clientId, cardId, recurring, limitCents, consent, ip, userAgent }) {
  const db = await pool.getConnection();
  try {
    await db.beginTransaction();
    await requireResponsiblePayer(userId, clientId, agencyId, db);
    const insurance = await readClientInsurance(clientId, agencyId, db);
    const [[client]] = await db.execute('SELECT primary_insurer_name FROM clients WHERE id=?', [clientId]);
    if (hasMedicaidCoverage(insurance) || hasMedicaidCoverage({primary:{insurerName:client?.primary_insurer_name}})) {
      throw billingError(409, 'A saved card cannot be assigned to charges for Medicaid-covered care.');
    }
    const [clients] = await db.execute('SELECT id FROM clients WHERE id = ? FOR UPDATE', [clientId]);
    if (!clients.length) throw billingError(404, 'Client not found');
    const cards = await GuardianPaymentCard.findActiveByGuardian(userId, agencyId, db);
    const card = cards.find(c => Number(c.id) === positiveId(cardId));
    if (!card || card.legacyRequiresReview || !card.connected_account_id) throw billingError(403, 'Select your own verified payment method');
    if(!await qaCardMerchant(card,{agencyId,userId,clientId},db)&&card.payment_provider!=='STRIPE')throw billingError(403,'Select your own verified payment method');
    let consentId = null;
    if (recurring === true) {
      positiveId(limitCents);
      if (limitCents > 1000000) throw billingError(400, 'Recurring charge limit is too high');
      const [other] = await db.execute("SELECT guardian_user_id FROM client_billing_payers WHERE agency_id = ? AND client_id = ? AND guardian_user_id <> ? AND status = 'active' AND consent_id IS NOT NULL", [agencyId, clientId, userId]);
      if (other.length) throw billingError(409, 'A responsible payer already has recurring billing enabled for this client. Contact the office to change the arrangement.');
      consentId = await recordBillingConsent({ userId, agencyId, clientId, cardId: card.id, purpose: 'recurring', consent: { ...consent, limitCents }, ip, userAgent }, db);
    }
    await db.execute("UPDATE guardian_billing_consents SET revoked_at = CURRENT_TIMESTAMP WHERE agency_id = ? AND guardian_user_id = ? AND client_id = ? AND purpose = 'recurring' AND revoked_at IS NULL AND id <> ?", [agencyId, userId, clientId, consentId || 0]);
    await db.execute('UPDATE client_billing_payers SET payment_card_id = ?, consent_id = ?, recurring_limit_cents = ? WHERE agency_id = ? AND client_id = ? AND guardian_user_id = ?', [card.id, consentId, recurring ? limitCents : null, agencyId, clientId, userId]);
    await auditBilling({ agencyId, userId, clientId, action: recurring ? 'authorize_recurring' : 'assign_card', objectId: card.id }, db);
    await db.commit();
  } catch (e) { await db.rollback(); throw e; } finally { db.release(); }
}
export async function revokeRecurring({ userId, agencyId, clientId }) {
  await requireResponsiblePayer(userId, clientId, agencyId);
  const db = await pool.getConnection();
  try {
    await db.beginTransaction();
    await db.execute("UPDATE guardian_billing_consents SET revoked_at = CURRENT_TIMESTAMP WHERE agency_id = ? AND client_id = ? AND guardian_user_id = ? AND purpose = 'recurring' AND revoked_at IS NULL", [agencyId, clientId, userId]);
    await db.execute('UPDATE client_billing_payers SET consent_id = NULL, recurring_limit_cents = NULL WHERE agency_id = ? AND client_id = ? AND guardian_user_id = ?', [agencyId, clientId, userId]);
    await auditBilling({ agencyId, userId, clientId, action: 'revoke_recurring' }, db);
    await db.commit();
  } catch (e) { await db.rollback(); throw e; } finally { db.release(); }
}
export async function saveFamilyInsurance({ userId, agencyId, clientIds, primary, secondary, coverageScope, coverageConfirmed, profileId }) {
  if (coverageConfirmed !== true || !Array.isArray(clientIds) || !clientIds.length || clientIds.length > 30) throw billingError(400, 'Confirm the clients covered by this policy');
  const ids = [...new Set(clientIds.map(positiveId))];
  for (const id of ids) await requireInsuranceLink(userId, id, agencyId);
  if (ids.length > 1 && coverageScope !== 'account_holder') throw billingError(400, 'A client-specific policy cannot be applied to siblings');
  const p = normalizePolicy(primary), secondaryPolicy = secondary ? normalizePolicy(secondary) : null;
  if (!p.insurerName || !p.memberId || !p.subscriberName || !p.relationshipToSubscriber) throw billingError(400, 'Carrier, member ID, subscriber name, and relationship are required');
  if (ids.length > 1 && (p.isMedicaid || secondaryPolicy?.isMedicaid)) throw billingError(400, 'Primary or secondary Medicaid requires each client’s own member ID');
  if (profileId) {
    const own = (await GuardianInsuranceProfile.findByGuardian(userId, agencyId)).find(p => Number(p.id) === positiveId(profileId));
    if (!own) throw billingError(403, 'Insurance profile is not yours');
    if (ids.some(id => id !== Number(own.client_id)) && own.coverageScope !== 'account_holder') throw billingError(400, 'This policy is specific to one client');
  }
  const db = await pool.getConnection();
  try {
    await db.beginTransaction();
    for (const clientId of ids) await requireInsuranceLink(userId, clientId, agencyId, db);
    if (profileId) {
      const [oldAssignments] = await db.execute('SELECT client_id FROM guardian_insurance_clients WHERE profile_id = ? AND agency_id = ? FOR UPDATE', [profileId, agencyId]);
      for (const assignment of oldAssignments) {
        await requireInsuranceLink(userId, assignment.client_id, agencyId, db);
        if (!ids.includes(Number(assignment.client_id))) {
          const previous = await readClientInsurance(assignment.client_id, agencyId, db);
          if (Number(previous?.profileId) === Number(profileId)) await db.execute('UPDATE clients SET billing_insurance_payload = NULL, primary_insurer_name = NULL WHERE id = ? AND agency_id = ?', [assignment.client_id, agencyId]);
          await auditBilling({agencyId,userId,clientId:assignment.client_id,action:'unassign_insurance',objectId:profileId},db);
        }
      }
      await db.execute('DELETE FROM guardian_insurance_clients WHERE profile_id = ? AND agency_id = ?', [profileId, agencyId]);
    }
    const id = await GuardianInsuranceProfile.upsert({ guardianUserId:userId, agencyId, profileId, createNew:!profileId, clientId:coverageScope === 'account_holder' ? null : ids[0], primary:p, secondary:secondaryPolicy, coverageScope }, db);
    for (const clientId of ids) {
      await db.execute('INSERT IGNORE INTO guardian_insurance_clients (profile_id, client_id, agency_id, confirmed_by_user_id) VALUES (?, ?, ?, ?)', [id, clientId, agencyId, userId]);
      await applySubmittedClientInsurance({agencyId,clientId,primary:p,secondary:secondaryPolicy,profileId:id,confirmedBy:userId},db);
      await auditBilling({agencyId,userId,clientId,action:'assign_insurance',objectId:id},db);
    }
    await db.commit(); return id;
  } catch(e) {await db.rollback();throw e;} finally{db.release();}
}
